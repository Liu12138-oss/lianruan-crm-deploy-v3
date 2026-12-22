import { 创建测试环境变量 } from "@lianruan/testing";
import type { Express } from "express";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { 创建密码散列 } from "../src/auth-routes.js";
import { 创建应用 } from "../src/index.js";
import { 执行审计维护删除 } from "./审计维护清理.js";

const 测试环境变量 = 创建测试环境变量({
  V3_DELIVERY_AUTH_ENABLED: "true",
  V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
  V3_DELIVERY_AUTH_USERS_JSON: "[]",
});

if (!测试环境变量.DATABASE_URL) {
  throw new Error("客户、商机、订单删除测试必须配置 PostgreSQL DATABASE_URL。");
}

const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
const 批次 = `DELETE-${Date.now()}`;
let app: Express;
let 区域A = "";
let 区域B = "";
let 渠道A = "";
let 渠道B = "";
let 超级管理员: 测试用户;
let 区管A: 测试用户;
let 区管B: 测试用户;
let 渠道员工: 测试用户;
let 普通管理员: 测试用户;

interface 测试用户 {
  id: string;
  username: string;
}

interface 客户报备 {
  customerId: string;
  registrationId: string;
}

describe("客户、商机、订单删除审批", () => {
  beforeAll(async () => {
    await 清理历史测试数据();
    app = 创建应用({ env: 测试环境变量 });
    await 准备角色();
    区域A = await 创建区域("A");
    区域B = await 创建区域("B");
    渠道A = await 创建渠道("A", 区域A);
    渠道B = await 创建渠道("B", 区域B);
    超级管理员 = await 创建用户("super", "超级管理员", "superadmin", "all", 区域A);
    区管A = await 创建用户("region_a", "区域管理员A", "region_manager", "region", 区域A);
    区管B = await 创建用户("region_b", "区域管理员B", "region_manager", "region", 区域B);
    渠道员工 = await 创建用户("staff_a", "渠道员工A", "staff", "self", 区域A);
    普通管理员 = await 创建用户("admin_a", "普通管理员A", "admin", "all", 区域A);
    await pool.query(
      `INSERT INTO channel.partner_members (partner_id, user_id, member_role_code, status_code)
       VALUES ($1::uuid, $2::uuid, 'staff', 'active')`,
      [渠道A, 渠道员工.id],
    );
  });

  afterAll(async () => {
    await 清理当前批次数据();
    await pool.end();
  });

  it("区管提交客户删除申请后，超管审批通过才归档并隐藏客户", async () => {
    const 客户 = await 创建客户报备("客户审批通过", 区域A, 渠道A, 区管A.id);
    const 申请 = await 请求(区管A)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "客户重复录入，申请清理" });
    expect(申请.status, JSON.stringify(申请.body)).toBe(200);
    expect(申请.body.data.操作模式).toBe("approval");
    const 审批编号 = String(申请.body.data.审批编号);
    expect(审批编号).toBeTruthy();

    const 申请后 = await pool.query<{
      customer_deleted_at: Date | null;
      registration_deleted_at: Date | null;
      approval_status: string;
    }>(
      `SELECT c.deleted_at AS customer_deleted_at, r.deleted_at AS registration_deleted_at,
              a.status_code AS approval_status
       FROM crm.customers c
       JOIN crm.registrations r ON r.customer_id = c.id
       JOIN ops.approvals a ON a.id = $2::uuid
       WHERE c.id = $1::uuid`,
      [客户.customerId, 审批编号],
    );
    expect(申请后.rows[0]?.customer_deleted_at).toBeNull();
    expect(申请后.rows[0]?.registration_deleted_at).toBeNull();
    expect(申请后.rows[0]?.approval_status).toBe("pending");

    const 审核中心 = await 请求(超级管理员)
      .get(`/api/stage9/approvals?keyword=${encodeURIComponent("客户审批通过")}&pageSize=20`)
      .expect(200);
    const 删除审批 = (
      审核中心.body.data.数据 as Array<
        Record<string, unknown> & { 原始数据?: Record<string, unknown> }
      >
    ).find((项) => 项.id === 审批编号 || 项.原始数据?.approvalId === 审批编号);
    expect(删除审批?.原始数据?.approvalTypeCode).toBe("business_deletion");
    expect(删除审批?.原始数据?.deleteReason).toBe("客户重复录入，申请清理");

    await 请求(超级管理员)
      .put(`/api/approvals/${审批编号}/status`)
      .send({ action: "approve", remark: "确认重复，同意归档" })
      .expect(200);

    const 归档后 = await pool.query<{
      customer_deleted_at: Date | null;
      registration_deleted_at: Date | null;
      approval_status: string;
      delete_reason: string | null;
    }>(
      `SELECT c.deleted_at AS customer_deleted_at, r.deleted_at AS registration_deleted_at,
              a.status_code AS approval_status, c.delete_reason
       FROM crm.customers c
       JOIN crm.registrations r ON r.customer_id = c.id
       JOIN ops.approvals a ON a.id = $2::uuid
       WHERE c.id = $1::uuid`,
      [客户.customerId, 审批编号],
    );
    expect(归档后.rows[0]?.customer_deleted_at).not.toBeNull();
    expect(归档后.rows[0]?.registration_deleted_at).not.toBeNull();
    expect(归档后.rows[0]?.approval_status).toBe("approved");
    expect(归档后.rows[0]?.delete_reason).toBe("客户重复录入，申请清理");

    const 列表 = await 请求(超级管理员)
      .get(`/api/registrations?keyword=${encodeURIComponent("客户审批通过")}&pageSize=20`)
      .expect(200);
    expect(列表.body.data.分页.总数).toBe(0);

    const 审计 = await pool.query<{ action_code: string }>(
      `SELECT action_code FROM audit.audit_logs
       WHERE target_id = $1 AND action_code IN ('delete.requested', 'delete.approved')`,
      [客户.registrationId],
    );
    expect(审计.rows.map((项) => 项.action_code).sort()).toEqual([
      "delete.approved",
      "delete.requested",
    ]);
  });

  it("区管重复提交同一客户删除申请时返回冲突提示", async () => {
    const 客户 = await 创建客户报备("客户重复申请", 区域A, 渠道A, 区管A.id);
    await 请求(区管A)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "第一次申请" })
      .expect(200);
    const 重复 = await 请求(区管A)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "第二次申请" });
    expect(重复.status).toBe(409);
    expect(重复.body.error?.code).toBe("V3_DELETE_APPROVAL_PENDING");
  });

  it("超级管理员直删商机时软删除并写入操作审计", async () => {
    const 客户 = await 创建客户报备("客户直删商机", 区域A, 渠道A, 超级管理员.id);
    const 商机 = await 创建商机("直删商机", 客户, 区域A, 渠道A, 超级管理员.id);
    const 删除 = await 请求(超级管理员)
      .delete(`/api/opportunities/${商机}`)
      .send({ reason: "测试商机作废" });
    expect(删除.status, JSON.stringify(删除.body)).toBe(200);
    expect(删除.body.data.操作模式).toBe("direct");

    const 状态 = await pool.query<{ deleted_at: Date | null; delete_reason: string | null }>(
      `SELECT deleted_at, delete_reason FROM crm.opportunities WHERE id = $1::uuid`,
      [商机],
    );
    expect(状态.rows[0]?.deleted_at).not.toBeNull();
    expect(状态.rows[0]?.delete_reason).toBe("测试商机作废");
    const 审计 = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit.audit_logs
       WHERE target_id = $1 AND action_code = 'delete.direct'`,
      [商机],
    );
    expect(Number(审计.rows[0]?.count)).toBe(1);
  });

  it("超管驳回商机删除申请后业务数据保持不变", async () => {
    const 客户 = await 创建客户报备("客户驳回删除", 区域A, 渠道A, 区管A.id);
    const 商机 = await 创建商机("驳回删除商机", 客户, 区域A, 渠道A, 区管A.id);
    const 申请 = await 请求(区管A)
      .delete(`/api/opportunities/${商机}`)
      .send({ reason: "误提交删除" })
      .expect(200);
    const 审批编号 = String(申请.body.data.审批编号);
    await 请求(超级管理员)
      .put(`/api/approvals/${审批编号}/status`)
      .send({ action: "reject", remark: "商机仍需跟进，不删除" })
      .expect(200);
    const 结果 = await pool.query<{ deleted_at: Date | null; approval_status: string }>(
      `SELECT o.deleted_at, a.status_code AS approval_status
       FROM crm.opportunities o
       JOIN ops.approvals a ON a.id = $2::uuid
       WHERE o.id = $1::uuid`,
      [商机, 审批编号],
    );
    expect(结果.rows[0]?.deleted_at).toBeNull();
    expect(结果.rows[0]?.approval_status).toBe("rejected");
  });

  it("渠道员工、普通管理员、跨区域区管均不能删除业务数据", async () => {
    const 客户 = await 创建客户报备("客户权限校验", 区域A, 渠道A, 区管A.id);
    const 渠道删除 = await 请求(渠道员工)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "渠道越权删除" });
    expect(渠道删除.status).toBe(403);
    expect(渠道删除.body.error?.code).toBe("V3_DELETE_PERMISSION_DENIED");

    const 管理员删除 = await 请求(普通管理员)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "普通管理员越权删除" });
    expect(管理员删除.status).toBe(403);
    expect(管理员删除.body.error?.code).toBe("V3_DELETE_PERMISSION_DENIED");

    const 跨区删除 = await 请求(区管B)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "跨区域删除" });
    expect(跨区删除.status).toBe(403);
    expect(跨区删除.body.error?.code).toBe("V3_DELETE_REGION_FORBIDDEN");
  });

  it("客户仍有关联进行中商机时阻断删除", async () => {
    const 客户 = await 创建客户报备("客户依赖阻断", 区域A, 渠道A, 区管A.id);
    await 创建商机("依赖商机", 客户, 区域A, 渠道A, 区管A.id);
    const 删除 = await 请求(超级管理员)
      .delete(`/api/registrations/${客户.registrationId}`)
      .send({ reason: "尝试删除有商机客户" });
    expect(删除.status).toBe(409);
    expect(删除.body.error?.code).toBe("V3_DELETE_DEPENDENCY_ACTIVE");
    expect(String(删除.body.error?.message)).toContain("进行中商机");
  });

  it("订单仅允许删除草稿或驳回状态，已确认订单必须走取消或回退", async () => {
    const 客户 = await 创建客户报备("订单状态校验", 区域A, 渠道A, 区管A.id);
    const 草稿订单 = await 创建订单("草稿", 客户, 区域A, 渠道A, 区管A.id, "draft");
    const 已确认订单 = await 创建订单("已确认", 客户, 区域A, 渠道A, 区管A.id, "confirmed");

    const 草稿删除 = await 请求(超级管理员)
      .delete(`/api/orders/${草稿订单}`)
      .send({ reason: "草稿订单不再使用" });
    expect(草稿删除.status, JSON.stringify(草稿删除.body)).toBe(200);
    expect(草稿删除.body.data.操作模式).toBe("direct");

    const 已确认删除 = await 请求(超级管理员)
      .delete(`/api/orders/${已确认订单}`)
      .send({ reason: "尝试直接删除已确认订单" });
    expect(已确认删除.status).toBe(409);
    expect(已确认删除.body.error?.code).toBe("V3_ORDER_DELETE_STATUS_FORBIDDEN");
  });

  it("超级管理员直接删除渠道商时归档主档、停用成员并隐藏列表", async () => {
    const 渠道 = await 创建渠道("直删渠道", 区域A);
    const 员工 = await 创建用户("partner_delete_staff", "渠道删除测试员工", "staff", "self", 区域A);
    await pool.query(
      `INSERT INTO channel.partner_members (partner_id, user_id, member_role_code, status_code)
       VALUES ($1::uuid, $2::uuid, 'staff', 'active')`,
      [渠道, 员工.id],
    );

    const 删除 = await 请求(超级管理员)
      .delete(`/api/partners/${渠道}`)
      .send({ reason: "渠道商测试数据作废" });
    expect(删除.status, JSON.stringify(删除.body)).toBe(200);
    expect(删除.body.data.操作模式).toBe("direct");

    const 状态 = await pool.query<{
      status_code: string;
      deleted_at: Date | null;
      delete_reason: string | null;
    }>(`SELECT status_code, deleted_at, delete_reason FROM channel.partners WHERE id = $1::uuid`, [
      渠道,
    ]);
    expect(状态.rows[0]?.status_code).toBe("archived");
    expect(状态.rows[0]?.deleted_at).not.toBeNull();
    expect(状态.rows[0]?.delete_reason).toBe("渠道商测试数据作废");

    const 成员 = await pool.query<{
      status_code: string;
      archived_at: Date | null;
      ended_at: Date | null;
    }>(
      `SELECT status_code, archived_at, ended_at FROM channel.partner_members
       WHERE partner_id = $1::uuid AND user_id = $2::uuid`,
      [渠道, 员工.id],
    );
    expect(成员.rows[0]?.status_code).toBe("disabled");
    expect(成员.rows[0]?.archived_at).not.toBeNull();
    expect(成员.rows[0]?.ended_at).not.toBeNull();

    const 列表 = await 请求(超级管理员)
      .get(`/api/partners?keyword=${encodeURIComponent(`${批次}-渠道商直删渠道`)}&pageSize=20`)
      .expect(200);
    expect(列表.body.data.分页.总数).toBe(0);

    const 审计 = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit.audit_logs
       WHERE target_id = $1 AND action_code = 'delete.direct' AND module_code = 'partner'`,
      [渠道],
    );
    expect(Number(审计.rows[0]?.count)).toBe(1);
  });

  it("区管提交渠道商删除申请后，超管审批通过才归档", async () => {
    const 渠道 = await 创建渠道("审批渠道", 区域A);
    const 申请 = await 请求(区管A)
      .delete(`/api/partners/${渠道}`)
      .send({ reason: "渠道商重复建档，申请清理" });
    expect(申请.status, JSON.stringify(申请.body)).toBe(200);
    expect(申请.body.data.操作模式).toBe("approval");
    const 审批编号 = String(申请.body.data.审批编号);
    expect(审批编号).toBeTruthy();

    const 申请后 = await pool.query<{
      deleted_at: Date | null;
      approval_type_code: string;
      target_type: string;
      applicant_partner_id: string | null;
      approval_status: string;
    }>(
      `SELECT p.deleted_at, a.approval_type_code, a.target_type,
              a.applicant_partner_id::text AS applicant_partner_id, a.status_code AS approval_status
       FROM channel.partners p
       JOIN ops.approvals a ON a.id = $2::uuid
       WHERE p.id = $1::uuid`,
      [渠道, 审批编号],
    );
    expect(申请后.rows[0]?.deleted_at).toBeNull();
    expect(申请后.rows[0]?.approval_type_code).toBe("business_deletion");
    expect(申请后.rows[0]?.target_type).toBe("partner");
    expect(申请后.rows[0]?.applicant_partner_id).toBeNull();
    expect(申请后.rows[0]?.approval_status).toBe("pending");

    const 审核中心 = await 请求(超级管理员)
      .get(
        `/api/stage9/approvals?keyword=${encodeURIComponent(`${批次}-渠道商审批渠道`)}&pageSize=20`,
      )
      .expect(200);
    const 删除审批 = (
      审核中心.body.data.数据 as Array<
        Record<string, unknown> & { 原始数据?: Record<string, unknown> }
      >
    ).find((项) => 项.原始数据?.approvalId === 审批编号);
    expect(删除审批?.类型).toBe("渠道商删除");
    expect(删除审批?.原始数据?.deleteReason).toBe("渠道商重复建档，申请清理");

    await 请求(超级管理员)
      .put(`/api/approvals/${审批编号}/status`)
      .send({ action: "approve", remark: "确认重复，同意归档" })
      .expect(200);

    const 归档后 = await pool.query<{
      status_code: string;
      deleted_at: Date | null;
      approval_status: string;
    }>(
      `SELECT p.status_code, p.deleted_at, a.status_code AS approval_status
       FROM channel.partners p
       JOIN ops.approvals a ON a.id = $2::uuid
       WHERE p.id = $1::uuid`,
      [渠道, 审批编号],
    );
    expect(归档后.rows[0]?.status_code).toBe("archived");
    expect(归档后.rows[0]?.deleted_at).not.toBeNull();
    expect(归档后.rows[0]?.approval_status).toBe("approved");

    const 审计 = await pool.query<{ action_code: string }>(
      `SELECT action_code FROM audit.audit_logs
       WHERE target_id = $1 AND action_code IN ('delete.requested', 'delete.approved')
       ORDER BY action_code`,
      [渠道],
    );
    expect(审计.rows.map((项) => 项.action_code)).toEqual(["delete.approved", "delete.requested"]);
  });

  it("超管驳回渠道商删除申请后主档保持不变", async () => {
    const 渠道 = await 创建渠道("驳回渠道", 区域A);
    const 申请 = await 请求(区管A)
      .delete(`/api/partners/${渠道}`)
      .send({ reason: "误提交渠道删除" })
      .expect(200);
    const 审批编号 = String(申请.body.data.审批编号);
    await 请求(超级管理员)
      .put(`/api/approvals/${审批编号}/status`)
      .send({ action: "reject", remark: "渠道仍在合作，不删除" })
      .expect(200);
    const 结果 = await pool.query<{
      status_code: string;
      deleted_at: Date | null;
      approval_status: string;
    }>(
      `SELECT p.status_code, p.deleted_at, a.status_code AS approval_status
       FROM channel.partners p
       JOIN ops.approvals a ON a.id = $2::uuid
       WHERE p.id = $1::uuid`,
      [渠道, 审批编号],
    );
    expect(结果.rows[0]?.status_code).toBe("active");
    expect(结果.rows[0]?.deleted_at).toBeNull();
    expect(结果.rows[0]?.approval_status).toBe("rejected");
  });

  it("渠道员工、普通管理员和跨区域区管不能删除渠道商", async () => {
    const 渠道 = await 创建渠道("权限渠道", 区域A);
    for (const 用户 of [渠道员工, 普通管理员]) {
      const 结果 = await 请求(用户)
        .delete(`/api/partners/${渠道}`)
        .send({ reason: "越权删除渠道商" });
      expect(结果.status).toBe(403);
      expect(结果.body.error?.code).toBe("V3_DELETE_PERMISSION_DENIED");
    }
    const 跨区 = await 请求(区管B)
      .delete(`/api/partners/${渠道}`)
      .send({ reason: "跨区域删除渠道商" });
    expect(跨区.status).toBe(403);
    expect(跨区.body.error?.code).toBe("V3_DELETE_REGION_FORBIDDEN");
  });

  it("渠道商仍有未解除的下级渠道时阻断删除", async () => {
    const 一级 = await 创建渠道("依赖一级", 区域A);
    const 二级 = await 创建渠道("依赖二级", 区域A);
    await pool.query(
      `UPDATE channel.partners SET partner_level_code = 'secondary' WHERE id = $1::uuid`,
      [二级],
    );
    await pool.query(
      `INSERT INTO channel.partner_relations (parent_partner_id, child_partner_id, relation_code)
       VALUES ($1::uuid, $2::uuid, 'primary_secondary')`,
      [一级, 二级],
    );
    const 删除 = await 请求(超级管理员)
      .delete(`/api/partners/${一级}`)
      .send({ reason: "尝试删除仍有下级的渠道商" });
    expect(删除.status).toBe(409);
    expect(删除.body.error?.code).toBe("V3_DELETE_DEPENDENCY_ACTIVE");
    expect(String(删除.body.error?.message)).toContain("二级渠道商");
  });
});

