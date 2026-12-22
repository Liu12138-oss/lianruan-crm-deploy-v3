import { describe, expect, it } from "vitest";

import {
  成交订单状态,
  订单匹配列表分区,
  订单阶段筛选分组,
} from "../src/features/order/order-list-filter.js";

describe("订单中心列表分区", () => {
  it("渠道用户一级确认后，订单在已完成中仍可见", () => {
    expect(订单匹配列表分区("primary_confirmed", "已完成", "partner")).toBe(true);
    expect(订单匹配列表分区("pending_superadmin_confirm", "已完成", "partner")).toBe(true);
    expect(订单匹配列表分区("completed", "已完成", "partner")).toBe(true);
  });

  it("区管只把本级已处理后的订单放进已完成", () => {
    expect(订单匹配列表分区("primary_confirmed", "待我处理", "region_manager")).toBe(true);
    expect(订单匹配列表分区("primary_confirmed", "已完成", "region_manager")).toBe(false);
    expect(订单匹配列表分区("pending_superadmin_confirm", "已完成", "region_manager")).toBe(true);
  });

  it("超管只把最终确认后的订单放进已完成", () => {
    expect(订单匹配列表分区("pending_superadmin_confirm", "待我处理", "superadmin")).toBe(true);
    expect(订单匹配列表分区("pending_superadmin_confirm", "已完成", "superadmin")).toBe(false);
    expect(订单匹配列表分区("confirmed", "已完成", "superadmin")).toBe(true);
  });

  it("成交订单口径覆盖已确认、处理中、已发货和已完成", () => {
    expect([...成交订单状态]).toEqual(["confirmed", "processing", "shipped", "completed"]);
    for (const 状态 of 成交订单状态) {
      expect(订单匹配列表分区(状态, "已完成", "superadmin")).toBe(true);
    }
    expect(成交订单状态.has("pending_superadmin_confirm")).toBe(false);
    expect(成交订单状态.has("cancelled")).toBe(false);
    expect(成交订单状态.has("returned_to_region")).toBe(false);
  });

  it("快捷筛选按真实订单状态归类，覆盖审批、履约与退回", () => {
    expect(订单阶段筛选分组("pending")).toBe("待一级确认");
    expect(订单阶段筛选分组("pending_primary_confirm")).toBe("待一级确认");
    expect(订单阶段筛选分组("primary_confirmed")).toBe("一级已确认");
    expect(订单阶段筛选分组("region_pending")).toBe("待区管确认");
    expect(订单阶段筛选分组("pending_superadmin_confirm")).toBe("待超管确认");
    expect(订单阶段筛选分组("confirmed")).toBe("已确认");
    expect(订单阶段筛选分组("processing")).toBe("处理中");
    expect(订单阶段筛选分组("shipped")).toBe("已发货");
    expect(订单阶段筛选分组("completed")).toBe("已完成");
    expect(订单阶段筛选分组("returned_to_region")).toBe("已退回");
    expect(订单阶段筛选分组("returned_to_primary")).toBe("已退回");
    expect(订单阶段筛选分组("returned_to_secondary")).toBe("已退回");
    expect(订单阶段筛选分组("primary_rejected")).toBe("已驳回");
    expect(订单阶段筛选分组("rejected")).toBe("已驳回");
    expect(订单阶段筛选分组("cancelled")).toBe("已取消");
  });
});
