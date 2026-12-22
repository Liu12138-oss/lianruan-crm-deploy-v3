import fs from "node:fs";
import path from "node:path";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const 数据库地址 = process.env.V3_TEST_DATABASE_URL;
const 描述真实数据库 = 数据库地址 ? describe.sequential : describe.skip;
const 正向路径 = path.resolve(
  process.cwd(),
  "../../database/migrations/20261214_S10_056_内部CRM同步与商机审批.sql",
);
const 回退路径 = path.resolve(
  process.cwd(),
  "../../database/migrations/20261214_S10_056_内部CRM同步与商机审批.rollback.sql",
);
const 目录正向路径 = path.resolve(
  process.cwd(),
  "../../database/migrations/20261215_S10_057_内部CRM用户目录.sql",
);
const 目录回退路径 = path.resolve(
  process.cwd(),
  "../../database/migrations/20261215_S10_057_内部CRM用户目录.rollback.sql",
);
const 凭据正向路径 = path.resolve(
  process.cwd(),
  "../../database/migrations/20261215_S10_058_内部CRM集成账号配置.sql",
);
const 凭据回退路径 = path.resolve(
  process.cwd(),
  "../../database/migrations/20261215_S10_058_内部CRM集成账号配置.rollback.sql",
);

let 连接池: Pool | null = null;

describe("内部 CRM 同步数据库迁移脚本", () => {
  it("正向迁移同时覆盖商机审批、同步事实、调用尝试、区管映射和暂停状态", () => {
    const sql = fs.readFileSync(正向路径, "utf8");
    for (const 断言 of [
      "ADD COLUMN IF NOT EXISTS approval_status_code text NOT NULL DEFAULT 'approved'",
      "ck_opportunities_approval_status",
      "integration.internal_crm_sync_records",
      "UNIQUE (entity_type, source_id)",
      "integration.internal_crm_sync_attempts",
      "integration.internal_crm_user_mappings",
      "UNIQUE (internal_crm_user_id)",
      "integration.internal_crm_sync_settings",
      "ON CONFLICT (id) DO NOTHING",
    ]) {
      expect(sql).toContain(断言);
    }
  });

  it("回退脚本阻断非已通过商机回退，并按依赖顺序清理新增表", () => {
    const sql = fs.readFileSync(回退路径, "utf8");
    expect(sql).toContain("information_schema.columns");
    expect(sql).toContain("S10_056_ROLLBACK_BLOCKED");
    expect(sql.indexOf("DROP TABLE IF EXISTS integration.internal_crm_sync_attempts")).toBeLessThan(
      sql.indexOf("DROP TABLE IF EXISTS integration.internal_crm_sync_records"),
    );
    expect(sql).toContain("DROP TABLE IF EXISTS integration.internal_crm_sync_settings");
    expect(sql).toContain("DROP TABLE IF EXISTS integration.internal_crm_user_mappings");
    expect(sql).toContain("DROP COLUMN IF EXISTS approval_status_code");
  });
});

describe("内部 CRM 用户目录数据库迁移脚本", () => {
  it("正向迁移创建只含非敏感字段的用户目录表并初始化一次同步请求", () => {
    const sql = fs.readFileSync(目录正向路径, "utf8");
    for (const 断言 of [
      "integration.internal_crm_directory_users",
      "internal_crm_user_id text PRIMARY KEY",
      "display_name text NOT NULL",
      "department_id text",
      "department_name text",
      "status_code text",
      "usable boolean NOT NULL DEFAULT true",
      "directory_sync_requested_at timestamptz",
      "directory_last_attempt_at timestamptz",
      "directory_synced_at timestamptz",
      "directory_sync_error text",
      "SET directory_sync_requested_at = COALESCE(directory_sync_requested_at, now())",
    ]) {
      expect(sql).toContain(断言);
    }
    expect(sql).not.toContain("phone");
    expect(sql).not.toContain("otp_secret_key");
    expect(sql).not.toContain("salaries");
  });

  it("回退脚本移除目录设置字段并删除目录缓存表", () => {
    const sql = fs.readFileSync(目录回退路径, "utf8");
    for (const 断言 of [
      "DROP COLUMN IF EXISTS directory_sync_error",
      "DROP COLUMN IF EXISTS directory_synced_at",
      "DROP COLUMN IF EXISTS directory_last_attempt_at",
      "DROP COLUMN IF EXISTS directory_sync_requested_at",
      "DROP TABLE IF EXISTS integration.internal_crm_directory_users",
    ]) {
      expect(sql).toContain(断言);
    }
  });
});

describe("内部 CRM 集成账号配置迁移脚本", () => {
  it("正向迁移只增加账号、密文、版本和操作人字段", () => {
    const sql = fs.readFileSync(凭据正向路径, "utf8");
    for (const 断言 of [
      "internal_crm_username text",
      "internal_crm_password_cipher_text text",
      "internal_crm_password_nonce text",
      "internal_crm_password_auth_tag text",
      "credential_version integer NOT NULL DEFAULT 0",
      "credential_configured_at timestamptz",
      "credential_configured_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL",
      "禁止保存明文",
    ]) {
      expect(sql).toContain(断言);
    }
  });

  it("回退脚本按依赖顺序移除凭据字段", () => {
    const sql = fs.readFileSync(凭据回退路径, "utf8");
    expect(sql.indexOf("credential_configured_by_user_id")).toBeLessThan(
      sql.indexOf("DROP COLUMN IF EXISTS internal_crm_username"),
    );
    expect(sql).toContain("DROP COLUMN IF EXISTS internal_crm_password_cipher_text");
    expect(sql).toContain("DROP COLUMN IF EXISTS credential_version");
  });
});

描述真实数据库("内部 CRM 同步迁移落库验证", () => {
  beforeAll(() => {
    if (数据库地址) 连接池 = new Pool({ connectionString: 数据库地址 });
  });

  afterAll(async () => {
    await 连接池?.end();
  });

  it("测试库已存在同步事实、尝试、区管映射、暂停设置、用户目录和商机审批字段", async () => {
    if (!连接池) throw new Error("测试库连接未初始化。");
    const 表结果 = await 连接池.query<{ name: string }>(
      `
      SELECT table_name AS name
      FROM information_schema.tables
      WHERE table_schema = 'integration'
        AND table_name IN (
          'internal_crm_sync_records',
          'internal_crm_sync_attempts',
          'internal_crm_user_mappings',
          'internal_crm_sync_settings',
          'internal_crm_directory_users'
        )
      ORDER BY table_name
      `,
    );
    expect(表结果.rows.map((行) => 行.name)).toEqual([
      "internal_crm_directory_users",
      "internal_crm_sync_attempts",
      "internal_crm_sync_records",
      "internal_crm_sync_settings",
      "internal_crm_user_mappings",
    ]);
    const 字段结果 = await 连接池.query<{ column_name: string }>(
      `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'crm'
        AND table_name = 'opportunities'
        AND column_name IN ('approval_status_code', 'approval_id', 'approval_rejection_reason')
      ORDER BY column_name
      `,
    );
    expect(字段结果.rows.map((行) => 行.column_name)).toEqual([
      "approval_id",
      "approval_rejection_reason",
      "approval_status_code",
    ]);
  });
});