function 请求(用户: 测试用户) {
  const 客户端 = request(app);
  const 授权头 = { Authorization: 签发测试令牌(用户.username) };
  return {
    get: (路径: string) => 客户端.get(路径).set(授权头),
    put: (路径: string) => 客户端.put(路径).set(授权头),
    delete: (路径: string) => 客户端.delete(路径).set(授权头),
  };
}

function 签发测试令牌(username: string): string {
  return `Bearer v2.${Buffer.from(username, "utf8").toString("base64url")}.test`;
}

async function 准备角色(): Promise<void> {
  await pool.query(
    `INSERT INTO iam.roles (role_code, role_name, status_code)
     VALUES ('superadmin', '超级管理员', 'active'),
            ('admin', '管理员', 'active'),
            ('region_manager', '区域管理员', 'active'),
            ('staff', '销售代表', 'active')
     ON CONFLICT (role_code) DO UPDATE SET status_code = 'active'`,
  );
}

async function 创建区域(后缀: string): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO org.regions (region_code, region_name, region_level, status_code)
     VALUES ($1, $2, 'region', 'active') RETURNING id::text AS id`,
    [`RG-${批次}-${后缀}`, `${批次}-区域${后缀}`],
  );
  return result.rows[0]!.id;
}

async function 创建渠道(后缀: string, 区域编号: string): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO channel.partners (
       v2_source_id, partner_code, partner_name, normalized_name,
       partner_level_code, region_id, status_code, extra_json
     ) VALUES ($1, $1, $2, $3, 'primary', $4::uuid, 'active', $5::jsonb)
     RETURNING id::text AS id`,
    [
      `${批次}-PARTNER-${后缀}`,
      `${批次}-渠道商${后缀}`,
      `${批次}-渠道商${后缀}`.toLowerCase(),
      区域编号,
      JSON.stringify({ partnerName: `${批次}-渠道商${后缀}` }),
    ],
  );
  return result.rows[0]!.id;
}

