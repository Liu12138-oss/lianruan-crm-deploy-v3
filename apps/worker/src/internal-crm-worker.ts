import crypto from "node:crypto";

import { 解密内部Crm凭据密码 } from "@lianruan/config";
import type { 日志器 } from "@lianruan/shared";
import { Pool, type PoolClient } from "pg";

import {
  type 内部Crm客户状态,
  内部Crm客户端,
  type 内部Crm客户端配置,
  type 内部Crm目录用户,
  内部Crm错误,
} from "./internal-crm-client.js";
import {
  匹配唯一内部Crm用户,
  type 待匹配区管,
  type 自动匹配结果,
} from "./internal-crm-directory-match.js";
import {
  type 内部Crm区管映射,
  type 内部Crm商机快照,
  type 内部Crm客户快照,
  构建商机同步表单,
  构建客户同步表单,
} from "./internal-crm-mapper.js";

export interface 内部Crm同步工作器配置 {
  databaseUrl: string;
  baseUrl: string;
  businessSyncEnabled?: boolean;
  directorySyncIntervalHours?: number;
  envUsername?: string;
  envPassword?: string;
  credentialEncryptionKey?: Buffer;
  timeoutMs?: number;
  pollIntervalMs?: number;
  claimBatchSize?: number;
  maxAttempts?: number;
  logger: 日志器;
}

export interface 内部Crm数据库凭据行 {
  internal_crm_username: string | null;
  internal_crm_password_cipher_text: string | null;
  internal_crm_password_nonce: string | null;
  internal_crm_password_auth_tag: string | null;
  credential_version: number | null;
}

export interface 内部Crm运行凭据解析结果 {
  source: "database" | "environment" | "none";
  signature: string;
  client?: 内部Crm客户端配置;
  error?: string;
}

export interface 内部Crm同步工作器 {
  start(): Promise<void>;
  runOnce(): Promise<void>;
  close(): Promise<void>;
}

interface 领取记录 {
  id: string;
  entity_type: "customer" | "opportunity";
  source_id: string;
  source_no: string | null;
  source_name: string | null;
  parent_source_id: string | null;
  region_manager_user_id: string | null;
  status_code: string;
  external_id: string | null;
  attempt_count: number;
  attempt_no: number;
}

interface 客户数据库快照 extends 内部Crm客户快照 {
  registrationNo: string;
}

/**
 * 页面保存的集成账号优先于环境变量；页面配置只要存在字段就按页面模式校验，不与环境变量混用密码。
 */
export function 解析内部Crm运行凭据(参数: {
  baseUrl: string;
  timeoutMs: number;
  databaseRow?: 内部Crm数据库凭据行;
  envUsername?: string;
  envPassword?: string;
  encryptionKey?: Buffer;
}): 内部Crm运行凭据解析结果 {
  return 解析数据库内部Crm凭据(参数) || 解析环境内部Crm凭据(参数);
}

function 解析数据库内部Crm凭据(参数: {
  baseUrl: string;
  timeoutMs: number;
  databaseRow?: 内部Crm数据库凭据行;
  encryptionKey?: Buffer;
}): 内部Crm运行凭据解析结果 | null {
  const 数据库用户名 = 参数.databaseRow?.internal_crm_username?.trim() || "";
  const 密文 = 参数.databaseRow?.internal_crm_password_cipher_text || "";
  const nonce = 参数.databaseRow?.internal_crm_password_nonce || "";
  const authTag = 参数.databaseRow?.internal_crm_password_auth_tag || "";
  const 版本 = Number(参数.databaseRow?.credential_version || 0);
  const 存在页面配置 = Boolean(数据库用户名 || 密文 || nonce || authTag);
  if (!存在页面配置) return null;
  if (!数据库用户名 || !密文 || !nonce || !authTag) {
    return {
      source: "database",
      signature: `database:incomplete:${版本}`,
      error: "内部 CRM 页面账号配置不完整，请在管理页重新保存账号密码。",
    };
  }
  if (!参数.encryptionKey) {
    return {
      source: "database",
      signature: `database:key-missing:${版本}`,
      error: "部署层未配置内部 CRM 凭据加密密钥，无法读取页面保存的账号密码。",
    };
  }
  try {
    const 密码 = 解密内部Crm凭据密码({ cipherText: 密文, nonce, authTag }, 参数.encryptionKey);
    if (!密码) {
      return {
        source: "database",
        signature: `database:empty-password:${版本}`,
        error: "页面保存的内部 CRM 集成密码为空，请在管理页重新保存。",
      };
    }
    return {
      source: "database",
      signature: `database:${版本}`,
      client: {
        baseUrl: 参数.baseUrl,
        username: 数据库用户名,
        password: 密码,
        timeoutMs: 参数.timeoutMs,
      },
    };
  } catch {
    return {
      source: "database",
      signature: `database:decrypt-failed:${版本}`,
      error: "页面保存的内部 CRM 集成账号密码无法解密，请在管理页重新保存账号密码。",
    };
  }
}

function 解析环境内部Crm凭据(参数: {
  baseUrl: string;
  timeoutMs: number;
  envUsername?: string;
  envPassword?: string;
}): 内部Crm运行凭据解析结果 {
  const 环境用户名 = 参数.envUsername?.trim() || "";
  const 环境密码 = 参数.envPassword || "";
  if (环境用户名 && 环境密码) {
    return {
      source: "environment",
      signature: `environment:${环境用户名}:${环境密码.length}`,
      client: {
        baseUrl: 参数.baseUrl,
        username: 环境用户名,
        password: 环境密码,
        timeoutMs: 参数.timeoutMs,
      },
    };
  }
  if (环境用户名 || 环境密码) {
    return {
      source: "none",
      signature: "environment:incomplete",
      error: "环境变量中的内部 CRM 集成账号或密码不完整，请在管理页配置账号。",
    };
  }
  return { source: "none", signature: "none" };
}

export function 创建内部Crm同步工作器(参数: 内部Crm同步工作器配置): 内部Crm同步工作器 {
  return new 轮询内部Crm同步工作器(参数);
}

