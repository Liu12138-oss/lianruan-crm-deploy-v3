import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { 创建测试环境变量 } from "@lianruan/testing";
import { Pool } from "pg";
import request from "supertest";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import { 创建应用 } from "../src/index.js";

const 测试环境变量 = 创建测试环境变量({
  V3_DELIVERY_AUTH_ENABLED: "true",
  V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
  V3_DELIVERY_AUTH_USERS_JSON: "[]",
});
const 当前目录 = path.dirname(fileURLToPath(import.meta.url));
const V2区域管理员恢复迁移 = fs.readFileSync(
  path.resolve(当前目录, "../../../database/migrations/20260817_S9_025_V2区域管理员账号恢复.sql"),
  "utf8",
);
const V2区域管理员恢复回退迁移 = fs.readFileSync(
  path.resolve(
    当前目录,
    "../../../database/migrations/20260817_S9_025_V2区域管理员账号恢复.rollback.sql",
  ),
  "utf8",
);
const 区管正式区域绑定迁移 = fs.readFileSync(
  path.resolve(当前目录, "../../../database/migrations/20260909_S10_021_区管正式区域绑定修复.sql"),
  "utf8",
);
const 区管正式区域绑定回退迁移 = fs.readFileSync(
  path.resolve(
    当前目录,
    "../../../database/migrations/20260909_S10_021_区管正式区域绑定修复.rollback.sql",
  ),
  "utf8",
);

async function 读取超级管理员用户名() {
  const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
  try {
    const 结果 = await pool.query<{ username: string }>(
      `
      SELECT u.username::text AS username
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles r ON r.id = ur.role_id
      WHERE u.status_code = 'active' AND r.role_code = 'superadmin'
      ORDER BY CASE WHEN u.username::text = 'liulonghai' THEN 0 ELSE 1 END, u.created_at
      LIMIT 1
      `,
    );
    const username = 结果.rows[0]?.username;
    if (!username) throw new Error("未找到可用于管理配置测试的超级管理员账号。");
    return username;
  } finally {
    await pool.end();
  }
}

async function 创建超级管理员会话(app: ReturnType<typeof 创建应用>) {
  const username = await 读取超级管理员用户名();
  const 会话 = request.agent(app);
  await 会话.post("/api/v2/auth/login").send({ username, password: "LrCRM@2026!" }).expect(200);
  return 会话;
}

if (!测试环境变量.DATABASE_URL) {
  throw new Error("V2兼容接口测试必须配置 PostgreSQL DATABASE_URL，禁止回退内存模式。");
}

