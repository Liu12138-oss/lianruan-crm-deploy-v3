import {
  加密内部Crm凭据密码,
  校验内部Crm凭据加密密钥,
  生成内部Crm凭据加密密钥,
} from "@lianruan/config";
import { describe, expect, it } from "vitest";

import { 解析内部Crm运行凭据 } from "../src/internal-crm-worker.js";

const 基础参数 = {
  baseUrl: "http://10.10.3.244",
  timeoutMs: 30_000,
  envUsername: "env-account",
  envPassword: "env-password",
};

describe("内部 CRM 运行凭据解析", () => {
  it("页面保存的加密账号优先于环境变量", () => {
    const 密钥文本 = 生成内部Crm凭据加密密钥();
    const 密钥 = 校验内部Crm凭据加密密钥(密钥文本);
    if (!密钥) throw new Error("测试密钥生成失败。");
    const 密文 = 加密内部Crm凭据密码("page-password", 密钥);

    const 结果 = 解析内部Crm运行凭据({
      ...基础参数,
      encryptionKey: 密钥,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: 密文.cipherText,
        internal_crm_password_nonce: 密文.nonce,
        internal_crm_password_auth_tag: 密文.authTag,
        credential_version: 3,
      },
    });

    expect(结果.source).toBe("database");
    expect(结果.signature).toBe("database:3");
    expect(结果.client).toMatchObject({
      baseUrl: "http://10.10.3.244",
      username: "page-account",
      password: "page-password",
      timeoutMs: 30_000,
    });
  });

  it("页面配置不完整或无法解密时不回退到环境变量", () => {
    const 不完整 = 解析内部Crm运行凭据({
      ...基础参数,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: null,
        internal_crm_password_nonce: null,
        internal_crm_password_auth_tag: null,
        credential_version: 2,
      },
    });
    expect(不完整.client).toBeUndefined();
    expect(不完整.source).toBe("database");
    expect(不完整.error).toContain("配置不完整");

    const 错误密钥 = 校验内部Crm凭据加密密钥(生成内部Crm凭据加密密钥());
    const 正确密钥 = 校验内部Crm凭据加密密钥(生成内部Crm凭据加密密钥());
    if (!错误密钥 || !正确密钥) throw new Error("测试密钥生成失败。");
    const 密文 = 加密内部Crm凭据密码("page-password", 正确密钥);
    const 无法解密 = 解析内部Crm运行凭据({
      ...基础参数,
      encryptionKey: 错误密钥,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: 密文.cipherText,
        internal_crm_password_nonce: 密文.nonce,
        internal_crm_password_auth_tag: 密文.authTag,
        credential_version: 2,
      },
    });
    expect(无法解密.client).toBeUndefined();
    expect(无法解密.error).toContain("无法解密");
  });

  it("未保存页面账号时回退环境变量，均未配置时返回空凭据", () => {
    const 环境回退 = 解析内部Crm运行凭据(基础参数);
    expect(环境回退.source).toBe("environment");
    expect(环境回退.client).toMatchObject({
      username: "env-account",
      password: "env-password",
    });

    const 未配置 = 解析内部Crm运行凭据({ baseUrl: "http://10.10.3.244", timeoutMs: 30_000 });
    expect(未配置.source).toBe("none");
    expect(未配置.client).toBeUndefined();
    expect(未配置.error).toBeUndefined();
  });
});