export const 内部Crm同步工作器服务 = 创建内部Crm同步工作器;

class 轮询内部Crm同步工作器 implements 内部Crm同步工作器 {
  private readonly pool: Pool;
  private readonly baseUrl: string;
  private readonly envUsername: string;
  private readonly envPassword: string;
  private readonly businessSyncEnabled: boolean;
  private readonly directorySyncIntervalHours: number;
  private readonly credentialEncryptionKey: Buffer | undefined;
  private readonly timeoutMs: number;
  private readonly logger: 日志器;
  private readonly pollIntervalMs: number;
  private readonly claimBatchSize: number;
  private readonly maxAttempts: number;
  private client: 内部Crm客户端 | null = null;
  private 客户端签名 = "";
  private 最近凭据警告签名 = "";
  private timer: NodeJS.Timeout | undefined;
  private 正在停止 = false;
  private 当前执行: Promise<void> | undefined;
  private 当前目录同步: Promise<void> | undefined;

  public constructor(参数: 内部Crm同步工作器配置) {
    this.pool = new Pool({ connectionString: 参数.databaseUrl });
    this.baseUrl = 参数.baseUrl.replace(/\/+$/, "");
    this.businessSyncEnabled = 参数.businessSyncEnabled ?? true;
    this.directorySyncIntervalHours = Math.min(
      168,
      Math.max(1, Math.floor(参数.directorySyncIntervalHours || 6)),
    );
    this.envUsername = 参数.envUsername?.trim() || "";
    this.envPassword = 参数.envPassword || "";
    this.credentialEncryptionKey = 参数.credentialEncryptionKey;
    this.timeoutMs = Math.min(60_000, Math.max(5_000, 参数.timeoutMs || 30_000));
    this.logger = 参数.logger;
    this.pollIntervalMs = Math.max(1_000, 参数.pollIntervalMs || 5_000);
    this.claimBatchSize = Math.min(100, Math.max(1, 参数.claimBatchSize || 10));
    this.maxAttempts = Math.max(1, 参数.maxAttempts || 6);
  }

