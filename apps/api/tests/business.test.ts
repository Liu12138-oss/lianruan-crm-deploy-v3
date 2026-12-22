import { randomUUID } from "node:crypto";

import { 创建测试环境变量 } from "@lianruan/testing";
import { Pool } from "pg";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { 创建密码散列 } from "../src/auth-routes.js";
import { 创建应用 } from "../src/index.js";
import { 执行审计维护删除 } from "./审计维护清理.js";

function 提取流水号(编号列表: string[]): number[] {
  return 编号列表.map((编号) => Number(编号.slice(-4))).sort((左, 右) => 左 - 右);
}

async function 查询当前业务流水(
  pool: Pool,
  类型: "quote" | "order" | "opportunity",
  提报账号: string,
): Promise<number> {
  const result = await pool.query<{ current_value: number }>(
    `
    SELECT current_value
    FROM crm.business_number_counters
    WHERE document_type = $1
      AND submitter_username = lower($2)
      AND business_date = (now() AT TIME ZONE 'Asia/Shanghai')::date
    `,
    [类型, 提报账号],
  );
  return Number(result.rows[0]?.current_value || 0);
}

async function 生成测试业务编号(
  pool: Pool,
  类型: "quote" | "order" | "opportunity",
  提报账号 = "",
): Promise<string> {
  const result = await pool.query<{ 编号: string }>(
    'SELECT crm.next_business_number($1, $2) AS "编号"',
    [类型, 提报账号],
  );
  const 编号 = result.rows[0]?.编号;
  if (!编号) throw new Error("生成渠道范围测试业务编号失败。");
  return 编号;
}

const 测试环境变量 = 创建测试环境变量();
if (!测试环境变量.DATABASE_URL) {
  throw new Error("阶段9.13业务测试必须配置 PostgreSQL DATABASE_URL，禁止回退内存模式。");
}

