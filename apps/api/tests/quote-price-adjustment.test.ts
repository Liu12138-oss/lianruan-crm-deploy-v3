import { describe, expect, it } from "vitest";

import {
  应用报价价格调整,
  解析报价价格调整,
  读取已存报价调价请求,
  计算报价调价基数,
  校验报价调价权限,
  type 报价调价明细项,
  type 报价调价参考项,
} from "../src/quote-price-adjustment.js";

const 操作人 = {
  username: "liuchengzhou",
  displayName: "刘成舟",
  roleCode: "region_manager",
  regionName: "江苏",
};

function 构建明细(): 报价调价明细项[] {
  return [
    { 名称: "模块A", 数量: 1, 单价: 100, 小计: 100, itemTypeCode: "software" as const },
    { 名称: "模块B", 数量: 2, 单价: 50, 小计: 100, itemTypeCode: "software" as const },
    {
      名称: "维保服务",
      数量: 1,
      单价: 30,
      小计: 30,
      itemTypeCode: "service" as const,
      categoryCode: "CAT-MAINTENANCE",
    },
  ];
}

const 参考: 报价调价参考项[] = [
  { standardUnitPrice: 1000, primaryUnitPrice: 100, secondaryUnitPrice: 200 },
  { standardUnitPrice: 500, primaryUnitPrice: 25, secondaryUnitPrice: 50 },
  { standardUnitPrice: 30, primaryUnitPrice: 30, secondaryUnitPrice: 30 },
];

