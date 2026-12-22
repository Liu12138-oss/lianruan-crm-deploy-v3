import { randomUUID } from "node:crypto";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type 业务数据服务, 创建业务数据服务, type 当前业务用户 } from "../src/business-store.js";
import { 执行审计维护删除 } from "./审计维护清理.js";

const 数据库地址 = process.env.V3_TEST_DATABASE_URL;
const 描述真实数据库 = 数据库地址 ? describe.sequential : describe.skip;
const 测试标识 = randomUUID().slice(0, 8).toUpperCase();

let 连接池: Pool | null = null;
let 业务服务: 业务数据服务 | null = null;
let 区域编号 = "";
let 渠道编号 = "";
let 超级管理员编号 = "";
let 负责人编号 = "";
let 区管编号 = "";
let 负责人任职编号 = "";
let 区管任职编号 = "";
let 组织编号 = "";
let 客户编号 = "";
let 报备编号 = "";
let 商机编号 = "";

const 超级管理员: 当前业务用户 = {
  username: `webhook_flow_admin_${测试标识.toLowerCase()}`,
  displayName: `Webhook 链路超管 ${测试标识}`,
  roleCode: "superadmin",
  roleName: "超级管理员",
  dataScopeCode: "all",
};

function 获取连接池(): Pool {
  if (!连接池) throw new Error("Webhook 业务链路测试尚未初始化连接池。");
  return 连接池;
}

function 获取业务服务(): 业务数据服务 {
  if (!业务服务) throw new Error("Webhook 业务链路测试尚未初始化业务服务。");
  return 业务服务;
}

