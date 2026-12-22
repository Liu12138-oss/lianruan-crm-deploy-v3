import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { 登录用户 } from "../src/api/auth-client.js";
import { 布局路由表 } from "../src/router/index.js";
import {
  判断导航激活,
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

describe("经营总揽页面与入口", () => {
  it("超管和区管都能进入经营总揽，管理配置仍只对超管展示", () => {
    const 管理端布局 = 布局路由表.find((路由) => 路由.path === "/admin");
    const 页面路由 = 管理端布局?.children?.find((路由) => 路由.path === "platform-admin");

    expect(页面路由?.meta).toMatchObject({
      工作区: "经营总揽",
      标题: "经营总揽",
      需要登录: true,
      允许角色: ["superadmin", "region_manager"],
    });
    expect(可见管理端顶部导航(用户("超级管理员")).map((项) => 项.简称)).toContain("经营总揽");
    expect(可见管理端顶部导航(用户("区域管理员")).map((项) => 项.简称)).toContain("经营总揽");
    expect(可见管理端顶部导航(用户("区域管理员")).map((项) => 项.简称)).not.toContain("配置");
    expect(判断导航激活("/admin/platform-admin", 管理端顶部导航[0]!)).toBe(true);
  });

  it("页面覆盖大尺寸地图、省份详情和三类管理入口，不再使用旧业务全景文案", async () => {
    const 页面 = await readFile(
      resolve(根目录, "src/features/platform/PlatformCenterPage.vue"),
      "utf8",
    );

    for (const 文案 of [
      "合作伙伴经营总览",
      "合作伙伴覆盖空间态势 · 金属浮雕",
      "六段合作成长",
      "六阶段合作成长明细",
      "四大区六阶段经营明细",
      "下属经营区域",
      "省份六阶段经营明细",
      "省份经营档案",
      "区域经营提醒",
      "管理入口",
      "/admin/openapi-integration",
      "/admin/webhook-integration",
      "/admin/mcp-integration",
    ]) {
      expect(页面).toContain(文案);
    }
    expect(页面).not.toContain("渠道区域经营总览");
    expect(页面).toContain(":城市数据=");
    expect(页面).toContain("选中大区名称");
    expect(页面).toContain("大区详情弹窗");
    expect(页面).toContain("打开大区弹窗");
    expect(页面).not.toContain("大区子表头");
    expect(页面).toContain("MetalProvinceMap");
    expect(页面).toContain("地图工作台");
    expect(页面).toContain("地图范围栏");
    expect(页面).toContain("地图排行栏");
    expect(页面).toContain("重点经营提醒");
    expect(页面).toContain('v-if="超管"');
    expect(页面).not.toContain("业务全景");
  });
});
