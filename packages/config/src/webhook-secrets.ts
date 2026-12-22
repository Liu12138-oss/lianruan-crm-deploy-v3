import crypto from "node:crypto";

export interface Webhook目标密文 {
  cipherText: string;
  nonce: string;
  authTag: string;
}

export function 校验Webhook目标加密密钥(value: string | undefined): Buffer | undefined {
  if (!value) return undefined;
  const 密钥 = Buffer.from(value, "base64");
  if (密钥.length !== 32) {
    throw new Error("WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY 必须是 32 字节的 Base64 值。");
  }
  return 密钥;
}

export function 加密Webhook目标密钥(明文: string, 密钥: Buffer): Webhook目标密文 {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", 密钥, nonce);
  const cipherText = Buffer.concat([cipher.update(明文, "utf8"), cipher.final()]);
  return {
    cipherText: cipherText.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

export function 解密Webhook目标密钥(密文: Webhook目标密文, 密钥: Buffer): string {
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
    throw new Error("Webhook 目标密钥密文无法解密，请核对部署加密密钥。");
  }
}

export function 生成Webhook目标加密密钥(): string {
  return crypto.randomBytes(32).toString("base64");
}
