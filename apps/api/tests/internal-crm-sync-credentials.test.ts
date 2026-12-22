import {
  加密内部Crm凭据密码,
  校验内部Crm凭据加密密钥,
  生成内部Crm凭据加密密钥,
} from "@lianruan/config";
import { describe, expect, it } from "vitest";

import { 解析内部Crm凭据状态 } from "../src/internal-crm-sync-service.js";

const 环境变量 = {
  INTERNAL_CRM_BASE_URL: "http://10.10.3.244/",
  INTERNAL_CRM_USERNAME: "env-account",
  INTERNAL_CRM_PASSWORD: "env-password",
};

function 生成测试密文(密码: string): {
  密钥文本: string;
  密文: ReturnType<typeof 加密内部Crm凭据密码>;
} {
  const 密钥文本 = 生成内部Crm凭据加密密钥();
  const 密钥 = 校验内部Crm凭据加密密钥(密钥文本);
  if (!密钥) throw new Error("测试密钥生成失败。");
  return { 密钥文本, 密文: 加密内部Crm凭据密码(密码, 密钥) };
}

describe("内部 CRM 页面凭据状态解析", () => {
  it("没有页面账号时回退环境变量", () => {
    const 状态 = 解析内部Crm凭据状态({ env: 环境变量 });
    expect(状态).toMatchObject({
      source: "environment",
      baseUrl: "http://10.10.3.244",
      username: "env-account",
      passwordConfigured: true,
      credentialEditable: false,
      needsReconfigure: false,
      credentialError: "",
    });
  });

  it("页面账号优先于环境变量，并返回版本和修改人", () => {
    const { 密钥文本, 密文 } = 生成测试密文("page-password");
    const 密钥 = 校验内部Crm凭据加密密钥(密钥文本);
    if (!密钥) throw new Error("测试密钥生成失败。");
    const 状态 = 解析内部Crm凭据状态({
      env: 环境变量,
      encryptionKey: 密钥,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: 密文.cipherText,
        internal_crm_password_nonce: 密文.nonce,
        internal_crm_password_auth_tag: 密文.authTag,
        credential_version: 5,
        credential_configured_at: new Date("2026-12-15T10:00:00.000Z"),
        credential_configured_by_name: "超级管理员",
      },
    });
    expect(状态).toMatchObject({
      source: "database",
      username: "page-account",
      passwordConfigured: true,
      credentialVersion: 5,
      configuredAt: "2026-12-15T10:00:00.000Z",
      configuredBy: "超级管理员",
      credentialEditable: true,
      needsReconfigure: false,
      credentialError: "",
    });
  });

  it("页面密文无法解密或缺少加密密钥时提示重新保存", () => {
    const { 密文 } = 生成测试密文("page-password");
    const 错误密钥 = 校验内部Crm凭据加密密钥(生成内部Crm凭据加密密钥());
    if (!错误密钥) throw new Error("测试密钥生成失败。");
    const 无法解密 = 解析内部Crm凭据状态({
      env: 环境变量,
      encryptionKey: 错误密钥,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: 密文.cipherText,
        internal_crm_password_nonce: 密文.nonce,
        internal_crm_password_auth_tag: 密文.authTag,
        credential_version: 2,
        credential_configured_at: null,
      },
    });
    expect(无法解密.needsReconfigure).toBe(true);
    expect(无法解密.credentialError).toContain("无法用当前加密密钥解密");

    const 缺少密钥 = 解析内部Crm凭据状态({
      env: 环境变量,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: 密文.cipherText,
        internal_crm_password_nonce: 密文.nonce,
        internal_crm_password_auth_tag: 密文.authTag,
        credential_version: 2,
        credential_configured_at: null,
      },
    });
    expect(缺少密钥.credentialEditable).toBe(false);
    expect(缺少密钥.credentialError).toContain("未配置内部 CRM 凭据加密密钥");
  });

  it("页面账号配置不完整时不与环境变量混用密码", () => {
    const 状态 = 解析内部Crm凭据状态({
      env: 环境变量,
      databaseRow: {
        internal_crm_username: "page-account",
        internal_crm_password_cipher_text: null,
        internal_crm_password_nonce: null,
        internal_crm_password_auth_tag: null,
        credential_version: 1,
        credential_configured_at: null,
      },
    });
    expect(状态.source).toBe("database");
    expect(状态.passwordConfigured).toBe(false);
    expect(状态.credentialError).toContain("配置不完整");
  });
});
