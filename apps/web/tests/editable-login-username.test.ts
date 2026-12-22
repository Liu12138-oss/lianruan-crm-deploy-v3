import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { 登录用户名错误 } from "../src/shared/format/login-username.js";

const 组织页面地址 = resolve(
  process.cwd(),
  "src/pages/admin/platform-admin/OrganizationWorkspacePage.vue",
);
const 审计页面地址 = resolve(process.cwd(), "src/features/platform/AuditLogPage.vue");
const 登录页面地址 = resolve(process.cwd(), "src/pages/LoginPage.vue");

describe("登录用户名前端校验", () => {
  it("校验必填、长度和允许字符", () => {
    expect(登录用户名错误("")).toContain("请输入登录用户名");
    expect(登录用户名错误("ab")).toContain("3 至 64 位");
    expect(登录用户名错误("a".repeat(65))).toContain("3 至 64 位");
    expect(登录用户名错误("bad name")).toContain("仅支持字母、数字");
    expect(登录用户名错误("bad/name")).toContain("仅支持字母、数字");
    expect(登录用户名错误("Zhang.San_01@leagsoft")).toBe("");
  });
});

describe("组织与账号登录用户名编辑入口", () => {
  it("编辑抽屉开放登录用户名并提示单点登录影响", async () => {
    const 页面文本 = await readFile(组织页面地址, "utf8");

    expect(页面文本).toContain('v-model="基本信息表单.username"');
    expect(页面文本).toContain("登录用户名");
    expect(页面文本).toContain("IAM、UniSDP 单点登录匹配");
    expect(页面文本).toContain("基本信息载荷.username = 新用户名");
    expect(页面文本).toContain("requiresRelogin");
    expect(页面文本).toContain("await 退出登录();");
    expect(页面文本).toContain('window.location.replace("/login?reason=username_changed")');
  });

  it("操作审计页中文展示用户名修改动作和字段", async () => {
    const 页面文本 = await readFile(审计页面地址, "utf8");

    expect(页面文本).toContain('"account.username_updated": "登录用户名修改"');
    expect(页面文本).toContain('username: "登录用户名"');
  });

  it("当前账号改名退出后，登录页提示使用新用户名重新登录", async () => {
    const 页面文本 = await readFile(登录页面地址, "utf8");

    expect(页面文本).toContain('当前路由.query.reason === "username_changed"');
    expect(页面文本).toContain("请使用新用户名重新登录");
  });
});
