import crypto from "node:crypto";

import { 加密Webhook目标密钥, 校验Webhook目标加密密钥 } from "@lianruan/config";
import {
  业务事件目录,
  应用错误,
  构建Webhook试发信封,
  校验Webhook目标地址,
  读取业务事件定义,
} from "@lianruan/shared";
import { Pool, type PoolClient } from "pg";

export interface Webhook管理用户 {
  username: string;
  requestId: string;
}

export interface Webhook事件公开配置 {
  eventCode: string;
  eventName: string;
  description: string;
  eventVersion: number;
  enabled: boolean;
  effectiveAt: string | null;
  rowVersion: number;
}

export interface Webhook目标公开配置 {
  targetId: string;
  targetName: string;
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  endpoint: string;
  statusCode: "enabled" | "paused" | "disabled";
  statusReason: string;
  effectiveAt: string | null;
  rowVersion: number;
  secretConfigured: true;
  secretVersion: number;
  failedDeliveryCount: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastHttpStatus: number | null;
  lastErrorSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Webhook概览 {
  global: {
    enabled: boolean;
    effectiveAt: string | null;
    rowVersion: number;
    updatedAt: string;
  };
  events: Webhook事件公开配置[];
  targets: Webhook目标公开配置[];
  stats: {
    enabledTargetCount: number;
    pendingDeliveryCount: number;
    failedDeliveryCount: number;
    contractErrorCount: number;
  };
}

export interface Webhook投递摘要 {
  deliveryId: string;
  eventId: string;
  eventCode: string;
  targetId: string;
  targetName: string;
  statusCode: string;
  attemptCount: number;
  nextAttemptAt: string | null;
  lastHttpStatus: number | null;
  lastErrorSummary: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface Webhook投递详情 extends Webhook投递摘要 {
  attempts: Array<{
    attemptNumber: number;
    requestId: string;
    statusCode: string;
    httpStatus: number | null;
    durationMs: number;
    errorSummary: string | null;
    responseSummary: string | null;
    startedAt: string;
    finishedAt: string;
  }>;
}

export interface Webhook管理服务 {
  查询概览(用户: Webhook管理用户): Promise<Webhook概览>;
  更新全局开关(
    用户: Webhook管理用户,
    输入: { enabled: boolean; confirm: true },
  ): Promise<Webhook概览>;
  更新事件设置(
    用户: Webhook管理用户,
    输入: { events: Array<{ eventCode: string; enabled: boolean }>; confirm: true },
  ): Promise<Webhook概览>;
  新增目标(
    用户: Webhook管理用户,
    输入: {
      targetName: string;
      protocol: "http" | "https";
      ip: string;
      port: number;
      path: string;
      secret: string;
      confirm: true;
    },
  ): Promise<Webhook目标公开配置>;
  编辑目标(
    用户: Webhook管理用户,
    targetId: string,
    输入: {
      targetName: string;
      protocol: "http" | "https";
      ip: string;
      port: number;
      path: string;
      secret?: string;
      rowVersion: number;
      confirm: true;
    },
  ): Promise<Webhook目标公开配置>;
  切换目标状态(
    用户: Webhook管理用户,
    targetId: string,
    输入: {
      action: "enable" | "disable" | "pause" | "resume";
      reason: string;
      rowVersion: number;
      confirm: true;
    },
  ): Promise<Webhook目标公开配置>;
  创建试发(
    用户: Webhook管理用户,
    targetId: string,
  ): Promise<{ testId: string; statusCode: "queued" }>;
  查询试发(
    用户: Webhook管理用户,
    targetId: string,
    testId: string,
  ): Promise<{
    testId: string;
    targetId: string;
    statusCode: string;
    attemptCount: number;
    httpStatus: number | null;
    resultSummary: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
  }>;
  查询投递(
    用户: Webhook管理用户,
    筛选: Webhook投递筛选,
  ): Promise<{ items: Webhook投递摘要[]; total: number; page: number; pageSize: number }>;
  查询投递详情(用户: Webhook管理用户, deliveryId: string): Promise<Webhook投递详情>;
}

export interface Webhook投递筛选 {
  page: number;
  pageSize: number;
  eventId?: string;
  targetId?: string;
  eventCode?: string;
  statusCode?: string;
  from?: string;
  to?: string;
}

export function 创建Webhook管理服务(参数: {
  databaseUrl?: string;
  encryptionKey?: string;
  allowedCidrs: string[];
  pool?: Pool;
}): Webhook管理服务 {
  if (!参数.databaseUrl && !参数.pool) return new 未配置Webhook管理服务();
  const encryptionKey = 参数.encryptionKey
    ? 校验Webhook目标加密密钥(参数.encryptionKey)
    : undefined;
  return new PostgreSQLWebhook管理服务(
    参数.pool || new Pool({ connectionString: 参数.databaseUrl }),
    encryptionKey || null,
    参数.allowedCidrs,
  );
}

class 未配置Webhook管理服务 implements Webhook管理服务 {
  protected 不可用(): never {
    throw new 应用错误("V3_WEBHOOK_DATABASE_UNAVAILABLE", "Webhook 数据库尚未配置。", 503);
  }
  public async 查询概览(): Promise<Webhook概览> {
    return this.不可用();
  }
  public async 更新全局开关(): Promise<Webhook概览> {
    return this.不可用();
  }
  public async 更新事件设置(): Promise<Webhook概览> {
    return this.不可用();
  }
  public async 新增目标(): Promise<Webhook目标公开配置> {
    return this.不可用();
  }
  public async 编辑目标(): Promise<Webhook目标公开配置> {
    return this.不可用();
  }
  public async 切换目标状态(): Promise<Webhook目标公开配置> {
    return this.不可用();
  }
  public async 创建试发(): Promise<{ testId: string; statusCode: "queued" }> {
    return this.不可用();
  }
  public async 查询试发(): Promise<never> {
    return this.不可用();
  }
  public async 查询投递(): Promise<never> {
    return this.不可用();
  }
  public async 查询投递详情(): Promise<Webhook投递详情> {
    return this.不可用();
  }
}

class PostgreSQLWebhook管理服务 implements Webhook管理服务 {
  public constructor(
    private readonly pool: Pool,
    private readonly encryptionKey: Buffer | null,
    private readonly allowedCidrs: string[],
  ) {}

