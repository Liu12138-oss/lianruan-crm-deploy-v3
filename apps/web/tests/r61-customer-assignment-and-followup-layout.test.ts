import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("R61 商机跟进布局与客户归属指派", () => {
  it("商机跟进表单使用稳定组件前缀，不依赖 scoped 样式哈希", async () => {
    const 跟进表单 = await 读取("src/features/opportunity/OpportunityFollowupForm.vue");

    expect(跟进表单).toContain("<style>\n.opportunity-followup-form {");
    expect(跟进表单).not.toContain("<style scoped>");
    expect(跟进表单).toContain(".opportunity-followup-form .followup-fields {");
    expect(跟进表单).toContain(".opportunity-followup-form .followup-fields label {");
    expect(跟进表单).toContain(
      ".opportunity-followup-form .followup-fields select,\n.opportunity-followup-form .followup-fields input,",
    );
    expect(跟进表单).not.toContain("\n.followup-fields {");
  });

  it("客户详情仅向内部管理员展示指派入口，并提交渠道与销售负责人", async () => {
    const 客户页 = await 读取("src/features/customer/CustomerManagementPage.vue");

    expect(客户页).toContain("查询渠道成员");
    expect(客户页).toContain("const 可指派客户归属 = computed(() => 是内部管理员(会话.user));");
    expect(客户页).toContain('v-if="可指派客户归属"');
    expect(客户页).toContain("指派渠道与负责人");
    expect(客户页).toContain('查询商机归属候选({ registrationId: 客户.id })');
    expect(客户页).toContain("partnerId: 渠道编号");
    expect(客户页).toContain("ownerUserId: 指派归属表单.销售负责人");
    expect(客户页).toContain("客户渠道与销售负责人已指派，审核状态未变更。");
    expect(客户页).toContain("指派可选二级渠道");
    expect(客户页).toContain("请选择该渠道下的销售负责人");
    expect(客户页).toContain("accountUserId");
    expect(客户页).toContain("partnerMemberId");
  });
});
