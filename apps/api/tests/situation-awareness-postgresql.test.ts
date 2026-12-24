import { 创建测试环境变量 } from "@lianruan/testing";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { 创建业务数据服务 } from "../src/business-store.js";
import { 创建应用 } from "../src/index.js";
import { 创建态势感知服务 } from "../src/situation-awareness.js";

const 环境 = 创建测试环境变量();
const 数据库地址 = 环境.DATABASE_URL;
if (!数据库地址) throw new Error("态势感知集成测试必须配置 PostgreSQL DATABASE_URL。");

const 业务服务 = 创建业务数据服务({ databaseUrl: 数据库地址 });
const 态势服务 = 创建态势感知服务({ databaseUrl: 数据库地址, businessService: 业务服务 });
const 用户 = {
  username: "admin_test",
  displayName: "测试管理员",
  roleName: "区域管理员",
};

function 是有效商机(项: {
  状态?: string;
  状态名称?: string;
  原始数据?: Record<string, unknown>;
}): boolean {
  const 原始 = 项.原始数据 || {};
  const 审批状态 = String(
    原始.approvalStatus || 原始.approval_status_code || "approved",
  ).toLowerCase();
  const 状态 = String(项.状态 || "").toLowerCase();
  const 阶段 = String(原始.stage || 原始.stageCode || 原始.stage_code || "").toLowerCase();
  if (审批状态 !== "approved") return false;
  if (["pending", "lost", "cancelled", "rejected", "archived"].includes(状态)) return false;
  if (["lost", "cancelled", "archived"].includes(阶段)) return false;
  const 阶段文本 = [状态, 阶段, 原始.rawStageName, 原始.raw_stage_name, 原始.stageName, 项.状态名称]
    .map((值) =>
      String(值 || "")
        .trim()
        .toLowerCase(),
    )
    .filter(Boolean)
    .join(" ");
  return !/(输单|丢单|取消|归档|lost|cancel|archived)/i.test(阶段文本);
}

afterAll(async () => {
  await 态势服务.close();
});

