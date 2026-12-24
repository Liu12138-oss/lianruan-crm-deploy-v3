import { 创建测试环境变量 } from "@lianruan/testing";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { 创建应用 } from "../src/index.js";
import type { 态势感知服务 } from "../src/situation-awareness.js";

const 快照 = {
  scope: { type: "national" as const, name: "全国", provinceCount: 34, regionCount: 1 },
  headquarters: { name: "联软总部", province: "广东省", city: "深圳市" },
  generatedAt: "2026-12-04T00:00:00.000Z",
  dataAsOf: "2026-12-04T00:00:00.000Z",
  metrics: {
    annualTargetCompletionRate: 0.5,
    targetCoverageRate: 0.8,
    opportunityCount: 3,
    opportunityAmount: 200,
    confirmedOrderAmount: 300,
    confirmedOrderCount: 2,
    annualConfirmedOrderAmount: 250,
    monthConfirmedOrderAmount: 100,
    activeOpportunityCount: 3,
    activeOpportunityAmount: 200,
    activePartnerCount: 8,
    partnerCount: 10,
    todayNewOpportunityCount: 1,
    todayNewOrderCount: 2,
  },
  coverage: { provinces: [], unassignedChannelCount: 0 },
  reconciliation: {
    unassignedChannelCount: 0,
    unassignedOpportunityCount: 0,
    unassignedOpportunityAmount: 0,
    unassignedAnnualConfirmedOrderAmount: 0,
    unassignedChannels: [],
  },
  regions: [],
  stages: [],
  trend: [],
  ranking: [],
};

function 创建假服务() {
  const 读取快照 = vi.fn(async () => 快照);
  const 读取趋势 = vi.fn(async () => ({
    scope: { type: "national" as const, name: "全国" },
    startMonth: "2026-01",
    endMonth: "2026-12",
    dataAsOf: "2026-12-04T00:00:00.000Z",
    points: [],
    summary: {
      customerCount: 0,
      opportunityCount: 0,
      opportunityAmount: 0,
      orderCount: 0,
      confirmedOrderAmount: 0,
      peakMonth: "",
    },
  }));
  const 读取事件 = vi.fn(async () => ({
    items: [],
    nextCursor: null,
    hasMore: false,
    dataAsOf: 快照.dataAsOf,
  }));
  const 读取下钻 = vi.fn(async () => ({
    level: "province" as const,
    name: "广东省",
    metric: "effective" as const,
    summary: {
      channelCount: 0,
      activeChannelCount: 0,
      registered: false,
      effective: false,
      opportunityCount: 0,
      opportunityAmount: 0,
      annualConfirmedOrderAmount: 0,
      primaryChannelCount: 0,
      secondaryChannelCount: 0,
      unclassifiedChannelCount: 0,
    },
    regions: [],
    partners: { items: [], total: 0, page: 1, pageSize: 20 },
    network: {
      headquarters: { name: "联软总部", province: "广东省", city: "深圳市" },
      nodes: [],
    },
  }));
  const service = {
    读取快照,
    读取趋势,
    读取事件,
    读取下钻,
    close: vi.fn(async () => undefined),
  } satisfies 态势感知服务;
  return { service, 读取快照, 读取趋势, 读取事件, 读取下钻 };
}

