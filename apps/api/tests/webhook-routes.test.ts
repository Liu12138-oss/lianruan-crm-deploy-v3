import { 创建测试环境变量 } from "@lianruan/testing";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { 创建密码散列 } from "../src/auth-routes.js";
import { 创建应用 } from "../src/index.js";
import type { 收益数据服务 } from "../src/quote-profit-store.js";
import type {
  Webhook投递筛选,
  Webhook概览,
  Webhook目标公开配置,
  Webhook管理服务,
  Webhook管理用户,
} from "../src/webhook-store.js";

const 密码散列 = 创建密码散列("LrCRM@2026!", Buffer.from("0123456789abcdef"));
const 目标编号 = "00000000-0000-4000-8000-000000000301";
const 试发编号 = "00000000-0000-4000-8000-000000000302";
const 事件编号 = "00000000-0000-4000-8000-000000000303";
const 投递编号 = "00000000-0000-4000-8000-000000000304";
const 同源地址 = "http://127.0.0.1:5173";

const 占位收益服务 = {} as 收益数据服务;

const 测试目标: Webhook目标公开配置 = {
  targetId: 目标编号,
  targetName: "渠道项目交付平台",
  protocol: "https",
  ip: "10.9.86.67",
  port: 9443,
  path: "/api/crm/events",
  endpoint: "https://10.9.86.67:9443/api/crm/events",
  statusCode: "disabled",
  statusReason: "新增目标默认停用，请先试发。",
  effectiveAt: null,
  rowVersion: 1,
  secretConfigured: true,
  secretVersion: 1,
  failedDeliveryCount: 0,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastHttpStatus: null,
  lastErrorSummary: null,
  createdAt: "2026-11-12T00:00:00.000Z",
  updatedAt: "2026-11-12T00:00:00.000Z",
};

const 测试概览: Webhook概览 = {
  global: {
    enabled: false,
    effectiveAt: null,
    rowVersion: 1,
    updatedAt: "2026-11-12T00:00:00.000Z",
  },
  events: [
    {
      eventCode: "crm.opportunity.created",
      eventName: "商机创建",
      description: "人工创建商机或客户报备通过后自动创建商机成功时触发。",
      eventVersion: 1,
      enabled: false,
      effectiveAt: null,
      rowVersion: 1,
    },
  ],
  targets: [测试目标],
  stats: {
    enabledTargetCount: 0,
    pendingDeliveryCount: 0,
    failedDeliveryCount: 0,
    contractErrorCount: 0,
  },
};

class 记录Webhook服务 implements Webhook管理服务 {
  public 编辑输入: Record<string, unknown> | null = null;
  public 投递筛选: Webhook投递筛选 | null = null;
  public 最后用户: Webhook管理用户 | null = null;

  public async 查询概览(用户: Webhook管理用户): Promise<Webhook概览> {
    this.最后用户 = 用户;
    return 测试概览;
  }

  public async 更新全局开关(用户: Webhook管理用户): Promise<Webhook概览> {
    this.最后用户 = 用户;
    return { ...测试概览, global: { ...测试概览.global, enabled: true } };
  }

  public async 更新事件设置(用户: Webhook管理用户): Promise<Webhook概览> {
    this.最后用户 = 用户;
    return 测试概览;
  }

  public async 新增目标(): Promise<Webhook目标公开配置> {
    return 测试目标;
  }

  public async 编辑目标(
    _用户: Webhook管理用户,
    _targetId: string,
    输入: Record<string, unknown>,
  ): Promise<Webhook目标公开配置> {
    this.编辑输入 = 输入;
    return 测试目标;
  }

  public async 切换目标状态(): Promise<Webhook目标公开配置> {
    return { ...测试目标, statusCode: "enabled", effectiveAt: "2026-11-12T00:00:00.000Z" };
  }

  public async 创建试发(): Promise<{ testId: string; statusCode: "queued" }> {
    return { testId: 试发编号, statusCode: "queued" };
  }

  public async 查询试发() {
    return {
      testId: 试发编号,
      targetId: 目标编号,
      statusCode: "succeeded",
      attemptCount: 1,
      httpStatus: 204,
      resultSummary: "HTTP 204，验签连通性测试成功。",
      createdAt: "2026-11-12T00:00:00.000Z",
      startedAt: "2026-11-12T00:00:01.000Z",
      finishedAt: "2026-11-12T00:00:02.000Z",
    };
  }

  public async 查询投递(_用户: Webhook管理用户, 筛选: Webhook投递筛选) {
    this.投递筛选 = 筛选;
    return { items: [], total: 0, page: 筛选.page, pageSize: 筛选.pageSize };
  }

  public async 查询投递详情() {
    return {
      deliveryId: 投递编号,
      eventId: 事件编号,
      eventCode: "crm.opportunity.created",
      targetId: 目标编号,
      targetName: 测试目标.targetName,
      statusCode: "succeeded",
      attemptCount: 1,
      nextAttemptAt: null,
      lastHttpStatus: 204,
      lastErrorSummary: null,
      createdAt: "2026-11-12T00:00:00.000Z",
      completedAt: "2026-11-12T00:00:01.000Z",
      attempts: [],
    };
  }
}