  public async 查询概览(用户: Webhook管理用户): Promise<Webhook概览> {
    await this.读取超级管理员(用户);
    const [settings, eventSettings, targets, stats] = await Promise.all([
      this.pool.query<{
        enabled: boolean;
        effective_at: Date | null;
        row_version: string;
        updated_at: Date;
      }>(
        "SELECT enabled, effective_at, row_version, updated_at FROM integration.webhook_settings WHERE id = 1",
      ),
      this.pool.query<{
        event_code: string;
        enabled: boolean;
        effective_at: Date | null;
        row_version: string;
      }>(
        `SELECT event_code, enabled, effective_at, row_version
           FROM integration.webhook_event_settings
          ORDER BY array_position($1::text[], event_code), event_code`,
        [业务事件目录.map((事件) => 事件.code)],
      ),
      this.pool.query<目标行>(
        `SELECT id::text AS id, target_name, protocol, ip, port, path, secret_version,
                status_code, status_reason, effective_at, row_version, failed_delivery_count,
                last_success_at, last_failure_at, last_http_status, last_error_summary,
                created_at, updated_at
           FROM integration.webhook_targets
          ORDER BY created_at DESC, id DESC`,
      ),
      this.pool.query<{
        enabled_target_count: string;
        pending_delivery_count: string;
        failed_delivery_count: string;
        contract_error_count: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM integration.webhook_targets WHERE status_code = 'enabled') AS enabled_target_count,
           (SELECT COUNT(*) FROM integration.webhook_deliveries
             WHERE status_code IN ('pending', 'retry_wait', 'processing', 'paused')) AS pending_delivery_count,
           (SELECT COUNT(*) FROM integration.webhook_deliveries WHERE status_code = 'failed') AS failed_delivery_count,
           (SELECT COUNT(*) FROM integration.webhook_event_consumptions
             WHERE status_code = 'contract_error') AS contract_error_count`,
      ),
    ]);
    const 设置 = settings.rows[0];
    const 统计 = stats.rows[0];
    const 事件映射 = new Map(eventSettings.rows.map((row) => [row.event_code, row]));
    return {
      global: {
        enabled: 设置?.enabled === true,
        effectiveAt: 时间文本(设置?.effective_at),
        rowVersion: Number(设置?.row_version || 1),
        updatedAt: (设置?.updated_at || new Date()).toISOString(),
      },
      events: 业务事件目录.map((定义) => {
        const row = 事件映射.get(定义.code);
        return {
          eventCode: 定义.code,
          eventName: 定义.name,
          description: 定义.description,
          eventVersion: 定义.eventVersion,
          enabled: row?.enabled === true,
          effectiveAt: 时间文本(row?.effective_at),
          rowVersion: Number(row?.row_version || 1),
        };
      }),
      targets: targets.rows.map(转换目标),
      stats: {
        enabledTargetCount: Number(统计?.enabled_target_count || 0),
        pendingDeliveryCount: Number(统计?.pending_delivery_count || 0),
        failedDeliveryCount: Number(统计?.failed_delivery_count || 0),
        contractErrorCount: Number(统计?.contract_error_count || 0),
      },
    };
  }

  public async 更新全局开关(
    用户: Webhook管理用户,
    输入: { enabled: boolean; confirm: true },
  ): Promise<Webhook概览> {
    const 操作人 = await this.读取超级管理员(用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{ enabled: boolean }>(
        "SELECT enabled FROM integration.webhook_settings WHERE id = 1 FOR UPDATE",
      );
      if (!当前.rows[0])
        throw new 应用错误("V3_WEBHOOK_SETTINGS_MISSING", "Webhook 全局设置不存在。", 500);
      if (当前.rows[0].enabled === 输入.enabled) {
        await client.query("COMMIT");
        return this.查询概览(用户);
      }
      await client.query(
        `UPDATE integration.webhook_settings
            SET enabled = $1,
                effective_at = CASE WHEN $1 THEN now() ELSE effective_at END,
                state_changed_at = now(),
                row_version = row_version + 1,
                updated_by_user_id = $2::uuid,
                updated_at = now()
          WHERE id = 1`,
        [输入.enabled, 操作人.id],
      );
      await this.写入启用历史(client, {
        scopeType: "global",
        scopeKey: "",
        enabled: 输入.enabled,
        userId: 操作人.id,
        reason: 输入.enabled ? "全局业务外发启用" : "全局业务外发停用",
      });
      if (输入.enabled) {
        await this.恢复全局暂停投递(client);
      } else {
        await this.暂停投递(client, "global_disabled", null);
      }
      await this.写入审计(
        client,
        用户,
        操作人,
        输入.enabled ? "enable_global" : "disable_global",
        "全局业务外发",
        {
          beforeEnabled: 当前.rows[0].enabled,
          afterEnabled: 输入.enabled,
        },
      );
      await client.query("COMMIT");
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
    return this.查询概览(用户);
  }

  public async 更新事件设置(
    用户: Webhook管理用户,
    输入: { events: Array<{ eventCode: string; enabled: boolean }>; confirm: true },
  ): Promise<Webhook概览> {
    const 操作人 = await this.读取超级管理员(用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const 设置 of 输入.events) {
        const 定义 = 读取业务事件定义(设置.eventCode);
        if (!定义) {
          throw new 应用错误(
            "V3_WEBHOOK_EVENT_CODE_INVALID",
            "事件类型不在 Webhook 事件目录内。",
            400,
          );
        }
        const 当前 = await client.query<{ enabled: boolean }>(
          "SELECT enabled FROM integration.webhook_event_settings WHERE event_code = $1 FOR UPDATE",
          [设置.eventCode],
        );
        if (!当前.rows[0]) {
          throw new 应用错误("V3_WEBHOOK_EVENT_SETTINGS_MISSING", "Webhook 事件设置不存在。", 500);
        }
        if (当前.rows[0].enabled === 设置.enabled) continue;
        await client.query(
          `UPDATE integration.webhook_event_settings
              SET enabled = $2,
                  effective_at = CASE WHEN $2 THEN now() ELSE effective_at END,
                  state_changed_at = now(),
                  row_version = row_version + 1,
                  updated_by_user_id = $3::uuid,
                  updated_at = now()
            WHERE event_code = $1`,
          [设置.eventCode, 设置.enabled, 操作人.id],
        );
        await this.写入启用历史(client, {
          scopeType: "event",
          scopeKey: 设置.eventCode,
          enabled: 设置.enabled,
          userId: 操作人.id,
          reason: 设置.enabled ? "事件类型启用" : "事件类型停用",
        });
        await this.写入审计(client, 用户, 操作人, "change_event_subscription", 设置.eventCode, {
          eventCode: 设置.eventCode,
          beforeEnabled: 当前.rows[0].enabled,
          afterEnabled: 设置.enabled,
        });
      }
      await client.query("COMMIT");
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
    return this.查询概览(用户);
  }

  public async 新增目标(
    用户: Webhook管理用户,
    输入: {
      targetName: string;
      protocol: "http" | "https";
      ip: string;
      port: number;
      path: string;
      secret: string;
      confirm: true;
    },
  ): Promise<Webhook目标公开配置> {
    const 操作人 = await this.读取超级管理员(用户);
    const encryptionKey = this.要求加密密钥();
    const 地址 = this.校验地址(输入);
    const 密钥 = 校验Webhook密钥明文(输入.secret);
    const 密文 = 加密Webhook目标密钥(密钥, encryptionKey);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<目标行>(
        `INSERT INTO integration.webhook_targets (
           target_name, protocol, ip, port, path, cipher_text, nonce, auth_tag,
           secret_version, status_code, status_reason, effective_at,
           created_by_user_id, updated_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 'disabled', '新增目标默认停用，请先试发。', NULL, $9::uuid, $9::uuid)
         RETURNING id::text AS id, target_name, protocol, ip, port, path, secret_version,
           status_code, status_reason, effective_at, row_version, failed_delivery_count,
           last_success_at, last_failure_at, last_http_status, last_error_summary,
           created_at, updated_at`,
        [
          输入.targetName.trim(),
          输入.protocol,
          地址.ip,
          输入.port,
          输入.path,
          密文.cipherText,
          密文.nonce,
          密文.authTag,
          操作人.id,
        ],
      );
      const 目标 = result.rows[0];
      if (!目标)
        throw new 应用错误("V3_WEBHOOK_TARGET_CREATE_FAILED", "Webhook 目标创建失败。", 500);
      await this.写入审计(client, 用户, 操作人, "create_target", 目标.target_name, {
        targetId: 目标.id,
        endpoint: `${目标.protocol}://${目标.ip}:${目标.port}${目标.path}`,
        secretVersion: 目标.secret_version,
      });
      await client.query("COMMIT");
      return 转换目标(目标);
    } catch (错误) {
      await client.query("ROLLBACK");
      if (是唯一约束冲突(错误)) {
        throw new 应用错误(
          "V3_WEBHOOK_TARGET_ENDPOINT_DUPLICATED",
          "相同协议、IP、端口和路径的目标已存在。",
          409,
        );
      }
      throw 错误;
    } finally {
      client.release();
    }
  }

