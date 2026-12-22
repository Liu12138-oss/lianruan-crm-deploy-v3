import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("R58 商机阶段/类型筛选与订单产品大类筛选", () => {
  it("商机列表支持按真实阶段和商机类型组合筛选", async () => {
    const 商机页 = await 读取("src/features/opportunity/OpportunityCenterPage.vue");

    expect(商机页).toContain('const 选中阶段 = ref("全部阶段");');
    expect(商机页).toContain('const 选中商机类型 = ref("全部类型");');
    expect(商机页).toContain("const 阶段筛选选项 = computed");
    expect(商机页).toContain("...商机七阶段.slice(0, 5).map((项) => 项.名称),");
    expect(商机页).toContain('"谈判",');
    expect(商机页).toContain("...商机七阶段.slice(5).map((项) => 项.名称),");
    expect(商机页).not.toContain(
      "const 已有阶段 = new Set(商机列表.value.map((row) => 阶段名称(row))",
    );
    expect(商机页).toContain("const 商机类型筛选选项 = computed");
    expect(商机页).toContain("const 高级搜索展开 = ref(false);");
    expect(商机页).toContain("const 高级筛选数量 = computed");
    expect(商机页).toContain("function 打开高级搜索(): void");
    expect(商机页).toContain("function 应用高级搜索(): void");
    expect(商机页).toContain("function 清除高级筛选(): void");
    expect(商机页).toContain('class="商机高级搜索按钮"');
    expect(商机页).toContain('v-model="高级搜索草稿.区域"');
    expect(商机页).toContain('v-model="高级搜索草稿.阶段"');
    expect(商机页).toContain('v-model="高级搜索草稿.类型"');
    expect(商机页).toContain('v-model="高级搜索草稿.显示全部状态"');
    expect(商机页).toContain("列表 = 列表.filter((row) => 阶段名称(row) === 选中阶段.value);");
    expect(商机页).toContain('业务类型名称(记录业务类型(row), "商机") === 选中商机类型.value');
    expect(商机页).toContain('<option value="全部阶段">全部阶段</option>');
    expect(商机页).toContain('<option value="全部类型">全部类型</option>');
    expect(商机页).toContain("阶段名称(row),");
    expect(商机页).toContain('业务类型名称(记录业务类型(row), "商机"),');
    expect(商机页).toContain("grid-template-columns: minmax(0, 1fr);");
  });

  it("订单列表从明细真实分类生成产品大类选项并支持筛选", async () => {
    const 订单页 = await 读取("src/features/order/OrderCenterPage.vue");

    expect(订单页).toContain('const 选中产品大类 = ref("全部大类");');
    expect(订单页).toContain("function 订单产品大类");
    expect(订单页).toContain("项.categoryNames");
    expect(订单页).toContain("项.categoryName");
    expect(订单页).toContain("const 产品大类选项 = computed");
    expect(订单页).toContain(
      "列表 = 列表.filter((row) => 订单产品大类(row).includes(选中产品大类.value));",
    );
    expect(订单页).toContain('键: "订单产品大类"');
    expect(订单页).toContain('标签: "产品大类"');
    expect(订单页).toContain('{ 标签: "全部大类", 值: "全部大类" }');
    expect(订单页).toContain("...产品大类选项.value.map((项) => ({ 标签: 项, 值: 项 }))");
    expect(订单页).toContain("订单产品大类: 选中产品大类.value");
    expect(订单页).toContain("watch([当前标签, 搜索词, 选中区域, 选中产品大类, 选中排序]");
  });
});
