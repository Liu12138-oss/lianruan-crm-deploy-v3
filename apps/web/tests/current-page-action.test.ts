import { afterEach, describe, expect, it, vi } from "vitest";

import {
  当前页面主操作状态,
  注册当前页面主操作,
  注销当前页面主操作,
  触发当前页面主操作,
} from "../src/shared/actions/current-page-action.js";

describe("当前页面主操作", () => {
  afterEach(() => {
    const 当前 = 当前页面主操作状态().value;
    if (当前) 注销当前页面主操作(当前);
  });

  it("注册后可由顶栏触发", async () => {
    const 执行 = vi.fn();
    注册当前页面主操作({ 文案: "新建渠道商", 执行 });
    await 触发当前页面主操作();
    expect(执行).toHaveBeenCalledTimes(1);
  });

  it("注销其他操作不会误删当前操作", () => {
    const 操作 = { 文案: "新建渠道商", 执行: vi.fn() };
    注册当前页面主操作(操作);
    注销当前页面主操作({ 文案: "其他", 执行: vi.fn() });
    expect(当前页面主操作状态().value).toBe(操作);
    注销当前页面主操作(操作);
    expect(当前页面主操作状态().value).toBeNull();
  });
});