async function 准备业务夹具(): Promise<void> {
  if (!数据库地址) return;
  连接池 = new Pool({ connectionString: 数据库地址 });
  业务服务 = 创建业务数据服务({ databaseUrl: 数据库地址, customerDuplicateBlockEnabled: false });

  const 区域 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO org.regions (region_code, region_name, region_level, status_code)
     VALUES ($1, $2, 'region', 'active')
     RETURNING id::text AS id`,
    [`WEBHOOK-FLOW-${测试标识}`, `Webhook 链路区域 ${测试标识}`],
  );
  区域编号 = 区域.rows[0]?.id || "";

  const 管理员 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO iam.users (username, display_name, status_code, region_id)
     VALUES ($1, $2, 'active', $3::uuid)
     RETURNING id::text AS id`,
    [超级管理员.username, 超级管理员.displayName, 区域编号],
  );
  超级管理员编号 = 管理员.rows[0]?.id || "";
  await 获取连接池().query(
    `INSERT INTO iam.user_roles (user_id, role_id)
     SELECT $1::uuid, id FROM iam.roles WHERE role_code = 'superadmin' AND status_code = 'active'`,
    [超级管理员编号],
  );

  const 负责人 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO iam.users (username, display_name, status_code, region_id)
     VALUES ($1, 'Webhook 链路负责人', 'active', $2::uuid)
     RETURNING id::text AS id`,
    [`webhook_flow_owner_${测试标识.toLowerCase()}`, 区域编号],
  );
  负责人编号 = 负责人.rows[0]?.id || "";

  const 区管 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO iam.users (username, display_name, status_code, region_id)
     VALUES ($1, 'Webhook 链路区管', 'active', $2::uuid)
     RETURNING id::text AS id`,
    [`webhook_flow_manager_${测试标识.toLowerCase()}`, 区域编号],
  );
  区管编号 = 区管.rows[0]?.id || "";
  await 获取连接池().query(
    `INSERT INTO iam.user_roles (user_id, role_id)
     SELECT $1::uuid, id FROM iam.roles WHERE role_code = 'region_manager' AND status_code = 'active'`,
    [区管编号],
  );

  const 组织 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO org.org_units (unit_code, unit_name, region_id, status_code)
     VALUES ($1, $2, $3::uuid, 'active')
     RETURNING id::text AS id`,
    [`WEBHOOK-FLOW-ORG-${测试标识}`, `Webhook 链路组织 ${测试标识}`, 区域编号],
  );
  组织编号 = 组织.rows[0]?.id || "";
  const 负责人任职 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO org.staff_assignments (
       user_id, org_unit_id, position_id, is_primary, effective_at
     ) VALUES ($1::uuid, $2::uuid, NULL, true, now() - interval '1 day')
     RETURNING id::text AS id`,
    [负责人编号, 组织编号],
  );
  负责人任职编号 = 负责人任职.rows[0]?.id || "";
  const 区管任职 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO org.staff_assignments (
       user_id, org_unit_id, position_id, is_primary, effective_at
     ) VALUES ($1::uuid, $2::uuid, NULL, true, now() - interval '1 day')
     RETURNING id::text AS id`,
    [区管编号, 组织编号],
  );
  区管任职编号 = 区管任职.rows[0]?.id || "";
  await 获取连接池().query(
    `INSERT INTO org.manager_relations (
       subordinate_assignment_id, manager_assignment_id, relation_type, effective_at
     ) VALUES ($1::uuid, $2::uuid, 'direct', now() - interval '1 day')`,
    [负责人任职编号, 区管任职编号],
  );

  const 渠道 = await 获取连接池().query<{ id: string }>(
    `INSERT INTO channel.partners (
       partner_code, partner_name, normalized_name, partner_level_code, region_id, status_code
     ) VALUES ($1, $2, $3, 'secondary', $4::uuid, 'active')
     RETURNING id::text AS id`,
    [
      `WH-FLOW-${测试标识}`,
      `Webhook 链路渠道 ${测试标识}`,
      `webhook链路渠道${测试标识.toLowerCase()}`,
      区域编号,
    ],
  );
  渠道编号 = 渠道.rows[0]?.id || "";
  await 获取连接池().query(
    `INSERT INTO channel.partner_members (partner_id, user_id, member_role_code, status_code)
     VALUES ($1::uuid, $2::uuid, 'staff', 'active')`,
    [渠道编号, 负责人编号],
  );
}

async function 清理业务夹具(): Promise<void> {
  if (!连接池) return;
  if (客户编号 || 报备编号 || 商机编号) {
    await 连接池.query("DELETE FROM ops.outbox_events WHERE aggregate_id = ANY($1::uuid[])", [
      [客户编号, 报备编号, 商机编号].filter(Boolean),
    ]);
  }
  await 连接池.query(
    "DELETE FROM crm.opportunity_stage_history WHERE opportunity_id = NULLIF($1::text, '')::uuid",
    [商机编号],
  );
  await 连接池.query("DELETE FROM crm.opportunities WHERE id = NULLIF($1::text, '')::uuid", [
    商机编号,
  ]);
  await 连接池.query(
    "DELETE FROM crm.registration_events WHERE registration_id = NULLIF($1::text, '')::uuid",
    [报备编号],
  );
  await 连接池.query("DELETE FROM crm.registrations WHERE id = NULLIF($1::text, '')::uuid", [
    报备编号,
  ]);
  await 连接池.query("DELETE FROM crm.customers WHERE id = NULLIF($1::text, '')::uuid", [客户编号]);
  await 连接池.query(
    "DELETE FROM channel.partner_members WHERE partner_id = NULLIF($1::text, '')::uuid AND user_id = NULLIF($2::text, '')::uuid",
    [渠道编号, 负责人编号],
  );
  await 连接池.query(
    `DELETE FROM ops.approval_events
      WHERE approval_id IN (
        SELECT id FROM ops.approvals WHERE applicant_partner_id = NULLIF($1::text, '')::uuid
      )`,
    [渠道编号],
  );
  await 连接池.query(
    "DELETE FROM ops.approvals WHERE applicant_partner_id = NULLIF($1::text, '')::uuid",
    [渠道编号],
  );
  await 连接池.query("DELETE FROM channel.partners WHERE id = NULLIF($1::text, '')::uuid", [
    渠道编号,
  ]);
  await 连接池.query(
    "DELETE FROM org.manager_relations WHERE subordinate_assignment_id = ANY($1::uuid[])",
    [[负责人任职编号, 区管任职编号].filter(Boolean)],
  );
  await 连接池.query("DELETE FROM org.staff_assignments WHERE id = ANY($1::uuid[])", [
    [负责人任职编号, 区管任职编号].filter(Boolean),
  ]);
  await 连接池.query("DELETE FROM org.org_units WHERE id = NULLIF($1::text, '')::uuid", [组织编号]);
  await 连接池.query("DELETE FROM iam.user_roles WHERE user_id = ANY($1::uuid[])", [
    [超级管理员编号, 负责人编号, 区管编号].filter(Boolean),
  ]);
  await 连接池.query("DELETE FROM iam.users WHERE id = ANY($1::uuid[])", [
    [超级管理员编号, 负责人编号, 区管编号].filter(Boolean),
  ]);
  await 连接池.query("DELETE FROM org.regions WHERE id = NULLIF($1::text, '')::uuid", [区域编号]);
  await 执行审计维护删除(连接池, "actor_username = $1", [超级管理员.username]);
}

描述真实数据库("Webhook 业务链路真实 PostgreSQL 验收", () => {
  beforeAll(准备业务夹具);

  afterAll(async () => {
    await 清理业务夹具();
    await 连接池?.end();
  });

  it("报备通过、客户建立、商机创建与阶段推进均写入不可变外发快照", async () => {
    const 客户名称 = `Webhook 链路客户 ${测试标识}`;
    const 报备 = await 获取业务服务().创建报备(
      {
        customer: 客户名称,
        creditCode: `91370000${测试标识}AB`.slice(0, 18),
        contact: "链路验收联系人",
        phone: "13800138000",
        status: "approved",
        partnerId: 渠道编号,
        ownerUserId: 负责人编号,
      },
      超级管理员,
    );
    报备编号 = String(报备.id);
    const 客户结果 = await 获取连接池().query<{ customer_id: string }>(
      "SELECT customer_id::text AS customer_id FROM crm.registrations WHERE id = $1::uuid",
      [报备编号],
    );
    客户编号 = 客户结果.rows[0]?.customer_id || "";

    const 商机 = await 获取业务服务().创建商机(
      {
        registrationId: 报备编号,
        customer: 客户名称,
        name: `Webhook 链路商机 ${测试标识}`,
        amount: 321000,
        stage: "registered",
        assignedRegionManagerUserId: 区管编号,
      },
      超级管理员,
    );
    商机编号 = String(商机.id);

    for (const [阶段, 变更原因] of [
      ["budget", "推进到需求挖掘"],
      ["design", "推进到客户方案"],
      ["testing", "推进到 POC 试用"],
      ["70", "推进到立项推进"],
      ["negotiation", "推进到招投标"],
      ["won", "确认赢单"],
    ]) {
      await 获取业务服务().更新商机(
        商机编号,
        { stage: 阶段, changeReason: 变更原因, amount: 阶段 === "won" ? 350000 : 321000 },
        超级管理员,
      );
    }

    const 事件结果 = await 获取连接池().query<{
      event_type: string;
      aggregate_id: string;
      payload_json: Record<string, unknown>;
    }>(
      `SELECT event_type, aggregate_id::text AS aggregate_id, payload_json
         FROM ops.outbox_events
        WHERE aggregate_id = ANY($1::uuid[])
        ORDER BY created_at, id`,
      [[客户编号, 报备编号, 商机编号]],
    );
    const 事件类型 = 事件结果.rows.map((行) => 行.event_type);
    expect(事件类型).toEqual(
      expect.arrayContaining([
        "crm.customer.created",
        "crm.registration.approved",
        "crm.opportunity.created",
        "crm.opportunity.stage.changed",
        "crm.opportunity.won",
      ]),
    );

    const 创建商机事件 = 事件结果.rows.find((行) => 行.event_type === "crm.opportunity.created");
    const 商机快照 = 创建商机事件?.payload_json.webhookSnapshot as
      { data: { opportunity: Record<string, unknown> } } | undefined;
    expect(商机快照?.data.opportunity).toMatchObject({
      opportunityId: 商机编号,
      expectedAmount: 321000,
      customer: { customerId: 客户编号, contactPhone: "13800138000" },
      regionManager: { userId: 区管编号, displayName: "Webhook 链路区管" },
    });

    const 赢单事件 = 事件结果.rows.find((行) => 行.event_type === "crm.opportunity.won");
    const 赢单快照 = 赢单事件?.payload_json.webhookSnapshot as
      { data: { opportunity: Record<string, unknown> } } | undefined;
    expect(赢单快照?.data.opportunity).toMatchObject({
      opportunityId: 商机编号,
      statusCode: "won",
      expectedAmount: 350000,
    });
  });
});