async function 创建用户(
  后缀: string,
  显示名: string,
  角色: string,
  数据范围: string,
  区域编号: string,
): Promise<测试用户> {
  const username = `${批次.toLowerCase()}_${后缀}`;
  const result = await pool.query<测试用户>(
    `INSERT INTO iam.users (v2_source_id, username, display_name, status_code, region_id, extra_json)
     VALUES ($1, $2::citext, $3, 'active', $4::uuid, $5::jsonb)
     RETURNING id::text AS id, username::text AS username`,
    [username, username, `${批次}-${显示名}`, 区域编号, JSON.stringify({ role: 角色 })],
  );
  const 用户 = result.rows[0]!;
  await pool.query(
    `INSERT INTO iam.password_credentials (
       user_id, password_hash, algorithm, must_change_password, changed_at
     ) VALUES ($1::uuid, $2, 'scrypt', false, now())`,
    [用户.id, 创建密码散列("LrCRM@2026!")],
  );
  await pool.query(
    `INSERT INTO iam.user_roles (user_id, role_id)
     SELECT $1::uuid, id FROM iam.roles WHERE role_code = $2`,
    [用户.id, 角色],
  );
  await pool.query(
    `INSERT INTO org.staff_profiles (user_id, employee_no, title, data_scope_code, extra_json)
     VALUES ($1::uuid, $2, $3, $4, $5::jsonb)`,
    [用户.id, username, 显示名, 数据范围, JSON.stringify({ dataScopeCode: 数据范围 })],
  );
  return 用户;
}

