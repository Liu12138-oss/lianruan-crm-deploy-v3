import { describe, expect, it } from "vitest";

import {
  匹配快捷时间,
  快捷时间选项列表,
  计算快捷时间边界,
} from "../src/shared/filters/quick-time-filter.js";

const 当前时间 = new Date(2026, 11, 22, 12, 0, 0);
const 本地时间 = (年: number, 月: number, 日: number, 时 = 9) =>
  new Date(年, 月 - 1, 日, 时, 0, 0).toISOString();

describe("快捷筛选时间范围", () => {
  it("提供全部、常用周期和自定义时间段选项", () => {
    expect(快捷时间选项列表.map((项) => 项.标签)).toEqual([
      "全部",
      "今天",
      "昨天",
      "本周",
      "上周",
      "本月",
      "上月",
      "本季度",
      "近半年",
      "近一年",
      "自定义时间段",
    ]);
  });

  it("正确计算今天、昨天、本周、上周、本月和上月边界", () => {
    const 今天 = 计算快捷时间边界("today", "", "", 当前时间);
    expect(今天?.开始).toBe(new Date(2026, 11, 22).getTime());
    expect(今天?.结束).toBe(new Date(2026, 11, 23).getTime());

    const 昨天 = 计算快捷时间边界("yesterday", "", "", 当前时间);
    expect(昨天?.开始).toBe(new Date(2026, 11, 21).getTime());
    expect(昨天?.结束).toBe(new Date(2026, 11, 22).getTime());

    const 本周 = 计算快捷时间边界("thisWeek", "", "", 当前时间);
    expect(本周?.开始).toBe(new Date(2026, 11, 21).getTime());
    expect(本周?.结束).toBe(new Date(2026, 11, 28).getTime());

    const 上周 = 计算快捷时间边界("lastWeek", "", "", 当前时间);
    expect(上周?.开始).toBe(new Date(2026, 11, 14).getTime());
    expect(上周?.结束).toBe(new Date(2026, 11, 21).getTime());

    const 本月 = 计算快捷时间边界("thisMonth", "", "", 当前时间);
    expect(本月?.开始).toBe(new Date(2026, 11, 1).getTime());
    expect(本月?.结束).toBe(new Date(2027, 0, 1).getTime());

    const 上月 = 计算快捷时间边界("lastMonth", "", "", 当前时间);
    expect(上月?.开始).toBe(new Date(2026, 10, 1).getTime());
    expect(上月?.结束).toBe(new Date(2026, 11, 1).getTime());
  });

  it("正确计算自定义时间段，并拒绝空自定义范围过滤", () => {
    const 边界 = 计算快捷时间边界("custom", "2026-12-01", "2026-12-22", 当前时间);
    expect(边界?.开始).toBe(new Date(2026, 11, 1).getTime());
    expect(边界?.结束).toBe(new Date(2026, 11, 23).getTime());
    expect(计算快捷时间边界("custom", "", "", 当前时间)).toBeNull();
  });

  it("按创建时间匹配记录，支持全部和自定义范围", () => {
    const 今天记录 = { 创建时间: 本地时间(2026, 12, 22) };
    const 上月记录 = { 创建时间: 本地时间(2026, 11, 20) };
    const 无时间记录 = { 标题: "历史数据" };

    expect(匹配快捷时间(今天记录, "all", "", "", ["创建时间"], 当前时间)).toBe(true);
    expect(匹配快捷时间(无时间记录, "all", "", "", ["创建时间"], 当前时间)).toBe(true);
    expect(匹配快捷时间(今天记录, "today", "", "", ["创建时间"], 当前时间)).toBe(true);
    expect(匹配快捷时间(今天记录, "thisWeek", "", "", ["创建时间"], 当前时间)).toBe(true);
    expect(匹配快捷时间(今天记录, "thisMonth", "", "", ["创建时间"], 当前时间)).toBe(true);
    expect(匹配快捷时间(今天记录, "lastMonth", "", "", ["创建时间"], 当前时间)).toBe(false);
    expect(匹配快捷时间(上月记录, "lastMonth", "", "", ["创建时间"], 当前时间)).toBe(true);
    expect(
      匹配快捷时间(今天记录, "custom", "2026-12-01", "2026-12-22", ["创建时间"], 当前时间),
    ).toBe(true);
    expect(
      匹配快捷时间(上月记录, "custom", "2026-12-01", "2026-12-22", ["创建时间"], 当前时间),
    ).toBe(false);
    expect(匹配快捷时间(无时间记录, "today", "", "", ["创建时间"], 当前时间)).toBe(false);
  });
});
