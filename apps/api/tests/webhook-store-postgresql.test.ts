import { randomUUID } from "node:crypto";

import { 生成Webhook目标加密密钥 } from "@lianruan/config";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Webhook管理服务, 创建Webhook管理服务 } from "../src/webhook-store.js";

const 数据库地址 = process.env.V3_TEST_DATABASE_URL;
const 描述真实数据库 = 数据库地址 ? describe.sequential : describe.skip;
const 测试用户名 = `webhook_store_pg_${randomUUID().slice(0, 8)}`;
const 加密密钥 = 生成Webhook目标加密密钥();
const 允许网段 = ["10.0.0.0/8"];

let 连接池: Pool | null = null;
let 无密钥服务: Webhook管理服务;
let 加密服务: Webhook管理服务;
let 操作用户: { id: string; username: string };
let 测试目标编号 = "";
let 测试事件编号 = "";

const 管理用户 = {
  username: 测试用户名,
  requestId: randomUUID(),
};

function 获取连接池(): Pool {
  if (!连接池) throw new Error("Webhook 真实数据库测试尚未初始化连接池。");
  return 连接池;
}

async function 创建超级管理员(): Promise<{ id: string; username: string }> {
  const result = await 获取连接池().query<{ id: string; username: string }>(
    `INSERT INTO iam.users (username, display_name, status_code)
     VALUES ($1, 'Webhook 真实数据库测试超管', 'active')
     ON CONFLICT (username) DO UPDATE SET status_code = 'active', updated_at = now()
     RETURNING id::text AS id, username::text AS username`,
    [测试用户名],
  );
  const 用户 = result.rows[0];
  if (!用户) throw new Error("创建 Webhook 测试超管失败。");
  await 获取连接池().query(
    `INSERT INTO iam.user_roles (user_id, role_id)
     SELECT $1::uuid, id FROM iam.roles WHERE role_code = 'superadmin' AND status_code = 'active'
     ON CONFLICT DO NOTHING`,
    [用户.id],
  );
  return 用户;
}

async function 创建投递事实(statusCode: "pending" | "retry_wait" = "pending"): Promise<string> {
  const eventId = randomUUID();
  const consumptionId = randomUUID();
  const deliveryId = randomUUID();
  const aggregateId = randomUUID();
  const envelope = {
    eventId,
    eventType: "crm.opportunity.created",
    eventVersion: 1,
    occurredAt: new Date().toISOString(),
    aggregateType: "opportunity",
    aggregateId,
    businessNo: `OPP-${eventId.slice(0, 8)}`,
    actor: { userId: "", username: 测试用户名, displayName: "Webhook 测试超管" },
    data: { opportunity: { opportunityId: aggregateId } },
  };
  await 获取连接池().query(
    `INSERT INTO ops.outbox_events (
       id, event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
     ) VALUES ($1::uuid, 'crm.opportunity.created', 'opportunity', $2::uuid, $3::jsonb, 'sent', now())`,
    [eventId, aggregateId, JSON.stringify({ webhookSnapshot: envelope })],
  );
  await 获取连接池().query(
    `INSERT INTO integration.webhook_event_consumptions (
       id, source_event_id, event_code, event_version, aggregate_type, aggregate_id,
       occurred_at, envelope_json, payload_sha256, status_code, target_count, created_at, updated_at
     ) VALUES ($1::uuid, $2::uuid, 'crm.opportunity.created', 1, 'opportunity', $3::uuid,
               now(), $4::jsonb, repeat('a', 64), 'materialized', 1, now(), now())`,
    [consumptionId, eventId, aggregateId, JSON.stringify(envelope)],
  );
  await 获取连接池().query(
    `INSERT INTO integration.webhook_deliveries (
       id, event_consumption_id, target_id, source_event_id, event_code,
       status_code, next_attempt_at, created_at, updated_at
     ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'crm.opportunity.created',
               $5, now(), now(), now())`,
    [deliveryId, consumptionId, 测试目标编号, eventId, statusCode],
  );
  测试事件编号 = eventId;
  return deliveryId;
}

async function 读取投递(deliveryId: string): Promise<{
  status_code: string;
  resume_status_code: string | null;
  paused_reason: string | null;
}> {
  const result = await 获取连接池().query<{
    status_code: string;
    resume_status_code: string | null;
    paused_reason: string | null;
  }>(
    `SELECT status_code, resume_status_code, paused_reason
       FROM integration.webhook_deliveries WHERE id = $1::uuid`,
    [deliveryId],
  );
  const delivery = result.rows[0];
  if (!delivery) throw new Error("未找到 Webhook 测试投递事实。");
  return delivery;
}

async function 清理测试事实(): Promise<void> {
  if (!连接池) return;
  if (测试目标编号) {
    await 连接池.query(
      `DELETE FROM integration.webhook_delivery_attempts
        WHERE delivery_id IN (
          SELECT id FROM integration.webhook_deliveries WHERE target_id = $1::uuid
        )`,
      [测试目标编号],
    );
    await 连接池.query("DELETE FROM integration.webhook_deliveries WHERE target_id = $1::uuid", [
      测试目标编号,
    ]);
  }
  if (测试事件编号) {
    await 连接池.query(
      "DELETE FROM integration.webhook_event_consumptions WHERE source_event_id = $1::uuid",
      [测试事件编号],
    );
    await 连接池.query("DELETE FROM ops.outbox_events WHERE id = $1::uuid", [测试事件编号]);
  }
  if (测试目标编号) {
    await 连接池.query("DELETE FROM integration.webhook_activation_history WHERE scope_key = $1", [
      测试目标编号,
    ]);
    await 连接池.query("DELETE FROM integration.webhook_targets WHERE id = $1::uuid", [
      测试目标编号,
    ]);
  }
  await 连接池.query(
    "DELETE FROM integration.webhook_activation_history WHERE scope_type IN ('global', 'event')",
  );
  await 连接池.query(
    `UPDATE integration.webhook_settings
        SET enabled = false, effective_at = NULL, state_changed_at = now(), row_version = 1
      WHERE id = 1`,
  );
  await 连接池.query(
    `UPDATE integration.webhook_event_settings
        SET enabled = false, effective_at = NULL, state_changed_at = now(), row_version = 1`,
  );
}