async function 创建客户报备(
  名称后缀: string,
  区域编号: string,
  渠道编号: string,
  负责人编号: string,
): Promise<客户报备> {
  const 客户名称 = `${批次}-${名称后缀}`;
  const 客户 = await pool.query<{ id: string }>(
    `INSERT INTO crm.customers (
       customer_name, normalized_name, credit_code, owner_user_id, owner_partner_id,
       status_code, extra_json
     ) VALUES ($1, $2, $3, $4::uuid, $5::uuid, 'active', $6::jsonb)
     RETURNING id::text AS id`,
    [
      客户名称,
      客户名称.toLowerCase().replaceAll(" ", ""),
      `91${Date.now().toString().padStart(16, "0").slice(-16)}`,
      负责人编号,
      渠道编号,
      JSON.stringify({ customer: 客户名称, customerName: 客户名称 }),
    ],
  );
  const 报备 = await pool.query<{ id: string }>(
    `INSERT INTO crm.registrations (
       registration_no, customer_id, partner_id, owner_user_id, region_id,
       status_code, submitted_at, approved_at, extra_json
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'approved', now(), now(), $6::jsonb)
     RETURNING id::text AS id`,
    [
      `BB-${批次}-${名称后缀}-${Date.now()}`,
      客户.rows[0]!.id,
      渠道编号,
      负责人编号,
      区域编号,
      JSON.stringify({ customer: 客户名称, customerName: 客户名称, region: `${批次}-区域A` }),
    ],
  );
  return { customerId: 客户.rows[0]!.id, registrationId: 报备.rows[0]!.id };
}

