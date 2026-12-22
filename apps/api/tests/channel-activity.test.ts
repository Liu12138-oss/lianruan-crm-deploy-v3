import { describe, expect, it } from "vitest";

import { 渠道活跃度满分, 计算渠道活跃度份数 } from "../src/channel-activity.js";

describe("渠道活跃度口径", () => {
  it("成交一单记一分", () => {
    expect(计算渠道活跃度份数(1)).toBe(1);
    expect(计算渠道活跃度份数(9)).toBe(9);
  });

  it("满分十分，超过十单按满分计", () => {
    expect(渠道活跃度满分).toBe(10);
    expect(计算渠道活跃度份数(10)).toBe(10);
    expect(计算渠道活跃度份数(12)).toBe(10);
  });

  it("空值、负数和非数字按零分处理", () => {
    expect(计算渠道活跃度份数(0)).toBe(0);
    expect(计算渠道活跃度份数(-3)).toBe(0);
    expect(计算渠道活跃度份数(Number.NaN)).toBe(0);
  });
});