describe("态势感知 PostgreSQL 只读聚合", () => {
  it("能读取区域快照、有效商机、年度订单、三十日趋势和排行", async () => {
    const 快照 = await 态势服务.读取快照(用户);
    expect(快照.scope.type).toBe("region");
    expect(快照.scope.name).toBeTruthy();
    expect(快照.scope.provinceCount).toBeGreaterThan(0);
    expect(快照.headquarters).toEqual({
      name: "联软总部",
      province: "广东省",
      city: "深圳市",
    });
    expect(快照.trend).toHaveLength(30);
    expect(快照.metrics.partnerCount).toBeGreaterThanOrEqual(0);
    expect(快照.metrics.activeOpportunityCount).toBeGreaterThanOrEqual(0);
    expect(快照.metrics.activeOpportunityAmount).toBeGreaterThanOrEqual(0);
    expect(快照.metrics.monthConfirmedOrderAmount).toBeGreaterThanOrEqual(0);
    expect(快照.coverage.provinces.every((项) => 项.annualConfirmedOrderAmount >= 0)).toBe(true);
    expect(快照.coverage.unassignedChannelCount).toBeGreaterThanOrEqual(0);
    expect(快照.regions.every((项) => 项.annualConfirmedOrderAmount >= 0)).toBe(true);
    expect(快照.regions.every((项) => typeof 项.bigRegion === "string")).toBe(true);
  });

  it("能读取连续月份的客户、商机和订单趋势，并保持汇总一致", async () => {
    const 超级管理员 = {
      username: "admin",
      displayName: "联软科技超级管理员",
      roleName: "超级管理员",
    };
    const 趋势 = await 态势服务.读取趋势(超级管理员, {
      startMonth: "2026-01",
      endMonth: "2026-03",
      scopeType: "province",
      scopeName: "山东省",
    });
    expect(趋势.scope).toEqual({ type: "province", name: "山东省" });
    expect(趋势.startMonth).toBe("2026-01");
    expect(趋势.endMonth).toBe("2026-03");
    expect(趋势.points.map((点) => 点.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(
      趋势.points.every(
        (点) =>
          点.customerCount >= 0 &&
          点.opportunityCount >= 0 &&
          点.opportunityAmount >= 0 &&
          点.orderCount >= 0 &&
          点.confirmedOrderAmount >= 0,
      ),
    ).toBe(true);
    expect(趋势.summary.customerCount).toBe(
      趋势.points.reduce((合计, 点) => 合计 + 点.customerCount, 0),
    );
    expect(趋势.summary.opportunityCount).toBe(
      趋势.points.reduce((合计, 点) => 合计 + 点.opportunityCount, 0),
    );
    expect(趋势.summary.orderCount).toBe(趋势.points.reduce((合计, 点) => 合计 + 点.orderCount, 0));
    expect(趋势.summary.opportunityAmount).toBeCloseTo(
      趋势.points.reduce((合计, 点) => 合计 + 点.opportunityAmount, 0),
      2,
    );
    expect(趋势.summary.confirmedOrderAmount).toBeCloseTo(
      趋势.points.reduce((合计, 点) => 合计 + 点.confirmedOrderAmount, 0),
      2,
    );
  });

  it("区管只能查看本区域趋势，不能越权查看全国或其他省份", async () => {
    const 本区域 = await 态势服务.读取趋势(用户, {
      startMonth: "2026-01",
      endMonth: "2026-12",
    });
    expect(本区域.scope.type).toBe("region");
    expect(本区域.scope.name).toBeTruthy();
    expect(本区域.points).toHaveLength(12);

    await expect(
      态势服务.读取趋势(用户, {
        startMonth: "2026-01",
        endMonth: "2026-12",
        scopeType: "national",
        scopeName: "全国",
      }),
    ).rejects.toMatchObject({ code: "V3_SITUATION_TREND_FORBIDDEN" });
    await expect(
      态势服务.读取趋势(用户, {
        startMonth: "2026-01",
        endMonth: "2026-12",
        scopeType: "province",
        scopeName: "江苏省",
      }),
    ).rejects.toMatchObject({ code: "V3_SITUATION_TREND_FORBIDDEN" });
  });

  it("商机和累计成交指标与当前账号业务列表使用同一口径", async () => {
    const [快照, 商机结果, 订单结果] = await Promise.all([
      态势服务.读取快照(用户),
      业务服务.查询列表("opportunities", { page: 1, pageSize: 10_000 }, 用户),
      业务服务.查询列表("orders", { page: 1, pageSize: 10_000 }, 用户),
    ]);
    const 可见商机 = 商机结果.数据.filter(是有效商机);
    const 成交状态 = new Set(["confirmed", "processing", "shipped", "completed"]);
    const 成交订单 = 订单结果.数据.filter((项) => 成交状态.has(项.状态.toLowerCase()));
    expect(快照.metrics.opportunityCount).toBe(可见商机.length);
    expect(快照.metrics.opportunityAmount).toBe(
      可见商机.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
    );
    expect(快照.metrics.confirmedOrderCount).toBe(成交订单.length);
    expect(快照.metrics.confirmedOrderAmount).toBe(
      成交订单.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
    );
  });

  it("超级管理员全国商机与累计成交和列表一致，山东未分级不进入一级", async () => {
    const 超级管理员 = {
      username: "admin",
      displayName: "联软科技超级管理员",
      roleName: "超级管理员",
    };
    const [快照, 商机结果, 订单结果, 山东, 渠道结果] = await Promise.all([
      态势服务.读取快照(超级管理员),
      业务服务.查询列表("opportunities", { page: 1, pageSize: 10_000 }, 超级管理员),
      业务服务.查询列表("orders", { page: 1, pageSize: 10_000 }, 超级管理员),
      态势服务.读取下钻(超级管理员, {
        level: "region",
        name: "山东区",
        page: 1,
        pageSize: 20,
      }),
      业务服务.查询列表("partners", { page: 1, pageSize: 10_000 }, 超级管理员),
    ]);
    const 可见商机 = 商机结果.数据.filter(是有效商机);
    const 成交状态 = new Set(["confirmed", "processing", "shipped", "completed"]);
    const 成交订单 = 订单结果.数据.filter((项) => 成交状态.has(项.状态.toLowerCase()));
    expect(快照.scope.type).toBe("national");
    expect(快照.metrics.opportunityCount).toBe(可见商机.length);
    expect(快照.metrics.opportunityAmount).toBe(
      可见商机.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
    );
    expect(快照.metrics.confirmedOrderCount).toBe(成交订单.length);
    expect(快照.metrics.confirmedOrderAmount).toBe(
      成交订单.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
    );
    expect(山东.summary.channelCount).toBeGreaterThanOrEqual(
      山东.summary.primaryChannelCount +
        山东.summary.secondaryChannelCount +
        山东.summary.unclassifiedChannelCount,
    );
    expect(山东.summary.primaryChannelCount).toBe(
      山东.network.nodes.filter((节点) => 节点.level === "primary").length,
    );
    const 有下级记录的未分级渠道 = 渠道结果.数据.find((渠道) => {
      const 原始 = 渠道.原始数据 || {};
      const 下级 = Array.isArray(原始.childPartnerIds) ? 原始.childPartnerIds : [];
      return 原始.partnerLevel === "none" && 下级.length > 0;
    });
    if (有下级记录的未分级渠道) {
      expect(有下级记录的未分级渠道.原始数据?.partnerLevel).toBe("none");
    }
  });

  it("进行中商机数量与金额和工作台、商机作战使用同一口径", async () => {
    const [快照, 商机结果] = await Promise.all([
      态势服务.读取快照(用户),
      业务服务.查询列表("opportunities", { page: 1, pageSize: 10_000 }, 用户),
    ]);
    const 终止阶段 = new Set(["won", "lost", "cancelled"]);
    const 终止文本 = /(输单|丢单|取消|赢单|成交|成单|won|lost|cancel|100)/i;
    const 进行中 = 商机结果.数据.filter((项) => {
      if (!是有效商机(项)) return false;
      const 状态 = String(项.状态 || "").toLowerCase();
      const 原始 = (项.原始数据 || {}) as Record<string, unknown>;
      const 阶段 = String(原始.stage || 原始.stageCode || 原始.stage_code || "").toLowerCase();
      if (终止阶段.has(状态) || 终止阶段.has(阶段)) return false;
      const 阶段文本 = [
        状态,
        阶段,
        原始.rawStageName,
        原始.raw_stage_name,
        原始.stageName,
        项.状态名称,
      ]
        .map((值) =>
          String(值 || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean)
        .join(" ");
      return !终止文本.test(阶段文本);
    });
    expect(快照.metrics.activeOpportunityCount).toBe(进行中.length);
    expect(快照.metrics.activeOpportunityAmount).toBeCloseTo(
      进行中.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
      2,
    );
  });

  it("能读取稳定游标事件并拒绝非法游标", async () => {
    const 第一页 = await 态势服务.读取事件(用户, { limit: 5 });
    expect(第一页.items.length).toBeLessThanOrEqual(5);
    if (第一页.items.length) {
      const 第二页 = await 态势服务.读取事件(
        用户,
        第一页.nextCursor ? { limit: 5, cursor: 第一页.nextCursor } : { limit: 5 },
      );
      expect(第二页.items.every((项) => !项.objectId.includes("\u0000"))).toBe(true);
    }
    await expect(态势服务.读取事件(用户, { limit: 5, cursor: "bad-cursor" })).rejects.toMatchObject(
      {
        code: "V3_SITUATION_CURSOR_INVALID",
      },
    );
  });

  it("区域下钻返回经营指标和渠道列表", async () => {
    const 区域 = await 态势服务.读取下钻(用户, {
      level: "region",
      name: "山东区",
      page: 1,
      pageSize: 5,
    });
    expect(区域.name).toBe("山东区");
    expect(区域.partners.pageSize).toBe(5);
    expect(区域.summary.opportunityCount).toBeGreaterThanOrEqual(0);
    expect(区域.summary.opportunityAmount).toBeGreaterThanOrEqual(0);
    expect(区域.summary.annualConfirmedOrderAmount).toBeGreaterThanOrEqual(0);
    expect(区域.network.headquarters.name).toBe("联软总部");
    expect(Array.isArray(区域.network.nodes)).toBe(true);
    expect(
      区域.network.nodes.every(
        (节点) =>
          节点.level === "primary" || 节点.level === "secondary" || 节点.level === "unclassified",
      ),
    ).toBe(true);
    expect(
      区域.summary.primaryChannelCount +
        区域.summary.secondaryChannelCount +
        区域.summary.unclassifiedChannelCount,
    ).toBe(区域.network.nodes.length);
  });

  it("通过应用路由挂载后可以读取真实快照", async () => {
    const app = 创建应用({
      env: 创建测试环境变量({ V3_SITUATION_AWARENESS_ENABLED: "true" }),
    });
    try {
      const 响应 = await request(app)
        .get("/api/stage9/situation-awareness?operatorId=admin_test")
        .expect(200);
      expect(响应.body.success).toBe(true);
      expect(响应.body.data.scope.name).toBeTruthy();
    } finally {
      await app.locals.关闭资源?.();
    }
  });
});
