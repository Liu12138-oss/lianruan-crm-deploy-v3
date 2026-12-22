import type { WebhookActor, WebhookSnapshot } from "@lianruan/shared";
import type { PoolClient } from "pg";

export interface Webhook事件用户 {
  userId?: string | undefined;
  username: string;
  displayName: string;
}

interface 客户Webhook数据 {
  customerId: string;
  customerNo: string;
  customerName: string;
  creditCode: string;
  contactName: string;
  contactTitle: string;
  contactPhone: string;
  contactEmail: string;
  registeredAddress: string;
  partnerId: string;
  partnerNo: string;
  partnerName: string;
  ownerUserId: string;
  ownerUsername: string;
  ownerName: string;
  regionId: string;
  regionName: string;
  statusCode: string;
  createdAt: string;
  updatedAt: string;
}

interface 商机Webhook数据 {
  opportunityId: string;
  opportunityNo: string;
  opportunityName: string;
  customer: {
    customerId: string;
    customerName: string;
    contactName: string;
    contactPhone: string;
  };
  registration: { registrationId: string; registrationNo: string };
  partner: { partnerId: string; partnerNo: string; partnerName: string };
  owner: { userId: string; username: string; displayName: string };
  region: { regionId: string; regionName: string };
  regionManager: { userId: string; username: string; displayName: string };
  businessTypeCode: string;
  stageCode: string;
  stageName: string;
  statusCode: string;
  expectedAmount: number;
  expectedCloseDate: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

interface 复核字段 {
  字段名称: string;
  读取: (数据: 客户Webhook数据) => unknown;
}

const 客户变更字段目录: 复核字段[] = [
  { 字段名称: "customerName", 读取: (数据) => 数据.customerName },
  { 字段名称: "creditCode", 读取: (数据) => 数据.creditCode },
  { 字段名称: "contactName", 读取: (数据) => 数据.contactName },
  { 字段名称: "contactTitle", 读取: (数据) => 数据.contactTitle },
  { 字段名称: "contactPhone", 读取: (数据) => 数据.contactPhone },
  { 字段名称: "contactEmail", 读取: (数据) => 数据.contactEmail },
  { 字段名称: "registeredAddress", 读取: (数据) => 数据.registeredAddress },
  { 字段名称: "partnerId", 读取: (数据) => 数据.partnerId },
  { 字段名称: "ownerUserId", 读取: (数据) => 数据.ownerUserId },
  { 字段名称: "regionId", 读取: (数据) => 数据.regionId },
  { 字段名称: "statusCode", 读取: (数据) => 数据.statusCode },
];

export async function 读取客户Webhook数据(
  client: PoolClient,
  customerId: string,
): Promise<客户Webhook数据 | null> {
  const result = await client.query<{
    customer_id: string;
    customer_name: string;
    credit_code: string | null;
    status_code: string;
    created_at: Date;
    updated_at: Date;
    extra_json: Record<string, unknown> | null;
    partner_id: string | null;
    partner_no: string | null;
    partner_name: string | null;
    owner_user_id: string | null;
    owner_username: string | null;
    owner_display_name: string | null;
    region_id: string | null;
    region_name: string | null;
  }>(
    `
    SELECT
      customer.id::text AS customer_id,
      customer.customer_name,
      customer.credit_code,
      customer.status_code,
      customer.created_at,
      customer.updated_at,
      customer.extra_json,
      partner.id::text AS partner_id,
      COALESCE(partner.v2_source_id, partner.partner_code, partner.id::text) AS partner_no,
      partner.partner_name,
      owner.id::text AS owner_user_id,
      owner.username::text AS owner_username,
      owner.display_name AS owner_display_name,
      region.id::text AS region_id,
      region.region_name
    FROM crm.customers customer
    LEFT JOIN channel.partners partner ON partner.id = customer.owner_partner_id
    LEFT JOIN iam.users owner ON owner.id = customer.owner_user_id
    LEFT JOIN org.regions region
      ON region.id = COALESCE(customer.region_id, partner.region_id, owner.region_id)
    WHERE customer.id = $1::uuid
    LIMIT 1
    `,
    [customerId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const extra = row.extra_json || {};
  return {
    customerId: row.customer_id,
    customerNo: 读取文本(extra, ["customerNo", "customerCode", "客户编号"]) || row.customer_id,
    customerName: row.customer_name,
    creditCode: row.credit_code || "",
    contactName: 读取文本(extra, ["contactName", "contact", "contacts", "联系人"]),
    contactTitle: 读取文本(extra, ["contactTitle", "contactPosition", "联系人职务"]),
    contactPhone: 读取文本(extra, ["contactPhone", "contactMobile", "phone", "mobile", "联系电话"]),
    contactEmail: 读取文本(extra, ["contactEmail", "email", "联系邮箱"]),
    registeredAddress: 读取文本(extra, ["registeredAddress", "address", "注册地址"]),
    partnerId: row.partner_id || "",
    partnerNo: row.partner_no || "",
    partnerName: row.partner_name || "",
    ownerUserId: row.owner_user_id || "",
    ownerUsername: row.owner_username || "",
    ownerName: row.owner_display_name || "",
    regionId: row.region_id || "",
    regionName: row.region_name || "",
    statusCode: row.status_code,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** 只比较白名单业务字段，时间戳和扩展 JSON 的其他键不触发客户更新事件。 */
export function 比较客户Webhook变更字段(
  变更前: 客户Webhook数据,
  变更后: 客户Webhook数据,
): string[] {
  return 客户变更字段目录
    .filter((字段) => 字段.读取(变更前) !== 字段.读取(变更后))
    .map((字段) => 字段.字段名称);
}

export async function 写入客户Webhook事件(
  client: PoolClient,
  参数: {
    eventType: "crm.customer.created" | "crm.customer.updated";
    customerId: string;
    user: Webhook事件用户 | null;
    changeReason?: string;
    changedFields?: string[];
  },
): Promise<void> {
  const 客户 = await 读取客户Webhook数据(client, 参数.customerId);
  if (!客户) return;
  await 写入Webhook发件箱事件(client, {
    eventType: 参数.eventType,
    aggregateType: "customer",
    aggregateId: 客户.customerId,
    businessNo: 客户.customerNo,
    user: 参数.user,
    data: {
      customer: 客户,
      audit: 构建审计(参数.eventType, 参数.changeReason, 参数.changedFields),
    },
    internalPayload: { customerId: 客户.customerId },
  });
}

export async function 写入报备Webhook事件(
  client: PoolClient,
  参数: {
    registrationId: string;
    user: Webhook事件用户 | null;
    changeReason?: string;
  },
): Promise<void> {
  const result = await client.query<{
    registration_id: string;
    registration_no: string | null;
    status_code: string;
    submitted_at: Date | null;
    approved_at: Date | null;
    created_at: Date;
    updated_at: Date;
    extra_json: Record<string, unknown> | null;
    customer_id: string;
    customer_name: string;
    partner_id: string | null;
    partner_no: string | null;
    partner_name: string | null;
    owner_user_id: string | null;
    owner_username: string | null;
    owner_name: string | null;
    region_id: string | null;
    region_name: string | null;
  }>(
    `
    SELECT
      registration.id::text AS registration_id,
      registration.registration_no,
      registration.status_code,
      registration.submitted_at,
      registration.approved_at,
      registration.created_at,
      registration.updated_at,
      registration.extra_json,
      customer.id::text AS customer_id,
      customer.customer_name,
      partner.id::text AS partner_id,
      COALESCE(partner.v2_source_id, partner.partner_code, partner.id::text) AS partner_no,
      partner.partner_name,
      owner.id::text AS owner_user_id,
      owner.username::text AS owner_username,
      owner.display_name AS owner_name,
      region.id::text AS region_id,
      region.region_name
    FROM crm.registrations registration
    JOIN crm.customers customer ON customer.id = registration.customer_id
    LEFT JOIN channel.partners partner ON partner.id = registration.partner_id
    LEFT JOIN iam.users owner ON owner.id = registration.owner_user_id
    LEFT JOIN org.regions region ON region.id = registration.region_id
    WHERE registration.id = $1::uuid
    LIMIT 1
    `,
    [参数.registrationId],
  );
  const row = result.rows[0];
  if (!row) return;
  const extra = row.extra_json || {};
  const registration = {
    registrationId: row.registration_id,
    registrationNo: row.registration_no || 读取文本(extra, ["registrationNo", "报备编号"]),
    statusCode: row.status_code,
    customer: { customerId: row.customer_id, customerName: row.customer_name },
    partner: {
      partnerId: row.partner_id || "",
      partnerNo: row.partner_no || "",
      partnerName: row.partner_name || "",
    },
    owner: {
      userId: row.owner_user_id || "",
      username: row.owner_username || "",
      displayName: row.owner_name || "",
    },
    region: { regionId: row.region_id || "", regionName: row.region_name || "" },
    submittedAt: 时间文本(row.submitted_at),
    approvedAt: 时间文本(row.approved_at),
    protectionExpiresAt: 读取文本(extra, ["expireAt", "protectionExpiresAt", "保护期到期时间"]),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
  await 写入Webhook发件箱事件(client, {
    eventType: "crm.registration.approved",
    aggregateType: "registration",
    aggregateId: row.registration_id,
    businessNo: registration.registrationNo || row.registration_id,
    user: 参数.user,
    data: {
      registration,
      audit: 构建审计("crm.registration.approved", 参数.changeReason),
    },
    internalPayload: {
      registrationId: row.registration_id,
      toStatus: row.status_code,
    },
  });
}

export async function 写入商机Webhook事件(
  client: PoolClient,
  参数: {
    eventType:
      | "crm.opportunity.created"
      | "crm.opportunity.updated"
      | "crm.opportunity.stage.changed"
      | "crm.opportunity.won"
      | "crm.opportunity.lost";
    opportunityId: string;
    user: Webhook事件用户 | null;
    changeReason?: string;
    changedFields?: string[];
  },
): Promise<void> {
  const 商机 = await 读取商机Webhook数据(client, 参数.opportunityId);
  if (!商机) return;
  await 写入Webhook发件箱事件(client, {
    eventType: 参数.eventType,
    aggregateType: "opportunity",
    aggregateId: 商机.opportunityId,
    businessNo: 商机.opportunityNo,
    user: 参数.user,
    data: {
      opportunity: 商机,
      audit: 构建审计(参数.eventType, 参数.changeReason, 参数.changedFields),
    },
    internalPayload: { opportunityId: 商机.opportunityId },
  });
}

export async function 写入商机跟进Webhook事件(
  client: PoolClient,
  参数: {
    opportunityId: string;
    followupId: string;
    user: Webhook事件用户 | null;
    changeReason?: string;
  },
): Promise<void> {
  const [商机, 跟进结果] = await Promise.all([
    读取商机Webhook数据(client, 参数.opportunityId),
    client.query<{
      id: string;
      followup_at: Date;
      content: string;
      next_action_at: Date | null;
      extra_json: Record<string, unknown> | null;
      actor_user_id: string | null;
      actor_username: string | null;
      actor_name: string | null;
    }>(
      `
      SELECT followup.id::text AS id, followup.followup_at, followup.content,
        followup.next_action_at, followup.extra_json,
        actor.id::text AS actor_user_id, actor.username::text AS actor_username,
        actor.display_name AS actor_name
      FROM crm.opportunity_followups followup
      LEFT JOIN iam.users actor ON actor.id = followup.actor_user_id
      WHERE followup.id = $1::uuid AND followup.opportunity_id = $2::uuid
      LIMIT 1
      `,
      [参数.followupId, 参数.opportunityId],
    ),
  ]);
  const row = 跟进结果.rows[0];
  if (!商机 || !row) return;
  const extra = row.extra_json || {};
  const followup = {
    followupId: row.id,
    followupAt: row.followup_at.toISOString(),
    method: 读取文本(extra, ["method", "followupMethod", "沟通方式"]),
    content: row.content,
    nextStep: 读取文本(extra, ["nextStep", "nextAction", "下一步计划"]),
    nextFollowupAt: 时间文本(row.next_action_at),
    actor: {
      userId: row.actor_user_id || "",
      username: row.actor_username || "",
      displayName: row.actor_name || "",
    },
  };
  await 写入Webhook发件箱事件(client, {
    eventType: "crm.opportunity.followup.created",
    aggregateType: "opportunity",
    aggregateId: 商机.opportunityId,
    businessNo: 商机.opportunityNo,
    user: 参数.user,
    data: {
      opportunity: 商机,
      followup,
      audit: 构建审计("crm.opportunity.followup.created", 参数.changeReason),
    },
    internalPayload: { opportunityId: 商机.opportunityId, followupId: row.id },
  });
}

export async function 追加报备Webhook快照(
  client: PoolClient,
  参数: {
    registrationId: string;
    user: Webhook事件用户 | null;
    changeReason?: string;
    internalPayload: Record<string, unknown>;
  },
): Promise<void> {
  const 快照 = await 读取报备快照(client, 参数.registrationId, 参数.user, 参数.changeReason);
  if (!快照) return;
  await 插入带快照发件箱事件(
    client,
    "crm.registration.approved",
    "registration",
    参数.registrationId,
    { ...参数.internalPayload, webhookSnapshot: 快照.快照 },
  );
}

export async function 写入订单Webhook事件(
  client: PoolClient,
  参数: {
    orderId: string;
    eventType: "crm.order.confirmed" | "crm.order.status.changed";
    user: Webhook事件用户 | null;
    changeReason?: string;
    internalPayload: Record<string, unknown>;
  },
): Promise<void> {
  const 订单 = await 读取订单Webhook数据(client, 参数.orderId);
  if (!订单) return;
  const snapshot: WebhookSnapshot = {
    eventVersion: 1,
    businessNo: String(订单.orderNo || 参数.orderId),
    actor: 构建Webhook操作人(参数.user),
    data: {
      order: 订单,
      audit: 构建审计(参数.eventType, 参数.changeReason),
    },
  };
  await 插入带快照发件箱事件(client, 参数.eventType, "order", 参数.orderId, {
    orderId: 参数.orderId,
    ...参数.internalPayload,
    webhookSnapshot: snapshot,
  });
}

async function 读取报备快照(
  client: PoolClient,
  registrationId: string,
  user: Webhook事件用户 | null,
  changeReason?: string,
): Promise<{ 快照: WebhookSnapshot } | null> {
  const result = await client.query<{
    registration_id: string;
    registration_no: string | null;
    status_code: string;
    submitted_at: Date | null;
    approved_at: Date | null;
    created_at: Date;
    updated_at: Date;
    extra_json: Record<string, unknown> | null;
    customer_id: string;
    customer_name: string;
    partner_id: string | null;
    partner_no: string | null;
    partner_name: string | null;
    owner_user_id: string | null;
    owner_username: string | null;
    owner_name: string | null;
    region_id: string | null;
    region_name: string | null;
  }>(
    `
    SELECT registration.id::text AS registration_id, registration.registration_no,
      registration.status_code, registration.submitted_at, registration.approved_at,
      registration.created_at, registration.updated_at, registration.extra_json,
      customer.id::text AS customer_id, customer.customer_name,
      partner.id::text AS partner_id,
      COALESCE(partner.v2_source_id, partner.partner_code, partner.id::text) AS partner_no,
      partner.partner_name, owner.id::text AS owner_user_id,
      owner.username::text AS owner_username, owner.display_name AS owner_name,
      region.id::text AS region_id, region.region_name
    FROM crm.registrations registration
    JOIN crm.customers customer ON customer.id = registration.customer_id
    LEFT JOIN channel.partners partner ON partner.id = registration.partner_id
    LEFT JOIN iam.users owner ON owner.id = registration.owner_user_id
    LEFT JOIN org.regions region ON region.id = registration.region_id
    WHERE registration.id = $1::uuid
    LIMIT 1
    `,
    [registrationId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const extra = row.extra_json || {};
  return {
    快照: {
      eventVersion: 1,
      businessNo: row.registration_no || row.registration_id,
      actor: 构建Webhook操作人(user),
      data: {
        registration: {
          registrationId: row.registration_id,
          registrationNo: row.registration_no || "",
          statusCode: row.status_code,
          customer: { customerId: row.customer_id, customerName: row.customer_name },
          partner: {
            partnerId: row.partner_id || "",
            partnerNo: row.partner_no || "",
            partnerName: row.partner_name || "",
          },
          owner: {
            userId: row.owner_user_id || "",
            username: row.owner_username || "",
            displayName: row.owner_name || "",
          },
          region: { regionId: row.region_id || "", regionName: row.region_name || "" },
          submittedAt: 时间文本(row.submitted_at),
          approvedAt: 时间文本(row.approved_at),
          protectionExpiresAt: 读取文本(extra, [
            "expireAt",
            "protectionExpiresAt",
            "保护期到期时间",
          ]),
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        },
        audit: 构建审计("crm.registration.approved", changeReason),
      },
    },
  };
}

async function 读取商机Webhook数据(
  client: PoolClient,
  opportunityId: string,
): Promise<商机Webhook数据 | null> {
  const result = await client.query<{
    opportunity_id: string;
    opportunity_no: string | null;
    stage_code: string;
    raw_stage_name: string | null;
    status_code: string;
    expected_amount: string | number | null;
    business_type_code: string | null;
    created_at: Date;
    updated_at: Date;
    extra_json: Record<string, unknown> | null;
    customer_id: string;
    customer_name: string;
    contact_name: string | null;
    contact_phone: string | null;
    registration_id: string | null;
    registration_no: string | null;
    partner_id: string | null;
    partner_no: string | null;
    partner_name: string | null;
    owner_user_id: string | null;
    owner_username: string | null;
    owner_name: string | null;
    region_id: string | null;
    region_name: string | null;
    region_manager_user_id: string | null;
    region_manager_username: string | null;
    region_manager_name: string | null;
  }>(
    `
    SELECT opportunity.id::text AS opportunity_id, opportunity.opportunity_no,
      opportunity.stage_code, opportunity.raw_stage_name, opportunity.status_code,
      opportunity.expected_amount, opportunity.business_type_code,
      opportunity.created_at, opportunity.updated_at, opportunity.extra_json,
      customer.id::text AS customer_id, customer.customer_name,
      COALESCE(customer.extra_json->>'contactName', customer.extra_json->>'contact',
        customer.extra_json->>'contacts', customer.extra_json->>'联系人') AS contact_name,
      COALESCE(customer.extra_json->>'contactPhone', customer.extra_json->>'phone',
        customer.extra_json->>'mobile', customer.extra_json->>'联系电话') AS contact_phone,
      registration.id::text AS registration_id, registration.registration_no,
      partner.id::text AS partner_id,
      COALESCE(partner.v2_source_id, partner.partner_code, partner.id::text) AS partner_no,
      partner.partner_name, owner.id::text AS owner_user_id,
      owner.username::text AS owner_username, owner.display_name AS owner_name,
      region.id::text AS region_id, region.region_name,
      region_manager.id::text AS region_manager_user_id,
      region_manager.username::text AS region_manager_username,
      region_manager.display_name AS region_manager_name
    FROM crm.opportunities opportunity
    JOIN crm.customers customer ON customer.id = opportunity.customer_id
    LEFT JOIN crm.registrations registration ON registration.id = opportunity.registration_id
    LEFT JOIN channel.partners partner ON partner.id = opportunity.partner_id
    LEFT JOIN iam.users owner ON owner.id = opportunity.owner_user_id
    LEFT JOIN org.regions region ON region.id = opportunity.region_id
    LEFT JOIN LATERAL (
      SELECT manager_user.id, manager_user.username, manager_user.display_name
      FROM (
        SELECT subordinate.manager_assignment_id AS assignment_id
        FROM org.staff_assignments subordinate
        WHERE subordinate.user_id = opportunity.owner_user_id
          AND subordinate.expired_at IS NULL
          AND subordinate.manager_assignment_id IS NOT NULL
        UNION
        SELECT relation.manager_assignment_id
        FROM org.manager_relations relation
        JOIN org.staff_assignments subordinate
          ON subordinate.id = relation.subordinate_assignment_id
         AND subordinate.expired_at IS NULL
        WHERE subordinate.user_id = opportunity.owner_user_id
          AND relation.relation_type = 'direct'
          AND relation.expired_at IS NULL
          AND relation.effective_at <= now()
      ) direct_manager
      JOIN org.staff_assignments manager_assignment
        ON manager_assignment.id = direct_manager.assignment_id
       AND manager_assignment.expired_at IS NULL
      JOIN iam.users manager_user
        ON manager_user.id = manager_assignment.user_id
       AND manager_user.status_code = 'active'
       AND manager_user.region_id = opportunity.region_id
      JOIN iam.user_roles manager_user_role
        ON manager_user_role.user_id = manager_user.id
      JOIN iam.roles manager_role
        ON manager_role.id = manager_user_role.role_id
       AND manager_role.role_code = 'region_manager'
       AND manager_role.status_code = 'active'
      ORDER BY manager_user.id
      LIMIT 1
    ) region_manager ON true
    WHERE opportunity.id = $1::uuid
    LIMIT 1
    `,
    [opportunityId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const extra = row.extra_json || {};
  return {
    opportunityId: row.opportunity_id,
    opportunityNo: row.opportunity_no || row.opportunity_id,
    opportunityName: 读取文本(extra, ["name", "opportunityName", "商机名称"]),
    customer: {
      customerId: row.customer_id,
      customerName: row.customer_name,
      contactName: row.contact_name || "",
      contactPhone: row.contact_phone || "",
    },
    registration: {
      registrationId: row.registration_id || "",
      registrationNo: row.registration_no || "",
    },
    partner: {
      partnerId: row.partner_id || "",
      partnerNo: row.partner_no || "",
      partnerName: row.partner_name || "",
    },
    owner: {
      userId: row.owner_user_id || "",
      username: row.owner_username || "",
      displayName: row.owner_name || "",
    },
    region: { regionId: row.region_id || "", regionName: row.region_name || "" },
    regionManager: {
      userId: row.region_manager_user_id || "",
      username: row.region_manager_username || "",
      displayName: row.region_manager_name || "",
    },
    businessTypeCode: row.business_type_code || "product",
    stageCode: row.stage_code,
    stageName: row.raw_stage_name || row.stage_code,
    statusCode: row.status_code,
    expectedAmount: Number(row.expected_amount || 0),
    expectedCloseDate: 读取文本(extra, ["expectedClose", "signDate", "预计签约日期"]),
    source: 读取文本(extra, ["source", "商机来源", "客户来源"]),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function 读取订单Webhook数据(
  client: PoolClient,
  orderId: string,
): Promise<Record<string, unknown> | null> {
  const result = await client.query<{
    order_id: string;
    order_no: string | null;
    pre_region_order_no: string | null;
    status_code: string;
    total_amount: string | number;
    shipment_amount: string | number | null;
    region_confirmed_at: Date | null;
    created_at: Date;
    updated_at: Date;
    extra_json: Record<string, unknown> | null;
    customer_id: string | null;
    customer_name: string | null;
    contact_name: string | null;
    contact_phone: string | null;
    opportunity_id: string | null;
    opportunity_no: string | null;
    partner_id: string | null;
    partner_no: string | null;
    partner_name: string | null;
    owner_user_id: string | null;
    owner_username: string | null;
    owner_name: string | null;
    region_id: string | null;
    region_name: string | null;
    region_manager_user_id: string | null;
    region_manager_username: string | null;
    region_manager_name: string | null;
  }>(
    `
    SELECT orders.id::text AS order_id, orders.order_no, orders.pre_region_order_no,
      orders.status_code, orders.total_amount, orders.shipment_amount,
      orders.region_confirmed_at, orders.created_at, orders.updated_at, orders.extra_json,
      customer.id::text AS customer_id, customer.customer_name,
      COALESCE(customer.extra_json->>'contactName', customer.extra_json->>'contact',
        customer.extra_json->>'contacts', customer.extra_json->>'联系人') AS contact_name,
      COALESCE(customer.extra_json->>'contactPhone', customer.extra_json->>'phone',
        customer.extra_json->>'mobile', customer.extra_json->>'联系电话') AS contact_phone,
      opportunity.id::text AS opportunity_id, opportunity.opportunity_no,
      partner.id::text AS partner_id,
      COALESCE(partner.v2_source_id, partner.partner_code, partner.id::text) AS partner_no,
      partner.partner_name, owner.id::text AS owner_user_id,
      owner.username::text AS owner_username, owner.display_name AS owner_name,
      region.id::text AS region_id, region.region_name,
      manager.id::text AS region_manager_user_id,
      orders.region_confirmed_username AS region_manager_username,
      manager.display_name AS region_manager_name
    FROM crm.orders orders
    LEFT JOIN crm.customers customer ON customer.id = orders.customer_id
    LEFT JOIN crm.quotes quote ON quote.id = orders.quote_id
    LEFT JOIN crm.opportunities opportunity ON opportunity.id = quote.opportunity_id
    LEFT JOIN channel.partners partner ON partner.id = orders.partner_id
    LEFT JOIN iam.users owner ON owner.id = orders.owner_user_id
    LEFT JOIN org.regions region ON region.id = partner.region_id
    LEFT JOIN iam.users manager ON manager.id = orders.region_confirmed_by_user_id
    WHERE orders.id = $1::uuid
    LIMIT 1
    `,
    [orderId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    orderId: row.order_id,
    orderNo: row.order_no || row.pre_region_order_no || row.order_id,
    statusCode: row.status_code,
    totalAmount: Number(row.total_amount || 0),
    shipmentAmount: row.shipment_amount === null ? null : Number(row.shipment_amount),
    customer: {
      customerId: row.customer_id || "",
      customerName: row.customer_name || "",
      contactName: row.contact_name || "",
      contactPhone: row.contact_phone || "",
    },
    opportunity: {
      opportunityId: row.opportunity_id || "",
      opportunityNo: row.opportunity_no || "",
    },
    partner: {
      partnerId: row.partner_id || "",
      partnerNo: row.partner_no || "",
      partnerName: row.partner_name || "",
    },
    owner: {
      userId: row.owner_user_id || "",
      username: row.owner_username || "",
      displayName: row.owner_name || "",
    },
    region: { regionId: row.region_id || "", regionName: row.region_name || "" },
    regionManager: {
      userId: row.region_manager_user_id || "",
      username: row.region_manager_username || "",
      displayName: row.region_manager_name || "",
    },
    confirmedAt: 时间文本(row.region_confirmed_at),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function 写入Webhook发件箱事件(
  client: PoolClient,
  参数: {
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    businessNo: string;
    user: Webhook事件用户 | null;
    data: Record<string, unknown>;
    internalPayload: Record<string, unknown>;
  },
): Promise<void> {
  const snapshot: WebhookSnapshot = {
    eventVersion: 1,
    businessNo: 参数.businessNo,
    actor: 构建Webhook操作人(参数.user),
    data: 参数.data,
  };
  await 插入带快照发件箱事件(client, 参数.eventType, 参数.aggregateType, 参数.aggregateId, {
    ...参数.internalPayload,
    webhookSnapshot: snapshot,
  });
}

async function 插入带快照发件箱事件(
  client: PoolClient,
  eventType: string,
  aggregateType: string,
  aggregateId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `
    INSERT INTO ops.outbox_events (
      event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
    )
    VALUES ($1, $2, $3::uuid, $4::jsonb, 'pending', now())
    `,
    [eventType, aggregateType, aggregateId, JSON.stringify(payload)],
  );
}

export function 构建Webhook操作人(user: Webhook事件用户 | null): WebhookActor {
  return {
    userId: user?.userId || "",
    username: user?.username || "",
    displayName: user?.displayName || "系统",
  };
}

function 构建审计(
  action: string,
  changeReason?: string,
  changedFields?: string[],
): Record<string, unknown> {
  return {
    action,
    changeReason: changeReason || "",
    changedFields: [...new Set(changedFields || [])],
    occurredAt: new Date().toISOString(),
  };
}

function 读取文本(来源: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = 来源[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function 时间文本(value: Date | string | null | undefined): string {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