describe("V2真实页面兼容接口", () => {
  it("正式环境V2业务接口拒绝无会话、operatorId自报身份和伪造Bearer令牌", async () => {
    const app = 创建应用({
      env: {
        ...测试环境变量,
        APP_ENV: "production",
        NODE_ENV: "production",
        SESSION_SECRET: "test-only-session-secret-at-least-32-bytes",
        V3_BUSINESS_LEGACY_IDENTITY_ENABLED: "false",
      },
    });
    const 伪造令牌 = `Bearer v2.${Buffer.from("liulonghai", "utf8").toString("base64url")}.forged`;

    await request(app).get("/api/v2/dashboard/stats").expect(401);
    await request(app).get("/api/v2/registrations?operatorId=liulonghai").expect(401);
    await request(app).get("/api/v2/orders").set("Authorization", 伪造令牌).expect(401);
    const 报价详情 = await request(app)
      .get("/api/v2/quotes/50f72f61-56a3-4f90-a5d2-4015aced8972")
      .expect(401);
    expect(报价详情.body.error?.code).toBe("V3_AUTH_REQUIRED");

    const 正式会话 = request.agent(app);
    await 正式会话
      .post("/api/v2/auth/login")
      .send({ username: "liulonghai", password: "LrCRM@2026!" })
      .expect(200);
    await 正式会话.get("/api/v2/dashboard/stats").expect(200);
  });

  it("迁移用户可以通过V2登录格式获取用户和令牌", async () => {
    const app = 创建应用({
      env: { ...测试环境变量, V3_ORGANIZATION_ENABLED: "true" },
    });
    const 正式页面会话 = request.agent(app);
    const 用户名 = await 读取超级管理员用户名();

    const 失败登录 = await request(app)
      .post("/api/v2/auth/login")
      .send({ username: 用户名, password: "错误密码" })
      .expect(401);
    expect(失败登录.headers["set-cookie"]).toBeUndefined();

    const 登录 = await 正式页面会话
      .post("/api/v2/auth/login")
      .send({ username: 用户名, password: "LrCRM@2026!" })
      .expect(200);

    expect(登录.body.success).toBe(true);
    expect(登录.body.user.username).toBe(用户名);
    expect(Array.isArray(登录.body.user.roleCodes)).toBe(true);
    expect(登录.body.token).toMatch(/^v2\./);
    expect(登录.headers["set-cookie"]?.[0]).toContain("HttpOnly");

    const 组织状态 = await 正式页面会话.get("/api/org/status").expect(200);
    expect(组织状态.body.data.enabled).toBe(true);

    const 统一入口登录 = await request(app)
      .post("/api/auth/login")
      .send({ username: 用户名, password: "LrCRM@2026!" })
      .expect(200);
    expect(统一入口登录.body.data.user.username).toBe(用户名);
    expect(统一入口登录.body.data.pageSession.token).toMatch(/^v2\./);
    expect(统一入口登录.body.data.pageSession.user.username).toBe(用户名);
    expect(统一入口登录.body.data.pageSession.user.id).toBeTruthy();
  });

  it("V2登录Cookie携带数据库授权版本，版本变化后旧会话立即失效", async () => {
    const app = 创建应用({
      env: {
        ...测试环境变量,
        V3_AUTH_ACCOUNT_STATUS_CHECK_ENABLED: "true",
      },
    });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `auth_version_${Date.now()}`;
    const 登录账号 = `${批次}_login`;

    try {
      await request(app)
        .post("/api/v2/admin/accounts")
        .send({
          id: 批次,
          username: 登录账号,
          name: `${批次}-授权版本测试`,
          role: "admin",
          region: "安徽区",
          bigRegion: "大东区",
          password: "LrCRM@2026!",
          status: "active",
        })
        .expect(200);

      const 会话 = request.agent(app);
      await 会话
        .post("/api/v2/auth/login")
        .send({ username: 登录账号, password: "LrCRM@2026!" })
        .expect(200);
      await 会话.get("/api/v2/dashboard/stats").expect(200);

      await pool.query("UPDATE iam.users SET row_version=row_version+1 WHERE username=$1::citext", [
        登录账号,
      ]);
      const 失效响应 = await 会话.get("/api/v2/dashboard/stats").expect(401);
      expect(失效响应.body.error?.code).toBe("V3_AUTH_AUTHORIZATION_CHANGED");
    } finally {
      await pool.end();
    }
  });

  it("V2登录页可以读取未启用的OAuth配置", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 响应 = await request(app).get("/api/v2/oauth/config").expect(200);

    expect(响应.body.success).toBe(true);
    expect(响应.body.enabled).toBe(false);
    expect(响应.body.data.enabled).toBe(false);
  });

  it("账号联系电话在创建和修改时必须保持唯一", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 批次 = `phone_unique_${Date.now()}`;
    const 电话一 = `139${String(Date.now()).slice(-8)}`;
    const 电话二 = `138${String(Date.now()).slice(-8)}`;

    const 账号一 = await request(app)
      .post("/api/v2/users")
      .send({
        username: `${批次}_a`,
        name: `${批次}-账号甲`,
        role: "staff",
        phone: 电话一,
        status: "active",
      })
      .expect(200);
    expect(账号一.body.success).toBe(true);

    const 创建冲突 = await request(app)
      .post("/api/v2/users")
      .send({
        username: `${批次}_b`,
        name: `${批次}-账号乙`,
        role: "staff",
        phone: 电话一,
        status: "active",
      })
      .expect(409);
    expect(创建冲突.body.success).toBe(false);
    expect(创建冲突.body.error).toContain("联系电话已被账号");

    const 账号二 = await request(app)
      .post("/api/v2/users")
      .send({
        username: `${批次}_b`,
        name: `${批次}-账号乙`,
        role: "staff",
        phone: 电话二,
        email: `${批次}_b@example.com`,
        status: "active",
      })
      .expect(200);
    expect(账号二.body.success).toBe(true);

    const 修改冲突 = await request(app)
      .put(`/api/v2/users/${encodeURIComponent(`${批次}_b`)}`)
      .send({
        username: `${批次}_b`,
        name: `${批次}-账号乙`,
        role: "staff",
        phone: 电话一,
        status: "active",
      })
      .expect(409);
    expect(修改冲突.body.success).toBe(false);
    expect(修改冲突.body.error).toContain("联系电话已被账号");

    const 列表 = await request(app).get("/api/v2/users?pageSize=1000").expect(200);
    const 回显 = (
      列表.body.data as Array<{
        username: string;
        phone: string;
        email: string;
      }>
    ).find((用户) => 用户.username === `${批次}_b`);
    expect(回显).toBeDefined();
    expect(回显?.phone).toBe(电话二);
    expect(回显?.email).toBe(`${批次}_b@example.com`);
  });

  it("超级管理员维护登录用户名时校验格式唯一性并写审计，改名后角色和密码保留", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `username_edit_${Date.now()}`;
    const 账号A = `${批次}_a`;
    const 账号B = `${批次}_b`;
    const 新用户名 = `${批次}_a_new`;
    const 密码 = "LrCRM@2026!";

    try {
      await request(app)
        .post("/api/v2/users")
        .send({
          id: 账号A,
          username: 账号A,
          name: `${批次}-账号甲`,
          role: "staff",
          password: 密码,
          status: "active",
        })
        .expect(200);
      await request(app)
        .post("/api/v2/users")
        .send({
          id: 账号B,
          username: 账号B,
          name: `${批次}-账号乙`,
          role: "staff",
          status: "active",
        })
        .expect(200);

      const 创建用户 = await pool.query<{ id: string }>(
        "SELECT id::text AS id FROM iam.users WHERE v2_source_id=$1 LIMIT 1",
        [账号A],
      );
      const 用户UUID = 创建用户.rows[0]?.id;
      expect(用户UUID).toBeTruthy();

      const 空用户名 = await request(app)
        .put(`/api/v2/users/${encodeURIComponent(账号A)}`)
        .send({ username: "" })
        .expect(400);
      expect(空用户名.body.error).toContain("请输入登录用户名");

      const 过短用户名 = await request(app)
        .put(`/api/v2/users/${encodeURIComponent(账号A)}`)
        .send({ username: "ab" })
        .expect(400);
      expect(过短用户名.body.error).toContain("3 至 64 位");

      const 非法用户名 = await request(app)
        .put(`/api/v2/users/${encodeURIComponent(账号A)}`)
        .send({ username: `${批次} 非法` })
        .expect(400);
      expect(非法用户名.body.error).toContain("仅支持字母、数字");

      const 重名 = await request(app)
        .put(`/api/v2/users/${encodeURIComponent(账号A)}`)
        .send({ username: 账号B })
        .expect(409);
      expect(重名.body.error).toContain("已被其他账号使用");

      const 改名 = await request(app)
        .put(`/api/v2/users/${encodeURIComponent(账号A)}`)
        .send({ username: 新用户名, name: `${批次}-账号甲已改名` })
        .expect(200);
      expect(改名.body.data.username).toBe(新用户名);
      expect(改名.body.data.requiresRelogin).toBe(false);

      await request(app)
        .post("/api/v2/auth/login")
        .send({ username: 账号A, password: 密码 })
        .expect(401);
      const 新登录 = await request(app)
        .post("/api/v2/auth/login")
        .send({ username: 新用户名, password: 密码 })
        .expect(200);
      expect(新登录.body.user.username).toBe(新用户名);
      expect(新登录.body.user.role).toBe("staff");

      const 关联结果 = await pool.query<{
        username: string;
        role_count: number;
        password_count: number;
      }>(
        `
        SELECT u.username::text AS username,
               (SELECT count(*)::int FROM iam.user_roles ur WHERE ur.user_id=u.id) AS role_count,
               (SELECT count(*)::int FROM iam.password_credentials pc WHERE pc.user_id=u.id) AS password_count
        FROM iam.users u
        WHERE u.id=$1::uuid
        `,
        [用户UUID],
      );
      expect(关联结果.rows[0]).toEqual({ username: 新用户名, role_count: 1, password_count: 1 });

      const 审计结果 = await pool.query<{
        module_code: string;
        action_code: string;
        actor_username: string;
        before_json: { username?: string };
        after_json: { username?: string };
      }>(
        `
        SELECT module_code, action_code, actor_username, before_json, after_json
        FROM audit.audit_logs
        WHERE action_code='account.username_updated' AND target_id=$1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [用户UUID],
      );
      expect(审计结果.rows[0]).toMatchObject({
        module_code: "organization",
        action_code: "account.username_updated",
        actor_username: "liulonghai",
        before_json: { username: 账号A },
        after_json: { username: 新用户名 },
      });
    } finally {
      const 目标编号 = [账号A, 账号B];
      await pool
        .query(
          "DELETE FROM audit.audit_logs WHERE target_id IN (SELECT id::text FROM iam.users WHERE v2_source_id = ANY($1::text[]))",
          [目标编号],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM iam.password_credentials WHERE user_id IN (SELECT id FROM iam.users WHERE v2_source_id = ANY($1::text[]))",
          [目标编号],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM iam.user_roles WHERE user_id IN (SELECT id FROM iam.users WHERE v2_source_id = ANY($1::text[]))",
          [目标编号],
        )
        .catch(() => {});
      await pool
        .query("DELETE FROM iam.users WHERE v2_source_id = ANY($1::text[])", [目标编号])
        .catch(() => {});
      await pool.end();
    }
  });

  it("历史账号只修改其他资料时不会因登录用户名格式被拦截", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 历史用户名 = `历史账号_${Date.now()}`;

    try {
      const 插入 = await pool.query<{ id: string }>(
        `
        INSERT INTO iam.users(username, display_name, status_code, extra_json)
        VALUES($1::citext, $2, 'active', $3::jsonb)
        RETURNING id::text AS id
        `,
        [
          历史用户名,
          "历史账号",
          JSON.stringify({
            id: 历史用户名,
            userId: 历史用户名,
            username: 历史用户名,
            name: "历史账号",
          }),
        ],
      );
      const 用户UUID = 插入.rows[0]?.id;
      expect(用户UUID).toBeTruthy();

      const 保存 = await request(app)
        .put(`/api/v2/users/${encodeURIComponent(历史用户名)}`)
        .send({ username: 历史用户名, name: "历史账号-仅改姓名" })
        .expect(200);
      expect(保存.body.data.username).toBe(历史用户名);
      expect(保存.body.data.name).toBe("历史账号-仅改姓名");
    } finally {
      await pool
        .query("DELETE FROM iam.users WHERE username=$1::citext", [历史用户名])
        .catch(() => {});
      await pool.end();
    }
  });

  it("修改当前登录账号用户名后返回重新登录标识并让旧会话失效", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `self_username_${Date.now()}`;
    const 旧用户名 = `${批次}_old`;
    const 新用户名 = `${批次}_new`;
    const 密码 = "LrCRM@2026!";

    try {
      await request(app)
        .post("/api/v2/users")
        .send({
          id: 批次,
          username: 旧用户名,
          name: `${批次}-临时超管`,
          role: "superadmin",
          password: 密码,
          status: "active",
        })
        .expect(200);

      const 会话 = request.agent(app);
      await 会话
        .post("/api/v2/auth/login")
        .send({ username: 旧用户名, password: 密码 })
        .expect(200);

      const 修改 = await 会话
        .put(`/api/v2/users/${encodeURIComponent(批次)}`)
        .send({ username: 新用户名 })
        .expect(200);
      expect(修改.body.data.username).toBe(新用户名);
      expect(修改.body.data.requiresRelogin).toBe(true);

      await 会话.get("/api/auth/me").expect(401);
      const 新登录 = await request(app)
        .post("/api/v2/auth/login")
        .send({ username: 新用户名, password: 密码 })
        .expect(200);
      expect(新登录.body.user.username).toBe(新用户名);
    } finally {
      await pool
        .query(
          "DELETE FROM audit.audit_logs WHERE target_id IN (SELECT id::text FROM iam.users WHERE v2_source_id=$1)",
          [批次],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM iam.password_credentials WHERE user_id IN (SELECT id FROM iam.users WHERE v2_source_id=$1)",
          [批次],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM iam.user_roles WHERE user_id IN (SELECT id FROM iam.users WHERE v2_source_id=$1)",
          [批次],
        )
        .catch(() => {});
      await pool.query("DELETE FROM iam.users WHERE v2_source_id=$1", [批次]).catch(() => {});
      await pool.end();
    }
  });

  it("账号创建、列表、详情和登录响应不得回显密码字段", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 批次 = `account_secret_${Date.now()}`;
    const 登录账号 = `${批次}_login`;

    const 创建 = await request(app)
      .post("/api/v2/admin/accounts")
      .send({
        id: 批次,
        username: 登录账号,
        name: `${批次}-账号`,
        role: "admin",
        region: "安徽区",
        bigRegion: "大东区",
        password: "LrCRM@2026!",
        status: "active",
      })
      .expect(200);
    expect(创建.body.data.username).toBe(登录账号);
    expect(JSON.stringify(创建.body)).not.toMatch(
      /"(password|passwordHash|password_hash|newPassword|oldPassword|initialPassword|tempPassword)"/,
    );

    const 列表 = await request(app).get("/api/v2/users?pageSize=1000").expect(200);
    expect(JSON.stringify(列表.body)).not.toMatch(
      /"(password|passwordHash|password_hash|newPassword|oldPassword|initialPassword|tempPassword)"/,
    );

    const 详情 = await request(app)
      .get(`/api/v2/users/${encodeURIComponent(批次)}`)
      .expect(200);
    expect(详情.body.data.username).toBe(登录账号);
    expect(JSON.stringify(详情.body)).not.toMatch(
      /"(password|passwordHash|password_hash|newPassword|oldPassword|initialPassword|tempPassword)"/,
    );

    const 登录 = await request(app)
      .post("/api/v2/auth/login")
      .send({ username: 登录账号, password: "LrCRM@2026!" })
      .expect(200);
    expect(登录.body.user.username).toBe(登录账号);
    expect(JSON.stringify(登录.body)).not.toMatch(
      /"(password|passwordHash|password_hash|newPassword|oldPassword|initialPassword|tempPassword)"/,
    );
  });

  it("迁移区域管理员部分保存后保留登录名、角色和联系电话", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `region_admin_save_${Date.now()}`;
    const 登录账号 = `${批次}_login`;
    const 联系电话 = `137${String(Date.now()).slice(-8)}`;

    const 创建 = await request(app)
      .post("/api/v2/admin/accounts")
      .send({
        id: 批次,
        username: 登录账号,
        name: `${批次}-区域管理员`,
        role: "admin",
        phone: 联系电话,
        email: `${批次}@example.com`,
        region: "安徽区",
        bigRegion: "大东区",
        password: "LrCRM@2026!",
        status: "active",
      })
      .expect(200);
    expect(创建.body.data.role).toBe("admin");

    const 创建后区域 = await pool.query<{ region_name: string | null }>(
      `
      SELECT r.region_name
      FROM iam.users u
      LEFT JOIN org.regions r ON r.id = u.region_id
      WHERE u.username = $1::citext
      `,
      [登录账号],
    );
    expect(创建后区域.rows[0]?.region_name).toBe("安徽区");

    const 部分保存 = await request(app)
      .put(`/api/v2/users/${encodeURIComponent(批次)}`)
      .send({
        name: `${批次}-已编辑`,
        region: "安徽区",
        bigRegion: "大东区",
        status: "active",
        remark: "仅编辑展示信息",
      })
      .expect(200);
    expect(部分保存.body.data.username).toBe(登录账号);
    expect(部分保存.body.data.role).toBe("admin");
    expect(部分保存.body.data.phone).toBe(联系电话);

    const 可切换区域 = await pool.query<{ region_name: string }>(
      `
      SELECT region_name
      FROM org.regions
      WHERE region_level = 'region'
        AND status_code = 'active'
        AND region_name <> '安徽区'
      ORDER BY region_name
      LIMIT 1
      `,
    );
    const 新区域 = 可切换区域.rows[0]?.region_name;
    if (!新区域) throw new Error("测试库缺少可用于编辑区管的有效区域。");
    await request(app)
      .put(`/api/v2/users/${encodeURIComponent(批次)}`)
      .send({ region: 新区域 })
      .expect(200);

    const 无效区域 = await request(app)
      .put(`/api/v2/users/${encodeURIComponent(批次)}`)
      .send({ region: "不存在的测试区域" })
      .expect(400);
    expect(无效区域.body.success).toBe(false);
    expect(无效区域.body.error).toContain("负责区域不存在或已停用");

    const 编辑后区域 = await pool.query<{ region_name: string | null }>(
      `
      SELECT r.region_name
      FROM iam.users u
      LEFT JOIN org.regions r ON r.id = u.region_id
      WHERE u.username = $1::citext
      `,
      [登录账号],
    );
    expect(编辑后区域.rows[0]?.region_name).toBe(新区域);

    const 登录 = await request(app)
      .post("/api/v2/auth/login")
      .send({ username: 登录账号, password: "LrCRM@2026!" })
      .expect(200);
    expect(登录.body.user.role).toBe("admin");

    const 停用 = await request(app)
      .put(`/api/v2/users/${encodeURIComponent(批次)}`)
      .send({ status: "disabled" })
      .expect(200);
    expect(停用.body.data.status).toBe("disabled");

    const 恢复 = await request(app)
      .put(`/api/v2/users/${encodeURIComponent(批次)}`)
      .send({ status: "active" })
      .expect(200);
    expect(恢复.body.data.username).toBe(登录账号);
    expect(恢复.body.data.role).toBe("admin");
    expect(恢复.body.data.phone).toBe(联系电话);
    await pool.end();
  });

  it("账号管理新建区管同步组织任职，并按规则维护外部身份", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `admin_identity_${Date.now()}`;
    const 登录账号 = `${批次}_login`;
    const 泛微编号 = `${批次}_eteams`;
    const 企微编号 = `${批次}_wecom`;
    try {
      const 创建 = await request(app)
        .post("/api/v2/admin/accounts")
        .send({
          username: 登录账号,
          name: `${批次}-区管`,
          role: "admin",
          region: "安徽区",
          bigRegion: "大东区",
          password: "LrCRM@2026!",
          createdBy: "liulonghai",
          eteamsUserId: 泛微编号,
          eteamsUsername: `${批次}-泛微姓名`,
          wecomUserId: 企微编号,
        })
        .expect(200);
      expect(创建.body.success).toBe(true);

      const 数据 = await pool.query<{
        assignment_count: number;
        pending_eteams: number;
        active_wecom: number;
      }>(
        `SELECT
           (SELECT count(*)::int FROM org.staff_assignments sa WHERE sa.user_id=u.id AND sa.expired_at IS NULL) AS assignment_count,
           (SELECT count(*)::int FROM iam.external_identity_candidates c WHERE c.user_id=u.id AND c.provider_code='eteams' AND c.status_code='pending') AS pending_eteams,
           (SELECT count(*)::int FROM iam.external_identities e WHERE e.user_id=u.id AND e.provider_code='wecom' AND e.status_code='active') AS active_wecom
         FROM iam.users u WHERE u.username=$1::citext`,
        [登录账号],
      );
      expect(数据.rows[0]).toEqual({ assignment_count: 1, pending_eteams: 1, active_wecom: 1 });
    } finally {
      await pool
        .query(
          "DELETE FROM iam.external_identity_candidates WHERE user_id=(SELECT id FROM iam.users WHERE username=$1::citext)",
          [登录账号],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM iam.external_identities WHERE user_id=(SELECT id FROM iam.users WHERE username=$1::citext)",
          [登录账号],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM org.staff_assignments WHERE user_id=(SELECT id FROM iam.users WHERE username=$1::citext)",
          [登录账号],
        )
        .catch(() => {});
      await pool
        .query(
          "DELETE FROM iam.user_roles WHERE user_id=(SELECT id FROM iam.users WHERE username=$1::citext)",
          [登录账号],
        )
        .catch(() => {});
      await pool
        .query("DELETE FROM iam.users WHERE username=$1::citext", [登录账号])
        .catch(() => {});
      await pool.end();
    }
  });

  it("区管正式区域迁移仅补齐唯一匹配账号，重名区域拒绝账号保存且回退可执行", async () => {
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `formal_region_migration_${Date.now()}`;
    let 区域Id = "";
    let 区域重复Id = "";
    let 区域重复二Id = "";
    let 唯一用户Id = "";
    let 重复用户Id = "";
    const 唯一区域名称 = `${批次}-迁移唯一区域`;
    const 重复区域名称 = `${批次}-迁移重复区域`;
    try {
      // 本用例需要构造同名区域来验证迁移时的歧义处理，结束后再恢复唯一索引。
      await pool.query("DROP INDEX IF EXISTS org.uq_regions_active_region_name");
      const 大区 = await pool.query<{ id: string }>(
        "INSERT INTO org.regions(region_code,region_name,region_level,status_code) VALUES($1,$2,'big_region','active') RETURNING id::text AS id",
        [批次 + "_big", `${批次}-迁移测试大区`],
      );
      const 区域 = await pool.query<{ id: string }>(
        "INSERT INTO org.regions(region_code,region_name,parent_region_id,region_level,status_code) VALUES($1,$2,$3::uuid,'region','active') RETURNING id::text AS id",
        [批次 + "_region", 唯一区域名称, 大区.rows[0]!.id],
      );
      区域Id = 区域.rows[0]!.id;
      const 重复区域 = await pool.query<{ id: string }>(
        "INSERT INTO org.regions(region_code,region_name,region_level,status_code) VALUES($1,$2,'region','active') RETURNING id::text AS id",
        [批次 + "_duplicate_region", 重复区域名称],
      );
      区域重复Id = 重复区域.rows[0]!.id;
      const 重复区域二 = await pool.query<{ id: string }>(
        "INSERT INTO org.regions(region_code,region_name,region_level,status_code) VALUES($1,$2,'region','active') RETURNING id::text AS id",
        [批次 + "_duplicate_region_2", 重复区域名称],
      );
      区域重复二Id = 重复区域二.rows[0]!.id;
      const 用户 = await pool.query<{ id: string }>(
        `
        INSERT INTO iam.users(username,display_name,status_code,extra_json)
        VALUES
          ($1::citext,'迁移唯一区管','active',jsonb_build_object('region',$3::text)),
          ($2::citext,'迁移重复区管','active',jsonb_build_object('region',$4::text))
        RETURNING id::text AS id
        `,
        [批次 + "_unique", 批次 + "_duplicate", 唯一区域名称, 重复区域名称],
      );
      唯一用户Id = 用户.rows[0]!.id;
      重复用户Id = 用户.rows[1]!.id;
      await pool.query(
        `
        INSERT INTO iam.user_roles(user_id,role_id)
        SELECT unnest($1::uuid[]), r.id
        FROM iam.roles r
        WHERE r.role_code = 'region_manager'
        `,
        [[唯一用户Id, 重复用户Id]],
      );

      const app = 创建应用({ env: 测试环境变量 });
      const 重名区域保存 = await request(app)
        .post("/api/v2/admin/accounts")
        .send({
          username: 批次 + "_duplicate_save",
          name: "重名区域保存测试",
          role: "admin",
          region: 重复区域名称,
        })
        .expect(400);
      expect(重名区域保存.body.error).toContain("负责区域存在重复配置");

      await pool.query(区管正式区域绑定迁移);
      const 结果 = await pool.query<{ username: string; region_id: string | null }>(
        "SELECT username::text AS username, region_id::text FROM iam.users WHERE id = ANY($1::uuid[]) ORDER BY username",
        [[唯一用户Id, 重复用户Id]],
      );
      expect(结果.rows).toEqual([
        { username: 批次 + "_duplicate", region_id: null },
        { username: 批次 + "_unique", region_id: 区域Id },
      ]);

      const 客户端 = await pool.connect();
      try {
        await 客户端.query("BEGIN");
        await 客户端.query(区管正式区域绑定回退迁移);
        const 回退 = await 客户端.query<{ region_id: string | null }>(
          "SELECT region_id::text FROM iam.users WHERE id = $1::uuid",
          [唯一用户Id],
        );
        expect(回退.rows[0]?.region_id).toBeNull();
      } finally {
        await 客户端.query("ROLLBACK").catch(() => {});
        客户端.release();
      }
    } finally {
      await pool
        .query(
          "DELETE FROM migration.region_manager_formal_region_repairs WHERE user_id = ANY($1::uuid[])",
          [[唯一用户Id, 重复用户Id]],
        )
        .catch(() => {});
      await pool
        .query("DELETE FROM iam.user_roles WHERE user_id = ANY($1::uuid[])", [
          [唯一用户Id, 重复用户Id],
        ])
        .catch(() => {});
      await pool
        .query("DELETE FROM iam.users WHERE id = ANY($1::uuid[])", [[唯一用户Id, 重复用户Id]])
        .catch(() => {});
      await pool
        .query("DELETE FROM org.regions WHERE id = ANY($1::uuid[])", [
          [区域Id, 区域重复Id, 区域重复二Id],
        ])
        .catch(() => {});
      await pool
        .query("DELETE FROM org.regions WHERE region_code = $1", [批次 + "_big"])
        .catch(() => {});
      await pool
        .query(
          "CREATE UNIQUE INDEX IF NOT EXISTS uq_regions_active_region_name ON org.regions(region_name) WHERE status_code='active' AND region_level='region'",
        )
        .catch(() => {});
      await pool.end();
    }
  });

  it("原始V2区域管理员被旧保存逻辑覆盖后仅恢复明确异常账号", async () => {
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 批次 = `v2_region_repair_${Date.now()}`;
    const 原始登录名 = `${批次}_login`;
    const 冲突原始登录名 = `${批次}_conflict_login`;
    const 原始电话 = `136${String(Date.now()).slice(-8)}`;

    try {
      await pool.query(
        `
        INSERT INTO iam.users (v2_source_id, username, display_name, status_code, extra_json)
        VALUES
          ($1::text, $1::citext, '待恢复区域管理员', 'active', jsonb_build_object('id', $1::text, 'role', 'staff')),
          ($2::text, $2::citext, '登录名冲突区域管理员', 'active', jsonb_build_object('id', $2::text, 'role', 'staff')),
          ($3::text, $3::citext, '正常V2员工', 'active', jsonb_build_object('id', $3::text, 'role', 'staff')),
          ($4::text, $5::citext, '已有登录账号', 'active', '{}'::jsonb)
        `,
        [批次, `${批次}_conflict`, `${批次}_staff`, `${批次}_other`, 冲突原始登录名],
      );
      await pool.query(
        `
        INSERT INTO iam.user_roles (user_id, role_id)
        SELECT u.id, r.id
        FROM iam.users u
        JOIN iam.roles r ON r.role_code = 'staff'
        WHERE u.v2_source_id IN ($1, $2, $3)
        ON CONFLICT DO NOTHING
        `,
        [批次, `${批次}_conflict`, `${批次}_staff`],
      );
      await pool.query(
        `
        INSERT INTO migration.v2_raw_records (
          batch_id, entity_name, source_id, source_sha256, raw_json, redacted_json, process_status
        )
        SELECT id, 'users', $1, $2, '{}'::jsonb, $3::jsonb, 'loaded'
        FROM migration.migration_batches
        ORDER BY started_at DESC
        LIMIT 1
        `,
        [
          批次,
          `${批次}-sha`,
          JSON.stringify({
            data: {
              username: 原始登录名,
              role: "admin",
              phone: 原始电话,
              email: `${批次}@example.com`,
            },
          }),
        ],
      );
      await pool.query(
        `
        INSERT INTO migration.v2_raw_records (
          batch_id, entity_name, source_id, source_sha256, raw_json, redacted_json, process_status
        )
        SELECT id, 'users', $1, $2, '{}'::jsonb, $3::jsonb, 'loaded'
        FROM migration.migration_batches
        ORDER BY started_at DESC
        LIMIT 1
        `,
        [
          `${批次}_conflict`,
          `${批次}-conflict-sha`,
          JSON.stringify({ data: { username: 冲突原始登录名, role: "admin" } }),
        ],
      );
      await pool.query(
        `
        INSERT INTO migration.v2_raw_records (
          batch_id, entity_name, source_id, source_sha256, raw_json, redacted_json, process_status
        )
        SELECT id, 'users', $1, $2, '{}'::jsonb, $3::jsonb, 'loaded'
        FROM migration.migration_batches
        ORDER BY started_at DESC
        LIMIT 1
        `,
        [
          `${批次}_staff`,
          `${批次}-staff-sha`,
          JSON.stringify({ data: { username: `${批次}_staff_login`, role: "staff" } }),
        ],
      );
      await pool.query(V2区域管理员恢复迁移);

      const 恢复结果 = await pool.query<{
        username: string;
        phone: string | null;
        email: string | null;
        role: string | null;
        has_region_manager: boolean;
      }>(
        `
        SELECT
          u.username::text AS username,
          u.phone,
          u.email::text AS email,
          u.extra_json->>'role' AS role,
          EXISTS (
            SELECT 1
            FROM iam.user_roles ur
            JOIN iam.roles r ON r.id = ur.role_id
            WHERE ur.user_id = u.id AND r.role_code = 'region_manager'
          ) AS has_region_manager
        FROM iam.users u
        WHERE u.v2_source_id = $1
        `,
        [批次],
      );
      expect(恢复结果.rows[0]).toMatchObject({
        username: 原始登录名,
        phone: 原始电话,
        email: `${批次}@example.com`,
        role: "admin",
        has_region_manager: true,
      });

      const 跳过结果 = await pool.query<{ username: string; action_code: string }>(
        `
        SELECT u.username::text AS username, repair.action_code
        FROM iam.users u
        JOIN migration.v2_region_manager_account_repairs repair ON repair.user_id = u.id
        WHERE u.v2_source_id = $1
        `,
        [`${批次}_conflict`],
      );
      expect(跳过结果.rows[0]).toEqual({
        username: `${批次}_conflict`,
        action_code: "skipped_username_conflict",
      });

      const 员工结果 = await pool.query<{ username: string; role: string | null }>(
        "SELECT username::text AS username, extra_json->>'role' AS role FROM iam.users WHERE v2_source_id = $1",
        [`${批次}_staff`],
      );
      expect(员工结果.rows[0]).toEqual({ username: `${批次}_staff`, role: "staff" });

      await pool.query(V2区域管理员恢复回退迁移);
      const 回退结果 = await pool.query<{
        username: string;
        phone: string | null;
        role: string | null;
        has_region_manager: boolean;
      }>(
        `
        SELECT
          u.username::text AS username,
          u.phone,
          u.extra_json->>'role' AS role,
          EXISTS (
            SELECT 1
            FROM iam.user_roles ur
            JOIN iam.roles r ON r.id = ur.role_id
            WHERE ur.user_id = u.id AND r.role_code = 'region_manager'
          ) AS has_region_manager
        FROM iam.users u
        WHERE u.v2_source_id = $1
        `,
        [批次],
      );
      expect(回退结果.rows[0]).toMatchObject({
        username: 批次,
        phone: null,
        role: "staff",
        has_region_manager: false,
      });
    } finally {
      await pool.query(
        "DELETE FROM migration.v2_raw_records WHERE entity_name = 'users' AND source_id = ANY($1)",
        [[批次, `${批次}_conflict`, `${批次}_staff`]],
      );
      await pool.query("DELETE FROM iam.users WHERE v2_source_id = ANY($1)", [
        [批次, `${批次}_conflict`, `${批次}_staff`, `${批次}_other`],
      ]);
      await pool.end();
    }
  });

  it("产品目录按V2数组格式返回功能、硬件、套餐和树结构", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const [功能, 硬件, 套餐, 树] = await Promise.all([
      request(app).get("/api/v2/features").expect(200),
      request(app).get("/api/v2/hardware").expect(200),
      request(app).get("/api/v2/packages").expect(200),
      request(app).get("/api/v2/product-tree").expect(200),
    ]);

    expect(功能.body.data).toHaveLength(34);
    expect(硬件.body.data).toHaveLength(15);
    expect(套餐.body.data).toHaveLength(6);
    expect(功能.body.data[0]).toHaveProperty("moduleId");
    expect(功能.body.data[0]).toHaveProperty("productCode");
    expect(硬件.body.data[0]).toHaveProperty("model");
    expect(套餐.body.data[0]).toHaveProperty("featureIds");
    expect(树.body.data.some((category: { modules?: unknown[] }) => category.modules?.length)).toBe(
      true,
    );
  });

  it("工作量映射和规则保持V2维护页可读取的数据口径", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 超级管理员 = await 创建超级管理员会话(app);
    const [映射, 交付规则, 旧规则] = await Promise.all([
      超级管理员.get("/api/v2/workload/mappings").expect(200),
      超级管理员.get("/api/v2/workload/delivery-rules").expect(200),
      超级管理员.get("/api/v2/workload/rules").expect(200),
    ]);

    expect(映射.body.data).toHaveLength(49);
    expect(交付规则.body.data).toHaveLength(15);
    expect(旧规则.body.data.length).toBeGreaterThanOrEqual(24);
    expect(映射.body.data[0]).toHaveProperty("deliveryTags");
    expect(交付规则.body.data[0]).toHaveProperty("personDays");
    expect(旧规则.body.data[0]).toHaveProperty("minPoints");
    expect(旧规则.body.data[0]).toHaveProperty("personDays");
  });

  it("友商IPG参考对比使用V2功能编号时返回有效参考价", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 响应 = await request(app)
      .post("/api/v2/ipg/quote-preview")
      .send({
        featureIds: ["FEAT-MOD-LEP-01-01", "FEAT-MOD-LEP-01-02"],
        endpoints: 100,
        lianruanTotal: 16500,
        projectParams: { ipgEncryptionMode: "encrypt" },
      })
      .expect(200);

    expect(响应.body.success).toBe(true);
    expect(响应.body.data.ipgReferenceTotal).toBeGreaterThan(0);
    expect(响应.body.data.lianruanTotal).toBe(16500);
    expect(响应.body.data.differenceText).toContain("IPG参考总价");
  });

  it("V2后台常用维护入口不再返回404", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 超级管理员 = await 创建超级管理员会话(app);
    const [企业搜索, 导出, 导入模板, 文档, 简介产品, 地市] = await Promise.all([
      request(app).get("/api/v2/company-search?keyword=公司").expect(200),
      request(app).get("/api/v2/export/registrations").expect(200),
      request(app).get("/api/v2/import/registrations/template").expect(200),
      超级管理员.get("/api/v2/open-api/docs").expect(200),
      request(app).get("/api/v2/partner-profile-products").expect(200),
      request(app).get("/api/v2/meta/prefecture-cities").expect(200),
    ]);

    expect(企业搜索.body.success).toBe(true);
    expect(Array.isArray(企业搜索.body.data)).toBe(true);
    expect(导出.headers["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(导入模板.headers["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(文档.body.data).toHaveLength(2);
    expect(Array.isArray(简介产品.body.data.products)).toBe(true);
    expect(Array.isArray(地市.body.data)).toBe(true);
  });

  it("渠道商模板保持V2的32列并解析主要行业", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 模板响应 = await request(app)
      .get("/api/v2/import/partners/template")
      .buffer(true)
      .parse((响应, 回调) => {
        const 分片: Buffer[] = [];
        响应.on("data", (内容: Buffer) => 分片.push(Buffer.from(内容)));
        响应.on("end", () => 回调(null, Buffer.concat(分片)));
      })
      .expect(200);
    const 模板工作簿 = XLSX.read(模板响应.body as Buffer, { type: "buffer" });
    const 模板工作表 = 模板工作簿.Sheets[模板工作簿.SheetNames[0] || ""];
    if (!模板工作表) throw new Error("渠道商导入模板缺少首个工作表。");
    const 模板行 = XLSX.utils.sheet_to_json<unknown[]>(模板工作表, {
      header: 1,
      defval: "",
      raw: false,
    });
    const 表头 = (模板行[0] || []).map(String);
    expect(表头).toHaveLength(32);
    expect(表头[4]).toBe("大区");
    expect(表头[24]).toBe("主要行业");
    expect(模板工作表["!autofilter"]).toEqual({ ref: "A1:AF2" });
    expect(模板工作簿.SheetNames).toContain("填写说明");

    const 导入文件 = 生成Excel([
      ["渠道商名称*", "所在区域*", "所在城市*", "主要行业", "主要客户或行业"],
      ["模板列验收渠道商", "山东区", "济南市", "制造业", "医疗、教育"],
    ]);
    const 预览 = await request(app)
      .post("/api/v2/import/partners/preview")
      .attach("file", 导入文件, {
        filename: "渠道商导入模板.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(预览.body.errorCount).toBe(0);
    expect(预览.body.preview[0]?.data.mainIndustry).toBe("制造业");
    expect(预览.body.preview[0]?.data.customerIndustries).toBe("医疗、教育");
  });

  it("V2导入导出真实解析Excel并写入PostgreSQL，兼容裸/api/import路径", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const { 渠道商名称, 员工姓名 } = await 读取可导入负责人(app);
    const 客户名称 = `阶段9导入客户-${Date.now()}`;
    const 导入联系电话 = `137${String(Date.now()).slice(-8)}`;
    const 报备文件 = 生成Excel([
      [
        "客户名称*",
        "统一社会信用代码",
        "行业",
        "联系人",
        "联系电话",
        "负责员工姓名*",
        "所属渠道商名称*",
        "客户地址",
      ],
      [客户名称, "", "制造", "验收联系人", 导入联系电话, 员工姓名, 渠道商名称, "阶段9验收地址"],
    ]);

    const 预览 = await request(app)
      .post("/api/import/registrations/preview")
      .attach("file", 报备文件, {
        filename: "客户报备导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(预览.body.success).toBe(true);
    expect(预览.body.totalCount).toBe(1);
    expect(预览.body.errorCount).toBe(0);

    const 执行报备 = await request(app)
      .post("/api/import/registrations/execute")
      .attach("file", 报备文件, {
        filename: "客户报备导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(执行报备.body.success).toBe(true);
    expect(执行报备.body.results.success + 执行报备.body.results.updated).toBeGreaterThanOrEqual(1);

    const 导入报备回读 = await request(app)
      .get(`/api/v2/registrations?keyword=${encodeURIComponent(客户名称)}&pageSize=10`)
      .expect(200);
    const 导入报备 = 导入报备回读.body.data.find(
      (item: { customer?: string }) => item.customer === 客户名称,
    );
    expect(导入报备?.id).toMatch(/^BB-.+-\d{8}-\d{4}$/);
    const 首次行 = 执行报备.body.results.rows[0] as {
      targetId?: string;
      changedFields?: string[];
      before?: Record<string, unknown> | null;
      after?: Record<string, unknown> | null;
    };
    expect(首次行.targetId).toBeTruthy();
    expect(首次行.before).toBeNull();
    expect(首次行.after?.customer).toBe(客户名称);
    expect(首次行.changedFields).toContain("客户名称");

    const 首次任务 = await request(app)
      .get(`/api/v2/import/tasks/${执行报备.body.results.taskId}`)
      .expect(200);
    expect(首次任务.body.task.rows[0]).toMatchObject({
      status: "created",
      targetId: 首次行.targetId,
    });
    expect(首次任务.body.task.rows[0].changes.length).toBeGreaterThan(0);

    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const 导入审批 = await pool.query<{
        registration_status: string;
        approval_id: string;
        approval_status: string;
        event_code: string;
        event_type: string;
      }>(
        `
        SELECT r.status_code AS registration_status, a.id::text AS approval_id,
          a.status_code AS approval_status, e.event_code, outbox.event_type
        FROM crm.registrations r
        JOIN ops.approvals a ON a.target_id = r.id AND a.target_type = 'registration'
        JOIN ops.approval_events e ON e.approval_id = a.id AND e.event_code = 'submit'
        JOIN ops.outbox_events outbox ON outbox.aggregate_id = r.id
          AND outbox.payload_json->>'approvalId' = a.id::text
        WHERE r.id = $1::uuid
        ORDER BY a.created_at DESC
        LIMIT 1
        `,
        [首次行.targetId],
      );
      expect(导入审批.rows[0]).toMatchObject({
        registration_status: "pending",
        approval_status: "pending",
        event_code: "submit",
        event_type: "crm.registration.approval.pending",
      });
      const 导入审计 = await pool.query<{ message: string; action_code: string }>(
        `
        SELECT message, action_code
        FROM audit.audit_logs
        WHERE target_type = 'registration'
          AND extra_json->>'businessTargetId' = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [首次行.targetId],
      );
      expect(导入审计.rows[0]).toMatchObject({
        action_code: "approval.submitted",
        message: "批量导入客户报备，已提交审批",
      });

      await request(app)
        .put(`/api/v2/pending-approvals/${导入审批.rows[0]?.approval_id}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(200);
      const 审批后报备 = await pool.query<{ status_code: string }>(
        "SELECT status_code FROM crm.registrations WHERE id = $1::uuid",
        [首次行.targetId],
      );
      expect(审批后报备.rows[0]?.status_code).toBe("approved");
    } finally {
      await pool.end();
    }

    const 重复执行 = await request(app)
      .post("/api/v2/import/registrations/execute")
      .attach("file", 报备文件, {
        filename: "客户报备导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(重复执行.body.results.updated).toBe(1);
    expect(重复执行.body.results.rows[0].targetId).toBe(首次行.targetId);
    expect(重复执行.body.results.rows[0].changedFields).toEqual([]);

    const 修改后文件 = 生成Excel([
      [
        "客户名称*",
        "统一社会信用代码",
        "行业",
        "联系人",
        "联系电话",
        "负责员工姓名*",
        "所属渠道商名称*",
        "客户地址",
      ],
      [客户名称, "", "制造", "验收联系人修订", 导入联系电话, 员工姓名, 渠道商名称, "阶段9验收地址"],
    ]);
    const 修改执行 = await request(app)
      .post("/api/v2/import/registrations/execute")
      .attach("file", 修改后文件, {
        filename: "客户报备导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(修改执行.body.results.updated).toBe(1);
    expect(修改执行.body.results.rows[0].changedFields).toContain("联系人");
    expect(修改执行.body.results.rows[0].before?.contact).toBe("验收联系人");
    expect(修改执行.body.results.rows[0].after?.contact).toBe("验收联系人修订");

    const 修改任务 = await request(app)
      .get(`/api/v2/import/tasks/${修改执行.body.results.taskId}`)
      .expect(200);
    expect(修改任务.body.task.rows[0].changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ 字段: "联系人", 更新前: "验收联系人", 更新后: "验收联系人修订" }),
      ]),
    );
    const 重复导入回读 = await request(app)
      .get(`/api/v2/registrations?keyword=${encodeURIComponent(客户名称)}&pageSize=10`)
      .expect(200);
    expect(
      (重复导入回读.body.data as Array<{ customer?: string }>).filter(
        (item) => item.customer === 客户名称,
      ),
    ).toHaveLength(1);

    const 商机文件 = 生成Excel([
      [
        "商机名称*",
        "客户名称*",
        "商机金额",
        "预计签约日期",
        "商机阶段",
        "行业",
        "联系人",
        "联系电话",
        "负责员工姓名*",
        "所属渠道商名称*",
        "备注",
      ],
      [
        `${客户名称}安全项目`,
        客户名称,
        "50000",
        "2026-08-31",
        "40% 技术交流/方案设计",
        "制造",
        "验收联系人",
        "13800138009",
        员工姓名,
        渠道商名称,
        "阶段9导入验收",
      ],
    ]);
    const 执行商机 = await request(app)
      .post("/api/v2/import/opportunities/execute")
      .attach("file", 商机文件, {
        filename: "商机导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(执行商机.body.success).toBe(true);
    expect(执行商机.body.results.success + 执行商机.body.results.updated).toBeGreaterThanOrEqual(1);

    const 商机回读 = await request(app)
      .get(`/api/v2/opportunities?keyword=${encodeURIComponent(客户名称)}&pageSize=10`)
      .expect(200);
    const 导入商机 = 商机回读.body.data.find(
      (item: { name?: string }) => item.name === `${客户名称}安全项目`,
    );
    expect(导入商机?.code).toMatch(/^SJ-\d{8}-\d{4}$/);

    const 回读 = await request(app)
      .get(`/api/v2/registrations?keyword=${encodeURIComponent(客户名称)}`)
      .expect(200);
    expect(回读.body.data.some((item: { customer?: string }) => item.customer === 客户名称)).toBe(
      true,
    );
  });

  it("V2导入对同文件重复逐行报错，全失败批次返回422并保留任务和错误报告", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const { 渠道商名称, 员工姓名 } = await 读取可导入负责人(app);
    const 客户名称 = `导入重复校验-${Date.now()}`;
    const 信用代码 = `91${String(Date.now()).padStart(16, "0").slice(-16)}`;
    const 客户表头 = [
      "客户名称*",
      "统一社会信用代码",
      "行业",
      "联系人",
      "联系电话",
      "负责员工姓名*",
      "所属渠道商名称*",
      "客户地址",
    ];
    const 混合文件 = 生成Excel([
      客户表头,
      [
        客户名称,
        信用代码,
        "制造",
        "联系人甲",
        "13800138011",
        员工姓名,
        渠道商名称,
        "江苏省南京市导入路1号",
      ],
      [
        客户名称,
        信用代码,
        "制造",
        "联系人乙",
        "13800138012",
        员工姓名,
        渠道商名称,
        "江苏省南京市导入路2号",
      ],
      [`${客户名称}-缺字段`, "", "制造", "", "", "", "", "江苏省南京市导入路3号"],
      [
        `${客户名称}-信用代码重复`,
        信用代码,
        "制造",
        "联系人丙",
        "13800138013",
        员工姓名,
        渠道商名称,
        "江苏省南京市导入路4号",
      ],
    ]);

    const 预览 = await request(app)
      .post("/api/v2/import/registrations/preview")
      .attach("file", 混合文件, {
        filename: "客户报备混合导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(预览.body.totalCount).toBe(4);
    expect(预览.body.errorCount).toBe(3);
    expect(预览.body.preview[0]?.errors).toEqual([]);
    expect(预览.body.preview[1]?.errors).toContain("与第 2 行数据重复，同一文件内不能重复导入。");
    expect(预览.body.preview[2]?.errors.join("；")).toContain("缺少必填字段");
    expect(预览.body.preview[3]?.errors).toContain("与第 2 行数据重复，同一文件内不能重复导入。");

    const 执行 = await request(app)
      .post("/api/v2/import/registrations/execute")
      .attach("file", 混合文件, {
        filename: "客户报备混合导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(执行.body.results).toMatchObject({ success: 1, failed: 3, totalCount: 4 });
    expect(执行.body.results.taskId).toBeTruthy();
    expect(执行.body.results.errorReportUrl).toContain(执行.body.results.taskId);

    const 任务 = await request(app)
      .get(`/api/v2/import/tasks/${执行.body.results.taskId}`)
      .expect(200);
    expect(任务.body.task.status).toBe("succeeded");
    expect(任务.body.task.rows).toHaveLength(4);
    expect(任务.body.task.rows.find((row: { row: number }) => row.row === 3)?.status).toBe(
      "failed",
    );

    const 错误报告 = await request(app)
      .get(`/api/v2/import/tasks/${执行.body.results.taskId}/errors.csv`)
      .expect(200);
    expect(错误报告.headers["content-type"]).toContain("text/csv");
    expect(错误报告.text).toContain("与第 2 行数据重复");

    const 全失败文件 = 生成Excel([
      客户表头,
      [`${客户名称}-全失败`, "", "制造", "", "", "", "", "江苏省南京市导入路4号"],
    ]);
    const 全失败 = await request(app)
      .post("/api/v2/import/registrations/execute")
      .attach("file", 全失败文件, {
        filename: "客户报备全失败导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(422);
    expect(全失败.body).toMatchObject({ success: false, code: "V2_IMPORT_ALL_FAILED" });
    expect(全失败.body.results.taskId).toBeTruthy();

    const 全失败任务 = await request(app)
      .get(`/api/v2/import/tasks/${全失败.body.results.taskId}`)
      .expect(200);
    expect(全失败任务.body.task.status).toBe("failed");
    expect(全失败任务.body.task.totalCount).toBe(1);
    expect(全失败任务.body.task.failedCount).toBe(1);
  });

  it("员工导入预览提前拦截已有登录账号和重复联系电话", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const 样本 = await pool.query<{
        username: string;
        phone: string;
        partner_name: string;
      }>(
        `
        SELECT u.username::text AS username, COALESCE(u.phone, '') AS phone,
               p.partner_name
        FROM iam.users u
        JOIN iam.user_roles ur ON ur.user_id = u.id
        JOIN iam.roles r ON r.id = ur.role_id AND r.role_code = 'partner_admin'
        JOIN channel.partner_members pm ON pm.user_id = u.id AND pm.archived_at IS NULL
        JOIN channel.partners p ON p.id = pm.partner_id AND p.status_code = 'active'
        WHERE u.status_code = 'active' AND COALESCE(u.phone, '') <> ''
        ORDER BY u.username::text
        LIMIT 1
        `,
      );
      const row = 样本.rows[0];
      expect(row).toBeTruthy();
      if (!row) return;

      const batch = `staff_preview_${Date.now()}`;
      const file = 生成Excel([
        ["登录账号*", "员工姓名*", "所属渠道商名称*", "密码*", "手机号", "邮箱", "状态"],
        [row.username, `${batch}-重复账号`, row.partner_name, "LrCRM@2026!", "", "", "正常"],
        [
          `${batch}-phone`,
          `${batch}-重复手机`,
          row.partner_name,
          "LrCRM@2026!",
          row.phone,
          "",
          "正常",
        ],
        [`${batch}-missing`, `${batch}-缺失渠道`, "", "LrCRM@2026!", "", "", "正常"],
      ]);
      const 预览 = await request(app)
        .post("/api/v2/import/staff/preview")
        .attach("file", file, {
          filename: "员工导入重复校验.xlsx",
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
        .expect(200);

      expect(预览.body.errorCount).toBe(3);
      expect(预览.body.preview[0]?.errors.join("；")).toContain("已被其他账号使用");
      expect(预览.body.preview[1]?.errors.join("；")).toContain("联系电话已被账号");
      expect(预览.body.preview[2]?.errors.join("；")).toContain("缺少必填字段：所属渠道商名称");
    } finally {
      await pool.end();
    }
  });

  it("超级管理员执行新员工导入时进入待审批并保留操作人与留痕", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const { 渠道商名称 } = await 读取可导入负责人(app);
    const 超级管理员 = await 创建超级管理员会话(app);
    const 批次 = `staff_import_${Date.now()}`;
    const 登录账号 = 批次.slice(-64);
    const 手机号 = `136${String(Date.now()).slice(-8)}`;
    const 文件 = 生成Excel([
      ["登录账号*", "员工姓名*", "所属渠道商名称*", "密码*", "手机号", "邮箱", "状态"],
      [登录账号, `${批次}-导入员工`, 渠道商名称, "LrCRM@2026!", 手机号, "", "正常"],
    ]);

    const 执行 = await 超级管理员
      .post("/api/v2/import/staff/execute")
      .attach("file", 文件, {
        filename: "员工合法导入.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      })
      .expect(200);
    expect(执行.body.results).toMatchObject({ success: 1, failed: 0 });

    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const 账号 = await pool.query<{
        user_id: string;
        username: string;
        status_code: string;
        extra_status: string;
        member_status: string;
        approval_id: string;
        approval_status: string;
        event_code: string;
        event_type: string;
      }>(
        `
        SELECT u.id::text AS user_id, u.username::text AS username, u.status_code,
          u.extra_json->>'status' AS extra_status, pm.status_code AS member_status, a.id::text AS approval_id,
          a.status_code AS approval_status, e.event_code, outbox.event_type
        FROM iam.users u
        JOIN channel.partner_members pm ON pm.user_id = u.id AND pm.archived_at IS NULL
        JOIN ops.approvals a ON a.target_id = u.id AND a.target_type = 'user'
        JOIN ops.approval_events e ON e.approval_id = a.id AND e.event_code = 'submit'
        JOIN ops.outbox_events outbox ON outbox.aggregate_id = a.id
        WHERE lower(u.username::text)=lower($1)
        ORDER BY a.created_at DESC
        LIMIT 1
        `,
        [登录账号],
      );
      const 审批 = 账号.rows[0];
      expect(审批).toMatchObject({
        username: 登录账号,
        status_code: "disabled",
        extra_status: "pending",
        member_status: "disabled",
        approval_status: "pending",
        event_code: "submit",
        event_type: "iam.account.approval.pending",
      });

      const 审计 = await pool.query<{ message: string }>(
        `
        SELECT message
        FROM audit.audit_logs
        WHERE target_type = 'channel_member' AND target_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [审批?.user_id || ""],
      );
      expect(审计.rows[0]?.message).toContain("渠道成员已新增");

      const 再次导入 = await 超级管理员
        .post("/api/v2/import/staff/execute")
        .attach("file", 文件, {
          filename: "员工合法导入重复执行.xlsx",
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
        .expect(200);
      expect(再次导入.body.results).toMatchObject({ success: 0, updated: 1, failed: 0 });
      const 重复留痕 = await pool.query<{ submit_count: string; outbox_count: string }>(
        `
        SELECT
          (SELECT COUNT(*) FROM ops.approval_events WHERE approval_id = $1::uuid AND event_code = 'submit') AS submit_count,
          (SELECT COUNT(*) FROM ops.outbox_events WHERE aggregate_id = $1::uuid AND event_type = 'iam.account.approval.pending') AS outbox_count
        `,
        [审批?.approval_id || ""],
      );
      expect(重复留痕.rows[0]).toMatchObject({ submit_count: "1", outbox_count: "1" });

      await 超级管理员
        .put(`/api/v2/pending-approvals/${审批?.approval_id}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(200);
      const 通过后 = await pool.query<{ status_code: string }>(
        "SELECT status_code FROM iam.users WHERE lower(username::text)=lower($1) LIMIT 1",
        [登录账号],
      );
      expect(通过后.rows[0]?.status_code).toBe("active");
    } finally {
      await pool.end();
    }
  });

  it("审计日志按V2维护页字段返回列表和详情", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 超级管理员 = await 创建超级管理员会话(app);
    const 列表 = await 超级管理员.get("/api/v2/audit-logs?pageSize=5").expect(200);

    expect(列表.body.success).toBe(true);
    expect(Array.isArray(列表.body.data)).toBe(true);
    expect(列表.body.total).toBeGreaterThan(0);
    const 第一条 = 列表.body.data[0] as { id: string };
    expect(第一条).toHaveProperty("created_at");
    expect(第一条).toHaveProperty("module");
    expect(第一条).toHaveProperty("action");
    expect(第一条).toHaveProperty("result");

    const 详情 = await 超级管理员.get(`/api/v2/audit-logs/${第一条.id}`).expect(200);
    expect(详情.body.success).toBe(true);
    expect(详情.body.data.id).toBe(第一条.id);
  });

  it("渠道简介、分销层级和工作量规则按V2路径写入PostgreSQL，订单调价必须校验区管身份", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 超级管理员 = await 创建超级管理员会话(app);
    const 渠道商列表 = await request(app).get("/api/v2/partners?pageSize=1").expect(200);
    const 渠道商 = 渠道商列表.body.data[0] as { id: string };
    expect(渠道商.id).toBeTruthy();

    const 简介 = await request(app).get(`/api/v2/partners/${渠道商.id}/profile`).expect(200);
    expect(简介.body.success).toBe(true);
    const 保存简介 = await request(app)
      .put(`/api/v2/partners/${渠道商.id}/profile`)
      .send({ address: "阶段9自动验收地址", verified: true })
      .expect(200);
    expect(保存简介.body.data.address).toBe("阶段9自动验收地址");

    const 层级 = await request(app)
      .put(`/api/v2/partners/${渠道商.id}/level`)
      .send({ partnerLevel: "none", parentPartnerIds: [] })
      .expect(200);
    expect(层级.body.data.partnerLevel).toBe("none");

    const 新规则 = await 超级管理员
      .post("/api/v2/workload/rules")
      .send({ productType: "EPP", minPoints: 260001, maxPoints: null, personDays: 18 })
      .expect(200);
    expect(新规则.body.success).toBe(true);
    await 超级管理员.delete(`/api/v2/workload/rules/${新规则.body.data.id}`).expect(200);

    const 订单列表 = await request(app).get("/api/v2/orders?pageSize=1").expect(200);
    const 订单 = 订单列表.body.data[0] as { id: string; amount?: number; total?: number };
    if (订单?.id) {
      const 伪造操作人 = await request(app)
        .put(`/api/v2/orders/${订单.id}/price-adjust`)
        .send({
          newAmount: Number(订单.amount || 订单.total || 1),
          adjustmentReason: "阶段9自动验收",
          operatorId: "admin_sd",
        })
        .expect(403);
      expect(伪造操作人.body.success).toBe(false);

      const 伪造页面令牌 = await request(app)
        .put(`/api/v2/orders/${订单.id}/price-adjust`)
        .set(
          "Authorization",
          `Bearer v2.${Buffer.from("admin_sd", "utf8").toString("base64url")}.forged`,
        )
        .send({
          newAmount: Number(订单.amount || 订单.total || 1),
          adjustmentReason: "阶段9伪造令牌验收",
        })
        .expect(403);
      expect(伪造页面令牌.body.success).toBe(false);
    }
  });

  it("区管提交企业管理员生成审批待办，账号待审批禁用，超管通过后启用", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 序号 = Date.now();
    const 渠道商编号 = `PARTNER-ADMIN-APPROVAL-${序号}`;
    const 企业管理员账号 = `partner_admin_pending_${序号}`;
    const 渠道联系电话 = `137${String(序号).slice(-8)}`;
    const 员工电话 = `138${String(序号).slice(-8)}`;

    try {
      await request(app)
        .post("/api/v2/partners")
        .send({
          id: 渠道商编号,
          name: `区管审批验收渠道商-${序号}`,
          city: "深圳市",
          contact: "验收负责人",
          phone: 渠道联系电话,
          status: "active",
        })
        .expect(200);

      const 创建 = await request(app)
        .post(`/api/v2/partners/${渠道商编号}/staff`)
        .send({
          username: 企业管理员账号,
          name: "区管待审批企业管理员",
          role: "partner_admin",
          accountRole: "partner_admin",
          staffRole: "企业管理员",
          password: "123456",
          phone: 员工电话,
          status: "pending",
          createdBy: "region_admin_test",
          createdByRole: "admin",
        })
        .expect(200);
      expect(创建.body.success).toBe(true);

      const 详情 = await request(app).get(`/api/v2/partners/${渠道商编号}`).expect(200);
      const 员工 = 查找员工(详情.body.data, 企业管理员账号);
      expect(员工?.status).toBe("pending");

      const 审批查询 = await pool.query<{
        approval_type_code: string;
        target_type: string;
        status_code: string;
        extra_json: Record<string, unknown>;
      }>(
        `
        SELECT a.approval_type_code, a.target_type, a.status_code, a.extra_json
        FROM ops.approvals a
        JOIN iam.users u ON u.id = a.target_id
        WHERE u.username::text = $1
        ORDER BY a.created_at DESC
        LIMIT 1
        `,
        [企业管理员账号],
      );
      const 审批记录 = 审批查询.rows[0];
      expect(审批记录).toBeTruthy();
      expect(审批记录?.approval_type_code).toBe("partner_admin");
      expect(审批记录?.target_type).toBe("user");
      expect(审批记录?.status_code).toBe("pending");
      expect(审批记录?.extra_json?.type).toBe("partner_admin");
      expect(审批记录?.extra_json?.targetName).toBe("区管待审批企业管理员");

      const 事件查询 = await pool.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count
        FROM ops.approval_events e
        JOIN ops.approvals a ON a.id = e.approval_id
        JOIN iam.users u ON u.id = a.target_id
        WHERE u.username::text = $1 AND e.event_code = 'submit'
        `,
        [企业管理员账号],
      );
      expect(Number(事件查询.rows[0]?.count || 0)).toBeGreaterThan(0);

      const 提醒发件箱查询 = await pool.query<{ event_type: string; aggregate_type: string }>(
        `
        SELECT outbox.event_type, outbox.aggregate_type
        FROM ops.outbox_events outbox
        JOIN ops.approvals approval ON approval.id = outbox.aggregate_id
        JOIN iam.users user_account ON user_account.id = approval.target_id
        WHERE user_account.username::text = $1
          AND outbox.event_type = 'iam.account.approval.pending'
        ORDER BY outbox.created_at DESC
        LIMIT 1
        `,
        [企业管理员账号],
      );
      expect(提醒发件箱查询.rows[0]).toEqual({
        event_type: "iam.account.approval.pending",
        aggregate_type: "approval",
      });

      const 待审批列表 = await request(app)
        .get("/api/v2/pending-approvals?pageSize=100")
        .expect(200);
      const 匹配 = (待审批列表.body.data as Array<Record<string, unknown>>).find(
        (item) => item.username === 企业管理员账号 && item.type === "partner_admin",
      );
      expect(匹配).toBeTruthy();
      expect(匹配?.status).toBe("pending");
      const 审批ID = String(匹配?.approvalId || 匹配?.id || "");

      const 通过 = await request(app)
        .put(`/api/v2/pending-approvals/${审批ID}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(200);
      expect(通过.body.success).toBe(true);

      const 通过后详情 = await request(app).get(`/api/v2/partners/${渠道商编号}`).expect(200);
      expect(查找员工(通过后详情.body.data, 企业管理员账号)?.status).toBe("active");

      const 用户状态 = await pool.query<{ status_code: string; extra_status: string | null }>(
        "SELECT status_code, extra_json->>'status' AS extra_status FROM iam.users WHERE username::text = $1",
        [企业管理员账号],
      );
      const 用户行 = 用户状态.rows[0];
      expect(用户行?.status_code).toBe("active");
      expect(用户行?.extra_status).toBe("active");

      const 成员状态 = await pool.query<{ status_code: string }>(
        `
        SELECT pm.status_code
        FROM channel.partner_members pm
        JOIN iam.users u ON u.id = pm.user_id
        WHERE u.username::text = $1
        LIMIT 1
        `,
        [企业管理员账号],
      );
      expect(成员状态.rows[0]?.status_code).toBe("active");
    } finally {
      await pool.end();
    }
  });

  it("区管提交普通员工生成审批待办，超管驳回后账号禁用", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 序号 = Date.now();
    const 渠道商编号 = `PARTNER-STAFF-APPROVAL-${序号}`;
    const 员工账号 = `staff_pending_${序号}`;
    const 渠道联系电话 = `139${String(序号).slice(-8)}`;
    const 员工电话 = `137${String(序号).slice(-8)}`;

    try {
      await request(app)
        .post("/api/v2/partners")
        .send({
          id: 渠道商编号,
          name: `区管员工审批验收渠道商-${序号}`,
          city: "深圳市",
          contact: "验收负责人",
          phone: 渠道联系电话,
          status: "active",
        })
        .expect(200);

      const 创建 = await request(app)
        .post(`/api/v2/partners/${渠道商编号}/staff`)
        .send({
          username: 员工账号,
          name: "区管待审批员工",
          role: "staff",
          accountRole: "staff",
          staffRole: "销售代表",
          password: "123456",
          phone: 员工电话,
          status: "pending",
          createdBy: "region_admin_test",
          createdByRole: "admin",
        })
        .expect(200);
      expect(创建.body.success).toBe(true);

      const 详情 = await request(app).get(`/api/v2/partners/${渠道商编号}`).expect(200);
      expect(查找员工(详情.body.data, 员工账号)?.status).toBe("pending");

      const 审批查询 = await pool.query<{
        approval_type_code: string;
        status_code: string;
        extra_json: Record<string, unknown>;
      }>(
        `
        SELECT a.approval_type_code, a.status_code, a.extra_json
        FROM ops.approvals a
        JOIN iam.users u ON u.id = a.target_id
        WHERE u.username::text = $1
        ORDER BY a.created_at DESC
        LIMIT 1
        `,
        [员工账号],
      );
      const 审批记录 = 审批查询.rows[0];
      expect(审批记录).toBeTruthy();
      expect(审批记录?.approval_type_code).toBe("staff");
      expect(审批记录?.status_code).toBe("pending");

      const 提醒发件箱查询 = await pool.query<{ event_type: string; aggregate_type: string }>(
        `
        SELECT outbox.event_type, outbox.aggregate_type
        FROM ops.outbox_events outbox
        JOIN ops.approvals approval ON approval.id = outbox.aggregate_id
        JOIN iam.users user_account ON user_account.id = approval.target_id
        WHERE user_account.username::text = $1
          AND outbox.event_type = 'iam.account.approval.pending'
        ORDER BY outbox.created_at DESC
        LIMIT 1
        `,
        [员工账号],
      );
      expect(提醒发件箱查询.rows[0]).toEqual({
        event_type: "iam.account.approval.pending",
        aggregate_type: "approval",
      });

      const 待审批列表 = await request(app)
        .get("/api/v2/pending-approvals?pageSize=100")
        .expect(200);
      const 匹配 = (待审批列表.body.data as Array<Record<string, unknown>>).find(
        (item) => item.username === 员工账号 && item.type === "staff",
      );
      expect(匹配).toBeTruthy();
      const 审批ID = String(匹配?.approvalId || 匹配?.id || "");

      const 驳回 = await request(app)
        .put(`/api/v2/pending-approvals/${审批ID}`)
        .send({ action: "reject", approvedBy: "验收超管", remark: "验收驳回" })
        .expect(200);
      expect(驳回.body.success).toBe(true);

      const 用户状态 = await pool.query<{ status_code: string; extra_status: string | null }>(
        "SELECT status_code, extra_json->>'status' AS extra_status FROM iam.users WHERE username::text = $1",
        [员工账号],
      );
      const 用户行 = 用户状态.rows[0];
      expect(用户行?.status_code).toBe("disabled");
      expect(用户行?.extra_status).toBe("rejected");

      const 驳回后审批状态 = await pool.query<{ status_code: string; event_code: string }>(
        `
        SELECT a.status_code, e.event_code
        FROM ops.approvals a
        JOIN ops.approval_events e ON e.approval_id = a.id
        JOIN iam.users u ON u.id = a.target_id
        WHERE u.username::text = $1 AND e.event_code = 'reject'
        ORDER BY e.event_at DESC
        LIMIT 1
        `,
        [员工账号],
      );
      expect(驳回后审批状态.rows[0]?.status_code).toBe("rejected");
      expect(驳回后审批状态.rows[0]?.event_code).toBe("reject");

      const 重新提交 = await request(app)
        .put(`/api/v2/pending-approvals/${审批ID}`)
        .send({ action: "resubmit", approvedBy: "验收超管" })
        .expect(200);
      expect(重新提交.body.success).toBe(true);

      const 重新提交待办 = await pool.query<{ id: string; status_code: string }>(
        `
        SELECT a.id::text AS id, a.status_code
        FROM ops.approvals a
        JOIN iam.users u ON u.id = a.target_id
        WHERE u.username::text = $1
        ORDER BY a.updated_at DESC
        LIMIT 1
        `,
        [员工账号],
      );
      expect(重新提交待办.rows[0]?.status_code).toBe("pending");

      const 重新提交事件 = await pool.query<{ event_code: string }>(
        `
        SELECT e.event_code
        FROM ops.approval_events e
        WHERE e.approval_id = $1::uuid AND e.event_code = 'resubmit'
        ORDER BY e.event_at DESC
        LIMIT 1
        `,
        [重新提交待办.rows[0]?.id || ""],
      );
      expect(重新提交事件.rows[0]?.event_code).toBe("resubmit");

      const 通过 = await request(app)
        .put(`/api/v2/pending-approvals/${String(重新提交待办.rows[0]?.id || "")}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(200);
      expect(通过.body.success).toBe(true);

      const 通过后状态 = await pool.query<{
        approval_status: string;
        user_status: string;
        member_status: string;
        event_code: string;
      }>(
        `
        SELECT a.status_code AS approval_status, u.status_code AS user_status,
          pm.status_code AS member_status, e.event_code
        FROM ops.approvals a
        JOIN iam.users u ON u.id = a.target_id
        JOIN channel.partner_members pm ON pm.user_id = u.id AND pm.partner_id = a.applicant_partner_id
        JOIN ops.approval_events e ON e.approval_id = a.id AND e.event_code = 'approve'
        WHERE u.username::text = $1
        ORDER BY e.event_at DESC
        LIMIT 1
        `,
        [员工账号],
      );
      expect(通过后状态.rows[0]?.approval_status).toBe("approved");
      expect(通过后状态.rows[0]?.user_status).toBe("active");
      expect(通过后状态.rows[0]?.member_status).toBe("active");
      expect(通过后状态.rows[0]?.event_code).toBe("approve");

      const 重复通过 = await request(app)
        .put(`/api/v2/pending-approvals/${String(重新提交待办.rows[0]?.id || "")}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(409);
      expect(重复通过.body.error).toContain("已处理");
    } finally {
      await pool.end();
    }
  });

  it("提交待审核渠道商时在同一业务链路写入渠道商审核提醒发件箱事件", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 序号 = Date.now();
    const 渠道商编号 = `PARTNER-PENDING-REMINDER-${序号}`;

    try {
      const 区域查询 = await pool.query<{ region_name: string }>(
        "SELECT region_name FROM org.regions WHERE status_code = 'active' ORDER BY region_level DESC LIMIT 1",
      );
      const 区域名称 = 区域查询.rows[0]?.region_name;
      if (!区域名称) throw new Error("未找到可用于渠道商审批验收的启用区域。");
      const 创建 = await request(app)
        .post("/api/v2/partners")
        .send({
          id: 渠道商编号,
          name: `渠道商审核提醒验收-${序号}`,
          region: 区域名称,
          city: "深圳市",
          contact: "验收负责人",
          phone: `136${String(序号).slice(-8)}`,
          status: "pending",
        })
        .expect(200);
      expect(创建.body.success).toBe(true);
      expect(创建.body.data.status).toBe("pending");

      const 待审批渠道商导入文件 = 生成Excel([
        ["渠道商名称*", "合作级别", "所在区域*", "所在城市*", "联系人", "联系电话"],
        [
          `渠道商审核提醒验收-${序号}`,
          "gold",
          区域名称,
          "深圳市",
          "导入更新负责人",
          `136${String(序号).slice(-8)}`,
        ],
      ]);
      await request(app)
        .post("/api/v2/import/partners/execute")
        .attach("file", 待审批渠道商导入文件, {
          filename: "待审批渠道商导入.xlsx",
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
        .expect(200);
      const 导入后状态 = await pool.query<{ status_code: string }>(
        "SELECT status_code FROM channel.partners WHERE v2_source_id = $1",
        [渠道商编号],
      );
      expect(导入后状态.rows[0]?.status_code).toBe("pending");

      const 新渠道商名称 = `渠道商批量导入审批-${序号}`;
      const 新渠道商导入文件 = 生成Excel([
        ["渠道商名称*", "合作级别", "所在区域*", "所在城市*", "联系人", "联系电话"],
        [
          新渠道商名称,
          "gold",
          区域名称,
          "深圳市",
          "批量导入负责人",
          `139${String(序号).slice(-8)}`,
        ],
      ]);
      const 新渠道商导入 = await request(app)
        .post("/api/v2/import/partners/execute")
        .attach("file", 新渠道商导入文件, {
          filename: "新渠道商批量导入审批.xlsx",
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
        .expect(200);
      expect(新渠道商导入.body.results).toMatchObject({ success: 1, failed: 0 });
      expect(新渠道商导入.body.results.rows[0]?.message).toContain("待审批");

      const 新渠道商留痕 = await pool.query<{
        partner_status: string;
        approval_id: string;
        approval_status: string;
        event_code: string;
        outbox_event: string;
      }>(
        `
        SELECT partner.status_code AS partner_status, approval.id::text AS approval_id,
          approval.status_code AS approval_status, event.event_code,
          outbox.event_type AS outbox_event
        FROM channel.partners partner
        JOIN ops.approvals approval ON approval.target_id = partner.id AND approval.target_type = 'partner'
        JOIN ops.approval_events event ON event.approval_id = approval.id AND event.event_code = 'submit'
        JOIN ops.outbox_events outbox ON outbox.aggregate_id = approval.id
        WHERE partner.partner_name = $1
        ORDER BY approval.created_at DESC
        LIMIT 1
        `,
        [新渠道商名称],
      );
      expect(新渠道商留痕.rows[0]).toMatchObject({
        partner_status: "pending",
        approval_status: "pending",
        event_code: "submit",
        outbox_event: "channel.partner.approval.pending",
      });
      const 新渠道商审计 = await pool.query<{ message: string; action_code: string }>(
        `
        SELECT message, action_code
        FROM audit.audit_logs
        WHERE target_type = 'partner'
          AND target_name = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [新渠道商名称],
      );
      expect(新渠道商审计.rows[0]).toMatchObject({
        action_code: "partner.create",
        message: "批量导入新增渠道商，已提交审批",
      });

      await request(app)
        .put(`/api/v2/pending-approvals/${新渠道商留痕.rows[0]?.approval_id}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(200);
      const 新渠道商通过后 = await pool.query<{ status_code: string }>(
        "SELECT status_code FROM channel.partners WHERE partner_name = $1",
        [新渠道商名称],
      );
      expect(新渠道商通过后.rows[0]?.status_code).toBe("active");

      const 业务创建 = await request(app)
        .post("/api/registrations")
        .send({
          customer: `待审批渠道商不可用客户-${序号}`,
          partnerId: 渠道商编号,
          contact: "验收联系人",
          phone: `135${String(序号).slice(-8)}`,
        })
        .expect(400);
      expect(业务创建.body.error.message).toContain("所选渠道商不存在");

      const 待审批渠道商员工导入文件 = 生成Excel([
        ["登录账号*", "员工姓名*", "所属渠道商名称*", "密码*", "手机号", "邮箱", "状态"],
        [
          `pending_partner_staff_${序号}`,
          "待审批渠道商员工",
          `渠道商审核提醒验收-${序号}`,
          "LrCRM@2026!",
          `137${String(序号).slice(-8)}`,
          `pending_partner_staff_${序号}@example.com`,
          "启用",
        ],
      ]);
      const 待审批渠道商员工导入预览 = await request(app)
        .post("/api/v2/import/staff/preview")
        .attach("file", 待审批渠道商员工导入文件, {
          filename: "待审批渠道商员工导入.xlsx",
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
        .expect(200);
      expect(待审批渠道商员工导入预览.body.errorCount).toBe(1);
      expect(待审批渠道商员工导入预览.body.preview[0]?.errors).toContain(
        `渠道商“渠道商审核提醒验收-${序号}”不存在。`,
      );

      const 结果 = await pool.query<{
        event_type: string;
        aggregate_type: string;
        status_code: string;
        partner_status: string;
        region_name: string | null;
      }>(
        `
        SELECT outbox.event_type, outbox.aggregate_type, approval.status_code,
          partner.status_code AS partner_status, region.region_name
        FROM ops.outbox_events outbox
        JOIN ops.approvals approval ON approval.id = outbox.aggregate_id
        JOIN channel.partners partner ON partner.id = approval.target_id
        LEFT JOIN org.regions region ON region.id = partner.region_id
        WHERE partner.v2_source_id = $1
          AND outbox.event_type = 'channel.partner.approval.pending'
        ORDER BY outbox.created_at DESC
        LIMIT 1
        `,
        [渠道商编号],
      );
      expect(结果.rows[0]).toEqual({
        event_type: "channel.partner.approval.pending",
        aggregate_type: "approval",
        status_code: "pending",
        partner_status: "pending",
        region_name: 区域名称,
      });

      const 待审批列表 = await request(app)
        .get("/api/v2/pending-approvals?pageSize=100")
        .expect(200);
      const 待审批渠道商 = (待审批列表.body.data as Array<Record<string, unknown>>).find(
        (item) => item.type === "partner" && item.targetPartnerId === 渠道商编号,
      );
      expect(待审批渠道商?.status).toBe("pending");
      expect(待审批渠道商?.region).toBe(区域名称);

      const 审批编号 = String(待审批渠道商?.approvalId || "");
      expect(审批编号).not.toBe("");
      await request(app)
        .put(`/api/v2/pending-approvals/${审批编号}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(200);
      await request(app)
        .put(`/api/v2/pending-approvals/${审批编号}`)
        .send({ action: "approve", approvedBy: "验收超管" })
        .expect(409);

      const 审批后状态 = await pool.query<{
        approval_status: string;
        partner_status: string;
      }>(
        `
        SELECT approval.status_code AS approval_status, partner.status_code AS partner_status
        FROM ops.approvals approval
        JOIN channel.partners partner ON partner.id = approval.target_id
        WHERE approval.id = $1::uuid
        `,
        [审批编号],
      );
      expect(审批后状态.rows[0]).toEqual({ approval_status: "approved", partner_status: "active" });
    } finally {
      await pool.end();
    }
  });

  it("区域管理员可新建本区域待审批渠道商，超管提交后本区域列表和审批中心均可见", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 区域管理员 = request.agent(app);
    const 超级管理员 = request.agent(app);
    const 序号 = Date.now();
    const 区管渠道商编号 = `PARTNER-REGION-VISIBLE-${序号}`;
    const 超管渠道商编号 = `PARTNER-REGION-APPROVAL-${序号}`;

    const 区管登录 = await 区域管理员
      .post("/api/v2/auth/login")
      .send({ username: "admin_sd", password: "LrCRM@2026!" })
      .expect(200);
    const 区域名称 = String(区管登录.body.user.region || "");
    expect(区域名称).not.toBe("");

    const 区管创建 = await 区域管理员
      .post("/api/v2/partners")
      .send({
        id: 区管渠道商编号,
        name: `区域可见渠道商-${序号}`,
        // 即使前端伪造区域，服务端也必须使用区管账号所属区域。
        region: "伪造跨区域",
        city: "济南市",
        contact: "验收负责人",
        phone: `135${String(序号).slice(-8)}`,
      })
      .expect(200);
    expect(区管创建.body.data).toMatchObject({ status: "pending", region: 区域名称 });

    const 区域渠道详情 = await 区域管理员.get(`/api/v2/partners/${区管渠道商编号}`).expect(200);
    expect(区域渠道详情.body.data).toMatchObject({ status: "pending", region: 区域名称 });

    await 超级管理员
      .post("/api/v2/auth/login")
      .send({ username: "liulonghai", password: "LrCRM@2026!" })
      .expect(200);
    const 创建 = await 超级管理员
      .post("/api/v2/partners")
      .send({
        id: 超管渠道商编号,
        name: `区域可见渠道商-${序号}`,
        region: 区域名称,
        city: "济南市",
        contact: "验收负责人",
        phone: `135${String(序号).slice(-8)}`,
        status: "pending",
      })
      .expect(200);
    expect(创建.body.data.status).toBe("pending");

    const 区管列表 = await 区域管理员.get("/api/v2/partners?pageSize=1000").expect(200);
    const 区管可见渠道商 = (区管列表.body.data as Array<Record<string, unknown>>).find(
      (item) => item.id === 超管渠道商编号,
    );
    expect(区管可见渠道商).toMatchObject({ region: 区域名称, status: "pending" });

    const 超管列表 = await 超级管理员.get("/api/v2/partners?pageSize=1000").expect(200);
    expect(
      (超管列表.body.data as Array<Record<string, unknown>>).some(
        (item) => item.id === 超管渠道商编号,
      ),
    ).toBe(true);

    const 审批中心 = await 超级管理员.get("/api/v2/pending-approvals?pageSize=1000").expect(200);
    const 审批任务 = (审批中心.body.data as Array<Record<string, unknown>>).find(
      (item) => item.type === "partner" && item.targetPartnerId === 超管渠道商编号,
    );
    const 审批编号 = String(审批任务?.approvalId || "");
    expect(审批任务).toMatchObject({ status: "pending", region: 区域名称 });
    expect(审批编号).not.toBe("");

    await 超级管理员
      .put(`/api/v2/pending-approvals/${审批编号}`)
      .send({ action: "approve", approvedBy: "验收超管" })
      .expect(200);
    const 审批后列表 = await 超级管理员.get("/api/v2/partners?pageSize=1000").expect(200);
    expect(
      (审批后列表.body.data as Array<Record<string, unknown>>).find(
        (item) => item.id === 超管渠道商编号,
      ),
    ).toMatchObject({ status: "active" });
    const 审批后档案 = await 超级管理员
      .get(`/api/v2/partners/${超管渠道商编号}/profile`)
      .expect(200);
    expect(审批后档案.body.data.status).toBe("active");
  });

  it("渠道核心档案、合作级别与分销层级按服务端区域和关系校验写入", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const 超级管理员 = request.agent(app);
    const 区域管理员 = request.agent(app);
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 序号 = Date.now();
    const 渠道编号列表: string[] = [];
    let 区域名称 = "";

    const 创建渠道 = async (
      id: string,
      region: string,
      partnerLevel: "none" | "primary" | "secondary" = "none",
      parentPartnerIds: string[] = [],
    ) => {
      const 响应 = await 超级管理员
        .post("/api/v2/partners")
        .send({
          id,
          name: id,
          region,
          city: "南京市",
          contact: "渠道负责人",
          phone: `136${String(序号).slice(-8)}`,
          partnerLevel,
          parentPartnerIds,
        })
        .expect(200);
      渠道编号列表.push(id);
      return 响应;
    };

    try {
      const 区管登录 = await 区域管理员
        .post("/api/v2/auth/login")
        .send({ username: "admin_sd", password: "LrCRM@2026!" })
        .expect(200);
      区域名称 = String(区管登录.body.user.region || "");
      expect(区域名称).not.toBe("");
      await 超级管理员
        .post("/api/v2/auth/login")
        .send({ username: "liulonghai", password: "LrCRM@2026!" })
        .expect(200);

      const 一级甲 = `PARTNER-MAINT-PRIMARY-A-${序号}`;
      const 一级乙 = `PARTNER-MAINT-PRIMARY-B-${序号}`;
      const 二级 = `PARTNER-MAINT-SECONDARY-${序号}`;
      const 跨区域 = `PARTNER-MAINT-CROSS-REGION-${序号}`;
      const 独立 = `PARTNER-MAINT-STANDALONE-${序号}`;
      await 创建渠道(一级甲, 区域名称, "primary");
      await 创建渠道(一级乙, 区域名称, "primary");
      await 创建渠道(跨区域, "跨区域验收", "primary");

      const 二级创建 = await 创建渠道(二级, 区域名称, "secondary", [一级甲, 一级乙]);
      expect(二级创建.body.data).toMatchObject({
        partnerLevel: "secondary",
        parentPartnerIds: expect.arrayContaining([一级甲, 一级乙]),
      });

      // 历史一级渠道可能仍为 none 主档值，但有效下级关系必须继续支撑一级身份和上级选择。
      const 一级甲UUID = await pool.query<{ id: string }>(
        "SELECT id::text AS id FROM channel.partners WHERE v2_source_id = $1",
        [一级甲],
      );
      await pool.query(
        "UPDATE channel.partners SET partner_level_code = 'none' WHERE id = $1::uuid",
        [一级甲UUID.rows[0]!.id],
      );
      const 历史一级档案 = await 区域管理员.get(`/api/v2/partners/${一级甲}/profile`).expect(200);
      expect(历史一级档案.body.data).toMatchObject({
        partnerLevel: "primary",
        childPartnerCount: 1,
      });
      await 区域管理员
        .put(`/api/v2/partners/${二级}/level`)
        .send({
          cooperationLevel: "none",
          partnerLevel: "secondary",
          parentPartnerIds: [一级甲],
        })
        .expect(200);
      const 历史一级保存 = await 区域管理员
        .put(`/api/v2/partners/${一级甲}/level`)
        .send({ cooperationLevel: "none", partnerLevel: "primary", parentPartnerIds: [] })
        .expect(200);
      expect(历史一级保存.body.data.partnerLevel).toBe("primary");

      // 新建不能复用已有编号覆盖其他渠道商。
      const 编号冲突 = await 超级管理员
        .post("/api/v2/partners")
        .send({ id: 一级甲, name: `${一级甲}-覆盖尝试`, region: 区域名称 })
        .expect(409);
      expect(编号冲突.body.success).toBe(false);
      expect(JSON.stringify(编号冲突.body)).toContain("编号");
      const 一级甲详情 = await 超级管理员.get(`/api/v2/partners/${一级甲}`).expect(200);
      expect(一级甲详情.body.data.partnerName).toBe(一级甲);

      // 区管可以维护本区域档案，但不能猜编号读取或维护其他区域渠道。
      const 档案保存 = await 区域管理员
        .put(`/api/v2/partners/${一级甲}/profile`)
        .send({
          address: "南京市验收路 1 号",
          cooperationBackground: "渠道合作背景验收",
          agencyBrands: ["联软"],
          typicalCustomers: ["验收客户"],
          customerIndustries: ["金融"],
          techServiceType: "full",
        })
        .expect(200);
      expect(档案保存.body.data).toMatchObject({
        address: "南京市验收路 1 号",
        cooperationBackground: "渠道合作背景验收",
        techServiceType: "full",
      });
      const 档案读取 = await 区域管理员.get(`/api/v2/partners/${一级甲}/profile`).expect(200);
      expect(档案读取.body.data).toMatchObject({
        address: "南京市验收路 1 号",
        cooperationBackground: "渠道合作背景验收",
        techServiceType: "full",
      });
      const 非法技术服务商类型 = await 区域管理员
        .put(`/api/v2/partners/${一级甲}/profile`)
        .send({ techServiceType: "delivery" })
        .expect(400);
      expect(非法技术服务商类型.body.error).toContain("技术服务商类型");
      await 区域管理员.get(`/api/v2/partners/${跨区域}/profile`).expect(403);
      await 区域管理员
        .put(`/api/v2/partners/${跨区域}/profile`)
        .send({ address: "跨区域覆盖" })
        .expect(403);
      await 区域管理员
        .put(`/api/v2/partners/${跨区域}/level`)
        .send({ partnerLevel: "primary", parentPartnerIds: [] })
        .expect(403);

      const 层级保存 = await 区域管理员
        .put(`/api/v2/partners/${二级}/level`)
        .send({
          cooperationLevel: "gold",
          partnerLevel: "secondary",
          parentPartnerIds: [一级甲, 一级乙],
        })
        .expect(200);
      expect(层级保存.body.data).toMatchObject({
        cooperationLevel: "gold",
        partnerLevel: "secondary",
      });
      expect(层级保存.body.data.parentPartnerIds).toEqual(expect.arrayContaining([一级甲, 一级乙]));

      await 创建渠道(独立, 区域名称, "primary");
      const 自绑 = await 区域管理员
        .put(`/api/v2/partners/${独立}/level`)
        .send({ partnerLevel: "secondary", parentPartnerIds: [独立] })
        .expect(400);
      expect(自绑.body.error).toContain("自身");
      await 区域管理员
        .put(`/api/v2/partners/${二级}/level`)
        .send({ partnerLevel: "secondary", parentPartnerIds: [] })
        .expect(400);
      const 跨区域上级 = await 区域管理员
        .put(`/api/v2/partners/${二级}/level`)
        .send({ partnerLevel: "secondary", parentPartnerIds: [跨区域] })
        .expect(400);
      expect(跨区域上级.body.error).toContain("同区域");
      const 有下级转二级 = await 区域管理员
        .put(`/api/v2/partners/${一级甲}/level`)
        .send({ partnerLevel: "secondary", parentPartnerIds: [一级乙] })
        .expect(409);
      expect(有下级转二级.body.error).toContain("下级");

      const 审计 = await pool.query<{ action_code: string }>(
        `SELECT DISTINCT action_code
         FROM audit.audit_logs
         WHERE target_id = ANY($1::text[]) AND result_code = 'success'`,
        [渠道编号列表],
      );
      const 动作 = 审计.rows.map((row) => row.action_code);
      expect(动作).toEqual(
        expect.arrayContaining([
          "partner.create",
          "partner.profile.update",
          "partner.level.update",
        ]),
      );
    } finally {
      if (渠道编号列表.length) {
        const 渠道UUID = await pool.query<{ id: string }>(
          "SELECT id::text AS id FROM channel.partners WHERE v2_source_id = ANY($1::text[])",
          [渠道编号列表],
        );
        const ids = 渠道UUID.rows.map((row) => row.id);
        if (ids.length) {
          await pool.query(
            "DELETE FROM channel.partner_relations WHERE parent_partner_id = ANY($1::uuid[]) OR child_partner_id = ANY($1::uuid[])",
            [ids],
          );
          await pool.query("DELETE FROM channel.partners WHERE id = ANY($1::uuid[])", [ids]);
        }
      }
      await pool.end();
    }
  });

  it("渠道商名称、合作状态与期限可维护，弃用渠道被归属候选排除并禁止新增报备", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 超级管理员 = await 创建超级管理员会话(app);
    const 序号 = Date.now();
    const 主渠道 = `PARTNER-COOP-MAIN-${序号}`;
    const 弃用上级 = `PARTNER-COOP-DEPRECATED-${序号}`;
    const 子渠道 = `PARTNER-COOP-CHILD-${序号}`;
    const 渠道编号列表 = [主渠道, 弃用上级, 子渠道];
    const 上海日期 = (偏移天数 = 0): string => {
      const 部分 = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const 值 = Object.fromEntries(部分.map((项) => [项.type, 项.value]));
      const 日期 = new Date(`${值.year}-${值.month}-${值.day}T00:00:00Z`);
      日期.setUTCDate(日期.getUTCDate() + 偏移天数);
      return 日期.toISOString().slice(0, 10);
    };

    try {
      const 区域结果 = await pool.query<{ id: string; region_name: string }>(
        `
        SELECT id::text AS id, region_name
        FROM org.regions
        WHERE status_code = 'active' AND region_level = 'region'
        ORDER BY region_name, id
        LIMIT 1
        `,
      );
      const 区域 = 区域结果.rows[0];
      if (!区域) throw new Error("未找到可用于渠道合作状态测试的启用区域。");
      const 联系电话 = `139${String(序号).slice(-8)}`;

      const 创建 = await 超级管理员
        .post("/api/v2/partners")
        .send({
          id: 主渠道,
          name: `合作状态验收渠道-${序号}`,
          region: 区域.region_name,
          city: "南京市",
          contact: "验收负责人",
          phone: 联系电话,
          partnerLevel: "primary",
        })
        .expect(200);
      expect(创建.body.data).toMatchObject({
        cooperationStatus: "active",
        cooperationLevelExpired: true,
      });

      const 新名称 = `合作状态验收渠道更名-${序号}`;
      const 名称保存 = await 超级管理员
        .put(`/api/v2/partners/${主渠道}/profile`)
        .send({ name: 新名称 })
        .expect(200);
      expect(名称保存.body.data.partnerName).toBe(新名称);
      await 超级管理员.put(`/api/v2/partners/${主渠道}/profile`).send({ name: "" }).expect(400);
      await 超级管理员
        .put(`/api/v2/partners/${主渠道}/profile`)
        .send({ name: "名".repeat(121) })
        .expect(400);

      const 今天 = 上海日期();
      await 超级管理员
        .put(`/api/v2/partners/${主渠道}/level`)
        .send({
          partnerLevel: "primary",
          parentPartnerIds: [],
          cooperationStatus: "active",
          cooperationStartDate: 今天,
          cooperationEndDate: "",
        })
        .expect(400);
      await 超级管理员
        .put(`/api/v2/partners/${主渠道}/level`)
        .send({
          partnerLevel: "primary",
          parentPartnerIds: [],
          cooperationStatus: "active",
          cooperationStartDate: 上海日期(1),
          cooperationEndDate: 今天,
        })
        .expect(400);

      const 有效期限 = await 超级管理员
        .put(`/api/v2/partners/${主渠道}/level`)
        .send({
          partnerLevel: "primary",
          parentPartnerIds: [],
          cooperationStatus: "active",
          cooperationStartDate: 今天,
          cooperationEndDate: 今天,
        })
        .expect(200);
      expect(有效期限.body.data).toMatchObject({
        cooperationStatus: "active",
        cooperationStatusName: "合作中",
        cooperationLevelExpired: false,
      });

      const 已过期期限 = await 超级管理员
        .put(`/api/v2/partners/${主渠道}/level`)
        .send({
          partnerLevel: "primary",
          parentPartnerIds: [],
          cooperationStatus: "active",
          cooperationStartDate: 上海日期(-2),
          cooperationEndDate: 上海日期(-1),
        })
        .expect(200);
      expect(已过期期限.body.data.cooperationLevelExpired).toBe(true);

      const 弃用 = await 超级管理员
        .put(`/api/v2/partners/${主渠道}/level`)
        .send({
          partnerLevel: "primary",
          parentPartnerIds: [],
          cooperationStatus: "deprecated",
          cooperationStartDate: 今天,
          cooperationEndDate: 今天,
        })
        .expect(200);
      expect(弃用.body.data).toMatchObject({
        cooperationStatus: "deprecated",
        cooperationStatusName: "弃用",
      });

      const 列表 = await 超级管理员
        .get(`/api/stage9/partners?keyword=${encodeURIComponent(新名称)}&pageSize=10`)
        .expect(200);
      const 列表行 = (列表.body.data.数据 as Array<{ 原始数据?: Record<string, unknown> }>).find(
        (项) => 项.原始数据?.cooperationStatus === "deprecated",
      );
      expect(列表行).toBeDefined();
      expect(列表行?.原始数据?.cooperationStartDate).toBe(今天);
      expect(列表行?.原始数据?.cooperationEndDate).toBe(今天);

      const 归属候选 = await 超级管理员
        .get(`/api/opportunities/assignment-options?regionId=${区域.id}`)
        .expect(200);
      expect(
        (归属候选.body.data.primaryPartners as Array<{ partnerId: string }>).some(
          (项) => 项.partnerId === 主渠道,
        ),
      ).toBe(false);

      const 新增报备 = await 超级管理员
        .post("/api/v2/registrations")
        .send({
          customer: `弃用渠道拦截客户-${序号}`,
          creditCode: `91370000${String(序号).slice(-10)}`,
          contact: "验收联系人",
          phone: "13800000000",
          partnerId: 主渠道,
          region: 区域.region_name,
        })
        .expect(409);
      expect(JSON.stringify(新增报备.body)).toContain("已弃用");

      await 超级管理员
        .post("/api/v2/partners")
        .send({
          id: 弃用上级,
          name: `弃用上级渠道-${序号}`,
          region: 区域.region_name,
          city: "南京市",
          contact: "验收负责人",
          phone: `137${String(序号).slice(-8)}`,
          partnerLevel: "primary",
        })
        .expect(200);
      await 超级管理员
        .put(`/api/v2/partners/${弃用上级}/level`)
        .send({
          partnerLevel: "primary",
          parentPartnerIds: [],
          cooperationStatus: "deprecated",
          cooperationStartDate: 今天,
          cooperationEndDate: 今天,
        })
        .expect(200);
      const 绑定弃用上级 = await 超级管理员
        .post("/api/v2/partners")
        .send({
          id: 子渠道,
          name: `子渠道-${序号}`,
          region: 区域.region_name,
          city: "南京市",
          contact: "验收负责人",
          phone: `136${String(序号).slice(-8)}`,
          partnerLevel: "secondary",
          parentPartnerIds: [弃用上级],
        })
        .expect(400);
      expect(JSON.stringify(绑定弃用上级.body)).toContain("合作中");
    } finally {
      const 渠道UUID = await pool.query<{ id: string }>(
        "SELECT id::text AS id FROM channel.partners WHERE v2_source_id = ANY($1::text[]) OR partner_code = ANY($1::text[])",
        [渠道编号列表],
      );
      const ids = 渠道UUID.rows.map((row) => row.id);
      if (ids.length) {
        await pool.query(
          "DELETE FROM channel.partner_relations WHERE parent_partner_id = ANY($1::uuid[]) OR child_partner_id = ANY($1::uuid[])",
          [ids],
        );
        await pool.query("DELETE FROM channel.partners WHERE id = ANY($1::uuid[])", [ids]);
      }
      await pool.end();
    }
  });

  it("渠道商员工禁用后保留在团队中，删除后逻辑归档且保留角色与证书历史", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    try {
      const 序号 = Date.now();
      const 渠道商编号 = `PARTNER-STAFF-DELETE-${序号}`;
      const 员工账号 = `staff_delete_${序号}`;
      const 渠道联系电话 = `135${String(序号).slice(-8)}`;
      const 员工电话 = `136${String(序号).slice(-8)}`;

      await request(app)
        .post("/api/v2/partners")
        .send({
          id: 渠道商编号,
          name: `删除员工验收渠道商-${序号}`,
          city: "深圳市",
          contact: "验收负责人",
          phone: 渠道联系电话,
          status: "active",
        })
        .expect(200);

      const 创建员工结果 = await request(app).post(`/api/v2/partners/${渠道商编号}/staff`).send({
        username: 员工账号,
        name: "删除员工验收账号",
        role: "staff",
        accountRole: "staff",
        staffRole: "销售代表",
        password: "123456",
        phone: 员工电话,
        status: "active",
      });
      expect(创建员工结果.status, JSON.stringify(创建员工结果.body)).toBe(200);

      const 创建后详情 = await request(app).get(`/api/v2/partners/${渠道商编号}`).expect(200);
      expect(查找员工(创建后详情.body.data, 员工账号)?.status).toBe("active");

      const 待归档成员 = await pool.query<{ member_id: string; user_id: string }>(
        `SELECT pm.id::text AS member_id,pm.user_id::text AS user_id
       FROM channel.partner_members pm
       JOIN iam.users u ON u.id=pm.user_id
       WHERE pm.partner_id=(SELECT id FROM channel.partners WHERE v2_source_id=$1 OR partner_code=$1 LIMIT 1)
         AND lower(u.username::text)=lower($2)`,
        [渠道商编号, 员工账号],
      );
      if (!待归档成员.rows[0]) throw new Error("未找到待归档的渠道成员关系。");
      const 证书名称 = `归档保留证书-${序号}`;
      const 证书 = await pool.query<{ id: string }>(
        `INSERT INTO org.certification_templates(template_code,template_name,status_code)
       VALUES($1,$2,'active') RETURNING id::text AS id`,
        [`ARCHIVE-CERT-${序号}`, 证书名称],
      );
      await pool.query(
        `INSERT INTO org.member_certifications(
         user_id,certification_template_id,certificate_no,issued_on,status_code
       ) VALUES($1::uuid,$2::uuid,$3,current_date,'active')`,
        [待归档成员.rows[0].user_id, 证书.rows[0]?.id, `ARCHIVE-NO-${序号}`],
      );

      const 删除前事实 = await pool.query<{
        member_id: string;
        role_count: number;
        certification_count: number;
      }>(
        `SELECT pm.id::text AS member_id,
         (SELECT count(*)::int FROM org.member_business_roles m WHERE m.partner_member_id=pm.id) AS role_count,
         (SELECT count(*)::int FROM org.member_certifications c WHERE c.user_id=pm.user_id) AS certification_count
       FROM channel.partner_members pm
       JOIN iam.users u ON u.id=pm.user_id
       WHERE pm.partner_id=(SELECT id FROM channel.partners WHERE v2_source_id=$1 OR partner_code=$1 LIMIT 1)
         AND lower(u.username::text)=lower($2)`,
        [渠道商编号, 员工账号],
      );
      expect(删除前事实.rows[0]?.member_id).toBeTruthy();
      const 删除前记录 = 删除前事实.rows[0];
      if (!删除前记录) throw new Error("未找到待归档的渠道成员关系。");
      expect(删除前记录.role_count).toBeGreaterThan(0);
      expect(删除前记录.certification_count).toBe(1);

      await request(app)
        .put(`/api/v2/partners/${渠道商编号}/staff/${员工账号}/status`)
        .send({ status: "inactive" })
        .expect(200);

      const 禁用后详情 = await request(app).get(`/api/v2/partners/${渠道商编号}`).expect(200);
      expect(查找员工(禁用后详情.body.data, 员工账号)?.status).toBe("inactive");

      const 删除结果 = await request(app)
        .delete(`/api/v2/partners/${渠道商编号}/staff/${员工账号}`)
        .expect(200);
      expect(删除结果.body.data).toMatchObject({ deleted: true, partnerId: 渠道商编号 });

      const 删除后详情 = await request(app).get(`/api/v2/partners/${渠道商编号}`).expect(200);
      expect(查找员工(删除后详情.body.data, 员工账号)).toBeUndefined();

      const 删除后事实 = await pool.query<{
        member_id: string;
        member_status: string;
        archived_at: Date | null;
        archive_reason: string | null;
        user_status: string;
        role_count: number;
        certification_count: number;
        audit_count: number;
      }>(
        `SELECT pm.id::text AS member_id,pm.status_code AS member_status,pm.archived_at,pm.archive_reason,
         u.status_code AS user_status,
         (SELECT count(*)::int FROM org.member_business_roles m WHERE m.partner_member_id=pm.id) AS role_count,
         (SELECT count(*)::int FROM org.member_certifications c WHERE c.user_id=pm.user_id) AS certification_count,
         (SELECT count(*)::int FROM audit.audit_logs a
          WHERE a.target_type='channel_member' AND a.target_id=pm.id::text
            AND a.action_code='channel_member.archived') AS audit_count
       FROM channel.partner_members pm
       JOIN iam.users u ON u.id=pm.user_id
       WHERE pm.id=$1::uuid`,
        [删除前记录.member_id],
      );
      expect(删除后事实.rows[0]).toMatchObject({
        member_id: 删除前记录.member_id,
        member_status: "disabled",
        archive_reason: "渠道商管理移除成员",
        user_status: "disabled",
        role_count: 删除前记录.role_count,
        certification_count: 删除前记录.certification_count,
        audit_count: 1,
      });
      expect(删除后事实.rows[0]?.archived_at).toBeInstanceOf(Date);
    } finally {
      await pool.end();
    }
  });

  it("归档一个渠道成员关系时，存在其他有效渠道关系的账号保持启用并切换兼容渠道", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 序号 = Date.now();
    const 渠道一 = `PARTNER-ARCHIVE-A-${序号}`;
    const 渠道二 = `PARTNER-ARCHIVE-B-${序号}`;
    const 员工账号 = `staff_multi_partner_${序号}`;
    const 员工电话 = `134${String(序号).slice(-8)}`;
    try {
      for (const [渠道编号, 名称后缀] of [
        [渠道一, "一"],
        [渠道二, "二"],
      ]) {
        await request(app)
          .post("/api/v2/partners")
          .send({
            id: 渠道编号,
            name: `多渠道归档验收渠道${名称后缀}-${序号}`,
            city: "深圳市",
            contact: "验收负责人",
            phone: `133${String(序号 + (名称后缀 === "一" ? 0 : 1)).slice(-8)}`,
            status: "active",
          })
          .expect(200);
        await request(app)
          .post(`/api/v2/partners/${渠道编号}/staff`)
          .send({
            username: 员工账号,
            name: "多渠道归档验收员工",
            role: "staff",
            accountRole: "staff",
            staffRole: "销售代表",
            password: "123456",
            phone: 员工电话,
            status: "active",
          })
          .expect(200);
      }

      await request(app).delete(`/api/v2/partners/${渠道一}/staff/${员工账号}`).expect(200);
      const 账号事实 = await pool.query<{
        status_code: string;
        partner_id: string | null;
        active_memberships: number;
        archived_memberships: number;
      }>(
        `SELECT u.status_code,u.extra_json->>'partnerId' AS partner_id,
           (SELECT count(*)::int FROM channel.partner_members pm
            WHERE pm.user_id=u.id AND pm.status_code='active' AND pm.archived_at IS NULL) AS active_memberships,
           (SELECT count(*)::int FROM channel.partner_members pm
            WHERE pm.user_id=u.id AND pm.archived_at IS NOT NULL) AS archived_memberships
         FROM iam.users u WHERE lower(u.username::text)=lower($1)`,
        [员工账号],
      );
      expect(账号事实.rows[0]).toMatchObject({
        status_code: "active",
        partner_id: 渠道二,
        active_memberships: 1,
        archived_memberships: 1,
      });
    } finally {
      await pool.end();
    }
  });
});

function 生成Excel(rows: unknown[][]): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "导入数据");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

async function 读取可导入负责人(app: ReturnType<typeof 创建应用>) {
  const 渠道商列表 = await request(app).get("/api/v2/partners?pageSize=1000").expect(200);
  const 渠道商 = (渠道商列表.body.data as Array<Record<string, unknown>>).find(
    (item) =>
      Array.isArray(item.staff) &&
      item.staff.some((staff) => staff?.name && staff.status !== "deleted"),
  );
  const 员工记录 = Array.isArray(渠道商?.staff)
    ? (渠道商.staff.find((staff) => staff?.name && staff.status !== "deleted") as
        { name?: string } | undefined)
    : undefined;
  if (!渠道商?.name || !员工记录?.name) {
    throw new Error("未找到可用于导入验收的渠道商员工。");
  }
  return { 渠道商名称: String(渠道商.name), 员工姓名: String(员工记录.name) };
}

function 查找员工(partner: { staff?: Array<Record<string, unknown>> }, username: string) {
  return partner.staff?.find((staff) => String(staff.username || "") === username);
}
