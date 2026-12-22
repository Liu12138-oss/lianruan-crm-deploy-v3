import { randomUUID } from "node:crypto";
import http from "node:http";

import { 加密Webhook目标密钥, 生成Webhook目标加密密钥 } from "@lianruan/config";
import type { 日志器 } from "@lianruan/shared";
import { 创建测试应用配置 } from "@lianruan/testing";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { 创建Webhook任务服务 } from "../src/webhook-worker.js";
import { 执行审计维护删除 } from "./审计维护清理.js";

const 数据库地址 = process.env.V3_TEST_DATABASE_URL;
const 描述真实数据库 = 数据库地址 ? describe.sequential : describe.skip;
const 加密密钥 = 生成Webhook目标加密密钥();
const 测试标识 = randomUUID().slice(0, 8);

let 管理连接池: Pool | null = null;
let 目标编号 = "";
let 接收服务: http.Server | null = null;
let 收到请求次数 = 0;
const 事件编号集合: string[] = [];

const 测试日志器: 日志器 = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return 测试日志器;
  },
  async flush() {},
};

function 获取管理连接池(): Pool {
  if (!管理连接池) throw new Error("Webhook 任务真实数据库测试尚未初始化连接池。");
  return 管理连接池;
}

async function 启动失败接收端(): Promise<number> {
  接收服务 = http.createServer((_req, res) => {
    收到请求次数 += 1;
    res.statusCode = 500;
    res.end("模拟接收端故障");
  });
  await new Promise<void>((resolve) => 接收服务?.listen(0, "127.0.0.1", resolve));
  const 地址 = 接收服务.address();
  if (!地址 || typeof 地址 === "string") throw new Error("Webhook 失败接收端未取得端口。");
  return 地址.port;
}

async function 创建启用目标和启停历史(端口: number): Promise<void> {
  const 密钥密文 = 加密Webhook目标密钥(
    "webhook-worker-postgresql-secret",
    Buffer.from(加密密钥, "base64"),
  );
  const 结果 = await 获取管理连接池().query<{ id: string }>(
    `INSERT INTO integration.webhook_targets (
       target_name, protocol, ip, port, path, cipher_text, nonce, auth_tag,
       secret_version, status_code, status_reason, effective_at, state_changed_at
     ) VALUES ($1, 'http', '127.0.0.1', $2, $3, $4, $5, $6, 1, 'enabled', '真实数据库自动暂停验收', now(), now())
     RETURNING id::text AS id`,
    [
      `Webhook 自动暂停验收目标 ${测试标识}`,
      端口,
      `/webhook/${测试标识}`,
      密钥密文.cipherText,
      密钥密文.nonce,
      密钥密文.authTag,
    ],
  );
  目标编号 = 结果.rows[0]?.id || "";
  if (!目标编号) throw new Error("创建 Webhook 自动暂停测试目标失败。");

  await 获取管理连接池().query(
    `UPDATE integration.webhook_settings
        SET enabled = true, effective_at = now() - interval '2 minutes',
            state_changed_at = now() - interval '2 minutes', row_version = row_version + 1
      WHERE id = 1`,
  );
  await 获取管理连接池().query(
    `UPDATE integration.webhook_event_settings
        SET enabled = true, effective_at = now() - interval '2 minutes',
            state_changed_at = now() - interval '2 minutes', row_version = row_version + 1
      WHERE event_code = 'crm.opportunity.created'`,
  );
  await 获取管理连接池().query(
    `INSERT INTO integration.webhook_activation_history (
       scope_type, scope_key, enabled, changed_at, reason
     ) VALUES
       ('global', '', true, now() - interval '2 minutes', '自动暂停验收启用全局'),
       ('event', 'crm.opportunity.created', true, now() - interval '2 minutes', '自动暂停验收启用事件')`,
  );
  await 获取管理连接池().query(
    `INSERT INTO integration.webhook_activation_history (
       scope_type, scope_key, enabled, changed_at, reason
     ) VALUES ('target', $1, true, now() - interval '2 minutes', '自动暂停验收启用目标')`,
    [目标编号],
  );
}

async function 写入五个业务事件(): Promise<void> {
  for (let 序号 = 1; 序号 <= 5; 序号 += 1) {
    const eventId = randomUUID();
    const aggregateId = randomUUID();
    事件编号集合.push(eventId);
    await 获取管理连接池().query(
      `INSERT INTO ops.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
       ) VALUES ($1::uuid, 'crm.opportunity.created', 'opportunity', $2::uuid, $3::jsonb, 'pending', now())`,
      [
        eventId,
        aggregateId,
        JSON.stringify({
          webhookSnapshot: {
            eventVersion: 1,
            businessNo: `OPP-AUTO-${测试标识}-${序号}`,
            actor: { userId: "", username: "system", displayName: "系统" },
            data: {
              opportunity: {
                opportunityId: aggregateId,
                opportunityName: `自动暂停验收商机 ${序号}`,
              },
            },
          },
        }),
      ],
    );
  }
}

