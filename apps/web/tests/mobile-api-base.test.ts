import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("移动端接口前缀", () => {
  it("使用V3移动端接口前缀，避免请求落到不存在的/api/v2/mobile", () => {
    const 页面 = readFileSync(resolve(process.cwd(), "public/mobile.html"), "utf8");
    const 脚本 = readFileSync(resolve(process.cwd(), "public/mobile-app.js"), "utf8");

    expect(页面).toContain("window.API_BASE = '/api';");
    expect(页面).not.toContain("window.API_BASE = '/api/v2';");
    expect(页面).toContain("activateNavigation(item)");
    expect(页面).toContain("item.action === 'quick-quote'");
    expect(页面).toContain("快速报价器");
    expect(页面).toContain("quick-quote-workbench");
    expect(页面).not.toContain("mobile-quick-quote__panel-tabs");
    expect(脚本).toContain("label: '快速报价'");
    expect(脚本).toContain("activateNavigation(item)");
    expect(脚本).toContain("catalogRequest('/product-tree')");
    expect(脚本).toContain("mobileRequest('/quotes/quick-preview'");
  });
});
