import { describe, expect, it } from "vitest";

import type { 业务用户上下文 } from "../src/business-store.js";
import {
  type 区域经营总览快照渠道,
  构建区域经营总览,
  确定总览范围,
  确定渠道省份,
  解析主要服务城市,
  解析区域省份规则,
  解析城市省份,
  解析统计月份,
} from "../src/regional-overview.js";

function 创建上下文(
  roleCode: string,
  regionName = "",
  regionId = regionName ? "region-001" : "",
): 业务用户上下文 {
  return {
    userId: "user-001",
    externalUserId: "user-source-001",
    username: "test-user",
    displayName: "测试账号",
    roleCode,
    roleName: roleCode,
    dataScopeCode: roleCode === "superadmin" ? "all" : "region",
    regionId,
    regionName,
    partnerIds: [],
    partnerExternalIds: [],
    partnerName: "",
    scopeBindings: [],
  };
}

function 创建渠道(覆盖: Partial<区域经营总览快照渠道> = {}): 区域经营总览快照渠道 {
  return {
    partnerId: "partner-001",
    partnerName: "测试渠道",
    statusCode: "active",
    extraStatus: "",
    cityName: "广州市",
    serviceArea: "",
    regionName: "广州区",
    bigRegionName: "大南区",
    firstVisit: true,
    training: true,
    customerOpen: true,
    certification: false,
    registration: true,
    firstOrder: true,
    opportunityAmount: 1000000,
    confirmedOrderAmount: 500000,
    pendingApprovals: 0,
    ...覆盖,
  };
}

describe("经营区域归省规则", () => {
  it("广州区、深圳区归广东省，北区两类归北京市", () => {
    expect(解析区域省份规则("广州区")?.省份列表).toEqual(["广东省"]);
    expect(解析区域省份规则("深圳区")?.省份列表).toEqual(["广东省"]);
    expect(解析区域省份规则("北区（政企企业）")?.省份列表).toEqual(["北京市"]);
    expect(解析区域省份规则("北区（政府企业）")?.省份列表).toEqual(["北京市"]);
    expect(确定渠道省份("广州区", "广州市")).toBe("广东省");
    expect(确定渠道省份("深圳区", "深圳市")).toBe("广东省");
    expect(确定渠道省份("北区（政企企业）", "北京市")).toBe("北京市");
    expect(解析区域省份规则("东北区")?.省份列表).toEqual(["辽宁省", "吉林省", "黑龙江省"]);
  });

  it("西区覆盖西部十二省份，并能按城市归入对应省份", () => {
    const 规则 = 解析区域省份规则("西区");
    expect(规则?.省份列表).toHaveLength(12);
    expect(规则?.省份列表).toEqual(
      expect.arrayContaining(["重庆市", "四川省", "陕西省", "新疆维吾尔自治区"]),
    );
    expect(确定渠道省份("西区", "成都市")).toBe("四川省");
    expect(确定渠道省份("西区", "乌鲁木齐市")).toBe("新疆维吾尔自治区");
    expect(确定渠道省份("西区", "重庆市")).toBe("重庆市");
    expect(确定渠道省份("西区", "北京市")).toBe("北京市");
    expect(确定渠道省份("西区", "陕西")).toBe("陕西省");
    expect(确定渠道省份("西区", "")).toBe("");
  });

  it("多省区域按所在城市展示，跨区城市不再进入未归属", () => {
    expect(确定渠道省份("浙赣区", "上海")).toBe("上海市");
    expect(确定渠道省份("浙赣区", "北京市")).toBe("北京市");
    expect(确定渠道省份("晋冀区", "山西")).toBe("山西省");
    expect(解析城市省份("山西")).toBe("山西省");
    expect(解析城市省份("陕西省")).toBe("陕西省");
  });

  it("单省区域按渠道所属区域归省，外省城市只用于展示映射", () => {
    expect(解析城市省份("深圳市")).toBe("广东省");
    expect(确定渠道省份("上海区（非金）", "深圳市")).toBe("上海市");
    expect(确定渠道省份("山东区", "北京市")).toBe("山东省");
    expect(确定渠道省份("深圳区", "南宁市")).toBe("广东省");
    expect(确定渠道省份("深圳区", "")).toBe("广东省");
    expect(确定渠道省份("深圳区", "无法识别的城市")).toBe("广东省");
  });

  it("区域缺失时按真实城市归省，无法识别城市时保持待核对", () => {
    expect(确定渠道省份("", "深圳市")).toBe("广东省");
    expect(确定渠道省份("", "成都市")).toBe("四川省");
    expect(确定渠道省份("", "")).toBe("");
    expect(确定渠道省份("无法识别的区域", "成都市")).toBe("四川省");
  });

  it("地图归省优先使用渠道服务区域，服务区域为空时回退所属区域", () => {
    expect(解析主要服务城市(["苏州市"])).toBe("苏州市");
    expect(解析主要服务城市("武汉，宜昌，长沙")).toBe("武汉");
    expect(解析主要服务城市("")).toBe("");
    expect(确定渠道省份("山东区", "北京市", "苏州市")).toBe("江苏省");
    expect(确定渠道省份("山东区", "北京市", "")).toBe("山东省");
    expect(确定渠道省份("山东区", "北京市", "无法识别")).toBe("山东省");
    expect(确定渠道省份("西区", "", "武汉，宜昌，长沙")).toBe("湖北省");
    expect(确定渠道省份("西区", "成都市", "")).toBe("四川省");
  });
});