describe("态势感知只读接口", () => {
  const 环境 = 创建测试环境变量({ V3_SITUATION_AWARENESS_ENABLED: "true" });

  it("开关开启时返回快照并绑定当前账号", async () => {
    const { service, 读取快照 } = 创建假服务();
    const app = 创建应用({ env: 环境, situationService: service });
    const res = await request(app).get("/api/stage9/situation-awareness?operatorId=test_user");
    expect(res.status).toBe(200);
    expect(res.body.data.metrics.activeOpportunityCount).toBe(3);
    expect(res.body.data.metrics.activeOpportunityAmount).toBe(200);
    expect(res.body.data.headquarters.name).toBe("联软总部");
    expect(读取快照).toHaveBeenCalledWith(expect.objectContaining({ username: "test_user" }));
  });

  it("事件游标和限制进入服务层，非法下钻分页返回中文错误", async () => {
    const { service, 读取事件 } = 创建假服务();
    const app = 创建应用({ env: 环境, situationService: service });
    await request(app)
      .get("/api/stage9/situation-awareness/events?operatorId=test_user&after=a&limit=50")
      .expect(200);
    expect(读取事件).toHaveBeenCalledWith(expect.anything(), { cursor: "a", limit: 50 });

    const 错页 = await request(app).get(
      "/api/stage9/situation-awareness/drilldown?operatorId=test_user&level=region&name=广州区&pageSize=101",
    );
    expect(错页.status).toBe(400);
    expect(错页.body.error.message).toContain("超出允许范围");
  });

  it("省份和区域下钻只接受受控层级", async () => {
    const { service, 读取下钻 } = 创建假服务();
    const app = 创建应用({ env: 环境, situationService: service });
    await request(app)
      .get(
        "/api/stage9/situation-awareness/drilldown?operatorId=test_user&level=province&name=广东省",
      )
      .expect(200);
    expect(读取下钻).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ level: "province", name: "广东省" }),
    );
    const 下钻响应 = await request(app).get(
      "/api/stage9/situation-awareness/drilldown?operatorId=test_user&level=province&name=广东省",
    );
    expect(下钻响应.body.data.network.headquarters.city).toBe("深圳市");
    expect(Array.isArray(下钻响应.body.data.network.nodes)).toBe(true);

    const 非法层级 = await request(app).get(
      "/api/stage9/situation-awareness/drilldown?operatorId=test_user&level=city&name=广州",
    );
    expect(非法层级.status).toBe(400);
  });

  it("下钻会把地图口径传入服务层并拒绝非法口径", async () => {
    const { service, 读取下钻 } = 创建假服务();
    const app = 创建应用({ env: 环境, situationService: service });
    await request(app)
      .get(
        "/api/stage9/situation-awareness/drilldown?operatorId=test_user&level=province&name=广东省&metric=opportunityCount",
      )
      .expect(200);
    expect(读取下钻).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ metric: "opportunityCount" }),
    );

    const 非法口径 = await request(app).get(
      "/api/stage9/situation-awareness/drilldown?operatorId=test_user&level=province&name=广东省&metric=unknown",
    );
    expect(非法口径.status).toBe(400);
    expect(非法口径.body.error.message).toContain("地图口径不合法");
  });

  it("业务趋势会把月份和区域范围传入服务层，并拒绝非法参数", async () => {
    const { service, 读取趋势 } = 创建假服务();
    const app = 创建应用({ env: 环境, situationService: service });
    await request(app)
      .get(
        "/api/stage9/situation-awareness/trend?operatorId=test_user&startMonth=2026-01&endMonth=2026-12&scopeType=bigRegion&scopeName=大北区",
      )
      .expect(200);
    expect(读取趋势).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        startMonth: "2026-01",
        endMonth: "2026-12",
        scopeType: "bigRegion",
        scopeName: "大北区",
      }),
    );

    const 非法月份 = await request(app).get(
      "/api/stage9/situation-awareness/trend?operatorId=test_user&startMonth=2026-13",
    );
    expect(非法月份.status).toBe(400);
    expect(非法月份.body.error.message).toContain("格式不正确");

    const 倒置月份 = await request(app).get(
      "/api/stage9/situation-awareness/trend?operatorId=test_user&startMonth=2026-12&endMonth=2026-01",
    );
    expect(倒置月份.status).toBe(400);
    expect(倒置月份.body.error.message).toContain("开始月份不能晚于结束月份");

    const 非法层级 = await request(app).get(
      "/api/stage9/situation-awareness/trend?operatorId=test_user&scopeType=city&scopeName=深圳",
    );
    expect(非法层级.status).toBe(400);

    const 缺少范围 = await request(app).get(
      "/api/stage9/situation-awareness/trend?operatorId=test_user&scopeType=province",
    );
    expect(缺少范围.status).toBe(400);
  });

  it("未登录请求不会进入态势感知服务", async () => {
    const { service, 读取快照, 读取趋势 } = 创建假服务();
    const app = 创建应用({
      env: 创建测试环境变量({
        V3_SITUATION_AWARENESS_ENABLED: "true",
        V3_BUSINESS_LEGACY_IDENTITY_ENABLED: "false",
        V3_DELIVERY_AUTH_ENABLED: "false",
      }),
      situationService: service,
    });
    const res = await request(app).get("/api/stage9/situation-awareness");
    expect(res.status).toBe(401);
    expect(读取快照).not.toHaveBeenCalled();
    const 趋势响应 = await request(app).get("/api/stage9/situation-awareness/trend");
    expect(趋势响应.status).toBe(401);
    expect(读取趋势).not.toHaveBeenCalled();
  });
});
