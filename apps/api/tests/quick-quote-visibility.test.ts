import { describe, expect, it } from "vitest";

import type { 报价试算结果 } from "../src/business-store.js";
import { 构建快速报价公开视图 } from "../src/quote-visibility.js";

function 构造试算(): 报价试算结果 {
  return {
    endpoints: 10,
    productIds: ["feature-1"],
    hardwareIds: [],
    hardwareItems: [],
    items: [
      {
        id: "feature-1",
        名称: "测试功能",
        类型: "功能模块",
        数量: 1,
        单价: 5000,
        小计: 5000,
        publicUnitPrice: 5000,
        定价明细: {
          标准单价: 5000,
          区域覆盖单价: 4800,
          渠道比例: 110,
          最终单价: 5500,
          命中说明: ["测试"],
          规则版本: "PRICE-TEST00000001",
          规则生效时间: "2026-01-01T00:00:00.000Z",
        },
        extraJson: { pricingBreakdown: { 标准单价: 5000 } },
      },
    ],
    total: 5000,
    workloadDays: 2.5,
    workloadSummary: "10点，建议 2.5 人天",
    定价上下文: {
      区域: "江苏区",
      渠道层级: "secondary",
      渠道层级名称: "二级渠道商",
      等级价系数: 110,
    },
    渠道价格参考: {
      标准价: 5000,
      区域覆盖价: 4800,
      一级: 5000,
      二级: 5500,
    },
  };
}

describe("快速报价角色脱敏", () => {
  it("渠道用户只保留自身最终价，不返回标准价、其他层级价和定价过程", () => {
    const 结果 = 构建快速报价公开视图(构造试算(), true);
    expect(结果.quickQuote).toBe(true);
    expect(结果.priceBasis).toBe("当前渠道等级价");
    expect(结果).not.toHaveProperty("渠道价格参考");
    expect(结果.items[0]).not.toHaveProperty("定价明细");
    expect(结果.items[0]).not.toHaveProperty("publicUnitPrice");
    expect(结果.items[0]).not.toHaveProperty("extraJson");
    expect(结果.items[0]?.单价).toBe(5000);
    expect(结果.total).toBe(5000);
    expect(结果.定价上下文?.等级价系数).toBeNull();
  });

  it("内部管理员保留四档参考和逐项取价过程", () => {
    const 结果 = 构建快速报价公开视图(构造试算(), false);
    expect(结果.quickQuote).toBe(true);
    expect(结果.渠道价格参考).toEqual({
      标准价: 5000,
      区域覆盖价: 4800,
      一级: 5000,
      二级: 5500,
    });
    expect(结果.items[0]?.定价明细?.最终单价).toBe(5500);
  });
});
