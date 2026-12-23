import { describe, expect, it } from "vitest";

import { 需要包含非有效商机 } from "../src/features/opportunity/opportunity-list-filter.js";

const 默认条件 = {
  显示全部状态: false,
  搜索词: "",
  快捷商机阶段: "全部阶段",
  选中阶段: "全部阶段",
};

describe("商机检索范围", () => {
  it("默认条件下只展示有效商机", () => {
    expect(需要包含非有效商机(默认条件)).toBe(false);
  });

  it("输入搜索词时纳入非有效商机", () => {
    expect(需要包含非有效商机({ ...默认条件, 搜索词: "太阳纸业" })).toBe(true);
    expect(需要包含非有效商机({ ...默认条件, 搜索词: "   " })).toBe(false);
  });

  it("选择输单或项目取消阶段时纳入非有效商机", () => {
    expect(需要包含非有效商机({ ...默认条件, 快捷商机阶段: "输单" })).toBe(true);
    expect(需要包含非有效商机({ ...默认条件, 快捷商机阶段: "项目取消" })).toBe(true);
    expect(需要包含非有效商机({ ...默认条件, 选中阶段: "输单" })).toBe(true);
    expect(需要包含非有效商机({ ...默认条件, 选中阶段: "项目取消" })).toBe(true);
    expect(需要包含非有效商机({ ...默认条件, 快捷商机阶段: "成单（100%）" })).toBe(false);
  });

  it("高级搜索手动开启包含非有效商机时始终纳入", () => {
    expect(需要包含非有效商机({ ...默认条件, 显示全部状态: true })).toBe(true);
  });
});
