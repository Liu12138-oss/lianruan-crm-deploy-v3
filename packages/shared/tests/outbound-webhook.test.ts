import crypto from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  type WebhookSnapshot,
  业务事件目录,
  构建Webhook试发信封,
  校验Webhook快照,
  校验Webhook目标地址,
  校验Webhook路径,
  组装Webhook信封,
  计算Webhook签名,
  计算Webhook载荷摘要,
  读取Webhook重试等待毫秒,
} from "../src/outbound-webhook.js";

const 测试快照: WebhookSnapshot = {
  eventVersion: 1,
  businessNo: "OPP-20261112-001",
  actor: {
    userId: "00000000-0000-4000-8000-000000000001",
    username: "sales01",
    displayName: "测试销售",
  },
  data: {
    opportunity: {
      opportunityNo: "OPP-20261112-001",
      customerName: "测试客户",
      contactPhone: "13800000000",
      regionManager: { userId: "", username: "", displayName: "" },
    },
    audit: {
      action: "crm.opportunity.created",
      changedFields: [],
      occurredAt: "2026-11-12T00:00:00.000Z",
    },
  },
};

describe("业务事件外发共享契约", () => {
  it("事件目录包含首期 11 类稳定事件且代码唯一", () => {
    expect(业务事件目录).toHaveLength(11);
    expect(new Set(业务事件目录.map((事件) => 事件.code)).size).toBe(11);
    expect(业务事件目录.map((事件) => 事件.code)).toContain("crm.opportunity.created");
    expect(业务事件目录.map((事件) => 事件.code)).toContain("crm.registration.approved");
    expect(业务事件目录.every((事件) => 事件.eventVersion === 1)).toBe(true);
  });

  it("快照校验拒绝旧值、非对象数据和非法操作人", () => {
    expect(校验Webhook快照(测试快照)).toBe(true);
    expect(校验Webhook快照({ ...测试快照, eventVersion: 2 })).toBe(false);
    expect(校验Webhook快照({ ...测试快照, data: [] })).toBe(false);
    expect(校验Webhook快照({ ...测试快照, actor: { userId: 1 } })).toBe(false);
    expect(校验Webhook快照({ ...测试快照, businessNo: "超长".repeat(200) })).toBe(false);
  });

  it("组装信封只采用快照公开字段，不透传内部状态字段", () => {
    const 信封 = 组装Webhook信封(
      {
        eventId: "00000000-0000-4000-8000-000000000010",
        eventType: "crm.opportunity.created",
        aggregateType: "opportunity",
        aggregateId: "00000000-0000-4000-8000-000000000011",
        occurredAt: "2026-11-12T01:02:03.000Z",
        payload: {
          fromStatus: "pending",
          toStatus: "approved",
          webhookSnapshot: 测试快照,
        },
      },
      测试快照,
    );

    expect(信封).toEqual({
      eventId: "00000000-0000-4000-8000-000000000010",
      eventType: "crm.opportunity.created",
      eventVersion: 1,
      occurredAt: "2026-11-12T01:02:03.000Z",
      aggregateType: "opportunity",
      aggregateId: "00000000-0000-4000-8000-000000000011",
      businessNo: "OPP-20261112-001",
      actor: 测试快照.actor,
      data: 测试快照.data,
    });
    expect(JSON.stringify(信封)).not.toContain("fromStatus");
    expect(JSON.stringify(信封)).not.toContain("toStatus");
  });

  it("HMAC 签名包含时间戳、请求编号和原始请求体", () => {
    const 原始请求体 = '{"eventId":"e1","data":{"金额":100}}';
    const 实际签名 = 计算Webhook签名("test-secret-value", "1762900000", "request-1", 原始请求体);
    const 期望签名 = crypto
      .createHmac("sha256", "test-secret-value")
      .update(`1762900000\nrequest-1\n${原始请求体}`)
      .digest("hex");

    expect(实际签名).toBe(期望签名);
    expect(计算Webhook载荷摘要(原始请求体)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("重试等待与六次尝试上限一致", () => {
    expect([1, 2, 3, 4, 5, 6].map(读取Webhook重试等待毫秒)).toEqual([
      30_000,
      120_000,
      600_000,
      3_600_000,
      21_600_000,
      null,
    ]);
  });

  it("试发信封使用合成事件且不携带真实业务对象", () => {
    const 信封 = 构建Webhook试发信封({
      testId: "00000000-0000-4000-8000-000000000020",
      occurredAt: "2026-11-12T00:00:00.000Z",
      targetId: "00000000-0000-4000-8000-000000000021",
      targetName: "渠道项目交付平台",
    });

    expect(信封.eventType).toBe("webhook.test");
    expect(信封.aggregateType).toBe("opportunity");
    expect(信封.data.test).toBe(true);
    expect(JSON.stringify(信封)).not.toContain("contactPhone");
  });

  it("目标地址只允许配置范围内的 IPv4 字面量", () => {
    const 目标 = { protocol: "https", ip: "10.9.86.67", port: 9443, path: "/api/crm/events" };
    expect(校验Webhook目标地址(目标).valid).toBe(true);
    expect(校验Webhook目标地址({ ...目标, ip: "192.168.1.25" }).valid).toBe(true);
    expect(校验Webhook目标地址({ ...目标, ip: "172.16.0.8" }).valid).toBe(true);
    expect(校验Webhook目标地址({ ...目标, ip: "8.8.8.8" }).valid).toBe(false);
    expect(校验Webhook目标地址({ ...目标, ip: "127.0.0.1" }).valid).toBe(false);
    expect(校验Webhook目标地址({ ...目标, ip: "169.254.169.254" }).valid).toBe(false);
    expect(校验Webhook目标地址({ ...目标, ip: "224.0.0.1" }).valid).toBe(false);
    expect(校验Webhook目标地址({ ...目标, ip: "example.com" }).valid).toBe(false);
    expect(校验Webhook目标地址({ ...目标, allowedCidrs: ["10.9.0.0/16"] }).valid).toBe(true);
    expect(校验Webhook目标地址({ ...目标, allowedCidrs: ["not-a-cidr"] }).valid).toBe(false);
  });

  it("路径拒绝查询参数、片段、控制字符和上级目录", () => {
    expect(校验Webhook路径("/api/crm/events")).toBeNull();
    expect(校验Webhook路径("/api/crm/events?token=1")).not.toBeNull();
    expect(校验Webhook路径("/api/crm/events#part")).not.toBeNull();
    expect(校验Webhook路径("/api/../admin")).not.toBeNull();
    expect(校验Webhook路径("/api/\u0000events")).not.toBeNull();
    expect(校验Webhook路径("api/events")).not.toBeNull();
  });
});
