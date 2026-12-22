import { randomUUID } from "node:crypto";

import { 创建测试环境变量 } from "@lianruan/testing";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { 开放商机联动 } from "../src/business-store.js";
import { 创建应用 } from "../src/index.js";
import { 执行审计维护删除 } from "./审计维护清理.js";

interface 测试开放记录 {
  id: string;
  编号: string;
  类型: string;
  标题: string;
  客户名称: string;
  渠道名称: string;
  负责人: string;
  区域: string;
  状态: string;
  状态名称: string;
  金额: number;
  创建时间: string;
  更新时间: string;
  原始数据: Record<string, unknown>;
  商机联动?: 开放商机联动;
}

interface 测试列表结果 {
  数据: 测试开放记录[];
  分页: { 页码: number; 每页: number; 总数: number };
}

interface 测试客户端 {
  id: string;
  authorization: string;
}

const 测试环境变量 = 创建测试环境变量();
if (!测试环境变量.DATABASE_URL) {
  throw new Error("商机 OpenAPI 集成测试必须配置 PostgreSQL DATABASE_URL。");
}

type 测试应用 = ReturnType<typeof 创建应用>;

describe("商机 OpenAPI 只读联动", () => {
  const 批次 = `OPENAPI-OPP-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const 区域甲编号 = randomUUID();
  const 区域乙编号 = randomUUID();
  const 客户甲编号 = randomUUID();
  const 客户丁编号 = randomUUID();
  const 渠道编号 = randomUUID();
  const 报备编号 = randomUUID();
  const 商机甲编号 = randomUUID();
  const 商机乙编号 = randomUUID();
  const 商机丙编号 = randomUUID();
  const 商机丁编号 = randomUUID();
  const 报价编号 = randomUUID();
  const 订单编号 = randomUUID();
  const 范围用户编号 = randomUUID();
  const 范围角色编号 = randomUUID();
  const 业务编号 = {
    甲: `${批次}-A`,
    乙: `${批次}-B`,
    丙: `${批次}-C`,
    丁: `${批次}-D`,
  };
  const 历史编号 = {
    甲: `${批次}-V2-A`,
    乙: `${批次}-V2-B`,
    丙: `${批次}-V2-C`,
    丁: `${批次}-V2-D`,
  };
  const 报备业务编号 = `${批次}-REG`;
  const 报价业务编号 = `${批次}-QUOTE`;
  const 订单业务编号 = `${批次}-ORDER`;
  const 客户名称 = {
    甲: `${批次}-客户甲`,
    丁: `${批次}-客户丁`,
  };
  const 联系人信息 = {
    联系人: "张经理",
    职务: "信息化负责人",
    电话: "13800138000",
    邮箱: "zhang.manager@example.com",
    地址: "上海市浦东新区测试路 100 号",
  };
  const 客户端编号: string[] = [];
  let app: 测试应用;
  let pool: Pool;
  let 超级管理员编号 = "";
  let 超级管理员姓名 = "";
  let 超级管理员外部编号 = "";
  let 主客户端: 测试客户端;
  let 报备授权客户端: 测试客户端;
  let 范围客户端: 测试客户端;

  beforeAll(async () => {
    app = 创建应用({ env: 测试环境变量 });
    pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });

    const 超级管理员 = await pool.query<{
      id: string;
      display_name: string;
      v2_source_id: string | null;
    }>(
      `
      SELECT u.id::text AS id, u.display_name, u.v2_source_id
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles r ON r.id = ur.role_id
      WHERE u.status_code = 'active' AND r.role_code = 'superadmin'
      ORDER BY u.username
      LIMIT 1
      `,
    );
    const 管理员 = 超级管理员.rows[0];
    if (!管理员) throw new Error("未找到可用于商机 OpenAPI 验收的超级管理员。");
    超级管理员编号 = 管理员.id;
    超级管理员姓名 = 管理员.display_name;
    超级管理员外部编号 = 管理员.v2_source_id || 管理员.id;

    await pool.query(
      `
      INSERT INTO org.regions (id, region_code, region_name, region_level, status_code)
      VALUES
        ($1::uuid, $2, $3, 'region', 'active'),
        ($4::uuid, $5, $6, 'region', 'active')
      `,
      [
        区域甲编号,
        `${批次}-REGION-A`,
        `${批次}-区域甲`,
        区域乙编号,
        `${批次}-REGION-B`,
        `${批次}-区域乙`,
      ],
    );
    await pool.query(
      `
      INSERT INTO channel.partners (
        id, partner_code, partner_name, normalized_name, partner_level_code,
        region_id, status_code, extra_json
      )
      VALUES ($1::uuid, $2, $3, $4, 'none', $5::uuid, 'active', '{}'::jsonb)
      `,
      [渠道编号, `${批次}-PARTNER`, `${批次}-渠道`, `${批次}-渠道`, 区域甲编号],
    );
    await pool.query(
      `
      INSERT INTO crm.customers (
        id, customer_name, normalized_name, region_id, owner_user_id, status_code, extra_json
      )
      VALUES
        ($1::uuid, $2, $3, $4::uuid, $5::uuid, 'active', $6::jsonb),
        ($7::uuid, $8, $9, $4::uuid, $5::uuid, 'active', '{}'::jsonb)
      `,
      [
        客户甲编号,
        客户名称.甲,
        客户名称.甲.toLowerCase(),
        区域甲编号,
        超级管理员编号,
        JSON.stringify({
          contact: 联系人信息.联系人,
          position: 联系人信息.职务,
          phone: 联系人信息.电话,
          email: 联系人信息.邮箱,
          address: 联系人信息.地址,
        }),
        客户丁编号,
        客户名称.丁,
        客户名称.丁.toLowerCase(),
      ],
    );
    await pool.query(
      `
      INSERT INTO crm.registrations (
        id, registration_no, customer_id, partner_id, owner_user_id, region_id,
        status_code, submitted_at, approved_at, created_at, updated_at, extra_json
      )
      VALUES (
        $1::uuid, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
        'approved', '2025-12-01T00:00:00Z', '2025-12-02T00:00:00Z',
        '2025-12-01T00:00:00Z', '2025-12-02T00:00:00Z', '{}'::jsonb
      )
      `,
      [报备编号, 报备业务编号, 客户甲编号, 渠道编号, 超级管理员编号, 区域甲编号],
    );
    await pool.query(
      `
      INSERT INTO crm.opportunities (
        id, v2_source_id, opportunity_no, customer_id, registration_id, partner_id,
        owner_user_id, region_id, stage_code, raw_stage_name, status_code,
        expected_amount, business_type_code, created_at, updated_at, row_version, extra_json
      )
      VALUES
        ($1::uuid, $2, $3, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::uuid,
         '1%已联系上客户', '1%已联系上客户', 'active', 12345.67, 'maintenance',
         '2025-12-01T08:00:00Z', '2026-01-01T00:00:00Z', 7, $9::jsonb),
        ($10::uuid, $11, $12, $4::uuid, NULL, $6::uuid, $7::uuid, $8::uuid,
         '10%见面并明确需求', '10%见面并明确需求', 'active', 2000, 'product',
         '2025-12-02T08:00:00Z', '2026-01-02T00:00:00Z', 2, $13::jsonb),
        ($14::uuid, $15, $16, $4::uuid, NULL, $6::uuid, $7::uuid, $8::uuid,
         'cancelled', '项目取消', 'cancelled', 3000, 'product',
         '2025-12-03T08:00:00Z', '2026-01-03T00:00:00Z', 3, $17::jsonb),
        ($18::uuid, $19, $20, $21::uuid, NULL, $6::uuid, $7::uuid, $8::uuid,
         '20%有预算', '20%有预算', 'active', 4000, 'product',
         '2025-12-04T08:00:00Z', '2026-01-04T00:00:00Z', 4, $22::jsonb)
      `,
      [
        商机甲编号,
        历史编号.甲,
        业务编号.甲,
        客户甲编号,
        报备编号,
        渠道编号,
        超级管理员编号,
        区域甲编号,
        JSON.stringify({
          name: `${批次}-商机甲`,
          expectedClose: "2026-12-31",
          stage: "1%已联系上客户",
        }),
        商机乙编号,
        历史编号.乙,
        业务编号.乙,
        JSON.stringify({ name: `${批次}-商机乙`, stage: "10%见面并明确需求" }),
        商机丙编号,
        历史编号.丙,
        业务编号.丙,
        JSON.stringify({ name: `${批次}-商机丙`, stage: "cancelled" }),
        商机丁编号,
        历史编号.丁,
        业务编号.丁,
        客户丁编号,
        JSON.stringify({ name: `${批次}-商机丁`, stage: "20%有预算" }),
      ],
    );
    await pool.query(
      `
      INSERT INTO crm.opportunity_followups (
        opportunity_id, followup_at, content, extra_json
      )
      VALUES
        ($1::uuid, '2025-12-30T09:00:00Z', '首次联系客户', '{}'::jsonb),
        ($1::uuid, '2025-12-31T10:30:00Z', '确认项目范围', '{}'::jsonb)
      `,
      [商机甲编号],
    );
    await pool.query(
      `
      INSERT INTO crm.quotes (
        id, quote_no, opportunity_id, customer_id, partner_id, owner_user_id,
        status_code, total_amount, created_at, updated_at, extra_json
      )
      VALUES (
        $1::uuid, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
        'approved', 888, '2026-01-01T01:00:00Z', '2026-01-01T01:00:00Z', '{}'::jsonb
      )
      `,
      [报价编号, 报价业务编号, 商机甲编号, 客户甲编号, 渠道编号, 超级管理员编号],
    );
    await pool.query(
      `
      INSERT INTO crm.orders (
        id, order_no, quote_id, customer_id, partner_id, owner_user_id,
        status_code, total_amount, business_type_code, created_at, updated_at, extra_json
      )
      VALUES (
        $1::uuid, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
        'confirmed', 888, 'product', '2026-01-01T02:00:00Z', '2026-01-01T02:00:00Z', '{}'::jsonb
      )
      `,
      [订单编号, 订单业务编号, 报价编号, 客户甲编号, 渠道编号, 超级管理员编号],
    );
    await pool.query(
      `
      INSERT INTO crm.maintenance_opportunity_product_orders (
        opportunity_id, product_order_id, created_by_user_id
      )
      VALUES ($1::uuid, $2::uuid, $3::uuid)
      `,
      [商机甲编号, 订单编号, 超级管理员编号],
    );

    await pool.query(
      `
      INSERT INTO iam.roles (id, role_code, role_name, status_code)
      VALUES ($1::uuid, $2, $3, 'active')
      `,
      [范围角色编号, `${批次}-SCOPE-ROLE`, `${批次}-范围测试角色`],
    );
    await pool.query(
      `
      INSERT INTO iam.users (
        id, username, display_name, status_code, region_id, extra_json
      )
      VALUES ($1::uuid, $2, $3, 'active', $4::uuid, '{}'::jsonb)
      `,
      [范围用户编号, `${批次}-scope-user`, `${批次}-范围测试用户`, 区域乙编号],
    );
    await pool.query(
      `
      INSERT INTO org.staff_profiles (user_id, data_scope_code, extra_json)
      VALUES ($1::uuid, 'region', '{}'::jsonb)
      `,
      [范围用户编号],
    );
    await pool.query(`INSERT INTO iam.user_roles (user_id, role_id) VALUES ($1::uuid, $2::uuid)`, [
      范围用户编号,
      范围角色编号,
    ]);

    主客户端 = await 创建客户端(`商机只读验收-${批次}`, 超级管理员编号, ["opportunities"]);
    报备授权客户端 = await 创建客户端(`商机未授权验收-${批次}`, 超级管理员编号, ["registrations"]);
    范围客户端 = await 创建客户端(`商机范围验收-${批次}`, 范围用户编号, ["opportunities"]);
  }, 60000);

  afterAll(async () => {
    try {
      if (pool) {
        const 客户端编号参数 = 客户端编号;
        if (客户端编号参数.length) {
          await pool.query(
            `DELETE FROM integration.open_api_access_logs WHERE client_id = ANY($1::uuid[])`,
            [客户端编号参数],
          );
          await 执行审计维护删除(pool, "target_id::text = ANY($1::text[])", [客户端编号参数]);
          await pool.query(`DELETE FROM integration.open_api_clients WHERE id = ANY($1::uuid[])`, [
            客户端编号参数,
          ]);
        }
        await pool.query(
          `DELETE FROM crm.maintenance_opportunity_product_orders WHERE opportunity_id = $1::uuid`,
          [商机甲编号],
        );
        await pool.query(`DELETE FROM crm.orders WHERE id = $1::uuid`, [订单编号]);
        await pool.query(`DELETE FROM crm.quotes WHERE id = $1::uuid`, [报价编号]);
        await pool.query(`DELETE FROM crm.opportunities WHERE id = ANY($1::uuid[])`, [
          [商机甲编号, 商机乙编号, 商机丙编号, 商机丁编号],
        ]);
        await pool.query(`DELETE FROM crm.registrations WHERE id = $1::uuid`, [报备编号]);
        await pool.query(`DELETE FROM crm.customers WHERE id = ANY($1::uuid[])`, [
          [客户甲编号, 客户丁编号],
        ]);
        await pool.query(`DELETE FROM channel.partners WHERE id = $1::uuid`, [渠道编号]);
        await pool.query(`DELETE FROM iam.user_roles WHERE user_id = $1::uuid`, [范围用户编号]);
        await pool.query(`DELETE FROM iam.users WHERE id = $1::uuid`, [范围用户编号]);
        await pool.query(`DELETE FROM iam.roles WHERE id = $1::uuid`, [范围角色编号]);
        await pool.query(`DELETE FROM org.regions WHERE id = ANY($1::uuid[])`, [
          [区域甲编号, 区域乙编号],
        ]);
      }
    } catch (error) {
      console.error("商机 OpenAPI 集成测试清理失败：", error);
    } finally {
      await pool?.end();
    }
  }, 30000);

  async function 创建客户端(
    名称: string,
    绑定用户编号: string,
    资源列表: string[],
  ): Promise<测试客户端> {
    const 创建 = await request(app)
      .post("/api/open-api/clients")
      .send({
        name: 名称,
        boundUserId: 绑定用户编号,
        status: "active",
        ipWhitelist: [],
        allowedResources: 资源列表,
        remark: "商机只读 OpenAPI 自动化验收",
      })
      .expect(200);
    const id = String(创建.body.data.id);
    客户端编号.push(id);
    const 令牌 = await request(app)
      .post("/api/open/v1/auth/token")
      .send({ appKey: 创建.body.data.appKey, appSecret: 创建.body.data.appSecret })
      .expect(200);
    return { id, authorization: `Bearer ${令牌.body.data.accessToken}` };
  }

  function 读取列表(body: { data?: 测试列表结果 }): 测试列表结果 {
    if (!body.data?.数据) throw new Error("OpenAPI 列表响应缺少 data.数据。");
    return body.data;
  }

  it("返回稳定联动字段、完整联系方式并支持全量增量拉取", async () => {
    const 全量 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({ keyword: 批次, page: 1, pageSize: 100 })
      .expect(200);
    const 全量数据 = 读取列表(全量.body);
    expect(全量数据.分页).toEqual({ 页码: 1, 每页: 100, 总数: 4 });
    const 按编号 = new Map(全量数据.数据.map((项) => [项.编号, 项]));
    const 甲 = 按编号.get(业务编号.甲);
    expect(甲).toBeTruthy();
    expect(甲).toMatchObject({
      类型: "商机",
      标题: `${批次}-商机甲`,
      客户名称: 客户名称.甲,
      渠道名称: `${批次}-渠道`,
      负责人: 超级管理员姓名,
      区域: `${批次}-区域甲`,
      状态: "active",
      金额: 12345.67,
      商机联动: {
        商机编号: 业务编号.甲,
        商机名称: `${批次}-商机甲`,
        客户: {
          客户编号: 客户甲编号,
          客户名称: 客户名称.甲,
          联系人: 联系人信息.联系人,
          联系人职务: 联系人信息.职务,
          联系电话: 联系人信息.电话,
          联系邮箱: 联系人信息.邮箱,
          注册地址: 联系人信息.地址,
        },
        渠道: { 渠道编号: `${批次}-PARTNER`, 渠道名称: `${批次}-渠道` },
        负责人: { 负责人编号: 超级管理员外部编号, 负责人姓名: 超级管理员姓名 },
        区域: { 区域编号: 区域甲编号, 区域名称: `${批次}-区域甲` },
        业务类型编码: "maintenance",
        业务类型名称: "维保",
        标准阶段编码: "customer_contact",
        标准阶段名称: "客户建联",
        业务状态: "active",
        业务状态名称: "推进中",
        金额: 12345.67,
        预计签约时间: "2026-12-31",
        报备编号: 报备业务编号,
        最新报价编号: 报价业务编号,
        关联产品订单: [{ 产品订单编号: 订单业务编号, 订单状态: "confirmed", 金额: 888 }],
        跟进次数: 2,
        最近跟进时间: "2025-12-31T10:30:00.000Z",
        创建时间: "2025-12-01T08:00:00.000Z",
        更新时间: "2026-01-01T00:00:00.000Z",
      },
    });
    expect(按编号.get(业务编号.乙)?.商机联动).toMatchObject({
      标准阶段编码: "demand_discovery",
      标准阶段名称: "需求挖掘",
    });
    expect(按编号.get(业务编号.丙)?.商机联动).toMatchObject({
      标准阶段编码: "cancelled",
      标准阶段名称: "项目取消",
      业务状态: "cancelled",
      业务状态名称: "已取消",
    });
    expect(按编号.get(业务编号.丁)?.商机联动).toMatchObject({
      客户: {
        联系人: "",
        联系人职务: "",
        联系电话: "",
        联系邮箱: "",
        注册地址: "",
      },
      标准阶段编码: "demand_discovery",
      标准阶段名称: "需求挖掘",
    });

    const 首日增量 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({
        keyword: 批次,
        updatedAfter: "2026-01-01T00:00:00Z",
        updatedBefore: "2026-01-02T00:00:00Z",
        page: 1,
        pageSize: 100,
      })
      .expect(200);
    expect(读取列表(首日增量.body).数据.map((项) => 项.编号)).toEqual([业务编号.甲]);

    const 后续增量 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({
        keyword: 批次,
        updatedAfter: "2026-01-02T00:00:00Z",
        page: 1,
        pageSize: 100,
      })
      .expect(200);
    expect(
      读取列表(后续增量.body)
        .数据.map((项) => 项.编号)
        .sort(),
    ).toEqual([业务编号.乙, 业务编号.丁, 业务编号.丙].sort());

    const 空白窗口 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({
        keyword: 批次,
        updatedBefore: "2026-01-01T00:00:00Z",
        page: 1,
        pageSize: 100,
      })
      .expect(200);
    expect(读取列表(空白窗口.body).分页.总数).toBe(0);
  });

  it("详情支持三类标识、数据范围隔离和访问审计", async () => {
    for (const 标识 of [商机甲编号, 业务编号.甲, 历史编号.甲]) {
      const 详情 = await request(app)
        .get(`/api/open/v1/opportunities/${encodeURIComponent(标识)}`)
        .set("Authorization", 主客户端.authorization)
        .expect(200);
      expect(详情.body.data).toMatchObject({
        id: 商机甲编号,
        编号: 业务编号.甲,
        商机联动: {
          商机编号: 业务编号.甲,
          客户: { 联系电话: 联系人信息.电话 },
        },
      });
    }

    const 越权详情 = await request(app)
      .get(`/api/open/v1/opportunities/${encodeURIComponent(业务编号.甲)}`)
      .set("Authorization", 范围客户端.authorization)
      .expect(404);
    expect(越权详情.body.error.code).toBe("V3_STAGE9_NOT_FOUND");

    const 越权列表 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 范围客户端.authorization)
      .query({ keyword: 批次, page: 1, pageSize: 100 })
      .expect(200);
    expect(读取列表(越权列表.body).分页.总数).toBe(0);

    const 不存在 = await request(app)
      .get(`/api/open/v1/opportunities/${randomUUID()}`)
      .set("Authorization", 主客户端.authorization)
      .expect(404);
    expect(不存在.body.error.code).toBe("V3_STAGE9_NOT_FOUND");

    const 审计 = await pool.query<{ path: string; result_code: string }>(
      `
      SELECT extra_json->>'path' AS path, result_code
      FROM integration.open_api_access_logs
      WHERE client_id = $1::uuid
        AND extra_json->>'operation' = 'detail'
        AND extra_json->>'path' LIKE $2
      ORDER BY requested_at DESC
      LIMIT 1
      `,
      [主客户端.id, `%${业务编号.甲}%`],
    );
    expect(审计.rows[0]).toMatchObject({
      path: `/api/open/v1/opportunities/${业务编号.甲}`,
      result_code: "success",
    });
  });

  it("拒绝未授权资源和无效令牌，非法时间返回明确错误", async () => {
    const 未授权 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 报备授权客户端.authorization)
      .expect(403);
    expect(未授权.body.error.code).toBe("V3_OPEN_API_RESOURCE_FORBIDDEN");

    const 缺少令牌 = await request(app).get("/api/open/v1/opportunities").expect(401);
    expect(缺少令牌.body.error.code).toBe("V3_OPEN_API_TOKEN_REQUIRED");

    const 无效令牌 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", "Bearer invalid-token")
      .expect(401);
    expect(无效令牌.body.error.code).toBe("V3_OPEN_API_TOKEN_INVALID");

    const 非法日期 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({ updatedAfter: "2026-02-30T00:00:00Z" })
      .expect(400);
    expect(非法日期.body.error.code).toBe("V3_OPEN_API_UPDATED_AFTER_INVALID");

    const 缺少时区 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({ updatedBefore: "2026-01-02T00:00:00" })
      .expect(400);
    expect(缺少时区.body.error.code).toBe("V3_OPEN_API_UPDATED_BEFORE_INVALID");

    const 反向区间 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({
        updatedAfter: "2026-01-03T00:00:00Z",
        updatedBefore: "2026-01-02T00:00:00Z",
      })
      .expect(400);
    expect(反向区间.body.error.code).toBe("V3_OPEN_API_UPDATED_RANGE_INVALID");

    await pool.query(`UPDATE iam.users SET status_code = 'disabled' WHERE id = $1::uuid`, [
      范围用户编号,
    ]);
    const 绑定用户不可用 = await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 范围客户端.authorization)
      .expect(403);
    expect(绑定用户不可用.body.error.code).toBe("V3_OPEN_API_USER_REQUIRED");

    const 绑定用户不可用详情 = await request(app)
      .get(`/api/open/v1/opportunities/${encodeURIComponent(业务编号.甲)}`)
      .set("Authorization", 范围客户端.authorization)
      .expect(403);
    expect(绑定用户不可用详情.body.error.code).toBe("V3_OPEN_API_USER_REQUIRED");
  });

  it("不改变 V3 商机响应、其他开放资源行为和商机写入状态", async () => {
    const 调用前 = await pool.query<{
      updated_at: Date;
      row_version: string;
      expected_amount: string;
      stage_code: string;
      status_code: string;
    }>(
      `
      SELECT updated_at, row_version::text, expected_amount::text, stage_code, status_code
      FROM crm.opportunities
      WHERE id = $1::uuid
      `,
      [商机甲编号],
    );

    const V3商机 = await request(app)
      .get("/api/opportunities")
      .query({ keyword: 批次, page: 1, pageSize: 100 })
      .expect(200);
    const V3记录 = V3商机.body.data.数据 as 测试开放记录[];
    expect(V3记录.some((项) => 项.编号 === 业务编号.甲)).toBe(true);
    expect(V3记录.every((项) => !("商机联动" in 项))).toBe(true);

    const 其他资源 = await request(app)
      .get("/api/open/v1/registrations")
      .set("Authorization", 报备授权客户端.authorization)
      .query({ updatedAfter: "不是时间", pageSize: 1 })
      .expect(200);
    expect(其他资源.body.data.分页.总数).toBeGreaterThan(0);

    await request(app)
      .get("/api/open/v1/opportunities")
      .set("Authorization", 主客户端.authorization)
      .query({ keyword: 批次, updatedAfter: "2026-01-01T00:00:00Z" })
      .expect(200);
    await request(app)
      .get(`/api/open/v1/opportunities/${encodeURIComponent(业务编号.甲)}`)
      .set("Authorization", 主客户端.authorization)
      .expect(200);

    const 调用后 = await pool.query<{
      updated_at: Date;
      row_version: string;
      expected_amount: string;
      stage_code: string;
      status_code: string;
    }>(
      `
      SELECT updated_at, row_version::text, expected_amount::text, stage_code, status_code
      FROM crm.opportunities
      WHERE id = $1::uuid
      `,
      [商机甲编号],
    );
    expect(调用后.rows[0]).toEqual(调用前.rows[0]);
  });
});
