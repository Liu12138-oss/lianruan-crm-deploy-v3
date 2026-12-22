import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  匹配商机时间筛选,
  商机时间筛选摘要,
  type 商机时间筛选条件,
} from "../src/shared/filters/opportunity-time-filter.js";

const 根目录 = process.cwd();
const 当前时间 = new Date(2026, 10, 12, 10, 30, 0);

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

function 条件(覆盖: Partial<商机时间筛选条件> = {}): 商机时间筛选条件 {
  return {
    维度: "创建时间",
    范围: "不限",
    开始日期: "",
    结束日期: "",
    ...覆盖,
  };
}

function 记录(创建时间: Date, 更新时间 = 创建时间): Record<string, unknown> {
  return { 创建时间: 创建时间.toISOString(), 更新时间: 更新时间.toISOString() };
}

describe("R59 商机时间筛选与快速报价全局入口", () => {
  it("本周、本月和本季度使用自然周期边界", () => {
    const 本周 = 条件({ 范围: "本周" });
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 9, 0, 0)), 本周, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 15, 23, 59)), 本周, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 8, 23, 59)), 本周, 当前时间)).toBe(false);
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 16, 0, 0)), 本周, 当前时间)).toBe(false);

    const 本月 = 条件({ 范围: "本月" });
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 1, 0, 0)), 本月, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 30, 23, 59)), 本月, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 9, 31, 23, 59)), 本月, 当前时间)).toBe(false);

    const 本季度 = 条件({ 范围: "本季度" });
    expect(匹配商机时间筛选(记录(new Date(2026, 9, 1, 0, 0)), 本季度, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 11, 31, 23, 59)), 本季度, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 8, 30, 23, 59)), 本季度, 当前时间)).toBe(false);
  });

  it("自定义日期覆盖完整结束日，并支持切换更新时间字段", () => {
    const 自定义 = 条件({ 范围: "自定义", 开始日期: "2026-11-01", 结束日期: "2026-11-12" });
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 1, 0, 0)), 自定义, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 12, 23, 59)), 自定义, 当前时间)).toBe(true);
    expect(匹配商机时间筛选(记录(new Date(2026, 10, 13, 0, 0)), 自定义, 当前时间)).toBe(false);

    const 按更新时间 = 条件({ 维度: "更新时间", 范围: "近一年" });
    expect(
      匹配商机时间筛选(
        记录(new Date(2020, 0, 1), new Date(2026, 10, 10, 12, 0)),
        按更新时间,
        当前时间,
      ),
    ).toBe(true);
    expect(商机时间筛选摘要(自定义)).toContain("2026/11/01 至 2026/11/12");
  });

  it("管理端与渠道端快速报价入口均常驻，商机页提供时间筛选控件", async () => {
    const [管理端布局, 渠道端布局, 商机页, 批量组件] = await Promise.all([
      读取("src/layouts/AdminLayout.vue"),
      读取("src/layouts/PartnerLayout.vue"),
      读取("src/features/opportunity/OpportunityCenterPage.vue"),
      读取("src/components/V2BatchActions.vue"),
    ]);

    expect(管理端布局).toContain(
      'class="v2-顶部主操作 v2-顶部次操作 v2-顶部操作槽 v2-快速报价入口"',
    );
    expect(管理端布局).toContain("<V2BatchActions");
    expect(管理端布局).toContain(':导入目标="模块导入操作?.目标 || null"');
    expect(管理端布局.match(/<V2BatchActions/g)?.length ?? 0).toBe(1);
    expect(管理端布局).not.toContain("⇧ 批量导入");
    expect(管理端布局).not.toContain("⇩ 批量导出");
    expect(管理端布局).toContain("新建客户");
    expect(管理端布局).toContain("新建线索");
    expect(管理端布局).toContain("新建商机");
    expect(管理端布局).toContain("新建报价");
    expect(管理端布局).toContain("新建订单");
    expect(管理端布局).toContain("新建产品");
    expect(管理端布局).toContain("新建渠道商");
    expect(批量组件).toContain("批量导入");
    expect(批量组件).toContain("批量导出");
    expect(管理端布局).not.toContain('v-if="显示快速报价"');
    expect(管理端布局).not.toContain("const 显示快速报价");
    expect(渠道端布局).toContain(
      'class="v2-顶部主操作 v2-顶部次操作 v2-顶部操作槽 v2-快速报价入口"',
    );
    expect(渠道端布局).toContain("<V2BatchActions");
    expect(渠道端布局).toContain(':可导出="可批量导出"');
    expect(渠道端布局.match(/<V2BatchActions/g)?.length ?? 0).toBe(1);
    expect(商机页).toContain("商机时间维度选项");
    expect(商机页).toContain("商机时间范围选项");
    expect(商机页).toContain('v-model="高级搜索草稿.维度"');
    expect(商机页).toContain('v-model="高级搜索草稿.范围"');
    expect(商机页).toContain('v-model="高级搜索草稿.开始日期"');
    expect(商机页).toContain('v-model="高级搜索草稿.结束日期"');
    expect(商机页).toContain("匹配商机时间筛选(row, 当前时间筛选条件.value)");
  });
});