  public async 编辑目标(
    用户: Webhook管理用户,
    targetId: string,
    输入: {
      targetName: string;
      protocol: "http" | "https";
      ip: string;
      port: number;
      path: string;
      secret?: string;
      rowVersion: number;
      confirm: true;
    },
  ): Promise<Webhook目标公开配置> {
    const 操作人 = await this.读取超级管理员(用户);
    const encryptionKey = this.要求加密密钥();
    const 地址 = this.校验地址(输入);
    const 新密钥 = 输入.secret ? 校验Webhook密钥明文(输入.secret) : "";
    const 密文 = 新密钥 ? 加密Webhook目标密钥(新密钥, encryptionKey) : null;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<目标行>(
        `UPDATE integration.webhook_targets
            SET target_name = $2,
                protocol = $3,
                ip = $4,
                port = $5,
                path = $6,
                cipher_text = COALESCE($7, cipher_text),
                nonce = COALESCE($8, nonce),
                auth_tag = COALESCE($9, auth_tag),
                secret_version = CASE WHEN $10 THEN secret_version + 1 ELSE secret_version END,
                row_version = row_version + 1,
                updated_by_user_id = $11::uuid,
                updated_at = now()
          WHERE id = $1::uuid AND row_version = $12
          RETURNING id::text AS id, target_name, protocol, ip, port, path, secret_version,
            status_code, status_reason, effective_at, row_version, failed_delivery_count,
            last_success_at, last_failure_at, last_http_status, last_error_summary,
            created_at, updated_at`,
        [
          targetId,
          输入.targetName.trim(),
          输入.protocol,
          地址.ip,
          输入.port,
          输入.path,
          密文?.cipherText || null,
          密文?.nonce || null,
          密文?.authTag || null,
          Boolean(密文),
          操作人.id,
          输入.rowVersion,
        ],
      );
      const 目标 = result.rows[0];
      if (!目标) {
        await this.确认目标存在(client, targetId);
        throw new 应用错误(
          "V3_WEBHOOK_TARGET_VERSION_CONFLICT",
          "目标配置已变化，请刷新后重试。",
          409,
        );
      }
      await this.写入审计(client, 用户, 操作人, "update_target", 目标.target_name, {
        targetId: 目标.id,
        endpoint: `${目标.protocol}://${目标.ip}:${目标.port}${目标.path}`,
        secretRotated: Boolean(密文),
        secretVersion: 目标.secret_version,
      });
      await client.query("COMMIT");
      return 转换目标(目标);
    } catch (错误) {
      await client.query("ROLLBACK");
      if (是唯一约束冲突(错误)) {
        throw new 应用错误(
          "V3_WEBHOOK_TARGET_ENDPOINT_DUPLICATED",
          "相同协议、IP、端口和路径的目标已存在。",
          409,
        );
      }
      throw 错误;
    } finally {
      client.release();
    }
  }

