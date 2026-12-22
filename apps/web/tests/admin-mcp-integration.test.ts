import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { 登录用户 } from "../src/api/auth-client.js";
import { 读取MCP概览 } from "../src/api/mcp-client.js";
import { 布局路由表 } from "../src/router/index.js";
import {
  判断子项激活,
  可见管理端顶部导航,
  管理端顶部导航,
} from "../src/shared/navigation/admin-navigation.js";

const 根目录 = process.cwd();

function 用户(roleName: string): 登录用户 {
  return {
    username: roleName,
    displayName: roleName,
    roleName,
    defaultPath: "/admin/dashboard",
    allowedPaths: ["/admin"],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Vue MCP 接入页面", () => {
  it("注册超管专属管理配置路由和二级菜单入口", () => {
    const 管理端布局 = 布局路由表.find((路由) => 路由.path === "/admin");
    const 页面路由 = 管理端布局?.children?.find((路由) => 路由.path === "mcp-integration");
    expect(页面路由?.meta).toMatchObject({
      工作区: "管理配置",
      标题: "MCP 接入",
      需要登录: true,
      允许角色: ["superadmin"],
    });

    const 配置菜单 = 管理端顶部导航.find((项目) => 项目.简称 === "配置");
    const MCP入口 = 配置菜单?.子项?.find((子项) => 子项.路径 === "/admin/mcp-integration");
    expect(MCP入口?.名称).toBe("MCP 接入");
    expect(MCP入口 && 判断子项激活("/admin/mcp-integration", MCP入口)).toBe(true);
    expect(可见管理端顶部导航(用户("超级管理员")).some((项目) => 项目.简称 === "配置")).toBe(true);
    expect(可见管理端顶部导航(用户("区域管理员")).some((项目) => 项目.简称 === "配置")).toBe(false);
  });

  it("前端客户端使用同源 Cookie 且不携带 operatorId 或 Authorization", async () => {
    const 请求模拟 = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          service: {},
          tools: [],
          audit: { available: false, recentCalls: [] },
        },
      }),
    } as Response);
    vi.stubGlobal("fetch", 请求模拟);

    await 读取MCP概览();
    expect(请求模拟).toHaveBeenCalledWith(
      "/api/integrations/mcp/overview",
      expect.objectContaining({ method: "GET", credentials: "include", cache: "no-store" }),
    );
    const 请求文本 = JSON.stringify(请求模拟.mock.calls[0]);
    expect(请求文本).not.toContain("operatorId");
    expect(请求文本).not.toContain("Authorization");
  });

  it("页面覆盖服务边界、工具目录、审计摘要和降级提示，且不放置假授权按钮", async () => {
    const 页面 = await readFile(
      resolve(根目录, "src/features/platform/McpIntegrationPage.vue"),
      "utf8",
    );
    const 客户端 = await readFile(resolve(根目录, "src/api/mcp-client.ts"), "utf8");
    const 业务全景 = await readFile(
      resolve(根目录, "src/features/platform/PlatformCenterPage.vue"),
      "utf8",
    );

    for (const 断言 of [
      "服务与安全边界",
      "权限与数据边界",
      "只读工具目录",
      "调用审计",
      "审计暂不可用",
      "外部 HTTPS",
      "显式身份映射",
      "不提供客户端授权",
      "只读",
    ]) {
      expect(页面).toContain(断言);
    }
    expect(页面).not.toContain("新建授权");
    expect(页面).not.toContain("启用客户端");
    expect(客户端).not.toContain("operatorId");
    expect(客户端).not.toContain("Authorization");
    expect(业务全景).toContain("/admin/webhook-integration");
    expect(业务全景).toContain("/admin/mcp-integration");
  });
});
