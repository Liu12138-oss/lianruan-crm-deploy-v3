import { describe, expect, it } from "vitest";

import { 构建固定模块地址, 解析固定模块内部地址 } from "../src/router/fixed-module-url.js";

describe("桌面模块固定入口地址", () => {
  it("管理端模块统一归入 /admin?view=...", () => {
    expect(构建固定模块地址("/admin/products")).toBe("/admin?view=products");
    expect(构建固定模块地址("/admin/leads/sources")).toBe("/admin?view=leads%2Fsources");
    expect(构建固定模块地址("/admin/partners/123/profile", { tab: "members" })).toBe(
      "/admin?tab=members&view=partners%2F123%2Fprofile",
    );
  });

  it("渠道端模块统一归入 /partner?view=...", () => {
    expect(构建固定模块地址("/partner/dashboard")).toBe("/partner?view=dashboard");
    expect(构建固定模块地址("/partner/order/9/actions", { mode: "approve" })).toBe(
      "/partner?mode=approve&view=order%2F9%2Factions",
    );
  });

  it("固定入口查询可还原为内部路由", () => {
    expect(解析固定模块内部地址("/admin", { view: "products" })).toEqual({
      路径: "/admin/products",
      查询: {},
      哈希: "",
    });
    expect(解析固定模块内部地址("/partner", { view: "opportunity/8", status: "open" })).toEqual({
      路径: "/partner/opportunity/8",
      查询: { status: "open" },
      哈希: "",
    });
  });

  it("普通页面和非法模块值不进入固定入口", () => {
    expect(构建固定模块地址("/login")).toBeNull();
    expect(构建固定模块地址("/mobile/admin/home")).toBeNull();
    expect(解析固定模块内部地址("/admin", {})).toBeNull();
    expect(解析固定模块内部地址("/admin", { view: "../login" })).toBeNull();
    expect(解析固定模块内部地址("/admin", { view: "https://example.invalid" })).toBeNull();
    expect(解析固定模块内部地址("/other", { view: "products" })).toBeNull();
  });

  it("保留模块原有查询参数与哈希", () => {
    expect(
      构建固定模块地址("/admin/opportunity", { stage: "poc", page: ["2", "3"] }, "#follow"),
    ).toBe("/admin?stage=poc&page=2&page=3&view=opportunity#follow");
  });
});
