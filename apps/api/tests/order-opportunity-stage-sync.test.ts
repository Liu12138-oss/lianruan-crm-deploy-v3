import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { 计算订单联动商机目标阶段 } from "../src/business-store.js";

describe("订单状态联动商机阶段", () => {
  it.each(["confirmed", "processing", "shipped", "completed"])(
    "订单进入成交状态 %s 时，商机推进为成单",
    (订单状态) => {
      expect(计算订单联动商机目标阶段("registered", 订单状态)).toBe("won");
      expect(计算订单联动商机目标阶段("negotiation", 订单状态)).toBe("won");
      expect(计算订单联动商机目标阶段("won", 订单状态)).toBe("won");
    },
  );

  it.each(["cancelled", "returned_to_region", "returned_to_primary", "returned_to_secondary"])(
    "订单进入取消或退回状态 %s 时，已成单商机回退谈判",
    (订单状态) => {
      expect(计算订单联动商机目标阶段("won", 订单状态)).toBe("negotiation");
    },
  );

  it("未成交商机不因订单取消或退回被拉到谈判", () => {
    expect(计算订单联动商机目标阶段("registered", "cancelled")).toBeNull();
    expect(计算订单联动商机目标阶段("budget", "returned_to_secondary")).toBeNull();
  });

  it("审批中和履约中的普通状态不改变商机阶段", () => {
    expect(计算订单联动商机目标阶段("won", "pending_primary_confirm")).toBeNull();
    expect(计算订单联动商机目标阶段("won", "primary_confirmed")).toBeNull();
    expect(计算订单联动商机目标阶段("won", "pending_superadmin_confirm")).toBeNull();
    expect(计算订单联动商机目标阶段("registered", "primary_rejected")).toBeNull();
  });

  it("联动更新 SQL 显式声明文本参数类型，避免 PostgreSQL 无法推断参数类型", () => {
    const 源码 = readFileSync(new URL("../src/business-store.ts", import.meta.url), "utf8");
    expect(源码).toContain("SET stage_code = $2::text");
    expect(源码).toContain("raw_stage_name = $3::text");
    expect(源码).toContain("status_code = $4::text");
    expect(源码).toContain("'stage', $2::text");
    expect(源码).toContain("'status', $4::text");
  });
});
