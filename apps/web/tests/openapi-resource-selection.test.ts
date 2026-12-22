import { describe, expect, it } from "vitest";

import { 同步资源勾选 } from "../src/features/platform/openapi-resource.js";

describe("OpenAPI 授权资源勾选", () => {
  it("新勾选全部资源时清空具体资源", () => {
    expect(同步资源勾选(["users"], ["users", "*"])).toEqual(["*"]);
  });

  it("已选全部资源时勾选具体资源会取消全部资源", () => {
    expect(同步资源勾选(["*"], ["*", "orders"])).toEqual(["orders"]);
  });

  it("取消全部资源后保留具体资源", () => {
    expect(同步资源勾选(["*"], ["users"])).toEqual(["users"]);
  });

  it("全部取消时返回空数组，由表单阻断保存", () => {
    expect(同步资源勾选(["*"], [])).toEqual([]);
  });
});