describe("阶段9业务兼容接口", () => {
  it("迁移用户可以使用统一初始化密码登录", async () => {
    const app = 创建应用({
      env: 创建测试环境变量({
        V3_DELIVERY_AUTH_ENABLED: "true",
        V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
        V3_DELIVERY_AUTH_USERS_JSON: "[]",
      }),
    });
    const 迁移用户 = await 读取可登录测试用户();
    expect(迁移用户.username).toBeTruthy();

    const agent = request.agent(app);
    const 登录 = await agent
      .post("/api/auth/login")
      .send({ username: 迁移用户.username, password: "LrCRM@2026!" })
      .expect(200);
    expect(登录.body.data.user.username).toBe(迁移用户.username);
    expect(登录.body.data.user.displayName).toBeTruthy();

    const 当前用户 = await agent.get("/api/auth/me").expect(200);
    expect(当前用户.body.data.user.username).toBe(迁移用户.username);
  });

  it("产品目录按V2实体分类返回功能、硬件和套餐", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const [全部产品, 功能模块, 硬件产品, 产品套餐] = await Promise.all([
      request(app).get("/api/products?pageSize=1").expect(200),
      request(app).get("/api/features?pageSize=1").expect(200),
      request(app).get("/api/hardware?pageSize=1").expect(200),
      request(app).get("/api/packages?pageSize=1").expect(200),
    ]);

    expect(全部产品.body.data.分页.总数).toBe(55);
    expect(功能模块.body.data.分页.总数).toBe(34);
    expect(硬件产品.body.data.分页.总数).toBe(15);
    expect(产品套餐.body.data.分页.总数).toBe(6);
    expect(功能模块.body.data.数据[0].类型).toBe("功能模块");
    expect(硬件产品.body.data.数据[0].类型).toBe("硬件产品");
    expect(产品套餐.body.data.数据[0].类型).toBe("产品套餐");
  });

  it("可以读取阶段8迁移样本的核心业务概览", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const res = await request(app).get("/api/stage9/overview").expect(200);

    expect(res.body.success).toBe(true);
    expect(
      res.body.data.统计.some(
        (项: { 标题: string; 数量: number }) => 项.标题 === "客户报备" && 项.数量 > 0,
      ),
    ).toBe(true);
    expect(res.body.data.迁移状态.批次编号).toBe("S8-RUN-20260727-001");
  });

  it("V2历史订单保留原合作伙伴和待确认流转", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `V2-LEGACY-ORDER-${Date.now()}`;
    const 客户名称 = `${批次}-客户`;
    const V2合作伙伴名称 = `${批次}-一级合作伙伴`;
    try {
      const [迁移批次, 客户, 实际归属渠道] = await Promise.all([
        pool.query<{ id: string }>(
          "SELECT id::text AS id FROM migration.migration_batches ORDER BY started_at DESC LIMIT 1",
        ),
        pool.query<{ id: string }>(
          "SELECT id::text AS id FROM crm.customers ORDER BY created_at LIMIT 1",
        ),
        pool.query<{ id: string; partner_name: string }>(
          "SELECT id::text AS id, partner_name FROM channel.partners WHERE status_code = 'active' ORDER BY created_at LIMIT 1",
        ),
      ]);
      const 迁移批次编号 = 迁移批次.rows[0]?.id;
      const 客户编号 = 客户.rows[0]?.id;
      const 实际渠道 = 实际归属渠道.rows[0];
      if (!迁移批次编号 || !客户编号 || !实际渠道) {
        throw new Error("缺少V2历史订单兼容测试所需的基础数据。");
      }

      await pool.query(
        `
        INSERT INTO migration.v2_raw_records (
          batch_id, entity_name, source_id, source_sha256, raw_json, redacted_json, process_status
        )
        VALUES ($1::uuid, 'orders', $2, repeat('a', 64), $3::jsonb, $3::jsonb, 'loaded')
        `,
        [
          迁移批次编号,
          批次,
          JSON.stringify({
            data: {
              id: 批次,
              customer: 客户名称,
              partnerId: "V2-SECONDARY-PARTNER",
              partnerName: 实际渠道.partner_name,
              assignedPartnerId: "V2-PRIMARY-PARTNER",
              assignedPartnerName: V2合作伙伴名称,
              status: "pending",
              total: 5060,
            },
          }),
        ],
      );
      await pool.query(
        `
        INSERT INTO crm.orders (
          v2_source_id, order_no, customer_id, partner_id, status_code, total_amount, extra_json
        )
        VALUES ($1, $1, $2::uuid, $3::uuid, 'pending_primary_confirm', 5060, $4::jsonb)
        `,
        [
          批次,
          客户编号,
          实际渠道.id,
          JSON.stringify({
            id: 批次,
            customer: 客户名称,
            partnerId: "V2-SECONDARY-PARTNER",
            partnerName: 实际渠道.partner_name,
            assignedPartnerId: "V2-PRIMARY-PARTNER",
            assignedPartnerName: V2合作伙伴名称,
            status: "pending_primary_confirm",
            total: 5060,
          }),
        ],
      );

      const 列表 = await request(app)
        .get(`/api/v2/orders?keyword=${encodeURIComponent(批次)}&pageSize=20`)
        .expect(200);
      const 历史订单 = 列表.body.data.find((项: { id?: string }) => 项.id === 批次);
      expect(历史订单?.legacyV2Order).toBe(true);
      expect(历史订单?.status).toBe("pending");
      expect(历史订单?.statusName).toBe("待确认");
      expect(历史订单?.partnerName).toBe(实际渠道.partner_name);

      const 确认 = await request(app)
        .put(`/api/v2/orders/${批次}/status`)
        .send({ status: "processing", reason: "V2历史订单确认" })
        .expect(200);
      expect(确认.body.data.status).toBe("processing");

      const 发货 = await request(app)
        .put(`/api/v2/orders/${批次}/status`)
        .send({ status: "shipped", reason: "V2历史订单确认发货" })
        .expect(200);
      expect(发货.body.data.status).toBe("shipped");

      const 完成 = await request(app)
        .put(`/api/v2/orders/${批次}/status`)
        .send({ status: "completed", reason: "V2历史订单完成" })
        .expect(200);
      expect(完成.body.data.status).toBe("completed");

      const 状态历史 = await pool.query<{
        from_status_code: string | null;
        to_status_code: string;
      }>(
        `
        SELECT h.from_status_code, h.to_status_code
        FROM crm.order_status_history h
        JOIN crm.orders o ON o.id = h.order_id
        WHERE o.v2_source_id = $1
        ORDER BY h.changed_at ASC
        `,
        [批次],
      );
      expect(状态历史.rows).toEqual([
        { from_status_code: "pending", to_status_code: "processing" },
        { from_status_code: "processing", to_status_code: "shipped" },
        { from_status_code: "shipped", to_status_code: "completed" },
      ]);
    } finally {
      await pool.query("DELETE FROM crm.orders WHERE v2_source_id = $1", [批次]);
      await pool.query(
        "DELETE FROM migration.v2_raw_records WHERE entity_name = 'orders' AND source_id = $1",
        [批次],
      );
      await pool.end();
    }
  });

  it("可以跑通报备、商机、报价、订单第一闭环", async () => {
    const app = 创建应用({
      env: {
        ...测试环境变量,
        V3_DELIVERY_AUTH_ENABLED: "true",
        V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
        V3_DELIVERY_AUTH_USERS_JSON: "[]",
      },
    });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });

    const 批次 = `ORDER-FORMAL-${Date.now()}`;
    await 准备渠道范围测试角色(pool);
    const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
    const 区域管理员 = await 创建渠道范围测试用户(
      pool,
      批次,
      "region_manager",
      "区域管理员",
      "region_manager",
      "region",
      区域编号,
    );
    const 唯一后缀 = randomUUID();
    const 客户名称 = `阶段9自动化验收客户-${唯一后缀}`;
    const 信用代码 = `91370000${String(Date.now()).slice(-10)}`;
    const 报备 = await request(app)
      .post("/api/registrations")
      .send({
        customer: 客户名称,
        creditCode: 信用代码,
        contact: "验收联系人",
        phone: "13800000000",
        region: `${批次}-测试区域`,
      })
      .expect(200);
    expect(报备.body.data.状态).toBe("pending");
    expect(报备.body.data.原始数据.creditCode).toBe(信用代码);
    expect(报备.body.data.编号).toMatch(/^BB-.+-\d{8}-\d{4}$/);

    const V2报备详情 = await request(app)
      .get(`/api/v2/registrations/${报备.body.data.id}`)
      .expect(200);
    expect(V2报备详情.body.data.creditCode).toBe(信用代码);

    const 待审核列表 = await request(app)
      .get("/api/stage9/approvals?status=pending&pageSize=20")
      .expect(200);
    expect(
      待审核列表.body.data.数据.some(
        (项: { 客户名称: string; 状态: string }) =>
          项.客户名称 === 客户名称 && 项.状态 === "pending",
      ),
    ).toBe(true);

    const 审核 = await request(app)
      .put(`/api/registrations/${报备.body.data.id}/status`)
      .send({ status: "approved", reason: "阶段9自动化审核通过" })
      .expect(200);
    expect(审核.body.data.状态).toBe("approved");
    expect(审核.body.data.原始数据.protectDays).toBe(180);
    expect(审核.body.data.原始数据.expireAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const 已审核详情 = await request(app)
      .get(`/api/registrations/${报备.body.data.id}`)
      .expect(200);
    expect(已审核详情.body.data.状态).toBe("approved");
    expect(已审核详情.body.data.原始数据.creditCode).toBe(信用代码);

    const 商机 = await request(app)
      .post("/api/opportunities")
      .send({
        registrationId: 报备.body.data.id,
        name: "阶段9自动化验收商机",
        amount: 88000,
        assignedRegionManagerUserId: 区域管理员.id,
      })
      .expect(200);
    expect(商机.body.data.客户名称).toBe(客户名称);

    const 创建商机后的报备 = await request(app)
      .get(`/api/registrations/${报备.body.data.id}`)
      .expect(200);
    expect(创建商机后的报备.body.data.状态).toBe("approved");
    expect(创建商机后的报备.body.data.原始数据.convertedOpportunityId).toBe(商机.body.data.id);

    const 产品列表 = await request(app).get("/api/products?pageSize=3").expect(200);
    const 产品编号 = 产品列表.body.data.数据[0].id;
    const 试算 = await request(app)
      .post("/api/quotes/workload-preview")
      .send({ opportunityId: 商机.body.data.id, endpoints: 120, productIds: [产品编号] })
      .expect(200);
    expect(试算.body.data.workloadDays).toBeGreaterThan(0);

    const 报价 = await request(app)
      .post("/api/quotes")
      .send({ opportunityId: 商机.body.data.id, endpoints: 120, productIds: [产品编号] })
      .expect(200);
    expect(报价.body.data.状态).toBe("draft");
    const 报价版本 = await pool.query<{ row_version: number }>(
      "SELECT row_version FROM crm.quotes WHERE id=$1::uuid",
      [报价.body.data.id],
    );

    const 修改报价 = await request(app)
      .put(`/api/quotes/${报价.body.data.id}`)
      .send({
        opportunityId: 商机.body.data.id,
        endpoints: 120,
        productIds: [产品编号],
        validDays: 45,
        quoteMode: "custom",
        rowVersion: 报价版本.rows[0]?.row_version,
      })
      .expect(200);
    expect(Number(修改报价.body.data.原始数据.validDays)).toBe(45);
    const 报价有效期落库 = await pool.query<{ valid_days: string }>(
      `SELECT COALESCE(extra_json->>'validDays', '') AS valid_days
         FROM crm.quotes WHERE id = $1::uuid`,
      [报价.body.data.id],
    );
    expect(报价有效期落库.rows[0]?.valid_days).toBe("45");

    const 报价PDF = await request(app)
      .get(`/api/quotes/${encodeURIComponent(报价.body.data.id)}/pdf`)
      .expect(200);
    expect(报价PDF.headers["content-type"]).toMatch(/^application\/pdf/);
    expect(报价PDF.headers["content-disposition"]).toContain("filename*=UTF-8''");
    expect(报价PDF.body.subarray(0, 8).toString("binary")).toBe("%PDF-1.7");

    const 订单 = await request(app)
      .post("/api/orders")
      .send({ quoteId: 报价.body.data.id })
      .expect(200);
    expect(订单.body.data.状态).toBe("primary_confirmed");
    expect(订单.body.data.原始数据.assignedRegionManagerUserId).toBe(区域管理员.id);
    expect(订单.body.data.原始数据.assignedRegionManagerName).toBe(区域管理员.display_name);
    const 建单审计 = await pool.query<{ action_code: string }>(
      `SELECT action_code FROM audit.audit_logs
       WHERE module_code = 'orders' AND target_id = $1::text
       ORDER BY created_at ASC`,
      [订单.body.data.id],
    );
    expect(建单审计.rows.map((项) => 项.action_code)).toEqual(
      expect.arrayContaining(["create_from_quote", "order.approval.assignee"]),
    );

    const V2订单列表 = await request(app).get("/api/v2/orders?pageSize=20").expect(200);
    const V2订单 = V2订单列表.body.data.find(
      (项: { uuid?: string }) => 项.uuid === 订单.body.data.id,
    );
    expect(V2订单?.id).toMatch(/^LS-.+-\d{8}-\d{4}$/);
    const 渠道商 = await 创建渠道范围测试渠道(pool, 批次, "正式编号", 区域编号);
    const 超级管理员 = await 创建渠道范围测试用户(
      pool,
      批次,
      "superadmin",
      "超级管理员",
      "superadmin",
      "all",
      区域编号,
    );
    await pool.query(
      "UPDATE channel.partners SET region_id = $2::uuid, city_name = '南京市', agreement_no = $3, country_calling_code = '86' WHERE id = $1::uuid",
      [渠道商.id, 区域编号, `${批次}-协议`],
    );
    await pool.query("UPDATE crm.orders SET partner_id = $2::uuid WHERE id = $1::uuid", [
      订单.body.data.id,
      渠道商.id,
    ]);

    const 区管确认 = await request(app)
      .put(`/api/orders/${订单.body.data.id}/status`)
      .send({
        status: "pending_superadmin_confirm",
        action: "region_confirm",
        reason: "阶段9自动化区管确认",
      })
      .set("Authorization", 签发测试V2令牌(区域管理员.username))
      .expect(200);
    expect(区管确认.body.data.状态).toBe("pending_superadmin_confirm");
    expect(区管确认.body.data.编号).toBe(`${批次}-协议-smb-${区域管理员.username}-025-01`);
    expect(区管确认.body.data.原始数据.regionConfirmedByName).toBe(区域管理员.display_name);
    expect(区管确认.body.data.原始数据.preRegionOrderNo).toMatch(/^LS-.+-\d{8}-\d{4}$/);
    expect(区管确认.body.data.原始数据.numberNotice).toContain("区管邮箱缺失");
    const 普通路径预审 = await pool.query<{ trigger_code: string; status_code: string }>(
      `
      SELECT trigger_code, status_code
      FROM integration.order_preapproval_requests
      WHERE order_id = $1::uuid
      `,
      [订单.body.data.id],
    );
    expect(普通路径预审.rows).toEqual([
      { trigger_code: "region_confirmed", status_code: "pending" },
    ]);
    const 区管确认审计 = await pool.query<{ action_code: string }>(
      `SELECT action_code FROM audit.audit_logs
       WHERE module_code = 'orders' AND target_id = $1::text
       ORDER BY created_at DESC LIMIT 1`,
      [订单.body.data.id],
    );
    expect(区管确认审计.rows[0]?.action_code).toBe("region_confirm");

    const 超管确认 = await request(app)
      .put(`/api/orders/${订单.body.data.id}/status`)
      .send({ status: "confirmed", reason: "阶段9自动化超管确认" })
      .set("Authorization", 签发测试V2令牌(超级管理员.username))
      .expect(200);
    expect(超管确认.body.data.状态).toBe("confirmed");
    expect(超管确认.body.data.原始数据.warrantyStartDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(超管确认.body.data.原始数据.warrantyEndDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(超管确认.body.data.原始数据.warrantyManualOverride).toBe(false);
    const 超管确认审计 = await pool.query<{ action_code: string }>(
      `SELECT action_code FROM audit.audit_logs
       WHERE module_code = 'orders' AND target_id = $1::text
       ORDER BY created_at DESC LIMIT 1`,
      [订单.body.data.id],
    );
    expect(超管确认审计.rows[0]?.action_code).toBe("superadmin_confirm");
    const 调价后的预审 = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM integration.order_preapproval_requests WHERE order_id = $1::uuid`,
      [订单.body.data.id],
    );
    expect(调价后的预审.rows[0]?.count).toBe("1");
    const 收益冻结事件 = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM ops.outbox_events
       WHERE event_type='crm.quote.profit.freeze.requested'
         AND payload_json->>'orderId'=$1`,
      [订单.body.data.id],
    );
    expect(收益冻结事件.rows[0]?.count).toBe("1");
    await pool.end();
  }, 30000);

  it("商机直接跟进写入历史并在商机查询与审计中同步返回", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `OPPORTUNITY-FOLLOWUP-${Date.now()}`;
    let 商机编号 = "";
    let 当前阶段 = "";
    try {
      const { 区域名称, 区管 } = await 准备商机区管(pool, 批次);
      const 创建 = await request(app)
        .post("/api/opportunities")
        .send({
          customer: `${批次}-客户`,
          name: `${批次}-商机`,
          amount: 120000,
          region: 区域名称,
          assignedRegionManagerUserId: 区管.id,
        })
        .expect(200);
      商机编号 = 创建.body.data.id;
      当前阶段 = 创建.body.data.原始数据.stage || 创建.body.data.状态;

      const 跟进 = await request(app)
        .put(`/api/opportunities/${商机编号}`)
        .send({
          stage: 当前阶段,
          followup: "客户确认技术方案范围，下周安排 POC 测试。",
          followupMethod: "现场拜访",
          nextStep: "输出 POC 测试计划并确认参与人员",
          changeReason: "记录商机跟进（现场拜访）",
        })
        .expect(200);
      expect(跟进.body.data.原始数据.followup).toBe("客户确认技术方案范围，下周安排 POC 测试。");
      expect(跟进.body.data.原始数据.followups).toHaveLength(1);
      expect(跟进.body.data.原始数据.followups[0]).toMatchObject({
        content: "客户确认技术方案范围，下周安排 POC 测试。",
        method: "现场拜访",
        stage: 当前阶段,
        nextStep: "输出 POC 测试计划并确认参与人员",
      });

      const 列表 = await request(app)
        .get(`/api/opportunities?keyword=${encodeURIComponent(批次)}&pageSize=20`)
        .expect(200);
      const 命中 = 列表.body.data.数据.find((项: { id: string }) => 项.id === 商机编号);
      expect(命中?.原始数据.followups).toHaveLength(1);
      expect(命中?.原始数据.followups[0].nextFollowAt).toBe("");
      expect(命中?.原始数据.followups[0].stage).toBe(当前阶段);

      const [跟进落库, 审计] = await Promise.all([
        pool.query<{
          content: string;
          method: string;
          stage: string;
          next_step: string;
          next_date: string | null;
        }>(
          `
          SELECT content, extra_json->>'method' AS method, extra_json->>'stage' AS stage,
                 extra_json->>'nextStep' AS next_step,
                 to_char(next_action_at, 'YYYY-MM-DD') AS next_date
          FROM crm.opportunity_followups
          WHERE opportunity_id = $1::uuid
          ORDER BY followup_at DESC
          LIMIT 1
          `,
          [商机编号],
        ),
        pool.query<{ action_code: string }>(
          `
          SELECT action_code
          FROM audit.audit_logs
          WHERE module_code = 'opportunities' AND target_id = $1
          ORDER BY created_at DESC
          LIMIT 1
          `,
          [商机编号],
        ),
      ]);
      expect(跟进落库.rows[0]).toEqual({
        content: "客户确认技术方案范围，下周安排 POC 测试。",
        method: "现场拜访",
        stage: 当前阶段,
        next_step: "输出 POC 测试计划并确认参与人员",
        next_date: null,
      });
      expect(审计.rows[0]?.action_code).toBe("opportunity.updated");
    } finally {
      if (商机编号) {
        await pool.query("DELETE FROM crm.opportunity_followups WHERE opportunity_id = $1::uuid", [
          商机编号,
        ]);
        await pool.query("DELETE FROM crm.opportunities WHERE id = $1::uuid", [商机编号]);
        await 执行审计维护删除(pool, "module_code = 'opportunities' AND target_id = $1", [
          商机编号,
        ]);
      }
      await pool.query(
        "DELETE FROM crm.customers WHERE customer_name = $1 AND NOT EXISTS (SELECT 1 FROM crm.opportunities o WHERE o.customer_id = crm.customers.id)",
        [`${批次}-客户`],
      );
      await pool.end();
    }
  });

  it("赢单和输单商机允许编辑且必须记录变更原因和前后值", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `OPPORTUNITY-EDIT-AUDIT-${Date.now()}`;
    let 商机编号 = "";
    try {
      const { 区域名称, 区管 } = await 准备商机区管(pool, 批次);
      const 报备 = await request(app)
        .post("/api/registrations")
        .send({
          customer: `${批次}-客户`,
          creditCode: `91370${Date.now().toString().slice(-13)}`,
          contact: "商机编辑验收联系人",
          phone: "13800000001",
          region: 区域名称,
        })
        .expect(200);
      await request(app)
        .put(`/api/registrations/${报备.body.data.id}/status`)
        .send({ status: "approved", reason: "商机编辑验收" })
        .expect(200);
      const 创建 = await request(app)
        .post("/api/opportunities")
        .send({
          registrationId: 报备.body.data.id,
          name: `${批次}-商机`,
          amount: 1000,
          assignedRegionManagerUserId: 区管.id,
        })
        .expect(200);
      商机编号 = 创建.body.data.id;

      await request(app).put(`/api/opportunities/${商机编号}`).send({ stage: "lost" }).expect(400);

      const 输单编辑 = await request(app)
        .put(`/api/opportunities/${商机编号}`)
        .send({ stage: "lost", amount: 1200, changeReason: "客户暂缓采购，修正预计金额" })
        .expect(200);
      expect(输单编辑.body.data.状态).toBe("lost");
      expect(Number(输单编辑.body.data.金额)).toBe(1200);

      const 赢单编辑 = await request(app)
        .put(`/api/opportunities/${商机编号}`)
        .send({
          stage: "won",
          name: `${批次}-商机-重新激活`,
          changeReason: "客户重新启动采购，恢复商机",
        })
        .expect(200);
      expect(赢单编辑.body.data.状态).toBe("won");
      expect(赢单编辑.body.data.标题).toBe(`${批次}-商机-重新激活`);

      await request(app)
        .put(`/api/opportunities/${商机编号}`)
        .send({ stage: "won", changeReason: "重复保存验收" })
        .expect(200);

      const 审计 = await pool.query<{
        message: string;
        before_json: Record<string, unknown>;
        after_json: Record<string, unknown>;
      }>(
        `
        SELECT message, before_json, after_json
        FROM audit.audit_logs
        WHERE target_id = $1 AND action_code = 'opportunity.updated'
        ORDER BY created_at ASC
        `,
        [商机编号],
      );
      expect(审计.rows).toHaveLength(2);
      const 输单审计 = 审计.rows.find((项) => 项.after_json.stage === "lost");
      const 赢单审计 = 审计.rows.find((项) => 项.after_json.stage === "won");
      expect(输单审计?.message).toContain("客户暂缓采购，修正预计金额");
      expect(输单审计?.before_json.stage).not.toBe("lost");
      expect(输单审计?.after_json.stage).toBe("lost");
      expect(赢单审计?.message).toContain("客户重新启动采购，恢复商机");
      expect(赢单审计?.before_json.stage).toBe("lost");
      expect(赢单审计?.after_json.stage).toBe("won");
    } finally {
      if (商机编号)
        await pool.query("DELETE FROM crm.opportunities WHERE id::text = $1", [商机编号]);
      await pool.end();
    }
  });

  it("报备审核的各正式入口只为一次真实状态转换写入一次发件箱事件", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const 唯一后缀 = randomUUID();
      const 报备 = await request(app)
        .post("/api/registrations")
        .send({
          customer: `消息发件箱审核验收客户-${唯一后缀}`,
          creditCode: `91370001${String(Date.now()).slice(-10)}`,
          contact: "验收联系人",
          phone: "13800000001",
        })
        .expect(200);
      const 报备编号 = 报备.body.data.id as string;

      await request(app)
        .put(`/api/registrations/${报备编号}/status`)
        .send({ status: "approved", reason: "审核通过" })
        .expect(200);
      await request(app)
        .put(`/api/registrations/${报备编号}/status`)
        .send({ status: "approved", reason: "重复提交" })
        .expect(409);

      const 待驳回报备 = await request(app)
        .post("/api/registrations")
        .send({
          customer: `消息发件箱驳回验收客户-${唯一后缀}`,
          creditCode: `91370002${String(Date.now()).slice(-10)}`,
          contact: "验收联系人",
          phone: "13800000002",
        })
        .expect(200);
      const 待驳回报备编号 = 待驳回报备.body.data.id as string;
      await request(app)
        .put(`/api/registrations/${待驳回报备编号}/status`)
        .send({ status: "rejected", reason: "重新审核驳回" })
        .expect(200);
      await request(app)
        .put(`/api/registrations/${待驳回报备编号}/status`)
        .send({ status: "rejected", reason: "重复提交" })
        .expect(409);

      const 事件 = await pool.query<{ event_type: string; count: string }>(
        `
        SELECT event_type, COUNT(*)::text AS count
        FROM ops.outbox_events
        WHERE aggregate_type = 'registration'
          AND aggregate_id = ANY($1::uuid[])
          AND event_type IN ('crm.registration.approved', 'crm.registration.rejected')
        GROUP BY event_type
        ORDER BY event_type
        `,
        [[报备编号, 待驳回报备编号]],
      );
      expect(事件.rows).toEqual([
        { event_type: "crm.registration.approved", count: "1" },
        { event_type: "crm.registration.rejected", count: "1" },
      ]);
    } finally {
      await pool.end();
    }
  });

  it("既有业务和V2导入数据均统一为当前编号规则，并保留原编号追溯信息", async () => {
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const [商机, 报价, 订单, V2追溯] = await Promise.all([
        pool.query<{ 不合规数: string }>(
          "SELECT COUNT(*) FILTER (WHERE opportunity_no !~ '^SJ-[0-9]{8}-[0-9]{4}$') AS \"不合规数\" FROM crm.opportunities",
        ),
        pool.query<{ 不合规数: string }>(
          `
          SELECT COUNT(*) FILTER (
            WHERE q.quote_no !~ '^BJ-.+-[0-9]{8}-[0-9]{4}$'
              OR q.quote_no NOT LIKE 'BJ-' || u.username::text || '-' ||
                to_char((q.created_at AT TIME ZONE 'Asia/Shanghai')::date, 'YYYYMMDD') || '-%'
          ) AS "不合规数"
          FROM crm.quotes q
          JOIN iam.users u ON u.id = q.owner_user_id
          `,
        ),
        pool.query<{ 不合规数: string }>(
          `
          SELECT COUNT(*) FILTER (
            WHERE o.order_no !~ '^LS-.+-[0-9]{8}-[0-9]{4}$'
              OR o.order_no NOT LIKE 'LS-' || COALESCE(NULLIF(o.extra_json->>'submittedByUsername', ''), u.username::text) || '-' ||
                to_char((o.created_at AT TIME ZONE 'Asia/Shanghai')::date, 'YYYYMMDD') || '-%'
          ) AS "不合规数"
          FROM crm.orders o
          JOIN iam.users u ON u.id = o.owner_user_id
          WHERE o.pre_region_order_no IS NULL
          `,
        ),
        pool.query<{ V2总数: string; 已保留原编号数: string }>(
          `
          SELECT
            COUNT(*) FILTER (WHERE v2_source_id IS NOT NULL) AS "V2总数",
            COUNT(*) FILTER (
              WHERE v2_source_id IS NOT NULL
                AND COALESCE(extra_json->>'legacyBusinessNumber', '') = v2_source_id
            ) AS "已保留原编号数"
          FROM (
            SELECT v2_source_id, extra_json FROM crm.opportunities
            UNION ALL
            SELECT v2_source_id, extra_json FROM crm.quotes
            UNION ALL
            SELECT v2_source_id, extra_json FROM crm.orders
          ) AS 业务记录
          `,
        ),
      ]);

      expect(Number(商机.rows[0]?.不合规数 || 0)).toBe(0);
      expect(Number(报价.rows[0]?.不合规数 || 0)).toBe(0);
      expect(Number(订单.rows[0]?.不合规数 || 0)).toBe(0);
      expect(Number(V2追溯.rows[0]?.V2总数 || 0)).toBeGreaterThan(0);
      expect(Number(V2追溯.rows[0]?.已保留原编号数 || 0)).toBe(Number(V2追溯.rows[0]?.V2总数 || 0));
    } finally {
      await pool.end();
    }
  });

  it("报备、商机、报价和订单始终返回同一关联链上的当前业务编号", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    let 关联订单号 = "";
    try {
      const 关联订单 = await pool.query<{ order_no: string }>(
        `
        SELECT o.order_no
        FROM crm.orders o
        JOIN crm.quotes q ON q.id = o.quote_id
        JOIN crm.opportunities op ON op.id = q.opportunity_id
        JOIN crm.registrations r ON r.id = op.registration_id
        WHERE o.order_no IS NOT NULL
          AND q.quote_no IS NOT NULL
          AND op.opportunity_no IS NOT NULL
          AND r.registration_no IS NOT NULL
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 1
        `,
      );
      关联订单号 = 关联订单.rows[0]?.order_no || "";
      expect(关联订单号).toBeTruthy();
    } finally {
      await pool.end();
    }
    const 订单列表 = await request(app)
      .get(`/api/v2/orders?pageSize=20&keyword=${encodeURIComponent(关联订单号)}`)
      .expect(200);
    const 已关联订单 = 订单列表.body.data.find(
      (item: { id?: string; quoteNo?: string; opportunityNo?: string; registrationNo?: string }) =>
        item.id === 关联订单号 && item.quoteNo && item.opportunityNo && item.registrationNo,
    );

    expect(已关联订单?.quoteNo).toMatch(/^BJ-.+-\d{8}-\d{4}$/);
    expect(已关联订单?.opportunityNo).toMatch(/^SJ-\d{8}-\d{4}$/);
    expect(已关联订单?.registrationNo).toBeTruthy();
  });

  it("报价和订单按提报登录账号及自然日生成独立递增编号", async () => {
    const app = 创建应用({
      env: 创建测试环境变量({
        V3_DELIVERY_AUTH_ENABLED: "true",
        V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
        V3_DELIVERY_AUTH_USERS_JSON: "[]",
      }),
    });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const { 区域名称, 区管 } = await 准备商机区管(pool, `QUOTE-ORDER-NO-${Date.now()}`);
      const 登录用户 = { username: "admin" };
      const 提报账号 = 登录用户.username;
      const 客户名称 = `编号规则客户-${Date.now()}`;
      const agent = request.agent(app);
      await agent
        .post("/api/auth/login")
        .send({ username: 提报账号, password: "LrCRM@2026!" })
        .expect(200);
      const [已有报价流水, 已有订单流水] = await Promise.all([
        查询当前业务流水(pool, "quote", 提报账号),
        查询当前业务流水(pool, "order", 提报账号),
      ]);
      const 商机 = await agent
        .post("/api/opportunities")
        .send({
          customer: 客户名称,
          name: `${客户名称}-商机`,
          region: 区域名称,
          assignedRegionManagerUserId: 区管.id,
        })
        .expect(200);

      const 报价响应 = await Promise.all(
        ["报价一", "报价二"].map((名称) =>
          agent
            .post("/api/quotes")
            .send({ opportunityId: 商机.body.data.id, name: 名称 })
            .expect(200),
        ),
      );
      const 报价一 = 报价响应[0];
      const 报价二 = 报价响应[1];
      if (!报价一 || !报价二) throw new Error("创建编号测试报价失败。");
      const 订单响应 = await Promise.all(
        [报价一, 报价二].map((报价) =>
          agent.post("/api/orders").send({ quoteId: 报价.body.data.id }).expect(200),
        ),
      );
      const 订单一 = 订单响应[0];
      const 订单二 = 订单响应[1];
      if (!订单一 || !订单二) throw new Error("创建编号测试订单失败。");

      const 报价编号 = [报价一.body.data.编号, 报价二.body.data.编号].sort();
      const 订单编号 = [订单一.body.data.编号, 订单二.body.data.编号].sort();
      const 编号正则 = new RegExp(`^BJ-${提报账号}-\\d{8}-(\\d{4})$`);
      const 订单编号正则 = new RegExp(`^LS-${提报账号}-\\d{8}-(\\d{4})$`);

      for (const 编号 of 报价编号) expect(编号).toMatch(编号正则);
      for (const 编号 of 订单编号) expect(编号).toMatch(订单编号正则);
      expect(提取流水号(报价编号)).toEqual([已有报价流水 + 1, 已有报价流水 + 2]);
      expect(提取流水号(订单编号)).toEqual([已有订单流水 + 1, 已有订单流水 + 2]);
    } finally {
      await pool.end();
    }
  });

  it("商机按自然日全局递增编号且不关联登录账号", async () => {
    const app = 创建应用({
      env: 创建测试环境变量({
        V3_DELIVERY_AUTH_ENABLED: "true",
        V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
        V3_DELIVERY_AUTH_USERS_JSON: "[]",
      }),
    });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const { 区域名称, 区管 } = await 准备商机区管(pool, `OPPORTUNITY-NO-${Date.now()}`);
      const 登录用户 = { username: "admin" };
      const agent = request.agent(app);
      await agent
        .post("/api/auth/login")
        .send({ username: 登录用户.username, password: "LrCRM@2026!" })
        .expect(200);
      const 已有流水 = await 查询当前业务流水(pool, "opportunity", "global");
      const 批次 = `商机编号规则-${Date.now()}`;

      const 响应 = await Promise.all(
        ["一", "二"].map((后缀) =>
          agent
            .post("/api/opportunities")
            .send({
              customer: `${批次}-${后缀}`,
              name: `${批次}-${后缀}-商机`,
              region: 区域名称,
              assignedRegionManagerUserId: 区管.id,
            })
            .expect(200),
        ),
      );
      const 编号列表 = 响应.map((项目) => 项目.body.data.编号).sort();
      for (const 编号 of 编号列表) expect(编号).toMatch(/^SJ-\d{8}-\d{4}$/);
      expect(编号列表.some((编号) => 编号.includes(登录用户.username))).toBe(false);
      expect(提取流水号(编号列表)).toEqual([已有流水 + 1, 已有流水 + 2]);
    } finally {
      await pool.end();
    }
  });

  it("二级分销商报价转订单后必须经过一级、区管和超管确认", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-FLOW-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 一级分销商 = await 创建渠道范围测试渠道(pool, 批次, "一级", 区域编号);
      const 二级分销商 = await 创建渠道范围测试渠道(pool, 批次, "二级", 区域编号);
      await pool.query(
        `
        UPDATE channel.partners
        SET partner_level_code = 'secondary',
            extra_json = extra_json || $2::jsonb,
            updated_at = now()
        WHERE id = $1::uuid
        `,
        [
          二级分销商.id,
          JSON.stringify({
            partnerLevel: "secondary",
            parentPartnerId: 一级分销商.partner_code,
            parentPartnerIds: [一级分销商.partner_code],
          }),
        ],
      );
      await pool.query("DELETE FROM channel.partner_relations WHERE child_partner_id = $1::uuid", [
        二级分销商.id,
      ]);
      await pool.query(
        `
        INSERT INTO channel.partner_relations (parent_partner_id, child_partner_id, relation_code)
        VALUES ($1::uuid, $2::uuid, 'primary_secondary')
        `,
        [一级分销商.id, 二级分销商.id],
      );
      const 二级员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "secondary_staff",
        "二级员工",
        "staff",
        "self",
        区域编号,
      );
      const 一级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "primary_admin",
        "一级管理员",
        "partner_admin",
        "partner",
        区域编号,
      );
      const 区域管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager",
        "区域管理员",
        "region_manager",
        "region",
        区域编号,
      );
      const 同区域其他区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_other",
        "同区域其他区管",
        "region_manager",
        "region",
        区域编号,
      );
      const 超级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "superadmin",
        "超级管理员",
        "superadmin",
        "all",
        区域编号,
      );
      await pool.query(
        "UPDATE channel.partners SET city_name = '南京市', agreement_no = $2, country_calling_code = '86' WHERE id = $1::uuid",
        [二级分销商.id, `${批次}-协议`],
      );
      await 绑定渠道范围测试成员(pool, 二级分销商.id, 二级员工.id, "staff");
      await 绑定渠道范围测试成员(pool, 一级分销商.id, 一级管理员.id, "partner_admin");
      const 客户名称 = `${批次}-二级订单审批客户`;
      const 客户编号 = await 创建渠道范围测试客户(pool, 客户名称, 二级员工.id, 二级分销商.id);
      const 商机编号 = await 生成测试业务编号(pool, "opportunity");
      const 商机结果 = await pool.query<{ id: string }>(
        `
        INSERT INTO crm.opportunities (
          opportunity_no, customer_id, partner_id, owner_user_id, region_id,
          assigned_region_manager_user_id, primary_partner_id, stage_code, raw_stage_name,
          status_code, expected_amount, extra_json
        )
        VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid,
          'registered', 'registered', 'active', 16800, $8::jsonb)
        ON CONFLICT (opportunity_no) DO UPDATE
        SET customer_id = EXCLUDED.customer_id,
            partner_id = EXCLUDED.partner_id,
            owner_user_id = EXCLUDED.owner_user_id,
            region_id = EXCLUDED.region_id,
            assigned_region_manager_user_id = EXCLUDED.assigned_region_manager_user_id,
            primary_partner_id = EXCLUDED.primary_partner_id,
            extra_json = crm.opportunities.extra_json || EXCLUDED.extra_json,
            updated_at = now()
        RETURNING id::text AS id
        `,
        [
          商机编号,
          客户编号,
          二级分销商.id,
          二级员工.id,
          区域编号,
          区域管理员.id,
          一级分销商.id,
          JSON.stringify({
            id: 商机编号,
            name: `${批次}-二级订单审批商机`,
            customer: 客户名称,
            customerName: 客户名称,
            partnerId: 二级分销商.partner_code,
            partnerName: 二级分销商.partner_name,
            assignedStaffId: 二级员工.username,
            assignedStaffName: 二级员工.display_name,
            assignedRegionManagerUserId: 区域管理员.id,
            assignedRegionManagerName: 区域管理员.display_name,
            region: `${批次}-测试区域`,
            amount: 16800,
          }),
        ],
      );
      const 商机 = 商机结果.rows[0];
      if (!商机) throw new Error("创建二级订单审批测试商机失败。");
      const 报价编号 = await 生成测试业务编号(pool, "quote", 二级员工.username);
      const 报价结果 = await pool.query<{ id: string }>(
        `
        INSERT INTO crm.quotes (
          quote_no, opportunity_id, customer_id, partner_id, owner_user_id, region_id, status_code,
          total_amount, discount_amount, extra_json
        )
        VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, 'approved', 16800, 0, $7::jsonb)
        ON CONFLICT (quote_no) DO UPDATE
        SET opportunity_id = EXCLUDED.opportunity_id,
            customer_id = EXCLUDED.customer_id,
            partner_id = EXCLUDED.partner_id,
            owner_user_id = EXCLUDED.owner_user_id,
            region_id = EXCLUDED.region_id,
            status_code = EXCLUDED.status_code,
            total_amount = EXCLUDED.total_amount,
            extra_json = crm.quotes.extra_json || EXCLUDED.extra_json,
            updated_at = now()
        RETURNING id::text AS id
        `,
        [
          报价编号,
          商机.id,
          客户编号,
          二级分销商.id,
          二级员工.id,
          区域编号,
          JSON.stringify({
            id: 报价编号,
            customer: 客户名称,
            customerName: 客户名称,
            partnerId: 二级分销商.partner_code,
            partnerName: 二级分销商.partner_name,
            assignedPartnerId: 一级分销商.partner_code,
            assignedPartnerName: 一级分销商.partner_name,
            assignedStaffId: 二级员工.username,
            assignedStaffName: 二级员工.display_name,
            assignedRegionManagerUserId: 区域管理员.id,
            assignedRegionManagerName: 区域管理员.display_name,
            region: `${批次}-测试区域`,
            total: 16800,
          }),
        ],
      );
      const 报价 = 报价结果.rows[0];
      if (!报价) throw new Error("创建二级订单审批测试报价失败。");
      await pool.query(
        `INSERT INTO crm.quote_items (
           quote_id, product_ref_type, item_name, quantity, unit_price, line_amount, sort_order
         ) VALUES ($1::uuid, 'manual', '二级审批测试模块', 1, 16800, 16800, 0)`,
        [报价.id],
      );

      const 一级渠道查询 = await request(app)
        .get(`/api/quotes/${报价.id}/parent-partners`)
        .expect(200);
      expect(一级渠道查询.body.data).toEqual([
        expect.objectContaining({ id: 一级分销商.id, name: 一级分销商.partner_name }),
      ]);

      const 订单 = await request(app)
        .post("/api/orders")
        .send({ quoteId: 报价.id, assignedPartnerId: 一级分销商.partner_code })
        .expect(200);
      expect(订单.body.data.状态).toBe("pending_primary_confirm");
      expect(订单.body.data.原始数据.partnerName).toBe(二级分销商.partner_name);
      expect(订单.body.data.原始数据.assignedPartnerName).toBe(二级分销商.partner_name);
      expect(订单.body.data.原始数据.parentPartnerName).toBe(一级分销商.partner_name);
      expect(订单.body.data.原始数据.assignedStaffName).toBe(二级员工.display_name);

      const 一级订单列表 = await request(app)
        .get(`/api/v2/orders?keyword=${encodeURIComponent(客户名称)}&pageSize=10`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(200);
      expect(一级订单列表.body.data.map((项: { uuid: string }) => 项.uuid)).toContain(
        订单.body.data.id,
      );

      const 一级报价列表 = await request(app)
        .get(`/api/v2/quotes?keyword=${encodeURIComponent(客户名称)}&pageSize=10`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(200);
      expect(一级报价列表.body.data.map((项: { id: string }) => 项.id)).not.toContain(报价编号);

      const 一级待办 = await request(app)
        .get(
          `/api/stage9/approvals?status=pending&keyword=${encodeURIComponent(客户名称)}&pageSize=10`,
        )
        .expect(200);
      expect(
        一级待办.body.data.数据.some(
          (项: { 类型: string; 原始数据?: { step?: string } }) =>
            项.类型 === "订单审批" && 项.原始数据?.step === "primary_confirm",
        ),
      ).toBe(true);

      const 一级确认 = await request(app)
        .put(`/api/orders/${订单.body.data.id}/primary-confirm`)
        .send({ reason: "一级分销商确认" })
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(200);
      expect(一级确认.body.data.状态).toBe("primary_confirmed");

      const 区管待办 = await pool.query<{ assignee_user_id: string | null }>(
        `
        SELECT assignee_user_id::text AS assignee_user_id
        FROM ops.approvals
        WHERE target_type = 'order'
          AND target_id = $1::uuid
          AND status_code = 'pending'
          AND extra_json->>'step' = 'region_confirm'
        ORDER BY updated_at DESC
        LIMIT 1
        `,
        [订单.body.data.id],
      );
      expect(区管待办.rows[0]?.assignee_user_id).toBe(区域管理员.id);

      const 非指定区管调价 = await request(app)
        .put(`/api/orders/${订单.body.data.id}/price-adjust`)
        .send({ newAmount: 16880, adjustmentReason: "非指定区管不得处理" })
        .set("Authorization", 签发测试V2令牌(同区域其他区管.username))
        .expect(403);
      expect(非指定区管调价.body.error?.code).toBe("V3_ORDER_REGION_MANAGER_REQUIRED");

      // 一级确认后订单进入区管环节，一级渠道仍要能在“已完成”中查看直属二级订单进度。
      const 一级确认后订单列表 = await request(app)
        .get(`/api/v2/orders?keyword=${encodeURIComponent(客户名称)}&pageSize=10`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(200);
      expect(一级确认后订单列表.body.data.map((项: { uuid: string }) => 项.uuid)).toContain(
        订单.body.data.id,
      );

      const 区管调价 = await request(app)
        .put(`/api/orders/${订单.body.data.id}/price-adjust`)
        .send({ newAmount: 16880, adjustmentReason: "区管调价" })
        .set("Authorization", 签发测试V2令牌(区域管理员.username))
        .expect(200);
      expect(区管调价.body.data.状态).toBe("pending_superadmin_confirm");
      expect(区管调价.body.data.编号).toBe(`${批次}-协议-smb-${区域管理员.username}-025-01`);
      expect(区管调价.body.data.原始数据.regionConfirmedByName).toBe(区域管理员.display_name);
      const 调价前预审 = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM integration.order_preapproval_requests WHERE order_id = $1::uuid`,
        [订单.body.data.id],
      );
      expect(调价前预审.rows[0]?.count).toBe("0");
      const 调价前自动发起事件 = await pool.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count
        FROM ops.outbox_events
        JOIN integration.order_preapproval_requests request
          ON request.id = ops.outbox_events.aggregate_id
        WHERE event_type = 'crm.order.preapproval.requested'
          AND request.order_id = $1::uuid
          AND payload_json->>'triggerCode' = 'superadmin_confirmed_after_price_adjust'
        `,
        [订单.body.data.id],
      );
      expect(调价前自动发起事件.rows[0]?.count).toBe("0");

      const 非超管确认 = await request(app)
        .put(`/api/orders/${订单.body.data.id}/status`)
        .send({ status: "confirmed", reason: "区管无权执行超管确认" })
        .set("Authorization", 签发测试V2令牌(区域管理员.username))
        .expect(403);
      expect(非超管确认.body.error?.code).toBe("V3_PERMISSION_DENIED");

      const 超管确认 = await request(app)
        .put(`/api/orders/${订单.body.data.id}/status`)
        .send({ status: "confirmed", reason: "超管确认" })
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .expect(200);
      expect(超管确认.body.data.状态).toBe("confirmed");
      const 调价超管确认后的预审 = await pool.query<{ trigger_code: string; status_code: string }>(
        `
        SELECT trigger_code, status_code
        FROM integration.order_preapproval_requests
        WHERE order_id = $1::uuid
        `,
        [订单.body.data.id],
      );
      expect(调价超管确认后的预审.rows).toEqual([
        { trigger_code: "superadmin_confirmed_after_price_adjust", status_code: "pending" },
      ]);
      const 调价后自动发起事件 = await pool.query<{
        request_id: string;
        trigger_code: string;
        status_code: string;
      }>(
        `
        SELECT
          payload_json->>'orderPreapprovalRequestId' AS request_id,
          payload_json->>'triggerCode' AS trigger_code,
          ops.outbox_events.status_code
        FROM ops.outbox_events
        JOIN integration.order_preapproval_requests request
          ON request.id = ops.outbox_events.aggregate_id
        WHERE event_type = 'crm.order.preapproval.requested'
          AND request.order_id = $1::uuid
          AND payload_json->>'triggerCode' = 'superadmin_confirmed_after_price_adjust'
        ORDER BY ops.outbox_events.created_at DESC
        LIMIT 1
        `,
        [订单.body.data.id],
      );
      expect(调价后自动发起事件.rows).toEqual([
        {
          request_id: expect.any(String),
          trigger_code: "superadmin_confirmed_after_price_adjust",
          status_code: "pending",
        },
      ]);

      const 待审批事件 = await pool.query<{ step: string; count: string }>(
        `
        SELECT COALESCE(payload_json->>'step', '') AS step, COUNT(*)::text AS count
        FROM ops.outbox_events
        WHERE aggregate_type = 'order'
          AND aggregate_id = $1::uuid
          AND event_type = 'crm.order.approval.pending'
        GROUP BY COALESCE(payload_json->>'step', '')
        ORDER BY step
        `,
        [订单.body.data.id],
      );
      expect(待审批事件.rows).toEqual([
        { step: "primary_confirm", count: "1" },
        { step: "region_confirm", count: "1" },
        { step: "superadmin_confirm", count: "1" },
      ]);
    } finally {
      await pool.end();
    }
  }, 120000);

  it("区管和超管可以按审批节点驳回订单且必须记录原因", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-REJECT-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 渠道 = await 创建渠道范围测试渠道(pool, 批次, "驳回", 区域编号);
      const 员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "staff",
        "提报员工",
        "staff",
        "self",
        区域编号,
      );
      const 区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager",
        "区域管理员",
        "region_manager",
        "region",
        区域编号,
      );
      const 超管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "superadmin",
        "超级管理员",
        "superadmin",
        "all",
        区域编号,
      );
      await 绑定渠道范围测试成员(pool, 渠道.id, 员工.id, "staff");
      await pool.query(
        "UPDATE channel.partners SET city_name = '南京市', agreement_no = $2, country_calling_code = '86' WHERE id = $1::uuid",
        [渠道.id, `${批次}-协议`],
      );
      const 第一笔 = await 创建渠道范围测试报价和订单(
        pool,
        `${批次}-REGION`,
        `${批次}-区管驳回客户`,
        渠道,
        员工,
      );
      await pool.query(
        `UPDATE crm.orders SET status_code = 'primary_confirmed', extra_json = extra_json || '{"status":"primary_confirmed"}'::jsonb WHERE id = $1::uuid`,
        [第一笔.订单.id],
      );
      await 创建渠道范围测试订单审批待办(pool, `${批次}-REGION`, 第一笔.订单, 渠道, 员工);

      const 超管兜底订单 = await 创建渠道范围测试报价和订单(
        pool,
        `${批次}-SUPER-FALLBACK`,
        `${批次}-超管兜底客户`,
        渠道,
        员工,
      );
      await pool.query(
        `UPDATE crm.orders
         SET status_code = 'primary_confirmed',
             assigned_region_manager_user_id = $2::uuid,
             extra_json = extra_json || '{"status":"primary_confirmed"}'::jsonb
         WHERE id = $1::uuid`,
        [超管兜底订单.订单.id, 区管.id],
      );
      // 指定区管停用后不能继续处理，必须由超管兜底，且审计保留原指定负责人。
      await pool.query("UPDATE iam.users SET status_code = 'disabled' WHERE id = $1::uuid", [
        区管.id,
      ]);
      const 超管兜底 = await request(app)
        .put(`/api/orders/${超管兜底订单.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(超管.username))
        .send({
          status: "pending_superadmin_confirm",
          action: "region_confirm",
          reason: "指定区管不可用时由超管兜底确认",
        });
      expect(超管兜底.status).toBe(200);
      expect(超管兜底.body.data.状态).toBe("pending_superadmin_confirm");
      const 超管兜底审计 = await pool.query<{
        before_json: Record<string, unknown>;
        after_json: Record<string, unknown>;
      }>(
        `
        SELECT before_json, after_json
        FROM audit.audit_logs
        WHERE module_code = 'orders' AND target_id = $1::text AND action_code = 'region_confirm'
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [超管兜底订单.订单.id],
      );
      expect(超管兜底审计.rows[0]?.after_json.fallbackBySuperadmin).toBe(true);
      await pool.query("UPDATE iam.users SET status_code = 'active' WHERE id = $1::uuid", [
        区管.id,
      ]);

      const 其他区域编号 = await 准备渠道范围测试区域(pool, `${批次}-跨区防护`);
      const 其他区域区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "other_region_manager",
        "其他区域管理员",
        "region_manager",
        "region",
        其他区域编号,
      );
      const 待一级订单 = await 创建渠道范围测试报价和订单(
        pool,
        `${批次}-PRIMARY-GUARD`,
        `${批次}-待一级确认客户`,
        渠道,
        员工,
      );
      await pool.query(
        `UPDATE crm.orders SET status_code = 'pending_primary_confirm', extra_json = extra_json || '{"status":"pending_primary_confirm"}'::jsonb WHERE id = $1::uuid`,
        [待一级订单.订单.id],
      );
      const 跨区推进待一级 = await request(app)
        .put(`/api/orders/${待一级订单.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(其他区域区管.username))
        .send({ status: "processing", reason: "不应允许跨区区管绕过一级确认" })
        .expect(403);
      expect(跨区推进待一级.body.error?.code).toBe("V3_ORDER_PRIMARY_PARTNER_REQUIRED");

      const 跨区普通流转订单 = await 创建渠道范围测试报价和订单(
        pool,
        `${批次}-REGION-WRITE-GUARD`,
        `${批次}-跨区普通流转客户`,
        渠道,
        员工,
      );
      await pool.query(
        `UPDATE crm.orders SET status_code = 'confirmed', extra_json = extra_json || '{"status":"confirmed"}'::jsonb WHERE id = $1::uuid`,
        [跨区普通流转订单.订单.id],
      );
      const 跨区普通流转 = await request(app)
        .put(`/api/orders/${跨区普通流转订单.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(其他区域区管.username))
        .send({ status: "processing", reason: "不应允许跨区区管处理普通流转" })
        .expect(403);
      expect(跨区普通流转.body.error?.code).toBe("V3_ORDER_REGION_MANAGER_REQUIRED");

      const 缺少原因 = await request(app)
        .put(`/api/orders/${第一笔.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({ status: "rejected" })
        .expect(400);
      expect(缺少原因.body.error?.code).toBe("V3_ORDER_REJECT_REASON_REQUIRED");

      const 区管驳回 = await request(app)
        .put(`/api/orders/${第一笔.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({ status: "rejected", reason: "模块明细与客户确认单不一致" })
        .expect(200);
      expect(区管驳回.body.data.状态).toBe("rejected");
      expect(区管驳回.body.data.原始数据.reviewRemark).toBe("模块明细与客户确认单不一致");

      const 第二笔 = await 创建渠道范围测试报价和订单(
        pool,
        `${批次}-SUPER`,
        `${批次}-超管驳回客户`,
        渠道,
        员工,
      );
      await pool.query(
        `UPDATE crm.orders SET status_code = 'pending_superadmin_confirm', extra_json = extra_json || '{"status":"pending_superadmin_confirm"}'::jsonb WHERE id = $1::uuid`,
        [第二笔.订单.id],
      );
      await pool.query(
        `UPDATE ops.approvals SET status_code = 'cancelled' WHERE target_type = 'order' AND target_id = $1::uuid;`,
        [第二笔.订单.id],
      );
      await pool.query(
        `INSERT INTO ops.approvals (v2_source_id, approval_type_code, target_type, target_id, applicant_user_id, applicant_partner_id, status_code, extra_json) VALUES ($1, 'order', 'order', $2::uuid, $3::uuid, $4::uuid, 'pending', '{"step":"superadmin_confirm","status":"pending"}'::jsonb)`,
        [`order:superadmin_confirm:${第二笔.订单.id}`, 第二笔.订单.id, 员工.id, 渠道.id],
      );
      const 超管驳回 = await request(app)
        .put(`/api/orders/${第二笔.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(超管.username))
        .send({ status: "rejected", reason: "折扣审批材料不完整" })
        .expect(200);
      expect(超管驳回.body.data.状态).toBe("rejected");
      expect(超管驳回.body.data.原始数据.reviewRemark).toBe("折扣审批材料不完整");

      const 审批事件 = await pool.query<{
        step: string;
        status_code: string;
        review_remark: string;
      }>(
        `SELECT extra_json->>'step' AS step, status_code, extra_json->>'reviewRemark' AS review_remark FROM ops.approvals WHERE target_type = 'order' AND target_id IN ($1::uuid, $2::uuid) ORDER BY created_at`,
        [第一笔.订单.id, 第二笔.订单.id],
      );
      expect(审批事件.rows).toEqual([
        {
          step: "region_confirm",
          status_code: "rejected",
          review_remark: "模块明细与客户确认单不一致",
        },
        {
          step: "superadmin_confirm",
          status_code: "rejected",
          review_remark: "折扣审批材料不完整",
        },
      ]);
    } finally {
      await pool.end();
    }
  });

  it("订单审批可以退回指定层级并由目标人修改后重新提交", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-RETURN-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 一级渠道 = await 创建渠道范围测试渠道(pool, 批次, "PRIMARY", 区域编号, "primary");
      const 二级渠道 = await 创建渠道范围测试渠道(pool, 批次, "SECONDARY", 区域编号, "secondary");
      await pool.query(
        `INSERT INTO channel.partner_relations (parent_partner_id, child_partner_id, relation_code) VALUES ($1::uuid, $2::uuid, 'primary_secondary') ON CONFLICT DO NOTHING`,
        [一级渠道.id, 二级渠道.id],
      );
      const 二级员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "secondary_staff",
        "二级员工",
        "staff",
        "self",
        区域编号,
      );
      const 非提交员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "other_staff",
        "非提交员工",
        "staff",
        "self",
        区域编号,
      );
      const 一级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "primary_admin",
        "一级管理员",
        "partner_admin",
        "partner",
        区域编号,
      );
      const 区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager",
        "区管",
        "region_manager",
        "region",
        区域编号,
      );
      const 超管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "superadmin",
        "超管",
        "superadmin",
        "all",
        区域编号,
      );
      await 绑定渠道范围测试成员(pool, 二级渠道.id, 二级员工.id, "staff");
      await 绑定渠道范围测试成员(pool, 一级渠道.id, 一级管理员.id, "partner_admin");
      const 业务 = await 创建渠道范围测试报价和订单(pool, 批次, `${批次}-客户`, 二级渠道, 二级员工);
      await pool.query(
        `UPDATE crm.orders SET status_code = 'pending_primary_confirm', extra_json = extra_json || '{"status":"pending_primary_confirm"}'::jsonb WHERE id = $1::uuid`,
        [业务.订单.id],
      );
      await pool.query(
        `INSERT INTO ops.approvals (v2_source_id, approval_type_code, target_type, target_id, applicant_user_id, applicant_partner_id, status_code, extra_json) VALUES ($1, 'order', 'order', $2::uuid, $3::uuid, $4::uuid, 'pending', '{"step":"primary_confirm","status":"pending"}'::jsonb) ON CONFLICT (v2_source_id) DO UPDATE SET status_code='pending'`,
        [`order:primary_confirm:${业务.订单.id}:0`, 业务.订单.id, 二级员工.id, 二级渠道.id],
      );

      for (const 非法状态 of ["processing", "pending_superadmin_confirm", "shipped", "completed"]) {
        const 越级流转 = await request(app)
          .put(`/api/orders/${业务.订单.id}/status`)
          .set("Authorization", 签发测试V2令牌(一级管理员.username))
          .send({ status: 非法状态, reason: "不得绕过订单审批链" })
          .expect(409);
        expect(越级流转.body.error?.code).toBe("V3_ORDER_TRANSITION_INVALID");
      }

      const 一级退回 = await request(app)
        .put(`/api/orders/${业务.订单.id}/primary-reject`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .send({ reason: "模块明细需要修正" })
        .expect(200);
      expect(一级退回.body.data.状态).toBe("returned_to_secondary");
      const 非提交人重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(非提交员工.username))
        .send({ reason: "非提交人不应修改", items: [{ itemName: "终端防护", quantity: 2 }] })
        .expect(403);
      expect(非提交人重提.body.error?.code).toBe("V3_ORDER_RESUBMIT_PERMISSION_DENIED");
      const 二级重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .send({
          reason: "已按客户确认单修正模块",
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 13000, lineAmount: 26000 }],
        })
        .expect(200);
      expect(二级重提.body.data.状态).toBe("pending_primary_confirm");
      const 服务端重提金额 = Number(二级重提.body.data.金额);
      expect(服务端重提金额).toBeGreaterThan(0);
      const 重提详情 = await request(app)
        .get(`/api/orders/${业务.订单.id}`)
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .expect(200);
      expect(Number(重提详情.body.data.金额)).toBe(服务端重提金额);
      expect(Number(重提详情.body.data.原始数据.total)).toBe(服务端重提金额);
      expect(Number(重提详情.body.data.原始数据.amount)).toBe(服务端重提金额);
      expect(重提详情.body.data.原始数据.items).toHaveLength(1);
      expect(Number(重提详情.body.data.原始数据.items[0].lineAmount)).toBe(服务端重提金额);
      expect(重提详情.body.data.原始数据.statusHistory).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ to: "returned_to_secondary" }),
          expect.objectContaining({ to: "pending_primary_confirm" }),
        ]),
      );
      const 重复重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .send({
          reason: "重复提交不应再次生成版本",
          newAmount: 服务端重提金额,
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 13000, lineAmount: 26000 }],
        })
        .expect(409);
      expect(重复重提.body.error?.code).toBe("V3_ORDER_RESUBMIT_STATUS_INVALID");

      await pool.query(
        `UPDATE crm.orders SET status_code = 'primary_confirmed', extra_json = extra_json || '{"status":"primary_confirmed"}'::jsonb WHERE id = $1::uuid`,
        [业务.订单.id],
      );
      await pool.query(
        `UPDATE ops.approvals SET status_code='pending', extra_json = jsonb_set(extra_json, '{step}', '"region_confirm"') WHERE target_id = $1::uuid`,
        [业务.订单.id],
      );
      const 区管退回 = await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({
          status: "returned_to_primary",
          returnTarget: "primary",
          reason: "请一级渠道商补充商务信息",
        })
        .expect(200);
      expect(区管退回.body.data.状态).toBe("returned_to_primary");
      const 原提交人重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .send({
          reason: "原提交人修正订单",
          newAmount: 36000,
          items: [{ itemName: "终端防护", quantity: 3, unitPrice: 13000, lineAmount: 39000 }],
        })
        .expect(200);
      expect(原提交人重提.body.data.状态).toBe("primary_confirmed");
      await pool.query(
        `UPDATE crm.orders SET status_code = 'primary_confirmed', extra_json = extra_json || '{"status":"primary_confirmed"}'::jsonb WHERE id = $1::uuid`,
        [业务.订单.id],
      );
      const 再次退回一级 = await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({
          status: "returned_to_primary",
          returnTarget: "primary",
          reason: "再次请一级渠道商核对",
        })
        .expect(200);
      expect(再次退回一级.body.data.状态).toBe("returned_to_primary");
      const 一级重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .send({
          reason: "已补充商务信息并修正订单金额",
          newAmount: 12000,
          items: [{ itemName: "终端防护", quantity: 1, unitPrice: 13100, lineAmount: 13100 }],
        })
        .expect(200);
      expect(一级重提.body.data.状态).toBe("primary_confirmed");

      const 一级自有业务 = await 创建渠道范围测试报价和订单(
        pool,
        `${批次}-PRIMARY`,
        `${批次}-一级自有客户`,
        一级渠道,
        一级管理员,
      );
      await pool.query(
        `UPDATE crm.orders SET status_code = 'primary_confirmed', extra_json = extra_json || '{"status":"primary_confirmed"}'::jsonb WHERE id = $1::uuid`,
        [一级自有业务.订单.id],
      );
      const 一级自有退回 = await request(app)
        .put(`/api/orders/${一级自有业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({
          status: "returned_to_primary",
          returnTarget: "primary",
          reason: "请一级渠道商修正自有订单",
        })
        .expect(200);
      expect(一级自有退回.body.data.状态).toBe("returned_to_primary");
      const 一级自有重提 = await request(app)
        .put(`/api/orders/${一级自有业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .send({
          reason: "已修正一级自有订单",
          newAmount: 24000,
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 13000, lineAmount: 26000 }],
        })
        .expect(200);
      expect(一级自有重提.body.data.状态).toBe("primary_confirmed");

      await pool.query(
        `UPDATE crm.orders SET status_code = 'pending_superadmin_confirm', extra_json = extra_json || '{"status":"pending_superadmin_confirm"}'::jsonb WHERE id = $1::uuid`,
        [业务.订单.id],
      );
      const 超管退回 = await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(超管.username))
        .send({
          status: "returned_to_region",
          returnTarget: "region",
          reason: "请区管核对协议资料",
        })
        .expect(200);
      expect(超管退回.body.data.状态).toBe("returned_to_region");
      const 区管重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({
          reason: "已核对协议资料并修正订单金额",
          newAmount: 24000,
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 13200, lineAmount: 26400 }],
        })
        .expect(200);
      expect(区管重提.body.data.状态).toBe("pending_superadmin_confirm");
      const 自动预审 = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM integration.order_preapproval_requests WHERE order_id = $1::uuid`,
        [业务.订单.id],
      );
      expect(自动预审.rows[0]?.count).toBe("0");
    } finally {
      await pool.end();
    }
  }, 120000);

  it("订单预审明确失败后按新审批轮次重试，已受理历史阻断再次自动发起", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-PREAPPROVAL-ROUND-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 渠道 = await 创建渠道范围测试渠道(pool, 批次, "PRIMARY", 区域编号, "primary");
      const 提报员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "staff",
        "提报员工",
        "staff",
        "self",
        区域编号,
      );
      const 区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager",
        "区管",
        "region_manager",
        "region",
        区域编号,
      );
      const 超管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "superadmin",
        "超管",
        "superadmin",
        "all",
        区域编号,
      );
      await 绑定渠道范围测试成员(pool, 渠道.id, 提报员工.id, "staff");
      const 业务 = await 创建渠道范围测试报价和订单(pool, 批次, `${批次}-客户`, 渠道, 提报员工);
      await pool.query(
        `UPDATE crm.orders
         SET status_code='primary_confirmed',region_confirmed_by_user_id=$2::uuid,
             region_confirmed_at=now(),extra_json=extra_json || $3::jsonb
         WHERE id=$1::uuid`,
        [
          业务.订单.id,
          区管.id,
          JSON.stringify({
            status: "primary_confirmed",
            submittedByUserId: 提报员工.id,
            submittedPartnerId: 渠道.id,
            submittedPartnerLevel: "primary",
          }),
        ],
      );

      await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({
          status: "pending_superadmin_confirm",
          action: "region_confirm",
          reason: "第一轮区管确认",
        })
        .expect(200);
      const 第一轮 = await pool.query<{
        id: string;
        approval_round: number;
        status_code: string;
      }>(
        `SELECT id::text AS id,approval_round,status_code
         FROM integration.order_preapproval_requests
         WHERE order_id=$1::uuid`,
        [业务.订单.id],
      );
      expect(第一轮.rows).toEqual([
        { id: expect.any(String), approval_round: 1, status_code: "pending" },
      ]);
      await pool.query(
        `UPDATE integration.order_preapproval_requests
         SET status_code='failed',failure_code='ORDER_PREAPPROVAL_REGION_MAPPING_MISSING',
             failure_summary='测试：区域映射缺失',updated_at=now()
         WHERE id=$1::uuid`,
        [第一轮.rows[0]?.id],
      );

      await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(超管.username))
        .send({
          status: "returned_to_primary",
          returnTarget: "primary",
          reason: "退回修改模块",
        })
        .expect(200);
      await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(提报员工.username))
        .send({
          reason: "已修改模块并重新提交",
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 12000, lineAmount: 24000 }],
        })
        .expect(200);

      const 并发确认结果 = await Promise.all([
        request(app)
          .put(`/api/orders/${业务.订单.id}/status`)
          .set("Authorization", 签发测试V2令牌(区管.username))
          .send({
            status: "pending_superadmin_confirm",
            action: "region_confirm",
            reason: "第二轮区管并发确认一",
          }),
        request(app)
          .put(`/api/orders/${业务.订单.id}/status`)
          .set("Authorization", 签发测试V2令牌(区管.username))
          .send({
            status: "pending_superadmin_confirm",
            action: "region_confirm",
            reason: "第二轮区管并发确认二",
          }),
      ]);
      expect(并发确认结果.filter((响应) => 响应.status === 200)).toHaveLength(1);

      const 两轮请求 = await pool.query<{
        id: string;
        approval_round: number;
        status_code: string;
        snapshot_round: string;
      }>(
        `SELECT id::text AS id,approval_round,status_code,
                request_snapshot_json->>'approvalRound' AS snapshot_round
         FROM integration.order_preapproval_requests
         WHERE order_id=$1::uuid
         ORDER BY approval_round`,
        [业务.订单.id],
      );
      expect(两轮请求.rows).toEqual([
        {
          id: 第一轮.rows[0]?.id,
          approval_round: 1,
          status_code: "failed",
          snapshot_round: "1",
        },
        {
          id: expect.any(String),
          approval_round: 2,
          status_code: "pending",
          snapshot_round: "2",
        },
      ]);
      const 预审事件轮次 = await pool.query<{ approval_round: string }>(
        `SELECT event.payload_json->>'approvalRound' AS approval_round
         FROM ops.outbox_events event
         JOIN integration.order_preapproval_requests request
           ON request.id=event.aggregate_id::uuid
         WHERE event.event_type='crm.order.preapproval.requested'
           AND request.order_id=$1::uuid
         ORDER BY request.approval_round`,
        [业务.订单.id],
      );
      expect(预审事件轮次.rows).toEqual([{ approval_round: "1" }, { approval_round: "2" }]);

      const 第二轮编号 = 两轮请求.rows[1]?.id;
      await pool.query(
        `UPDATE integration.order_preapproval_requests
         SET status_code='accepted',external_request_id=$2,accepted_at=now(),updated_at=now()
         WHERE id=$1::uuid`,
        [第二轮编号, `${批次}-OA`],
      );
      await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(超管.username))
        .send({
          status: "returned_to_primary",
          returnTarget: "primary",
          reason: "已受理后再次退回核验",
        })
        .expect(200);
      await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(提报员工.username))
        .send({
          reason: "第三轮修改后重新提交",
          items: [{ itemName: "终端防护", quantity: 3, unitPrice: 12000, lineAmount: 36000 }],
        })
        .expect(200);
      await request(app)
        .put(`/api/orders/${业务.订单.id}/status`)
        .set("Authorization", 签发测试V2令牌(区管.username))
        .send({
          status: "pending_superadmin_confirm",
          action: "region_confirm",
          reason: "第三轮区管确认",
        })
        .expect(200);

      const 阻断后请求数 = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM integration.order_preapproval_requests
         WHERE order_id=$1::uuid`,
        [业务.订单.id],
      );
      expect(阻断后请求数.rows[0]?.count).toBe("2");
      const 阻断审计 = await pool.query<{
        result_code: string;
        blocked_status: string;
        approval_round: string;
      }>(
        `SELECT result_code,after_json->>'blockedByStatus' AS blocked_status,
                after_json->>'approvalRound' AS approval_round
         FROM audit.audit_logs
         WHERE module_code='order_preapproval'
           AND action_code='auto_request_skipped'
           AND target_id=$1
         ORDER BY created_at DESC
         LIMIT 1`,
        [业务.订单.id],
      );
      expect(阻断审计.rows).toEqual([
        { result_code: "skipped", blocked_status: "accepted", approval_round: "3" },
      ]);
    } finally {
      await pool.end();
    }
  }, 30000);

  it("历史零价手工明细重提时按提交人渠道等级恢复产品并计算区域阶梯价", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-RESUBMIT-PRICE-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 渠道 = await 创建渠道范围测试渠道(pool, 批次, "PRIMARY", 区域编号, "primary");
      const 员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "staff",
        "提报员工",
        "staff",
        "self",
        区域编号,
      );
      await 绑定渠道范围测试成员(pool, 渠道.id, 员工.id, "staff");
      const 产品结果 = await pool.query<{ id: string; feature_name: string }>(
        `SELECT id::text AS id, feature_name FROM catalog.product_features
         WHERE status_code = 'active' AND published = true
           AND extra_json ? 'regionPriceOverrides'
         ORDER BY feature_name LIMIT 1`,
      );
      const 产品 = 产品结果.rows[0];
      expect(产品).toBeTruthy();
      const 业务 = await 创建渠道范围测试报价和订单(pool, 批次, `${批次}-客户`, 渠道, 员工);
      await pool.query(
        `UPDATE crm.quote_items SET item_name = $2, unit_price = 0, line_amount = 0,
           product_ref_type = 'manual', product_ref_id = NULL WHERE quote_id = $1::uuid`,
        [业务.报价.id, 产品?.feature_name],
      );
      await pool.query(
        `UPDATE crm.order_items SET item_name = $2, unit_price = 0, line_amount = 0
         WHERE order_id = $1::uuid`,
        [业务.订单.id, 产品?.feature_name],
      );
      await pool.query(
        `UPDATE crm.orders SET status_code = 'returned_to_primary', total_amount = 0,
           extra_json = extra_json || $2::jsonb WHERE id = $1::uuid`,
        [
          业务.订单.id,
          JSON.stringify({
            status: "returned_to_primary",
            submittedByUserId: 员工.id,
            submittedPartnerLevel: "primary",
            submittedByRegion: "江苏区",
          }),
        ],
      );
      const 重提 = await request(app)
        .put(`/api/orders/${业务.订单.id}/resubmit`)
        .set("Authorization", 签发测试V2令牌(员工.username))
        .send({
          reason: "恢复历史产品价格",
          items: [{ itemName: 产品?.feature_name, quantity: 500, unitPrice: 0, lineAmount: 0 }],
        })
        .expect(200);
      expect(重提.body.data.状态).toBe("primary_confirmed");
      const 明细 = await pool.query<{
        product_ref_type: string;
        product_ref_id: string;
        unit_price: string;
        line_amount: string;
      }>(
        `SELECT qi.product_ref_type, qi.product_ref_id::text AS product_ref_id, qi.unit_price::text AS unit_price, qi.line_amount::text AS line_amount
         FROM crm.quote_items qi WHERE qi.quote_id = $1::uuid`,
        [业务.报价.id],
      );
      expect(明细.rows[0]?.product_ref_type).toBe("feature");
      expect(明细.rows[0]?.product_ref_id).toBe(产品?.id);
      expect(Number(明细.rows[0]?.unit_price)).toBeGreaterThan(0);
      expect(Number(明细.rows[0]?.line_amount)).toBe(Number(明细.rows[0]?.unit_price) * 500);
    } finally {
      await pool.end();
    }
  });

  it("已取消商机不能创建报价单", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `CANCELLED-OPPORTUNITY-QUOTE-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 渠道 = await 创建渠道范围测试渠道(pool, 批次, "取消商机", 区域编号);
      const 员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "staff",
        "取消商机员工",
        "staff",
        "self",
        区域编号,
      );
      await 绑定渠道范围测试成员(pool, 渠道.id, 员工.id, "staff");
      const 商机 = await 创建渠道范围测试商机(
        pool,
        批次,
        `${批次}-客户`,
        `${批次}-商机`,
        渠道,
        员工,
        区域编号,
      );
      await pool.query(
        `UPDATE crm.opportunities SET stage_code = 'cancelled', raw_stage_name = '项目取消', status_code = 'cancelled' WHERE id = $1::uuid`,
        [商机.id],
      );
      const 产品 = await request(app).get("/api/products?pageSize=1").expect(200);
      const 产品编号 = 产品.body.data.数据[0]?.id;
      const 响应 = await request(app)
        .post("/api/quotes")
        .send({ opportunityId: 商机.id, endpoints: 100, productIds: 产品编号 ? [产品编号] : [] })
        .expect(409);
      expect(响应.body.error?.code).toBe("V3_STAGE9_CANCELLED_OPPORTUNITY_QUOTE_FORBIDDEN");
    } finally {
      await pool.end();
    }
  });

  it("历史旧编码报价保留原明细保存时不会被空选择覆盖归零", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `LEGACY-QUOTE-PRESERVE-${Date.now()}`;
    let 报价编号 = "";
    try {
      const [商机结果, 产品结果] = await Promise.all([
        pool.query<{ id: string }>(
          `SELECT id::text AS id FROM crm.opportunities
            WHERE status_code <> 'cancelled' AND stage_code <> 'cancelled'
            ORDER BY updated_at DESC LIMIT 1`,
        ),
        pool.query<{
          feature_id: string;
          feature_code: string;
          feature_name: string;
          hardware_id: string;
          hardware_v2_id: string;
          hardware_name: string;
        }>(
          `SELECT f.id::text AS feature_id, f.v2_source_id AS feature_code,
                  f.feature_name, h.id::text AS hardware_id,
                  h.v2_source_id AS hardware_v2_id, h.hardware_name
             FROM catalog.product_features f
             CROSS JOIN LATERAL (
              SELECT id, v2_source_id, hardware_name
                 FROM catalog.hardware_products
                WHERE status_code = 'active'
                ORDER BY hardware_name LIMIT 1
             ) h
            JOIN catalog.product_modules fm ON fm.id = f.module_id
            JOIN catalog.product_categories fc ON fc.id = fm.category_id
            WHERE f.status_code = 'active'
              AND fc.category_code <> 'CAT-MAINTENANCE'
            ORDER BY f.feature_name LIMIT 1`,
        ),
      ]);
      const 商机 = 商机结果.rows[0];
      const 产品 = 产品结果.rows[0];
      expect(商机).toBeTruthy();
      expect(产品).toBeTruthy();

      const 创建 = await request(app)
        .post("/api/quotes")
        .send({
          opportunityId: 商机?.id,
          endpoints: 100,
          productIds: [产品?.feature_id],
          hardwareItems: [{ productId: 产品?.hardware_id, quantity: 1 }],
          quoteMode: "package",
          packageId: "PKG-LEGACY-TEST",
          validDays: 30,
          testTag: 批次,
        })
        .expect(200);
      报价编号 = String(创建.body.data.id);

      await pool.query(
        `UPDATE crm.quotes
            SET total_amount = 49500,
                extra_json = (extra_json - 'productIds' - 'hardwareItems' - 'workloadSnapshot')
                  || jsonb_build_object(
                    'products', jsonb_build_array($2::text),
                    'hardwareIds', jsonb_build_array($3::text),
                    'total', 49500
                  )
          WHERE id = $1::uuid`,
        [报价编号, 产品?.feature_code, 产品?.hardware_v2_id],
      );
      await pool.query(`DELETE FROM crm.quote_items WHERE quote_id = $1::uuid`, [报价编号]);
      await pool.query(
        `INSERT INTO crm.quote_items (
           quote_id, product_ref_type, product_ref_id, item_name, quantity, unit_price,
           line_amount, sort_order, item_type_code, extra_json
         ) VALUES
           ($1::uuid, 'manual', NULL, $2, 100, 0, 0, 0, 'unknown', '{}'::jsonb),
           ($1::uuid, 'manual', NULL, $3, 1, 11000, 11000, 1, 'unknown', '{}'::jsonb)`,
        [报价编号, 产品?.feature_name, 产品?.hardware_name],
      );
      const 保留前版本 = await pool.query<{ row_version: number }>(
        "SELECT row_version FROM crm.quotes WHERE id=$1::uuid",
        [报价编号],
      );

      const 保留保存 = await request(app)
        .put(`/api/quotes/${报价编号}`)
        .send({
          opportunityId: 商机?.id,
          endpoints: 100,
          productIds: [],
          hardwareItems: [],
          itemQuantities: {},
          quoteMode: "package",
          packageId: "PKG-LEGACY-TEST",
          validDays: 60,
          preserveExistingItems: true,
          rowVersion: 保留前版本.rows[0]?.row_version,
          testTag: 批次,
        })
        .expect(200);
      expect(Number(保留保存.body.data.金额)).toBe(49500);

      const 保存后 = await pool.query<{
        total_amount: string;
        item_count: string;
        item_total: string;
        valid_days: string;
      }>(
        `SELECT q.total_amount::text AS total_amount,
                COUNT(qi.id)::text AS item_count,
                COALESCE(SUM(qi.line_amount), 0)::text AS item_total,
                COALESCE(q.extra_json->>'validDays', '') AS valid_days
           FROM crm.quotes q
           LEFT JOIN crm.quote_items qi ON qi.quote_id = q.id
          WHERE q.id = $1::uuid
          GROUP BY q.id`,
        [报价编号],
      );
      expect(Number(保存后.rows[0]?.total_amount)).toBe(49500);
      expect(Number(保存后.rows[0]?.item_count)).toBe(2);
      expect(Number(保存后.rows[0]?.item_total)).toBe(11000);
      expect(保存后.rows[0]?.valid_days).toBe("60");

      const 报价列表 = await request(app).get("/api/stage9/quotes?pageSize=100").expect(200);
      const 历史报价 = 报价列表.body.data.数据.find((项: { id: string }) => 项.id === 报价编号);
      expect(历史报价).toBeTruthy();
      const 展示明细 = (历史报价?.原始数据?.items || []) as Array<{ name: string; type: string }>;
      expect(展示明细.find((项) => 项.name === 产品?.feature_name)?.type).toBe("软件产品");
      expect(展示明细.find((项) => 项.name === 产品?.hardware_name)?.type).toBe("硬件设备");
      const 空覆盖前版本 = await pool.query<{ row_version: number }>(
        "SELECT row_version FROM crm.quotes WHERE id=$1::uuid",
        [报价编号],
      );

      const 空覆盖 = await request(app)
        .put(`/api/quotes/${报价编号}`)
        .send({
          opportunityId: 商机?.id,
          endpoints: 100,
          productIds: [],
          hardwareItems: [],
          quoteMode: "package",
          packageId: "PKG-LEGACY-TEST",
          validDays: 60,
          rowVersion: 空覆盖前版本.rows[0]?.row_version,
          testTag: 批次,
        })
        .expect(400);
      expect(空覆盖.body.error?.code).toBe("V3_QUOTE_ITEMS_EMPTY");

      const 保护后 = await pool.query<{ total_amount: string; item_count: string }>(
        `SELECT q.total_amount::text AS total_amount, COUNT(qi.id)::text AS item_count
           FROM crm.quotes q
           LEFT JOIN crm.quote_items qi ON qi.quote_id = q.id
          WHERE q.id = $1::uuid
          GROUP BY q.id`,
        [报价编号],
      );
      expect(Number(保护后.rows[0]?.total_amount)).toBe(49500);
      expect(Number(保护后.rows[0]?.item_count)).toBe(2);
    } finally {
      if (报价编号) {
        await pool.query(`DELETE FROM crm.quote_items WHERE quote_id = $1::uuid`, [报价编号]);
        await pool.query(`DELETE FROM crm.quotes WHERE id = $1::uuid`, [报价编号]);
      }
      await pool.end();
    }
  });

  it("客户报备初始状态与V2管理员和渠道提交流程一致", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 批次 = Date.now();
    const 管理员客户 = `阶段9管理员自动通过客户${批次}`;
    const 渠道客户 = `阶段9渠道待审核客户${批次}`;

    const 管理员报备 = await request(app)
      .post("/api/registrations")
      .send({
        customer: 管理员客户,
        creditCode: `91370000${String(批次).slice(-10)}`,
        contact: "管理员验收联系人",
        phone: "13800000001",
        status: "approved",
        approvedBy: "联软科技超级管理员",
      })
      .expect(200);
    expect(管理员报备.body.data.状态).toBe("approved");

    const 管理员审批记录 = await request(app)
      .get(`/api/stage9/approvals?keyword=${encodeURIComponent(管理员客户)}&pageSize=5`)
      .expect(200);
    expect(
      管理员审批记录.body.data.数据.some(
        (项: { 客户名称: string; 状态: string }) =>
          项.客户名称 === 管理员客户 && 项.状态 === "approved",
      ),
    ).toBe(true);

    const 渠道报备 = await request(app)
      .post("/api/registrations")
      .send({
        customer: 渠道客户,
        creditCode: `91370001${String(批次).slice(-10)}`,
        contact: "渠道验收联系人",
        phone: "13800000002",
        status: "pending",
      })
      .expect(200);
    expect(渠道报备.body.data.状态).toBe("pending");

    const 待审核记录 = await request(app)
      .get(
        `/api/stage9/approvals?status=pending&keyword=${encodeURIComponent(渠道客户)}&pageSize=5`,
      )
      .expect(200);
    expect(
      待审核记录.body.data.数据.some(
        (项: { 客户名称: string; 状态: string }) =>
          项.客户名称 === 渠道客户 && 项.状态 === "pending",
      ),
    ).toBe(true);
  });

  it("订单回退修改按申请、驳回恢复和批准同步原报价单与订单闭环", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-REVISION-${Date.now()}`;
    let 原订单编号 = "";
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      原订单编号 = 数据.订单.id;
      await pool.query(
        `UPDATE crm.orders SET status_code = 'primary_confirmed', revision_no = 1 WHERE id = $1::uuid`,
        [原订单编号],
      );
      await 创建渠道范围测试订单审批待办(pool, 批次, 数据.订单, 数据.渠道一, 数据.员工一);

      await request(app)
        .post(`/api/orders/${原订单编号}/revision-requests`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({ reason: "超管账号不允许代替渠道商发起修订", newAmount: 13000 })
        .expect(403);

      await request(app)
        .post(`/api/orders/${原订单编号}/revision-requests`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          reason: "模块价格填写错误",
          newAmount: 13000,
          items: [{ itemName: "终端防护", quantity: 1, unitPrice: 12000, lineAmount: 12000 }],
        })
        .expect(400);

      const 伪造手工模块 = await request(app)
        .post(`/api/orders/${原订单编号}/revision-requests`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          reason: "不允许伪造新模块",
          newAmount: 13000,
          items: [{ itemName: "伪造模块", quantity: 1, unitPrice: 13000, lineAmount: 13000 }],
        })
        .expect(400);
      expect(伪造手工模块.body.error?.code).toBe("V3_ORDER_REVISION_PRODUCT_REQUIRED");

      const 首次申请 = await request(app)
        .post(`/api/orders/${原订单编号}/revision-requests`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          reason: "模块价格填写错误，按实际采购数量修正",
          newAmount: 24000,
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 13000, lineAmount: 26000 }],
        })
        .expect(200);
      const 首次申请编号 = 首次申请.body.data.原始数据.revisionRequestId as string;
      expect(首次申请.body.data.状态).toBe("revision_requested");

      const 暂停待办 = await pool.query<{ status_code: string }>(
        `SELECT status_code FROM ops.approvals WHERE target_type = 'order' AND target_id = $1::uuid`,
        [原订单编号],
      );
      expect(暂停待办.rows).toEqual([{ status_code: "cancelled" }]);
      const 暂停事件 = await pool.query<{ event_code: string; to_status_code: string }>(
        `
        SELECT e.event_code, e.to_status_code
        FROM ops.approval_events e
        JOIN ops.approvals a ON a.id = e.approval_id
        WHERE a.target_type = 'order' AND a.target_id = $1::uuid AND e.event_code = 'cancel'
        `,
        [原订单编号],
      );
      expect(暂停事件.rows).toEqual([{ event_code: "cancel", to_status_code: "cancelled" }]);

      const 待审核列表 = await request(app)
        .get(`/api/stage9/approvals?status=pending&keyword=${encodeURIComponent(批次)}&pageSize=20`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      expect(
        待审核列表.body.data.数据.some(
          (项: { 类型: string; 金额: number; 原始数据?: { requestId?: string } }) =>
            项.类型 === "订单回退修改" &&
            Number(项.金额) === 24000 &&
            项.原始数据?.requestId === 首次申请编号,
        ),
      ).toBe(true);

      const 驳回 = await request(app)
        .put(`/api/order-revision-requests/${首次申请编号}/status`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({ action: "reject", reason: "请确认模块数量后重新提交" })
        .expect(200);
      expect(驳回.body.data.状态).toBe("primary_confirmed");
      const 恢复待办 = await pool.query<{ status_code: string; step: string }>(
        `SELECT status_code, extra_json->>'step' AS step FROM ops.approvals WHERE target_type = 'order' AND target_id = $1::uuid AND status_code = 'pending'`,
        [原订单编号],
      );
      expect(恢复待办.rows).toEqual([{ status_code: "pending", step: "region_confirm" }]);

      const 再次申请 = await request(app)
        .post(`/api/orders/${原订单编号}/revision-requests`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          reason: "已核对采购清单，修正订单金额和模块",
          newAmount: 24000,
          items: [{ itemName: "终端防护", quantity: 2, unitPrice: 7000, lineAmount: 14000 }],
        })
        .expect(200);
      const 再次申请编号 = 再次申请.body.data.原始数据.revisionRequestId as string;

      const 批准 = await request(app)
        .put(`/api/order-revision-requests/${再次申请编号}/status`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({ action: "approve", reason: "审核通过，同步原报价单与订单" })
        .expect(200);
      expect(批准.body.data.id).toBe(原订单编号);
      expect(批准.body.data.状态).toBe("primary_confirmed");
      expect(批准.body.data.原始数据.revisionNo).toBe(2);

      const 同步结果 = await pool.query<{
        order_status: string;
        revision_no: number;
        order_total: string;
        quote_total: string;
        request_status: string;
        result_order_id: string;
        pending_approval_count: string;
        pending_event_count: string;
        quote_snapshot_count: string;
        quote_item_total: string;
        order_item_total: string;
      }>(
        `
        SELECT
          o.status_code AS order_status,
          o.revision_no,
          o.total_amount::text AS order_total,
          q.total_amount::text AS quote_total,
          rr.status_code AS request_status,
          rr.result_order_id::text AS result_order_id,
          (
            SELECT COUNT(*)::text FROM ops.approvals a
            WHERE a.target_type = 'order' AND a.target_id = o.id AND a.status_code = 'pending'
          ) AS pending_approval_count,
          (
            SELECT COUNT(*)::text FROM ops.outbox_events e
            WHERE e.aggregate_id = o.id AND e.event_type = 'crm.order.approval.pending'
          ) AS pending_event_count,
          (
            SELECT COUNT(*)::text FROM crm.quote_snapshots qs WHERE qs.quote_id = q.id
          ) AS quote_snapshot_count,
          (
            SELECT COALESCE(SUM(line_amount), 0)::text FROM crm.quote_items qi WHERE qi.quote_id = q.id
          ) AS quote_item_total,
          (
            SELECT COALESCE(SUM(line_amount), 0)::text FROM crm.order_items oi WHERE oi.order_id = o.id
          ) AS order_item_total
        FROM crm.orders o
        JOIN crm.quotes q ON q.id = o.quote_id
        JOIN crm.order_revision_requests rr ON rr.order_id = o.id
        WHERE o.id = $1::uuid AND rr.id = $2::uuid
        `,
        [原订单编号, 再次申请编号],
      );
      expect(同步结果.rows).toEqual([
        {
          order_status: "primary_confirmed",
          revision_no: 2,
          order_total: "24000.00",
          quote_total: "24000.00",
          request_status: "applied",
          result_order_id: 原订单编号,
          pending_approval_count: "1",
          pending_event_count: "1",
          quote_snapshot_count: "2",
          quote_item_total: "24000.00",
          order_item_total: "24000.00",
        },
      ]);
    } finally {
      if (原订单编号) {
        await pool.query(
          "DELETE FROM ops.approval_events WHERE approval_id IN (SELECT id FROM ops.approvals WHERE target_id = $1::uuid)",
          [原订单编号],
        );
        await pool.query("DELETE FROM ops.approvals WHERE target_id = $1::uuid", [原订单编号]);
        await pool.query("DELETE FROM crm.order_revision_requests WHERE order_id = $1::uuid", [
          原订单编号,
        ]);
        await pool.query("DELETE FROM ops.outbox_events WHERE aggregate_id = $1::uuid", [
          原订单编号,
        ]);
        await pool.query(
          "DELETE FROM crm.orders WHERE id = $1::uuid OR replaces_order_id = $1::uuid",
          [原订单编号],
        );
      }
      await pool.end();
    }
  });

  it("渠道报备和商机按服务端账号范围隔离并支持管理员指派", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `KB003-${Date.now()}`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      const 提醒日期 = new Date();
      提醒日期.setDate(提醒日期.getDate() + 7);
      const 到期日 = 提醒日期.toISOString().slice(0, 10);
      await pool.query(
        `
        UPDATE crm.registrations
        SET extra_json = extra_json || $2::jsonb
        WHERE id = ANY($1::uuid[])
        `,
        [
          [数据.员工本人报备.id, 数据.其他渠道报备.id],
          JSON.stringify({ expireAt: 到期日, protectDays: 180 }),
        ],
      );
      await pool.query(
        `
        UPDATE crm.opportunities
        SET extra_json = extra_json || $2::jsonb
        WHERE id = ANY($1::uuid[])
        `,
        [[数据.员工本人商机.id, 数据.其他渠道商机.id], JSON.stringify({ expectedClose: 到期日 })],
      );
      await pool.query(
        `
        INSERT INTO ops.notifications (v2_source_id, recipient_user_id, title, content, status_code, extra_json)
        VALUES
          ($1, $2::uuid, $3, '仅本人可见', 'unread', $4::jsonb),
          ($5, $6::uuid, $7, '其他渠道不可见', 'unread', $8::jsonb)
        `,
        [
          `${批次}-NOTICE-SELF`,
          数据.员工一.id,
          `${批次}-本人通知`,
          JSON.stringify({ title: `${批次}-本人通知`, unread: true }),
          `${批次}-NOTICE-OTHER`,
          数据.其他渠道员工.id,
          `${批次}-其他渠道通知`,
          JSON.stringify({ title: `${批次}-其他渠道通知`, unread: true }),
        ],
      );
      const 员工列表 = await request(app)
        .get(`/api/v2/registrations?keyword=${批次}&pageSize=50`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .expect(200);
      const 员工客户 = 员工列表.body.data.map((item: { customer: string }) => item.customer);
      expect(员工客户).toContain(`${批次}-员工本人客户`);
      expect(员工客户).not.toContain(`${批次}-同企业其他员工客户`);
      expect(员工客户).not.toContain(`${批次}-其他渠道客户`);

      const 员工登录提醒 = await request(app)
        .post("/api/v2/auth/login")
        .send({ username: 数据.员工一.username, password: "LrCRM@2026!" })
        .expect(200);
      const 员工提醒名称 = 员工登录提醒.body.dueReminders.map(
        (item: { targetName: string }) => item.targetName,
      );
      expect(员工提醒名称).toContain(`${批次}-员工本人客户`);
      expect(员工提醒名称).toContain(`${批次}-员工本人商机`);
      expect(员工提醒名称).not.toContain(`${批次}-其他渠道客户`);
      expect(员工提醒名称).not.toContain(`${批次}-其他渠道商机`);

      const 员工通知 = await request(app)
        .get("/api/v2/notifications?pageSize=50")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .expect(200);
      const 员工通知标题 = 员工通知.body.data.map((item: { title: string }) => item.title);
      expect(员工通知标题).toContain(`${批次}-本人通知`);
      expect(员工通知标题).not.toContain(`${批次}-其他渠道通知`);

      const 未登录通知 = await request(app).get("/api/v2/notifications?pageSize=50").expect(200);
      expect(未登录通知.body.data).toEqual([]);

      const 企业管理员列表 = await request(app)
        .get(`/api/v2/registrations?keyword=${批次}&pageSize=50`)
        .set("Authorization", 签发测试V2令牌(数据.企业管理员.username))
        .expect(200);
      const 企业客户 = 企业管理员列表.body.data.map((item: { customer: string }) => item.customer);
      expect(企业客户).toContain(`${批次}-员工本人客户`);
      expect(企业客户).toContain(`${批次}-同企业其他员工客户`);
      expect(企业客户).not.toContain(`${批次}-其他渠道客户`);

      const 企业管理员兼容列表 = await request(app)
        .get(
          `/api/v2/registrations?keyword=${批次}&operatorId=${数据.企业管理员.username}&pageSize=50`,
        )
        .set("Authorization", 签发测试V2令牌(数据.企业管理员.username))
        .expect(200);
      const 企业兼容客户 = 企业管理员兼容列表.body.data.map(
        (item: { customer: string }) => item.customer,
      );
      expect(企业兼容客户).toContain(`${批次}-员工本人客户`);
      expect(企业兼容客户).toContain(`${批次}-同企业其他员工客户`);
      expect(企业兼容客户).not.toContain(`${批次}-其他渠道客户`);

      const 扩展绑定企业报备 = await request(app)
        .get(`/api/v2/registrations?keyword=${批次}&pageSize=50`)
        .set("Authorization", 签发测试V2令牌(数据.企业管理员仅扩展.username))
        .expect(200);
      const 扩展绑定客户 = 扩展绑定企业报备.body.data.map(
        (item: { customer: string }) => item.customer,
      );
      expect(扩展绑定客户).toContain(`${批次}-员工本人客户`);
      expect(扩展绑定客户).toContain(`${批次}-同企业其他员工客户`);
      expect(扩展绑定客户).not.toContain(`${批次}-其他渠道客户`);

      const 扩展绑定企业商机 = await request(app)
        .get(`/api/v2/opportunities?keyword=${批次}&pageSize=50`)
        .set("Authorization", 签发测试V2令牌(数据.企业管理员仅扩展.username))
        .expect(200);
      expect(扩展绑定企业商机.body.data.map((item: { name: string }) => item.name)).toContain(
        数据.员工本人商机.编号,
      );
      expect(扩展绑定企业商机.body.data.map((item: { name: string }) => item.name)).not.toContain(
        数据.其他渠道商机.编号,
      );

      const 扩展绑定企业报价 = await request(app)
        .get(`/api/v2/quotes?keyword=${encodeURIComponent(批次)}&pageSize=50`)
        .set("Authorization", 签发测试V2令牌(数据.企业管理员仅扩展.username))
        .expect(200);
      expect(扩展绑定企业报价.body.data.map((item: { id: string }) => item.id)).toContain(
        数据.报价.编号,
      );

      const 扩展绑定企业订单 = await request(app)
        .get(`/api/v2/orders?keyword=${encodeURIComponent(批次)}&pageSize=50`)
        .set("Authorization", 签发测试V2令牌(数据.企业管理员仅扩展.username))
        .expect(200);
      expect(扩展绑定企业订单.body.data.map((item: { id: string }) => item.id)).toContain(
        数据.订单.编号,
      );

      const 超管列表参数 = `keyword=${encodeURIComponent(批次)}&operatorId=${encodeURIComponent(数据.超级管理员.username)}&userId=${encodeURIComponent(数据.超级管理员.username)}&userRole=superadmin&pageSize=100`;
      const 超管报备列表 = await request(app)
        .get(`/api/v2/registrations?${超管列表参数}`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      const 超管报备客户 = 超管报备列表.body.data.map(
        (item: { customer: string }) => item.customer,
      );
      expect(超管报备客户).toContain(`${批次}-员工本人客户`);
      expect(超管报备客户).toContain(`${批次}-同企业其他员工客户`);
      expect(超管报备客户).toContain(`${批次}-其他渠道客户`);

      const 超管渠道列表 = await request(app)
        .get(`/api/v2/partners?${超管列表参数}`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      const 超管渠道名称 = 超管渠道列表.body.data.map((item: { name: string }) => item.name);
      expect(超管渠道名称).toContain(数据.渠道一.partner_name);
      expect(超管渠道名称).toContain(数据.渠道二.partner_name);

      const 超管账号列表 = await request(app)
        .get(
          `/api/v2/users?keyword=${encodeURIComponent(批次)}&operatorId=${encodeURIComponent(数据.超级管理员.username)}&pageSize=100`,
        )
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      const 超管账号 = 超管账号列表.body.data.map((item: { username: string }) => item.username);
      expect(超管账号).toContain(数据.超级管理员.username);
      expect(超管账号).toContain(数据.企业管理员.username);
      expect(超管账号).toContain(数据.员工一.username);

      const 超管报价列表 = await request(app)
        .get(
          `/api/v2/quotes?keyword=${encodeURIComponent(批次)}&operatorId=${encodeURIComponent(数据.超级管理员.username)}&pageSize=50`,
        )
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      expect(超管报价列表.body.data.map((item: { id: string }) => item.id)).toContain(
        数据.报价.编号,
      );

      const 超管订单列表 = await request(app)
        .get(
          `/api/v2/orders?keyword=${encodeURIComponent(批次)}&operatorId=${encodeURIComponent(数据.超级管理员.username)}&pageSize=50`,
        )
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      expect(超管订单列表.body.data.map((item: { id: string }) => item.id)).toContain(
        数据.订单.编号,
      );

      await 创建渠道范围测试订单审批待办(pool, 批次, 数据.订单, 数据.渠道一, 数据.员工一);
      await 创建渠道范围测试订单审批待办(
        pool,
        批次,
        数据.其他区域订单,
        数据.其他区域渠道,
        数据.其他区域员工,
      );

      const 区管报价列表 = await request(app)
        .get(`/api/v2/quotes?keyword=${encodeURIComponent(批次)}&pageSize=100`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .expect(200);
      const 区管报价编号 = 区管报价列表.body.data.map((item: { id: string }) => item.id);
      expect(区管报价编号).toContain(数据.报价.编号);
      expect(区管报价编号).not.toContain(数据.其他区域报价.编号);
      expect(
        区管报价列表.body.data.find((item: { id: string }) => item.id === 数据.报价.编号)?.region,
      ).toBe(`${批次}-测试区域`);

      const 区管订单列表 = await request(app)
        .get(`/api/v2/orders?keyword=${encodeURIComponent(批次)}&pageSize=100`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .expect(200);
      const 区管订单编号 = 区管订单列表.body.data.map((item: { id: string }) => item.id);
      expect(区管订单编号).toContain(数据.订单.编号);
      expect(区管订单编号).not.toContain(数据.其他区域订单.编号);
      expect(
        区管订单列表.body.data.find((item: { id: string }) => item.id === 数据.订单.编号)?.region,
      ).toBe(`${批次}-测试区域`);

      const 区管统计 = await request(app)
        .get("/api/dashboard/stats")
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .expect(200);
      const [区管报备数, 区管商机数, 区管报价数, 区管订单数, 区管渠道数] = await Promise.all([
        request(app)
          .get("/api/stage9/registrations?pageSize=1")
          .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
          .expect(200),
        request(app)
          .get("/api/stage9/opportunities?pageSize=1")
          .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
          .expect(200),
        request(app)
          .get("/api/stage9/quotes?pageSize=1")
          .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
          .expect(200),
        request(app)
          .get("/api/stage9/orders?pageSize=1")
          .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
          .expect(200),
        request(app)
          .get("/api/stage9/partners?pageSize=1")
          .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
          .expect(200),
      ]);
      const 区管统计数量 = Object.fromEntries(
        区管统计.body.data.统计.map((项: { 标题: string; 数量: number }) => [项.标题, 项.数量]),
      );
      expect(区管统计数量).toMatchObject({
        渠道商: 区管渠道数.body.data.分页.总数,
        客户报备: 区管报备数.body.data.分页.总数,
        商机: 区管商机数.body.data.分页.总数,
        报价单: 区管报价数.body.data.分页.总数,
        订单: 区管订单数.body.data.分页.总数,
      });
      expect(
        区管统计.body.data.待办.every((项: { 区域: string }) => 项.区域 === `${批次}-测试区域`),
      ).toBe(true);
      expect(
        区管统计.body.data.最近业务.some((项: { 区域: string }) => 项.区域 === `${批次}-其他区域`),
      ).toBe(false);

      // V2 仪表盘仍被历史页面和部分外部脚本使用，不能绕开同一套区域数据范围。
      const 区管V2统计 = await request(app)
        .get("/api/v2/dashboard/stats")
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .expect(200);
      expect(区管V2统计.body.data).toMatchObject({
        registrations: 区管报备数.body.data.分页.总数,
        opportunities: 区管商机数.body.data.分页.总数,
        quotes: 区管报价数.body.data.分页.总数,
        orders: 区管订单数.body.data.分页.总数,
        partners: 区管渠道数.body.data.分页.总数,
      });

      const 区管移动概览 = await request(app)
        .get("/api/v2/mobile/v2/dashboard")
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .expect(200);
      expect(
        区管移动概览.body.data.最近业务.some(
          (项: { 区域: string }) => 项.区域 === `${批次}-其他区域`,
        ),
      ).toBe(false);

      const 区管审核列表 = await request(app)
        .get(
          `/api/stage9/approvals?status=pending&keyword=${encodeURIComponent(批次)}&pageSize=100`,
        )
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .expect(200);
      const 区管审核编号 = 区管审核列表.body.data.数据.map((item: { 编号: string }) => item.编号);
      expect(区管审核编号).toContain(数据.订单.编号);
      expect(区管审核编号).not.toContain(数据.其他区域订单.编号);

      const 改派报备 = await request(app)
        .put(`/api/v2/registrations/${数据.其他渠道报备.id}`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({
          assignedPartnerId: 数据.渠道一.partner_code,
          assignedStaffId: 数据.员工一.username,
          contact: "改派联系人",
        })
        .expect(200);
      expect(改派报备.body.data.partnerName).toBe(数据.渠道一.partner_name);
      expect(改派报备.body.data.assignedStaffName).toBe(数据.员工一.display_name);

      const 改派商机 = await request(app)
        .put(`/api/v2/opportunities/${数据.其他渠道商机.id}`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({
          assignedPartnerId: 数据.渠道一.partner_code,
          assignedStaffId: 数据.员工一.username,
          stage: "budget",
          followup: "管理员改派后跟进",
          changeReason: "管理员改派商机并记录跟进",
        })
        .expect(200);
      expect(改派商机.body.data.partnerName).toBe(数据.渠道一.partner_name);
      expect(改派商机.body.data.assignedStaffName).toBe(数据.员工一.display_name);
    } finally {
      await pool.end();
    }
  }, 20000);

  it("区管和超管可指派客户渠道与销售负责人并保留审计", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `REG-ASSIGN-${Date.now()}`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);

      const 缺少负责人 = await request(app)
        .put(`/api/registrations/${数据.其他渠道报备.id}`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .send({ partnerId: 数据.渠道一.partner_code })
        .expect(400);
      expect(缺少负责人.body.error?.code).toBe("V3_REGISTRATION_OWNER_REQUIRED");

      const 跨区域指派 = await request(app)
        .put(`/api/registrations/${数据.其他渠道报备.id}`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .send({
          partnerId: 数据.其他区域渠道.partner_code,
          ownerUserId: 数据.其他区域员工.id,
          changeReason: "越权跨区域指派验证",
        })
        .expect(403);
      expect(跨区域指派.body.error?.code).toBe("V3_BUSINESS_REGION_SCOPE_FORBIDDEN");

      const 渠道账号越权 = await request(app)
        .put(`/api/registrations/${数据.员工本人报备.id}`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({ partnerId: 数据.渠道一.partner_code, ownerUserId: 数据.员工一.id })
        .expect(403);
      expect(渠道账号越权.body.error?.code).toBe("V3_REGISTRATION_ASSIGNMENT_FORBIDDEN");

      const 指派结果 = await request(app)
        .put(`/api/registrations/${数据.其他渠道报备.id}`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .send({
          partnerId: 数据.渠道一.partner_code,
          ownerUserId: 数据.员工一.id,
          changeReason: "区域调整后重新指派渠道",
        })
        .expect(200);
      expect(指派结果.body.data).toMatchObject({
        partnerName: 数据.渠道一.partner_name,
        assignedStaffName: 数据.员工一.display_name,
        状态: "approved",
      });

      const 数据库归属 = await pool.query<{
        partner_id: string;
        owner_user_id: string;
        region_id: string;
        assignment_history: Array<Record<string, unknown>>;
      }>(
        `
        SELECT partner_id::text AS partner_id, owner_user_id::text AS owner_user_id,
          region_id::text AS region_id,
          COALESCE(extra_json->'assignmentHistory', '[]'::jsonb) AS assignment_history
        FROM crm.registrations
        WHERE id = $1::uuid
        `,
        [数据.其他渠道报备.id],
      );
      expect(数据库归属.rows[0]).toMatchObject({
        partner_id: 数据.渠道一.id,
        owner_user_id: 数据.员工一.id,
      });
      expect(数据库归属.rows[0]?.assignment_history.at(-1)).toMatchObject({
        fromPartnerId: 数据.渠道二.id,
        toPartnerId: 数据.渠道一.id,
        toOwnerUserId: 数据.员工一.id,
        changeReason: "区域调整后重新指派渠道",
      });

      const 审计 = await pool.query<{ action_code: string }>(
        `
        SELECT action_code
        FROM audit.audit_logs
        WHERE target_id = $1
          AND action_code IN ('registration.channel_changed', 'registration.owner_transferred')
        ORDER BY created_at
        `,
        [数据.其他渠道报备.id],
      );
      expect(审计.rows.map((项) => 项.action_code)).toEqual([
        "registration.channel_changed",
        "registration.owner_transferred",
      ]);
    } finally {
      await pool.end();
    }
  }, 20000);

  it("既往客户导入后可通过企业搜索模糊匹配并回填", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `KB003-KNOWN-${Date.now()}`;
    const 客户名称 = `${批次}-平安既往客户`;
    try {
      await 插入既往客户搜索样本(pool, 客户名称);
      const 搜索 = await request(app)
        .get(`/api/v2/company-search?keyword=${encodeURIComponent("平安既往")}`)
        .expect(200);
      expect(搜索.body.success).toBe(true);
      const 命中 = 搜索.body.data.find((item: { name: string }) => item.name === 客户名称);
      expect(命中).toMatchObject({
        name: 客户名称,
        creditCode: "91310000KB003KNOWN",
        legalPerson: "既往客户法人",
        address: "深圳市南山区既往客户园区",
        companyStatus: "在营",
        industry: "金融",
      });
    } finally {
      await pool.end();
    }
  });

  it("可以使用PostgreSQL正式表维护OpenAPI客户端并完成授权调用", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 超级管理员结果 = await pool.query<{ id: string }>(
      `
      SELECT u.id::text AS id
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles r ON r.id = ur.role_id
      WHERE u.status_code = 'active' AND r.role_code = 'superadmin'
      ORDER BY u.created_at
      LIMIT 1
      `,
    );
    const 绑定用户 = 超级管理员结果.rows[0];
    if (!绑定用户?.id) throw new Error("未找到用于OpenAPI绑定验收的超级管理员。");

    const 创建 = await request(app)
      .post("/api/open-api/clients")
      .send({
        name: `阶段9.13自动化Client-${Date.now()}`,
        boundUserId: 绑定用户.id,
        status: "active",
        ipWhitelist: [],
        allowedResources: ["registrations"],
        remark: "PostgreSQL正式表验收",
      })
      .expect(200);
    expect(创建.body.data.appKey).toMatch(/^oak_/);
    expect(创建.body.data.appSecret).toMatch(/^osk_/);
    const 旧AppSecret = String(创建.body.data.appSecret);

    const 重置 = await request(app)
      .post(`/api/open-api/clients/${创建.body.data.id}/reset-secret`)
      .send({})
      .expect(200);
    expect(重置.body.data.appSecret).toMatch(/^osk_/);
    expect(重置.body.data.appSecret).not.toBe(旧AppSecret);

    const 旧密钥令牌 = await request(app)
      .post("/api/open/v1/auth/token")
      .send({ appKey: 重置.body.data.appKey, appSecret: 旧AppSecret })
      .expect(401);
    expect(旧密钥令牌.body.error?.code).toBe("V3_OPEN_API_TOKEN_DENIED");

    const 令牌 = await request(app)
      .post("/api/open/v1/auth/token")
      .send({ appKey: 重置.body.data.appKey, appSecret: 重置.body.data.appSecret })
      .expect(200);
    expect(令牌.body.data.accessToken).toBeTruthy();
    expect(令牌.body.data.allowedResources).toContain("registrations");

    const 开放报备 = await request(app)
      .get("/api/open/v1/registrations?pageSize=1")
      .set("Authorization", `Bearer ${令牌.body.data.accessToken}`)
      .expect(200);
    expect(开放报备.body.success).toBe(true);
    expect(开放报备.body.data.分页.总数).toBeGreaterThan(0);

    const 日志 = await request(app).get("/api/open-api/logs?limit=20").expect(200);
    expect(
      日志.body.data.some((项: { path: string; resultMessage: string }) =>
        `${项.path} ${项.resultMessage}`.includes("/api/open/v1/registrations"),
      ),
    ).toBe(true);
    const 密钥审计 = await pool.query<{ action_code: string }>(
      `SELECT action_code
         FROM audit.audit_logs
        WHERE module_code='openapi' AND target_id=$1
        ORDER BY created_at`,
      [创建.body.data.id],
    );
    expect(密钥审计.rows.map((项) => 项.action_code)).toEqual(
      expect.arrayContaining(["create_client", "reset_secret"]),
    );
    await pool.end();
  });

  it("OpenAPI全部资源授权可以保存并在令牌和调用中生效", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 超级管理员结果 = await pool.query<{ id: string }>(
      `
      SELECT u.id::text AS id
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles r ON r.id = ur.role_id
      WHERE u.status_code = 'active' AND r.role_code = 'superadmin'
      ORDER BY u.created_at
      LIMIT 1
      `,
    );
    const 绑定用户 = 超级管理员结果.rows[0];
    if (!绑定用户?.id) throw new Error("未找到用于OpenAPI全部资源验收的超级管理员。");

    const 名称 = `阶段9.13全部资源Client-${Date.now()}`;
    const 创建 = await request(app)
      .post("/api/open-api/clients")
      .send({
        name: 名称,
        boundUserId: 绑定用户.id,
        status: "active",
        ipWhitelist: [],
        allowedResources: ["registrations"],
        remark: "全部资源授权验收",
      })
      .expect(200);

    const 更新 = await request(app)
      .put(`/api/open-api/clients/${创建.body.data.id}`)
      .send({
        name: 名称,
        boundUserId: 绑定用户.id,
        status: "active",
        ipWhitelist: [],
        allowedResources: ["*"],
        remark: "全部资源授权验收",
      })
      .expect(200);
    expect(更新.body.data.allowedResources).toEqual(["*"]);

    const 列表 = await request(app).get("/api/open-api/clients").expect(200);
    const 已保存 = 列表.body.data.find((项: { id: string }) => 项.id === 创建.body.data.id);
    expect(已保存.allowedResources).toEqual(["*"]);

    const 令牌 = await request(app)
      .post("/api/open/v1/auth/token")
      .send({ appKey: 创建.body.data.appKey, appSecret: 创建.body.data.appSecret })
      .expect(200);
    expect(令牌.body.data.allowedResources).toEqual(["*"]);

    const 开放客户 = await request(app)
      .get("/api/open/v1/registrations?pageSize=1")
      .set("Authorization", `Bearer ${令牌.body.data.accessToken}`)
      .expect(200);
    expect(开放客户.body.success).toBe(true);

    await request(app).delete(`/api/open-api/clients/${创建.body.data.id}`).expect(200);
    await pool.end();
  });

  it("可以维护工作量映射和交付规则，并影响报价工作量试算", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 映射列表 = await request(app).get("/api/workload/mappings?pageSize=100").expect(200);
    const 产品映射 = 映射列表.body.data.find(
      (项: { itemType: string }) => 项.itemType === "feature",
    );
    expect(产品映射?.featureId).toBeTruthy();

    const 保存映射 = await request(app)
      .put(`/api/workload/mappings/${产品映射.featureId}`)
      .send({ deliveryTags: ["EPP_BASE", "EPP_BASE"], active: true })
      .expect(200);
    expect(保存映射.body.data.deliveryTags).toEqual(["EPP_BASE"]);

    const 空标签映射 = await request(app)
      .put(`/api/workload/mappings/${产品映射.featureId}`)
      .send({ deliveryTags: [], active: true })
      .expect(400);
    expect(空标签映射.body.error.message).toBe("启用工作量映射时必须选择交付标签。");

    const 规则列表 = await request(app).get("/api/workload/delivery-rules").expect(200);
    const 命中规则 = 规则列表.body.data.find(
      (项: {
        deliveryTag: string;
        ruleType: string;
        minPoints: number | null;
        maxPoints: number | null;
      }) =>
        项.deliveryTag === "EPP_BASE" &&
        项.ruleType !== "fixed" &&
        (项.minPoints || 1) <= 120 &&
        (项.maxPoints || 5000) >= 120,
    );
    expect(命中规则?.id).toBeTruthy();
    const 新人天 = Number((Number(命中规则.personDays) + 0.5).toFixed(1));

    const 保存规则 = await request(app)
      .put(`/api/workload/delivery-rules/${命中规则.id}`)
      .send({
        minPoints: 命中规则.minPoints,
        maxPoints: 命中规则.maxPoints,
        personDays: 新人天,
        comboPersonDays: 命中规则.comboPersonDays,
        remark: "阶段9.13自动化规则维护",
        active: true,
      })
      .expect(200);
    expect(保存规则.body.data.personDays).toBe(新人天);

    const 重叠规则 = await request(app)
      .post("/api/workload/delivery-rules")
      .send({
        ruleName: `重叠校验-${Date.now()}`,
        deliveryTag: 命中规则.deliveryTag,
        productTypeLabel: 命中规则.productTypeLabel,
        minPoints: 命中规则.minPoints,
        maxPoints: 命中规则.maxPoints,
        personDays: 1,
        active: true,
      })
      .expect(400);
    expect(重叠规则.body.error.code).toBe("V3_WORKLOAD_RULE_RANGE_OVERLAP");
    expect(重叠规则.body.error.message).toContain("点区间与现有");

    const 试算 = await request(app)
      .post("/api/quotes/workload-preview")
      .send({ endpoints: 120, productIds: [产品映射.featureId] })
      .expect(200);
    expect(试算.body.data.workloadDays).toBe(新人天);
    expect(试算.body.data.workloadSummary).toContain("EPP");
  });

  it("操作审计支持按客户、线索、商机、渠道、订单和后台管理分类筛选", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `R36-AUDIT-${Date.now()}`;
    const 插入 = async (模块: string, 动作: string) => {
      await pool.query(
        `
        INSERT INTO audit.audit_logs (
          created_at, module_code, action_code, result_code, message, actor_username, actor_name
        )
        VALUES (now(), $1, $2, 'success', $3, 'r36-automation', '分类筛选验收')
        `,
        [模块, 动作, `${批次}-${模块}`],
      );
    };
    try {
      await Promise.all([
        插入("partner", "r36.test.partner"),
        插入("lead", "r36.test.lead"),
        插入("message_platform", "r36.test.message"),
      ]);

      const 查询分类 = async (分类: string) => {
        const 响应 = await request(app)
          .get(`/api/stage9/audit?module=${encodeURIComponent(分类)}&keyword=${批次}&pageSize=50`)
          .expect(200);
        return 响应.body.data.数据 as Array<{ 标题: string; 原始数据: Record<string, unknown> }>;
      };

      const 渠道操作 = await 查询分类("渠道操作");
      expect(渠道操作).toHaveLength(1);
      expect(渠道操作[0]?.原始数据.moduleCode).toBe("partner");

      const 线索操作 = await 查询分类("线索操作");
      expect(线索操作).toHaveLength(1);
      expect(线索操作[0]?.原始数据.moduleCode).toBe("lead");

      const 后台管理操作 = await 查询分类("后台管理操作");
      expect(后台管理操作).toHaveLength(1);
      expect(后台管理操作[0]?.原始数据.moduleCode).toBe("message_platform");

      // 不带分类时仍能检索到全部三条，保证分类筛选没有改变默认口径。
      const 全部 = await request(app)
        .get(`/api/stage9/audit?keyword=${批次}&pageSize=50`)
        .expect(200);
      expect(全部.body.data.数据).toHaveLength(3);

      // 审计时间字段是 timestamptz，日期筛选必须先转文本再截取，不能直接调用 substring。
      const 今日结果 = await pool.query<{ 今日: string }>(
        "SELECT to_char(now() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS 今日",
      );
      const 今日 = 今日结果.rows[0]?.今日 || "";
      const 日期筛选 = await request(app)
        .get(`/api/stage9/audit?keyword=${批次}&from=${今日}&to=${今日}&pageSize=50`)
        .expect(200);
      expect(日期筛选.body.data.数据).toHaveLength(3);
    } finally {
      await 执行审计维护删除(pool, "actor_username = 'r36-automation'");
      await pool.end();
    }
  });

  it("渠道账号只能查看自身与直属上下级，上下级档案只读且不返回经营敏感数据", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `CHANNEL-SCOPE-${Date.now()}`;
    try {
      const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
      await 准备渠道范围测试角色(pool);
      const 一级渠道 = await 创建渠道范围测试渠道(pool, 批次, "PRIMARY", 区域编号, "primary");
      const 二级渠道 = await 创建渠道范围测试渠道(pool, 批次, "SECONDARY", 区域编号, "secondary");
      const 无关渠道 = await 创建渠道范围测试渠道(pool, 批次, "UNRELATED", 区域编号, "secondary");
      await pool.query(
        `INSERT INTO channel.partner_relations (parent_partner_id, child_partner_id, relation_code)
         VALUES ($1::uuid, $2::uuid, 'primary_secondary')`,
        [一级渠道.id, 二级渠道.id],
      );

      const 一级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "primary_admin",
        "一级管理员",
        "partner_admin",
        "partner",
        区域编号,
      );
      const 二级员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "secondary_staff",
        "二级员工",
        "staff",
        "self",
        区域编号,
      );
      const 无关员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "unrelated_staff",
        "无关员工",
        "staff",
        "self",
        区域编号,
      );
      await 绑定渠道范围测试成员(pool, 一级渠道.id, 一级管理员.id, "partner_admin");
      await 绑定渠道范围测试成员(pool, 二级渠道.id, 二级员工.id, "staff");
      await 绑定渠道范围测试成员(pool, 无关渠道.id, 无关员工.id, "staff");

      const 一级列表 = await request(app)
        .get("/api/v2/partners?pageSize=1000")
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(200);
      const 一级可见名称 = (一级列表.body.data as Array<Record<string, unknown>>).map((项) =>
        String(项.name || 项.partnerName || ""),
      );
      expect(一级可见名称).toEqual(
        expect.arrayContaining([一级渠道.partner_name, 二级渠道.partner_name]),
      );
      expect(一级可见名称).not.toContain(无关渠道.partner_name);
      const 一级自身行 = (一级列表.body.data as Array<Record<string, unknown>>).find(
        (项) => String(项.name || 项.partnerName || "") === 一级渠道.partner_name,
      );
      const 一级可见二级行 = (一级列表.body.data as Array<Record<string, unknown>>).find(
        (项) => String(项.name || 项.partnerName || "") === 二级渠道.partner_name,
      );
      expect(一级自身行?.isSelf).toBe(true);
      expect(一级可见二级行?.isSelf).toBe(false);
      // 直属下级可见关系，但不应顺带拿到下级经营摘要。
      expect(一级可见二级行?.经营摘要).toBeUndefined();

      const 二级列表 = await request(app)
        .get("/api/v2/partners?pageSize=1000")
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .expect(200);
      const 二级可见名称 = (二级列表.body.data as Array<Record<string, unknown>>).map((项) =>
        String(项.name || 项.partnerName || ""),
      );
      expect(二级可见名称).toEqual(
        expect.arrayContaining([一级渠道.partner_name, 二级渠道.partner_name]),
      );
      expect(二级可见名称).not.toContain(无关渠道.partner_name);

      const 一级看二级档案 = await request(app)
        .get(`/api/v2/partners/${encodeURIComponent(二级渠道.partner_code)}/profile`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(200);
      expect(一级看二级档案.body.data.relationship).toBe("child");
      expect(一级看二级档案.body.data.parentPartnerNames).toContain(一级渠道.partner_name);
      expect(一级看二级档案.body.data.businessSummary).toBeNull();
      expect(一级看二级档案.body.data.targetAmount).toBe(0);
      expect(一级看二级档案.body.data.permissions.canEditProfile).toBe(false);

      const 二级看一级档案 = await request(app)
        .get(`/api/v2/partners/${encodeURIComponent(一级渠道.partner_code)}/profile`)
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .expect(200);
      expect(二级看一级档案.body.data.relationship).toBe("parent");
      expect(二级看一级档案.body.data.childPartnerNames).toContain(二级渠道.partner_name);
      expect(二级看一级档案.body.data.businessSummary).toBeNull();

      const 无关档案 = await request(app)
        .get(`/api/v2/partners/${encodeURIComponent(无关渠道.partner_code)}/profile`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(403);
      expect(String(无关档案.body.error || "")).toContain("直属上下级");

      const 上下级经营摘要 = await request(app)
        .get(`/api/v2/partners/${encodeURIComponent(二级渠道.partner_code)}/business-summary`)
        .set("Authorization", 签发测试V2令牌(一级管理员.username))
        .expect(403);
      expect(String(上下级经营摘要.body.error || "")).toContain("不可查看经营摘要");
    } finally {
      await pool.end();
    }
  });
});

describe("客户报备查重与订单质保", () => {
  it("重复客户名称或信用代码返回 409、写完整审计且审批只创建一个商机", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `CUSTOMER-DUPLICATE-${Date.now()}`;
    const 客户名称 = `${批次}-查重 客户`;
    const 信用代码 = `91370000${String(Date.now()).slice(-10)}`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      const 创建 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: 客户名称,
          creditCode: 信用代码,
          industry: "制造",
          enterpriseScale: "500-1000人",
          source: "市场活动",
          contact: "查重联系人",
          phone: "13800000001",
          hasOpportunity: true,
          projectName: `${批次}-报备项目`,
          endpointRange: "100~199",
          protectDays: 180,
          assignedRegionManagerUserId: 数据.区域管理员.id,
        })
        .expect(200);
      expect(创建.body.data.状态).toBe("pending");
      expect(创建.body.data.原始数据).toMatchObject({
        industry: "制造",
        enterpriseScale: "500-1000人",
        source: "市场活动",
        hasOpportunity: true,
      });
      const 报备编号 = 创建.body.data.id as string;
      const 审批前商机 = await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM crm.opportunities WHERE registration_id = $1::uuid",
        [报备编号],
      );
      expect(审批前商机.rows[0]?.count).toBe("0");

      const 审批 = await request(app)
        .put(`/api/registrations/${报备编号}/status`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({ status: "approved", reason: "查重集成测试审核通过" })
        .expect(200);
      expect(审批.body.data.状态).toBe("approved");
      expect(审批.body.data.原始数据.convertedOpportunityId).toBeTruthy();

      const 自动商机 = await pool.query<{
        count: string;
        customer_name: string;
        expected_amount: string;
        source: string;
        project_name: string;
        assigned_region_manager_user_id: string | null;
        assigned_region_manager_name: string | null;
      }>(
        `
        SELECT COUNT(*)::text AS count,
               MIN(c.customer_name) AS customer_name,
               MIN(o.expected_amount::text) AS expected_amount,
               MIN(o.extra_json->>'source') AS source,
               MIN(o.extra_json->>'name') AS project_name,
               MIN(o.assigned_region_manager_user_id::text) AS assigned_region_manager_user_id,
               MIN(manager.display_name) AS assigned_region_manager_name
        FROM crm.opportunities o
        JOIN crm.customers c ON c.id = o.customer_id
        LEFT JOIN iam.users manager ON manager.id = o.assigned_region_manager_user_id
        WHERE o.registration_id = $1::uuid
        `,
        [报备编号],
      );
      expect(自动商机.rows[0]).toEqual({
        count: "1",
        customer_name: 客户名称,
        expected_amount: "0.00",
        source: "市场活动",
        project_name: `${批次}-报备项目`,
        assigned_region_manager_user_id: 数据.区域管理员.id,
        assigned_region_manager_name: 数据.区域管理员.display_name,
      });

      const 自动商机审计 = await pool.query<{ after_json: Record<string, unknown> }>(
        `
        SELECT after_json
        FROM audit.audit_logs
        WHERE module_code = 'opportunities'
          AND action_code = 'create_from_registration'
          AND target_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [审批.body.data.原始数据.convertedOpportunityId],
      );
      expect(自动商机审计.rows[0]?.after_json).toMatchObject({
        registrationId: 报备编号,
        regionManagerUserId: 数据.区域管理员.id,
        regionManagerName: 数据.区域管理员.display_name,
      });

      await request(app)
        .put(`/api/registrations/${报备编号}/status`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({ status: "approved", reason: "重复审批不应重复建商机" })
        .expect(409);
      const 重复审批后商机 = await pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM crm.opportunities WHERE registration_id = $1::uuid",
        [报备编号],
      );
      expect(重复审批后商机.rows[0]?.count).toBe("1");

      const 名称冲突 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: `${批次}-查重客户`,
          creditCode: "",
          contact: "冲突联系人",
          phone: "13800000002",
        })
        .expect(409);
      expect(名称冲突.body.error?.code).toBe("V3_CUSTOMER_DUPLICATE_CONFLICT");
      expect(名称冲突.body.error?.details?.conflict?.conflictFields).toContain("客户名称");
      expect(名称冲突.body.error?.details?.submission?.customerName).toBe(`${批次}-查重客户`);

      const 信用代码冲突 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: `${批次}-完全不同的客户`,
          creditCode: ` ${信用代码.toLowerCase().slice(0, 4)} ${信用代码.slice(4)} `,
          contact: "信用代码冲突联系人",
          phone: "13800000003",
        })
        .expect(409);
      expect(信用代码冲突.body.error?.details?.conflict?.conflictFields).toContain(
        "统一社会信用代码",
      );

      const 报备落库 = await pool.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count
        FROM crm.registrations r
        JOIN crm.customers c ON c.id = r.customer_id
        WHERE c.normalized_name IN ($1, $2)
        `,
        [客户名称.toLowerCase().replace(/\s+/g, ""), `${批次}-查重客户`.toLowerCase()],
      );
      expect(报备落库.rows[0]?.count).toBe("1");

      const 冲突审计 = await pool.query<{
        customer_name: string;
        source: string;
        conflict_fields: string[];
      }>(
        `
        SELECT after_json->>'customerName' AS customer_name,
               after_json->>'source' AS source,
               ARRAY(
                 SELECT jsonb_array_elements_text(before_json->'conflictFields')
               ) AS conflict_fields
        FROM audit.audit_logs
        WHERE module_code = 'registration'
          AND action_code = 'customer_duplicate_conflict'
          AND after_json->>'customerName' IN ($1, $2)
        ORDER BY created_at ASC
        `,
        [`${批次}-查重客户`, `${批次}-完全不同的客户`],
      );
      expect(冲突审计.rows).toHaveLength(2);
      expect(冲突审计.rows.flatMap((项) => 项.conflict_fields)).toEqual(
        expect.arrayContaining(["客户名称", "统一社会信用代码"]),
      );

      const 周报 = await request(app)
        .get("/api/audit-logs/customer-duplicate-weekly")
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      expect(周报.body.data.冲突次数).toBeGreaterThanOrEqual(2);
      expect(
        周报.body.data.明细.some(
          (项: { 客户名称: string; 客户来源: string }) =>
            项.客户名称 === `${批次}-查重客户` || 项.客户来源 === "市场活动",
        ),
      ).toBe(true);
    } finally {
      await pool.end();
    }
  }, 30000);

  it("订单质保仅区管和超管可维护，日期非法或订单取消时拒绝并记录前后值", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `ORDER-WARRANTY-${Date.now()}`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      const 订单编号 = 数据.订单.id;
      await request(app)
        .put(`/api/orders/${订单编号}/warranty`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          warrantyStartDate: "2026-01-01",
          warrantyEndDate: "2026-12-31",
        })
        .expect(403);

      await request(app)
        .put(`/api/orders/${订单编号}/warranty`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .send({
          warrantyStartDate: "2026-12-31",
          warrantyEndDate: "2026-01-01",
        })
        .expect(400);

      const 保存 = await request(app)
        .put(`/api/orders/${订单编号}/warranty`)
        .set("Authorization", 签发测试V2令牌(数据.区域管理员.username))
        .send({
          warrantyStartDate: "2026-01-01",
          warrantyEndDate: "2026-12-31",
          maintenanceStartDate: "2027-01-01",
          maintenanceEndDate: "2027-12-31",
        })
        .expect(200);
      expect(保存.body.data.原始数据).toMatchObject({
        warrantyStartDate: "2026-01-01",
        warrantyEndDate: "2026-12-31",
        maintenanceStartDate: "2027-01-01",
        maintenanceEndDate: "2027-12-31",
        warrantyManualOverride: true,
      });

      const 审计 = await pool.query<{
        action_code: string;
        result_code: string;
        before_json: Record<string, unknown>;
        after_json: Record<string, unknown>;
      }>(
        `
        SELECT action_code, result_code, before_json, after_json
        FROM audit.audit_logs
        WHERE module_code = 'orders'
          AND action_code = 'update_warranty'
          AND target_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [订单编号],
      );
      expect(审计.rows[0]?.action_code).toBe("update_warranty");
      expect(审计.rows[0]?.result_code).toBe("success");
      expect(审计.rows[0]?.after_json).toMatchObject({
        warrantyStartDate: "2026-01-01",
        warrantyEndDate: "2026-12-31",
        maintenanceStartDate: "2027-01-01",
        maintenanceEndDate: "2027-12-31",
      });

      await pool.query("UPDATE crm.orders SET status_code = 'cancelled' WHERE id = $1::uuid", [
        订单编号,
      ]);
      const 取消后维护 = await request(app)
        .put(`/api/orders/${订单编号}/warranty`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({
          warrantyStartDate: "2026-01-01",
          warrantyEndDate: "2026-12-31",
        })
        .expect(409);
      expect(取消后维护.body.error?.code).toBe("V3_ORDER_WARRANTY_CANCELLED");
    } finally {
      await pool.end();
    }
  }, 30000);

  it("并发提交相同报备时只允许一条成功并只记录一条冲突审计", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `CUSTOMER-DUPLICATE-CONCURRENT-${Date.now()}`;
    const 客户名称 = `${批次}-并发客户`;
    const 信用代码 = `91320100MA${String(Date.now()).slice(-8)}`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      const 报备正文 = {
        customer: 客户名称,
        creditCode: 信用代码,
        industry: "制造",
        enterpriseScale: "500-1000人",
        source: "市场活动",
        contact: "并发查重联系人",
        phone: "13800000004",
      };
      const 提交 = () =>
        request(app)
          .post("/api/registrations")
          .set("Authorization", 签发测试V2令牌(数据.员工一.username))
          .send(报备正文);

      const [第一次, 第二次] = await Promise.all([提交(), 提交()]);
      const 状态列表 = [第一次.status, 第二次.status].sort((左, 右) => 左 - 右);
      expect(状态列表).toEqual([200, 409]);
      const 成功响应 = [第一次, 第二次].find((响应) => 响应.status === 200);
      const 冲突响应 = [第一次, 第二次].find((响应) => 响应.status === 409);
      expect(成功响应?.body.data.状态).toBe("pending");
      expect(冲突响应?.body.error?.code).toBe("V3_CUSTOMER_DUPLICATE_CONFLICT");

      const 报备落库 = await pool.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count
        FROM crm.registrations r
        JOIN crm.customers c ON c.id = r.customer_id
        WHERE c.customer_name = $1
        `,
        [客户名称],
      );
      expect(报备落库.rows[0]?.count).toBe("1");

      const 冲突审计 = await pool.query<{ count: string; conflict_fields: string[] }>(
        `
        SELECT COUNT(DISTINCT a.id)::text AS count,
               ARRAY_REMOVE(ARRAY_AGG(DISTINCT field), NULL) AS conflict_fields
        FROM audit.audit_logs a,
             LATERAL jsonb_array_elements_text(COALESCE(a.before_json->'conflictFields', '[]'::jsonb)) AS field
        WHERE a.module_code = 'registration'
          AND a.action_code = 'customer_duplicate_conflict'
          AND a.after_json->>'customerName' = $1
        `,
        [客户名称],
      );
      expect(冲突审计.rows[0]?.count).toBe("1");
      expect(冲突审计.rows[0]?.conflict_fields).toEqual(
        expect.arrayContaining(["客户名称", "统一社会信用代码"]),
      );
    } finally {
      await pool.end();
    }
  }, 30000);

  it("驳回后的渠道报备支持改名重提，并在重复名称时记录冲突审计", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `REG-21-${Date.now()}`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      const 初始客户名称 = `${批次}-待驳回客户`;
      const 创建报备 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: 初始客户名称,
          contact: "驳回归还联系人",
          phone: "13800000021",
        })
        .expect(200);
      const 报备编号 = String(创建报备.body.data.id);
      const 已存在客户名称 = `${批次}-同企业其他员工客户`;
      const 唯一客户名称 = `${批次}-驳回归还客户`;

      await request(app)
        .put(`/api/registrations/${报备编号}/status`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .send({ status: "rejected", reason: "客户名称需要核对后再提交" })
        .expect(200);

      const 冲突 = await request(app)
        .put(`/api/registrations/${报备编号}`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({ customer: 已存在客户名称, status: "pending" })
        .expect(409);
      expect(冲突.body.error?.code).toBe("V3_CUSTOMER_DUPLICATE_CONFLICT");
      expect(冲突.body.error?.details?.conflict?.conflictFields).toContain("客户名称");

      const 冲突审计 = await pool.query<{ count: string; customer_name: string }>(
        `SELECT COUNT(*)::text AS count, MIN(a.after_json->>'customerName') AS customer_name
           FROM audit.audit_logs a
          WHERE a.module_code='registration'
            AND a.action_code='customer_duplicate_conflict'
            AND a.after_json->>'customerName'=$1
            AND a.after_json->>'registrationId'=$2`,
        [已存在客户名称, 报备编号],
      );
      expect(冲突审计.rows[0]).toEqual({ count: "1", customer_name: 已存在客户名称 });

      const 重提 = await request(app)
        .put(`/api/registrations/${报备编号}`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({ customer: 唯一客户名称, status: "pending" })
        .expect(200);
      expect(重提.body.data.状态).toBe("pending");
      expect(重提.body.data.客户名称).toBe(唯一客户名称);

      const 回读 = await pool.query<{ status_code: string; customer_name: string }>(
        `SELECT r.status_code, c.customer_name
           FROM crm.registrations r
           JOIN crm.customers c ON c.id=r.customer_id
          WHERE r.id=$1::uuid`,
        [报备编号],
      );
      expect(回读.rows[0]).toEqual({ status_code: "pending", customer_name: 唯一客户名称 });

      const 重提审批 = await request(app)
        .get(`/api/stage9/approvals?keyword=${encodeURIComponent(唯一客户名称)}&pageSize=20`)
        .set("Authorization", 签发测试V2令牌(数据.超级管理员.username))
        .expect(200);
      const 重提审批记录 = 重提审批.body.data.数据.find(
        (项: { 客户名称: string }) => 项.客户名称 === 唯一客户名称,
      );
      expect(重提审批记录?.原始数据?.approvalHistory).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventCode: "reject",
            toStatus: "rejected",
            reason: "客户名称需要核对后再提交",
          }),
          expect.objectContaining({ eventCode: "update", toStatus: "pending" }),
        ]),
      );
    } finally {
      await pool.end();
    }
  }, 30000);

  it("重复客户开关关闭时允许报备和修改并记录放行审计", async () => {
    const app = 创建应用({
      env: { ...测试环境变量, V3_CUSTOMER_DUPLICATE_BLOCK_ENABLED: "false" },
    });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `CUSTOMER-WARN-ONLY-${Date.now()}`;
    const 既有客户名称 = `${批次}-既有客户`;
    const 信用代码 = `91370000${String(Date.now()).slice(-10)}`;
    const 名称重复客户 = `${批次} -既有客户`;
    const 信用代码重复客户 = `${批次}-信用代码重复客户`;
    const 待修改客户 = `${批次}-待修改客户`;
    try {
      const 数据 = await 准备渠道范围测试数据(pool, 批次);
      await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: 既有客户名称,
          creditCode: 信用代码,
          contact: "既有客户联系人",
          phone: "13800000031",
        })
        .expect(200);

      const 名称重复 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: 名称重复客户,
          creditCode: "",
          contact: "名称重复联系人",
          phone: "13800000032",
        })
        .expect(200);
      expect(名称重复.body.data.状态).toBe("pending");

      const 信用代码重复 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: 信用代码重复客户,
          creditCode: ` ${信用代码.toLowerCase()} `,
          contact: "信用代码重复联系人",
          phone: "13800000033",
        })
        .expect(200);
      expect(信用代码重复.body.data.状态).toBe("pending");

      const 待修改报备 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({
          customer: 待修改客户,
          creditCode: `91370000${String(Date.now() + 2).slice(-10)}`,
          contact: "待修改联系人",
          phone: "13800000034",
        })
        .expect(200);
      const 待修改报备编号 = String(待修改报备.body.data.id);
      await request(app)
        .put(`/api/registrations/${待修改报备编号}`)
        .set("Authorization", 签发测试V2令牌(数据.员工一.username))
        .send({ customer: 待修改客户, creditCode: 信用代码 })
        .expect(200);

      const 放行审计 = await pool.query<{
        customer_name: string;
        result_code: string;
        duplicate_policy: string;
        conflict_fields: string[];
        registration_id: string;
      }>(
        `
        SELECT after_json->>'customerName' AS customer_name,
               result_code,
               extra_json->>'duplicatePolicy' AS duplicate_policy,
               ARRAY(
                 SELECT jsonb_array_elements_text(COALESCE(before_json->'conflictFields', '[]'::jsonb))
               ) AS conflict_fields,
               COALESCE(after_json->>'registrationId', '') AS registration_id
        FROM audit.audit_logs
        WHERE module_code = 'registration'
          AND action_code = 'customer_duplicate_conflict'
          AND after_json->>'customerName' = ANY($1::text[])
        ORDER BY created_at ASC
        `,
        [[名称重复客户, 信用代码重复客户, 待修改客户]],
      );
      expect(放行审计.rows).toHaveLength(3);
      expect(放行审计.rows.every((项) => 项.result_code === "warning")).toBe(true);
      expect(放行审计.rows.every((项) => 项.duplicate_policy === "warn_only")).toBe(true);
      expect(放行审计.rows.flatMap((项) => 项.conflict_fields)).toEqual(
        expect.arrayContaining(["客户名称", "统一社会信用代码"]),
      );
      expect(放行审计.rows.find((项) => 项.customer_name === 待修改客户)?.registration_id).toBe(
        待修改报备编号,
      );
    } finally {
      await pool.end();
    }
  }, 30000);

  it("商机区管候选只返回同区域有效区管并阻断跨区域提交", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `OPPORTUNITY-ASSIGNMENT-${Date.now()}`;
    try {
      await 准备渠道范围测试角色(pool);
      const 甲区域编号 = await 准备渠道范围测试区域(pool, `${批次}-甲`);
      const 乙区域编号 = await 准备渠道范围测试区域(pool, `${批次}-乙`);
      const 甲区域区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_a",
        "甲区域区管",
        "region_manager",
        "region",
        甲区域编号,
      );
      const 乙区域区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_b",
        "乙区域区管",
        "region_manager",
        "region",
        乙区域编号,
      );
      const 停用区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_disabled",
        "停用区管",
        "region_manager",
        "region",
        甲区域编号,
      );
      await pool.query("UPDATE iam.users SET status_code = 'disabled' WHERE id = $1::uuid", [
        停用区管.id,
      ]);
      const 渠道区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_partner",
        "误绑渠道区管",
        "region_manager",
        "region",
        甲区域编号,
      );
      const 甲区域渠道 = await 创建渠道范围测试渠道(pool, 批次, "候选甲", 甲区域编号);
      const 未分级渠道 = await 创建渠道范围测试渠道(pool, 批次, "未分级", 甲区域编号, "none");
      await 绑定渠道范围测试成员(pool, 甲区域渠道.id, 渠道区管.id, "staff");
      const 超级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "superadmin_assignment",
        "区管候选超级管理员",
        "superadmin",
        "all",
        甲区域编号,
      );

      const 甲区域候选 = await request(app)
        .get(`/api/opportunities/assignment-options?regionId=${甲区域编号}`)
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .expect(200);
      expect(
        甲区域候选.body.data.regionManagers.map((项: { userId: string }) => 项.userId),
      ).toEqual([甲区域区管.id]);
      expect(甲区域候选.body.data.regionManagers[0]).toMatchObject({
        userId: 甲区域区管.id,
        displayName: 甲区域区管.display_name,
        regionId: 甲区域编号,
      });

      // 超级管理员不传区域时必须能读取全区域候选，不能把空字符串当 UUID 查询。
      const 全区域候选 = await request(app)
        .get("/api/opportunities/assignment-options")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .expect(200);
      const 全区域候选编号 = 全区域候选.body.data.regionManagers.map(
        (项: { userId: string }) => 项.userId,
      );
      expect(全区域候选编号).toEqual(expect.arrayContaining([甲区域区管.id, 乙区域区管.id]));
      expect(全区域候选编号).not.toContain(停用区管.id);
      expect(全区域候选编号).not.toContain(渠道区管.id);

      expect(
        甲区域候选.body.data.unclassifiedPartners.map(
          (项: { partnerUuid: string }) => 项.partnerUuid,
        ),
      ).not.toContain(未分级渠道.id);
      const 未分级候选 = await request(app)
        .get(
          `/api/opportunities/assignment-options?regionId=${甲区域编号}&includeUnclassifiedPartners=true`,
        )
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .expect(200);
      expect(
        未分级候选.body.data.unclassifiedPartners.map(
          (项: { partnerUuid: string }) => 项.partnerUuid,
        ),
      ).toContain(未分级渠道.id);

      const 缺少区管 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          customer: `${批次}-缺少区管客户`,
          name: `${批次}-缺少区管商机`,
          region: `${批次}-甲-测试区域`,
        })
        .expect(400);
      expect(缺少区管.body.error?.code).toBe("V3_OPPORTUNITY_REGION_MANAGER_REQUIRED");

      const 跨区域区管 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          customer: `${批次}-跨区客户`,
          name: `${批次}-跨区商机`,
          region: `${批次}-甲-测试区域`,
          assignedRegionManagerUserId: 乙区域区管.id,
        })
        .expect(400);
      expect(跨区域区管.body.error?.code).toBe("V3_OPPORTUNITY_REGION_MANAGER_INVALID");

      const 正常商机 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          customer: `${批次}-正常客户`,
          name: `${批次}-正常商机`,
          region: `${批次}-甲-测试区域`,
          assignedRegionManagerUserId: 甲区域区管.id,
        })
        .expect(200);
      expect(正常商机.body.data.原始数据.assignedRegionManagerUserId).toBe(甲区域区管.id);
      expect(正常商机.body.data.原始数据.assignedRegionManagerName).toBe(甲区域区管.display_name);
      expect(正常商机.body.data.原始数据.regionId).toBe(甲区域编号);

      const 创建审计 = await pool.query<{ after_json: Record<string, unknown> }>(
        `
        SELECT after_json
        FROM audit.audit_logs
        WHERE module_code = 'opportunities' AND action_code = 'create' AND target_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [正常商机.body.data.id],
      );
      expect(创建审计.rows[0]?.after_json).toMatchObject({
        regionManagerUserId: 甲区域区管.id,
        regionManagerName: 甲区域区管.display_name,
        region: `${批次}-甲-测试区域`,
      });
    } finally {
      await pool.end();
    }
  }, 30000);
});

