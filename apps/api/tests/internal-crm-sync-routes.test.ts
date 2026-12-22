import { 应用错误 } from "@lianruan/shared";
import { 创建测试环境变量 } from "@lianruan/testing";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { 创建密码散列 } from "../src/auth-routes.js";
import { 创建应用 } from "../src/index.js";
import type {
  内部Crm凭据公开状态,
  内部Crm同步概览数据,
  内部Crm同步概览筛选,
  内部Crm同步目录数据,
  内部Crm同步目录筛选,
  内部Crm同步管理员,
  内部Crm同步管理服务,
} from "../src/internal-crm-sync-service.js";
import type { 内部Crm同步运行状态, 内部Crm目录状态 } from "../src/internal-crm-sync-store.js";
import type { 收益数据服务 } from "../src/quote-profit-store.js";

const 密码散列 = 创建密码散列("LrCRM@2026!", Buffer.from("0123456789abcdef"));
const 占位收益服务 = {} as 收益数据服务;
const 同源地址 = "http://127.0.0.1:5173";

function 测试环境(覆盖: NodeJS.ProcessEnv = {}) {
  return 创建测试环境变量({
    DATABASE_URL: "",
    CORS_ORIGIN: 同源地址,
    V3_DELIVERY_AUTH_ENABLED: "true",
    V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
    INTERNAL_CRM_SYNC_ENABLED: "true",
    INTERNAL_CRM_BASE_URL: "http://internal-crm.test/",
    INTERNAL_CRM_USERNAME: "integration",
    INTERNAL_CRM_PASSWORD: "integration-password",
    ...覆盖,
    V3_DELIVERY_AUTH_USERS_JSON: JSON.stringify([
      {
        username: "crm_superadmin",
        displayName: "同步超管",
        roleName: "超级管理员",
        roleCodes: ["superadmin"],
        passwordHash: 密码散列,
        defaultPath: "/admin",
        allowedPaths: ["/admin"],
      },
      {
        username: "crm_region_admin",
        displayName: "同步区管",
        roleName: "区域管理员",
        roleCodes: ["region_manager"],
        passwordHash: 密码散列,
        defaultPath: "/admin",
        allowedPaths: ["/admin"],
      },
    ]),
  });
}

const 默认运行状态: 内部Crm同步运行状态 = {
  paused: false,
  pauseReason: "",
  updatedAt: null,
  updatedByUserId: "",
  updatedByName: "",
};

class 记录内部Crm服务 implements 内部Crm同步管理服务 {
  public 最后筛选: 内部Crm同步概览筛选 | null = null;
  public 最后目录筛选: 内部Crm同步目录筛选 | null = null;
  public 最后保存参数: Record<string, unknown> | null = null;
  public 最后状态输入: Record<string, unknown> | null = null;
  public 最后管理员: 内部Crm同步管理员 | null = null;
  public 最后目录管理员: 内部Crm同步管理员 | null = null;
  public 最后凭据参数: { username: string; password?: string } | null = null;
  public 最后凭据管理员: 内部Crm同步管理员 | null = null;
  public 重试结果 = true;
  public 状态: 内部Crm同步运行状态 = { ...默认运行状态 };
  public 目录状态: 内部Crm目录状态 = {
    total: 2,
    usable: 2,
    syncedAt: "2026-12-15T08:00:00.000Z",
    lastAttemptAt: "2026-12-15T08:00:00.000Z",
    requestedAt: null,
    syncError: "",
    stale: false,
  };
  public 凭据状态: 内部Crm凭据公开状态 = {
    source: "environment",
    baseUrl: "http://internal-crm.test",
    username: "integration",
    passwordConfigured: true,
    credentialVersion: 0,
    configuredAt: null,
    configuredBy: "",
    credentialEditable: true,
    needsReconfigure: false,
    credentialError: "",
  };
  public 已关闭 = false;

