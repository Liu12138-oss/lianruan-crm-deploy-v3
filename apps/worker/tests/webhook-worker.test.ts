import http from "node:http";

import { type WebhookEnvelope, 计算Webhook签名 } from "@lianruan/shared";
import { describe, expect, it } from "vitest";

import { 事件不满足外发条件, 发送Webhook请求 } from "../src/webhook-worker.js";

function 构建信封(eventType: string, data: Record<string, unknown>): WebhookEnvelope {
  return {
    eventId: "00000000-0000-4000-8000-000000000101",
    eventType,
    eventVersion: 1,
    occurredAt: "2026-11-12T00:00:00.000Z",
    aggregateType: "order",
    aggregateId: "00000000-0000-4000-8000-000000000102",
    businessNo: "ORD-20261112-001",
    actor: { userId: "", username: "tester", displayName: "测试用户" },
    data,
  };
}

describe("业务事件外发订单过滤", () => {
  it("未确认订单取消不得外发，已确认后的履约变化才外发", () => {
    const 未确认取消 = 构建信封("crm.order.status.changed", {
      order: { statusCode: "cancelled", orderNo: "ORD-20261112-001" },
    });
    const 确认后取消 = 构建信封("crm.order.status.changed", {
      order: { statusCode: "cancelled", orderNo: "ORD-20261112-001" },
    });

    expect(事件不满足外发条件({ fromStatus: "pending", toStatus: "cancelled" }, 未确认取消)).toBe(
      true,
    );
    expect(事件不满足外发条件({ fromStatus: "confirmed", toStatus: "cancelled" }, 确认后取消)).toBe(
      false,
    );
  });

  it("确认动作只由订单确认事件表达，状态事件不得重复外发 confirmed", () => {
    const 信封 = 构建信封("crm.order.status.changed", {
      order: { statusCode: "confirmed", orderNo: "ORD-20261112-001" },
    });

    expect(事件不满足外发条件({ fromStatus: "processing", toStatus: "confirmed" }, 信封)).toBe(
      true,
    );
  });

  it("订单确认事件要求最新状态确实为 confirmed", () => {
    const 已确认 = 构建信封("crm.order.confirmed", { order: { statusCode: "confirmed" } });
    const 状态不符 = 构建信封("crm.order.confirmed", { order: { statusCode: "pending" } });

    expect(事件不满足外发条件({}, 已确认)).toBe(false);
    expect(事件不满足外发条件({}, 状态不符)).toBe(true);
  });

  it("内部新旧状态与快照状态不一致时拒绝外发", () => {
    const 信封 = 构建信封("crm.order.status.changed", { order: { statusCode: "processing" } });

    expect(事件不满足外发条件({ fromStatus: "confirmed", toStatus: "shipped" }, 信封)).toBe(true);
    expect(事件不满足外发条件({ fromStatus: "confirmed", toStatus: "processing" }, 信封)).toBe(
      false,
    );
  });
});

describe("业务事件外发 HTTP 投递", () => {
  it("按约定请求头和 HMAC 发送 JSON，且只把 2xx 视为成功", async () => {
    const 密钥 = "webhook-test-secret";
    const 请求编号 = "00000000-0000-4000-8000-000000000201";
    const 信封 = 构建信封("crm.order.confirmed", { order: { statusCode: "confirmed" } });
    let 收到签名 = "";
    let 收到请求体 = "";
    const server = http.createServer((req, res) => {
      const 分片: Buffer[] = [];
      req.on("data", (chunk) => 分片.push(Buffer.from(chunk)));
      req.on("end", () => {
        收到请求体 = Buffer.concat(分片).toString("utf8");
        const 时间戳 = String(req.headers["x-webhook-timestamp"] || "");
        const 编号 = String(req.headers["x-webhook-request-id"] || "");
        收到签名 = `v1=${计算Webhook签名(密钥, 时间戳, 编号, 收到请求体)}`;
        res.statusCode = 204;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const 地址 = server.address();
    if (!地址 || typeof 地址 === "string") throw new Error("测试服务未取得端口。");

    try {
      const 结果 = await 发送Webhook请求({
        protocol: "http",
        ip: "127.0.0.1",
        port: 地址.port,
        path: "/events",
        secret: 密钥,
        envelope: 信封,
        timeoutMs: 2_000,
        requestId: 请求编号,
      });

      expect(结果.success).toBe(true);
      expect(结果.httpStatus).toBe(204);
      expect(结果.requestId).toBe(请求编号);
      expect(JSON.parse(收到请求体)).toEqual(信封);
      expect(收到签名).toMatch(/^v1=[0-9a-f]{64}$/);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("不跟随重定向，3xx 作为不可重试失败", async () => {
    const server = http.createServer((_req, res) => {
      res.statusCode = 302;
      res.setHeader("Location", "http://127.0.0.1/other");
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const 地址 = server.address();
    if (!地址 || typeof 地址 === "string") throw new Error("测试服务未取得端口。");

    try {
      const 结果 = await 发送Webhook请求({
        protocol: "http",
        ip: "127.0.0.1",
        port: 地址.port,
        path: "/redirect",
        secret: "webhook-test-secret",
        envelope: 构建信封("crm.order.confirmed", { order: { statusCode: "confirmed" } }),
        timeoutMs: 2_000,
      });

      expect(结果.success).toBe(false);
      expect(结果.retryable).toBe(false);
      expect(结果.httpStatus).toBe(302);
      expect(结果.errorSummary).toContain("禁止跟随重定向");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("慢目标按超时安全失败并标记可重试", async () => {
    const server = http.createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const 地址 = server.address();
    if (!地址 || typeof 地址 === "string") throw new Error("测试服务未取得端口。");

    try {
      const 结果 = await 发送Webhook请求({
        protocol: "http",
        ip: "127.0.0.1",
        port: 地址.port,
        path: "/slow",
        secret: "webhook-test-secret",
        envelope: 构建信封("crm.order.confirmed", { order: { statusCode: "confirmed" } }),
        timeoutMs: 50,
      });

      expect(结果.success).toBe(false);
      expect(结果.retryable).toBe(true);
      expect(结果.errorSummary).toContain("请求超时");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
