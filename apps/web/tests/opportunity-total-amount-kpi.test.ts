import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { 概览金额 } from "../src/shared/format/business-format.js";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("工作台与商机作战商机金额 KPI", () => {
  it("按金额量级自动格式化指标卡", () => {
    expect(概览金额(0)).toEqual({ value: "0", unit: "元" });
    expect(概览金额(9999)).toEqual({ value: "9,999", unit: "元" });
    expect(概览金额(10_000)).toEqual({ value: "1.00", unit: "万元" });
    expect(概览金额(5_324_624)).toEqual({ value: "532.46", unit: "万元" });
    expect(概览金额(100_000_000)).toEqual({ value: "1.00", unit: "亿元" });
    expect(概览金额(Number.NaN)).toEqual({ value: "0", unit: "元" });
  });

  it("工作台汇总默认可见商机并跳转商机作战", async () => {
    const 页面 = await 读取("src/features/dashboard/DashboardPage.vue");
    const 指标块 = 页面.slice(页面.indexOf("const 指标 = computed"), 页面.lastIndexOf("onMounted"));

    expect(指标块).toContain('label: "商机金额"');
    expect(页面).toContain("可见商机.value.reduce");
    expect(页面).toContain("商机列表.value.filter((row) => 是有效商机(row))");
    expect(指标块).toContain("path: `${外壳前缀.value}/opportunity`");
    expect(指标块).not.toContain('label: "报价单"');
  });

  it("商机作战按当前筛选汇总且金额卡保持只读", async () => {
    const 页面 = await 读取("src/features/opportunity/OpportunityCenterPage.vue");
    const 指标块 = 页面.slice(页面.indexOf("const 指标 = computed"), 页面.lastIndexOf("onMounted"));

    expect(指标块).toContain('label: "商机金额"');
    expect(指标块).toContain("列表.reduce");
    expect(页面).toContain("列表 = 列表.filter((row) => 是有效商机(row))");
    expect(指标块).toContain('note: "当前筛选商机金额合计"');
    expect(指标块).not.toContain('label: "已成单"');
    expect(指标块).not.toContain("path:");
  });
});