async function 屏蔽测试库既有发件箱事件(): Promise<void> {
  await 获取管理连接池().query(
    `INSERT INTO integration.webhook_event_consumptions (
       source_event_id, event_code, event_version, aggregate_type, aggregate_id,
       occurred_at, envelope_json, payload_sha256, status_code, target_count, error_summary,
       created_at, updated_at
     )
     SELECT event.id, event.event_type, 1, event.aggregate_type, event.aggregate_id,
            event.created_at, NULL, repeat('0', 64), 'ignored', 0,
            '自动暂停验收前屏蔽既有测试事件。', now(), now()
       FROM ops.outbox_events event
      WHERE event.event_type = ANY($1::text[])
        AND NOT EXISTS (
          SELECT 1 FROM integration.webhook_event_consumptions consumption
           WHERE consumption.source_event_id = event.id
        )
     ON CONFLICT (source_event_id) DO NOTHING`,
    [
      [
        "crm.registration.approved",
        "crm.customer.created",
        "crm.customer.updated",
        "crm.opportunity.created",
        "crm.opportunity.updated",
        "crm.opportunity.stage.changed",
        "crm.opportunity.won",
        "crm.opportunity.lost",
        "crm.opportunity.followup.created",
        "crm.order.confirmed",
        "crm.order.status.changed",
      ],
    ],
  );
}

async function 清理测试事实(): Promise<void> {
  if (!管理连接池) return;
  if (目标编号) {
    await 管理连接池.query(
      `DELETE FROM integration.webhook_delivery_attempts
        WHERE delivery_id IN (
          SELECT id FROM integration.webhook_deliveries WHERE target_id = $1::uuid
        )`,
      [目标编号],
    );
    await 管理连接池.query(
      "DELETE FROM integration.webhook_deliveries WHERE target_id = $1::uuid",
      [目标编号],
    );
  }
  if (事件编号集合.length) {
    await 管理连接池.query(
      "DELETE FROM integration.webhook_event_consumptions WHERE source_event_id = ANY($1::uuid[])",
      [事件编号集合],
    );
    await 管理连接池.query("DELETE FROM ops.outbox_events WHERE id = ANY($1::uuid[])", [
      事件编号集合,
    ]);
  }
  if (目标编号) {
    await 管理连接池.query(
      "DELETE FROM integration.webhook_activation_history WHERE scope_key = $1",
      [目标编号],
    );
    await 执行审计维护删除(管理连接池, "target_id = $1", [目标编号]);
    await 管理连接池.query("DELETE FROM integration.webhook_targets WHERE id = $1::uuid", [
      目标编号,
    ]);
  }
  await 管理连接池.query(
    "DELETE FROM integration.webhook_activation_history WHERE scope_type IN ('global', 'event')",
  );
  await 管理连接池.query(
    `UPDATE integration.webhook_settings
        SET enabled = false, effective_at = NULL, state_changed_at = now()
      WHERE id = 1`,
  );
  await 管理连接池.query(
    `UPDATE integration.webhook_event_settings
        SET enabled = false, effective_at = NULL, state_changed_at = now()`,
  );
}

描述真实数据库("Webhook 任务真实 PostgreSQL 验收", () => {
  beforeAll(async () => {
    if (!数据库地址) return;
    管理连接池 = new Pool({ connectionString: 数据库地址 });
    await 清理测试事实();
    await 屏蔽测试库既有发件箱事件();
  });

  afterAll(async () => {
    await 清理测试事实();
    await 管理连接池?.end();
    await new Promise<void>(
      (resolve, reject) =>
        接收服务?.close((错误) => (错误 ? reject(错误) : resolve())) || resolve(),
    );
  });

  it("连续五次完整投递最终失败后自动暂停目标，并停止后续领取", async () => {
    const 端口 = await 启动失败接收端();
    await 创建启用目标和启停历史(端口);
    await 写入五个业务事件();

    const config = 创建测试应用配置({
      DATABASE_URL: 数据库地址 || "",
      WEBHOOK_WORKER_ENABLED: "true",
      WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY: 加密密钥,
      WEBHOOK_POLL_INTERVAL_MS: "60000",
      WEBHOOK_CLAIM_BATCH_SIZE: "50",
      WEBHOOK_MAX_ATTEMPTS: "1",
      WEBHOOK_FAILURE_PAUSE_THRESHOLD: "5",
      WEBHOOK_MAX_CONCURRENCY_PER_TARGET: "1",
      WEBHOOK_REQUEST_TIMEOUT_MS: "2000",
    });
    const 服务 = await 创建Webhook任务服务(config, 测试日志器);
    await 服务.start();
    await 服务.close();

    const 目标 = await 获取管理连接池().query<{
      status_code: string;
      failed_delivery_count: number;
      status_reason: string | null;
    }>(
      `SELECT status_code, failed_delivery_count, status_reason
         FROM integration.webhook_targets WHERE id = $1::uuid`,
      [目标编号],
    );
    expect(目标.rows[0]).toMatchObject({ status_code: "paused", failed_delivery_count: 5 });
    expect(目标.rows[0]?.status_reason).toContain("连续 5 次");
    expect(收到请求次数).toBe(5);

    const 投递 = await 获取管理连接池().query<{ status_code: string; count: string }>(
      `SELECT status_code, count(*)::text AS count
         FROM integration.webhook_deliveries
        WHERE target_id = $1::uuid
        GROUP BY status_code`,
      [目标编号],
    );
    expect(投递.rows).toEqual([{ status_code: "failed", count: "5" }]);

    const 启停历史 = await 获取管理连接池().query<{ enabled: boolean }>(
      `SELECT enabled FROM integration.webhook_activation_history
        WHERE scope_type = 'target' AND scope_key = $1
        ORDER BY changed_at DESC, id DESC LIMIT 1`,
      [目标编号],
    );
    expect(启停历史.rows[0]?.enabled).toBe(false);

    const 审计 = await 获取管理连接池().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit.audit_logs
        WHERE target_id = $1 AND action_code = 'auto_pause_target'`,
      [目标编号],
    );
    expect(审计.rows[0]?.count).toBe("1");
  });
});
