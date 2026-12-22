import { describe, expect, it } from "vitest";

import { 掩码敏感配置, 读取应用配置 } from "../src/index.js";
import {
  加密Webhook目标密钥,
  校验Webhook目标加密密钥,
  生成Webhook目标加密密钥,
  解密Webhook目标密钥,
} from "../src/webhook-secrets.js";

describe("业务事件外发配置与密钥", () => {
  it("目标加密密钥必须是 32 字节 Base64", () => {
    const 密钥文本 = 生成Webhook目标加密密钥();
    const 密钥 = 校验Webhook目标加密密钥(密钥文本);

    expect(Buffer.from(密钥文本, "base64")).toHaveLength(32);
    expect(密钥).toHaveLength(32);
    expect(() => 校验Webhook目标加密密钥("not-base64")).toThrow("32 字节");
    expect(校验Webhook目标加密密钥(undefined)).toBeUndefined();
  });

  it("AES-256-GCM 可以解密且拒绝被篡改的密文", () => {
    const 密钥 = 校验Webhook目标加密密钥(生成Webhook目标加密密钥());
    if (!密钥) throw new Error("测试密钥生成失败。");
    const 密文 = 加密Webhook目标密钥("目标独立 HMAC 密钥-123456", 密钥);

    expect(密文.cipherText).not.toContain("HMAC");
    expect(解密Webhook目标密钥(密文, 密钥)).toBe("目标独立 HMAC 密钥-123456");
    expect(() =>
      解密Webhook目标密钥({ ...密文, authTag: Buffer.alloc(16).toString("base64") }, 密钥),
    ).toThrow("无法解密");
  });

  it("Webhook 任务默认关闭且无默认密钥、无默认目标配置", () => {
    const 配置 = 读取应用配置({ APP_ENV: "development" });

    expect(配置.webhook.enabled).toBe(false);
    expect(配置.webhook.targetSecretEncryptionKey).toBeUndefined();
    expect(配置.webhook.pollIntervalMs).toBe(5_000);
    expect(配置.webhook.claimBatchSize).toBe(50);
    expect(配置.webhook.requestTimeoutMs).toBe(10_000);
    expect(配置.webhook.maxAttempts).toBe(6);
    expect(配置.webhook.failurePauseThreshold).toBe(5);
    expect(配置.webhook.maxConcurrencyPerTarget).toBe(3);
    expect(配置.webhook.allowedCidrs).toEqual(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]);
  });

  it("启用任务进程必须配置独立加密密钥", () => {
    expect(() => 读取应用配置({ APP_ENV: "development", WEBHOOK_WORKER_ENABLED: "true" })).toThrow(
      "WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY",
    );

    const 配置 = 读取应用配置({
      APP_ENV: "development",
      WEBHOOK_WORKER_ENABLED: "true",
      WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY: 生成Webhook目标加密密钥(),
      WEBHOOK_ALLOWED_CIDRS: "10.9.0.0/16, 192.168.10.0/24",
    });
    expect(配置.webhook.enabled).toBe(true);
    expect(配置.webhook.allowedCidrs).toEqual(["10.9.0.0/16", "192.168.10.0/24"]);
  });

  it("输出配置时隐藏 Webhook 部署加密密钥", () => {
    const 配置 = 读取应用配置({
      APP_ENV: "development",
      WEBHOOK_WORKER_ENABLED: "true",
      WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY: 生成Webhook目标加密密钥(),
    });
    const 脱敏配置 = 掩码敏感配置(配置);

    expect(脱敏配置.webhook.targetSecretEncryptionKey).toBe("***已隐藏***");
    expect(JSON.stringify(脱敏配置)).not.toContain(配置.webhook.targetSecretEncryptionKey);
  });
});
