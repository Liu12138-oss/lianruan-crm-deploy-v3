import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";

import type { 应用配置 } from "@lianruan/config";
import { 校验Webhook目标加密密钥, 解密Webhook目标密钥 } from "@lianruan/config";
import {
  type WebhookEnvelope,
  type WebhookSnapshot,
  业务事件目录,
  应用错误,
  type 日志器,
  校验Webhook快照,
  组装Webhook信封,
  计算Webhook签名,
  计算Webhook载荷摘要,
  读取Webhook重试等待毫秒,
} from "@lianruan/shared";
import { Pool, type PoolClient } from "pg";

interface 已领取投递 {
  deliveryId: string;
  eventId: string;
  eventCode: string;
  attemptNumber: number;
  envelope: WebhookEnvelope;
  targetId: string;
  targetName: string;
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  cipherText: string;
  nonce: string;
  authTag: string;
}

interface 待处理试发 {
  testId: string;
  targetId: string;
  targetName: string;
  requestId: string;
  envelope: WebhookEnvelope;
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  cipherText: string;
  nonce: string;
  authTag: string;
}

interface 发送结果 {
  success: boolean;
  retryable: boolean;
  httpStatus: number | null;
  durationMs: number;
  requestId: string;
  errorSummary: string | null;
  responseSummary: string | null;
}

export interface Webhook任务服务 {
  runOnce(): Promise<void>;
  close(): Promise<void>;
}

export async function 启动Webhook任务服务(
  config: 应用配置,
  logger: 日志器,
): Promise<Webhook任务服务> {
  const service = 创建Webhook任务服务(config, logger);
  await service.start();
  return service;
}

export function 创建Webhook任务服务(
  config: 应用配置,
  logger: 日志器,
): Webhook任务服务 & {
  start(): Promise<void>;
} {
  if (!config.webhook.enabled) {
    throw new Error("Webhook 任务开关未启用，拒绝创建任务服务。");
  }
  if (!config.database.url) {
    throw new Error("Webhook 任务需要 DATABASE_URL。");
  }
  const 加密密钥 = 校验Webhook目标加密密钥(config.webhook.targetSecretEncryptionKey);
  if (!加密密钥) throw new Error("Webhook 任务缺少目标密钥加密密钥。");
  return new PostgreSQLWebhook任务服务(
    new Pool({ connectionString: config.database.url }),
    config,
    logger,
    加密密钥,
  );
}

class PostgreSQLWebhook任务服务 implements Webhook任务服务 {
  private timer: NodeJS.Timeout | undefined;
  private 正在停止 = false;
  private 当前执行: Promise<void> | undefined;
  private 已安排执行 = false;

  public constructor(
    private readonly pool: Pool,
    private readonly config: 应用配置,
    private readonly logger: 日志器,
    private readonly encryptionKey: Buffer,
  ) {}

  public async start(): Promise<void> {
    this.logger.info("Webhook 任务服务已启动", {
      event: "webhook.worker.started",
      pollIntervalMs: this.config.webhook.pollIntervalMs,
      claimBatchSize: this.config.webhook.claimBatchSize,
      maxAttempts: this.config.webhook.maxAttempts,
      maxConcurrencyPerTarget: this.config.webhook.maxConcurrencyPerTarget,
    });
    await this.runOnce();
    this.timer = setInterval(() => this.安排执行(), this.config.webhook.pollIntervalMs);
    this.timer.unref();
  }

  public async runOnce(): Promise<void> {
    if (this.当前执行) return this.当前执行;
    this.当前执行 = this.执行一轮().finally(() => {
      this.当前执行 = undefined;
    });
    return this.当前执行;
  }

  public async close(): Promise<void> {
    this.正在停止 = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.当前执行;
    await this.pool.end();
    this.logger.info("Webhook 任务服务已停止", { event: "webhook.worker.stopped" });
  }

  private 安排执行(): void {
    if (this.已安排执行 || this.正在停止) return;
    this.已安排执行 = true;
    void this.runOnce()
      .catch((错误: unknown) => {
        this.logger.error("Webhook 任务轮次失败", {
          event: "webhook.worker.round_failed",
          errorMessage: 安全错误摘要(错误),
        });
      })
      .finally(() => {
        this.已安排执行 = false;
      });
  }

  private async 执行一轮(): Promise<void> {
    if (this.正在停止) return;
    await this.处理试发();
    await this.物化事件();
    await this.投递事件();
  }

