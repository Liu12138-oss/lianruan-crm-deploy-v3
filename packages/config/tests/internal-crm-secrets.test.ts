import { describe, expect, it } from "vitest";

import {
  加密内部Crm凭据密码,
  掩码敏感配置,
  校验内部Crm凭据加密密钥,
  生成内部Crm凭据加密密钥,
  解密内部Crm凭据密码,
  读取应用配置,
} from "../src/index.js";

describe("内部 CRM 集成账号配置与凭据加密", () => {
  it("凭据加密密钥必须是 32 字节 Base64", () => {
    const 密钥文本 = 生成内部Crm凭据加密密钥();
    expect(Buffer.from(密钥文本, "base64")).toHaveLength(32);
    expect(校验内部Crm凭据加密密钥(密钥文本)).toHaveLength(32);
    expect(() => 校验内部Crm凭据加密密钥("not-base64")).toThrow("32 字节");
  });

  it("AES-256-GCM 可以解密密码且拒绝被篡改的密文", () => {
    const 密钥 = 校验内部Crm凭据加密密钥(生成内部Crm凭据加密密钥());
    if (!密钥) throw new Error("测试密钥生成失败。");
    const 密文 = 加密内部Crm凭据密码("集成密码-2026#测试", 密钥);

    expect(密文.cipherText).not.toContain("2026");
    expect(解密内部Crm凭据密码(密文, 密钥)).toBe("集成密码-2026#测试");
    expect(() =>
      解密内部Crm凭据密码({ ...密文, authTag: Buffer.alloc(16).toString("base64") }, 密钥),
    ).toThrow("无法解密");
  });

  it("读取内部 CRM 配置并在输出时隐藏账号、密码和加密密钥", () => {
    const 密钥文本 = 生成内部Crm凭据加密密钥();
    const 配置 = 读取应用配置({
      APP_ENV: "development",
      INTERNAL_CRM_SYNC_ENABLED: "true",
      INTERNAL_CRM_BASE_URL: "http://10.10.3.244/",
      INTERNAL_CRM_USERNAME: "integration-account",
      INTERNAL_CRM_PASSWORD: "integration-password",
      INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY: 密钥文本,
    });

    expect(配置.internalCrm).toMatchObject({
      enabled: true,
      directorySyncEnabled: false,
      directorySyncIntervalHours: 6,
      baseUrl: "http://10.10.3.244",
      username: "integration-account",
      password: "integration-password",
      credentialEncryptionKey: 密钥文本,
    });
    const 脱敏配置 = 掩码敏感配置(配置);
    expect(脱敏配置.internalCrm.username).toBe("***已隐藏***");
    expect(脱敏配置.internalCrm.password).toBe("***已隐藏***");
    expect(脱敏配置.internalCrm.credentialEncryptionKey).toBe("***已隐藏***");
    expect(JSON.stringify(脱敏配置)).not.toContain("integration-password");
    expect(JSON.stringify(脱敏配置)).not.toContain(密钥文本);
  });

  it("启用同步时必须配置合法内部 CRM 地址", () => {
    expect(() =>
      读取应用配置({
        APP_ENV: "development",
        INTERNAL_CRM_SYNC_ENABLED: "true",
      }),
    ).toThrow("INTERNAL_CRM_BASE_URL");
    expect(() =>
      读取应用配置({
        APP_ENV: "development",
        INTERNAL_CRM_DIRECTORY_SYNC_ENABLED: "true",
      }),
    ).toThrow("INTERNAL_CRM_BASE_URL");
    expect(() =>
      读取应用配置({
        APP_ENV: "development",
        INTERNAL_CRM_SYNC_ENABLED: "true",
        INTERNAL_CRM_BASE_URL: "ftp://10.10.3.244",
      }),
    ).toThrow("HTTP 或 HTTPS");
    expect(() =>
      读取应用配置({
        APP_ENV: "development",
        INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY: "invalid-key",
      }),
    ).toThrow("32 字节");
  });

  it("支持用户目录同步独立开关和同步周期配置", () => {
    const 配置 = 读取应用配置({
      APP_ENV: "development",
      INTERNAL_CRM_SYNC_ENABLED: "false",
      INTERNAL_CRM_DIRECTORY_SYNC_ENABLED: "true",
      INTERNAL_CRM_DIRECTORY_SYNC_INTERVAL_HOURS: "12",
      INTERNAL_CRM_BASE_URL: "http://10.10.3.244",
    });
    expect(配置.internalCrm).toMatchObject({
      enabled: false,
      directorySyncEnabled: true,
      directorySyncIntervalHours: 12,
      baseUrl: "http://10.10.3.244",
    });
  });
});