describe("商机区管销售与渠道指派", () => {
  it("渠道账号按所属渠道区域读取区管候选，并阻断跨区候选和缺失区管转单", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `OPPORTUNITY-REGION-SCOPE-${Date.now()}`;
    try {
      await 准备渠道范围测试角色(pool);
      const 甲区域编号 = await 准备渠道范围测试区域(pool, `${批次}-甲`);
      const 乙区域编号 = await 准备渠道范围测试区域(pool, `${批次}-乙`);
      const 甲区域区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_a",
        "甲区域区管",
        "region_manager",
        "region",
        甲区域编号,
      );
      await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_b",
        "乙区域区管",
        "region_manager",
        "region",
        乙区域编号,
      );
      const 甲区域渠道 = await 创建渠道范围测试渠道(pool, 批次, "甲", 甲区域编号);
      const 乙区域渠道 = await 创建渠道范围测试渠道(pool, 批次, "乙", 乙区域编号);
      const 渠道员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "staff",
        "渠道员工",
        "staff",
        "self",
        甲区域编号,
      );
      await 绑定渠道范围测试成员(pool, 甲区域渠道.id, 渠道员工.id, "staff");
      // 真实渠道账号可能只维护渠道归属而未维护个人区域，候选仍必须按渠道正式区域解析。
      await pool.query("UPDATE iam.users SET region_id = NULL WHERE id = $1::uuid", [渠道员工.id]);

      const 候选 = await request(app)
        .get("/api/opportunities/assignment-options")
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .expect(200);
      expect(候选.body.data.regionId).toBe(甲区域编号);
      expect(候选.body.data.regionManagers.map((项: { userId: string }) => 项.userId)).toEqual([
        甲区域区管.id,
      ]);

      const 跨区候选 = await request(app)
        .get(`/api/opportunities/assignment-options?regionId=${乙区域编号}`)
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .expect(403);
      expect(跨区候选.body.error?.code).toBe("V3_OPPORTUNITY_REGION_SCOPE_FORBIDDEN");

      const 其他渠道候选 = await request(app)
        .get(`/api/opportunities/assignment-options?partnerId=${乙区域渠道.id}`)
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .expect(403);
      expect(其他渠道候选.body.error?.code).toBe("V3_OPPORTUNITY_PARTNER_SCOPE_FORBIDDEN");

      const 缺失区管报备 = await request(app)
        .post("/api/registrations")
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .send({
          customer: `${批次}-缺失区管报备客户`,
          contact: "缺失区管联系人",
          phone: "13800001001",
          hasOpportunity: true,
          projectName: `${批次}-缺失区管项目`,
          endpointRange: "100~199",
        })
        .expect(400);
      expect(缺失区管报备.body.error?.code).toBe("V3_REGISTRATION_REGION_MANAGER_REQUIRED");

      const 报备 = await 创建渠道范围测试报备(
        pool,
        批次,
        `${批次}-渠道越权客户`,
        甲区域渠道,
        渠道员工,
        甲区域编号,
      );
      const 其他渠道商机 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .send({
          registrationId: 报备.id,
          name: `${批次}-渠道越权商机`,
          assignedRegionManagerUserId: 甲区域区管.id,
          partnerId: 乙区域渠道.id,
        })
        .expect(403);
      expect(其他渠道商机.body.error?.code).toBe("V3_OPPORTUNITY_PARTNER_ASSIGNMENT_FORBIDDEN");

      const 无区管商机 = await 创建渠道范围测试商机(
        pool,
        批次,
        `${批次}-无区管客户`,
        `${批次}-无区管商机`,
        甲区域渠道,
        渠道员工,
        甲区域编号,
      );
      const 产品列表 = await request(app).get("/api/products?pageSize=1").expect(200);
      const 产品编号 = 产品列表.body.data.数据[0]?.id;
      const 报价 = await request(app)
        .post("/api/quotes")
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .send({
          opportunityId: 无区管商机.id,
          endpoints: 100,
          productIds: 产品编号 ? [产品编号] : [],
        })
        .expect(200);
      const 转单 = await request(app)
        .post("/api/orders")
        .set("Authorization", 签发测试V2令牌(渠道员工.username))
        .send({ quoteId: 报价.body.data.id })
        .expect(409);
      expect(转单.body.error?.code).toBe("V3_ORDER_REGION_MANAGER_MISSING");
    } finally {
      await pool.end();
    }
  }, 30000);

  it("创建和调整商机时校验一级二级渠道、跟进员工并写齐审计", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `OPPORTUNITY-CHANNEL-${Date.now()}`;
    try {
      await 准备渠道范围测试角色(pool);
      const 甲区域编号 = await 准备渠道范围测试区域(pool, `${批次}-甲`);
      const 乙区域编号 = await 准备渠道范围测试区域(pool, `${批次}-乙`);
      const 一级渠道 = await 创建渠道范围测试渠道(pool, 批次, "一级", 甲区域编号, "primary");
      const 二级渠道 = await 创建渠道范围测试渠道(pool, 批次, "二级", 甲区域编号, "secondary");
      const 未绑定二级 = await 创建渠道范围测试渠道(
        pool,
        批次,
        "未绑定二级",
        甲区域编号,
        "secondary",
      );
      const 乙区域一级 = await 创建渠道范围测试渠道(
        pool,
        批次,
        "乙区域一级",
        乙区域编号,
        "primary",
      );
      await pool.query(
        `
        INSERT INTO channel.partner_relations (parent_partner_id, child_partner_id, relation_code)
        VALUES ($1::uuid, $2::uuid, 'primary_secondary')
        ON CONFLICT DO NOTHING
        `,
        [一级渠道.id, 二级渠道.id],
      );

      const 区管甲 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_a",
        "甲区管",
        "region_manager",
        "region",
        甲区域编号,
      );
      const 区管甲二 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_a2",
        "甲区管二",
        "region_manager",
        "region",
        甲区域编号,
      );
      const 二级员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "secondary_staff",
        "二级跟进员工",
        "staff",
        "self",
        甲区域编号,
      );
      const 一级员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "primary_staff",
        "一级跟进员工",
        "staff",
        "self",
        甲区域编号,
      );
      const 其他渠道员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "other_channel_staff",
        "其他渠道员工",
        "staff",
        "self",
        甲区域编号,
      );
      const 超级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "superadmin",
        "商机渠道超级管理员",
        "superadmin",
        "all",
        甲区域编号,
      );
      await 绑定渠道范围测试成员(pool, 二级渠道.id, 二级员工.id, "staff");
      await 绑定渠道范围测试成员(pool, 一级渠道.id, 一级员工.id, "staff");
      await 绑定渠道范围测试成员(pool, 未绑定二级.id, 其他渠道员工.id, "staff");

      const 报备 = await 创建渠道范围测试报备(
        pool,
        批次,
        `${批次}-渠道指派客户`,
        二级渠道,
        二级员工,
        甲区域编号,
      );

      const 创建商机 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          registrationId: 报备.id,
          name: `${批次}-渠道指派商机`,
          amount: 32000,
          assignedRegionManagerUserId: 区管甲.id,
          primaryPartnerId: 一级渠道.id,
          secondaryPartnerId: 二级渠道.id,
          ownerUserId: 二级员工.id,
        })
        .expect(200);
      const 商机编号 = 创建商机.body.data.id as string;
      expect(创建商机.body.data.原始数据).toMatchObject({
        primaryPartnerId: 一级渠道.id,
        primaryPartnerName: 一级渠道.partner_name,
        secondaryPartnerId: 二级渠道.id,
        secondaryPartnerName: 二级渠道.partner_name,
        assignedRegionManagerUserId: 区管甲.id,
        ownerUserId: 二级员工.id,
      });

      const 错误层级关系 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          registrationId: 报备.id,
          name: `${批次}-错误层级商机`,
          assignedRegionManagerUserId: 区管甲.id,
          primaryPartnerId: 一级渠道.id,
          secondaryPartnerId: 未绑定二级.id,
        })
        .expect(400);
      expect(错误层级关系.body.error?.code).toBe("V3_OPPORTUNITY_PARTNER_RELATION_INVALID");

      const 跨区域渠道 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          registrationId: 报备.id,
          name: `${批次}-跨区域渠道商机`,
          assignedRegionManagerUserId: 区管甲.id,
          primaryPartnerId: 乙区域一级.id,
        })
        .expect(400);
      expect(跨区域渠道.body.error?.code).toBe("V3_OPPORTUNITY_PARTNER_REGION_MISMATCH");

      const 错误员工归属 = await request(app)
        .post("/api/opportunities")
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          registrationId: 报备.id,
          name: `${批次}-错误员工商机`,
          assignedRegionManagerUserId: 区管甲.id,
          primaryPartnerId: 一级渠道.id,
          secondaryPartnerId: 二级渠道.id,
          ownerUserId: 其他渠道员工.id,
        })
        .expect(400);
      expect(错误员工归属.body.error?.code).toBe("V3_BUSINESS_STAFF_PARTNER_MISMATCH");

      const 渠道员工改区管 = await request(app)
        .put(`/api/opportunities/${商机编号}`)
        .set("Authorization", 签发测试V2令牌(二级员工.username))
        .send({
          assignedRegionManagerUserId: 区管甲二.id,
          changeReason: "订单创建前渠道员工维护本区域区管销售",
        })
        .expect(200);
      expect(渠道员工改区管.body.data.原始数据).toMatchObject({
        assignedRegionManagerUserId: 区管甲二.id,
        assignedRegionManagerName: 区管甲二.display_name,
        ownerUserUuid: 二级员工.id,
        secondaryPartnerId: 二级渠道.id,
      });

      const 调整商机 = await request(app)
        .put(`/api/opportunities/${商机编号}`)
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          name: `${批次}-渠道指派商机-调整`,
          assignedRegionManagerUserId: 区管甲二.id,
          primaryPartnerId: 一级渠道.id,
          ownerUserId: 一级员工.id,
          changeReason: "渠道退回一级并更换区管销售和跟进员工",
        })
        .expect(200);
      expect(调整商机.body.data.原始数据).toMatchObject({
        primaryPartnerId: 一级渠道.id,
        secondaryPartnerId: "",
        assignedRegionManagerUserId: 区管甲二.id,
        ownerUserId: 一级员工.id,
      });

      const 区管变更审计 = await pool.query<{
        before_json: Record<string, unknown>;
        after_json: Record<string, unknown>;
      }>(
        `
        SELECT before_json, after_json
        FROM audit.audit_logs
        WHERE module_code = 'opportunities'
          AND target_id = $1
          AND action_code = 'opportunity.region_manager_changed'
        ORDER BY created_at ASC
        LIMIT 1
        `,
        [商机编号],
      );
      expect(区管变更审计.rows[0]?.before_json).toMatchObject({
        assignedRegionManagerUserId: 区管甲.id,
        assignedRegionManagerName: 区管甲.display_name,
      });
      expect(区管变更审计.rows[0]?.after_json).toMatchObject({
        assignedRegionManagerUserId: 区管甲二.id,
        assignedRegionManagerName: 区管甲二.display_name,
        changeReason: "订单创建前渠道员工维护本区域区管销售",
      });

      const 审计 = await pool.query<{ action_code: string; after_json: Record<string, unknown> }>(
        `
        SELECT action_code, after_json
        FROM audit.audit_logs
        WHERE module_code = 'opportunities'
          AND target_id = $1
          AND action_code IN (
            'opportunity.region_manager_changed',
            'opportunity.channel_changed',
            'opportunity.owner_changed'
          )
        ORDER BY created_at ASC
        `,
        [商机编号],
      );
      expect(审计.rows.map((项) => 项.action_code)).toEqual(
        expect.arrayContaining([
          "opportunity.region_manager_changed",
          "opportunity.channel_changed",
          "opportunity.owner_changed",
        ]),
      );
      expect(
        审计.rows.find((项) => 项.action_code === "opportunity.owner_changed")?.after_json,
      ).toMatchObject({
        ownerUserId: 一级员工.id,
        ownerUserName: 一级员工.display_name,
        changeReason: "渠道退回一级并更换区管销售和跟进员工",
      });
    } finally {
      await pool.end();
    }
  }, 30000);

  it("渠道账号仅在订单创建前维护区管销售，订单后和内部归属字段均被阻断", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `OPPORTUNITY-REGION-LOCK-${Date.now()}`;
    let 测试订单号 = "";
    try {
      await 准备渠道范围测试角色(pool);
      const 甲区域编号 = await 准备渠道范围测试区域(pool, `${批次}-甲`);
      const 乙区域编号 = await 准备渠道范围测试区域(pool, `${批次}-乙`);
      const 区管甲 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_a",
        "甲区管",
        "region_manager",
        "region",
        甲区域编号,
      );
      const 区管甲二 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_a2",
        "甲区管二",
        "region_manager",
        "region",
        甲区域编号,
      );
      const 外区区管 = await 创建渠道范围测试用户(
        pool,
        批次,
        "region_manager_b",
        "外区区管",
        "region_manager",
        "region",
        乙区域编号,
      );
      const 渠道 = await 创建渠道范围测试渠道(pool, 批次, "渠道", 甲区域编号, "primary");
      const 员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "staff",
        "渠道员工",
        "staff",
        "self",
        甲区域编号,
      );
      const 其他员工 = await 创建渠道范围测试用户(
        pool,
        批次,
        "other_staff",
        "其他员工",
        "staff",
        "self",
        甲区域编号,
      );
      const 超级管理员 = await 创建渠道范围测试用户(
        pool,
        批次,
        "super",
        "超级管理员",
        "superadmin",
        "all",
        甲区域编号,
      );
      await 绑定渠道范围测试成员(pool, 渠道.id, 员工.id, "staff");
      await 绑定渠道范围测试成员(pool, 渠道.id, 其他员工.id, "staff");
      const 商机 = await 创建渠道范围测试商机(
        pool,
        批次,
        `${批次}-客户`,
        `${批次}-区管锁定商机`,
        渠道,
        员工,
        甲区域编号,
      );
      await pool.query(
        `
        UPDATE crm.opportunities
        SET assigned_region_manager_user_id = $2::uuid,
            extra_json = extra_json || jsonb_build_object(
              'assignedRegionManagerUserId', $2::text,
              'assignedRegionManagerName', $3::text
            )
        WHERE id = $1::uuid
        `,
        [商机.id, 区管甲.id, 区管甲.display_name],
      );

      const 跨区区管 = await request(app)
        .put(`/api/opportunities/${商机.id}`)
        .set("Authorization", 签发测试V2令牌(员工.username))
        .send({
          assignedRegionManagerUserId: 外区区管.id,
          changeReason: "渠道员工尝试选择外区区管",
        })
        .expect(400);
      expect(跨区区管.body.error?.code).toBe("V3_OPPORTUNITY_REGION_MANAGER_INVALID");

      const 订单前维护 = await request(app)
        .put(`/api/opportunities/${商机.id}`)
        .set("Authorization", 签发测试V2令牌(员工.username))
        .send({
          assignedRegionManagerUserId: 区管甲二.id,
          changeReason: "订单创建前渠道维护区管销售",
        })
        .expect(200);
      expect(订单前维护.body.data.原始数据).toMatchObject({
        assignedRegionManagerUserId: 区管甲二.id,
        ownerUserUuid: 员工.id,
        partnerUuid: 渠道.id,
      });

      const 维护审计 = await pool.query<{ after_json: Record<string, unknown> }>(
        `
        SELECT after_json
        FROM audit.audit_logs
        WHERE module_code = 'opportunities'
          AND target_id = $1
          AND action_code = 'opportunity.region_manager_changed'
        ORDER BY created_at ASC
        LIMIT 1
        `,
        [商机.id],
      );
      expect(维护审计.rows[0]?.after_json).toMatchObject({
        assignedRegionManagerUserId: 区管甲二.id,
        changeReason: "订单创建前渠道维护区管销售",
      });

      const 订单日期 = new Date(Date.now() + 8 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10)
        .replaceAll("-", "");
      const 订单号 = `LS-${员工.username}-${订单日期}-${String(Date.now() % 10000).padStart(4, "0")}`;
      测试订单号 = 订单号;
      await pool.query(
        `
        INSERT INTO crm.orders (
          order_no, customer_id, partner_id, owner_user_id, status_code, total_amount, extra_json
        )
        SELECT $1, o.customer_id, o.partner_id, o.owner_user_id, 'confirmed', 0,
          jsonb_build_object('opportunityUuid', o.id::text)
        FROM crm.opportunities o
        WHERE o.id = $2::uuid
        `,
        [订单号, 商机.id],
      );

      const 订单后修改 = await request(app)
        .put(`/api/opportunities/${商机.id}`)
        .set("Authorization", 签发测试V2令牌(员工.username))
        .send({
          assignedRegionManagerUserId: 区管甲.id,
          changeReason: "订单创建后渠道尝试修改区管销售",
        })
        .expect(403);
      expect(订单后修改.body.error?.code).toBe("V3_OPPORTUNITY_REGION_MANAGER_LOCKED_BY_ORDER");

      const 渠道改员工 = await request(app)
        .put(`/api/opportunities/${商机.id}`)
        .set("Authorization", 签发测试V2令牌(员工.username))
        .send({
          ownerUserId: 其他员工.id,
          changeReason: "渠道尝试调整跟进员工",
        })
        .expect(403);
      expect(渠道改员工.body.error?.code).toBe("V3_OPPORTUNITY_CHANNEL_ASSIGNMENT_FORBIDDEN");

      const 超管订单后调整 = await request(app)
        .put(`/api/opportunities/${商机.id}`)
        .set("Authorization", 签发测试V2令牌(超级管理员.username))
        .send({
          assignedRegionManagerUserId: 区管甲.id,
          changeReason: "订单创建后由超级管理员调整区管销售",
        })
        .expect(200);
      expect(超管订单后调整.body.data.原始数据.assignedRegionManagerUserId).toBe(区管甲.id);
      expect(超管订单后调整.body.data.原始数据.ownerUserUuid).toBe(员工.id);
    } finally {
      if (测试订单号) {
        await pool.query("DELETE FROM crm.orders WHERE order_no = $1", [测试订单号]);
      }
      await pool.end();
    }
  }, 30000);
});

