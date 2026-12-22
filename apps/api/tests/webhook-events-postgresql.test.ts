import { randomUUID } from "node:crypto";

import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  写入商机Webhook事件,
  写入商机跟进Webhook事件,
  写入客户Webhook事件,
  写入报备Webhook事件,
  写入订单Webhook事件,
} from "../src/webhook-events.js";

const 数据库地址 = process.env.V3_TEST_DATABASE_URL;
const 描述真实数据库 = 数据库地址 ? describe.sequential : describe.skip;
const 测试标识 = randomUUID().slice(0, 8);

let 连接池: Pool | null = null;
let 区域编号 = "";
let 渠道编号 = "";
let 负责人编号 = "";
let 区管编号 = "";
let 负责人任职编号 = "";
let 区管任职编号 = "";
let 客户编号 = "";
let 报备编号 = "";
let 商机编号 = "";
let 报价编号 = "";
let 订单编号 = "";
let 跟进编号 = "";

const 测试用户 = {
  userId: "",
  username: `webhook_event_${测试标识}`,
  displayName: "Webhook 事件验收用户",
};

function 获取连接池(): Pool {
  if (!连接池) throw new Error("Webhook 事件真实数据库测试尚未初始化连接池。");
  return 连接池;
}

async function 准备事件夹具(client: PoolClient): Promise<void> {
  const 区域 = await client.query<{ id: string }>(
    `INSERT INTO org.regions (region_code, region_name, region_level, status_code)
     VALUES ($1, $2, 'region', 'active')
     RETURNING id::text AS id`,
    [`WEBHOOK-${测试标识}`, `Webhook 验收区域 ${测试标识}`],
  );
  区域编号 = 区域.rows[0]?.id || "";

  const 负责人 = await client.query<{ id: string }>(
    `INSERT INTO iam.users (username, display_name, status_code, region_id)
     VALUES ($1, 'Webhook 事件负责人', 'active', $2::uuid)
     RETURNING id::text AS id`,
    [`webhook_owner_${测试标识}`, 区域编号],
  );
  负责人编号 = 负责人.rows[0]?.id || "";
  测试用户.userId = 负责人编号;

  const 区管 = await client.query<{ id: string }>(
    `INSERT INTO iam.users (username, display_name, status_code, region_id)
     VALUES ($1, 'Webhook 验收区管', 'active', $2::uuid)
     RETURNING id::text AS id`,
    [`webhook_region_manager_${测试标识}`, 区域编号],
  );
  区管编号 = 区管.rows[0]?.id || "";
  await client.query(
    `INSERT INTO iam.user_roles (user_id, role_id)
     SELECT $1::uuid, id FROM iam.roles WHERE role_code = 'region_manager' AND status_code = 'active'
     ON CONFLICT DO NOTHING`,
    [区管编号],
  );

  const 组织 = await client.query<{ id: string }>(
    `INSERT INTO org.org_units (unit_code, unit_name, region_id, status_code)
     VALUES ($1, $2, $3::uuid, 'active')
     RETURNING id::text AS id`,
    [`WEBHOOK-ORG-${测试标识}`, `Webhook 验收组织 ${测试标识}`, 区域编号],
  );
  const 组织编号 = 组织.rows[0]?.id || "";
  const 负责人任职 = await client.query<{ id: string }>(
    `INSERT INTO org.staff_assignments (
       user_id, org_unit_id, position_id, is_primary, effective_at
     ) VALUES ($1::uuid, $2::uuid, NULL, true, now() - interval '1 day')
     RETURNING id::text AS id`,
    [负责人编号, 组织编号],
  );
  负责人任职编号 = 负责人任职.rows[0]?.id || "";
  const 区管任职 = await client.query<{ id: string }>(
    `INSERT INTO org.staff_assignments (
       user_id, org_unit_id, position_id, is_primary, effective_at
     ) VALUES ($1::uuid, $2::uuid, NULL, true, now() - interval '1 day')
     RETURNING id::text AS id`,
    [区管编号, 组织编号],
  );
  区管任职编号 = 区管任职.rows[0]?.id || "";
  await client.query(
    `INSERT INTO org.manager_relations (
       subordinate_assignment_id, manager_assignment_id, relation_type, effective_at
     ) VALUES ($1::uuid, $2::uuid, 'direct', now() - interval '1 day')`,
    [负责人任职编号, 区管任职编号],
  );

  const 渠道 = await client.query<{ id: string }>(
    `INSERT INTO channel.partners (
       partner_code, partner_name, normalized_name, partner_level_code, region_id, status_code
     ) VALUES ($1, $2, $3, 'secondary', $4::uuid, 'active')
     RETURNING id::text AS id`,
    [`WH-${测试标识}`, `Webhook 验收渠道 ${测试标识}`, `webhook验收渠道${测试标识}`, 区域编号],
  );
  渠道编号 = 渠道.rows[0]?.id || "";

  const 客户 = await client.query<{ id: string }>(
    `INSERT INTO crm.customers (
       customer_name, normalized_name, credit_code, region_id, owner_user_id, owner_partner_id,
       status_code, extra_json
     ) VALUES ($1, $2, $3, $4::uuid, $5::uuid, $6::uuid, 'active', $7::jsonb)
     RETURNING id::text AS id`,
    [
      `Webhook 验收客户 ${测试标识}`,
      `webhook验收客户${测试标识}`,
      `91370000${测试标识.toUpperCase()}`,
      区域编号,
      负责人编号,
      渠道编号,
      JSON.stringify({
        customerNo: `CUS-${测试标识}`,
        contactName: "张验收",
        contactPhone: "13800138000",
        contactEmail: "webhook-acceptance@example.invalid",
        registeredAddress: "山东省济南市验收路 1 号",
        attachments: [{ fileName: "客户附件.pdf", storagePath: "/secret/customer.pdf" }],
      }),
    ],
  );
  客户编号 = 客户.rows[0]?.id || "";

  const 报备 = await client.query<{ id: string }>(
    `INSERT INTO crm.registrations (
       registration_no, customer_id, partner_id, owner_user_id, region_id,
       status_code, submitted_at, approved_at, extra_json
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'approved', now(), now(), $6::jsonb)
     RETURNING id::text AS id`,
    [
      `REG-${测试标识}`,
      客户编号,
      渠道编号,
      负责人编号,
      区域编号,
      JSON.stringify({
        protectionExpiresAt: "2027-05-12T00:00:00.000Z",
        attachments: [{ fileName: "报备附件.pdf", filePath: "/secret/registration.pdf" }],
      }),
    ],
  );
  报备编号 = 报备.rows[0]?.id || "";

  const 商机 = await client.query<{ id: string }>(
    `INSERT INTO crm.opportunities (
       opportunity_no, customer_id, registration_id, partner_id, owner_user_id, region_id,
       stage_code, raw_stage_name, status_code, expected_amount, extra_json
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
               'solution', '方案确认', 'active', 880000, $7::jsonb)
     RETURNING id::text AS id`,
    [
      `OPP-${测试标识}`,
      客户编号,
      报备编号,
      渠道编号,
      负责人编号,
      区域编号,
      JSON.stringify({
        name: `Webhook 验收商机 ${测试标识}`,
        expectedClose: "2027-03-31",
        source: "渠道报备",
        attachments: [{ fileName: "商机附件.pdf", url: "/secret/opportunity.pdf" }],
      }),
    ],
  );
  商机编号 = 商机.rows[0]?.id || "";

  const 跟进 = await client.query<{ id: string }>(
    `INSERT INTO crm.opportunity_followups (
       opportunity_id, actor_user_id, followup_at, content, next_action_at, extra_json
     ) VALUES ($1::uuid, $2::uuid, now(), '完成方案评审', now() + interval '7 days', $3::jsonb)
     RETURNING id::text AS id`,
    [
      商机编号,
      负责人编号,
      JSON.stringify({
        method: "现场会议",
        nextStep: "提交商务报价",
        attachments: [{ fileName: "跟进附件.pdf", filePath: "/secret/followup.pdf" }],
      }),
    ],
  );
  跟进编号 = 跟进.rows[0]?.id || "";

  const 报价 = await client.query<{ id: string }>(
    `INSERT INTO crm.quotes (
       quote_no, opportunity_id, customer_id, partner_id, owner_user_id, region_id,
       status_code, total_amount, discount_amount
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, 'approved', 880000, 0)
     RETURNING id::text AS id`,
    [`QUO-${测试标识}`, 商机编号, 客户编号, 渠道编号, 负责人编号, 区域编号],
  );
  报价编号 = 报价.rows[0]?.id || "";

  const 订单 = await client.query<{ id: string }>(
    `INSERT INTO crm.orders (
       order_no, quote_id, customer_id, partner_id, owner_user_id, status_code,
       total_amount, shipment_amount, region_confirmed_by_user_id, region_confirmed_at,
       region_confirmed_username, extra_json
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'confirmed',
               868000, 860000, $6::uuid, now(), $7, $8::jsonb)
     RETURNING id::text AS id`,
    [
      `ORD-${测试标识}`,
      报价编号,
      客户编号,
      渠道编号,
      负责人编号,
      区管编号,
      `webhook_region_manager_${测试标识}`,
      JSON.stringify({
        contractAttachments: [{ fileName: "合同附件.pdf", storagePath: "/secret/contract.pdf" }],
      }),
    ],
  );
  订单编号 = 订单.rows[0]?.id || "";
}