function 创建测试环境() {
  return 创建测试环境变量({
    DATABASE_URL: "",
    V3_DELIVERY_AUTH_ENABLED: "true",
    V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
    V3_DELIVERY_AUTH_USERS_JSON: JSON.stringify([
      {
        username: "webhook_superadmin",
        displayName: "业务外发超管",
        roleName: "超级管理员",
        roleCodes: ["superadmin"],
        passwordHash: 密码散列,
        defaultPath: "/admin",
        allowedPaths: ["/admin"],
      },
      {
        username: "webhook_region_admin",
        displayName: "区域管理员",
        roleName: "区域管理员",
        roleCodes: ["region_manager"],
        passwordHash: 密码散列,
        defaultPath: "/admin",
        allowedPaths: ["/admin"],
      },
    ]),
  });
}

async function 登录(用户名: string) {
  const 服务 = new 记录Webhook服务();
  const app = 创建应用({
    env: 创建测试环境(),
    quoteProfitService: 占位收益服务,
    webhookService: 服务,
  });
  const agent = request.agent(app);
  const 结果 = await agent
    .post("/api/auth/login")
    .send({ username: 用户名, password: "LrCRM@2026!" })
    .expect(200);
  expect(结果.body.success).toBe(true);
  return { app, agent, 服务 };
}

describe("业务事件外发管理接口", () => {
  it("未登录拒绝访问，区域管理员不能读取概览", async () => {
    const 服务 = new 记录Webhook服务();
    const app = 创建应用({
      env: 创建测试环境(),
      quoteProfitService: 占位收益服务,
      webhookService: 服务,
    });

    const 未登录 = await request(app).get("/api/integrations/webhooks/overview").expect(401);
    expect(未登录.body.error.code).toBe("V3_WEBHOOK_AUTH_REQUIRED");

    const { agent } = await 登录("webhook_region_admin");
    const 禁止 = await agent.get("/api/integrations/webhooks/overview").expect(403);
    expect(禁止.body.error.code).toBe("V3_WEBHOOK_PERMISSION_DENIED");
  });

  it("超级管理员可读取概览并看到默认关闭与任务进程状态", async () => {
    const { agent, 服务 } = await 登录("webhook_superadmin");
    const 响应 = await agent.get("/api/integrations/webhooks/overview").expect(200);

    expect(响应.body.data.global.enabled).toBe(false);
    expect(响应.body.data.readiness).toEqual({
      workerEnabled: false,
      encryptionKeyConfigured: false,
      httpPlaintextRisk: false,
      historicalReplaySupported: false,
    });
    expect(服务.最后用户?.username).toBe("webhook_superadmin");
  });

  it("写接口必须同源、二次确认并拒绝未知字段", async () => {
    const { agent } = await 登录("webhook_superadmin");

    const 缺少来源 = await agent
      .put("/api/integrations/webhooks/state")
      .send({ enabled: true, confirm: true })
      .expect(403);
    expect(缺少来源.body.error.code).toBe("V3_WEBHOOK_ORIGIN_REQUIRED");

    const 缺少确认 = await agent
      .put("/api/integrations/webhooks/state")
      .set("Origin", 同源地址)
      .send({ enabled: true })
      .expect(400);
    expect(缺少确认.body.error.code).toBe("V3_WEBHOOK_CONFIRM_REQUIRED");

    const 未知字段 = await agent
      .put("/api/integrations/webhooks/state")
      .set("Origin", 同源地址)
      .send({ enabled: true, confirm: true, operatorId: "伪造用户" })
      .expect(400);
    expect(未知字段.body.error.code).toBe("V3_WEBHOOK_FIELD_NOT_ALLOWED");
  });

  it("编辑目标时空密钥表示保持原密钥，不会向服务层传空字符串", async () => {
    const { agent, 服务 } = await 登录("webhook_superadmin");
    await agent
      .put(`/api/integrations/webhooks/targets/${目标编号}`)
      .set("Origin", 同源地址)
      .send({
        targetName: "渠道项目交付平台",
        protocol: "https",
        ip: "10.9.86.67",
        port: 9443,
        path: "/api/crm/events",
        secret: "",
        rowVersion: 1,
        confirm: true,
      })
      .expect(200);

    expect(服务.编辑输入).not.toBeNull();
    expect(服务.编辑输入 && "secret" in 服务.编辑输入).toBe(false);
  });

  it("试发返回排队记录，投递查询拒绝 operatorId 等未知参数", async () => {
    const { agent, 服务 } = await 登录("webhook_superadmin");

    const 试发 = await agent
      .post(`/api/integrations/webhooks/targets/${目标编号}/test`)
      .set("Origin", 同源地址)
      .send({ confirm: true })
      .expect(202);
    expect(试发.body.data).toEqual({ testId: 试发编号, statusCode: "queued" });

    const 拒绝参数 = await agent
      .get("/api/integrations/webhooks/deliveries?operatorId=abc")
      .expect(400);
    expect(拒绝参数.body.error.code).toBe("V3_WEBHOOK_QUERY_NOT_ALLOWED");

    const 查询 = await agent
      .get(`/api/integrations/webhooks/deliveries?page=2&pageSize=20&targetId=${目标编号}`)
      .expect(200);
    expect(查询.body.data.total).toBe(0);
    expect(服务.投递筛选).toMatchObject({ page: 2, pageSize: 20, targetId: 目标编号 });
  });

  it("投递详情只返回脱敏尝试记录", async () => {
    const { agent } = await 登录("webhook_superadmin");
    const 响应 = await agent.get(`/api/integrations/webhooks/deliveries/${投递编号}`).expect(200);

    expect(响应.body.data.attempts).toEqual([]);
    expect(JSON.stringify(响应.body)).not.toContain("contactPhone");
    expect(JSON.stringify(响应.body)).not.toContain("cipherText");
  });
});