async function 创建商机(
  名称后缀: string,
  客户: 客户报备,
  区域编号: string,
  渠道编号: string,
  负责人编号: string,
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO crm.opportunities (
       opportunity_no, customer_id, registration_id, partner_id, owner_user_id,
       region_id, stage_code, raw_stage_name, status_code, expected_amount, extra_json
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
       'registered', 'registered', 'active', 10000, $7::jsonb)
     RETURNING id::text AS id`,
    [
      `SJ-${Date.now()}-${名称后缀}`,
      客户.customerId,
      客户.registrationId,
      渠道编号,
      负责人编号,
      区域编号,
      JSON.stringify({ name: `${批次}-${名称后缀}`, customerName: `${批次}-${名称后缀}` }),
    ],
  );
  return result.rows[0]!.id;
}

async function 创建订单(
  名称后缀: string,
  客户: 客户报备,
  区域编号: string,
  渠道编号: string,
  负责人编号: string,
  状态: string,
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO crm.orders (
       order_no, customer_id, partner_id, owner_user_id, status_code,
       total_amount, extra_json
     ) VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, 1000, $6::jsonb)
     RETURNING id::text AS id`,
    [
      `LS-${批次}-${名称后缀}-${Date.now()}`,
      客户.customerId,
      渠道编号,
      负责人编号,
      状态,
      JSON.stringify({ customer: `${批次}-订单状态校验`, region: 区域编号 }),
    ],
  );
  return result.rows[0]!.id;
}