describe("报价折扣调整计算", () => {
  it("不传调价参数时保持规则价，并排除维保计算区间", () => {
    const 明细 = 构建明细();
    const 基数 = 计算报价调价基数(明细, 参考);
    expect(基数.规则金额).toBe(200);
    expect(基数.原价金额).toBe(2000);
    expect(基数.一级渠道金额).toBe(150);
    expect(基数.二级渠道金额).toBe(300);
    expect(基数.维保金额).toBe(30);
    expect(基数.下限金额).toBe(150);

    const 结果 = 应用报价价格调整(明细, 参考, null, 操作人, "江苏");
    expect(结果.总额).toBe(230);
    expect(结果.信息.已调整).toBe(false);
    expect(明细.map((项) => 项.小计)).toEqual([100, 100, 30]);
  });

  it("按规则价的 90% 分摊到非维保明细，尾差归零", () => {
    const 明细 = 构建明细();
    const 结果 = 应用报价价格调整(
      明细,
      参考,
      { mode: "ratio", rate: 90, reason: "区管代渠道申请优惠" },
      操作人,
      "江苏",
      { 要求原因: true },
    );
    expect(结果.信息.调整后金额).toBe(180);
    expect(结果.信息.调整系数).toBe(90);
    expect(结果.信息.优惠金额).toBe(1820);
    expect(结果.信息.相对原价折扣).toBe(9);
    expect(结果.总额).toBe(210);
    expect(明细[0]?.小计).toBe(90);
    expect(明细[1]?.小计).toBe(90);
    expect(明细[2]?.小计).toBe(30);
    expect(明细[0]?.extraJson?.priceAdjustment).toMatchObject({
      adjustedUnitPrice: 90,
      discountRate: 0.9,
    });
  });

  it("一级、二级快捷价按区域参考价取值，维保保持原价", () => {
    const 一级明细 = 构建明细();
    const 一级结果 = 应用报价价格调整(
      一级明细,
      参考,
      { mode: "primary", reason: "按一级渠道价" },
      操作人,
      "江苏",
      { 要求原因: true },
    );
    expect(一级结果.信息.调整后金额).toBe(150);
    expect(一级结果.总额).toBe(180);

    const 二级明细 = 构建明细();
    const 二级结果 = 应用报价价格调整(
      二级明细,
      参考,
      { mode: "secondary", reason: "按二级渠道价" },
      操作人,
      "江苏",
      { 要求原因: true },
    );
    expect(二级结果.信息.调整后金额).toBe(300);
    expect(二级结果.总额).toBe(330);
  });

  it("展示真实产品配置比例，并与标准原价折扣区分", () => {
    const 明细: 报价调价明细项[] = [
      {
        名称: "DLP 套餐",
        数量: 120,
        单价: 179.52,
        小计: 21542.4,
        itemTypeCode: "package" as const,
        extraJson: { pricingBreakdown: { 区域覆盖单价: 816 } },
      },
    ];
    const 参考价: 报价调价参考项[] = [
      { standardUnitPrice: 935, primaryUnitPrice: 122.4, secondaryUnitPrice: 179.52 },
    ];
    const 基数 = 计算报价调价基数(明细, 参考价);
    expect(基数.原价金额).toBe(112200);
    expect(基数.区域覆盖金额).toBe(97920);
    expect(基数.一级渠道金额).toBe(14688);
    expect(基数.二级渠道金额).toBe(21542.4);

    const 结果 = 应用报价价格调整(明细, 参考价, null, 操作人, "江苏");
    expect(结果.信息.当前规则原价折扣).toBe(19.2);
    expect(结果.信息.一级原价折扣).toBe(13.0909);
    expect(结果.信息.二级原价折扣).toBe(19.2);
    expect(结果.信息.一级配置比例).toBe(15);
    expect(结果.信息.二级配置比例).toBe(22);
  });

  it("按区域覆盖价 100% 调价时区域优惠金额为 0，且不会产生负数折扣", () => {
    const 明细: 报价调价明细项[] = [
      {
        名称: "DLP 套餐",
        数量: 120,
        单价: 179.52,
        小计: 21542.4,
        itemTypeCode: "package" as const,
        extraJson: { pricingBreakdown: { 区域覆盖单价: 816 } },
      },
    ];
    const 参考价: 报价调价参考项[] = [
      { standardUnitPrice: 935, primaryUnitPrice: 122.4, secondaryUnitPrice: 179.52 },
    ];
    const 结果 = 应用报价价格调整(
      明细,
      参考价,
      { mode: "ratio", rate: 454.54545455, reason: "按区域覆盖价" },
      操作人,
      "江苏",
      { 要求原因: true },
    );
    expect(结果.信息.调整后金额).toBe(97920);
    expect(结果.信息.相对区域折扣).toBe(100);
    expect(结果.信息.区域优惠金额).toBe(0);
    expect(明细[0]?.小计).toBe(97920);
  });

  it("区域覆盖价高于标准原价时，可调区间按区域一级折扣到区域覆盖价 100% 展示", () => {
    const 明细: 报价调价明细项[] = [
      {
        名称: "区域溢价产品",
        数量: 120,
        单价: 278.88,
        小计: 33465.6,
        itemTypeCode: "feature" as const,
        extraJson: { pricingBreakdown: { 区域覆盖单价: 1269 } },
      },
    ];
    const 参考价: 报价调价参考项[] = [
      { standardUnitPrice: 1155, primaryUnitPrice: 190.6, secondaryUnitPrice: 278.88 },
    ];
    const 结果 = 应用报价价格调整(明细, 参考价, null, 操作人, "江苏");
    expect(结果.信息.原价金额).toBe(138600);
    expect(结果.信息.区域覆盖金额).toBe(152280);
    expect(结果.信息.下限金额).toBe(22872);
    expect(结果.信息.上限金额).toBe(152280);
    expect(结果.信息.一级区域折扣).toBe(15.0197);
    expect(结果.信息.二级区域折扣).toBe(21.9764);
    expect(结果.信息.当前规则区域折扣).toBe(21.9764);
    expect(结果.信息.可调整).toBe(true);

    expect(() =>
      应用报价价格调整(
        [
          {
            名称: "区域溢价产品",
            数量: 120,
            单价: 278.88,
            小计: 33465.6,
            itemTypeCode: "feature" as const,
            extraJson: { pricingBreakdown: { 区域覆盖单价: 1269 } },
          },
        ],
        [{ standardUnitPrice: 1155, primaryUnitPrice: 190.6, secondaryUnitPrice: 278.88 }],
        { mode: "ratio", rate: 600, reason: "超过区域上限" },
        操作人,
        "江苏",
        { 要求原因: true },
      ),
    ).toThrow(/不能高于可调上限 ¥ 152280\.00/);
  });

  it("新报价上限固定为区域覆盖价，不因标准原价更高而放宽", () => {
    const 明细: 报价调价明细项[] = [
      {
        名称: "DLP 套餐",
        数量: 120,
        单价: 179.52,
        小计: 21542.4,
        itemTypeCode: "package" as const,
        extraJson: { pricingBreakdown: { 区域覆盖单价: 816 } },
      },
    ];
    const 参考价: 报价调价参考项[] = [
      { standardUnitPrice: 935, primaryUnitPrice: 122.4, secondaryUnitPrice: 179.52 },
    ];
    const 结果 = 应用报价价格调整(明细, 参考价, null, 操作人, "江苏");
    expect(结果.信息.区域覆盖金额).toBe(97920);
    expect(结果.信息.原价金额).toBe(112200);
    expect(结果.信息.上限金额).toBe(97920);

    expect(() =>
      应用报价价格调整(
        [
          {
            名称: "DLP 套餐",
            数量: 120,
            单价: 179.52,
            小计: 21542.4,
            itemTypeCode: "package" as const,
            extraJson: { pricingBreakdown: { 区域覆盖单价: 816 } },
          },
        ],
        参考价,
        { mode: "ratio", rate: 500, reason: "超过区域覆盖价" },
        操作人,
        "江苏",
        { 要求原因: true },
      ),
    ).toThrow(/不能高于可调上限 ¥ 97920\.00/);
  });

  it("历史标准原价口径报价高于区域覆盖价时，可保持原金额保存", () => {
    const 明细: 报价调价明细项[] = [
      {
        名称: "DLP 套餐",
        数量: 120,
        单价: 935,
        小计: 112200,
        itemTypeCode: "package" as const,
        extraJson: { pricingBreakdown: { 区域覆盖单价: 816 } },
      },
    ];
    const 参考价: 报价调价参考项[] = [
      { standardUnitPrice: 935, primaryUnitPrice: 122.4, secondaryUnitPrice: 179.52 },
    ];
    const 结果 = 应用报价价格调整(
      明细,
      参考价,
      { mode: "ratio", rate: 100, reason: "历史标准原价口径" },
      操作人,
      "江苏",
      { 要求原因: true, 历史保留金额: 200000 },
    );
    expect(结果.信息.区域覆盖金额).toBe(97920);
    expect(结果.信息.原价金额).toBe(112200);
    expect(结果.信息.上限金额).toBe(112200);
    expect(结果.信息.调整后金额).toBe(112200);
    expect(明细[0]?.小计).toBe(112200);
  });

  it("比例越界、原因缺失和渠道角色都会被拒绝", () => {
    expect(() =>
      应用报价价格调整(
        构建明细(),
        参考,
        { mode: "ratio", rate: 50, reason: "过低" },
        操作人,
        "江苏",
        { 要求原因: true },
      ),
    ).toThrow(/不能低于区域一级渠道价/);

    expect(() =>
      应用报价价格调整(
        构建明细(),
        参考,
        { mode: "ratio", rate: 1200, reason: "过高" },
        操作人,
        "江苏",
        { 要求原因: true },
      ),
    ).toThrow(/不能高于可调上限/);

    expect(() =>
      应用报价价格调整(构建明细(), 参考, { mode: "ratio", rate: 90, reason: "" }, 操作人, "江苏", {
        要求原因: true,
      }),
    ).toThrow(/必须填写原因/);

    expect(() => 校验报价调价权限({ ...操作人, roleCode: "partner_admin" }, "江苏")).toThrow(
      /渠道用户无权调整/,
    );
  });

  it("区管只能调整本区域，超管和管理员可跨区域", () => {
    expect(() => 校验报价调价权限(操作人, "浙江")).toThrow(/本人所属区域/);
    expect(() => 校验报价调价权限({ ...操作人, roleCode: "superadmin" }, "浙江")).not.toThrow();
    expect(() => 校验报价调价权限({ ...操作人, roleCode: "admin" }, "浙江")).not.toThrow();
  });

  it("仅维保报价没有可调整空间", () => {
    const 明细 = [
      {
        名称: "维保服务",
        数量: 1,
        单价: 30,
        小计: 30,
        itemTypeCode: "service" as const,
        categoryCode: "CAT-MAINTENANCE",
      },
    ];
    expect(() =>
      应用报价价格调整(
        明细,
        [{ standardUnitPrice: 30, primaryUnitPrice: 30, secondaryUnitPrice: 30 }],
        { mode: "ratio", rate: 90, reason: "维保不应折扣" },
        操作人,
        "江苏",
        { 要求原因: true },
      ),
    ).toThrow(/仅包含维保服务/);
  });

  it("分币尾差补到最后一行，明细合计严格等于目标金额", () => {
    const 明细 = [
      { 名称: "A", 数量: 1, 单价: 33.33, 小计: 33.33, itemTypeCode: "software" as const },
      { 名称: "B", 数量: 1, 单价: 33.33, 小计: 33.33, itemTypeCode: "software" as const },
      { 名称: "C", 数量: 1, 单价: 33.34, 小计: 33.34, itemTypeCode: "software" as const },
    ];
    const 参考 = 明细.map(() => ({
      standardUnitPrice: 100,
      primaryUnitPrice: 1,
      secondaryUnitPrice: 2,
    }));
    const 结果 = 应用报价价格调整(
      明细,
      参考,
      { mode: "ratio", rate: 90, reason: "尾差校验" },
      操作人,
      "江苏",
      { 要求原因: true },
    );
    const 合计 = Math.round(明细.reduce((值, 项) => 值 + 项.小计, 0) * 100) / 100;
    expect(合计).toBe(结果.信息.调整后金额);
  });
});