描述真实数据库("Webhook 管理服务真实 PostgreSQL 验收", () => {
  beforeAll(async () => {
    if (!数据库地址) return;
    连接池 = new Pool({ connectionString: 数据库地址 });
    await 清理测试事实();
    操作用户 = await 创建超级管理员();
    无密钥服务 = 创建Webhook管理服务({ pool: 连接池, allowedCidrs: 允许网段 });
    加密服务 = 创建Webhook管理服务({
      pool: 连接池,
      encryptionKey: 加密密钥,
      allowedCidrs: 允许网段,
    });
  });

  afterAll(async () => {
    await 清理测试事实();
    if (连接池) {
      await 连接池.query("DELETE FROM iam.user_roles WHERE user_id = $1::uuid", [操作用户.id]);
      await 连接池.query("DELETE FROM iam.users WHERE id = $1::uuid", [操作用户.id]);
    }
    await 连接池?.end();
  });

  it("缺少部署加密密钥时仍可读取概览", async () => {
    const 概览 = await 无密钥服务.查询概览(管理用户);
    const 目标统计 = await 获取连接池().query<{ count: string }>(
      "SELECT count(*)::text AS count FROM integration.webhook_targets",
    );

    expect(概览.global.enabled).toBe(false);
    expect(概览.events).toHaveLength(11);
    expect(概览.targets).toHaveLength(Number(目标统计.rows[0]?.count || 0));
    for (const 目标 of 概览.targets) {
      expect(目标).not.toHaveProperty("cipherText");
      expect(目标).not.toHaveProperty("nonce");
      expect(目标).not.toHaveProperty("authTag");
    }
  });

  it("目标暂停、全局停用和恢复会同步暂停或继续已建立的投递事实", async () => {
    const 目标 = await 加密服务.新增目标(管理用户, {
      targetName: "渠道项目交付平台",
      protocol: "http",
      ip: "10.9.86.67",
      port: 18080,
      path: `/webhook/crm/${randomUUID()}`,
      secret: "webhook-postgresql-secret",
      confirm: true,
    });
    测试目标编号 = 目标.targetId;
    const 启用目标 = await 加密服务.切换目标状态(管理用户, 目标.targetId, {
      action: "enable",
      reason: "真实数据库验收启用",
      rowVersion: 目标.rowVersion,
      confirm: true,
    });
    await 加密服务.更新全局开关(管理用户, { enabled: true, confirm: true });
    await 加密服务.更新事件设置(管理用户, {
      events: [{ eventCode: "crm.opportunity.created", enabled: true }],
      confirm: true,
    });

    const deliveryId = await 创建投递事实();
    expect(await 读取投递(deliveryId)).toMatchObject({
      status_code: "pending",
      resume_status_code: null,
      paused_reason: null,
    });

    await 加密服务.更新全局开关(管理用户, { enabled: false, confirm: true });
    expect(await 读取投递(deliveryId)).toEqual({
      status_code: "paused",
      resume_status_code: "pending",
      paused_reason: "global_disabled",
    });

    await 加密服务.更新全局开关(管理用户, { enabled: true, confirm: true });
    expect(await 读取投递(deliveryId)).toEqual({
      status_code: "pending",
      resume_status_code: null,
      paused_reason: null,
    });

    const 暂停目标 = await 加密服务.切换目标状态(管理用户, 目标.targetId, {
      action: "pause",
      reason: "真实数据库验收暂停",
      rowVersion: 启用目标.rowVersion,
      confirm: true,
    });
    expect(await 读取投递(deliveryId)).toEqual({
      status_code: "paused",
      resume_status_code: "pending",
      paused_reason: "target_paused",
    });

    await 加密服务.切换目标状态(管理用户, 目标.targetId, {
      action: "resume",
      reason: "真实数据库验收恢复",
      rowVersion: 暂停目标.rowVersion,
      confirm: true,
    });
    expect(await 读取投递(deliveryId)).toEqual({
      status_code: "pending",
      resume_status_code: null,
      paused_reason: null,
    });

    const 历史 = await 获取连接池().query<{
      scope_type: string;
      scope_key: string;
      enabled: boolean;
    }>(
      `SELECT scope_type, scope_key, enabled
         FROM integration.webhook_activation_history
        WHERE (scope_type = 'global' AND scope_key = '')
           OR (scope_type = 'event' AND scope_key = 'crm.opportunity.created')
           OR (scope_type = 'target' AND scope_key = $1)
        ORDER BY changed_at, id`,
      [目标.targetId],
    );
    expect(历史.rows).toEqual(
      expect.arrayContaining([
        { scope_type: "global", scope_key: "", enabled: true },
        { scope_type: "global", scope_key: "", enabled: false },
        { scope_type: "event", scope_key: "crm.opportunity.created", enabled: true },
        { scope_type: "target", scope_key: 目标.targetId, enabled: true },
        { scope_type: "target", scope_key: 目标.targetId, enabled: false },
      ]),
    );
  });
});