type 渠道范围测试用户 = {
  id: string;
  username: string;
  display_name: string;
};

type 渠道范围测试渠道 = {
  id: string;
  partner_code: string;
  partner_name: string;
};

type 渠道范围测试业务记录 = {
  id: string;
  编号?: string;
};

async function 读取可登录测试用户(): Promise<{ username: string }> {
  const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
  try {
    const result = await pool.query<{ username: string }>(
      `
      SELECT u.username::text AS username
      FROM iam.users u
      JOIN iam.password_credentials pc ON pc.user_id = u.id
      WHERE u.status_code = 'active'
        AND pc.algorithm = 'scrypt'
        AND u.username::text IN ('liulonghai', 'admin')
      ORDER BY
        CASE WHEN u.username::text = 'liulonghai' THEN 0 ELSE 1 END,
        u.created_at DESC
      LIMIT 1
      `,
    );
    const username = result.rows[0]?.username;
    if (!username) throw new Error("测试库缺少可登录账号。");
    return { username };
  } finally {
    await pool.end();
  }
}

async function 准备渠道范围测试数据(pool: Pool, 批次: string) {
  const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
  const 其他区域编号 = await 准备渠道范围测试区域(pool, `${批次}-外区`);
  await 准备渠道范围测试角色(pool);

  const 渠道一 = await 创建渠道范围测试渠道(pool, 批次, "一", 区域编号);
  const 渠道二 = await 创建渠道范围测试渠道(pool, 批次, "二", 区域编号);
  const 其他区域渠道 = await 创建渠道范围测试渠道(pool, 批次, "外区", 其他区域编号);
  const 超级管理员 = await 创建渠道范围测试用户(
    pool,
    批次,
    "super",
    "超级管理员",
    "superadmin",
    "all",
    区域编号,
  );
  const 区域管理员 = await 创建渠道范围测试用户(
    pool,
    批次,
    "region_admin",
    "区域管理员",
    "region_manager",
    "region",
    区域编号,
  );
  const 企业管理员 = await 创建渠道范围测试用户(
    pool,
    批次,
    "partner_admin",
    "企业管理员",
    "partner_admin",
    "partner",
    区域编号,
  );
  const 企业管理员仅扩展 = await 创建渠道范围测试用户(
    pool,
    批次,
    "partner_admin_extra",
    "扩展绑定企业管理员",
    "partner_admin",
    "partner",
    区域编号,
  );
  const 员工一 = await 创建渠道范围测试用户(
    pool,
    批次,
    "staff1",
    "员工一",
    "staff",
    "self",
    区域编号,
  );
  const 员工二 = await 创建渠道范围测试用户(
    pool,
    批次,
    "staff2",
    "员工二",
    "staff",
    "self",
    区域编号,
  );
  const 其他渠道员工 = await 创建渠道范围测试用户(
    pool,
    批次,
    "other_staff",
    "其他渠道员工",
    "staff",
    "self",
    区域编号,
  );
  const 其他区域员工 = await 创建渠道范围测试用户(
    pool,
    批次,
    "outside_region_staff",
    "外区员工",
    "staff",
    "self",
    其他区域编号,
  );

  await 绑定渠道范围测试成员(pool, 渠道一.id, 企业管理员.id, "partner_admin");
  await 绑定渠道范围测试成员(pool, 渠道一.id, 员工一.id, "staff");
  await 绑定渠道范围测试成员(pool, 渠道一.id, 员工二.id, "staff");
  await 绑定渠道范围测试成员(pool, 渠道二.id, 其他渠道员工.id, "staff");
  await 绑定渠道范围测试成员(pool, 其他区域渠道.id, 其他区域员工.id, "staff");
  await 写入渠道范围测试用户扩展绑定(pool, 企业管理员仅扩展.id, 渠道一);

  const 员工本人报备 = await 创建渠道范围测试报备(
    pool,
    批次,
    `${批次}-员工本人客户`,
    渠道一,
    员工一,
    区域编号,
  );
  await 创建渠道范围测试报备(pool, 批次, `${批次}-同企业其他员工客户`, 渠道一, 员工二, 区域编号);
  const 其他渠道报备 = await 创建渠道范围测试报备(
    pool,
    批次,
    `${批次}-其他渠道客户`,
    渠道二,
    其他渠道员工,
    区域编号,
  );
  const 其他渠道商机 = await 创建渠道范围测试商机(
    pool,
    批次,
    `${批次}-其他渠道商机客户`,
    `${批次}-其他渠道商机`,
    渠道二,
    其他渠道员工,
    区域编号,
  );
  const 员工本人商机 = await 创建渠道范围测试商机(
    pool,
    批次,
    `${批次}-员工本人商机客户`,
    `${批次}-员工本人商机`,
    渠道一,
    员工一,
    区域编号,
  );
  const 报价订单 = await 创建渠道范围测试报价和订单(
    pool,
    批次,
    `${批次}-员工本人报价订单客户`,
    渠道一,
    员工一,
  );
  const 其他区域报价订单 = await 创建渠道范围测试报价和订单(
    pool,
    批次,
    `${批次}-其他区域报价订单客户`,
    其他区域渠道,
    其他区域员工,
    "其他区域",
  );

  return {
    渠道一,
    渠道二,
    其他区域渠道,
    超级管理员,
    区域管理员,
    企业管理员,
    企业管理员仅扩展,
    员工一,
    其他渠道员工,
    其他区域员工,
    员工本人报备,
    其他渠道报备,
    其他渠道商机,
    员工本人商机: { ...员工本人商机, 编号: `${批次}-员工本人商机` },
    报价: 报价订单.报价,
    订单: 报价订单.订单,
    其他区域报价: 其他区域报价订单.报价,
    其他区域订单: 其他区域报价订单.订单,
  };
}

