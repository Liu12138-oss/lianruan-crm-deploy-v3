import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 契约路径 = resolve(import.meta.dirname, "../openapi/situation-awareness.yaml");

describe("态势感知 OpenAPI 契约", () => {
  it("登记三个只读路径和双开关边界", async () => {
    const 内容 = await readFile(契约路径, "utf8");
    expect(内容).toContain("openapi: 3.1.0");
    expect(内容).toContain("/api/stage9/situation-awareness:");
    expect(内容).toContain("/api/stage9/situation-awareness/events:");
    expect(内容).toContain("/api/stage9/situation-awareness/drilldown:");
    expect(内容).not.toContain("/api/stage9/situation-awareness/risks:");
    expect(内容).toContain("V3_SITUATION_AWARENESS_ENABLED");
    expect(内容).toContain("VITE_SITUATION_AWARENESS_ENABLED");
    expect(内容).toContain("大屏只读");
  });

  it("声明指标空值、年度订单、游标和敏感字段边界", async () => {
    const 内容 = await readFile(契约路径, "utf8");
    expect(内容).toContain("没有目标时为 null");
    expect(内容).toContain("activeOpportunityCount");
    expect(内容).toContain("opportunityCount");
    expect(内容).toContain("confirmedOrderAmount");
    expect(内容).toContain("confirmedOrderCount");
    expect(内容).toContain("reconciliation");
    expect(内容).toContain("unclassified");
    expect(内容).toContain("opportunityAmount");
    expect(内容).toContain("annualConfirmedOrderAmount");
    expect(内容).toContain("总部信息");
    expect(内容).toContain("网络渠道节点");
    expect(内容).toContain("parentName");
    expect(内容).toContain("childCount");
    expect(内容).toContain("bigRegion");
    expect(内容).toContain("unassignedChannelCount");
    expect(内容).toContain("unassignedChannels");
    expect(内容).toContain("未归属渠道");
    expect(内容).toContain("本年度");
    expect(内容).toContain("区域摘要");
    expect(内容).toContain("after");
    expect(内容).not.toContain("riskObjectCount");
    expect(内容).not.toContain("pendingApprovalCount");
    expect(内容).toContain("不返回联系人");
    expect(内容).not.toContain("contactPhone:");
    expect(内容).not.toContain("contactEmail:");
    expect(内容).not.toMatch(/\n\s+(post|put|patch|delete):/);
  });
});