  public async 查询概览(筛选: 内部Crm同步概览筛选): Promise<内部Crm同步概览数据> {
    this.最后筛选 = 筛选;
    return {
      统计: { 总数: 1, 排队中: 0, 同步中: 0, 已送达: 1, 同步失败: 0, 待人工处理: 0 },
      记录: {
        数据: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            entityType: "customer",
            sourceId: "22222222-2222-4222-8222-222222222222",
            sourceNo: "BB-001",
            sourceName: "测试客户",
            externalId: "1142388",
            externalNo: "1142388",
            externalState: "applying",
            statusCode: "succeeded",
            lastError: "",
          },
        ],
        分页: { 页码: 1, 每页: 20, 总数: 1 },
      },
      区管映射: [
        {
          userId: "33333333-3333-4333-8333-333333333333",
          displayName: "汪春朝",
          email: "wangchunchao@leagsoft.com",
          internalCrmUserId: "2223986",
          internalCrmCandidates: [{ internalCrmUserId: "2223986", displayName: "汪春朝" }],
        },
      ],
      运行状态: this.状态,
      目录状态: this.目录状态,
      凭据状态: this.凭据状态,
    };
  }

  public async 查询映射(): Promise<Array<Record<string, unknown>>> {
    return [{ userId: "33333333-3333-4333-8333-333333333333", internalCrmUserId: "2223986" }];
  }

  public async 查询目录(筛选: 内部Crm同步目录筛选): Promise<内部Crm同步目录数据> {
    this.最后目录筛选 = 筛选;
    return {
      数据: [
        {
          internalCrmUserId: "2224456",
          displayName: "刘成洲",
          email: "liuchengzhou@leagsoft.com",
          departmentId: "5649",
          departmentName: "大东区-江苏区",
          statusCode: "visible",
          usable: true,
          syncedAt: "2026-12-15T08:00:00.000Z",
        },
      ],
      分页: { 页码: 1, 每页: 20, 总数: 1 },
      状态: this.目录状态,
    };
  }

  public async 请求目录同步(管理员: 内部Crm同步管理员): Promise<内部Crm目录状态> {
    this.最后目录管理员 = 管理员;
    this.目录状态 = {
      ...this.目录状态,
      requestedAt: "2026-12-15T09:00:00.000Z",
    };
    return this.目录状态;
  }

  public async 查询凭据(): Promise<内部Crm凭据公开状态> {
    return this.凭据状态;
  }

  public async 保存凭据(
    输入: { username: string; password?: string },
    管理员: 内部Crm同步管理员,
  ): Promise<内部Crm凭据公开状态> {
    this.最后凭据参数 = 输入;
    this.最后凭据管理员 = 管理员;
    this.凭据状态 = {
      ...this.凭据状态,
      source: "database",
      username: 输入.username,
      passwordConfigured: true,
      credentialVersion: this.凭据状态.credentialVersion + 1,
      configuredAt: "2026-12-15T10:00:00.000Z",
      configuredBy: 管理员.username,
    };
    return this.凭据状态;
  }

  public async 保存映射(
    userId: string,
    输入: {
      internalCrmUserId: string;
      internalCrmUsername: string;
      internalCrmDepartmentId: string;
      statusCode: "active" | "disabled";
    },
    管理员: 内部Crm同步管理员,
  ): Promise<Array<Record<string, unknown>>> {
    this.最后保存参数 = { userId, ...输入 };
    this.最后管理员 = 管理员;
    return [{ userId, ...输入 }];
  }

  public async 重试记录(_id: string, 管理员: 内部Crm同步管理员): Promise<boolean> {
    this.最后管理员 = 管理员;
    return this.重试结果;
  }

  public async 更新运行状态(
    输入: { paused: boolean; reason: string },
    管理员: 内部Crm同步管理员,
  ): Promise<内部Crm同步运行状态> {
    if (输入.paused && !输入.reason.trim()) {
      throw new 应用错误(
        "V3_INTERNAL_CRM_PAUSE_REASON_REQUIRED",
        "暂停同步时必须填写暂停原因。",
        400,
      );
    }
    this.最后状态输入 = 输入;
    this.最后管理员 = 管理员;
    this.状态 = {
      ...this.状态,
      paused: 输入.paused,
      pauseReason: 输入.reason,
      updatedByUserId: "00000000-0000-4000-8000-000000000001",
      updatedByName: 管理员.username,
      updatedAt: "2026-12-14T08:00:00.000Z",
    };
    return this.状态;
  }

  public async 关闭(): Promise<void> {
    this.已关闭 = true;
  }
}

