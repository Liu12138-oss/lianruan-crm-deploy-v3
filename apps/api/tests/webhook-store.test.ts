import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";

import { 创建Webhook管理服务 } from "../src/webhook-store.js";

const 测试用户 = {
  username: "webhook_store_superadmin",
  requestId: "00000000-0000-4000-8000-000000000401",
};

function 创建无密钥数据库连接池(): Pool {
  const 查询 = vi.fn(async (sql: string) => {
    if (sql.includes("FROM iam.users")) {
      return {
        rows: [{ id: "00000000-0000-4000-8000-000000000402", username: 测试用户.username }],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM integration.webhook_settings")) {
      return {
        rows: [
          {
            enabled: false,
            effective_at: null,
            row_version: "1",
            updated_at: new Date("2026-11-12T00:00:00.000Z"),
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM integration.webhook_event_settings")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("enabled_target_count")) {
      return {
        rows: [
          {
            enabled_target_count: "0",
            pending_delivery_count: "0",
            failed_delivery_count: "0",
            contract_error_count: "0",
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM integration.webhook_targets")) {
      return { rows: [], rowCount: 0 };
    }
    throw new Error(`未预期的测试查询：${sql}`);
  });
  return { query: 查询 } as unknown as Pool;
}

describe("Webhook 管理服务缺少部署加密密钥", () => {
  it("仍可读取概览，事件目录保持默认关闭", async () => {
    const 服务 = 创建Webhook管理服务({
      pool: 创建无密钥数据库连接池(),
      allowedCidrs: ["10.0.0.0/8"],
    });

    const 概览 = await 服务.查询概览(测试用户);

    expect(概览.global.enabled).toBe(false);
    expect(概览.events).toHaveLength(11);
    expect(概览.events.every((事件) => !事件.enabled)).toBe(true);
    expect(概览.targets).toEqual([]);
  });

  it("新增目标、编辑目标和试发明确返回密钥未配置，不返回服务级空概览", async () => {
    const 服务 = 创建Webhook管理服务({
      pool: 创建无密钥数据库连接池(),
      allowedCidrs: ["10.0.0.0/8"],
    });

    await expect(
      服务.新增目标(测试用户, {
        targetName: "渠道项目交付平台",
        protocol: "http",
        ip: "10.9.86.67",
        port: 8080,
        path: "/webhook/crm",
        secret: "test-secret-123",
        confirm: true,
      }),
    ).rejects.toMatchObject({
      code: "V3_WEBHOOK_ENCRYPTION_KEY_UNAVAILABLE",
      statusCode: 503,
    });

    await expect(
      服务.编辑目标(测试用户, "00000000-0000-4000-8000-000000000301", {
        targetName: "渠道项目交付平台",
        protocol: "http",
        ip: "10.9.86.67",
        port: 8080,
        path: "/webhook/crm",
        rowVersion: 1,
        confirm: true,
      }),
    ).rejects.toMatchObject({ code: "V3_WEBHOOK_ENCRYPTION_KEY_UNAVAILABLE" });

    await expect(
      服务.创建试发(测试用户, "00000000-0000-4000-8000-000000000301"),
    ).rejects.toMatchObject({ code: "V3_WEBHOOK_ENCRYPTION_KEY_UNAVAILABLE" });
  });
});
