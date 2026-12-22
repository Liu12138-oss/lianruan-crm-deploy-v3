import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(process.cwd(), 路径), "utf8");
}

describe("R62 渠道报价脱敏与商机一级渠道待定", () => {
  it("渠道报价页复用管理员三栏结构，但隐藏单价、小计和内部分销价格", async () => {
    const 源码 = await 读取("src/features/quote/QuoteCreatePage.vue");

    expect(源码).toContain('<aside class="panel 报价大类栏 报价快速大类栏">');
    expect(源码).not.toContain("渠道报价布局");
    expect(源码).toContain('<div v-if="!是渠道报价端" class="报价V2金额">');
    expect(源码).toContain('<div v-if="!是渠道报价端" class="报价V2总额行">');
    expect(源码).toContain('v-if="!是标准报价 && !是渠道报价端" class="报价V2渠道参考"');
    expect(源码).toContain('v-if="!是渠道报价端" class="报价V2参考网格"');
    expect(源码).toContain("渠道报价仅展示点数和最终报价总额");
    expect(源码).not.toContain("单价、小计及内部分销价格");
  });

  it("渠道报价详情只保留点数和总价，不展示单价、小计和取价规则", async () => {
    const 源码 = await 读取("src/features/quote/QuoteCenterPage.vue");

    expect(源码).toContain(
      "const 当前报价隐藏明细价格 = computed(() => 是渠道报价端.value || 当前报价是标准报价.value)",
    );
    expect(源码).toContain('<th v-if="!当前报价隐藏明细价格">单价</th>');
    expect(源码).toContain('<th v-if="!当前报价隐藏明细价格">小计</th>');
    expect(源码).toContain('<div v-if="!是渠道报价端" class="info-item">');
    expect(源码).toContain("<span>价格版本</span>");
  });

  it("新建商机的一级渠道商可为空，待定选项置顶且清空二级渠道", async () => {
    const 源码 = await 读取("src/features/opportunity/OpportunityCreatePage.vue");

    expect(源码).not.toContain("const 需要一级渠道");
    expect(源码).not.toContain('"一级渠道商已选择"');
    expect(源码).toContain('<label class="form-label">一级渠道商</label>');
    expect(源码).toContain('<option value="">待定</option>');
    expect(源码).toContain("@change=\"表单.二级渠道 = ''\"");
    expect(源码).toContain("primaryPartnerId: 表单.一级渠道 || \"\"");
  });

  it("后端尊重显式选择待定，不再从报备自动回填一级渠道", async () => {
    const 源码 = await 读取(
      "../../apps/api/src/business-store.ts",
    );

    expect(源码).toContain(
      "const 显式待定一级渠道 = 显式提交一级渠道 && !读取商机渠道层级编号(输入, \"primary\")",
    );
    expect(源码).toContain("const 推导存量一级渠道 = 当前.deriveExistingPrimary !== false && !显式待定一级渠道");
    expect(源码).toContain("if (归属.partnerId && !显式待定一级渠道)");
  });
});