async function 准备商机区管(
  pool: Pool,
  批次: string,
): Promise<{ 区域编号: string; 区域名称: string; 区管: 渠道范围测试用户 }> {
  await 准备渠道范围测试角色(pool);
  const 区域编号 = await 准备渠道范围测试区域(pool, 批次);
  const 区管 = await 创建渠道范围测试用户(
    pool,
    批次,
    "opportunity_region_manager",
    "商机区管销售",
    "region_manager",
    "region",
    区域编号,
  );
  return { 区域编号, 区域名称: `${批次}-测试区域`, 区管 };
}

async function 写入渠道范围测试用户扩展绑定(
  pool: Pool,
  用户编号: string,
  渠道: 渠道范围测试渠道,
): Promise<void> {
  await pool.query(
    `
    UPDATE iam.users
    SET extra_json = extra_json || $2::jsonb,
        updated_at = now()
    WHERE id = $1::uuid
    `,
    [
      用户编号,
      JSON.stringify({
        partnerId: 渠道.partner_code,
        partnerName: 渠道.partner_name,
      }),
    ],
  );
}

async function 准备渠道范围测试区域(pool: Pool, 批次: string): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `
    INSERT INTO org.regions (region_code, region_name, region_level, status_code)
    VALUES ($1, $2, 'region', 'active')
    ON CONFLICT (region_code) DO UPDATE
    SET region_name = EXCLUDED.region_name,
        status_code = EXCLUDED.status_code
    RETURNING id::text AS id
    `,
    [`RG-${批次}`, `${批次}-测试区域`],
  );
  const row = result.rows[0];
  if (!row) throw new Error("准备渠道范围测试区域失败。");
  return row.id;
}