  public async 切换目标状态(
    用户: Webhook管理用户,
    targetId: string,
    输入: {
      action: "enable" | "disable" | "pause" | "resume";
      reason: string;
      rowVersion: number;
      confirm: true;
    },
  ): Promise<Webhook目标公开配置> {
    const 操作人 = await this.读取超级管理员(用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前结果 = await client.query<{ status_code: string; row_version: string }>(
        "SELECT status_code, row_version FROM integration.webhook_targets WHERE id = $1::uuid FOR UPDATE",
        [targetId],
      );
      const 当前 = 当前结果.rows[0];
      if (!当前) throw new 应用错误("V3_WEBHOOK_TARGET_NOT_FOUND", "Webhook 目标不存在。", 404);
      if (Number(当前.row_version) !== 输入.rowVersion) {
        throw new 应用错误(
          "V3_WEBHOOK_TARGET_VERSION_CONFLICT",
          "目标状态已变化，请刷新后重试。",
          409,
        );
      }
      const 目标状态 = 动作对应状态(输入.action);
      if (输入.action === "resume" && 当前.status_code !== "paused") {
        throw new 应用错误("V3_WEBHOOK_TARGET_NOT_PAUSED", "只有已暂停目标可以手动恢复。", 409);
      }
      if (输入.action === "pause" && 当前.status_code !== "enabled") {
        throw new 应用错误("V3_WEBHOOK_TARGET_NOT_ENABLED", "只有启用中的目标可以暂停。", 409);
      }
      if (输入.action === "enable" && 当前.status_code === "enabled") {
        throw new 应用错误("V3_WEBHOOK_TARGET_ALREADY_ENABLED", "目标已经处于启用状态。", 409);
      }
      const 启用动作 = 目标状态 === "enabled";
      const result = await client.query<目标行>(
        `UPDATE integration.webhook_targets
            SET status_code = $2,
                status_reason = $3,
                effective_at = CASE WHEN $4 THEN now() ELSE effective_at END,
                state_changed_at = now(),
                failed_delivery_count = CASE WHEN $4 THEN 0 ELSE failed_delivery_count END,
                row_version = row_version + 1,
                updated_by_user_id = $5::uuid,
                updated_at = now()
          WHERE id = $1::uuid
          RETURNING id::text AS id, target_name, protocol, ip, port, path, secret_version,
            status_code, status_reason, effective_at, row_version, failed_delivery_count,
            last_success_at, last_failure_at, last_http_status, last_error_summary,
            created_at, updated_at`,
        [targetId, 目标状态, 输入.reason.trim(), 启用动作, 操作人.id],
      );
      const 目标 = result.rows[0];
      if (!目标) throw new 应用错误("V3_WEBHOOK_TARGET_STATUS_FAILED", "目标状态更新失败。", 500);
      await this.写入启用历史(client, {
        scopeType: "target",
        scopeKey: targetId,
        enabled: 目标状态 === "enabled",
        userId: 操作人.id,
        reason: 输入.reason.trim() || `目标状态切换为 ${目标状态}`,
      });
      if (目标状态 === "enabled") {
        await this.恢复目标暂停投递(client, targetId);
      } else {
        await this.暂停投递(
          client,
          目标状态 === "paused" ? "target_paused" : "target_disabled",
          targetId,
        );
      }
      await this.写入审计(client, 用户, 操作人, `target_${输入.action}`, 目标.target_name, {
        targetId,
        beforeStatusCode: 当前.status_code,
        afterStatusCode: 目标状态,
        reason: 输入.reason.trim(),
      });
      await client.query("COMMIT");
      return 转换目标(目标);
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
  }

  public async 创建试发(
    用户: Webhook管理用户,
    targetId: string,
  ): Promise<{ testId: string; statusCode: "queued" }> {
    const 操作人 = await this.读取超级管理员(用户);
    this.要求加密密钥();
    const 目标结果 = await this.pool.query<{ id: string; target_name: string }>(
      "SELECT id::text AS id, target_name FROM integration.webhook_targets WHERE id = $1::uuid LIMIT 1",
      [targetId],
    );
    const 目标 = 目标结果.rows[0];
    if (!目标) throw new 应用错误("V3_WEBHOOK_TARGET_NOT_FOUND", "Webhook 目标不存在。", 404);
    const testId = crypto.randomUUID();
    const occurredAt = new Date();
    const envelope = 构建Webhook试发信封({
      testId,
      occurredAt,
      targetId: 目标.id,
      targetName: 目标.target_name,
    });
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO integration.webhook_tests (
           id, target_id, status_code, envelope_json, created_by_user_id, created_at, updated_at
         ) VALUES ($1::uuid, $2::uuid, 'queued', $3::jsonb, $4::uuid, now(), now())`,
        [testId, targetId, JSON.stringify(envelope), 操作人.id],
      );
      await this.写入审计(client, 用户, 操作人, "create_test_delivery", 目标.target_name, {
        targetId,
        testId,
      });
      await client.query("COMMIT");
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
    return { testId, statusCode: "queued" };
  }

  public async 查询试发(
    用户: Webhook管理用户,
    targetId: string,
    testId: string,
  ): Promise<{
    testId: string;
    targetId: string;
    statusCode: string;
    attemptCount: number;
    httpStatus: number | null;
    resultSummary: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
  }> {
    await this.读取超级管理员(用户);
    const result = await this.pool.query<{
      id: string;
      target_id: string;
      status_code: string;
      attempt_count: number;
      last_http_status: number | null;
      result_summary: string | null;
      created_at: Date;
      started_at: Date | null;
      finished_at: Date | null;
    }>(
      `SELECT id::text AS id, target_id::text AS target_id, status_code, attempt_count,
              last_http_status, result_summary, created_at, started_at, finished_at
         FROM integration.webhook_tests
        WHERE id = $1::uuid AND target_id = $2::uuid
        LIMIT 1`,
      [testId, targetId],
    );
    const row = result.rows[0];
    if (!row) throw new 应用错误("V3_WEBHOOK_TEST_NOT_FOUND", "Webhook 试发记录不存在。", 404);
    return {
      testId: row.id,
      targetId: row.target_id,
      statusCode: row.status_code,
      attemptCount: row.attempt_count,
      httpStatus: row.last_http_status,
      resultSummary: row.result_summary,
      createdAt: row.created_at.toISOString(),
      startedAt: 时间文本(row.started_at),
      finishedAt: 时间文本(row.finished_at),
    };
  }

  public async 查询投递(
    用户: Webhook管理用户,
    筛选: Webhook投递筛选,
  ): Promise<{ items: Webhook投递摘要[]; total: number; page: number; pageSize: number }> {
    await this.读取超级管理员(用户);
    const 条件: string[] = ["1 = 1"];
    const 参数: unknown[] = [];
    if (筛选.eventId) {
      参数.push(筛选.eventId);
      条件.push(`delivery.source_event_id::text = $${参数.length}`);
    }
    if (筛选.targetId) {
      参数.push(筛选.targetId);
      条件.push(`delivery.target_id = $${参数.length}::uuid`);
    }
    if (筛选.eventCode) {
      参数.push(筛选.eventCode);
      条件.push(`delivery.event_code = $${参数.length}`);
    }
    if (筛选.statusCode) {
      参数.push(筛选.statusCode);
      条件.push(`delivery.status_code = $${参数.length}`);
    }
    if (筛选.from) {
      参数.push(筛选.from);
      条件.push(`delivery.created_at >= $${参数.length}::timestamptz`);
    }
    if (筛选.to) {
      参数.push(筛选.to);
      条件.push(`delivery.created_at <= $${参数.length}::timestamptz`);
    }
    参数.push(筛选.pageSize, (筛选.page - 1) * 筛选.pageSize);
    const result = await this.pool.query<{
      id: string;
      source_event_id: string;
      event_code: string;
      target_id: string;
      target_name: string;
      status_code: string;
      attempt_count: number;
      next_attempt_at: Date;
      last_http_status: number | null;
      last_error_summary: string | null;
      created_at: Date;
      completed_at: Date | null;
      total_count: string;
    }>(
      `SELECT delivery.id::text AS id, delivery.source_event_id::text AS source_event_id,
              delivery.event_code, delivery.target_id::text AS target_id,
              target.target_name, delivery.status_code, delivery.attempt_count,
              delivery.next_attempt_at, delivery.last_http_status,
              delivery.last_error_summary, delivery.created_at, delivery.completed_at,
              COUNT(*) OVER() AS total_count
         FROM integration.webhook_deliveries delivery
         JOIN integration.webhook_targets target ON target.id = delivery.target_id
        WHERE ${条件.join(" AND ")}
        ORDER BY delivery.created_at DESC, delivery.id DESC
        LIMIT $${参数.length - 1} OFFSET $${参数.length}`,
      参数,
    );
    return {
      items: result.rows.map((row) => ({
        deliveryId: row.id,
        eventId: row.source_event_id,
        eventCode: row.event_code,
        targetId: row.target_id,
        targetName: row.target_name,
        statusCode: row.status_code,
        attemptCount: row.attempt_count,
        nextAttemptAt: 时间文本(row.next_attempt_at),
        lastHttpStatus: row.last_http_status,
        lastErrorSummary: row.last_error_summary,
        createdAt: row.created_at.toISOString(),
        completedAt: 时间文本(row.completed_at),
      })),
      total: Number(result.rows[0]?.total_count || 0),
      page: 筛选.page,
      pageSize: 筛选.pageSize,
    };
  }

  public async 查询投递详情(用户: Webhook管理用户, deliveryId: string): Promise<Webhook投递详情> {
    await this.读取超级管理员(用户);
    const result = await this.pool.query<{
      id: string;
      source_event_id: string;
      event_code: string;
      target_id: string;
      target_name: string;
      status_code: string;
      attempt_count: number;
      next_attempt_at: Date;
      last_http_status: number | null;
      last_error_summary: string | null;
      created_at: Date;
      completed_at: Date | null;
    }>(
      `SELECT delivery.id::text AS id, delivery.source_event_id::text AS source_event_id,
              delivery.event_code, delivery.target_id::text AS target_id, target.target_name,
              delivery.status_code, delivery.attempt_count, delivery.next_attempt_at,
              delivery.last_http_status, delivery.last_error_summary,
              delivery.created_at, delivery.completed_at
         FROM integration.webhook_deliveries delivery
         JOIN integration.webhook_targets target ON target.id = delivery.target_id
        WHERE delivery.id = $1::uuid
        LIMIT 1`,
      [deliveryId],
    );
    const row = result.rows[0];
    if (!row) throw new 应用错误("V3_WEBHOOK_DELIVERY_NOT_FOUND", "Webhook 投递记录不存在。", 404);
    const attempts = await this.pool.query<{
      attempt_number: number;
      request_id: string;
      status_code: string;
      http_status: number | null;
      duration_ms: number;
      error_summary: string | null;
      response_summary: string | null;
      started_at: Date;
      finished_at: Date;
    }>(
      `SELECT attempt_number, request_id, status_code, http_status, duration_ms,
              error_summary, response_summary, started_at, finished_at
         FROM integration.webhook_delivery_attempts
        WHERE delivery_id = $1::uuid
        ORDER BY attempt_number DESC`,
      [deliveryId],
    );
    return {
      deliveryId: row.id,
      eventId: row.source_event_id,
      eventCode: row.event_code,
      targetId: row.target_id,
      targetName: row.target_name,
      statusCode: row.status_code,
      attemptCount: row.attempt_count,
      nextAttemptAt: 时间文本(row.next_attempt_at),
      lastHttpStatus: row.last_http_status,
      lastErrorSummary: row.last_error_summary,
      createdAt: row.created_at.toISOString(),
      completedAt: 时间文本(row.completed_at),
      attempts: attempts.rows.map((attempt) => ({
        attemptNumber: attempt.attempt_number,
        requestId: attempt.request_id,
        statusCode: attempt.status_code,
        httpStatus: attempt.http_status,
        durationMs: attempt.duration_ms,
        errorSummary: attempt.error_summary,
        responseSummary: attempt.response_summary,
        startedAt: attempt.started_at.toISOString(),
        finishedAt: attempt.finished_at.toISOString(),
      })),
    };
  }

  private async 读取超级管理员(用户: Webhook管理用户): Promise<{ id: string; username: string }> {
    const result = await this.pool.query<{ id: string; username: string }>(
      `SELECT users.id::text AS id, users.username::text AS username
         FROM iam.users users
        WHERE lower(users.username) = lower($1)
          AND users.status_code = 'active'
          AND (
            EXISTS (
              SELECT 1 FROM iam.user_roles user_role
              JOIN iam.roles role ON role.id = user_role.role_id
              WHERE user_role.user_id = users.id AND role.role_code = 'superadmin'
            )
            OR users.extra_json->>'role' = 'superadmin'
          )
        LIMIT 1`,
      [用户.username],
    );
    const 操作人 = result.rows[0];
    if (!操作人) {
      throw new 应用错误(
        "V3_WEBHOOK_PERMISSION_DENIED",
        "只有超级管理员可以管理业务事件外发。",
        403,
      );
    }
    return 操作人;
  }

  private 要求加密密钥(): Buffer {
    if (!this.encryptionKey) {
      throw new 应用错误(
        "V3_WEBHOOK_ENCRYPTION_KEY_UNAVAILABLE",
        "Webhook 目标密钥加密未配置，请由部署人员设置独立加密密钥。",
        503,
      );
    }
    return this.encryptionKey;
  }

  private async 写入启用历史(
    client: PoolClient,
    参数: {
      scopeType: "global" | "event" | "target";
      scopeKey: string;
      enabled: boolean;
      userId: string;
      reason: string;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO integration.webhook_activation_history (
         scope_type, scope_key, enabled, changed_at, changed_by_user_id, reason
       ) VALUES ($1, $2, $3, now(), $4::uuid, $5)`,
      [参数.scopeType, 参数.scopeKey, 参数.enabled, 参数.userId, 参数.reason],
    );
  }