async function 清理历史测试数据(): Promise<void> {
  await 执行审计维护删除(pool, `actor_username LIKE $1 OR target_name LIKE $2`, [
    `delete-%`,
    `DELETE-%`,
  ]);
}

async function 清理当前批次数据(): Promise<void> {
  const 用户结果 = await pool.query<{ id: string }>(
    `SELECT id::text AS id FROM iam.users WHERE username::text LIKE $1`,
    [`${批次.toLowerCase()}_%`],
  );
  const 用户编号 = 用户结果.rows.map((项) => 项.id);
  const 客户结果 = await pool.query<{ id: string }>(
    `SELECT id::text AS id FROM crm.customers WHERE customer_name LIKE $1`,
    [`${批次}-%`],
  );
  const 客户编号 = 客户结果.rows.map((项) => 项.id);
  await pool.query(
    `DELETE FROM crm.orders WHERE order_no LIKE $1 OR customer_id = ANY($2::uuid[])`,
    [`LS-${批次}-%`, 客户编号],
  );
  await pool.query(
    `DELETE FROM crm.quotes
     WHERE customer_id = ANY($1::uuid[])
       OR opportunity_id IN (SELECT id FROM crm.opportunities WHERE customer_id = ANY($1::uuid[]))`,
    [客户编号],
  );
  await pool.query(`DELETE FROM crm.opportunities WHERE customer_id = ANY($1::uuid[])`, [客户编号]);
  await pool.query(
    `DELETE FROM crm.registrations WHERE registration_no LIKE $1 OR customer_id = ANY($2::uuid[])`,
    [`BB-${批次}-%`, 客户编号],
  );
  await pool.query(
    `DELETE FROM crm.customers WHERE id = ANY($1::uuid[]) OR customer_name LIKE $2`,
    [客户编号, `${批次}-%`],
  );
  if (用户编号.length) {
    await 执行审计维护删除(
      pool,
      `actor_user_id = ANY($1::uuid[]) OR actor_username LIKE $2 OR target_name LIKE $3`,
      [用户编号, `${批次.toLowerCase()}_%`, `${批次}-%`],
    );
    await pool.query(`DELETE FROM ops.notifications WHERE recipient_user_id = ANY($1::uuid[])`, [
      用户编号,
    ]);
  }
  await pool.query(
    `DELETE FROM channel.partner_relations WHERE parent_partner_id IN (
       SELECT id FROM channel.partners WHERE partner_code LIKE $1
     ) OR child_partner_id IN (
       SELECT id FROM channel.partners WHERE partner_code LIKE $1
     )`,
    [`${批次}-PARTNER-%`],
  );
  await pool.query(
    `DELETE FROM channel.partner_members WHERE partner_id IN (
       SELECT id FROM channel.partners WHERE partner_code LIKE $1
     )`,
    [`${批次}-PARTNER-%`],
  );
  await pool.query(
    `UPDATE channel.partners SET delete_approval_id = NULL WHERE partner_code LIKE $1`,
    [`${批次}-PARTNER-%`],
  );
  if (用户编号.length) {
    await pool.query(
      `DELETE FROM ops.approvals WHERE applicant_user_id = ANY($1::uuid[]) OR extra_json->>'targetName' LIKE $2`,
      [用户编号, `${批次}%`],
    );
  }
  await pool.query(`DELETE FROM channel.partners WHERE partner_code LIKE $1`, [
    `${批次}-PARTNER-%`,
  ]);
  if (用户编号.length) {
    await pool.query(`DELETE FROM org.staff_profiles WHERE user_id = ANY($1::uuid[])`, [用户编号]);
    await pool.query(`DELETE FROM iam.user_roles WHERE user_id = ANY($1::uuid[])`, [用户编号]);
    await pool.query(`DELETE FROM iam.password_credentials WHERE user_id = ANY($1::uuid[])`, [
      用户编号,
    ]);
    await pool.query(`DELETE FROM iam.users WHERE id = ANY($1::uuid[])`, [用户编号]);
  }
  await pool.query(`DELETE FROM org.regions WHERE region_code LIKE $1`, [`RG-${批次}-%`]);
}