async function 写入十一类事件(client: PoolClient): Promise<void> {
  await 写入客户Webhook事件(client, {
    eventType: "crm.customer.created",
    customerId: 客户编号,
    user: 测试用户,
    changeReason: "验收创建客户",
  });
  await 写入客户Webhook事件(client, {
    eventType: "crm.customer.updated",
    customerId: 客户编号,
    user: 测试用户,
    changeReason: "验收更新客户",
    changedFields: ["contactPhone", "registeredAddress"],
  });
  await 写入报备Webhook事件(client, {
    registrationId: 报备编号,
    user: 测试用户,
    changeReason: "验收报备通过",
  });
  for (const 事件类型 of [
    "crm.opportunity.created",
    "crm.opportunity.updated",
    "crm.opportunity.stage.changed",
    "crm.opportunity.won",
    "crm.opportunity.lost",
  ] as const) {
    await 写入商机Webhook事件(client, {
      eventType: 事件类型,
      opportunityId: 商机编号,
      user: 测试用户,
      changeReason: `验收 ${事件类型}`,
      changedFields: 事件类型 === "crm.opportunity.updated" ? ["expectedAmount"] : [],
    });
  }
  await 写入商机跟进Webhook事件(client, {
    opportunityId: 商机编号,
    followupId: 跟进编号,
    user: 测试用户,
    changeReason: "验收新增跟进",
  });
  await 写入订单Webhook事件(client, {
    orderId: 订单编号,
    eventType: "crm.order.confirmed",
    user: 测试用户,
    changeReason: "验收订单确认",
    internalPayload: { status: "confirmed" },
  });
  await 写入订单Webhook事件(client, {
    orderId: 订单编号,
    eventType: "crm.order.status.changed",
    user: 测试用户,
    changeReason: "验收订单发货",
    internalPayload: { fromStatus: "confirmed", toStatus: "shipped" },
  });
}

