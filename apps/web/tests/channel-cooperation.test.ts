import { afterEach, describe, expect, it, vi } from "vitest";

import {
  合作日期区间文本,
  合作状态文本,
  合作级别是否过期,
  合作级别有效期文本,
  当前上海日期文本,
  读取合作状态代码,
} from "../src/features/channel/channel-cooperation.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("渠道合作状态与期限", () => {
  it("合作状态兼容中英文并按弃用优先识别", () => {
    expect(读取合作状态代码("deprecated")).toBe("deprecated");
    expect(读取合作状态代码("弃用")).toBe("deprecated");
    expect(读取合作状态代码("active")).toBe("active");
    expect(读取合作状态代码("")).toBe("active");
    expect(合作状态文本("deprecated")).toBe("弃用");
    expect(合作状态文本("active")).toBe("合作中");
  });

  it("结束日期当天有效，次日过期，未填写日期按已过期处理", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T02:00:00Z"));

    expect(当前上海日期文本()).toBe("2026-12-24");
    expect(合作级别是否过期("2026-12-24")).toBe(false);
    expect(合作级别是否过期("2026-12-23")).toBe(true);
    expect(合作级别是否过期("")).toBe(true);
    expect(合作级别是否过期("2026-12-23", false)).toBe(false);
    expect(合作级别有效期文本("active", "2026-12-24")).toBe("有效");
    expect(合作级别有效期文本("active", "2026-12-23")).toBe("已过期");
    expect(合作级别有效期文本("deprecated", "2026-12-24")).toBe("—");
  });

  it("合作期限按起止日期展示，空值提示按已过期处理", () => {
    expect(合作日期区间文本("2026-01-01", "2026-12-31")).toBe("2026-01-01 至 2026-12-31");
    expect(合作日期区间文本("", "")).toBe("未填写（按已过期处理）");
  });
});
