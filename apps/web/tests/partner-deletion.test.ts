import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

async function 读取源码(路径: string): Promise<string> {
  return readFile(resolve(process.cwd(), 路径), "utf8");
}

describe("渠道商删除入口", () => {
  it("渠道列表复用统一删除弹窗、权限和审批提示", async () => {
    const 源码 = await 读取源码("src/features/channel/ChannelListPage.vue");

    expect(源码).toContain("删除渠道商");
    expect(源码).toContain("BusinessDeleteConfirmDialog");
    expect(源码).toContain("可删除业务数据(会话.user)");
    expect(源码).toContain("是超级管理员(会话.user)");
    expect(源码).toContain('业务类型="渠道商"');
    expect(源码).toContain('删除直接执行 ? "删除渠道商" : "申请删除渠道商"');
    expect(源码).toContain('@确认="确认删除"');
  });

  it("渠道删除 API 使用统一 DELETE 契约", async () => {
    const 源码 = await 读取源码("src/api/business-client.ts");

    expect(源码).toContain("export async function 删除渠道商");
    expect(源码).toContain("`/api/partners/${encodeURIComponent(id)}`");
    expect(源码).toContain('method: "DELETE"');
  });

  it("审核中心展示渠道商删除的完整中文信息，且不混入渠道资质审核", async () => {
    const 源码 = await 读取源码("src/features/approval/ApprovalCenterPage.vue");

    expect(源码).toContain('partner: "渠道商"');
    expect(源码).toContain('if (代码 === "business_deletion") return `${删除目标类型名称(row)}删除`;');
    expect(源码).toContain("if (是业务删除审批(row)) return false;");
  });

  it("操作审计把渠道删除动作转成中文", async () => {
    const 源码 = await 读取源码("src/features/platform/AuditLogPage.vue");

    expect(源码).toContain('"delete.direct": "直接删除业务记录"');
    expect(源码).toContain('"delete.requested": "提交删除审批"');
    expect(源码).toContain('"delete.approved": "删除审批通过"');
    expect(源码).toContain('"delete.rejected": "删除审批驳回"');
  });
});