async function 清理事件夹具(): Promise<void> {
  if (!连接池) return;
  if (客户编号 || 报备编号 || 商机编号 || 订单编号) {
    await 连接池.query("DELETE FROM ops.outbox_events WHERE aggregate_id = ANY($1::uuid[])", [
      [客户编号, 报备编号, 商机编号, 订单编号].filter(Boolean),
    ]);
  }
  await 连接池.query("DELETE FROM crm.orders WHERE id = $1::uuid", [订单编号]);
  await 连接池.query("DELETE FROM crm.quotes WHERE id = $1::uuid", [报价编号]);
  await 连接池.query("DELETE FROM crm.opportunity_followups WHERE id = $1::uuid", [跟进编号]);
  await 连接池.query("DELETE FROM crm.opportunities WHERE id = $1::uuid", [商机编号]);
  await 连接池.query("DELETE FROM crm.registrations WHERE id = $1::uuid", [报备编号]);
  await 连接池.query("DELETE FROM crm.customers WHERE id = $1::uuid", [客户编号]);
  await 连接池.query("DELETE FROM channel.partners WHERE id = $1::uuid", [渠道编号]);
  await 连接池.query(
    "DELETE FROM org.manager_relations WHERE subordinate_assignment_id = ANY($1::uuid[])",
    [[负责人任职编号, 区管任职编号].filter(Boolean)],
  );
  await 连接池.query("DELETE FROM org.staff_assignments WHERE id = ANY($1::uuid[])", [
    [负责人任职编号, 区管任职编号].filter(Boolean),
  ]);
  await 连接池.query("DELETE FROM org.org_units WHERE unit_code = $1", [`WEBHOOK-ORG-${测试标识}`]);
  await 连接池.query("DELETE FROM iam.user_roles WHERE user_id = ANY($1::uuid[])", [
    [负责人编号, 区管编号].filter(Boolean),
  ]);
  await 连接池.query("DELETE FROM iam.users WHERE id = ANY($1::uuid[])", [
    [负责人编号, 区管编号].filter(Boolean),
  ]);
  await 连接池.query("DELETE FROM org.regions WHERE id = $1::uuid", [区域编号]);
}

