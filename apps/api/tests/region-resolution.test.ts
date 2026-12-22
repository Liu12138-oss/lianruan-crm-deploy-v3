import { describe, expect, it } from "vitest";

import { 选择启用同名区域 } from "../src/region-resolution.js";

describe("停用重复区域回退", () => {
  it("启用区域保持不变", () => {
    expect(
      选择启用同名区域({ id: "active-1", regionName: "山东区", statusCode: "active" }, [
        { id: "active-1", regionName: "山东区", statusCode: "active" },
      ]),
    ).toBe("active-1");
  });

  it("停用区域存在唯一同名启用区域时回退", () => {
    expect(
      选择启用同名区域({ id: "disabled-1", regionName: "山东区", statusCode: "disabled" }, [
        { id: "active-1", regionName: "山东区", statusCode: "active" },
      ]),
    ).toBe("active-1");
  });

  it("同名启用区域不唯一时保持原编号，避免误改", () => {
    expect(
      选择启用同名区域({ id: "disabled-1", regionName: "西区", statusCode: "disabled" }, [
        { id: "active-1", regionName: "西区", statusCode: "active" },
        { id: "active-2", regionName: "西区", statusCode: "active" },
      ]),
    ).toBe("disabled-1");
  });

  it("没有同名启用区域时保持原编号", () => {
    expect(
      选择启用同名区域({ id: "disabled-1", regionName: "山东区", statusCode: "disabled" }, []),
    ).toBe("disabled-1");
  });
});