describe("渠道编辑保留内部折扣", () => {
  it("读取已保存的比例与快捷价参数", () => {
    expect(读取已存报价调价请求({ 模式: "ratio", 调整系数: 92.5, 原因: "代渠道优惠" })).toEqual({
      mode: "ratio",
      rate: 92.5,
      reason: "代渠道优惠",
    });
    expect(读取已存报价调价请求({ 模式: "primary", 原因: "一级渠道价" })).toEqual({
      mode: "primary",
      reason: "一级渠道价",
    });
    expect(读取已存报价调价请求({ mode: "secondary" })).toEqual({
      mode: "secondary",
      reason: "",
    });
    expect(读取已存报价调价请求({ 模式: "none" })).toBeNull();
  });

  it("渠道角色通过跳过权限校验保留原比例，维保仍不参与折扣", () => {
    const 明细 = 构建明细();
    const 结果 = 应用报价价格调整(
      明细,
      参考,
      { mode: "ratio", rate: 90, reason: "内部已审批" },
      { ...操作人, roleCode: "partner_admin" },
      "江苏",
      { 跳过权限校验: true },
    );
    expect(结果.信息.已调整).toBe(true);
    expect(结果.信息.调整后金额).toBe(180);
    expect(明细[0]?.小计).toBe(90);
    expect(明细[1]?.小计).toBe(90);
    expect(明细[2]?.小计).toBe(30);
  });
});

describe("调价参数解析", () => {
  it("兼容中文模式和空值", () => {
    expect(解析报价价格调整({ priceAdjustment: { mode: "none" } })).toBeNull();
    expect(解析报价价格调整({ priceAdjustment: { mode: "一级", reason: "按一级渠道价" } })).toEqual(
      { mode: "primary", reason: "按一级渠道价" },
    );
    expect(解析报价价格调整({ 价格调整: { 模式: "比例", 系数: 95, 原因: "优惠" } })).toEqual({
      mode: "ratio",
      rate: 95,
      reason: "优惠",
    });
  });
});
