import { randomUUID } from "node:crypto";

import { 创建测试环境变量 } from "@lianruan/testing";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { 创建密码散列 } from "../src/auth-routes.js";
import { 创建应用 } from "../src/index.js";
import { 创建组织数据服务 } from "../src/org-store.js";
import { 执行审计维护删除 } from "./审计维护清理.js";

const 密码散列 = 创建密码散列("LrCRM@2026!", Buffer.from("0123456789abcdef"));
const 环境变量 = 创建测试环境变量({
  V3_DELIVERY_AUTH_ENABLED: "true",
  V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
  V3_ORGANIZATION_ENABLED: "true",
  V3_ORGANIZATION_WRITE_ENABLED: "true",
  V3_DELIVERY_AUTH_USERS_JSON: JSON.stringify([
    {
      username: "org_integration_admin",
      displayName: "组织集成测试超管",
      roleName: "超级管理员",
      passwordHash: 密码散列,
      defaultPath: "/unified",
      allowedPaths: ["/unified", "/admin"],
    },
  ]),
});

const 测试数据库地址 = 环境变量.DATABASE_URL;
if (!测试数据库地址) {
  throw new Error("组织集成测试必须配置 PostgreSQL DATABASE_URL。");
}

const 连接池 = new Pool({ connectionString: 测试数据库地址 });
const 前缀 = "r02_" + Date.now();
const 大区名称 = "测试大区-" + 前缀;
const 区域名称 = "测试区域-" + 前缀;
let 渠道商Id = "";
let 大区Id = "";
let 区域Id = "";
let 渠道成员Id = "";
let 渠道用户Id = "";
let 证书模板Id = "";
let 业务角色Id = "";

async function 登录Cookie(app: ReturnType<typeof 创建应用>): Promise<string> {
  const 登录 = await request(app)
    .post("/api/auth/login")
    .send({ username: "org_integration_admin", password: "LrCRM@2026!" })
    .expect(200);
  const cookie = 登录.headers["set-cookie"]?.[0];
  if (!cookie) throw new Error("登录未返回会话 Cookie");
  return cookie;
}

beforeAll(async () => {
  await 连接池.query(
    "INSERT INTO iam.users(username,display_name,status_code) VALUES('org_integration_admin','组织集成测试超管','active') ON CONFLICT (username) DO UPDATE SET status_code='active'",
  );
  const 超管 = await 连接池.query<{ id: string }>(
    "SELECT id::text AS id FROM iam.users WHERE username='org_integration_admin'",
  );
  await 连接池.query(
    "INSERT INTO iam.password_credentials(user_id,password_hash,algorithm,must_change_password) VALUES($1::uuid,$2,'scrypt',false) ON CONFLICT (user_id) DO UPDATE SET password_hash=EXCLUDED.password_hash",
    [超管.rows[0]!.id, 密码散列],
  );
  await 连接池.query(
    "INSERT INTO iam.user_roles(user_id,role_id) SELECT $1::uuid,id FROM iam.roles WHERE role_code='superadmin' ON CONFLICT DO NOTHING",
    [超管.rows[0]!.id],
  );
  const 大区 = await 连接池.query<{ id: string }>(
    "INSERT INTO org.regions(region_code,region_name,region_level) VALUES($1,$2,'big_region') RETURNING id::text AS id",
    [前缀 + "_big", 大区名称],
  );
  大区Id = 大区.rows[0]!.id;
  const 区域 = await 连接池.query<{ id: string }>(
    "INSERT INTO org.regions(region_code,region_name,parent_region_id,region_level) VALUES($1,$2,$3::uuid,'region') RETURNING id::text AS id",
    [前缀 + "_region", 区域名称, 大区Id],
  );
  区域Id = 区域.rows[0]!.id;
  const 渠道 = await 连接池.query<{ id: string }>(
    "INSERT INTO channel.partners(partner_code,partner_name,normalized_name,partner_level_code,region_id,status_code) VALUES($1,'测试渠道商',$1,'none',$2::uuid,'active') RETURNING id::text AS id",
    [前缀 + "_p", 区域Id],
  );
  渠道商Id = 渠道.rows[0]!.id;
  const 用户 = await 连接池.query<{ id: string }>(
    "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,'测试渠道用户','active') RETURNING id::text AS id",
    [前缀 + "_user"],
  );
  渠道用户Id = 用户.rows[0]!.id;
  const 成员 = await 连接池.query<{ id: string }>(
    "INSERT INTO channel.partner_members(partner_id,user_id,member_role_code,status_code) VALUES($1::uuid,$2::uuid,'staff','active') RETURNING id::text AS id",
    [渠道商Id, 渠道用户Id],
  );
  渠道成员Id = 成员.rows[0]!.id;
  const 模板 = await 连接池.query<{ id: string }>(
    "INSERT INTO org.certification_templates(template_code,template_name,category,status_code) VALUES($1,'测试证书','other','active') RETURNING id::text AS id",
    [前缀 + "_cert"],
  );
  证书模板Id = 模板.rows[0]!.id;
  const 角色 = await 连接池.query<{ id: string }>(
    "INSERT INTO org.business_roles(role_code,role_name,domain_code,category,linked_certification_template_id) VALUES($1,'测试售前','channel','pre_sales',$2::uuid) RETURNING id::text AS id",
    [前缀 + "_role", 证书模板Id],
  );
  业务角色Id = 角色.rows[0]!.id;
});

afterAll(async () => {
  await 连接池
    .query("DELETE FROM org.member_business_roles WHERE id=$1::uuid", [业务角色Id])
    .catch(() => {});
  await 连接池
    .query("DELETE FROM org.member_certifications WHERE certification_template_id=$1::uuid", [
      证书模板Id,
    ])
    .catch(() => {});
  await 连接池
    .query("DELETE FROM org.business_roles WHERE id=$1::uuid", [业务角色Id])
    .catch(() => {});
  await 连接池
    .query("DELETE FROM org.certification_templates WHERE id=$1::uuid", [证书模板Id])
    .catch(() => {});
  await 连接池
    .query("DELETE FROM channel.partner_members WHERE id=$1::uuid", [渠道成员Id])
    .catch(() => {});
  await 连接池.query("DELETE FROM iam.users WHERE id=$1::uuid", [渠道用户Id]).catch(() => {});
  await 连接池.query("DELETE FROM channel.partners WHERE id=$1::uuid", [渠道商Id]).catch(() => {});
  await 连接池
    .query("DELETE FROM org.regions WHERE id IN ($1::uuid,$2::uuid)", [区域Id, 大区Id])
    .catch(() => {});
  const 超管 = await 连接池.query<{ id: string }>(
    "SELECT id::text AS id FROM iam.users WHERE username='org_integration_admin'",
  );
  if (超管.rows[0]) {
    await 连接池
      .query("DELETE FROM iam.user_roles WHERE user_id=$1::uuid", [超管.rows[0].id])
      .catch(() => {});
    await 连接池
      .query("DELETE FROM iam.password_credentials WHERE user_id=$1::uuid", [超管.rows[0].id])
      .catch(() => {});
    await 连接池
      .query("DELETE FROM iam.users WHERE id=$1::uuid", [超管.rows[0].id])
      .catch(() => {});
  }
  await 连接池.end();
});