  public async start(): Promise<void> {
    this.logger.info("内部 CRM 同步任务已启动", {
      event: "internal_crm.worker.started",
      pollIntervalMs: this.pollIntervalMs,
      claimBatchSize: this.claimBatchSize,
    });
    await this.runOnce();
    this.timer = setInterval(() => {
      if (this.正在停止 || this.当前执行) return;
      this.当前执行 = this.runOnce()
        .catch((错误) => {
          this.logger.warn("内部 CRM 同步循环执行失败", {
            event: "internal_crm.worker.loop_failed",
            errorMessage: 错误 instanceof Error ? 错误.message.slice(0, 160) : "未知错误",
          });
        })
        .finally(() => {
          this.当前执行 = undefined;
        });
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  public async close(): Promise<void> {
    this.正在停止 = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.当前执行;
    if (this.当前目录同步) await this.当前目录同步;
    await this.pool.end();
    this.logger.info("内部 CRM 同步任务已停止", { event: "internal_crm.worker.stopped" });
  }

  public async runOnce(): Promise<void> {
    if (this.正在停止) return;
    const client = await this.获取当前客户端();
    if (client) this.触发目录同步(client);
    if (await this.是否暂停()) return;
    if (!client || !this.businessSyncEnabled) return;
    const 记录列表 = await this.领取待处理记录();
    for (const 记录 of 记录列表) {
      if (this.正在停止) return;
      await this.处理记录(记录, client);
    }
    await this.回读客户审批状态(client);
  }

  private async 读取数据库凭据行(): Promise<内部Crm数据库凭据行 | undefined> {
    try {
      const result = await this.pool.query<内部Crm数据库凭据行>(
        `
        SELECT internal_crm_username, internal_crm_password_cipher_text,
          internal_crm_password_nonce, internal_crm_password_auth_tag, credential_version
        FROM integration.internal_crm_sync_settings
        WHERE id = 'default'
        LIMIT 1
        `,
      );
      return result.rows[0];
    } catch (错误) {
      if (是缺少目录迁移错误(错误)) return undefined;
      throw 错误;
    }
  }

  private async 获取当前客户端(): Promise<内部Crm客户端 | null> {
    const 数据库行 = await this.读取数据库凭据行();
    const 解析结果 = 解析内部Crm运行凭据({
      baseUrl: this.baseUrl,
      timeoutMs: this.timeoutMs,
      ...(数据库行 ? { databaseRow: 数据库行 } : {}),
      ...(this.envUsername ? { envUsername: this.envUsername } : {}),
      ...(this.envPassword ? { envPassword: this.envPassword } : {}),
      ...(this.credentialEncryptionKey ? { encryptionKey: this.credentialEncryptionKey } : {}),
    });
    if (!解析结果.client) {
      this.client = null;
      this.客户端签名 = 解析结果.signature;
      if (解析结果.error && this.最近凭据警告签名 !== 解析结果.signature) {
        this.最近凭据警告签名 = 解析结果.signature;
        this.logger.warn("内部 CRM 集成账号尚不可用", {
          event: "internal_crm.credentials.unavailable",
          errorMessage: 解析结果.error,
        });
      }
      return null;
    }
    this.最近凭据警告签名 = "";
    if (!this.client || this.客户端签名 !== 解析结果.signature) {
      this.client = new 内部Crm客户端(解析结果.client);
      this.客户端签名 = 解析结果.signature;
      this.logger.info("内部 CRM 集成账号已加载", {
        event: "internal_crm.credentials.loaded",
        source: 解析结果.source,
      });
    }
    return this.client;
  }

  private 触发目录同步(client: 内部Crm客户端): void {
    if (this.正在停止 || this.当前目录同步) return;
    this.当前目录同步 = this.同步用户目录IfNeeded(client)
      .catch((错误) => {
        this.logger.warn("内部 CRM 用户目录同步失败", {
          event: "internal_crm.directory.sync_failed",
          errorMessage:
            错误 instanceof 内部Crm错误 ? 错误.safeMessage : "用户目录同步发生未预期错误。",
        });
      })
      .finally(() => {
        this.当前目录同步 = undefined;
      });
  }

  private async 同步用户目录IfNeeded(client: 内部Crm客户端): Promise<void> {
    if (!(await this.领取目录同步任务())) return;
    try {
      const 用户列表 = await client.读取用户目录();
      if (!用户列表.length) {
        throw new 内部Crm错误({
          code: "INTERNAL_CRM_DIRECTORY_EMPTY",
          message: "内部 CRM 未返回可用用户，已保留现有用户目录缓存。",
          retryable: false,
        });
      }
      const 自动匹配数 = await this.写入用户目录(用户列表);
      this.logger.info("内部 CRM 用户目录同步完成", {
        event: "internal_crm.directory.synced",
        userCount: 用户列表.length,
        autoMatchedCount: 自动匹配数,
      });
    } catch (错误) {
      await this.记录目录同步失败(错误);
      throw 错误;
    }
  }

  private async 领取目录同步任务(): Promise<boolean> {
    try {
      const 领取结果 = await this.pool.query(
        `
        UPDATE integration.internal_crm_sync_settings
        SET directory_last_attempt_at = now(),
            directory_sync_requested_at = NULL
        WHERE id = 'default'
          AND (
            directory_sync_requested_at IS NOT NULL
            OR (
              (directory_synced_at IS NULL
                OR directory_synced_at < now() - ($1::int * interval '1 hour'))
              AND (
                directory_last_attempt_at IS NULL
                OR directory_last_attempt_at < now() - ($1::int * interval '1 hour')
              )
            )
          )
        RETURNING id
        `,
        [this.directorySyncIntervalHours],
      );
      return Boolean(领取结果.rows[0]);
    } catch (错误) {
      if (是缺少目录迁移错误(错误)) return false;
      throw 错误;
    }
  }

  private async 写入用户目录(用户列表: 内部Crm目录用户[]): Promise<number> {
    const 数据库连接 = await this.pool.connect();
    try {
      await 数据库连接.query("BEGIN");
      await 数据库连接.query("DELETE FROM integration.internal_crm_directory_users");
      await 数据库连接.query(
        `
        INSERT INTO integration.internal_crm_directory_users (
          internal_crm_user_id, display_name, email, department_id, department_name,
          status_code, usable, synced_at
        )
        SELECT u.id, u.name, NULLIF(u.email, ''), NULLIF(u.department_id, ''),
          NULLIF(u.department_name, ''), u.status_code, u.usable, now()
        FROM unnest(
          $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[]
        ) AS u(id, name, email, department_id, department_name, status_code, usable)
        `,
        [
          用户列表.map((用户) => 用户.internalCrmUserId),
          用户列表.map((用户) => 用户.displayName),
          用户列表.map((用户) => 用户.email),
          用户列表.map((用户) => 用户.departmentId),
          用户列表.map((用户) => 用户.departmentName),
          用户列表.map((用户) => 用户.statusCode),
          用户列表.map((用户) => 用户.usable),
        ],
      );
      const 自动匹配数 = await this.自动匹配区管映射(数据库连接, 用户列表);
      await 数据库连接.query(
        `
        UPDATE integration.internal_crm_sync_settings
        SET directory_synced_at = now(), directory_sync_error = NULL
        WHERE id = 'default'
        `,
      );
      await 数据库连接.query("COMMIT");
      return 自动匹配数;
    } catch (错误) {
      await 数据库连接.query("ROLLBACK").catch(() => undefined);
      throw 错误;
    } finally {
      数据库连接.release();
    }
  }

  private async 自动匹配区管映射(
    数据库连接: PoolClient,
    用户列表: 内部Crm目录用户[],
  ): Promise<number> {
    const 区管结果 = await 数据库连接.query<待匹配区管>(
      `
      SELECT u.id::text AS "userId", u.username::text AS username,
        COALESCE(u.display_name, u.username)::text AS "displayName",
        COALESCE(u.email, '')::text AS email
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles role ON role.id = ur.role_id AND role.status_code = 'active'
      LEFT JOIN integration.internal_crm_user_mappings mapping ON mapping.user_id = u.id
      WHERE role.role_code = 'region_manager'
        AND u.status_code = 'active'
        AND mapping.user_id IS NULL
        AND NOT EXISTS (
          SELECT 1
          FROM iam.user_roles super_user_role
          JOIN iam.roles super_role
            ON super_role.id = super_user_role.role_id
           AND super_role.status_code = 'active'
           AND super_role.role_code = 'superadmin'
          WHERE super_user_role.user_id = u.id
        )
      ORDER BY u.username
      `,
    );
    if (!区管结果.rows.length) return 0;
    const 已占用结果 = await 数据库连接.query<{ internal_crm_user_id: string }>(
      "SELECT internal_crm_user_id FROM integration.internal_crm_user_mappings",
    );
    const 已占用编号 = new Set(已占用结果.rows.map((行) => 行.internal_crm_user_id));
    let 自动匹配数 = 0;
    for (const 区管 of 区管结果.rows) {
      const 匹配 = 匹配唯一内部Crm用户(区管, 用户列表, 已占用编号);
      if (!匹配) continue;
      const 写入结果 = await 数据库连接.query<{ user_id: string }>(
        `
        INSERT INTO integration.internal_crm_user_mappings (
          user_id, internal_crm_user_id, internal_crm_username,
          internal_crm_department_id, status_code
        )
        VALUES ($1::uuid, $2, $3, NULLIF($4, ''), 'active')
        ON CONFLICT DO NOTHING
        RETURNING user_id::text AS user_id
        `,
        [
          匹配.userId,
          匹配.internalCrmUserId,
          匹配.internalCrmUsername,
          匹配.internalCrmDepartmentId,
        ],
      );
      if (!写入结果.rows[0]) continue;
      已占用编号.add(匹配.internalCrmUserId);
      自动匹配数 += 1;
      await this.写入自动匹配审计(数据库连接, 匹配);
    }
    return 自动匹配数;
  }

  private async 写入自动匹配审计(数据库连接: PoolClient, 匹配: 自动匹配结果): Promise<void> {
    await 数据库连接.query(
      `
      INSERT INTO audit.audit_logs (
        created_at, request_id, actor_username, actor_name, actor_role,
        module_code, action_code, target_type, target_id, target_name,
        result_code, message, after_json, extra_json
      )
      VALUES (now(), NULL, 'system', '内部 CRM 用户目录同步', 'system',
        'internal_crm_sync', 'mapping.auto_matched', 'internal_crm_sync', $1, $2,
        'success', $3, $4::jsonb, $5::jsonb)
      `,
      [
        匹配.userId,
        匹配.displayName,
        `内部 CRM 用户目录同步自动匹配区管「${匹配.displayName}」到内部用户 ${匹配.internalCrmUserId}。`,
        JSON.stringify({
          internalCrmUserId: 匹配.internalCrmUserId,
          internalCrmUsername: 匹配.internalCrmUsername,
          internalCrmDepartmentId: 匹配.internalCrmDepartmentId,
        }),
        JSON.stringify({
          matchBy: 匹配.matchBy,
          source: "directory_sync",
          username: 匹配.username,
        }),
      ],
    );
  }

  private async 记录目录同步失败(错误: unknown): Promise<void> {
    const 安全原因 =
      错误 instanceof 内部Crm错误 ? 错误.safeMessage : "内部 CRM 用户目录同步发生未预期错误。";
    await this.pool
      .query(
        `
        UPDATE integration.internal_crm_sync_settings
        SET directory_sync_error = $1
        WHERE id = 'default'
        `,
        [安全原因.slice(0, 500)],
      )
      .catch(() => undefined);
  }

  private async 领取待处理记录(): Promise<领取记录[]> {
    const result = await this.pool.query<领取记录>(
      `
      WITH candidate AS (
        SELECT id
        FROM integration.internal_crm_sync_records sync_record
        WHERE (
          (
            sync_record.status_code IN ('pending', 'failed') AND sync_record.next_retry_at <= now()
          )
          OR (
            sync_record.status_code = 'processing'
            AND (sync_record.locked_until IS NULL OR sync_record.locked_until < now())
          )
        )
        AND (
          sync_record.entity_type = 'customer'
          OR sync_record.parent_source_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM integration.internal_crm_sync_records parent
            WHERE parent.entity_type = 'customer'
              AND parent.source_id = sync_record.parent_source_id
              AND parent.status_code = 'succeeded'
              AND COALESCE(parent.external_id, '') <> ''
          )
          OR NOT EXISTS (
            SELECT 1
            FROM integration.internal_crm_sync_records parent
            WHERE parent.entity_type = 'customer'
              AND parent.source_id = sync_record.parent_source_id
          )
        )
        ORDER BY CASE sync_record.entity_type WHEN 'customer' THEN 0 ELSE 1 END, sync_record.created_at, sync_record.id
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE integration.internal_crm_sync_records r
      SET status_code = 'processing',
          attempt_count = attempt_count + 1,
          locked_until = now() + interval '5 minutes',
          last_attempt_at = now(),
          updated_at = now()
      FROM candidate c
      WHERE r.id = c.id
      RETURNING r.id::text AS id, r.entity_type, r.source_id::text AS source_id,
        r.source_no, r.source_name, r.parent_source_id::text AS parent_source_id,
        r.region_manager_user_id::text AS region_manager_user_id,
        r.status_code, r.external_id, r.attempt_count, r.attempt_count AS attempt_no
      `,
      [this.claimBatchSize],
    );
    return result.rows.sort((左, 右) =>
      左.entity_type === 右.entity_type ? 0 : 左.entity_type === "customer" ? -1 : 1,
    );
  }

  private async 处理记录(记录: 领取记录, client: 内部Crm客户端): Promise<void> {
    const 开始时间 = Date.now();
    const 请求编号 = crypto.randomUUID();
    try {
      if (记录.external_id && 记录.status_code === "processing") {
        await this.标记成功(记录, { externalId: 记录.external_id, externalState: "" });
        return;
      }
      const 映射 = await this.读取区管映射(记录.region_manager_user_id);
      if (!映射) {
        await this.标记人工(记录, "区管未维护内部 CRM 用户映射，请先在管理端补齐映射。", {
          startedAt: 开始时间,
          requestId: 请求编号,
        });
        return;
      }
      if (记录.entity_type === "customer") {
        await this.处理客户(记录, 映射, 开始时间, 请求编号, client);
      } else {
        await this.处理商机(记录, 映射, 开始时间, 请求编号, client);
      }
    } catch (错误) {
      const 内部错误 =
        错误 instanceof 内部Crm错误
          ? 错误
          : new 内部Crm错误({
              code: "INTERNAL_CRM_UNEXPECTED_ERROR",
              message: "内部 CRM 同步发生未预期错误。",
              retryable: true,
            });
      await this.记录失败(记录, 内部错误, 开始时间, 请求编号);
    }
  }

  private async 处理客户(
    记录: 领取记录,
    区管: 内部Crm区管映射,
    开始时间: number,
    请求编号: string,
    client: 内部Crm客户端,
  ): Promise<void> {
    const 快照 = await this.读取客户快照(记录.source_id);
    if (!快照) {
      await this.标记人工(记录, "V3 客户不存在或已归档，无法同步内部 CRM。", {
        startedAt: 开始时间,
        requestId: 请求编号,
      });
      return;
    }
    const 表单初稿 = 构建客户同步表单(快照, 区管, {
      countryId: "4",
      provinceId: "9",
      cityId: "73",
      districtId: "721",
      usedDefault: true,
    });
    const 查找结果 = await client.查找客户(快照.name, 表单初稿.marker, 快照.creditCode);
    if (查找结果.foundId) {
      const 状态 = await client.查询客户状态(查找结果.foundId).catch(() => null);
      await this.标记成功(记录, {
        externalId: 查找结果.foundId,
        externalNo: 查找结果.foundId,
        externalState: 状态 ? 状态.approveStatus || "pending_submit" : "created",
        internalCrmUserId: 区管.internalCrmUserId,
      });
      await this.写入尝试(记录, {
        attemptNo: 记录.attempt_no,
        requestId: 请求编号,
        statusCode: "succeeded",
        httpStatus: 200,
        durationMs: Date.now() - 开始时间,
        responseSummary: `匹配到内部 CRM 已有客户，编号 ${查找结果.foundId}，未重复创建。`,
      });
      return;
    }
    if (!查找结果.lookupCompleted && 记录.attempt_no > 1) {
      await this.标记人工(记录, "无法确认内部 CRM 是否已有该客户，为避免重复创建已转人工核对。", {
        startedAt: 开始时间,
        requestId: 请求编号,
      });
      return;
    }
    const 地区 = await client.解析地区(快照.cityName || 快照.regionName);
    const 表单 = 构建客户同步表单(快照, 区管, 地区);
    const 结果 = await client.创建客户(表单.params);
    await this.标记成功(记录, {
      externalId: 结果.id,
      externalNo: 结果.id,
      externalState: 结果.approveStatus || "pending_submit",
      defaults: 表单.defaults,
      internalCrmUserId: 区管.internalCrmUserId,
    });
    await this.写入尝试(记录, {
      attemptNo: 记录.attempt_no,
      requestId: 请求编号,
      statusCode: "succeeded",
      httpStatus: 200,
      durationMs: Date.now() - 开始时间,
      responseSummary: `内部客户创建成功，编号 ${结果.id}。`,
    });
    this.logger.info("内部 CRM 客户同步成功", {
      event: "internal_crm.customer.synced",
      syncId: 记录.id,
      sourceId: 记录.source_id,
      externalId: 结果.id,
    });
  }

  private async 处理商机(
    记录: 领取记录,
    区管: 内部Crm区管映射,
    开始时间: number,
    请求编号: string,
    client: 内部Crm客户端,
  ): Promise<void> {
    const 客户同步 = await this.确保客户同步记录(记录);
    if (!客户同步 || 客户同步.status_code !== "succeeded" || !客户同步.external_id) {
      await this.延后商机同步(记录, "等待内部 CRM 客户创建完成。");
      return;
    }
    const 快照 = await this.读取商机快照(记录.source_id);
    if (!快照) {
      await this.标记人工(记录, "V3 商机不存在或已归档，无法同步内部 CRM。", {
        startedAt: 开始时间,
        requestId: 请求编号,
      });
      return;
    }
    const 表单 = 构建商机同步表单(快照, 区管, 客户同步.external_id);
    const 查找结果 = await client.查找商机(快照.name, 客户同步.external_id, 表单.marker);
    if (查找结果.foundId) {
      await this.标记成功(记录, {
        externalId: 查找结果.foundId,
        externalNo: 查找结果.foundId,
        externalState: "created",
        internalCrmUserId: 区管.internalCrmUserId,
      });
      await this.写入尝试(记录, {
        attemptNo: 记录.attempt_no,
        requestId: 请求编号,
        statusCode: "succeeded",
        httpStatus: 200,
        durationMs: Date.now() - 开始时间,
        responseSummary: `匹配到内部 CRM 已有商机，编号 ${查找结果.foundId}，未重复创建。`,
      });
      return;
    }
    if (!查找结果.lookupCompleted && 记录.attempt_no > 1) {
      await this.标记人工(记录, "无法确认内部 CRM 是否已有该商机，为避免重复创建已转人工核对。", {
        startedAt: 开始时间,
        requestId: 请求编号,
      });
      return;
    }
    const 结果 = await client.创建商机(表单.params);
    await this.标记成功(记录, {
      externalId: 结果.id,
      externalNo: 结果.id,
      externalState: "created",
      defaults: 表单.defaults,
      internalCrmUserId: 区管.internalCrmUserId,
    });
    await this.写入尝试(记录, {
      attemptNo: 记录.attempt_no,
      requestId: 请求编号,
      statusCode: "succeeded",
      httpStatus: 200,
      durationMs: Date.now() - 开始时间,
      responseSummary: `内部商机创建成功，编号 ${结果.id}。`,
    });
    this.logger.info("内部 CRM 商机同步成功", {
      event: "internal_crm.opportunity.synced",
      syncId: 记录.id,
      sourceId: 记录.source_id,
      externalId: 结果.id,
      customerExternalId: 客户同步.external_id,
    });
  }

  private async 确保客户同步记录(
    记录: 领取记录,
  ): Promise<{ status_code: string; external_id: string | null } | null> {
    if (!记录.parent_source_id) return null;
    const 现有 = await this.pool.query<{ status_code: string; external_id: string | null }>(
      `
      SELECT status_code, external_id
      FROM integration.internal_crm_sync_records
      WHERE entity_type = 'customer' AND source_id = $1::uuid
      LIMIT 1
      `,
      [记录.parent_source_id],
    );
    if (现有.rows[0]) return 现有.rows[0];
    await this.pool.query(
      `
      INSERT INTO integration.internal_crm_sync_records (
        entity_type, source_id, source_name, region_manager_user_id, status_code, next_retry_at
      )
      SELECT 'customer', o.customer_id, c.customer_name, $2::uuid, 'pending', now()
      FROM crm.opportunities o
      JOIN crm.customers c ON c.id = o.customer_id
      WHERE o.id = $1::uuid
      ON CONFLICT (entity_type, source_id) DO NOTHING
      `,
      [记录.source_id, 记录.region_manager_user_id],
    );
    const 新建 = await this.pool.query<{ status_code: string; external_id: string | null }>(
      `
      SELECT status_code, external_id
      FROM integration.internal_crm_sync_records
      WHERE entity_type = 'customer' AND source_id = $1::uuid
      LIMIT 1
      `,
      [记录.parent_source_id],
    );
    return 新建.rows[0] || null;
  }

  private async 延后商机同步(记录: 领取记录, 原因: string): Promise<void> {
    await this.pool.query(
      `
      UPDATE integration.internal_crm_sync_records
      SET status_code = 'pending', next_retry_at = now() + interval '5 seconds',
          locked_until = NULL, last_error = $2, updated_at = now()
      WHERE id = $1::uuid
      `,
      [记录.id, 原因],
    );
  }

  private async 读取区管映射(userId: string | null): Promise<内部Crm区管映射 | null> {
    if (!userId) return null;
    const result = await this.pool.query<{
      internal_crm_user_id: string;
      internal_crm_username: string | null;
      internal_crm_department_id: string | null;
    }>(
      `
      SELECT internal_crm_user_id, internal_crm_username, internal_crm_department_id
      FROM integration.internal_crm_user_mappings
      WHERE user_id = $1::uuid AND status_code = 'active'
      LIMIT 1
      `,
      [userId],
    );
    const row = result.rows[0];
    if (!row?.internal_crm_user_id) return null;
    return {
      internalCrmUserId: row.internal_crm_user_id,
      internalCrmUsername: row.internal_crm_username || "",
      internalCrmDepartmentId: row.internal_crm_department_id || "",
    };
  }

  private async 读取客户快照(customerId: string): Promise<客户数据库快照 | null> {
    const result = await this.pool.query<CustomerRow>(
      `
      SELECT c.id::text AS id, c.customer_name, COALESCE(c.credit_code, '') AS credit_code,
        COALESCE(
          NULLIF(c.city_name, ''),
          NULLIF(c.extra_json->>'city', ''),
          NULLIF(r.extra_json->>'city', ''),
          ''
        ) AS city_name,
        COALESCE(
          NULLIF(c.extra_json->>'industry', ''),
          NULLIF(r.extra_json->>'industry', ''),
          ''
        ) AS industry,
        COALESCE(
          NULLIF(c.extra_json->>'enterpriseScale', ''),
          NULLIF(c.extra_json->>'staff_size', ''),
          NULLIF(r.extra_json->>'enterpriseScale', ''),
          ''
        ) AS enterprise_scale,
        COALESCE(
          NULLIF(c.extra_json->>'source', ''),
          NULLIF(r.extra_json->>'source', ''),
          ''
        ) AS source,
        COALESCE(p.partner_name, NULLIF(r.extra_json->>'partnerName', ''), '') AS partner_name,
        COALESCE(reg.region_name, NULLIF(r.extra_json->>'region', ''), '') AS region_name,
        COALESCE(
          NULLIF(c.extra_json->>'contactPhone', ''),
          NULLIF(c.extra_json->>'phone', ''),
          NULLIF(c.extra_json->>'mobile', ''),
          NULLIF(r.extra_json->>'phone', ''),
          ''
        ) AS contact_phone,
        COALESCE(
          NULLIF(c.extra_json->>'contactEmail', ''),
          NULLIF(c.extra_json->>'email', ''),
          NULLIF(r.extra_json->>'email', ''),
          ''
        ) AS contact_email,
        COALESCE(
          NULLIF(c.extra_json->>'registeredAddress', ''),
          NULLIF(c.extra_json->>'address', ''),
          NULLIF(r.extra_json->>'address', ''),
          ''
        ) AS address,
        COALESCE(NULLIF(c.extra_json->>'note', ''), NULLIF(r.extra_json->>'note', ''), '') AS note,
        COALESCE(r.registration_no, '') AS registration_no
      FROM crm.customers c
      LEFT JOIN LATERAL (
        SELECT registration_no, partner_id, region_id, extra_json
        FROM crm.registrations
        WHERE customer_id = c.id
          AND status_code IN ('approved', 'converted')
          AND deleted_at IS NULL
        ORDER BY approved_at DESC NULLS LAST, created_at DESC
        LIMIT 1
      ) r ON true
      LEFT JOIN channel.partners p ON p.id = COALESCE(c.owner_partner_id, r.partner_id)
      LEFT JOIN org.regions reg ON reg.id = COALESCE(c.region_id, r.region_id)
      WHERE c.id = $1::uuid AND c.deleted_at IS NULL
      LIMIT 1
      `,
      [customerId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.customer_name,
      creditCode: row.credit_code,
      cityName: row.city_name,
      industry: row.industry,
      enterpriseScale: row.enterprise_scale,
      source: row.source,
      partnerName: row.partner_name,
      regionName: row.region_name,
      contactName: "",
      contactPhone: row.contact_phone,
      contactEmail: row.contact_email,
      address: row.address,
      note: row.note,
      registrationNo: row.registration_no,
    };
  }

  private async 读取商机快照(opportunityId: string): Promise<内部Crm商机快照 | null> {
    const result = await this.pool.query<OpportunityRow>(
      `
      SELECT o.id::text AS id, COALESCE(o.opportunity_no, '') AS opportunity_no,
        COALESCE(NULLIF(o.extra_json->>'name', ''), NULLIF(o.extra_json->>'opportunityName', ''),
          c.customer_name || '商机') AS name,
        o.customer_id::text AS customer_id, c.customer_name,
        COALESCE(p.partner_name, NULLIF(o.extra_json->>'partnerName', ''), '') AS partner_name,
        COALESCE(pp.partner_name, NULLIF(o.extra_json->>'primaryPartnerName', ''), '') AS primary_partner_name,
        COALESCE(reg.region_name, NULLIF(o.extra_json->>'region', ''), '') AS region_name,
        o.stage_code, COALESCE(o.raw_stage_name, '') AS raw_stage_name,
        COALESCE(o.business_type_code, 'product') AS business_type_code,
        COALESCE(o.expected_amount, 0)::text AS expected_amount,
        COALESCE(
          NULLIF(o.extra_json->>'expectedCloseDate', ''),
          NULLIF(o.extra_json->>'expectedClose', ''),
          NULLIF(o.extra_json->>'预计签约日期', ''),
          NULLIF(o.extra_json->>'signDate', ''),
          ''
        ) AS expected_close_date,
        COALESCE(
          NULLIF(o.extra_json->>'source', ''),
          NULLIF(o.extra_json->>'商机来源', ''),
          ''
        ) AS source,
        COALESCE(
          NULLIF(o.extra_json->>'projectNotes', ''),
          NULLIF(o.extra_json->>'notes', ''),
          NULLIF(o.extra_json->>'projectNote', ''),
          ''
        ) AS project_notes,
        COALESCE(NULLIF(o.extra_json->>'note', ''), '') AS note,
        COALESCE(l.lead_no, NULLIF(o.extra_json->>'leadNo', ''), '') AS source_lead_no,
        o.created_at
      FROM crm.opportunities o
      JOIN crm.customers c ON c.id = o.customer_id
      LEFT JOIN channel.partners p ON p.id = o.partner_id
      LEFT JOIN channel.partners pp ON pp.id = o.primary_partner_id
      LEFT JOIN org.regions reg ON reg.id = o.region_id
      LEFT JOIN crm.leads l ON l.id = o.source_lead_id
      WHERE o.id = $1::uuid AND o.deleted_at IS NULL
      LIMIT 1
      `,
      [opportunityId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      opportunityNo: row.opportunity_no,
      name: row.name,
      customerId: row.customer_id,
      customerName: row.customer_name,
      partnerName: row.partner_name,
      primaryPartnerName: row.primary_partner_name,
      regionName: row.region_name,
      stageCode: row.stage_code,
      rawStageName: row.raw_stage_name,
      businessTypeCode: row.business_type_code,
      expectedAmount: row.expected_amount,
      expectedCloseDate: row.expected_close_date,
      source: row.source,
      projectNotes: row.project_notes,
      note: row.note,
      sourceLeadNo: row.source_lead_no,
      createdAt: row.created_at.toISOString(),
    };
  }

  private async 标记成功(
    记录: 领取记录,
    参数: {
      externalId: string;
      externalNo?: string;
      externalState?: string;
      defaults?: Record<string, string>;
      internalCrmUserId?: string;
    },
  ): Promise<void> {
    await this.pool.query(
      `
      UPDATE integration.internal_crm_sync_records
      SET status_code = 'succeeded',
          external_id = $2,
          external_no = COALESCE($3, external_no),
          external_state = COALESCE($4, external_state, 'created'),
          external_state_checked_at = now(),
          attempt_count = GREATEST(attempt_count, $5),
          last_attempt_at = now(),
          succeeded_at = COALESCE(succeeded_at, now()),
          next_retry_at = now(),
          locked_until = NULL,
          last_error = NULL,
          defaults_json = COALESCE($6::jsonb, defaults_json),
          internal_crm_user_id = COALESCE($7, internal_crm_user_id),
          updated_at = now()
      WHERE id = $1::uuid
      `,
      [
        记录.id,
        参数.externalId,
        参数.externalNo || 参数.externalId,
        参数.externalState || null,
        记录.attempt_no,
        参数.defaults ? JSON.stringify(参数.defaults) : null,
        参数.internalCrmUserId || null,
      ],
    );
  }

  private async 标记人工(
    记录: 领取记录,
    原因: string,
    参数?: { startedAt?: number; requestId?: string },
  ): Promise<void> {
    await this.pool.query(
      `
      UPDATE integration.internal_crm_sync_records
      SET status_code = 'manual', last_error = $2, attempt_count = GREATEST(attempt_count, $3),
          last_attempt_at = now(), next_retry_at = now() + interval '1 hour',
          locked_until = NULL, updated_at = now()
      WHERE id = $1::uuid
      `,
      [记录.id, 原因.slice(0, 500), 记录.attempt_no],
    );
    if (参数?.requestId) {
      await this.写入尝试(记录, {
        attemptNo: 记录.attempt_no,
        requestId: 参数.requestId,
        statusCode: "manual",
        httpStatus: null,
        durationMs: 参数.startedAt ? Date.now() - 参数.startedAt : null,
        errorSummary: 原因.slice(0, 500),
      });
    }
    await this.通知超级管理员(记录, "manual", 原因);
  }

  private async 记录失败(
    记录: 领取记录,
    错误: 内部Crm错误,
    开始时间: number,
    请求编号: string,
  ): Promise<void> {
    const 需要人工 =
      错误.uncertain ||
      !错误.retryable ||
      错误.httpStatus === 401 ||
      错误.httpStatus === 403 ||
      记录.attempt_no >= this.maxAttempts;
    await this.写入尝试(记录, {
      attemptNo: 记录.attempt_no,
      requestId: 请求编号,
      statusCode: 需要人工 ? "manual" : "failed",
      httpStatus: 错误.httpStatus,
      durationMs: Date.now() - 开始时间,
      errorSummary: 错误.safeMessage.slice(0, 500),
    });
    if (需要人工) {
      await this.pool.query(
        `
        UPDATE integration.internal_crm_sync_records
        SET status_code = 'manual', last_error = $2,
            attempt_count = GREATEST(attempt_count, $3),
            last_attempt_at = now(), next_retry_at = now() + interval '1 hour',
            locked_until = NULL, updated_at = now()
        WHERE id = $1::uuid
        `,
        [记录.id, 错误.safeMessage.slice(0, 500), 记录.attempt_no],
      );
      await this.通知超级管理员(记录, "manual", 错误.safeMessage);
      return;
    }
    const 等待秒 = [30, 120, 600, 3600, 21600][Math.max(0, 记录.attempt_no - 1)] || 21600;
    await this.pool.query(
      `
      UPDATE integration.internal_crm_sync_records
      SET status_code = 'failed', last_error = $2,
          attempt_count = GREATEST(attempt_count, $3),
          last_attempt_at = now(),
          next_retry_at = now() + ($4::text || ' seconds')::interval,
          locked_until = NULL, updated_at = now()
      WHERE id = $1::uuid
      `,
      [记录.id, 错误.safeMessage.slice(0, 500), 记录.attempt_no, String(等待秒)],
    );
    await this.通知超级管理员(记录, "failed", 错误.safeMessage);
  }

  private async 是否暂停(): Promise<boolean> {
    try {
      const result = await this.pool.query<{ paused: boolean }>(
        `SELECT paused FROM integration.internal_crm_sync_settings WHERE id = 'default' LIMIT 1`,
      );
      return Boolean(result.rows[0]?.paused);
    } catch (错误) {
      if ((错误 as { code?: string }).code === "42P01") return false;
      throw 错误;
    }
  }

  private async 通知超级管理员(
    记录: 领取记录,
    状态: "failed" | "manual",
    原因: string,
  ): Promise<void> {
    const 实体名称 = 记录.entity_type === "customer" ? "客户" : "商机";
    const 对象名称 = 记录.source_name || 记录.source_no || 记录.source_id;
    const 标题 = 状态 === "manual" ? "内部 CRM 同步待人工处理" : "内部 CRM 同步失败";
    const 内容 =
      `V3 ${实体名称}「${对象名称}」${状态 === "manual" ? "待人工处理" : "同步失败"}：${原因}`.slice(
        0,
        500,
      );
    try {
      await this.pool.query(
        `
        INSERT INTO ops.notifications (recipient_user_id, title, content, status_code, extra_json)
        SELECT u.id, $1, $2, 'unread', $3::jsonb
        FROM iam.users u
        WHERE u.status_code = 'active'
          AND EXISTS (
            SELECT 1
            FROM iam.user_roles ur
            JOIN iam.roles user_role ON user_role.id = ur.role_id AND user_role.status_code = 'active'
            WHERE ur.user_id = u.id AND user_role.role_code = 'superadmin'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM ops.notifications notification
            WHERE notification.recipient_user_id = u.id
              AND notification.status_code = 'unread'
              AND notification.extra_json->>'internalCrmSyncId' = $4
              AND notification.extra_json->>'syncStatus' = $5
          )
        `,
        [
          标题,
          内容,
          JSON.stringify({
            internalCrmSyncId: 记录.id,
            syncStatus: 状态,
            entityType: 记录.entity_type,
            sourceId: 记录.source_id,
            lastError: 原因.slice(0, 200),
          }),
          记录.id,
          状态,
        ],
      );
    } catch (错误) {
      this.logger.warn("内部 CRM 同步异常通知写入失败", {
        event: "internal_crm.notification.failed",
        syncId: 记录.id,
        errorMessage: 错误 instanceof Error ? 错误.message.slice(0, 160) : "未知错误",
      });
    }
  }

  private async 写入尝试(
    记录: 领取记录,
    尝试: {
      attemptNo: number;
      requestId: string;
      statusCode: "succeeded" | "failed" | "manual";
      httpStatus: number | null;
      durationMs: number | null;
      errorSummary?: string;
      responseSummary?: string;
    },
  ): Promise<void> {
    try {
      await this.pool.query(
        `
        INSERT INTO integration.internal_crm_sync_attempts (
          sync_record_id, attempt_no, request_id, status_code, http_status,
          duration_ms, error_summary, response_summary, finished_at
        )
        VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, now())
        ON CONFLICT (sync_record_id, attempt_no) DO NOTHING
        `,
        [
          记录.id,
          尝试.attemptNo,
          尝试.requestId,
          尝试.statusCode,
          尝试.httpStatus,
          尝试.durationMs,
          尝试.errorSummary || null,
          尝试.responseSummary || null,
        ],
      );
    } catch (错误) {
      // 调用尝试是辅助审计事实，写入失败不能把已成功的同步记录反向改成失败。
      this.logger.warn("内部 CRM 同步尝试记录写入失败", {
        event: "internal_crm.attempt.failed",
        syncId: 记录.id,
        attemptNo: 尝试.attemptNo,
        errorMessage: 错误 instanceof Error ? 错误.message.slice(0, 160) : "未知错误",
      });
    }
  }

  private async 回读客户审批状态(client: 内部Crm客户端): Promise<void> {
    const result = await this.pool.query<{ id: string; external_id: string }>(
      `
      SELECT id::text AS id, external_id
      FROM integration.internal_crm_sync_records
      WHERE entity_type = 'customer'
        AND status_code = 'succeeded'
        AND COALESCE(external_id, '') <> ''
        AND (external_state IS NULL OR external_state IN ('applying', 'pending_submit'))
        AND (external_state_checked_at IS NULL OR external_state_checked_at < now() - interval '5 minutes')
      ORDER BY external_state_checked_at NULLS FIRST, updated_at
      LIMIT 8
      `,
    );
    for (const row of result.rows) {
      if (this.正在停止) return;
      try {
        const 状态: 内部Crm客户状态 | null = await client.查询客户状态(row.external_id);
        if (!状态) continue;
        await this.pool.query(
          `
          UPDATE integration.internal_crm_sync_records
          SET external_state = $2, external_state_checked_at = now(), updated_at = now()
          WHERE id = $1::uuid
          `,
          [row.id, 状态.approveStatus || "pending_submit"],
        );
      } catch (错误) {
        this.logger.warn("回读内部 CRM 客户审批状态失败", {
          event: "internal_crm.customer_state_poll_failed",
          syncId: row.id,
          errorMessage: 错误 instanceof Error ? 错误.message.slice(0, 160) : "未知错误",
        });
      }
    }
  }
}

interface CustomerRow {
  id: string;
  customer_name: string;
  credit_code: string;
  city_name: string;
  industry: string;
  enterprise_scale: string;
  source: string;
  partner_name: string;
  region_name: string;
  contact_phone: string;
  contact_email: string;
  address: string;
  note: string;
  registration_no: string;
}

interface OpportunityRow {
  id: string;
  opportunity_no: string;
  name: string;
  customer_id: string;
  customer_name: string;
  partner_name: string;
  primary_partner_name: string;
  region_name: string;
  stage_code: string;
  raw_stage_name: string;
  business_type_code: string;
  expected_amount: string;
  expected_close_date: string;
  source: string;
  project_notes: string;
  note: string;
  source_lead_no: string;
  created_at: Date;
}

function 是缺少目录迁移错误(错误: unknown): boolean {
  const 数据库错误码 = (错误 as { code?: string } | null)?.code;
  return 数据库错误码 === "42P01" || 数据库错误码 === "42703";
}