  private async 暂停投递(
    client: PoolClient,
    reason: string,
    targetId: string | null,
  ): Promise<void> {
    const targetCondition = targetId ? "AND target_id = $2::uuid" : "";
    await client.query(
      `UPDATE integration.webhook_deliveries
          SET status_code = 'paused',
              resume_status_code = status_code,
              paused_reason = $1,
              locked_until = NULL,
              updated_at = now()
        WHERE status_code IN ('pending', 'retry_wait')
          ${targetCondition}`,
      targetId ? [reason, targetId] : [reason],
    );
  }

  private async 恢复全局暂停投递(client: PoolClient): Promise<void> {
    await client.query(
      `UPDATE integration.webhook_deliveries delivery
          SET status_code = COALESCE(delivery.resume_status_code, 'pending'),
              resume_status_code = NULL,
              paused_reason = NULL,
              updated_at = now()
        WHERE delivery.status_code = 'paused'
          AND delivery.paused_reason = 'global_disabled'
          AND EXISTS (
            SELECT 1 FROM integration.webhook_targets target
             WHERE target.id = delivery.target_id AND target.status_code = 'enabled'
          )`,
    );
  }

  private async 恢复目标暂停投递(client: PoolClient, targetId: string): Promise<void> {
    await client.query(
      `UPDATE integration.webhook_deliveries delivery
          SET status_code = COALESCE(delivery.resume_status_code, 'pending'),
              resume_status_code = NULL,
              paused_reason = NULL,
              updated_at = now()
        WHERE delivery.status_code = 'paused'
          AND delivery.target_id = $1::uuid
          AND delivery.paused_reason IN (
            'target_paused', 'target_disabled', 'auto_paused', 'global_disabled'
          )
          AND EXISTS (
            SELECT 1 FROM integration.webhook_settings settings
             WHERE settings.id = 1 AND settings.enabled
          )`,
      [targetId],
    );
  }