async function 准备渠道范围测试角色(pool: Pool): Promise<void> {
  await pool.query(
    `
    INSERT INTO iam.roles (role_code, role_name, status_code)
    VALUES
      ('superadmin', '超级管理员', 'active'),
      ('region_manager', '区域管理员', 'active'),
      ('partner_admin', '渠道管理员', 'active'),
      ('staff', '销售代表', 'active')
    ON CONFLICT (role_code) DO UPDATE
    SET role_name = EXCLUDED.role_name,
        status_code = EXCLUDED.status_code
    `,
  );
}

async function 创建渠道范围测试渠道(
  pool: Pool,
  批次: string,
  序号: string,
  区域编号: string,
  层级: "primary" | "secondary" | "none" = "primary",
): Promise<渠道范围测试渠道> {
  const 渠道编码 = `${批次}-PARTNER-${序号}`;
  const 渠道名称 = `${批次}-渠道商${序号}`;
  const result = await pool.query<渠道范围测试渠道>(
    `
    INSERT INTO channel.partners (
      v2_source_id, partner_code, partner_name, normalized_name, partner_level_code,
      region_id, status_code, extra_json
    )
    VALUES ($1, $1, $2, $3, $5, $4::uuid, 'active', $6::jsonb)
    ON CONFLICT (partner_code) DO UPDATE
    SET partner_name = EXCLUDED.partner_name,
        normalized_name = EXCLUDED.normalized_name,
        region_id = EXCLUDED.region_id,
        status_code = EXCLUDED.status_code,
        extra_json = channel.partners.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    RETURNING id::text AS id, partner_code, partner_name
    `,
    [
      渠道编码,
      渠道名称,
      归一化渠道范围测试名称(渠道名称),
      区域编号,
      层级,
      JSON.stringify({ id: 渠道编码, partnerId: 渠道编码, name: 渠道名称, partnerName: 渠道名称 }),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("创建渠道范围测试渠道失败。");
  return row;
}

async function 创建渠道范围测试用户(
  pool: Pool,
  批次: string,
  后缀: string,
  显示名后缀: string,
  角色编码: string,
  数据范围编码: string,
  区域编号: string,
): Promise<渠道范围测试用户> {
  const username = `${批次.toLowerCase()}_${后缀}`;
  const displayName = `${批次}-${显示名后缀}`;
  const result = await pool.query<渠道范围测试用户>(
    `
    INSERT INTO iam.users (v2_source_id, username, display_name, status_code, region_id, extra_json)
    VALUES ($1, $2::citext, $3, 'active', $4::uuid, $5::jsonb)
    ON CONFLICT (username) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        status_code = EXCLUDED.status_code,
        region_id = EXCLUDED.region_id,
        extra_json = iam.users.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    RETURNING id::text AS id, username::text AS username, display_name
    `,
    [
      username,
      username,
      displayName,
      区域编号,
      JSON.stringify({ id: username, userId: username, role: 角色编码, name: displayName }),
    ],
  );
  const 用户 = result.rows[0];
  if (!用户) throw new Error("创建渠道范围测试用户失败。");
  await pool.query(
    `
    INSERT INTO iam.password_credentials (
      user_id, password_hash, algorithm, must_change_password, changed_at
    )
    VALUES ($1::uuid, $2, 'scrypt', false, now())
    ON CONFLICT (user_id) DO UPDATE
    SET password_hash = EXCLUDED.password_hash,
        algorithm = EXCLUDED.algorithm,
        must_change_password = EXCLUDED.must_change_password,
        changed_at = EXCLUDED.changed_at
    `,
    [用户.id, 创建密码散列("LrCRM@2026!")],
  );
  await pool.query(
    `
    INSERT INTO iam.user_roles (user_id, role_id)
    SELECT $1::uuid, id
    FROM iam.roles
    WHERE role_code = $2
    ON CONFLICT DO NOTHING
    `,
    [用户.id, 角色编码],
  );
  await pool.query(
    `
    INSERT INTO org.staff_profiles (user_id, employee_no, title, data_scope_code, extra_json)
    VALUES ($1::uuid, $2, $3, $4, $5::jsonb)
    ON CONFLICT (user_id) DO UPDATE
    SET title = EXCLUDED.title,
        data_scope_code = EXCLUDED.data_scope_code,
        extra_json = org.staff_profiles.extra_json || EXCLUDED.extra_json
    `,
    [
      用户.id,
      username,
      显示名后缀,
      数据范围编码,
      JSON.stringify({ role: 角色编码, dataScopeCode: 数据范围编码 }),
    ],
  );
  return 用户;
}

async function 绑定渠道范围测试成员(
  pool: Pool,
  渠道编号: string,
  用户编号: string,
  成员角色编码: "partner_admin" | "staff",
): Promise<void> {
  await pool.query(
    `
    INSERT INTO channel.partner_members (partner_id, user_id, member_role_code, status_code)
    VALUES ($1::uuid, $2::uuid, $3, 'active')
    ON CONFLICT (partner_id, user_id) DO UPDATE
    SET member_role_code = EXCLUDED.member_role_code,
        status_code = EXCLUDED.status_code,
        ended_at = NULL
    `,
    [渠道编号, 用户编号, 成员角色编码],
  );
}

async function 创建渠道范围测试报备(
  pool: Pool,
  批次: string,
  客户名称: string,
  渠道: 渠道范围测试渠道,
  员工: 渠道范围测试用户,
  区域编号: string,
): Promise<渠道范围测试业务记录> {
  const 客户编号 = await 创建渠道范围测试客户(pool, 客户名称, 员工.id, 渠道.id);
  const 报备编号 = `${批次}-REG-${客户名称.replace(批次, "").replace(/[^0-9A-Za-z\u4e00-\u9fa5]/g, "")}`;
  const result = await pool.query<渠道范围测试业务记录>(
    `
    INSERT INTO crm.registrations (
      registration_no, customer_id, partner_id, owner_user_id, region_id, status_code,
      submitted_at, approved_at, extra_json
    )
    VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'approved', now(), now(), $6::jsonb)
    ON CONFLICT (registration_no) DO UPDATE
    SET customer_id = EXCLUDED.customer_id,
        partner_id = EXCLUDED.partner_id,
        owner_user_id = EXCLUDED.owner_user_id,
        region_id = EXCLUDED.region_id,
        status_code = EXCLUDED.status_code,
        extra_json = crm.registrations.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    RETURNING id::text AS id
    `,
    [
      报备编号,
      客户编号,
      渠道.id,
      员工.id,
      区域编号,
      JSON.stringify({
        id: 报备编号,
        customer: 客户名称,
        customerName: 客户名称,
        partnerId: 渠道.partner_code,
        assignedPartnerId: 渠道.partner_code,
        partnerName: 渠道.partner_name,
        assignedStaffId: 员工.username,
        assignedStaffName: 员工.display_name,
        region: `${批次}-测试区域`,
      }),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("创建渠道范围测试报备失败。");
  return row;
}

async function 创建渠道范围测试商机(
  pool: Pool,
  批次: string,
  客户名称: string,
  商机名称: string,
  渠道: 渠道范围测试渠道,
  员工: 渠道范围测试用户,
  区域编号: string,
): Promise<渠道范围测试业务记录> {
  const 报备 = await 创建渠道范围测试报备(pool, 批次, 客户名称, 渠道, 员工, 区域编号);
  const 客户编号 = await 创建渠道范围测试客户(pool, 客户名称, 员工.id, 渠道.id);
  const 商机编号 = await 生成测试业务编号(pool, "opportunity");
  const result = await pool.query<渠道范围测试业务记录>(
    `
    INSERT INTO crm.opportunities (
      opportunity_no, customer_id, registration_id, partner_id, owner_user_id, region_id,
      stage_code, raw_stage_name, status_code, expected_amount, extra_json
    )
    VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, 'registered', 'registered', 'active', 1000, $7::jsonb)
    ON CONFLICT (opportunity_no) DO UPDATE
    SET customer_id = EXCLUDED.customer_id,
        registration_id = EXCLUDED.registration_id,
        partner_id = EXCLUDED.partner_id,
        owner_user_id = EXCLUDED.owner_user_id,
        region_id = EXCLUDED.region_id,
        stage_code = EXCLUDED.stage_code,
        raw_stage_name = EXCLUDED.raw_stage_name,
        status_code = EXCLUDED.status_code,
        expected_amount = EXCLUDED.expected_amount,
        extra_json = crm.opportunities.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    RETURNING id::text AS id
    `,
    [
      商机编号,
      客户编号,
      报备.id,
      渠道.id,
      员工.id,
      区域编号,
      JSON.stringify({
        id: 商机编号,
        name: 商机名称,
        customer: 客户名称,
        customerName: 客户名称,
        partnerId: 渠道.partner_code,
        assignedPartnerId: 渠道.partner_code,
        partnerName: 渠道.partner_name,
        assignedStaffId: 员工.username,
        assignedStaffName: 员工.display_name,
        stage: "registered",
        region: `${批次}-测试区域`,
        amount: 1000,
      }),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("创建渠道范围测试商机失败。");
  return row;
}

async function 创建渠道范围测试报价和订单(
  pool: Pool,
  批次: string,
  客户名称: string,
  渠道: 渠道范围测试渠道,
  员工: 渠道范围测试用户,
  _区域名称 = "",
): Promise<{ 报价: 渠道范围测试业务记录; 订单: 渠道范围测试业务记录 }> {
  const 客户编号 = await 创建渠道范围测试客户(pool, 客户名称, 员工.id, 渠道.id);
  const 报价编号 = await 生成测试业务编号(pool, "quote", 员工.username);
  const 报价结果 = await pool.query<渠道范围测试业务记录>(
    `
    INSERT INTO crm.quotes (
      quote_no, customer_id, partner_id, owner_user_id, status_code,
      total_amount, discount_amount, extra_json
    )
    VALUES ($1, $2::uuid, $3::uuid, $4::uuid, 'approved', 12000, 0, $5::jsonb)
    ON CONFLICT (quote_no) DO UPDATE
    SET customer_id = EXCLUDED.customer_id,
        partner_id = EXCLUDED.partner_id,
        owner_user_id = EXCLUDED.owner_user_id,
        status_code = EXCLUDED.status_code,
        total_amount = EXCLUDED.total_amount,
        extra_json = crm.quotes.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    RETURNING id::text AS id
    `,
    [
      报价编号,
      客户编号,
      渠道.id,
      员工.id,
      JSON.stringify({
        id: 报价编号,
        customer: 客户名称,
        customerName: 客户名称,
        partnerId: 渠道.partner_code,
        assignedPartnerId: 渠道.partner_code,
        partnerName: 渠道.partner_name,
        assignedStaffId: 员工.username,
        assignedStaffName: 员工.display_name,
        total: 12000,
      }),
    ],
  );
  const 报价行 = 报价结果.rows[0];
  const 报价 = 报价行 ? { ...报价行, 编号: 报价编号 } : undefined;
  if (!报价) throw new Error("创建渠道范围测试报价失败。");

  await pool.query(
    `
    INSERT INTO crm.quote_items (
      quote_id, product_ref_type, item_name, quantity, unit_price, line_amount, sort_order
    )
    VALUES ($1::uuid, 'manual', '终端防护', 1, 12000, 12000, 0)
    `,
    [报价.id],
  );

  const 订单编号 = await 生成测试业务编号(pool, "order", 员工.username);
  const 订单结果 = await pool.query<渠道范围测试业务记录>(
    `
    INSERT INTO crm.orders (
      order_no, quote_id, customer_id, partner_id, owner_user_id,
      status_code, total_amount, extra_json
    )
    VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'confirmed', 12000, $6::jsonb)
    ON CONFLICT (order_no) DO UPDATE
    SET quote_id = EXCLUDED.quote_id,
        customer_id = EXCLUDED.customer_id,
        partner_id = EXCLUDED.partner_id,
        owner_user_id = EXCLUDED.owner_user_id,
        status_code = EXCLUDED.status_code,
        total_amount = EXCLUDED.total_amount,
        extra_json = crm.orders.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    RETURNING id::text AS id
    `,
    [
      订单编号,
      报价.id,
      客户编号,
      渠道.id,
      员工.id,
      JSON.stringify({
        id: 订单编号,
        customer: 客户名称,
        customerName: 客户名称,
        quoteId: 报价.id,
        partnerId: 渠道.partner_code,
        assignedPartnerId: 渠道.partner_code,
        partnerName: 渠道.partner_name,
        assignedStaffId: 员工.username,
        assignedStaffName: 员工.display_name,
        total: 12000,
      }),
    ],
  );
  const 订单行 = 订单结果.rows[0];
  const 订单 = 订单行 ? { ...订单行, 编号: 订单编号 } : undefined;
  if (!订单) throw new Error("创建渠道范围测试订单失败。");
  await pool.query(
    `
    INSERT INTO crm.order_items (order_id, quote_item_id, item_name, quantity, unit_price, line_amount)
    SELECT $1::uuid, id, item_name, quantity, unit_price, line_amount
    FROM crm.quote_items
    WHERE quote_id = $2::uuid
    `,
    [订单.id, 报价.id],
  );
  return { 报价, 订单 };
}

async function 创建渠道范围测试订单审批待办(
  pool: Pool,
  批次: string,
  订单: 渠道范围测试业务记录,
  渠道: 渠道范围测试渠道,
  员工: 渠道范围测试用户,
): Promise<void> {
  await pool.query(
    `
    UPDATE crm.orders
    SET status_code = 'primary_confirmed',
        extra_json = extra_json || '{"status":"primary_confirmed"}'::jsonb,
        updated_at = now()
    WHERE id = $1::uuid
    `,
    [订单.id],
  );
  await pool.query(
    `
    INSERT INTO ops.approvals (
      v2_source_id, approval_type_code, target_type, target_id,
      applicant_user_id, applicant_partner_id, status_code, extra_json
    )
    VALUES ($1, 'order', 'order', $2::uuid, $3::uuid, $4::uuid, 'pending', $5::jsonb)
    ON CONFLICT (v2_source_id) DO UPDATE
    SET target_id = EXCLUDED.target_id,
        applicant_user_id = EXCLUDED.applicant_user_id,
        applicant_partner_id = EXCLUDED.applicant_partner_id,
        status_code = EXCLUDED.status_code,
        extra_json = ops.approvals.extra_json || EXCLUDED.extra_json,
        updated_at = now()
    `,
    [
      `${批次}-APPROVAL-${订单.编号}`,
      订单.id,
      员工.id,
      渠道.id,
      JSON.stringify({
        step: "region_confirm",
        stepName: "区管确认",
        targetName: 订单.编号,
        customerName: 订单.编号,
        targetPartnerName: 渠道.partner_name,
        status: "pending",
      }),
    ],
  );
}

async function 创建渠道范围测试客户(
  pool: Pool,
  客户名称: string,
  用户编号: string,
  渠道编号: string,
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `
    INSERT INTO crm.customers (
      customer_name, normalized_name, owner_user_id, owner_partner_id, status_code, extra_json
    )
    VALUES ($1, $2, $3::uuid, $4::uuid, 'active', $5::jsonb)
    ON CONFLICT (normalized_name) WHERE status_code <> 'merged' AND deleted_at IS NULL
    DO UPDATE SET
      customer_name = EXCLUDED.customer_name,
      owner_user_id = EXCLUDED.owner_user_id,
      owner_partner_id = EXCLUDED.owner_partner_id,
      extra_json = crm.customers.extra_json || EXCLUDED.extra_json,
      updated_at = now()
    RETURNING id::text AS id
    `,
    [
      客户名称,
      归一化渠道范围测试名称(客户名称),
      用户编号,
      渠道编号,
      JSON.stringify({ customer: 客户名称, customerName: 客户名称 }),
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("创建渠道范围测试客户失败。");
  return row.id;
}

function 归一化渠道范围测试名称(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "");
}

function 签发测试V2令牌(username: string): string {
  return `Bearer v2.${Buffer.from(username, "utf8").toString("base64url")}.test`;
}

async function 插入既往客户搜索样本(pool: Pool, 客户名称: string): Promise<void> {
  await pool.query(
    `
    INSERT INTO crm.customers (customer_name, normalized_name, credit_code, status_code, extra_json)
    VALUES ($1, $2, $3, 'active', $4::jsonb)
    ON CONFLICT (normalized_name) WHERE status_code <> 'merged' AND deleted_at IS NULL
    DO UPDATE SET
      customer_name = EXCLUDED.customer_name,
      credit_code = EXCLUDED.credit_code,
      extra_json = crm.customers.extra_json || EXCLUDED.extra_json,
      updated_at = now()
    `,
    [
      客户名称,
      归一化渠道范围测试名称(客户名称),
      "91310000KB003KNOWN",
      JSON.stringify({
        knownCustomer: true,
        customer: 客户名称,
        customerName: 客户名称,
        creditCode: "91310000KB003KNOWN",
        legalPerson: "既往客户法人",
        address: "深圳市南山区既往客户园区",
        companyStatus: "在营",
        industry: "金融",
        city: "深圳市",
      }),
    ],
  );
}