  private async 物化事件(): Promise<void> {
    const result = await this.pool.query<{
      id: string;
      event_type: string;
      aggregate_type: string;
      aggregate_id: string;
      payload_json: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT event.id::text AS id, event.event_type, event.aggregate_type,
              event.aggregate_id::text AS aggregate_id, event.payload_json, event.created_at
         FROM ops.outbox_events event
        WHERE event.event_type = ANY($1::text[])
          AND NOT EXISTS (
            SELECT 1 FROM integration.webhook_event_consumptions consumption
             WHERE consumption.source_event_id = event.id
          )
        ORDER BY event.created_at, event.id
        LIMIT $2`,
      [业务事件目录.map((事件) => 事件.code), this.config.webhook.claimBatchSize],
    );
    for (const event of result.rows) {
      if (this.正在停止) return;
      await this.物化单个事件(event).catch((错误: unknown) => {
        this.logger.error("Webhook 事件物化失败", {
          event: "webhook.event.materialize_failed",
          eventId: event.id,
          eventCode: event.event_type,
          errorMessage: 安全错误摘要(错误),
        });
      });
    }
  }

  private async 物化单个事件(event: {
    id: string;
    event_type: string;
    aggregate_type: string;
    aggregate_id: string;
    payload_json: Record<string, unknown>;
    created_at: Date;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 设置结果 = await client.query(
        "SELECT 1 FROM integration.webhook_settings WHERE id = 1",
      );
      const 事件设置结果 = await client.query(
        `SELECT 1 FROM integration.webhook_event_settings
          WHERE event_code = $1
          FOR SHARE`,
        [event.event_type],
      );
      const 全局设置 = 设置结果.rows[0];
      const 事件设置 = 事件设置结果.rows[0];
      const 事件发生 = event.created_at;

      if (!全局设置 || !事件设置) {
        await this.写入事件消费(client, event, null, "ignored", 0, "Webhook 设置不存在。");
        await client.query("COMMIT");
        return;
      }

      const 全局当时启用 = await 读取当时启用状态(client, "global", "", 事件发生);
      const 事件当时启用 = await 读取当时启用状态(client, "event", event.event_type, 事件发生);
      if (!全局当时启用 || !事件当时启用) {
        await this.写入事件消费(
          client,
          event,
          null,
          "ignored",
          0,
          "事件发生时全局外发或事件类型未启用，按规则不补发。",
        );
        await client.query("COMMIT");
        return;
      }

      const 快照 = 读取事件快照(event.payload_json);
      if (!快照) {
        await this.写入事件消费(
          client,
          event,
          null,
          "contract_error",
          0,
          "Webhook 快照缺失或结构不合法。",
        );
        await client.query("COMMIT");
        this.logger.warn("Webhook 事件契约错误，已跳过外发", {
          event: "webhook.event.contract_error",
          eventId: event.id,
          eventCode: event.event_type,
          errorMessage: "快照缺失或结构不合法",
        });
        return;
      }

      let envelope: WebhookEnvelope;
      try {
        envelope = 组装Webhook信封(
          {
            eventId: event.id,
            eventType: event.event_type,
            aggregateType: event.aggregate_type,
            aggregateId: event.aggregate_id,
            occurredAt: event.created_at,
            payload: event.payload_json,
          },
          快照,
        );
      } catch {
        await this.写入事件消费(
          client,
          event,
          null,
          "contract_error",
          0,
          "Webhook 快照无法组装事件信封。",
        );
        await client.query("COMMIT");
        this.logger.warn("Webhook 事件契约错误，已跳过外发", {
          event: "webhook.event.contract_error",
          eventId: event.id,
          eventCode: event.event_type,
          errorMessage: "快照无法组装",
        });
        return;
      }

      if (事件不满足外发条件(event.payload_json, envelope)) {
        await this.写入事件消费(
          client,
          event,
          envelope,
          "ignored",
          0,
          "事件不满足该类型的投递过滤条件。",
        );
        await client.query("COMMIT");
        return;
      }

      const 目标结果 = await client.query<{ id: string; enabled: boolean }>(
        `SELECT target.id::text AS id, COALESCE(history.enabled, false) AS enabled
           FROM integration.webhook_targets target
           LEFT JOIN LATERAL (
             SELECT enabled
               FROM integration.webhook_activation_history activation
              WHERE activation.scope_type = 'target'
                AND activation.scope_key = target.id::text
                AND activation.changed_at <= $1::timestamptz
              ORDER BY activation.changed_at DESC, activation.id DESC
              LIMIT 1
           ) history ON true
          ORDER BY target.created_at, target.id`,
        [事件发生],
      );
      const 目标集合 = 目标结果.rows.filter((目标) => 目标.enabled);
      const 消费结果 = await this.写入事件消费(
        client,
        event,
        envelope,
        目标集合.length ? "materialized" : "ignored",
        目标集合.length,
        目标集合.length ? null : "事件发生时没有符合生效条件的启用目标。",
      );
      if (消费结果) {
        for (const 目标 of 目标集合) {
          await client.query(
            `INSERT INTO integration.webhook_deliveries (
               event_consumption_id, target_id, source_event_id, event_code,
               status_code, next_attempt_at, created_at, updated_at
             ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'pending', now(), now(), now())
             ON CONFLICT (event_consumption_id, target_id) DO NOTHING`,
            [消费结果, 目标.id, event.id, event.event_type],
          );
        }
      }
      await client.query("COMMIT");
      if (目标集合.length) {
        this.logger.info("Webhook 事件已物化", {
          event: "webhook.event.materialized",
          eventId: event.id,
          eventCode: event.event_type,
          targetCount: 目标集合.length,
        });
      }
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
  }

  private async 写入事件消费(
    client: PoolClient,
    event: {
      id: string;
      event_type: string;
      aggregate_type: string;
      aggregate_id: string;
      payload_json: Record<string, unknown>;
      created_at: Date;
    },
    envelope: WebhookEnvelope | null,
    statusCode: "materialized" | "ignored" | "contract_error",
    targetCount: number,
    errorSummary: string | null,
  ): Promise<string | null> {
    const raw = envelope ? JSON.stringify(envelope) : "";
    const result = await client.query<{ id: string }>(
      `INSERT INTO integration.webhook_event_consumptions (
         source_event_id, event_code, event_version, aggregate_type, aggregate_id,
         occurred_at, envelope_json, payload_sha256, status_code, target_count,
         error_summary, created_at, updated_at
       ) VALUES (
         $1::uuid, $2, $3, $4, $5::uuid, $6, $7::jsonb, $8, $9, $10, $11, now(), now()
       )
       ON CONFLICT (source_event_id) DO NOTHING
       RETURNING id::text AS id`,
      [
        event.id,
        event.event_type,
        envelope?.eventVersion || 1,
        event.aggregate_type,
        event.aggregate_id,
        event.created_at,
        envelope ? JSON.stringify(envelope) : null,
        envelope ? 计算Webhook载荷摘要(raw) : 计算Webhook载荷摘要(""),
        statusCode,
        targetCount,
        errorSummary ? 截断文本(errorSummary, 500) : null,
      ],
    );
    return result.rows[0]?.id || null;
  }

  private async 投递事件(): Promise<void> {
    const claimed = await this.领取待投递();
    if (!claimed.length) return;
    const 按目标分组 = new Map<string, 已领取投递[]>();
    for (const delivery of claimed) {
      const 分组 = 按目标分组.get(delivery.targetId) || [];
      分组.push(delivery);
      按目标分组.set(delivery.targetId, 分组);
    }
    await Promise.all([...按目标分组.values()].map((投递集合) => this.按并发投递(投递集合)));
  }

  private async 按并发投递(投递集合: 已领取投递[]): Promise<void> {
    let 索引 = 0;
    const 并发 = Math.max(1, this.config.webhook.maxConcurrencyPerTarget);
    const 执行器 = async () => {
      while (索引 < 投递集合.length && !this.正在停止) {
        const 当前 = 投递集合[索引];
        索引 += 1;
        if (当前) await this.处理单个投递(当前);
      }
    };
    await Promise.all(Array.from({ length: Math.min(并发, 投递集合.length) }, 执行器));
  }

  private async 领取待投递(): Promise<已领取投递[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{
        delivery_id: string;
        source_event_id: string;
        event_code: string;
        attempt_number: number;
        envelope_json: WebhookEnvelope;
        target_id: string;
        target_name: string;
        protocol: "http" | "https";
        ip: string;
        port: number;
        path: string;
        cipher_text: string;
        nonce: string;
        auth_tag: string;
      }>(
        `WITH 候选 AS (
           SELECT delivery.id
             FROM integration.webhook_deliveries delivery
             JOIN integration.webhook_targets target ON target.id = delivery.target_id
             JOIN integration.webhook_settings settings ON settings.id = 1
             WHERE (
               delivery.status_code IN ('pending', 'retry_wait')
               OR (
                 delivery.status_code = 'processing'
                 AND delivery.locked_until IS NOT NULL
                 AND delivery.locked_until < now()
               )
             )
              AND delivery.next_attempt_at <= now()
              AND (delivery.locked_until IS NULL OR delivery.locked_until < now())
              AND settings.enabled
              AND target.status_code = 'enabled'
            ORDER BY delivery.next_attempt_at, delivery.created_at, delivery.id
            FOR UPDATE OF delivery SKIP LOCKED
            LIMIT $1
         ), 已领取 AS (
           UPDATE integration.webhook_deliveries delivery
              SET status_code = 'processing',
                  attempt_count = delivery.attempt_count + 1,
                  locked_until = now() + interval '5 minutes',
                  updated_at = now()
             FROM 候选
            WHERE delivery.id = 候选.id
            RETURNING delivery.id, delivery.event_consumption_id, delivery.source_event_id,
                      delivery.event_code, delivery.attempt_count, delivery.target_id
         )
         SELECT delivery.id::text AS delivery_id,
                delivery.source_event_id::text AS source_event_id,
                delivery.event_code,
                delivery.attempt_count AS attempt_number,
                consumption.envelope_json,
                target.id::text AS target_id, target.target_name, target.protocol,
                target.ip, target.port, target.path,
                target.cipher_text, target.nonce, target.auth_tag
           FROM 已领取 delivery
           JOIN integration.webhook_event_consumptions consumption
             ON consumption.id = delivery.event_consumption_id
           JOIN integration.webhook_targets target ON target.id = delivery.target_id
          ORDER BY delivery.id`,
        [this.config.webhook.claimBatchSize],
      );
      await client.query("COMMIT");
      return result.rows.map((row) => ({
        deliveryId: row.delivery_id,
        eventId: row.source_event_id,
        eventCode: row.event_code,
        attemptNumber: row.attempt_number,
        envelope: row.envelope_json,
        targetId: row.target_id,
        targetName: row.target_name,
        protocol: row.protocol,
        ip: row.ip,
        port: row.port,
        path: row.path,
        cipherText: row.cipher_text,
        nonce: row.nonce,
        authTag: row.auth_tag,
      }));
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
  }

  private async 处理单个投递(delivery: 已领取投递): Promise<void> {
    let 密钥: string;
    try {
      密钥 = 解密Webhook目标密钥(
        { cipherText: delivery.cipherText, nonce: delivery.nonce, authTag: delivery.authTag },
        this.encryptionKey,
      );
    } catch {
      await this.记录投递失败(delivery, {
        success: false,
        retryable: false,
        httpStatus: null,
        durationMs: 0,
        requestId: crypto.randomUUID(),
        errorSummary: "目标密钥无法解密，请超级管理员重新保存目标密钥。",
        responseSummary: null,
      });
      return;
    }
    const 结果 = await 发送Webhook请求({
      protocol: delivery.protocol,
      ip: delivery.ip,
      port: delivery.port,
      path: delivery.path,
      secret: 密钥,
      envelope: delivery.envelope,
      timeoutMs: this.config.webhook.requestTimeoutMs,
    });
    await this.记录投递失败或成功(delivery, 结果);
  }

  private async 记录投递失败或成功(delivery: 已领取投递, 结果: 发送结果): Promise<void> {
    if (结果.success) {
      await this.记录投递成功(delivery, 结果);
      return;
    }
    const 可重试 = 结果.retryable && delivery.attemptNumber < this.config.webhook.maxAttempts;
    if (可重试) {
      await this.记录投递重试(delivery, 结果);
      return;
    }
    await this.记录投递失败(delivery, 结果);
  }

  private async 记录投递成功(delivery: 已领取投递, 结果: 发送结果): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await this.写入尝试(client, delivery, 结果, "succeeded");
      await client.query(
        `UPDATE integration.webhook_deliveries
            SET status_code = 'succeeded', locked_until = NULL, last_request_id = $2,
                last_http_status = $3, last_error_summary = NULL, completed_at = now(), updated_at = now()
          WHERE id = $1::uuid`,
        [delivery.deliveryId, 结果.requestId, 结果.httpStatus],
      );
      await client.query(
        `UPDATE integration.webhook_targets
            SET failed_delivery_count = 0, last_success_at = now(),
                last_http_status = $2, last_error_summary = NULL, updated_at = now()
          WHERE id = $1::uuid`,
        [delivery.targetId, 结果.httpStatus],
      );
      await client.query("COMMIT");
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
    this.logger.info("Webhook 投递成功", {
      event: "webhook.delivery.succeeded",
      deliveryId: delivery.deliveryId,
      eventId: delivery.eventId,
      targetId: delivery.targetId,
      attemptNumber: delivery.attemptNumber,
      httpStatus: 结果.httpStatus,
      durationMs: 结果.durationMs,
    });
  }

  private async 记录投递重试(delivery: 已领取投递, 结果: 发送结果): Promise<void> {
    const 等待毫秒 = 读取Webhook重试等待毫秒(delivery.attemptNumber) || 6 * 60 * 60 * 1000;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await this.写入尝试(client, delivery, 结果, "retry_wait");
      await client.query(
        `UPDATE integration.webhook_deliveries
            SET status_code = 'retry_wait', locked_until = NULL, next_attempt_at = now() + ($2 * interval '1 millisecond'),
                last_request_id = $3, last_http_status = $4, last_error_summary = $5, updated_at = now()
          WHERE id = $1::uuid`,
        [delivery.deliveryId, 等待毫秒, 结果.requestId, 结果.httpStatus, 结果.errorSummary],
      );
      await client.query(
        `UPDATE integration.webhook_targets
            SET last_failure_at = now(), last_http_status = $2, last_error_summary = $3, updated_at = now()
          WHERE id = $1::uuid`,
        [delivery.targetId, 结果.httpStatus, 结果.errorSummary],
      );
      await client.query("COMMIT");
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
    this.logger.warn("Webhook 投递失败，已安排重试", {
      event: "webhook.delivery.retry_wait",
      deliveryId: delivery.deliveryId,
      eventId: delivery.eventId,
      targetId: delivery.targetId,
      attemptNumber: delivery.attemptNumber,
      httpStatus: 结果.httpStatus,
      durationMs: 结果.durationMs,
      errorMessage: 结果.errorSummary,
    });
  }

  private async 记录投递失败(delivery: 已领取投递, 结果: 发送结果): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await this.写入尝试(client, delivery, 结果, "failed");
      await client.query(
        `UPDATE integration.webhook_deliveries
            SET status_code = 'failed', locked_until = NULL, last_request_id = $2,
                last_http_status = $3, last_error_summary = $4, completed_at = now(), updated_at = now()
          WHERE id = $1::uuid`,
        [delivery.deliveryId, 结果.requestId, 结果.httpStatus, 结果.errorSummary],
      );
      const 目标结果 = await client.query<{ failed_delivery_count: number }>(
        `UPDATE integration.webhook_targets
            SET failed_delivery_count = failed_delivery_count + 1,
                last_failure_at = now(), last_http_status = $2,
                last_error_summary = $3, updated_at = now()
          WHERE id = $1::uuid AND status_code = 'enabled'
          RETURNING failed_delivery_count`,
        [delivery.targetId, 结果.httpStatus, 结果.errorSummary],
      );
      const 失败计数 = Number(目标结果.rows[0]?.failed_delivery_count || 0);
      if (失败计数 >= this.config.webhook.failurePauseThreshold) {
        const 暂停结果 = await client.query<{ target_name: string }>(
          `UPDATE integration.webhook_targets
              SET status_code = 'paused',
                  status_reason = $2,
                  state_changed_at = now(), row_version = row_version + 1, updated_at = now()
            WHERE id = $1::uuid AND status_code = 'enabled'
            RETURNING target_name`,
          [
            delivery.targetId,
            `连续 ${失败计数} 次完整投递最终失败，系统已自动暂停，需超级管理员手动恢复。`,
          ],
        );
        const 暂停目标 = 暂停结果.rows[0];
        if (暂停目标) {
          await client.query(
            `INSERT INTO integration.webhook_activation_history (
               scope_type, scope_key, enabled, changed_at, reason
             ) VALUES ('target', $1, false, now(), $2)`,
            [delivery.targetId, `连续 ${失败计数} 次完整投递最终失败，系统自动暂停。`],
          );
          await client.query(
            `UPDATE integration.webhook_deliveries
                SET status_code = 'paused',
                    resume_status_code = status_code,
                    paused_reason = 'auto_paused',
                    locked_until = NULL,
                    updated_at = now()
              WHERE target_id = $1::uuid
                AND status_code IN ('pending', 'retry_wait')`,
            [delivery.targetId],
          );
          await client.query(
            `INSERT INTO audit.audit_logs (
               created_at, request_id, actor_user_id, actor_username, actor_name, actor_role,
               module_code, action_code, target_type, target_id, target_name,
               result_code, message, after_json, extra_json
             ) VALUES (
               now(), $1, NULL, 'system', '系统', 'system',
               'webhook_integration', 'auto_pause_target', 'webhook_target', $2, $3,
               'success', '连续投递失败达到阈值，系统自动暂停目标。', $4::jsonb, '{}'::jsonb
             )`,
            [
              `webhook-auto-pause-${delivery.deliveryId}`,
              delivery.targetId,
              暂停目标.target_name,
              JSON.stringify({
                failedDeliveryCount: 失败计数,
                triggerDeliveryId: delivery.deliveryId,
                triggerEventId: delivery.eventId,
                threshold: this.config.webhook.failurePauseThreshold,
              }),
            ],
          );
        }
        this.logger.error("Webhook 目标因连续失败自动暂停", {
          event: "webhook.target.auto_paused",
          targetId: delivery.targetId,
          failedDeliveryCount: 失败计数,
        });
      }
      await client.query("COMMIT");
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
    this.logger.error("Webhook 投递最终失败", {
      event: "webhook.delivery.failed",
      deliveryId: delivery.deliveryId,
      eventId: delivery.eventId,
      targetId: delivery.targetId,
      attemptNumber: delivery.attemptNumber,
      httpStatus: 结果.httpStatus,
      durationMs: 结果.durationMs,
      errorMessage: 结果.errorSummary,
    });
  }

  private async 写入尝试(
    client: PoolClient,
    delivery: 已领取投递,
    结果: 发送结果,
    statusCode: "succeeded" | "retry_wait" | "failed",
  ): Promise<void> {
    await client.query(
      `INSERT INTO integration.webhook_delivery_attempts (
         delivery_id, attempt_number, request_id, status_code, http_status,
         duration_ms, error_summary, response_summary, started_at, finished_at, created_at
       ) VALUES ($1::uuid, $2, $3, $4, $5, $6::integer, $7, $8,
                 now() - ($6::integer * interval '1 millisecond'), now(), now())`,
      [
        delivery.deliveryId,
        delivery.attemptNumber,
        结果.requestId,
        statusCode,
        结果.httpStatus,
        结果.durationMs,
        结果.errorSummary,
        结果.responseSummary,
      ],
    );
  }

  private async 处理试发(): Promise<void> {
    const claimed = await this.领取待试发();
    await Promise.all(claimed.map((test) => this.处理单个试发(test)));
  }

  private async 领取待试发(): Promise<待处理试发[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{
        test_id: string;
        target_id: string;
        target_name: string;
        request_id: string;
        envelope_json: WebhookEnvelope;
        protocol: "http" | "https";
        ip: string;
        port: number;
        path: string;
        cipher_text: string;
        nonce: string;
        auth_tag: string;
      }>(
        `WITH 候选 AS (
           SELECT id FROM integration.webhook_tests
            WHERE status_code = 'queued'
               OR (status_code = 'processing' AND locked_until IS NOT NULL AND locked_until < now())
            ORDER BY created_at, id
            FOR UPDATE SKIP LOCKED
            LIMIT 10
         ), 已领取 AS (
           UPDATE integration.webhook_tests test
              SET status_code = 'processing', attempt_count = attempt_count + 1,
                  request_id = gen_random_uuid()::text, started_at = now(),
                  locked_until = now() + interval '5 minutes', updated_at = now()
             FROM 候选
            WHERE test.id = 候选.id
            RETURNING test.id, test.target_id, test.request_id, test.envelope_json
         )
         SELECT test.id::text AS test_id, target.id::text AS target_id,
                target.target_name, test.request_id, test.envelope_json,
                target.protocol, target.ip, target.port, target.path,
                target.cipher_text, target.nonce, target.auth_tag
           FROM 已领取 test
           JOIN integration.webhook_targets target ON target.id = test.target_id`,
      );
      await client.query("COMMIT");
      return result.rows.map((row) => ({
        testId: row.test_id,
        targetId: row.target_id,
        targetName: row.target_name,
        requestId: row.request_id,
        envelope: row.envelope_json,
        protocol: row.protocol,
        ip: row.ip,
        port: row.port,
        path: row.path,
        cipherText: row.cipher_text,
        nonce: row.nonce,
        authTag: row.auth_tag,
      }));
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
  }

  private async 处理单个试发(test: 待处理试发): Promise<void> {
    let 结果: 发送结果;
    try {
      const 密钥 = 解密Webhook目标密钥(
        { cipherText: test.cipherText, nonce: test.nonce, authTag: test.authTag },
        this.encryptionKey,
      );
      结果 = await 发送Webhook请求({
        protocol: test.protocol,
        ip: test.ip,
        port: test.port,
        path: test.path,
        secret: 密钥,
        envelope: test.envelope,
        timeoutMs: this.config.webhook.requestTimeoutMs,
        requestId: test.requestId,
      });
    } catch {
      结果 = {
        success: false,
        retryable: false,
        httpStatus: null,
        durationMs: 0,
        requestId: test.requestId,
        errorSummary: "目标密钥无法解密，请超级管理员重新保存目标密钥。",
        responseSummary: null,
      };
    }
    const statusCode = 结果.success ? "succeeded" : "failed";
    await this.pool.query(
      `UPDATE integration.webhook_tests
          SET status_code = $2, last_http_status = $3, result_summary = $4,
              locked_until = NULL, finished_at = now(), updated_at = now()
        WHERE id = $1::uuid`,
      [
        test.testId,
        结果.success ? "succeeded" : "failed",
        结果.httpStatus,
        结果.success ? `HTTP ${结果.httpStatus}，验签连通性测试成功。` : 结果.errorSummary,
      ],
    );
    this.logger[结果.success ? "info" : "warn"]("Webhook 试发完成", {
      event: `webhook.test.${statusCode}`,
      testId: test.testId,
      targetId: test.targetId,
      httpStatus: 结果.httpStatus,
      durationMs: 结果.durationMs,
      errorMessage: 结果.errorSummary,
    });
  }
}

function 读取事件快照(payload: Record<string, unknown>): WebhookSnapshot | null {
  const 快照 = payload.webhookSnapshot;
  return 校验Webhook快照(快照) ? 快照 : null;
}

async function 读取当时启用状态(
  client: PoolClient,
  scopeType: "global" | "event" | "target",
  scopeKey: string,
  事件发生时间: Date,
): Promise<boolean> {
  const result = await client.query<{ enabled: boolean }>(
    `SELECT enabled
       FROM integration.webhook_activation_history
      WHERE scope_type = $1
        AND scope_key = $2
        AND changed_at <= $3::timestamptz
      ORDER BY changed_at DESC, id DESC
      LIMIT 1`,
    [scopeType, scopeKey, 事件发生时间],
  );
  return result.rows[0]?.enabled === true;
}

export function 事件不满足外发条件(
  payload: Record<string, unknown>,
  envelope: WebhookEnvelope,
): boolean {
  if (envelope.eventType === "crm.order.confirmed") {
    const 订单 = envelope.data.order;
    return (
      !订单 ||
      typeof 订单 !== "object" ||
      (订单 as Record<string, unknown>).statusCode !== "confirmed"
    );
  }
  if (envelope.eventType === "crm.order.status.changed") {
    const 订单 = envelope.data.order;
    const 状态 =
      订单 && typeof 订单 === "object" ? (订单 as Record<string, unknown>).statusCode : "";
    const 原状态 = typeof payload.fromStatus === "string" ? payload.fromStatus : "";
    const 新状态 = typeof payload.toStatus === "string" ? payload.toStatus : "";
    if (!["confirmed", "processing", "shipped"].includes(原状态)) return true;
    if (新状态 === "confirmed" || !新状态) return true;
    if (!["processing", "shipped", "completed", "cancelled"].includes(新状态)) return true;
    return String(状态 || "") !== 新状态;
  }
  return false;
}

export function 发送Webhook请求(参数: {
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  secret: string;
  envelope: WebhookEnvelope;
  timeoutMs: number;
  requestId?: string;
}): Promise<发送结果> {
  const rawBody = JSON.stringify(参数.envelope);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestId = 参数.requestId || crypto.randomUUID();
  const signature = `v1=${计算Webhook签名(参数.secret, timestamp, requestId, rawBody)}`;
  const startedAt = process.hrtime.bigint();
  const 请求模块 = 参数.protocol === "https" ? https : http;
  return new Promise((resolve) => {
    let 已结束 = false;
    const 完成 = (结果: Omit<发送结果, "durationMs" | "requestId">) => {
      if (已结束) return;
      已结束 = true;
      const durationMs = Math.max(0, Number((process.hrtime.bigint() - startedAt) / 1_000_000n));
      resolve({ ...结果, durationMs, requestId });
    };
    const req = 请求模块.request(
      {
        hostname: 参数.ip,
        port: 参数.port,
        path: 参数.path,
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": Buffer.byteLength(rawBody),
          "X-Webhook-Event-Id": 参数.envelope.eventId,
          "X-Webhook-Event-Type": 参数.envelope.eventType,
          "X-Webhook-Event-Version": String(参数.envelope.eventVersion),
          "X-Webhook-Timestamp": timestamp,
          "X-Webhook-Request-Id": requestId,
          "X-Webhook-Signature": signature,
        },
        ...(参数.protocol === "https" ? { rejectUnauthorized: true } : {}),
      },
      (res) => {
        let 已读取 = 0;
        res.on("data", (chunk: Buffer) => {
          已读取 += chunk.length;
          if (已读取 > 64 * 1024 && !已结束) {
            const status = res.statusCode || 0;
            if (status >= 200 && status < 300) {
              完成({
                success: true,
                retryable: false,
                httpStatus: status,
                errorSummary: null,
                responseSummary: `HTTP ${status}；响应体超过 64 KiB，已停止读取。`,
              });
            } else {
              const retryable = status === 408 || status === 425 || status === 429 || status >= 500;
              完成({
                success: false,
                retryable,
                httpStatus: status,
                errorSummary: 状态码错误摘要(status),
                responseSummary: `HTTP ${status}；响应体超过 64 KiB，已停止读取。`,
              });
            }
            res.destroy();
          }
        });
        res.on("end", () => {
          const status = res.statusCode || 0;
          if (status >= 200 && status < 300) {
            完成({
              success: true,
              retryable: false,
              httpStatus: status,
              errorSummary: null,
              responseSummary: `HTTP ${status}`,
            });
            return;
          }
          const retryable = status === 408 || status === 425 || status === 429 || status >= 500;
          完成({
            success: false,
            retryable,
            httpStatus: status,
            errorSummary: 状态码错误摘要(status),
            responseSummary: `HTTP ${status}`,
          });
        });
        res.on("error", () => {
          完成({
            success: false,
            retryable: true,
            httpStatus: null,
            errorSummary: "读取目标响应失败。",
            responseSummary: null,
          });
        });
      },
    );
    req.setTimeout(参数.timeoutMs, () => {
      req.destroy();
      完成({
        success: false,
        retryable: true,
        httpStatus: null,
        errorSummary: `请求超时（${参数.timeoutMs} 毫秒）。`,
        responseSummary: null,
      });
    });
    req.on("error", (错误: NodeJS.ErrnoException) => {
      完成({
        success: false,
        retryable: true,
        httpStatus: null,
        errorSummary: 网络错误摘要(错误),
        responseSummary: null,
      });
    });
    req.end(rawBody);
  });
}

function 状态码错误摘要(status: number): string {
  if (status >= 300 && status < 400) return `目标返回 HTTP ${status}；客户端禁止跟随重定向。`;
  if (status >= 400 && status < 500) return `目标拒绝请求：HTTP ${status}。`;
  if (status >= 500) return `目标服务异常：HTTP ${status}。`;
  return `目标返回非成功状态：HTTP ${status || "未知"}。`;
}

function 网络错误摘要(错误: NodeJS.ErrnoException): string {
  const 映射: Record<string, string> = {
    ECONNREFUSED: "目标拒绝连接。",
    ECONNRESET: "目标连接被重置。",
    ENOTFOUND: "目标地址无法解析。",
    EHOSTUNREACH: "目标主机不可达。",
    ENETUNREACH: "目标网络不可达。",
    ETIMEDOUT: "目标连接超时。",
    CERT_HAS_EXPIRED: "目标 HTTPS 证书已过期。",
    DEPTH_ZERO_SELF_SIGNED_CERT: "目标 HTTPS 使用不受信任的自签名证书。",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "目标 HTTPS 证书链无法验证。",
  };
  return 映射[错误.code || ""] || "网络请求失败。";
}

function 安全错误摘要(错误: unknown): string {
  if (错误 instanceof 应用错误) return 截断文本(错误.message, 500);
  if (错误 instanceof Error) {
    if (/DATABASE_URL|password|secret|token/i.test(错误.message)) return "内部处理失败。";
    return 截断文本(错误.message, 500);
  }
  return "内部处理失败。";
}

function 截断文本(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}
