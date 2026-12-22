import crypto from "node:crypto";

export interface 内部Crm凭据密文 {
  cipherText: string;
  nonce: string;
  authTag: string;
}

const 密钥字节数 = 32;

/**
 * 内部 CRM 页面集成账号密码使用部署环境中的独立密钥加密。
 * 密钥只存在部署环境，不进入数据库、日志或接口响应。
 */
export function 校验内部Crm凭据加密密钥(value: string | undefined): Buffer | undefined {
  if (!value) return undefined;
  const 密钥 = Buffer.from(value, "base64");
  if (密钥.length !== 密钥字节数) {
    throw new Error("INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY 必须是 32 字节的 Base64 值。");
  }
  return 密钥;
}

export function 加密内部Crm凭据密码(明文: string, 密钥: Buffer): 内部Crm凭据密文 {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", 密钥, nonce);
  const cipherText = Buffer.concat([cipher.update(明文, "utf8"), cipher.final()]);
  return {
    cipherText: cipherText.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

export function 解密内部Crm凭据密码(密文: 内部Crm凭据密文, 密钥: Buffer): string {
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      密钥,
      Buffer.from(密文.nonce, "base64"),
    );
    decipher.setAuthTag(Buffer.from(密文.authTag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(密文.cipherText, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("内部 CRM 凭据密文无法解密，请核对部署加密密钥。");
  }
}

export function 生成内部Crm凭据加密密钥(): string {
  return crypto.randomBytes(密钥字节数).toString("base64");
}
