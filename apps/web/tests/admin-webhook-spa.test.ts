import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { 登录用户 } from "../src/api/auth-client.js";
import {
  保存Webhook事件设置,
  切换Webhook目标状态,
  更新Webhook全局开关,
  查询Webhook投递,
} from "../src/api/webhook-client.js";
import { 布局路由表 } from "../src/router/index.js";
import {
  判断子项激活,
  可见管理端顶部导航,
  管理端顶部导航,
} from "../src/shared/navigation/admin-navigation.js";

const 根目录 = process.cwd();
const 目标编号 = "00000000-0000-4000-8000-000000000301";

function 用户(roleName: string): 登录用户 {
  return {
    username: roleName,
    displayName: roleName,
    roleName,
    defaultPath: "/admin/dashboard",
    allowedPaths: ["/admin"],
  };
}

function 模拟成功响应(数据: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ success: true, data: 数据 }),
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Vue 业务事件外发页面", () => {
  it("注册超管专属管理配置路由和二级菜单入口", () => {
    const 管理端布局 = 布局路由表.find((路由) => 路由.path === "/admin");
    const 页面路由 = 管理端布局?.children?.find((路由) => 路由.path === "webhook-integration");
    expect(页面路由?.meta).toMatchObject({
      工作区: "管理配置",
      标题: "业务事件外发",
      需要登录: true,
      允许角色: ["superadmin"],
    });

    const 配置菜单 = 管理端顶部导航.find((项目) => 项目.简称 === "配置");
    const 外发入口 = 配置菜单?.子项?.find((子项) => 子项.路径 === "/admin/webhook-integration");
    expect(外发入口?.名称).toBe("业务事件外发");
    expect(外发入口 && 判断子项激活("/admin/webhook-integration", 外发入口)).toBe(true);
    expect(可见管理端顶部导航(用户("超级管理员")).some((项目) => 项目.简称 === "配置")).toBe(true);
    expect(可见管理端顶部导航(用户("区域管理员")).some((项目) => 项目.简称 === "配置")).toBe(false);
  });

  it("客户端严格使用确认字段、同源 Cookie 会话和筛选查询参数", async () => {
    const 请求模拟 = vi.fn().mockResolvedValue(模拟成功响应({ enabled: true }));
    vi.stubGlobal("fetch", 请求模拟);

    await 更新Webhook全局开关(true);
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/webhooks/state",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify({ enabled: true, confirm: true }),
      }),
    );

    await 保存Webhook事件设置([{ eventCode: "crm.opportunity.created", enabled: true }]);
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/webhooks/events",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          events: [{ eventCode: "crm.opportunity.created", enabled: true }],
          confirm: true,
        }),
      }),
    );

    await 切换Webhook目标状态(目标编号, "resume", "超级管理员手动恢复目标", 3);
    expect(请求模拟).toHaveBeenLastCalledWith(
      `/api/integrations/webhooks/targets/${目标编号}/status`,
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          action: "resume",
          reason: "超级管理员手动恢复目标",
          rowVersion: 3,
          confirm: true,
        }),
      }),
    );

    请求模拟.mockResolvedValueOnce(模拟成功响应({ items: [], total: 0, page: 2, pageSize: 20 }));
    await 查询Webhook投递({
      page: 2,
      pageSize: 20,
      targetId: 目标编号,
      statusCode: "failed",
      from: "2026-11-12T00:00:00.000Z",
    });
    const 查询地址 = String(请求模拟.mock.calls.at(-1)?.[0] || "");
    const 查询参数 = new URL(查询地址, "http://127.0.0.1").searchParams;
    expect(查询参数.get("page")).toBe("2");
    expect(查询参数.get("targetId")).toBe(目标编号);
    expect(查询参数.get("statusCode")).toBe("failed");
    expect(查询参数.get("from")).toBe("2026-11-12T00:00:00.000Z");
    expect(查询地址).not.toContain("operatorId");
    expect(请求地址来源(请求模拟)).not.toContain("operatorId");
  });

  it("页面覆盖事件勾选、多目标、试发、投递查询和操作风险提示", async () => {
    const 页面 = await readFile(
      resolve(根目录, "src/features/platform/WebhookIntegrationPage.vue"),
      "utf8",
    );
    const 客户端 = await readFile(resolve(根目录, "src/api/webhook-client.ts"), "utf8");

    for (const 断言 of [
      "推送内容勾选",
      'v-for="事件 in 事件草稿"',
      'type="checkbox"',
      "保存勾选",
      "新增目标",
      "编辑投递目标",
      "发起试发",
      "切换目标状态",
      "投递记录",
      "查询Webhook投递详情",
      "HTTP 明文风险",
      "历史事件不补发",
      "目标密钥只写不回显",
      "不发送任何附件",
      "多个 IP",
      "请分别新增目标",
      "ElMessageBox.confirm",
    ]) {
      expect(页面).toContain(断言);
    }
    expect(客户端).not.toContain("operatorId");
    expect(客户端).not.toContain("Authorization");
  });
});

function 请求地址来源(请求模拟: ReturnType<typeof vi.fn>): string {
  return 请求模拟.mock.calls.map((参数) => (Array.isArray(参数) ? String(参数[0]) : "")).join("\n");
}