async function 登录(用户名: string, 服务: 内部Crm同步管理服务, 覆盖: NodeJS.ProcessEnv = {}) {
  const app = 创建应用({
    env: 测试环境(覆盖),
    quoteProfitService: 占位收益服务,
    internalCrmSyncService: 服务,
  });
  const agent = request.agent(app);
  await agent
    .post("/api/auth/login")
    .send({ username: 用户名, password: "LrCRM@2026!" })
    .expect(200);
  return { app, agent };
}

describe("内部 CRM 同步管理接口", () => {
  it("未登录返回 401，区管无权访问", async () => {
    const 服务 = new 记录内部Crm服务();
    const app = 创建应用({
      env: 测试环境(),
      quoteProfitService: 占位收益服务,
      internalCrmSyncService: 服务,
    });
    const 未登录 = await request(app).get("/api/integrations/internal-crm/overview").expect(401);
    expect(未登录.body.error.code).toBe("V3_INTERNAL_CRM_AUTH_REQUIRED");

    const { agent } = await 登录("crm_region_admin", 服务);
    const 禁止 = await agent.get("/api/integrations/internal-crm/overview").expect(403);
    expect(禁止.body.error.code).toBe("V3_INTERNAL_CRM_PERMISSION_DENIED");
    const 禁止目录 = await agent.get("/api/integrations/internal-crm/directory").expect(403);
    expect(禁止目录.body.error.code).toBe("V3_INTERNAL_CRM_PERMISSION_DENIED");
  });

  it("超管概览返回统计、运行条件、外部链接和筛选参数", async () => {
    const 服务 = new 记录内部Crm服务();
    const { agent } = await 登录("crm_superadmin", 服务);
    const 响应 = await agent
      .get(
        "/api/integrations/internal-crm/overview?entityType=customer&statusCode=succeeded&keyword=测试&page=2&pageSize=10",
      )
      .expect(200);

    expect(服务.最后筛选).toMatchObject({
      entityType: "customer",
      statusCode: "succeeded",
      keyword: "测试",
      page: 2,
      pageSize: 10,
    });
    expect(响应.body.data.运行条件).toEqual({
      workerEnabled: true,
      businessSyncEnabled: true,
      directorySyncIntervalHours: 6,
      baseUrlConfigured: true,
      accountConfigured: true,
      passwordConfigured: true,
      credentialSource: "environment",
      credentialEditable: true,
      credentialError: "",
    });
    expect(响应.body.data.记录.数据[0].externalUrl).toBe(
      "http://internal-crm.test/customers/1142388",
    );
    expect(响应.body.data.运行状态.paused).toBe(false);
    expect(响应.body.data.目录状态.total).toBe(2);
    expect(响应.body.data.区管映射[0].internalCrmCandidates[0].internalCrmUserId).toBe("2223986");
    expect(响应.headers["cache-control"]).toBe("no-store");
  });

  it("仅启用用户目录同步时，运行条件显示任务进程已启用且业务同步关闭", async () => {
    const 服务 = new 记录内部Crm服务();
    const { agent } = await 登录("crm_superadmin", 服务, {
      INTERNAL_CRM_SYNC_ENABLED: "false",
      INTERNAL_CRM_DIRECTORY_SYNC_ENABLED: "true",
      INTERNAL_CRM_DIRECTORY_SYNC_INTERVAL_HOURS: "12",
    });
    const 响应 = await agent.get("/api/integrations/internal-crm/overview").expect(200);
    expect(响应.body.data.运行条件).toMatchObject({
      workerEnabled: true,
      businessSyncEnabled: false,
      directorySyncIntervalHours: 12,
    });
  });

  it("超管可分页查询内部 CRM 用户目录，并通过同源写请求刷新目录", async () => {
    const 服务 = new 记录内部Crm服务();
    const app = 创建应用({
      env: 测试环境(),
      quoteProfitService: 占位收益服务,
      internalCrmSyncService: 服务,
    });
    const 未登录 = await request(app).get("/api/integrations/internal-crm/directory").expect(401);
    expect(未登录.body.error.code).toBe("V3_INTERNAL_CRM_AUTH_REQUIRED");

    const { agent } = await 登录("crm_superadmin", 服务);
    const 目录 = await agent
      .get("/api/integrations/internal-crm/directory?keyword=刘成洲&page=2&pageSize=10")
      .expect(200);
    expect(服务.最后目录筛选).toMatchObject({ keyword: "刘成洲", page: 2, pageSize: 10 });
    expect(目录.body.data.数据[0]).toMatchObject({
      internalCrmUserId: "2224456",
      displayName: "刘成洲",
      departmentId: "5649",
    });
    expect(目录.body.data.状态.total).toBe(2);
    expect(目录.headers["cache-control"]).toBe("no-store");

    await agent.post("/api/integrations/internal-crm/directory/sync").expect(403);
    const 刷新 = await agent
      .post("/api/integrations/internal-crm/directory/sync")
      .set("Origin", 同源地址)
      .expect(200);
    expect(刷新.body.data.状态.requestedAt).toBe("2026-12-15T09:00:00.000Z");
    expect(服务.最后目录管理员?.username).toBe("crm_superadmin");
  });

  it("超管可在页面保存内部 CRM 集成账号，响应不回显密码", async () => {
    const 服务 = new 记录内部Crm服务();
    const { agent } = await 登录("crm_superadmin", 服务);

    await agent
      .put("/api/integrations/internal-crm/credentials")
      .send({ username: "new-account", password: "new-password" })
      .expect(403);
    await agent
      .put("/api/integrations/internal-crm/credentials")
      .set("Origin", 同源地址)
      .send({ username: "new-account", password: "new-password", unknown: true })
      .expect(400);

    const 保存 = await agent
      .put("/api/integrations/internal-crm/credentials")
      .set("Origin", 同源地址)
      .send({ username: " new-account ", password: " 密码-保留空格 " })
      .expect(200);
    expect(服务.最后凭据参数).toEqual({
      username: "new-account",
      password: " 密码-保留空格 ",
    });
    expect(保存.body.data.凭据状态).toMatchObject({
      source: "database",
      username: "new-account",
      passwordConfigured: true,
    });
    expect(JSON.stringify(保存.body)).not.toContain("密码-保留空格");
    expect(服务.最后凭据管理员?.username).toBe("crm_superadmin");
  });

  it("映射维护、重试和暂停恢复均要求同源写请求并写审计主体", async () => {
    const 服务 = new 记录内部Crm服务();
    const { agent } = await 登录("crm_superadmin", 服务);
    const 区管编号 = "33333333-3333-4333-8333-333333333333";

    await agent
      .put(`/api/integrations/internal-crm/mappings/${区管编号}`)
      .send({ internalCrmUserId: "2223986" })
      .expect(403);

    const 保存 = await agent
      .put(`/api/integrations/internal-crm/mappings/${区管编号}`)
      .set("Origin", 同源地址)
      .send({
        internalCrmUserId: "2223986",
        internalCrmUsername: "汪春朝",
        internalCrmDepartmentId: "5772",
        statusCode: "active",
      })
      .expect(200);
    expect(保存.body.data.items[0]).toMatchObject({ internalCrmUserId: "2223986" });
    expect(服务.最后保存参数).toMatchObject({ userId: 区管编号, internalCrmUserId: "2223986" });
    expect(服务.最后管理员?.username).toBe("crm_superadmin");

    await agent
      .put(`/api/integrations/internal-crm/mappings/${区管编号}`)
      .set("Origin", 同源地址)
      .send({ internalCrmUserId: "2223986", unknown: true })
      .expect(400);

    await agent
      .post("/api/integrations/internal-crm/records/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/retry")
      .set("Origin", 同源地址)
      .expect(200);
    服务.重试结果 = false;
    await agent
      .post("/api/integrations/internal-crm/records/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/retry")
      .set("Origin", 同源地址)
      .expect(409);

    await agent
      .put("/api/integrations/internal-crm/state")
      .set("Origin", 同源地址)
      .send({ paused: true })
      .expect(400);
    const 暂停 = await agent
      .put("/api/integrations/internal-crm/state")
      .set("Origin", 同源地址)
      .send({ paused: true, reason: "内部 CRM 维护窗口" })
      .expect(200);
    expect(暂停.body.data.运行状态).toMatchObject({
      paused: true,
      pauseReason: "内部 CRM 维护窗口",
    });
    const 恢复 = await agent
      .put("/api/integrations/internal-crm/state")
      .set("Origin", 同源地址)
      .send({ paused: false, reason: "" })
      .expect(200);
    expect(恢复.body.data.运行状态.paused).toBe(false);
  });
});