  private 校验地址(输入: { protocol: "http" | "https"; ip: string; port: number; path: string }): {
    ip: string;
  } {
    const 结果 = 校验Webhook目标地址({ ...输入, allowedCidrs: this.allowedCidrs });
    if (!结果.valid || !结果.normalizedIp) {
      throw new 应用错误("V3_WEBHOOK_TARGET_ADDRESS_INVALID", 结果.message, 400);
    }
    return { ip: 结果.normalizedIp };
  }

  private async 确认目标存在(client: PoolClient, targetId: string): Promise<void> {
    const result = await client.query(
      "SELECT 1 FROM integration.webhook_targets WHERE id = $1::uuid",
      [targetId],
    );
    if (!result.rowCount) {
      throw new 应用错误("V3_WEBHOOK_TARGET_NOT_FOUND", "Webhook 目标不存在。", 404);
    }
  }

  private async 写入审计(
    db: PoolClient,
    用户: Webhook管理用户,
    操作人: { id: string; username: string },
    动作: string,
    目标: string,
    变更后: Record<string, unknown>,
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit.audit_logs (
         created_at, request_id, actor_user_id, actor_username, actor_name, actor_role,
         module_code, action_code, target_type, target_name, result_code, message, after_json, extra_json
       ) VALUES (now(), $1, $2::uuid, $3, $3, 'superadmin', 'webhook_integration', $4,
                 'webhook_integration', $5, 'success', '业务事件外发配置操作', $6::jsonb, '{}'::jsonb)`,
      [用户.requestId, 操作人.id, 操作人.username, 动作, 目标, JSON.stringify(变更后)],
    );
  }
}

interface 目标行 {
  id: string;
  target_name: string;
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  secret_version: number;
  status_code: "enabled" | "paused" | "disabled";
  status_reason: string | null;
  effective_at: Date | null;
  row_version: string;
  failed_delivery_count: number;
  last_success_at: Date | null;
  last_failure_at: Date | null;
  last_http_status: number | null;
  last_error_summary: string | null;
  created_at: Date;
  updated_at: Date;
}

function 转换目标(row: 目标行): Webhook目标公开配置 {
  return {
    targetId: row.id,
    targetName: row.target_name,
    protocol: row.protocol,
    ip: row.ip,
    port: row.port,
    path: row.path,
    endpoint: `${row.protocol}://${row.ip}:${row.port}${row.path}`,
    statusCode: row.status_code,
    statusReason: row.status_reason || "",
    effectiveAt: 时间文本(row.effective_at),
    rowVersion: Number(row.row_version),
    secretConfigured: true,
    secretVersion: row.secret_version,
    failedDeliveryCount: row.failed_delivery_count,
    lastSuccessAt: 时间文本(row.last_success_at),
    lastFailureAt: 时间文本(row.last_failure_at),
    lastHttpStatus: row.last_http_status,
    lastErrorSummary: row.last_error_summary,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function 动作对应状态(
  action: "enable" | "disable" | "pause" | "resume",
): "enabled" | "paused" | "disabled" {
  if (action === "enable" || action === "resume") return "enabled";
  if (action === "pause") return "paused";
  return "disabled";
}

function 校验Webhook密钥明文(value: string): string {
  const 密钥 = String(value || "").trim();
  if (密钥.length < 8 || 密钥.length > 512) {
    throw new 应用错误(
      "V3_WEBHOOK_TARGET_SECRET_INVALID",
      "目标密钥长度必须为 8 至 512 个字符。",
      400,
    );
  }
  if (密钥.includes("\r") || 密钥.includes("\n") || 密钥.includes("\u0000")) {
    throw new 应用错误("V3_WEBHOOK_TARGET_SECRET_INVALID", "目标密钥不能包含换行或控制字符。", 400);
  }
  return 密钥;
}

function 时间文本(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function 是唯一约束冲突(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: string }).code === "23505",
  );
}
