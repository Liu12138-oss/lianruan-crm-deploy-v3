import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { 登录用户 } from "../src/api/auth-client.js";
import {
  保存内部Crm区管映射,
  保存内部Crm集成账号,
  更新内部Crm同步状态,
  请求刷新内部Crm用户目录,
  读取内部Crm同步概览,
  读取内部Crm用户目录,
} from "../src/api/internal-crm-sync-client.js";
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

describe("Vue 内部 CRM 同步管理", () => {
  it("注册超管专属管理配置路由和二级菜单入口", () => {
    const 管理端布局 = 布局路由表.find((路由) => 路由.path === "/admin");
    const 页面路由 = 管理端布局?.children?.find((路由) => 路由.path === "internal-crm-sync");
    expect(页面路由?.meta).toMatchObject({
      工作区: "管理配置",
      标题: "内部 CRM 同步",
      需要登录: true,
      允许角色: ["superadmin"],
    });

    const 配置菜单 = 管理端顶部导航.find((项目) => 项目.简称 === "配置");
    const 入口 = 配置菜单?.子项?.find((子项) => 子项.路径 === "/admin/internal-crm-sync");
    expect(入口?.名称).toBe("内部 CRM 同步");
    expect(入口 && 判断子项激活("/admin/internal-crm-sync", 入口)).toBe(true);
    expect(可见管理端顶部导航(用户("超级管理员")).some((项目) => 项目.简称 === "配置")).toBe(true);
    expect(可见管理端顶部导航(用户("区域管理员")).some((项目) => 项目.简称 === "配置")).toBe(false);
  });

  it("客户端使用同源 Cookie、GET 禁止缓存，并支持映射、重试和暂停恢复", async () => {
    const 请求模拟 = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { 运行状态: { paused: true } } }),
    } as Response);
    vi.stubGlobal("fetch", 请求模拟);

    await 读取内部Crm同步概览({ entityType: "customer", statusCode: "manual", page: 2 });
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/internal-crm/overview?entityType=customer&statusCode=manual&page=2",
      expect.objectContaining({ credentials: "include", cache: "no-store" }),
    );

    await 保存内部Crm区管映射("33333333-3333-4333-8333-333333333333", {
      internalCrmUserId: "2223986",
      internalCrmDepartmentId: "5772",
    });
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/internal-crm/mappings/33333333-3333-4333-8333-333333333333",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify({
          internalCrmUserId: "2223986",
          internalCrmDepartmentId: "5772",
        }),
      }),
    );

    await 更新内部Crm同步状态(true, "内部 CRM 维护窗口");
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/internal-crm/state",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ paused: true, reason: "内部 CRM 维护窗口" }),
      }),
    );

    await 读取内部Crm用户目录({ keyword: "刘成洲", page: 2, pageSize: 50 });
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/internal-crm/directory?keyword=%E5%88%98%E6%88%90%E6%B4%B2&page=2&pageSize=50",
      expect.objectContaining({ credentials: "include", cache: "no-store" }),
    );

    await 请求刷新内部Crm用户目录();
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/internal-crm/directory/sync",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );

    await 保存内部Crm集成账号({ username: "new-account", password: "new-password" });
    expect(请求模拟).toHaveBeenLastCalledWith(
      "/api/integrations/internal-crm/credentials",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify({ username: "new-account", password: "new-password" }),
      }),
    );

    const 请求文本 = JSON.stringify(请求模拟.mock.calls);
    expect(请求文本).not.toContain("operatorId");
    expect(请求文本).not.toContain("Authorization");
  });

  it("管理页、客户页和商机页均展示同步状态、内部编号、失败原因与默认值", async () => {
    const [管理页, 客户页, 商机页, 新建商机页, 审批页, 客户端, 平台页] = await Promise.all([
      readFile(resolve(根目录, "src/features/platform/InternalCrmSyncPage.vue"), "utf8"),
      readFile(resolve(根目录, "src/features/customer/CustomerManagementPage.vue"), "utf8"),
      readFile(resolve(根目录, "src/features/opportunity/OpportunityCenterPage.vue"), "utf8"),
      readFile(resolve(根目录, "src/features/opportunity/OpportunityCreatePage.vue"), "utf8"),
      readFile(resolve(根目录, "src/features/approval/ApprovalCenterPage.vue"), "utf8"),
      readFile(resolve(根目录, "src/api/internal-crm-sync-client.ts"), "utf8"),
      readFile(resolve(根目录, "src/features/platform/PlatformCenterPage.vue"), "utf8"),
    ]);

    for (const 断言 of [
      "区管身份映射",
      "暂停同步",
      "恢复同步",
      "尝试记录",
      "默认值",
      "最近错误",
      "待人工处理",
      "重试",
      "externalUrl",
      "同步开关与运行条件",
      "页面同步开关",
      "任务进程",
      "内部 CRM 集成账号",
      "保存集成账号",
      "账号已配置",
      "内部 CRM 用户目录",
      "手动同步内部 CRM 用户",
      "同名候选",
      "目录核验与同名候选",
      "填入唯一匹配",
      "保存全部映射",
    ]) {
      expect(管理页).toContain(断言);
    }
    expect(客户页).toContain("内部Crm同步");
    expect(客户页).toContain("内部 CRM 编号");
    expect(客户页).toContain("内部 CRM 失败原因");
    expect(客户页).toContain("内部 CRM 默认值");
    expect(商机页).toContain("商机审批状态");
    expect(商机页).toContain("内部 CRM 编号");
    expect(商机页).toContain("内部 CRM 失败原因");
    expect(新建商机页).toContain("等待区管审批");
    expect(审批页).toContain("商机报备审批");
    expect(审批页).toContain("opportunity_creation");
    expect(平台页).toContain("/admin/internal-crm-sync");
    expect(客户端).not.toContain("operatorId");
    expect(客户端).not.toContain("Authorization");
    expect(客户页).not.toContain("operatorId");
    expect(商机页).not.toContain("operatorId");
    expect(新建商机页).not.toContain("operatorId");
    expect(审批页).not.toContain("operatorId");
    expect(平台页).not.toContain("operatorId");
    expect(管理页).not.toContain("operatorId");
  });
});
