import { describe, expect, it } from "vitest";

import type { 下钻结果 } from "../src/api/situation-awareness-client.js";
import { 构建下钻渠道网络 } from "../src/features/situation-awareness/channel-network.js";

const 测试下钻结果: 下钻结果 = {
  level: "province",
  name: "山东省",
  metric: "opportunityCount",
  summary: {
    channelCount: 3,
    activeChannelCount: 2,
    registered: true,
    effective: true,
    opportunityCount: 1,
    opportunityAmount: 100,
    annualConfirmedOrderAmount: 0,
    primaryChannelCount: 1,
    secondaryChannelCount: 1,
    unclassifiedChannelCount: 1,
  },
  regions: [],
  partners: { items: [], total: 3, page: 1, pageSize: 20 },
  network: {
    headquarters: { name: "联软总部", province: "广东省", city: "深圳市" },
    nodes: [
      {
        id: "primary-1",
        name: "明确一级",
        level: "primary",
        province: "山东省",
        city: "济南市",
        region: "山东区",
        status: "active",
        statusName: "合作中",
        parentId: "",
        parentName: "",
        childCount: 1,
        opportunityCount: 3,
        opportunityAmount: 300,
        annualConfirmedOrderAmount: 100,
      },
      {
        id: "secondary-1",
        name: "明确二级",
        level: "secondary",
        province: "山东省",
        city: "青岛市",
        region: "山东区",
        status: "active",
        statusName: "合作中",
        parentId: "primary-1",
        parentName: "明确一级",
        childCount: 0,
        opportunityCount: 1,
        opportunityAmount: 100,
        annualConfirmedOrderAmount: 0,
      },
      {
        id: "unclassified-1",
        name: "未分级渠道",
        level: "unclassified",
        province: "山东省",
        city: "烟台市",
        region: "山东区",
        status: "active",
        statusName: "合作中",
        parentId: "",
        parentName: "",
        childCount: 0,
        opportunityCount: 0,
        opportunityAmount: 0,
        annualConfirmedOrderAmount: 0,
      },
    ],
  },
};

describe("态势感知渠道网络", () => {
  it("未分级渠道保留在数据中，但不生成一级或上下级航线", () => {
    const 网络 = 构建下钻渠道网络(测试下钻结果);
    expect(网络.nodes.some((节点) => 节点.id === "unclassified-1")).toBe(true);
    expect(网络.edges).toEqual([
      { from: "headquarters", to: "primary-1", type: "headquarters-primary" },
      { from: "primary-1", to: "secondary-1", type: "primary-secondary" },
    ]);
  });
});