describe("组织架构 R02 渠道组织与证书业务角色解耦", () => {
  it("历史账号固定禁止物理删除，账号、角色和登录凭据均保留", async () => {
    const 管理员 = await 连接池.query<{ id: string }>(
      `
      INSERT INTO iam.users(username,display_name,status_code)
      VALUES('admin','内置超级管理员','active')
      ON CONFLICT (username) DO UPDATE SET status_code='active'
      RETURNING id::text AS id
      `,
    );
    const 管理员Id = 管理员.rows[0]!.id;
    await 连接池.query(
      "INSERT INTO iam.user_roles(user_id,role_id) SELECT $1::uuid,id FROM iam.roles WHERE role_code='superadmin' ON CONFLICT DO NOTHING",
      [管理员Id],
    );

    const 待删除用户 = await 连接池.query<{ id: string }>(
      "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,'待删除超级管理员','active') RETURNING id::text AS id",
      [前缀 + "_delete_superadmin"],
    );
    const 待删除用户Id = 待删除用户.rows[0]!.id;
    await 连接池.query(
      "INSERT INTO iam.password_credentials(user_id,password_hash,algorithm,must_change_password) VALUES($1::uuid,$2,'scrypt',false)",
      [待删除用户Id, 密码散列],
    );
    await 连接池.query(
      "INSERT INTO iam.user_roles(user_id,role_id) SELECT $1::uuid,id FROM iam.roles WHERE role_code='superadmin'",
      [待删除用户Id],
    );

    const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
    for (const username of ["org_integration_admin", "admin"]) {
      await expect(
        服务.删除用户(待删除用户Id, {
          username,
          requestId: 前缀 + "_physical_delete_disabled_" + username,
        }),
      ).rejects.toMatchObject({ code: "ORG_PHYSICAL_DELETE_DISABLED", statusCode: 409 });
    }
    const 清理结果 = await 连接池.query<{ 用户数: string; 角色数: string; 凭据数: string }>(
      `
      SELECT
        (SELECT count(*)::text FROM iam.users WHERE id=$1::uuid) AS "用户数",
        (SELECT count(*)::text FROM iam.user_roles WHERE user_id=$1::uuid) AS "角色数",
        (SELECT count(*)::text FROM iam.password_credentials WHERE user_id=$1::uuid) AS "凭据数"
      `,
      [待删除用户Id],
    );
    expect(清理结果.rows[0]).toEqual({ 用户数: "1", 角色数: "1", 凭据数: "1" });
  });

  it("渠道组织树成员携带所属渠道商名称", async () => {
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);
    const 树 = await request(app).get("/api/org/channel-tree").set("Cookie", cookie).expect(200);
    const 序列化 = JSON.stringify(树.body.data);
    expect(序列化).toContain("测试渠道商");
    expect(序列化).toContain(前缀 + "_p");
    expect(序列化).toContain("测试渠道用户");
  });

  it("渠道组织树不把渠道商挂到大区，并隐藏没有下辖区域的空大区", async () => {
    const 后缀 = randomUUID().slice(0, 8);
    const 大区渠道 = await 连接池.query<{ id: string }>(
      `
      INSERT INTO channel.partners(
        partner_code, partner_name, normalized_name, partner_level_code, region_id, status_code
      ) VALUES($1,$2,$1,'none',$3::uuid,'active')
      RETURNING id::text AS id
      `,
      [`${前缀}_big_partner_${后缀}`, `大区直挂渠道-${后缀}`, 大区Id],
    );
    const 空大区 = await 连接池.query<{ id: string }>(
      `
      INSERT INTO org.regions(region_code, region_name, region_level)
      VALUES($1,$2,'big_region') RETURNING id::text AS id
      `,
      [`${前缀}_empty_big_${后缀}`, `空测试大区-${后缀}`],
    );
    try {
      const app = 创建应用({ env: 环境变量 });
      const cookie = await 登录Cookie(app);
      const 树 = await request(app).get("/api/org/channel-tree").set("Cookie", cookie).expect(200);
      const roots = 树.body.data.items as Array<Record<string, unknown>>;
      const 当前大区 = roots.find((节点) => 节点.id === 大区Id);
      const 未分配 = roots.find((节点) => 节点.id === "unassigned");
      expect(当前大区).toBeTruthy();
      expect(
        (当前大区?.children as Array<Record<string, unknown>>).every(
          (节点) => 节点.type === "region",
        ),
      ).toBe(true);
      expect(JSON.stringify(未分配)).toContain(`大区直挂渠道-${后缀}`);
      expect(roots.some((节点) => 节点.id === 空大区.rows[0]?.id)).toBe(false);
    } finally {
      await 连接池.query("DELETE FROM channel.partners WHERE id=$1::uuid", [大区渠道.rows[0]?.id]);
      await 连接池.query("DELETE FROM org.regions WHERE id=$1::uuid", [空大区.rows[0]?.id]);
    }
  });

  it("真实 PostgreSQL 可读取渠道统一成员档案", async () => {
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);
    const 档案 = await request(app)
      .get("/api/org/channel-members/" + 渠道成员Id + "/profile")
      .set("Cookie", cookie)
      .expect(200);

    expect(档案.body.data).toMatchObject({
      id: 渠道成员Id,
      userId: 渠道用户Id,
      partnerId: 渠道商Id,
      partnerName: "测试渠道商",
      name: "测试渠道用户",
      businessRoleCode: "channel_sales",
    });
    expect(档案.body.data.certificationTemplates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 证书模板Id, templateName: "测试证书" }),
      ]),
    );
  });

  it("外部身份映射仅返回当前有效归属联软内部组织的人员", async () => {
    const 后缀 = randomUUID();
    const 内部组织 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code)
       VALUES($1,'外部身份映射内部组织','department','active') RETURNING id::text AS id`,
      [前缀 + "_identity_internal_unit_" + 后缀],
    );
    const 渠道组织 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.org_units(unit_code,unit_name,unit_type,channel_partner_id,status_code)
       VALUES($1,'外部身份映射渠道组织','channel_team',$2::uuid,'active') RETURNING id::text AS id`,
      [前缀 + "_identity_channel_unit_" + 后缀, 渠道商Id],
    );
    const 用户 = await 连接池.query<{ id: string; username: string }>(
      `INSERT INTO iam.users(username,display_name,status_code) VALUES
       ($1,'映射范围内部人员','active'),
       ($2,'映射范围渠道人员','active'),
       ($3,'映射范围历史人员','active'),
       ($4,'映射范围无任职人员','active')
       RETURNING id::text AS id,username::text AS username`,
      [
        前缀 + "_identity_internal_" + 后缀,
        前缀 + "_identity_channel_" + 后缀,
        前缀 + "_identity_expired_" + 后缀,
        前缀 + "_identity_unassigned_" + 后缀,
      ],
    );

    try {
      await 连接池.query(
        `INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary)
         VALUES($1::uuid,$2::uuid,NULL,true),($3::uuid,$4::uuid,NULL,true)`,
        [用户.rows[0]!.id, 内部组织.rows[0]!.id, 用户.rows[1]!.id, 渠道组织.rows[0]!.id],
      );
      await 连接池.query(
        `INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary,effective_at,expired_at)
         VALUES($1::uuid,$2::uuid,NULL,true,now()-interval '2 days',now()-interval '1 day')`,
        [用户.rows[2]!.id, 内部组织.rows[0]!.id],
      );

      const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
      const 查询结果 = (await 服务.查询外部身份映射({
        keyword: 前缀 + "_identity_",
        provider: "all",
        mappingStatus: "all",
        includeInactive: false,
        page: 1,
        pageSize: 20,
      })) as {
        items: Array<{ userId: string; username: string; internalOrgUnitName: string }>;
      };

      expect(查询结果.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            userId: 用户.rows[0]!.id,
            username: 用户.rows[0]!.username,
            internalOrgUnitName: "外部身份映射内部组织",
          }),
        ]),
      );
      expect(查询结果.items.some((项) => 项.userId === 用户.rows[1]!.id)).toBe(false);
      expect(查询结果.items.some((项) => 项.userId === 用户.rows[2]!.id)).toBe(false);
      expect(查询结果.items.some((项) => 项.userId === 用户.rows[3]!.id)).toBe(false);
    } finally {
      await 连接池.query("DELETE FROM org.staff_assignments WHERE user_id=ANY($1::uuid[])", [
        用户.rows.map((项) => 项.id),
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=ANY($1::uuid[])", [
        用户.rows.map((项) => 项.id),
      ]);
      await 连接池.query("DELETE FROM org.org_units WHERE id=ANY($1::uuid[])", [
        [内部组织.rows[0]!.id, 渠道组织.rows[0]!.id],
      ]);
    }
  });

  it("区域可编辑名称与父级（防环）", async () => {
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);
    const 更新 = await request(app)
      .put("/api/org/regions/" + 区域Id)
      .set("Cookie", cookie)
      .send({ regionName: 区域名称 + "-改名", rowVersion: 1 })
      .expect(200);
    expect(更新.body.data.regionName).toBe(区域名称 + "-改名");

    const 环 = await request(app)
      .put("/api/org/regions/" + 大区Id)
      .set("Cookie", cookie)
      .send({ parentRegionId: 区域Id, rowVersion: 1 })
      .expect(409);
    expect(环.body.error.code).toBe("ORG_REGION_PARENT_INVALID");
  });

  it("无岗位内部任职可调整到其他部门并执行行版本校验", async () => {
    const 用户 = await 连接池.query<{ id: string }>(
      "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,'内部调岗测试用户','active') RETURNING id::text AS id",
      [前缀 + "_assignment_user"],
    );
    const 用户Id = 用户.rows[0]!.id;
    const 部门一 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code) VALUES($1,'内部部门一','department','active') RETURNING id::text AS id",
      [前缀 + "_assignment_unit_1"],
    );
    const 部门二 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code) VALUES($1,'内部部门二','department','active') RETURNING id::text AS id",
      [前缀 + "_assignment_unit_2"],
    );
    const 任职 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary) VALUES($1::uuid,$2::uuid,NULL,true) RETURNING id::text AS id",
      [用户Id, 部门一.rows[0]!.id],
    );
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);

    try {
      const 更新 = await request(app)
        .put("/api/org/assignments/" + 任职.rows[0]!.id)
        .set("Cookie", cookie)
        .set("Idempotency-Key", 前缀 + "_assignment_update")
        .send({ orgUnitId: 部门二.rows[0]!.id, isPrimary: true, rowVersion: 1 })
        .expect(200);
      expect(更新.body.data).toMatchObject({
        orgUnitId: 部门二.rows[0]!.id,
        positionId: null,
        isPrimary: true,
        rowVersion: 2,
      });

      const 过期版本 = await request(app)
        .put("/api/org/assignments/" + 任职.rows[0]!.id)
        .set("Cookie", cookie)
        .send({ orgUnitId: 部门一.rows[0]!.id, isPrimary: true, rowVersion: 1 })
        .expect(409);
      expect(过期版本.body.error.code).toBe("ORG_VERSION_CONFLICT");
    } finally {
      await 连接池.query("DELETE FROM org.staff_assignments WHERE id=$1::uuid", [任职.rows[0]!.id]);
      await 连接池.query("DELETE FROM iam.users WHERE id=$1::uuid", [用户Id]);
      await 连接池.query("DELETE FROM org.org_units WHERE id IN ($1::uuid,$2::uuid)", [
        部门一.rows[0]!.id,
        部门二.rows[0]!.id,
      ]);
    }
  });

  it("区域管理账号调岗按部门名称补齐正式区域，未绑定部门拒绝调岗", async () => {
    const 后缀 = randomUUID();
    const 区域甲 = await 连接池.query<{ id: string; regionName: string }>(
      `INSERT INTO org.regions(region_code,region_name,parent_region_id,region_level)
       VALUES($1,$2,$3::uuid,'region') RETURNING id::text AS id,region_name AS "regionName"`,
      [前缀 + "_assignment_region_a_" + 后缀, "调岗测试区域甲-" + 后缀, 大区Id],
    );
    const 区域乙 = await 连接池.query<{ id: string; regionName: string }>(
      `INSERT INTO org.regions(region_code,region_name,parent_region_id,region_level)
       VALUES($1,$2,$3::uuid,'region') RETURNING id::text AS id,region_name AS "regionName"`,
      [前缀 + "_assignment_region_b_" + 后缀, "调岗测试区域乙-" + 后缀, 大区Id],
    );
    const 部门甲 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code)
       VALUES($1,$2,'department','active') RETURNING id::text AS id`,
      [前缀 + "_assignment_region_unit_a_" + 后缀, 区域甲.rows[0]!.regionName],
    );
    const 部门乙 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code)
       VALUES($1,$2,'department','active') RETURNING id::text AS id`,
      [前缀 + "_assignment_region_unit_b_" + 后缀, 区域乙.rows[0]!.regionName],
    );
    const 未绑定部门 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code)
       VALUES($1,$2,'department','active') RETURNING id::text AS id`,
      [前缀 + "_assignment_region_unit_unbound_" + 后缀, "未绑定区域部门-" + 后缀],
    );
    const 用户 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.users(username,display_name,status_code)
       VALUES($1,'调岗区域管理员','active') RETURNING id::text AS id`,
      [前缀 + "_assignment_region_manager_" + 后缀],
    );
    const 角色 = await 连接池.query<{ id: string }>(
      "SELECT id::text AS id FROM iam.roles WHERE role_code='region_manager' AND status_code='active'",
    );
    if (!角色.rows[0]) throw new Error("测试库缺少启用的区域管理员角色");
    await 连接池.query("INSERT INTO iam.user_roles(user_id,role_id) VALUES($1::uuid,$2::uuid)", [
      用户.rows[0]!.id,
      角色.rows[0]!.id,
    ]);
    const 任职 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary)
       VALUES($1::uuid,$2::uuid,NULL,true) RETURNING id::text AS id`,
      [用户.rows[0]!.id, 部门甲.rows[0]!.id],
    );
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);

    try {
      const 调岗 = await request(app)
        .put("/api/org/assignments/" + 任职.rows[0]!.id)
        .set("Cookie", cookie)
        .set("Idempotency-Key", 前缀 + "_assignment_region_update_" + 后缀)
        .send({ orgUnitId: 部门乙.rows[0]!.id, isPrimary: true, rowVersion: 1 })
        .expect(200);
      expect(调岗.body.data).toMatchObject({
        orgUnitId: 部门乙.rows[0]!.id,
        rowVersion: 2,
      });

      const 结果 = await 连接池.query<{ userRegionId: string; unitRegionId: string }>(
        `SELECT
           (SELECT region_id::text FROM iam.users WHERE id=$1::uuid) AS "userRegionId",
           (SELECT region_id::text FROM org.org_units WHERE id=$2::uuid) AS "unitRegionId"`,
        [用户.rows[0]!.id, 部门乙.rows[0]!.id],
      );
      expect(结果.rows[0]).toEqual({
        userRegionId: 区域乙.rows[0]!.id,
        unitRegionId: 区域乙.rows[0]!.id,
      });

      const 未绑定 = await request(app)
        .put("/api/org/assignments/" + 任职.rows[0]!.id)
        .set("Cookie", cookie)
        .set("Idempotency-Key", 前缀 + "_assignment_region_reject_" + 后缀)
        .send({ orgUnitId: 未绑定部门.rows[0]!.id, isPrimary: true, rowVersion: 2 })
        .expect(409);
      expect(未绑定.body.error.code).toBe("ORG_UNIT_REGION_UNBOUND");
      expect(未绑定.body.error.message).toContain("尚未绑定正式区域");

      const 回滚后 = await 连接池.query<{ orgUnitId: string; userRegionId: string }>(
        `SELECT
           (SELECT org_unit_id::text FROM org.staff_assignments WHERE id=$1::uuid) AS "orgUnitId",
           (SELECT region_id::text FROM iam.users WHERE id=$2::uuid) AS "userRegionId"`,
        [任职.rows[0]!.id, 用户.rows[0]!.id],
      );
      expect(回滚后.rows[0]).toEqual({
        orgUnitId: 部门乙.rows[0]!.id,
        userRegionId: 区域乙.rows[0]!.id,
      });
    } finally {
      await 连接池.query("DELETE FROM org.staff_assignments WHERE id=$1::uuid", [任职.rows[0]!.id]);
      await 连接池.query("DELETE FROM iam.user_roles WHERE user_id=$1::uuid", [用户.rows[0]!.id]);
      await 连接池.query("DELETE FROM iam.users WHERE id=$1::uuid", [用户.rows[0]!.id]);
      await 连接池.query("DELETE FROM org.org_units WHERE id=ANY($1::uuid[])", [
        [部门甲.rows[0]!.id, 部门乙.rows[0]!.id, 未绑定部门.rows[0]!.id],
      ]);
      await 连接池.query("DELETE FROM org.regions WHERE id=ANY($1::uuid[])", [
        [区域甲.rows[0]!.id, 区域乙.rows[0]!.id],
      ]);
    }
  });

  it("数据库约束触发器拒绝任职部门与岗位归属不一致", async () => {
    const 后缀 = randomUUID();
    const 用户 = await 连接池.query<{ id: string }>(
      "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,'任职一致性测试用户','active') RETURNING id::text AS id",
      [前缀 + "_assignment_trigger_" + 后缀],
    );
    const 部门一 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code) VALUES($1,'任职一致性部门一','department','active') RETURNING id::text AS id",
      [前缀 + "_assignment_trigger_unit_1_" + 后缀],
    );
    const 部门二 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.org_units(unit_code,unit_name,unit_type,status_code) VALUES($1,'任职一致性部门二','department','active') RETURNING id::text AS id",
      [前缀 + "_assignment_trigger_unit_2_" + 后缀],
    );
    const 岗位 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.positions(org_unit_id,position_code,position_name,status_code) VALUES($1::uuid,$2,'任职一致性岗位','active') RETURNING id::text AS id",
      [部门一.rows[0]!.id, 前缀 + "_assignment_trigger_position_" + 后缀],
    );
    const 客户端 = await 连接池.connect();

    try {
      await 客户端.query("BEGIN");
      await 客户端.query(
        "INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary) VALUES($1::uuid,$2::uuid,$3::uuid,true)",
        [用户.rows[0]!.id, 部门二.rows[0]!.id, 岗位.rows[0]!.id],
      );
      await expect(客户端.query("COMMIT")).rejects.toMatchObject({ code: "23514" });
    } finally {
      await 客户端.query("ROLLBACK").catch(() => undefined);
      客户端.release();
      await 连接池.query("DELETE FROM org.positions WHERE id=$1::uuid", [岗位.rows[0]!.id]);
      await 连接池.query("DELETE FROM org.org_units WHERE id IN ($1::uuid,$2::uuid)", [
        部门一.rows[0]!.id,
        部门二.rows[0]!.id,
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=$1::uuid", [用户.rows[0]!.id]);
    }
  });

  it("两个事务并发颁发同一证书时数据库只保留一份有效证书", async () => {
    const 后缀 = randomUUID();
    const 模板 = await 连接池.query<{ id: string }>(
      "INSERT INTO org.certification_templates(template_code,template_name,category,status_code) VALUES($1,'并发证书测试','other','active') RETURNING id::text AS id",
      [前缀 + "_concurrent_cert_" + 后缀],
    );
    const 客户端一 = await 连接池.connect();
    const 客户端二 = await 连接池.connect();
    const 颁发语句 = `INSERT INTO org.member_certifications(
      user_id,certification_template_id,issued_on,status_code
    ) VALUES($1::uuid,$2::uuid,current_date,'active')`;

    try {
      await Promise.all([客户端一.query("BEGIN"), 客户端二.query("BEGIN")]);
      await 客户端一.query(颁发语句, [渠道用户Id, 模板.rows[0]!.id]);
      const 第二次颁发 = 客户端二
        .query(颁发语句, [渠道用户Id, 模板.rows[0]!.id])
        .then(() => null)
        .catch((错误: unknown) => 错误);
      await 客户端一.query("COMMIT");
      const 并发错误 = await 第二次颁发;
      expect(并发错误).toMatchObject({ code: "23505" });
      await 客户端二.query("ROLLBACK");

      const 有效证书 = await 连接池.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM org.member_certifications
         WHERE user_id=$1::uuid AND certification_template_id=$2::uuid AND status_code='active'`,
        [渠道用户Id, 模板.rows[0]!.id],
      );
      expect(有效证书.rows[0]!.count).toBe(1);
    } finally {
      await 客户端一.query("ROLLBACK").catch(() => undefined);
      await 客户端二.query("ROLLBACK").catch(() => undefined);
      客户端一.release();
      客户端二.release();
      await 连接池.query(
        "DELETE FROM org.member_certifications WHERE certification_template_id=$1::uuid",
        [模板.rows[0]!.id],
      );
      await 连接池.query("DELETE FROM org.certification_templates WHERE id=$1::uuid", [
        模板.rows[0]!.id,
      ]);
    }
  });

  it("停用超管前保存完整角色快照，只允许其他有效超管接收且不改审批历史", async () => {
    const 后缀 = randomUUID();
    const 用户 = async (标识: string, 姓名: string) =>
      连接池.query<{ id: string }>(
        "INSERT INTO iam.users(username,display_name,status_code,region_id,offboarding_status) VALUES($1,$2,'active',$3::uuid,'active') RETURNING id::text AS id",
        [前缀 + "_" + 标识 + "_" + 后缀, 姓名, 区域Id],
      );
    const 目标 = await 用户("offboarding_target", "待停用超级管理员");
    const 超管接收人 = await 用户("offboarding_superadmin", "接收超级管理员");
    const 区管候选 = await 用户("offboarding_region", "同区域区管");
    const 目标Id = 目标.rows[0]!.id;
    const 超管接收人Id = 超管接收人.rows[0]!.id;
    const 区管候选Id = 区管候选.rows[0]!.id;
    await 连接池.query(
      `INSERT INTO iam.user_roles(user_id,role_id)
       SELECT $1::uuid,id FROM iam.roles WHERE role_code IN ('superadmin','region_manager')`,
      [目标Id],
    );
    await 连接池.query(
      "INSERT INTO iam.user_roles(user_id,role_id) SELECT $1::uuid,id FROM iam.roles WHERE role_code='superadmin'",
      [超管接收人Id],
    );
    await 连接池.query(
      "INSERT INTO iam.user_roles(user_id,role_id) SELECT $1::uuid,id FROM iam.roles WHERE role_code='region_manager'",
      [区管候选Id],
    );
    const 角色原值 = await 连接池.query<{ id: string; roleCode: string; roleName: string }>(
      `SELECT r.id::text AS id,r.role_code AS "roleCode",r.role_name AS "roleName"
       FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id
       WHERE ur.user_id=$1::uuid ORDER BY r.role_code`,
      [目标Id],
    );
    const 审批 = await 连接池.query<{ id: string }>(
      `INSERT INTO ops.approvals(
        approval_type_code,target_type,target_id,applicant_user_id,status_code,extra_json
      ) VALUES('organization-test','organization-test',$1::uuid,$1::uuid,'pending',$2::jsonb)
      RETURNING id::text AS id`,
      [目标Id, JSON.stringify({ testRun: 后缀 })],
    );
    const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
    let 交接单Id = "";

    try {
      const 预览 = (await 服务.预览离职影响(目标Id)) as {
        candidates: Array<{ id: string }>;
        requiresReplacement: boolean;
      };
      expect(预览.requiresReplacement).toBe(true);
      expect(预览.candidates.some((候选) => 候选.id === 超管接收人Id)).toBe(true);
      expect(预览.candidates.some((候选) => 候选.id === 区管候选Id)).toBe(false);

      const 结果 = (await 服务.发起离职交接(
        {
          userId: 目标Id,
          replacementUserId: 超管接收人Id,
          effectiveAt: new Date().toISOString(),
          reason: "超级管理员停用交接真实数据库验收",
          confirmationUsername: 前缀 + "_offboarding_target_" + 后缀,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_offboarding_role_snapshot_" + 后缀,
          role: "superadmin",
        },
      )) as { id: string };
      交接单Id = 结果.id;

      const 运行时角色 = await 连接池.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM iam.user_roles WHERE user_id=$1::uuid",
        [目标Id],
      );
      expect(运行时角色.rows[0]!.count).toBe(0);
      const 快照 = await 连接池.query<{ id: string; roleCode: string; roleName: string }>(
        `SELECT role_id::text AS id,role_code AS "roleCode",role_name AS "roleName"
         FROM org.offboarding_role_snapshots WHERE handover_id=$1::uuid ORDER BY role_code`,
        [交接单Id],
      );
      expect(快照.rows).toEqual(角色原值.rows);
      const 账号状态 = await 连接池.query<{ statusCode: string; offboardingStatus: string }>(
        `SELECT status_code AS "statusCode",offboarding_status AS "offboardingStatus"
         FROM iam.users WHERE id=$1::uuid`,
        [目标Id],
      );
      expect(账号状态.rows[0]).toEqual({
        statusCode: "disabled",
        offboardingStatus: "offboarding",
      });
      const 审批历史 = await 连接池.query<{ applicantUserId: string; statusCode: string }>(
        `SELECT applicant_user_id::text AS "applicantUserId",status_code AS "statusCode"
         FROM ops.approvals WHERE id=$1::uuid`,
        [审批.rows[0]!.id],
      );
      expect(审批历史.rows[0]).toEqual({ applicantUserId: 目标Id, statusCode: "pending" });
    } finally {
      await 连接池.query("DELETE FROM ops.approvals WHERE id=$1::uuid", [审批.rows[0]!.id]);
      if (交接单Id) {
        await 连接池.query("DELETE FROM ops.outbox_events WHERE aggregate_id=$1::uuid", [交接单Id]);
        await 执行审计维护删除(连接池, "target_id=$1", [交接单Id]);
        await 连接池.query("UPDATE iam.users SET offboarding_handover_id=NULL WHERE id=$1::uuid", [
          目标Id,
        ]);
        await 连接池.query("DELETE FROM org.offboarding_handover WHERE id=$1::uuid", [交接单Id]);
      }
      await 连接池.query("DELETE FROM iam.user_roles WHERE user_id=ANY($1::uuid[])", [
        [超管接收人Id, 区管候选Id],
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=ANY($1::uuid[])", [
        [目标Id, 超管接收人Id, 区管候选Id],
      ]);
    }
  });

  it("恢复账号只授予本次角色和任职，不回滚已交接负责人、审批历史或外部身份", async () => {
    const 后缀 = randomUUID();
    const 来源账号 = await 连接池.query<{ id: string; username: string; rowVersion: number }>(
      `INSERT INTO iam.users(username,display_name,status_code,region_id,offboarding_status)
       VALUES($1,'恢复账号验收来源','active',$2::uuid,'active')
       RETURNING id::text AS id,username::text AS username,row_version::int AS "rowVersion"`,
      [前缀 + "_reactivation_source_" + 后缀, 区域Id],
    );
    const 接收账号 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,region_id,offboarding_status)
       VALUES($1,'恢复账号验收接收人','active',$2::uuid,'active') RETURNING id::text AS id`,
      [前缀 + "_reactivation_recipient_" + 后缀, 区域Id],
    );
    const 内部组织 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.org_units(unit_code,unit_name,unit_type,region_id,status_code)
       VALUES($1,'恢复账号验收内部组织','department',$2::uuid,'active') RETURNING id::text AS id`,
      [前缀 + "_reactivation_unit_" + 后缀, 区域Id],
    );
    const 客户 = await 连接池.query<{ id: string }>(
      `INSERT INTO crm.customers(customer_name,normalized_name,owner_user_id,status_code,extra_json)
       VALUES($1,$2,$3::uuid,'active',jsonb_build_object('testRun',$4::text))
       RETURNING id::text AS id`,
      ["恢复账号验收客户", 前缀 + "_reactivation_customer_" + 后缀, 来源账号.rows[0]!.id, 前缀],
    );
    const 审批 = await 连接池.query<{ id: string }>(
      `INSERT INTO ops.approvals(
         approval_type_code,target_type,target_id,applicant_user_id,status_code,extra_json
       ) VALUES('organization-test','organization-test',$1::uuid,$2::uuid,'pending',$3::jsonb)
       RETURNING id::text AS id`,
      [客户.rows[0]!.id, 来源账号.rows[0]!.id, JSON.stringify({ testRun: 前缀 })],
    );
    const 外部身份 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.external_identities(
         user_id,provider_code,external_subject,external_username,status_code
       ) VALUES($1::uuid,'wecom',$2,$3,'active') RETURNING id::text AS id`,
      [来源账号.rows[0]!.id, "reactivation_wecom_" + 后缀, "reactivation_wecom_" + 后缀],
    );
    let 交接单Id = "";

    try {
      await 连接池.query(
        `INSERT INTO iam.user_roles(user_id,role_id)
         SELECT $1::uuid,id FROM iam.roles WHERE role_code='region_manager'`,
        [来源账号.rows[0]!.id],
      );
      await 连接池.query(
        `INSERT INTO iam.user_roles(user_id,role_id)
         SELECT $1::uuid,id FROM iam.roles WHERE role_code='region_manager'`,
        [接收账号.rows[0]!.id],
      );
      const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
      const 发起结果 = (await 服务.发起离职交接(
        {
          userId: 来源账号.rows[0]!.id,
          replacementUserId: 接收账号.rows[0]!.id,
          effectiveAt: new Date().toISOString(),
          reason: "恢复账号真实数据库验收",
          confirmationUsername: 来源账号.rows[0]!.username,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_reactivation_offboarding_" + 后缀,
          role: "superadmin",
        },
      )) as { id: string };
      交接单Id = 发起结果.id;

      await 连接池.query(
        `UPDATE crm.customers
         SET owner_user_id=$1::uuid,
             extra_json=extra_json || jsonb_build_object('offboardingHandoverId',$2::text)
         WHERE id=$3::uuid`,
        [接收账号.rows[0]!.id, 交接单Id, 客户.rows[0]!.id],
      );
      await 连接池.query(
        `INSERT INTO org.offboarding_handover_items(
           handover_id,domain_code,object_id,status_code,transfer_strategy,
           actual_recipient_user_id,detail_json,scanned_at
         ) VALUES($1::uuid,'customer',$2::uuid,'completed','transfer',$3::uuid,
                  jsonb_build_object('previousOwnerUserId',$4::text),now())`,
        [交接单Id, 客户.rows[0]!.id, 接收账号.rows[0]!.id, 来源账号.rows[0]!.id],
      );
      await 连接池.query(
        `UPDATE org.offboarding_handover
         SET status_code='completed',scan_completed_at=now(),row_version=row_version+1
         WHERE id=$1::uuid`,
        [交接单Id],
      );
      await 连接池.query(
        `UPDATE iam.users
         SET offboarding_status='offboarded',row_version=row_version+1
         WHERE id=$1::uuid`,
        [来源账号.rows[0]!.id],
      );

      const 恢复前预览 = (await 服务.预览账号恢复(来源账号.rows[0]!.id)) as {
        canReactivate: boolean;
        previousRoles: Array<{ roleCode: string }>;
        externalIdentities: Array<{ id: string; userId: string }>;
      };
      expect(恢复前预览.canReactivate).toBe(true);
      expect(恢复前预览.previousRoles).toEqual(
        expect.arrayContaining([expect.objectContaining({ roleCode: "region_manager" })]),
      );
      expect(恢复前预览.externalIdentities).toEqual([
        expect.objectContaining({ id: 外部身份.rows[0]!.id, userId: 来源账号.rows[0]!.id }),
      ]);

      const 新角色 = await 连接池.query<{ id: string }>(
        "SELECT id::text AS id FROM iam.roles WHERE role_code='partner_admin' AND status_code='active'",
      );
      const 恢复结果 = (await 服务.恢复账号(
        来源账号.rows[0]!.id,
        {
          roleIds: [新角色.rows[0]!.id],
          orgUnitId: 内部组织.rows[0]!.id,
          reason: "回岗后重新授权",
          confirmationUsername: 来源账号.rows[0]!.username,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_reactivation_execute_" + 后缀,
          role: "superadmin",
        },
      )) as { authorizationVersion: number; businessOwnershipRestored: boolean };
      expect(恢复结果.businessOwnershipRestored).toBe(false);
      expect(恢复结果.authorizationVersion).toBeGreaterThan(来源账号.rows[0]!.rowVersion);

      const 结果 = await 连接池.query<{
        statusCode: string;
        offboardingStatus: string;
        roleCodes: string[];
        assignmentUnitId: string;
        customerOwnerUserId: string;
        applicantUserId: string;
        externalUserId: string;
      }>(
        `SELECT
           (SELECT status_code FROM iam.users WHERE id=$1::uuid) AS "statusCode",
           (SELECT offboarding_status FROM iam.users WHERE id=$1::uuid) AS "offboardingStatus",
           (SELECT array_agg(r.role_code ORDER BY r.role_code)
              FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id
             WHERE ur.user_id=$1::uuid) AS "roleCodes",
           (SELECT org_unit_id::text FROM org.staff_assignments
             WHERE user_id=$1::uuid AND expired_at IS NULL) AS "assignmentUnitId",
           (SELECT owner_user_id::text FROM crm.customers WHERE id=$2::uuid) AS "customerOwnerUserId",
           (SELECT applicant_user_id::text FROM ops.approvals WHERE id=$3::uuid) AS "applicantUserId",
           (SELECT user_id::text FROM iam.external_identities WHERE id=$4::uuid) AS "externalUserId"`,
        [来源账号.rows[0]!.id, 客户.rows[0]!.id, 审批.rows[0]!.id, 外部身份.rows[0]!.id],
      );
      expect(结果.rows[0]).toEqual({
        statusCode: "active",
        offboardingStatus: "reactivated",
        roleCodes: ["partner_admin"],
        assignmentUnitId: 内部组织.rows[0]!.id,
        customerOwnerUserId: 接收账号.rows[0]!.id,
        applicantUserId: 来源账号.rows[0]!.id,
        externalUserId: 来源账号.rows[0]!.id,
      });
    } finally {
      await 连接池.query("DELETE FROM ops.approvals WHERE id=$1::uuid", [审批.rows[0]!.id]);
      await 连接池.query("DELETE FROM crm.customers WHERE id=$1::uuid", [客户.rows[0]!.id]);
      await 连接池.query("DELETE FROM iam.external_identities WHERE id=$1::uuid", [
        外部身份.rows[0]!.id,
      ]);
      if (交接单Id) {
        await 连接池.query("DELETE FROM ops.outbox_events WHERE aggregate_id=$1::uuid", [交接单Id]);
        await 执行审计维护删除(连接池, "target_id IN ($1,$2)", [交接单Id, 来源账号.rows[0]!.id]);
        await 连接池.query("UPDATE iam.users SET offboarding_handover_id=NULL WHERE id=$1::uuid", [
          来源账号.rows[0]!.id,
        ]);
        await 连接池.query("DELETE FROM org.offboarding_handover WHERE id=$1::uuid", [交接单Id]);
      }
      await 连接池.query("DELETE FROM org.staff_assignments WHERE user_id=$1::uuid", [
        来源账号.rows[0]!.id,
      ]);
      await 连接池.query("DELETE FROM iam.user_roles WHERE user_id=ANY($1::uuid[])", [
        [来源账号.rows[0]!.id, 接收账号.rows[0]!.id],
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=ANY($1::uuid[])", [
        [来源账号.rows[0]!.id, 接收账号.rows[0]!.id],
      ]);
      await 连接池.query("DELETE FROM org.org_units WHERE id=$1::uuid", [内部组织.rows[0]!.id]);
    }
  });

  it("重复账号归并由人工指定保留账号，交接当前业务后停用来源且保留外部映射", async () => {
    const 后缀 = randomUUID();
    const 来源账号 = await 连接池.query<{ id: string; username: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,region_id,offboarding_status)
       VALUES($1,'同姓重复账号来源','active',$2::uuid,'active')
       RETURNING id::text AS id,username::text AS username`,
      [前缀 + "_merge_source_" + 后缀, 区域Id],
    );
    const 保留账号 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,region_id,offboarding_status)
       VALUES($1,'同姓重复账号保留','active',$2::uuid,'active') RETURNING id::text AS id`,
      [前缀 + "_merge_keep_" + 后缀, 区域Id],
    );
    const 客户 = await 连接池.query<{ id: string }>(
      `INSERT INTO crm.customers(customer_name,normalized_name,owner_user_id,status_code,extra_json)
       VALUES($1,$2,$3::uuid,'active',jsonb_build_object('testRun',$4::text))
       RETURNING id::text AS id`,
      ["重复账号归并验收客户", 前缀 + "_merge_customer_" + 后缀, 来源账号.rows[0]!.id, 前缀],
    );
    const 外部身份 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.external_identities(
         user_id,provider_code,external_subject,external_username,status_code
       ) VALUES($1::uuid,'wecom',$2,$3,'active') RETURNING id::text AS id`,
      [来源账号.rows[0]!.id, "merge_wecom_" + 后缀, "merge_wecom_" + 后缀],
    );
    let 交接单Id = "";

    try {
      await 连接池.query(
        `INSERT INTO iam.user_roles(user_id,role_id)
         SELECT $1::uuid,id FROM iam.roles WHERE role_code='region_manager'`,
        [来源账号.rows[0]!.id],
      );
      await 连接池.query(
        `INSERT INTO iam.user_roles(user_id,role_id)
         SELECT $1::uuid,id FROM iam.roles WHERE role_code='region_manager'`,
        [保留账号.rows[0]!.id],
      );
      const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
      const 预览 = (await 服务.预览重复账号归并(来源账号.rows[0]!.id, 保留账号.rows[0]!.id)) as {
        canMerge: boolean;
        eligibleRecipient: boolean;
        totalCount: number;
        externalIdentities: Array<{ id: string; userId: string }>;
      };
      expect(预览).toMatchObject({
        canMerge: true,
        eligibleRecipient: true,
        totalCount: 1,
      });
      expect(预览.externalIdentities).toEqual([
        expect.objectContaining({ id: 外部身份.rows[0]!.id, userId: 来源账号.rows[0]!.id }),
      ]);

      const 结果 = (await 服务.归并重复账号(
        来源账号.rows[0]!.id,
        {
          keepUserId: 保留账号.rows[0]!.id,
          reason: "人工确认同姓重复账号归并",
          confirmationUsername: 来源账号.rows[0]!.username,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_merge_execute_" + 后缀,
          role: "superadmin",
        },
      )) as { id: string; accountDisabled: boolean; replacementUserId: string };
      交接单Id = 结果.id;
      expect(结果).toMatchObject({
        accountDisabled: true,
        replacementUserId: 保留账号.rows[0]!.id,
      });

      await 连接池.query(
        `UPDATE crm.customers
         SET owner_user_id=$1::uuid,
             extra_json=extra_json || jsonb_build_object('offboardingHandoverId',$2::text)
         WHERE id=$3::uuid`,
        [保留账号.rows[0]!.id, 交接单Id, 客户.rows[0]!.id],
      );
      await 连接池.query(
        `INSERT INTO org.offboarding_handover_items(
           handover_id,domain_code,object_id,status_code,transfer_strategy,
           actual_recipient_user_id,detail_json,scanned_at
         ) VALUES($1::uuid,'customer',$2::uuid,'completed','transfer',$3::uuid,
                  jsonb_build_object('previousOwnerUserId',$4::text),now())`,
        [交接单Id, 客户.rows[0]!.id, 保留账号.rows[0]!.id, 来源账号.rows[0]!.id],
      );
      await 连接池.query(
        `UPDATE org.offboarding_handover
         SET status_code='completed',scan_completed_at=now(),row_version=row_version+1
         WHERE id=$1::uuid`,
        [交接单Id],
      );
      await 连接池.query(
        `UPDATE iam.users
         SET offboarding_status='offboarded',row_version=row_version+1
         WHERE id=$1::uuid`,
        [来源账号.rows[0]!.id],
      );

      const 状态 = await 连接池.query<{
        sourceStatusCode: string;
        sourceOffboardingStatus: string;
        sourceRoleCount: number;
        ownerUserId: string;
        externalUserId: string;
        handoverStatus: string;
        mergeAuditCount: number;
      }>(
        `SELECT
           (SELECT status_code FROM iam.users WHERE id=$1::uuid) AS "sourceStatusCode",
           (SELECT offboarding_status FROM iam.users WHERE id=$1::uuid) AS "sourceOffboardingStatus",
           (SELECT count(*)::int FROM iam.user_roles WHERE user_id=$1::uuid) AS "sourceRoleCount",
           (SELECT owner_user_id::text FROM crm.customers WHERE id=$2::uuid) AS "ownerUserId",
           (SELECT user_id::text FROM iam.external_identities WHERE id=$3::uuid) AS "externalUserId",
           (SELECT status_code FROM org.offboarding_handover WHERE id=$4::uuid) AS "handoverStatus",
           (SELECT count(*)::int FROM audit.audit_logs
             WHERE target_id=$4::text AND action_code='account.merge_initiated') AS "mergeAuditCount"`,
        [来源账号.rows[0]!.id, 客户.rows[0]!.id, 外部身份.rows[0]!.id, 交接单Id],
      );
      expect(状态.rows[0]).toEqual({
        sourceStatusCode: "disabled",
        sourceOffboardingStatus: "offboarded",
        sourceRoleCount: 0,
        ownerUserId: 保留账号.rows[0]!.id,
        externalUserId: 来源账号.rows[0]!.id,
        handoverStatus: "completed",
        mergeAuditCount: 1,
      });
    } finally {
      await 连接池.query("DELETE FROM crm.customers WHERE id=$1::uuid", [客户.rows[0]!.id]);
      await 连接池.query("DELETE FROM iam.external_identities WHERE id=$1::uuid", [
        外部身份.rows[0]!.id,
      ]);
      if (交接单Id) {
        await 连接池.query("DELETE FROM ops.outbox_events WHERE aggregate_id=$1::uuid", [交接单Id]);
        await 执行审计维护删除(连接池, "target_id IN ($1,$2)", [交接单Id, 来源账号.rows[0]!.id]);
        await 连接池.query("UPDATE iam.users SET offboarding_handover_id=NULL WHERE id=$1::uuid", [
          来源账号.rows[0]!.id,
        ]);
        await 连接池.query("DELETE FROM org.offboarding_handover WHERE id=$1::uuid", [交接单Id]);
      }
      await 连接池.query("DELETE FROM iam.user_roles WHERE user_id=ANY($1::uuid[])", [
        [来源账号.rows[0]!.id, 保留账号.rows[0]!.id],
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=ANY($1::uuid[])", [
        [来源账号.rows[0]!.id, 保留账号.rows[0]!.id],
      ]);
    }
  });

  it("同名账号可定位，企业微信身份校正保留历史映射并在重新预览后显示已一致", async () => {
    const 后缀 = randomUUID();
    const 同名姓名 = "同名账号识别测试" + 后缀.slice(0, 8);
    const 姓名 = "企微映射校正目标" + 后缀.slice(0, 8);
    const 同名来源账号 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,offboarding_status)
       VALUES($1,$2,'active','active') RETURNING id::text AS id`,
      [前缀 + "_same_name_source_" + 后缀, 同名姓名],
    );
    const 同名保留账号 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,offboarding_status)
       VALUES($1,$2,'active','active') RETURNING id::text AS id`,
      [前缀 + "_same_name_keep_" + 后缀, 同名姓名],
    );
    const 来源账号 = await 连接池.query<{ id: string; username: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,offboarding_status)
       VALUES($1,$2,'active','active')
       RETURNING id::text AS id,username::text AS username`,
      [前缀 + "_wecom_source_" + 后缀, "企微映射错误归属" + 后缀.slice(0, 8)],
    );
    const 目标账号 = await 连接池.query<{ id: string; username: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,offboarding_status)
       VALUES($1,$2,'active','active')
       RETURNING id::text AS id,username::text AS username`,
      [前缀 + "_wecom_target_" + 后缀, 姓名],
    );
    const 企业微信UserId = "wecom_conflict_" + 后缀.replaceAll("-", "");
    const 来源映射 = await 连接池.query<{ id: string; rowVersion: number }>(
      `INSERT INTO iam.external_identities(
         user_id,provider_code,external_subject,external_username,status_code
       ) VALUES($1::uuid,'wecom',$2,$3,'active')
       RETURNING id::text AS id,row_version::int AS "rowVersion"`,
      [来源账号.rows[0]!.id, 企业微信UserId, 姓名],
    );
    let 新映射Id = "";

    try {
      const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
      const 冲突清单 = (await 服务.查询账号冲突()) as {
        sameDisplayNameGroups: Array<{ displayName: string; users: Array<{ id: string }> }>;
      };
      const 同名分组 = 冲突清单.sameDisplayNameGroups.find((分组) => 分组.displayName === 同名姓名);
      expect(同名分组?.users.map((账号) => 账号.id)).toEqual(
        expect.arrayContaining([同名来源账号.rows[0]!.id, 同名保留账号.rows[0]!.id]),
      );

      const 冲突预览 = await 服务.预览企业微信身份导入({
        fileName: "企微映射冲突测试.xlsx",
        sourceSha256: "c".repeat(64),
        rows: [{ rowNumber: 2, displayName: 姓名, wecomUserId: 企业微信UserId }],
      });
      expect(冲突预览.rows[0]).toMatchObject({
        status: "blocked",
        conflict: {
          action: "correct_identity",
          identities: [
            expect.objectContaining({
              id: 来源映射.rows[0]!.id,
              rowVersion: 来源映射.rows[0]!.rowVersion,
            }),
          ],
        },
      });

      const 校正结果 = (await 服务.校正企业微信身份(
        {
          targetUserId: 目标账号.rows[0]!.id,
          wecomUserId: 企业微信UserId,
          expectedIdentities: [
            { identityId: 来源映射.rows[0]!.id, rowVersion: 来源映射.rows[0]!.rowVersion },
          ],
          reason: "人工核对后更正企业微信身份",
          confirmationUsername: 目标账号.rows[0]!.username,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_wecom_correct_" + 后缀,
          role: "superadmin",
        },
      )) as {
        disabledIdentities: Array<{ id: string; statusCode: string }>;
        activeIdentity: { id: string; userId: string; statusCode: string };
      };
      新映射Id = 校正结果.activeIdentity.id;
      expect(校正结果.disabledIdentities).toEqual([
        expect.objectContaining({ id: 来源映射.rows[0]!.id, statusCode: "disabled" }),
      ]);
      expect(校正结果.activeIdentity).toMatchObject({
        userId: 目标账号.rows[0]!.id,
        statusCode: "active",
      });

      const 映射状态 = await 连接池.query<{
        sourceStatusCode: string;
        targetUserId: string;
        targetStatusCode: string;
        auditCount: number;
      }>(
        `SELECT
           (SELECT status_code FROM iam.external_identities WHERE id=$1::uuid) AS "sourceStatusCode",
           (SELECT user_id::text FROM iam.external_identities WHERE id=$2::uuid) AS "targetUserId",
           (SELECT status_code FROM iam.external_identities WHERE id=$2::uuid) AS "targetStatusCode",
           (SELECT count(*)::int FROM audit.audit_logs
             WHERE target_id=$2::text AND action_code='wecom_identity.corrected') AS "auditCount"`,
        [来源映射.rows[0]!.id, 新映射Id],
      );
      expect(映射状态.rows[0]).toEqual({
        sourceStatusCode: "disabled",
        targetUserId: 目标账号.rows[0]!.id,
        targetStatusCode: "active",
        auditCount: 1,
      });

      const 校正后预览 = await 服务.预览企业微信身份导入({
        fileName: "企微映射冲突测试.xlsx",
        sourceSha256: "c".repeat(64),
        rows: [{ rowNumber: 2, displayName: 姓名, wecomUserId: 企业微信UserId }],
      });
      expect(校正后预览.rows[0]).toMatchObject({
        status: "unchanged",
        user: { id: 目标账号.rows[0]!.id },
      });
    } finally {
      if (新映射Id)
        await 执行审计维护删除(
          连接池,
          "target_id=$1::text AND action_code='wecom_identity.corrected'",
          [新映射Id],
        );
      await 连接池.query("DELETE FROM iam.external_identities WHERE user_id=ANY($1::uuid[])", [
        [来源账号.rows[0]!.id, 目标账号.rows[0]!.id],
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=ANY($1::uuid[])", [
        [
          来源账号.rows[0]!.id,
          目标账号.rows[0]!.id,
          同名来源账号.rows[0]!.id,
          同名保留账号.rows[0]!.id,
        ],
      ]);
    }
  }, 30000);

  it("已完成交接的停用账号可归档释放登录名，停用账号的泛微身份可受控接管", async () => {
    const 后缀 = randomUUID();
    const 原登录名 = 前缀 + "_archive_source_" + 后缀;
    const 来源账号 = await 连接池.query<{ id: string; username: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,offboarding_status)
       VALUES($1,$2,'disabled','offboarded') RETURNING id::text AS id,username::text AS username`,
      [原登录名, "归档清理来源账号" + 后缀.slice(0, 8)],
    );
    const 目标账号 = await 连接池.query<{ id: string; username: string }>(
      `INSERT INTO iam.users(username,display_name,status_code,offboarding_status)
       VALUES($1,$2,'active','active') RETURNING id::text AS id,username::text AS username`,
      [前缀 + "_archive_target_" + 后缀, "泛微身份接管目标" + 后缀.slice(0, 8)],
    );
    const 交接单 = await 连接池.query<{ id: string }>(
      `INSERT INTO org.offboarding_handover(
         user_id,status_code,effective_at,replacement_user_id,reason,created_by_user_id,target_role_codes
       ) VALUES($1::uuid,'completed',now(),$2::uuid,'集成测试已完成交接',$3::uuid,ARRAY[]::text[])
       RETURNING id::text AS id`,
      [来源账号.rows[0]!.id, 目标账号.rows[0]!.id, 目标账号.rows[0]!.id],
    );
    await 连接池.query("UPDATE iam.users SET offboarding_handover_id=$1::uuid WHERE id=$2::uuid", [
      交接单.rows[0]!.id,
      来源账号.rows[0]!.id,
    ]);
    const 泛微UserId = "eteams_takeover_" + 后缀.replaceAll("-", "");
    const 来源映射 = await 连接池.query<{ id: string }>(
      `INSERT INTO iam.external_identities(user_id,provider_code,external_subject,external_username,status_code)
       VALUES($1::uuid,'eteams',$2,'归档测试泛微账号','active') RETURNING id::text AS id`,
      [来源账号.rows[0]!.id, 泛微UserId],
    );
    let 新映射Id = "";
    let 新账号Id = "";
    let 目标已有映射Id = "";
    try {
      const 服务 = 创建组织数据服务({ databaseUrl: 测试数据库地址 });
      const 归档预览 = (await 服务.预览账号归档清理(来源账号.rows[0]!.id)) as {
        canArchive: boolean;
        user: { rowVersion: number };
      };
      expect(归档预览.canArchive).toBe(true);

      const 接管预览 = (await 服务.预览泛微OA身份接管(目标账号.rows[0]!.id, 泛微UserId)) as {
        canTakeover: boolean;
      };
      expect(接管预览.canTakeover).toBe(true);
      const 目标已有映射 = await 连接池.query<{ id: string }>(
        `INSERT INTO iam.external_identities(user_id,provider_code,external_subject,external_username,status_code)
         VALUES($1::uuid,'eteams',$2,'目标账号既有泛微身份','active') RETURNING id::text AS id`,
        [目标账号.rows[0]!.id, "eteams_target_existing_" + 后缀.replaceAll("-", "")],
      );
      目标已有映射Id = 目标已有映射.rows[0]!.id;
      const 已有映射接管预览 = (await 服务.预览泛微OA身份接管(
        目标账号.rows[0]!.id,
        泛微UserId,
      )) as { canTakeover: boolean };
      expect(已有映射接管预览.canTakeover).toBe(false);
      await 连接池.query("DELETE FROM iam.external_identities WHERE id=$1::uuid", [目标已有映射Id]);
      目标已有映射Id = "";
      await expect(
        服务.接管泛微OA身份(
          目标账号.rows[0]!.id,
          {
            externalSubject: 泛微UserId,
            reason: "来源账号确认错误",
            confirmationUsername: 目标账号.rows[0]!.username,
            sourceConfirmationUsername: "错误来源账号",
          },
          {
            username: "org_integration_admin",
            requestId: 前缀 + "_eteams_takeover_invalid_" + 后缀,
            role: "superadmin",
          },
        ),
      ).rejects.toMatchObject({
        code: "ORG_EXTERNAL_IDENTITY_TAKEOVER_SOURCE_CONFIRMATION_INVALID",
        statusCode: 400,
      });
      const 接管结果 = (await 服务.接管泛微OA身份(
        目标账号.rows[0]!.id,
        {
          externalSubject: 泛微UserId,
          reason: "归档账号身份接管",
          confirmationUsername: 目标账号.rows[0]!.username,
          sourceConfirmationUsername: 来源账号.rows[0]!.username,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_eteams_takeover_" + 后缀,
          role: "superadmin",
        },
      )) as {
        activeIdentity: { id: string; userId: string };
        sourceIdentity: { statusCode: string };
      };
      新映射Id = 接管结果.activeIdentity.id;
      expect(接管结果).toMatchObject({
        sourceIdentity: { statusCode: "disabled" },
        activeIdentity: { userId: 目标账号.rows[0]!.id },
      });

      const 归档结果 = (await 服务.归档清理账号(
        来源账号.rows[0]!.id,
        {
          reason: "重复账号已完成交接",
          confirmationUsername: 原登录名,
          rowVersion: 归档预览.user.rowVersion,
        },
        {
          username: "org_integration_admin",
          requestId: 前缀 + "_account_archive_" + 后缀,
          role: "superadmin",
        },
      )) as { originalUsername: string; archivedUsername: string };
      expect(归档结果).toMatchObject({
        originalUsername: 原登录名,
        archivedUsername: "archived--" + 来源账号.rows[0]!.id,
      });
      const 同名新账号 = await 连接池.query<{ id: string }>(
        "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,$2,'active') RETURNING id::text AS id",
        [原登录名, "归档后复用登录名" + 后缀.slice(0, 8)],
      );
      新账号Id = 同名新账号.rows[0]!.id;
    } finally {
      await 执行审计维护删除(连接池, "request_id IN ($1,$2)", [
        前缀 + "_eteams_takeover_" + 后缀,
        前缀 + "_account_archive_" + 后缀,
      ]);
      if (新账号Id) await 连接池.query("DELETE FROM iam.users WHERE id=$1::uuid", [新账号Id]);
      await 连接池.query("DELETE FROM iam.account_archives WHERE user_id=$1::uuid", [
        来源账号.rows[0]!.id,
      ]);
      await 连接池.query("DELETE FROM iam.external_identities WHERE id=ANY($1::uuid[])", [
        [来源映射.rows[0]!.id, 新映射Id, 目标已有映射Id].filter(Boolean),
      ]);
      await 连接池.query("UPDATE iam.users SET offboarding_handover_id=NULL WHERE id=$1::uuid", [
        来源账号.rows[0]!.id,
      ]);
      await 连接池.query("DELETE FROM org.offboarding_handover WHERE id=$1::uuid", [
        交接单.rows[0]!.id,
      ]);
      await 连接池.query("DELETE FROM iam.users WHERE id=ANY($1::uuid[])", [
        [来源账号.rows[0]!.id, 目标账号.rows[0]!.id],
      ]);
    }
  });

  it("已停用账号或无有效成员关系的账号不能颁发证书", async () => {
    const 已停用 = await 连接池.query<{ id: string }>(
      "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,'已停用证书测试用户','disabled') RETURNING id::text AS id",
      [前缀 + "_disabled_cert_user"],
    );
    const 无成员关系 = await 连接池.query<{ id: string }>(
      "INSERT INTO iam.users(username,display_name,status_code) VALUES($1,'无成员关系证书测试用户','active') RETURNING id::text AS id",
      [前缀 + "_no_membership_cert_user"],
    );
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);

    try {
      const 已停用响应 = await request(app)
        .post("/api/org/users/" + 已停用.rows[0]!.id + "/certifications")
        .set("Cookie", cookie)
        .send({ certificationTemplateId: 证书模板Id, issuedOn: "2026-08-27" })
        .expect(409);
      expect(已停用响应.body.error.code).toBe("ORG_CERTIFICATION_MEMBER_INACTIVE");

      const 无成员响应 = await request(app)
        .post("/api/org/users/" + 无成员关系.rows[0]!.id + "/certifications")
        .set("Cookie", cookie)
        .send({ certificationTemplateId: 证书模板Id, issuedOn: "2026-08-27" })
        .expect(409);
      expect(无成员响应.body.error.code).toBe("ORG_CERTIFICATION_MEMBERSHIP_REQUIRED");
    } finally {
      await 连接池.query("DELETE FROM iam.users WHERE id IN ($1::uuid,$2::uuid)", [
        已停用.rows[0]!.id,
        无成员关系.rows[0]!.id,
      ]);
    }
  });

  it("颁发和撤销证书均不自动改变业务角色", async () => {
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);
    const 颁发前角色 = await request(app)
      .get("/api/org/member-business-roles?partnerMemberId=" + 渠道成员Id)
      .set("Cookie", cookie)
      .expect(200);
    const 颁发前有效数量 = (颁发前角色.body.data.items as Array<Record<string, unknown>>).filter(
      (项) => 项.businessRoleId === 业务角色Id && !项.expiredAt,
    ).length;
    const 颁发 = await request(app)
      .post("/api/org/users/" + 渠道用户Id + "/certifications")
      .set("Cookie", cookie)
      .send({
        certificationTemplateId: 证书模板Id,
        issuedOn: "2026-08-21",
      })
      .expect(200);
    const 证书Id = 颁发.body.data.id as string;

    const 角色 = await request(app)
      .get("/api/org/member-business-roles?partnerMemberId=" + 渠道成员Id)
      .set("Cookie", cookie)
      .expect(200);
    const 颁发后有效数量 = (角色.body.data.items as Array<Record<string, unknown>>).filter(
      (项) => 项.businessRoleId === 业务角色Id && !项.expiredAt,
    ).length;
    expect(颁发后有效数量).toBe(颁发前有效数量);

    const 缺少版本 = await request(app)
      .put("/api/org/member-certifications/" + 证书Id + "/extend")
      .set("Cookie", cookie)
      .send({ expiresOn: "2028-10-20" })
      .expect(400);
    expect(缺少版本.body.error.message).toBe("数据版本信息缺失，请刷新页面后重试。");

    await request(app)
      .put("/api/org/member-certifications/" + 证书Id + "/revoke")
      .set("Cookie", cookie)
      .send({ reason: "集成测试撤销", rowVersion: 1 })
      .expect(200);

    const 撤销后 = await request(app)
      .get("/api/org/member-business-roles?partnerMemberId=" + 渠道成员Id)
      .set("Cookie", cookie)
      .expect(200);
    const 撤销后有效数量 = (撤销后.body.data.items as Array<Record<string, unknown>>).filter(
      (项) => 项.businessRoleId === 业务角色Id && !项.expiredAt,
    ).length;
    expect(撤销后有效数量).toBe(颁发前有效数量);
  });

  it("证书列表支持区域子树与证书名称检索", async () => {
    const app = 创建应用({ env: 环境变量 });
    const cookie = await 登录Cookie(app);
    const 颁发 = await request(app)
      .post("/api/org/users/" + 渠道用户Id + "/certifications")
      .set("Cookie", cookie)
      .send({ certificationTemplateId: 证书模板Id, issuedOn: "2026-08-21" })
      .expect(200);
    const 证书Id = 颁发.body.data.id as string;

    const 按区域 = await request(app)
      .get("/api/org/member-certifications?regionId=" + 大区Id)
      .set("Cookie", cookie)
      .expect(200);
    expect((按区域.body.data.items as Array<{ id: string }>).some((项) => 项.id === 证书Id)).toBe(
      true,
    );

    const 按名称 = await request(app)
      .get("/api/org/member-certifications?templateName=" + encodeURIComponent("测试证书"))
      .set("Cookie", cookie)
      .expect(200);
    expect((按名称.body.data.items as Array<{ id: string }>).some((项) => 项.id === 证书Id)).toBe(
      true,
    );

    const 不匹配 = await request(app)
      .get("/api/org/member-certifications?templateName=" + encodeURIComponent("不存在证书"))
      .set("Cookie", cookie)
      .expect(200);
    expect((不匹配.body.data.items as Array<{ id: string }>).some((项) => 项.id === 证书Id)).toBe(
      false,
    );

    await request(app)
      .put("/api/org/member-certifications/" + 证书Id + "/revoke")
      .set("Cookie", cookie)
      .send({ reason: "集成测试清理", rowVersion: 1 })
      .expect(200);
  });
});
