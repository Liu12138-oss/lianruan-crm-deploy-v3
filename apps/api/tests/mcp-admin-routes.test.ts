import { 创建测试环境变量 } from "@lianruan/testing";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { 创建密码散列 } from "../src/auth-routes.js";
import { 创建应用 } from "../src/index.js";
import type { MCP审计摘要, MCP审计摘要服务 } from "../src/mcp-admin-routes.js";
import type { 收益数据服务 } from "../src/quote-profit-store.js";

const 密码散列 = 创建密码散列("LrCRM@2026!", Buffer.from("0123456789abcdef"));
const 占位收益服务 = {} as 收益数据服务;
const 审计摘要: MCP审计摘要 = {
  available: true,
  windowHours: 24,
  totalCalls: 3,
  successCalls: 2,
  failedCalls: 1,
  lastCalledAt: "2026-11-13T08:30:00.000Z",
  recentCalls: [
    {
      calledAt: "2026-11-13T08:30:00.000Z",
      toolCode: "v3_opportunity_list",
      toolName: "商机列表",
      operator: "测试管理员",
      resultCode: "success",
      resultName: "成功",
    },
  ],
  notice: "仅展示近 24 小时脱敏调用摘要，不展示令牌、密钥或请求正文。",
};

function 测试环境() {
  return 创建测试环境变量({
    DATABASE_URL: "",
    V3_DELIVERY_AUTH_ENABLED: "true",
    V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
    V3_MCP_ENABLED: "true",
    V3_MCP_REAL_TOOLS_ENABLED: "true",
    V3_MCP_API_PUBLIC_KEY_FILE: "/run/secrets/mcp-public.pem",
    V3_MCP_SERVICE_KEY_FILE: "/run/secrets/mcp-private.pem",
    V3_MCP_IDENTITY_MAP_FILE: "/run/secrets/mcp-identity-map.json",
    V3_DELIVERY_AUTH_USERS_JSON: JSON.stringify([
      {
        username: "mcp_superadmin",
        displayName: "MCP超管",
        roleName: "超级管理员",
        roleCodes: ["superadmin"],
        passwordHash: 密码散列,
        defaultPath: "/admin",
        allowedPaths: ["/admin"],
      },
      {
        username: "mcp_region_admin",
        displayName: "MCP区管",
        roleName: "区域管理员",
        roleCodes: ["region_manager"],
        passwordHash: 密码散列,
        defaultPath: "/admin",
        allowedPaths: ["/admin"],
      },
    ]),
  });
}

class 固定审计服务 implements MCP审计摘要服务 {
  public 已关闭 = false;

  public async 查询审计摘要(): Promise<MCP审计摘要> {
    return 审计摘要;
  }

  public async 关闭(): Promise<void> {
    this.已关闭 = true;
  }
}

async function 登录(用户名: string, 审计服务?: MCP审计摘要服务) {
  const app = 创建应用({
    env: 测试环境(),
    quoteProfitService: 占位收益服务,
    ...(审计服务 ? { mcpAdminService: 审计服务 } : {}),
  });
  const agent = request.agent(app);
  await agent
    .post("/api/auth/login")
    .send({ username: 用户名, password: "LrCRM@2026!" })
    .expect(200);
  return { app, agent };
}

describe("MCP 管理只读概览接口", () => {
  it("未登录拒绝访问，区域管理员不可读取", async () => {
    const app = 创建应用({
      env: 测试环境(),
      quoteProfitService: 占位收益服务,
    });
    const 未登录 = await request(app).get("/api/integrations/mcp/overview").expect(401);
    expect(未登录.body.error.code).toBe("V3_MCP_ADMIN_AUTH_REQUIRED");

    const { agent } = await 登录("mcp_region_admin");
    const 禁止 = await agent.get("/api/integrations/mcp/overview").expect(403);
    expect(禁止.body.error.code).toBe("V3_MCP_ADMIN_PERMISSION_DENIED");
  });

  it("超级管理员可读取配置、十个只读工具与审计摘要，且不泄露敏感路径", async () => {
    const 审计服务 = new 固定审计服务();
    const { agent } = await 登录("mcp_superadmin", 审计服务);
    const 响应 = await agent.get("/api/integrations/mcp/overview").expect(200);

    expect(响应.body.data.service).toMatchObject({
      serviceEnabled: true,
      realToolsEnabled: true,
      protocolVersion: "2026-07-28",
      internalPath: "/internal/mcp",
      externalHttpsRequired: true,
      publicKeyConfigured: true,
      serviceKeyConfigured: true,
      identityMappingConfigured: true,
    });
    expect(响应.body.data.tools).toHaveLength(10);
    expect(响应.body.data.tools.every((工具: { readOnly: boolean }) => 工具.readOnly)).toBe(true);
    expect(响应.body.data.audit).toMatchObject({
      available: true,
      totalCalls: 3,
      successCalls: 2,
      failedCalls: 1,
    });

    const 响应文本 = JSON.stringify(响应.body);
    expect(响应文本).not.toContain("/run/secrets");
    expect(响应文本).not.toContain("-----BEGIN");
    expect(响应文本).not.toContain("token");
    expect(响应文本).not.toContain("password");
  });

  it("没有审计服务时返回降级摘要，配置和工具目录仍可查看", async () => {
    const { agent } = await 登录("mcp_superadmin");
    const 响应 = await agent.get("/api/integrations/mcp/overview").expect(200);

    expect(响应.body.data.audit.available).toBe(false);
    expect(响应.body.data.audit.totalCalls).toBe(0);
    expect(响应.body.data.audit.notice).toContain("审计数据暂不可用");
    expect(响应.body.data.tools).toHaveLength(10);
  });
});