描述真实数据库("Webhook 业务事件真实 PostgreSQL 契约", () => {
  beforeAll(async () => {
    if (!数据库地址) return;
    连接池 = new Pool({ connectionString: 数据库地址 });
    const client = await 连接池.connect();
    try {
      await 准备事件夹具(client);
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    await 清理事件夹具();
    await 连接池?.end();
  });

  it("十一类事件均生成最新值快照，包含区管、金额和手机号且不携带附件", async () => {
    const client = await 获取连接池().connect();
    try {
      await 写入十一类事件(client);
    } finally {
      client.release();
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
      [[客户编号, 报备编号, 商机编号, 订单编号]],
    );
    expect(事件结果.rows.map((行) => 行.event_type).sort()).toEqual(
      [
        "crm.customer.created",
        "crm.customer.updated",
        "crm.registration.approved",
        "crm.opportunity.created",
        "crm.opportunity.updated",
        "crm.opportunity.stage.changed",
        "crm.opportunity.won",
        "crm.opportunity.lost",
        "crm.opportunity.followup.created",
        "crm.order.confirmed",
        "crm.order.status.changed",
      ].sort(),
    );

    const 事件映射 = new Map(事件结果.rows.map((行) => [行.event_type, 行.payload_json]));
    for (const [事件类型, 载荷] of 事件映射) {
      expect(载荷.webhookSnapshot, 事件类型).toMatchObject({
        eventVersion: 1,
        actor: {
          userId: 负责人编号,
          username: 测试用户.username,
          displayName: 测试用户.displayName,
        },
      });
      expect(typeof (载荷.webhookSnapshot as { businessNo?: unknown }).businessNo).toBe("string");
    }

    const 客户创建 = 事件映射.get("crm.customer.created") as {
      webhookSnapshot: { data: { customer: Record<string, unknown> } };
    };
    expect(客户创建.webhookSnapshot.data.customer).toMatchObject({
      customerId: 客户编号,
      contactName: "张验收",
      contactPhone: "13800138000",
      registeredAddress: "山东省济南市验收路 1 号",
    });

    const 客户更新 = 事件映射.get("crm.customer.updated") as {
      webhookSnapshot: { data: { audit: { changedFields: string[] } } };
    };
    expect(客户更新.webhookSnapshot.data.audit.changedFields).toEqual([
      "contactPhone",
      "registeredAddress",
    ]);

    const 报备通过 = 事件映射.get("crm.registration.approved") as {
      registrationId: string;
      toStatus: string;
      webhookSnapshot: { data: { registration: Record<string, unknown> } };
    };
    expect(报备通过).toMatchObject({ registrationId: 报备编号, toStatus: "approved" });

    const 商机创建 = 事件映射.get("crm.opportunity.created") as {
      webhookSnapshot: { data: { opportunity: Record<string, unknown> } };
    };
    expect(商机创建.webhookSnapshot.data.opportunity).toMatchObject({
      opportunityId: 商机编号,
      opportunityNo: `OPP-${测试标识}`,
      expectedAmount: 880000,
      customer: {
        customerId: 客户编号,
        contactPhone: "13800138000",
      },
      regionManager: {
        userId: 区管编号,
        username: `webhook_region_manager_${测试标识}`,
        displayName: "Webhook 验收区管",
      },
    });

    const 跟进事件 = 事件映射.get("crm.opportunity.followup.created") as {
      webhookSnapshot: { data: { followup: Record<string, unknown> } };
    };
    expect(跟进事件.webhookSnapshot.data.followup).toMatchObject({
      followupId: 跟进编号,
      content: "完成方案评审",
      method: "现场会议",
      nextStep: "提交商务报价",
    });

    const 订单确认 = 事件映射.get("crm.order.confirmed") as {
      orderId: string;
      status: string;
      webhookSnapshot: { data: { order: Record<string, unknown> } };
    };
    expect(订单确认).toMatchObject({ orderId: 订单编号, status: "confirmed" });
    expect(订单确认.webhookSnapshot.data.order).toMatchObject({
      orderId: 订单编号,
      orderNo: `ORD-${测试标识}`,
      totalAmount: 868000,
      shipmentAmount: 860000,
      customer: { contactPhone: "13800138000" },
      regionManager: {
        userId: 区管编号,
        username: `webhook_region_manager_${测试标识}`,
        displayName: "Webhook 验收区管",
      },
    });

    const 订单状态 = 事件映射.get("crm.order.status.changed") as {
      fromStatus: string;
      toStatus: string;
    };
    expect(订单状态).toMatchObject({ fromStatus: "confirmed", toStatus: "shipped" });

    const 序列化载荷 = JSON.stringify(事件结果.rows.map((行) => 行.payload_json));
    expect(序列化载荷).not.toContain("attachments");
    expect(序列化载荷).not.toContain("Attachments");
    expect(序列化载荷).not.toContain("storagePath");
    expect(序列化载荷).not.toContain("filePath");
    expect(序列化载荷).not.toContain("/secret/");

    await 获取连接池().query(
      `UPDATE crm.customers SET customer_name = $2, extra_json = extra_json || '{"contactPhone":"13900139000"}'::jsonb WHERE id = $1::uuid`,
      [客户编号, `Webhook 已变更客户 ${测试标识}`],
    );
    await 获取连接池().query(
      `UPDATE crm.opportunities SET expected_amount = 990000, stage_code = 'won' WHERE id = $1::uuid`,
      [商机编号],
    );
    await 获取连接池().query(
      `UPDATE crm.orders SET total_amount = 990000, status_code = 'shipped' WHERE id = $1::uuid`,
      [订单编号],
    );

    const 快照回读 = await 获取连接池().query<{
      event_type: string;
      payload_json: Record<string, unknown>;
    }>(
      `SELECT event_type, payload_json FROM ops.outbox_events
        WHERE aggregate_id = ANY($1::uuid[]) ORDER BY created_at, id`,
      [[客户编号, 报备编号, 商机编号, 订单编号]],
    );
    const 回读映射 = new Map(快照回读.rows.map((行) => [行.event_type, 行.payload_json]));
    const 客户快照 = 回读映射.get("crm.customer.created") as {
      webhookSnapshot: { data: { customer: { customerName: string; contactPhone: string } } };
    };
    const 商机快照 = 回读映射.get("crm.opportunity.created") as {
      webhookSnapshot: { data: { opportunity: { expectedAmount: number; stageCode: string } } };
    };
    const 订单快照 = 回读映射.get("crm.order.confirmed") as {
      webhookSnapshot: { data: { order: { totalAmount: number; statusCode: string } } };
    };
    expect(客户快照.webhookSnapshot.data.customer).toMatchObject({
      customerName: `Webhook 验收客户 ${测试标识}`,
      contactPhone: "13800138000",
    });
    expect(商机快照.webhookSnapshot.data.opportunity).toMatchObject({
      expectedAmount: 880000,
      stageCode: "solution",
    });
    expect(订单快照.webhookSnapshot.data.order).toMatchObject({
      totalAmount: 868000,
      statusCode: "confirmed",
    });
  });
});