describe("经营总揽口径与权限边界", () => {
  it("只接受合法统计月份，并按自然月计算结束日期", () => {
    expect(解析统计月份("2026-02")).toEqual({
      月份: "2026-02",
      起始日期: "2026-02-01",
      结束日期: "2026-03-01",
    });
    expect(() => 解析统计月份("2026-13")).toThrow("统计月份格式不正确");
    expect(() => 解析统计月份("1999-12")).toThrow("统计月份超出允许范围");
  });

  it("超管为全国范围，区管只绑定本人正式辖区", () => {
    const 全国 = 确定总览范围(创建上下文("superadmin"));
    expect(全国.类型).toBe("national");
    expect(全国.已映射省份).toHaveLength(34);

    const 广东区管 = 确定总览范围(创建上下文("region_manager", "广州区"));
    expect(广东区管).toMatchObject({
      类型: "region",
      名称: "广州区",
      已映射省份: ["广东省"],
      未映射区域: [],
    });

    expect(() => 确定总览范围(创建上下文("partner_admin", "广州区"))).toThrow(
      "经营总揽仅对超级管理员和区域管理员开放",
    );
    expect(() => 确定总览范围(创建上下文("region_manager"))).toThrow(
      "当前区域管理员未绑定正式辖区",
    );
  });

  it("汇总、六段成长、贸易口径和待核对渠道使用同一套快照", () => {
    const 范围 = 确定总览范围(创建上下文("region_manager", "广州区"));
    const 渠道快照 = [
      创建渠道(),
      创建渠道({
        partnerId: "partner-002",
        partnerName: "深圳测试渠道",
        cityName: "深圳市",
        firstVisit: true,
        training: true,
        customerOpen: false,
        registration: false,
        firstOrder: true,
        opportunityAmount: 200000,
        confirmedOrderAmount: 300000,
        pendingApprovals: 1,
      }),
      创建渠道({
        partnerId: "partner-003",
        partnerName: "城市待核对渠道",
        cityName: "北京市",
        firstVisit: true,
        training: false,
        customerOpen: false,
        registration: false,
        firstOrder: false,
        opportunityAmount: 0,
        confirmedOrderAmount: 0,
      }),
    ];
    const 结果 = 构建区域经营总览(范围, 渠道快照, "2026-11", "2026-12-01T00:00:00.000Z");

    expect(结果.汇总).toMatchObject({
      渠道总数: 3,
      合作中渠道: 3,
      首单渠道: 2,
      首单率: 66.7,
      有效商机金额: 1200000,
      确认订单金额: 800000,
      待审批: 1,
    });
    expect(结果.省份).toHaveLength(1);
    expect(结果.省份[0]).toMatchObject({
      名称: "广东省",
      渠道总数: 3,
      首单渠道: 2,
      首单率: 66.7,
      有效商机金额: 1200000,
      确认订单金额: 800000,
      待审批: 1,
    });
    expect(结果.省份[0]?.阶段).toMatchObject({
      firstVisit: 3,
      training: 2,
      customerOpen: 1,
      certification: 0,
      registration: 1,
      firstOrder: 2,
    });
    expect(结果.区域[0]).toMatchObject({
      名称: "广州区",
      所属大区: "大南区",
      渠道总数: 3,
      阶段: {
        firstVisit: 3,
        training: 2,
        customerOpen: 1,
        certification: 0,
        registration: 1,
        firstOrder: 2,
      },
    });
    expect(结果.城市).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          名称: "广州市",
          省份: "广东省",
          渠道总数: 1,
          合作中渠道: 1,
          首单渠道: 1,
        }),
        expect.objectContaining({ 名称: "深圳市", 省份: "广东省", 渠道总数: 1 }),
        expect.objectContaining({ 名称: "北京市", 省份: "广东省", 渠道总数: 1 }),
      ]),
    );
    expect(结果.阶段.find((项) => 项.代码 === "firstOrder")?.数量).toBe(2);
    expect(结果.范围.待核对渠道数).toBe(0);
    expect(结果.经营提醒.map((项) => 项.标题)).not.toContain("待核对渠道 1 家");

    const 空结果 = 构建区域经营总览(范围, [], "2026-11", "2026-12-01T00:00:00.000Z");
    expect(空结果.区域[0]).toMatchObject({
      名称: "广州区",
      所属大区: "",
      渠道总数: 0,
      阶段: {
        firstVisit: 0,
        training: 0,
        customerOpen: 0,
        certification: 0,
        registration: 0,
        firstOrder: 0,
      },
    });
    expect(空结果.城市).toEqual([]);
  });

  it("多省区域跨区城市按城市展示，不计入未归属，区域业绩仍归原区域", () => {
    const 范围 = 确定总览范围(创建上下文("region_manager", "西区"));
    const 结果 = 构建区域经营总览(
      范围,
      [
        创建渠道({
          partnerId: "partner-cross-province",
          partnerName: "跨区城市渠道",
          regionName: "西区",
          cityName: "北京市",
          opportunityAmount: 100000,
          confirmedOrderAmount: 50000,
        }),
      ],
      "2026-12",
      "2026-12-15T00:00:00.000Z",
    );
    expect(结果.范围.待核对渠道数).toBe(0);
    expect(结果.区域[0]).toMatchObject({
      名称: "西区",
      渠道总数: 1,
      有效商机金额: 100000,
      确认订单金额: 50000,
    });
    expect(结果.省份.find((省份) => 省份.名称 === "北京市")).toBeUndefined();
  });

  it("全国总览按服务区域优先归省，服务区域为空时回退所属区域", () => {
    const 范围 = 确定总览范围(创建上下文("superadmin"));
    const 结果 = 构建区域经营总览(
      范围,
      [
        创建渠道({
          partnerId: "partner-service-area",
          partnerName: "服务区域优先渠道",
          regionName: "山东区",
          cityName: "济南市",
          serviceArea: "苏州市",
          opportunityAmount: 100000,
        }),
        创建渠道({
          partnerId: "partner-region-fallback",
          partnerName: "所属区域回退渠道",
          regionName: "山东区",
          cityName: "济南市",
          serviceArea: "",
          opportunityAmount: 200000,
        }),
      ],
      "2026-12",
      "2026-12-22T00:00:00.000Z",
    );
    expect(结果.省份.find((省份) => 省份.名称 === "江苏省")?.渠道总数).toBe(1);
    expect(结果.省份.find((省份) => 省份.名称 === "山东省")?.渠道总数).toBe(1);
    expect(结果.省份.find((省份) => 省份.名称 === "山东省")?.有效商机金额).toBe(200000);
  });
});
