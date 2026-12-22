import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("渠道技术证书工作流", () => {
  it("渠道成员页提供证书授予、期限调整和撤销入口", async () => {
    const 页面 = await 读取("src/features/channel/ChannelMembersPage.vue");
    expect(页面).toContain("打开证书维护");
    expect(页面).toContain("授予成员证书");
    expect(页面).toContain("调整证书期限");
    expect(页面).toContain("撤销成员证书");
    expect(页面).toContain("证书体系文本");
    expect(页面).toContain("发证状态文本");
  });

  it("证书模板按认证族、等级和方向分类，产品绑定为可选", async () => {
    const 页面 = await 读取("src/pages/admin/platform-admin/OrganizationWorkspacePage.vue");
    expect(页面).toContain("认证族");
    expect(页面).toContain("认证等级");
    expect(页面).toContain("认证方向");
    expect(页面).toContain("LCSA");
    expect(页面).toContain("绑定产品（可选）");
    expect(页面).not.toContain("产品证书");
  });

  it("证书报表支持体系表导入、导出和等级统计", async () => {
    const 页面 = await 读取("src/features/certificate/CertificateReportPage.vue");
    expect(页面).toContain("证书报表");
    expect(页面).toContain("LCSA 初级");
    expect(页面).toContain("LCSP 中级");
    expect(页面).toContain("LCSE 高级");
    expect(页面).toContain("导入联软认证表");
    expect(页面).toContain("预览认证体系表");
    expect(页面).toContain("执行认证体系表导入");
    expect(页面).toContain("导出当前报表");
  });

  it("证书模板名称使用宽幅单行列表，点击整行弹出模板信息并可编辑", async () => {
    const 页面 = await 读取("src/features/certificate/CertificateCenterPage.vue");
    expect(页面).toContain("证书清单");
    expect(页面).toContain("证书清单行");
    expect(页面).toContain("打开模板信息(模板)");
    expect(页面).toContain("模板信息弹窗");
    expect(页面).toContain("编辑模板");
    expect(页面).toContain("认证族筛选列表");
    expect(页面).toContain("选择认证族(项.value)");
    expect(页面).toContain("弹窗关闭");
    expect(页面).not.toContain("证书横排项");
  });
});
