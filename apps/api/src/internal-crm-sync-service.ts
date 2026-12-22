import {
  加密内部Crm凭据密码,
  校验内部Crm凭据加密密钥,
  解密内部Crm凭据密码,
} from "@lianruan/config";
import { 应用错误 } from "@lianruan/shared";
import { Pool } from "pg";

import {
  保存内部Crm区管映射,
  type 内部Crm同步实体类型,
  type 内部Crm同步运行状态,
  type 内部Crm目录状态,
  type 内部Crm目录用户,
  更新内部Crm同步暂停状态,
  查询内部Crm区管映射列表,
  查询内部Crm同步记录列表,
  查询内部Crm目录用户,
  查询内部Crm目录相关用户,
  请求内部Crm目录同步,
  读取内部Crm同步运行状态,
  读取内部Crm目录状态,
  重试内部Crm同步记录,
} from "./internal-crm-sync-store.js";

export type { 内部Crm目录状态, 内部Crm目录用户 };

export interface 内部Crm同步概览筛选 {
  entityType?: 内部Crm同步实体类型 | "";
  statusCode?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface 内部Crm同步管理员 {
  username: string;
  requestId: string;
}

export interface 内部Crm同步目录筛选 {
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface 内部Crm同步目录数据 {
  数据: 内部Crm目录用户[];
  分页: { 页码: number; 每页: number; 总数: number };
  状态: 内部Crm目录状态;
}

export type 内部Crm凭据来源 = "database" | "environment" | "none";

export interface 内部Crm凭据公开状态 {
  source: 内部Crm凭据来源;
  baseUrl: string;
  username: string;
  passwordConfigured: boolean;
  credentialVersion: number;
  configuredAt: string | null;
  configuredBy: string;
  credentialEditable: boolean;
  needsReconfigure: boolean;
  credentialError: string;
}

export interface 内部Crm同步概览数据 {
  统计: {
    总数: number;
    排队中: number;
    同步中: number;
    已送达: number;
    同步失败: number;
    待人工处理: number;
  };
  记录: Awaited<ReturnType<typeof 查询内部Crm同步记录列表>>;
  区管映射: Array<Record<string, unknown>>;
  运行状态: 内部Crm同步运行状态;
  目录状态: 内部Crm目录状态;
  凭据状态: 内部Crm凭据公开状态;
}

export interface 内部Crm同步管理服务 {
  查询概览(筛选: 内部Crm同步概览筛选): Promise<内部Crm同步概览数据>;
  查询映射(): Promise<Array<Record<string, unknown>>>;
  查询目录(筛选: 内部Crm同步目录筛选): Promise<内部Crm同步目录数据>;
  请求目录同步(管理员: 内部Crm同步管理员): Promise<内部Crm目录状态>;
  查询凭据(): Promise<内部Crm凭据公开状态>;
  保存凭据(
    输入: { username: string; password?: string },
    管理员: 内部Crm同步管理员,
  ): Promise<内部Crm凭据公开状态>;
  保存映射(
    userId: string,
    输入: {
      internalCrmUserId: string;
      internalCrmUsername: string;
      internalCrmDepartmentId: string;
      statusCode: "active" | "disabled";
    },
    管理员: 内部Crm同步管理员,
  ): Promise<Array<Record<string, unknown>>>;
  重试记录(id: string, 管理员: 内部Crm同步管理员): Promise<boolean>;
  更新运行状态(
    输入: { paused: boolean; reason: string },
    管理员: 内部Crm同步管理员,
  ): Promise<内部Crm同步运行状态>;
  关闭(): Promise<void>;
}

export function 创建内部Crm同步管理服务(参数: {
  databaseUrl: string;
  env?: NodeJS.ProcessEnv;
  credentialEncryptionKey?: string;
}): 内部Crm同步管理服务 {
  return new 数据库内部Crm同步管理服务(参数);
}

class 数据库内部Crm同步管理服务 implements 内部Crm同步管理服务 {
  private readonly pool: Pool;
  private readonly env: NodeJS.ProcessEnv;
  private readonly credentialEncryptionKey: Buffer | undefined;

  public constructor(参数: {
    databaseUrl: string;
    env?: NodeJS.ProcessEnv;
    credentialEncryptionKey?: string;
  }) {
    this.pool = new Pool({ connectionString: 参数.databaseUrl });
    this.env = 参数.env || process.env;
    this.credentialEncryptionKey = 校验内部Crm凭据加密密钥(参数.credentialEncryptionKey);
  }

  public async 查询概览(筛选: 内部Crm同步概览筛选): Promise<内部Crm同步概览数据> {
    const [列表, 映射, 统计, 运行状态, 目录状态, 凭据状态] = await Promise.all([
      查询内部Crm同步记录列表(this.pool, 筛选),
      查询内部Crm区管映射列表(this.pool),
      this.pool.query<{
        total: string;
        pending: string;
        processing: string;
        succeeded: string;
        failed: string;
        manual: string;
      }>(
        `
        SELECT COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status_code = 'pending')::text AS pending,
          COUNT(*) FILTER (WHERE status_code = 'processing')::text AS processing,
          COUNT(*) FILTER (WHERE status_code = 'succeeded')::text AS succeeded,
          COUNT(*) FILTER (WHERE status_code = 'failed')::text AS failed,
          COUNT(*) FILTER (WHERE status_code = 'manual')::text AS manual
        FROM integration.internal_crm_sync_records
        `,
      ),
      this.读取运行状态(),
      读取内部Crm目录状态(this.pool),
      this.查询凭据(),
    ]);
    const 映射明细 = await this.附加映射目录信息(映射);
    const row = 统计.rows[0];
    return {
      统计: {
        总数: Number(row?.total || 0),
        排队中: Number(row?.pending || 0),
        同步中: Number(row?.processing || 0),
        已送达: Number(row?.succeeded || 0),
        同步失败: Number(row?.failed || 0),
        待人工处理: Number(row?.manual || 0),
      },
      记录: 列表,
      区管映射: 映射明细,
      运行状态,
      目录状态,
      凭据状态,
    };
  }

  public async 查询映射(): Promise<Array<Record<string, unknown>>> {
    return this.附加映射目录信息(await 查询内部Crm区管映射列表(this.pool));
  }

  public async 查询目录(筛选: 内部Crm同步目录筛选): Promise<内部Crm同步目录数据> {
    const [目录, 状态] = await Promise.all([
      查询内部Crm目录用户(this.pool, 筛选),
      读取内部Crm目录状态(this.pool),
    ]);
    return { ...目录, 状态 };
  }

  public async 请求目录同步(管理员: 内部Crm同步管理员): Promise<内部Crm目录状态> {
    try {
      await 请求内部Crm目录同步(this.pool);
    } catch (错误) {
      if (是缺少字段或表错误(错误)) {
        throw new 应用错误(
          "V3_INTERNAL_CRM_DIRECTORY_NOT_READY",
          "内部 CRM 用户目录尚未迁移，请先执行 S10_057 数据库迁移。",
          409,
        );
      }
      throw 错误;
    }
    const 状态 = await 读取内部Crm目录状态(this.pool);
    await this.写入审计(管理员, {
      actionCode: "directory.sync_requested",
      targetId: "default",
      targetName: "内部 CRM 用户目录",
      message: "超级管理员请求刷新内部 CRM 用户目录。",
      after: { requestedAt: 状态.requestedAt },
      extra: { source: "admin.directory" },
    });
    return 状态;
  }

  public async 查询凭据(): Promise<内部Crm凭据公开状态> {
    let 数据库行: 内部Crm凭据数据库行 | undefined;
    try {
      数据库行 = await this.读取凭据数据库行();
    } catch (错误) {
      if (!是缺少字段或表错误(错误)) throw 错误;
    }
    return 解析内部Crm凭据状态({
      env: this.env,
      ...(数据库行 ? { databaseRow: 数据库行 } : {}),
      ...(this.credentialEncryptionKey ? { encryptionKey: this.credentialEncryptionKey } : {}),
    });
  }

  public async 保存凭据(
    输入: { username: string; password?: string },
    管理员: 内部Crm同步管理员,
  ): Promise<内部Crm凭据公开状态> {
    if (!this.credentialEncryptionKey) {
      throw new 应用错误(
        "V3_INTERNAL_CRM_CREDENTIAL_KEY_REQUIRED",
        "部署层未配置 INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY，当前不能在页面保存集成账号。",
        503,
      );
    }
    const { 用户名, 新密码 } = 校验内部Crm凭据输入(输入);
    const 原状态 = await this.查询凭据();
    const 密码已轮换 = await this.写入凭据(用户名, 新密码, 管理员.username);
    const 新状态 = await this.查询凭据();
    await this.写入审计(管理员, {
      actionCode: "credentials.updated",
      targetId: "default",
      targetName: "内部 CRM 集成账号",
      message: 密码已轮换 ? "更新内部 CRM 集成账号并轮换密码。" : "更新内部 CRM 集成账号。",
      before: {
        source: 原状态.source,
        username: 原状态.username,
        passwordConfigured: 原状态.passwordConfigured,
      },
      after: {
        source: 新状态.source,
        username: 新状态.username,
        passwordConfigured: 新状态.passwordConfigured,
        passwordRotated: 密码已轮换,
      },
      extra: { source: "admin.credentials" },
    });
    return 新状态;
  }

  private async 写入凭据(用户名: string, 新密码: string, 操作人用户名: string): Promise<boolean> {
    const encryptionKey = this.credentialEncryptionKey;
    if (!encryptionKey) {
      throw new 应用错误(
        "V3_INTERNAL_CRM_CREDENTIAL_KEY_REQUIRED",
        "部署层未配置 INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY，当前不能在页面保存集成账号。",
        503,
      );
    }
    let 密码已轮换 = false;
    const 数据库连接 = await this.pool.connect();
    try {
      await 数据库连接.query("BEGIN");
      const 当前结果 = await 数据库连接.query<内部Crm凭据数据库行>(
        `
        SELECT internal_crm_username, internal_crm_password_cipher_text,
          internal_crm_password_nonce, internal_crm_password_auth_tag,
          credential_version, credential_configured_at
        FROM integration.internal_crm_sync_settings
        WHERE id = 'default'
        FOR UPDATE
        `,
      );
      const 当前 = 当前结果.rows[0];
      const 现有密文 =
        当前?.internal_crm_password_cipher_text &&
        当前.internal_crm_password_nonce &&
        当前.internal_crm_password_auth_tag
          ? {
              cipherText: 当前.internal_crm_password_cipher_text,
              nonce: 当前.internal_crm_password_nonce,
              authTag: 当前.internal_crm_password_auth_tag,
            }
          : null;
      let 密文 = 现有密文;
      if (新密码) {
        密文 = 加密内部Crm凭据密码(新密码, encryptionKey);
        密码已轮换 = true;
      } else if (!现有密文) {
        throw new 应用错误(
          "V3_INTERNAL_CRM_CREDENTIAL_PASSWORD_REQUIRED",
          "当前没有可用密码，请填写内部 CRM 集成密码。",
          400,
        );
      } else {
        try {
          解密内部Crm凭据密码(现有密文, encryptionKey);
        } catch {
          throw new 应用错误(
            "V3_INTERNAL_CRM_CREDENTIAL_UNREADABLE",
            "已保存的集成密码无法用当前加密密钥解密，请重新填写密码。",
            409,
          );
        }
      }
      const 操作人结果 = await 数据库连接.query<{ id: string }>(
        "SELECT id::text AS id FROM iam.users WHERE username = $1 LIMIT 1",
        [操作人用户名],
      );
      await 数据库连接.query(
        `
        INSERT INTO integration.internal_crm_sync_settings (
          id, internal_crm_username, internal_crm_password_cipher_text,
          internal_crm_password_nonce, internal_crm_password_auth_tag,
          credential_version, credential_configured_at, credential_configured_by_user_id
        )
        VALUES ('default', $1, $2, $3, $4, 1, now(), $5::uuid)
        ON CONFLICT (id) DO UPDATE
        SET internal_crm_username = EXCLUDED.internal_crm_username,
            internal_crm_password_cipher_text = EXCLUDED.internal_crm_password_cipher_text,
            internal_crm_password_nonce = EXCLUDED.internal_crm_password_nonce,
            internal_crm_password_auth_tag = EXCLUDED.internal_crm_password_auth_tag,
            credential_version = integration.internal_crm_sync_settings.credential_version + 1,
            credential_configured_at = now(),
            credential_configured_by_user_id = EXCLUDED.credential_configured_by_user_id
        `,
        [
          用户名,
          密文?.cipherText || null,
          密文?.nonce || null,
          密文?.authTag || null,
          操作人结果.rows[0]?.id || null,
        ],
      );
      await 数据库连接.query("COMMIT");
    } catch (错误) {
      await 数据库连接.query("ROLLBACK").catch(() => undefined);
      if (是缺少字段或表错误(错误)) {
        throw new 应用错误(
          "V3_INTERNAL_CRM_CREDENTIAL_NOT_READY",
          "内部 CRM 集成账号配置尚未迁移，请先执行 S10_058 数据库迁移。",
          409,
        );
      }
      throw 错误;
    } finally {
      数据库连接.release();
    }
    return 密码已轮换;
  }

  public async 保存映射(
    userId: string,
    输入: {
      internalCrmUserId: string;
      internalCrmUsername: string;
      internalCrmDepartmentId: string;
      statusCode: "active" | "disabled";
    },
    管理员: 内部Crm同步管理员,
  ): Promise<Array<Record<string, unknown>>> {
    const 区管结果 = await this.pool.query(
      `
      SELECT 1
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
      WHERE u.id::text = $1 AND u.status_code = 'active' AND r.role_code = 'region_manager'
        AND NOT EXISTS (
          SELECT 1
          FROM iam.user_roles super_user_role
          JOIN iam.roles super_role
            ON super_role.id = super_user_role.role_id
           AND super_role.status_code = 'active'
           AND super_role.role_code = 'superadmin'
          WHERE super_user_role.user_id = u.id
        )
      LIMIT 1
      `,
      [userId],
    );
    if (!区管结果.rows[0]) {
      throw new 应用错误(
        "V3_INTERNAL_CRM_MAPPING_USER_INVALID",
        "只能为有效区管账号维护内部 CRM 映射。",
        400,
      );
    }
    const 旧映射 = await this.pool.query<{ internal_crm_user_id: string }>(
      `SELECT internal_crm_user_id FROM integration.internal_crm_user_mappings WHERE user_id = $1::uuid LIMIT 1`,
      [userId],
    );
    try {
      await 保存内部Crm区管映射(this.pool, { userId, ...输入 });
    } catch (错误) {
      if ((错误 as { code?: string }).code === "23505") {
        throw new 应用错误(
          "V3_INTERNAL_CRM_MAPPING_DUPLICATED",
          "该内部 CRM 用户编号已被其他区管映射。",
          409,
        );
      }
      throw 错误;
    }
    await this.写入审计(管理员, {
      actionCode: "mapping.updated",
      targetId: userId,
      targetName: 输入.internalCrmUserId,
      message: `更新区管内部 CRM 映射，内部用户编号 ${输入.internalCrmUserId}。`,
      before: { internalCrmUserId: 旧映射.rows[0]?.internal_crm_user_id || "" },
      after: {
        internalCrmUserId: 输入.internalCrmUserId,
        internalCrmUsername: 输入.internalCrmUsername,
        internalCrmDepartmentId: 输入.internalCrmDepartmentId,
        statusCode: 输入.statusCode,
      },
    });
    return 查询内部Crm区管映射列表(this.pool);
  }

  public async 重试记录(id: string, 管理员: 内部Crm同步管理员): Promise<boolean> {
    const 已重试 = await 重试内部Crm同步记录(this.pool, id);
    if (!已重试) return false;
    await this.写入审计(管理员, {
      actionCode: "sync.retry_requested",
      targetId: id,
      targetName: id,
      message: "超级管理员重新触发内部 CRM 同步记录。",
      after: { statusCode: "pending" },
      extra: { source: "admin.retry" },
    });
    return true;
  }

  public async 更新运行状态(
    输入: { paused: boolean; reason: string },
    管理员: 内部Crm同步管理员,
  ): Promise<内部Crm同步运行状态> {
    if (输入.paused && !输入.reason.trim()) {
      throw new 应用错误(
        "V3_INTERNAL_CRM_PAUSE_REASON_REQUIRED",
        "暂停同步时必须填写暂停原因。",
        400,
      );
    }
    const 操作人编号 = await this.读取操作人编号(管理员.username);
    const 原状态 = await this.读取运行状态();
    await 更新内部Crm同步暂停状态(this.pool, {
      paused: 输入.paused,
      reason: 输入.reason,
      userId: 操作人编号,
    });
    const 新状态 = await this.读取运行状态();
    await this.写入审计(管理员, {
      actionCode: 输入.paused ? "worker.paused" : "worker.resumed",
      targetId: "default",
      targetName: "内部 CRM 同步任务",
      message: 输入.paused ? `暂停内部 CRM 同步：${输入.reason}` : "恢复内部 CRM 同步。",
      before: { paused: 原状态.paused, pauseReason: 原状态.pauseReason },
      after: { paused: 新状态.paused, pauseReason: 新状态.pauseReason },
      extra: { source: "admin.state" },
    });
    return 新状态;
  }

  public async 关闭(): Promise<void> {
    await this.pool.end();
  }

  private async 读取凭据数据库行(): Promise<内部Crm凭据数据库行 | undefined> {
    const result = await this.pool.query<内部Crm凭据数据库行>(
      `
      SELECT s.internal_crm_username, s.internal_crm_password_cipher_text,
        s.internal_crm_password_nonce, s.internal_crm_password_auth_tag,
        s.credential_version, s.credential_configured_at,
        actor.display_name AS credential_configured_by_name
      FROM integration.internal_crm_sync_settings s
      LEFT JOIN iam.users actor ON actor.id = s.credential_configured_by_user_id
      WHERE s.id = 'default'
      LIMIT 1
      `,
    );
    return result.rows[0];
  }

  private async 读取运行状态(): Promise<内部Crm同步运行状态> {
    try {
      return await 读取内部Crm同步运行状态(this.pool);
    } catch (错误) {
      // 兼容尚未执行 S10_056 迁移的旧库，避免管理页因缺少运行状态表整体不可用。
      if ((错误 as { code?: string }).code === "42P01") {
        return {
          paused: false,
          pauseReason: "",
          updatedAt: null,
          updatedByUserId: "",
          updatedByName: "",
        };
      }
      throw 错误;
    }
  }

  private async 附加映射目录信息(
    映射列表: Array<Record<string, unknown>>,
  ): Promise<Array<Record<string, unknown>>> {
    if (!映射列表.length) return 映射列表;
    const 候选用户 = await 查询内部Crm目录相关用户(this.pool, {
      internalCrmUserIds: 映射列表.map((映射) => String(映射.internalCrmUserId || "")),
      displayNames: 映射列表.map((映射) => String(映射.displayName || "")),
      emails: 映射列表.map((映射) => String(映射.email || "")),
    });
    const 按编号 = new Map(候选用户.map((用户) => [用户.internalCrmUserId, 用户]));
    return 映射列表.map((映射) => {
      const 姓名 = String(映射.displayName || "").trim();
      const 邮箱 = String(映射.email || "")
        .trim()
        .toLowerCase();
      const 已映射编号 = String(映射.internalCrmUserId || "").trim();
      return {
        ...映射,
        internalCrmDirectoryUser: 已映射编号 ? 按编号.get(已映射编号) || null : null,
        internalCrmCandidates: 候选用户.filter(
          (用户) =>
            (姓名 && 用户.displayName === 姓名) ||
            (邮箱 && 用户.email.trim().toLowerCase() === 邮箱),
        ),
      };
    });
  }

  private async 读取操作人编号(username: string): Promise<string | null> {
    const 用户 = await this.pool.query<{ id: string }>(
      "SELECT id::text AS id FROM iam.users WHERE username = $1 LIMIT 1",
      [username],
    );
    return 用户.rows[0]?.id || null;
  }

  private async 写入审计(
    管理员: 内部Crm同步管理员,
    参数: {
      actionCode: string;
      targetId: string;
      targetName: string;
      message: string;
      before?: Record<string, unknown>;
      after?: Record<string, unknown>;
      extra?: Record<string, unknown>;
    },
  ): Promise<void> {
    const 操作人编号 = await this.读取操作人编号(管理员.username);
    await this.pool.query(
      `
      INSERT INTO audit.audit_logs (
        created_at, request_id, actor_user_id, actor_username, actor_name, actor_role,
        module_code, action_code, target_type, target_id, target_name,
        result_code, message, before_json, after_json, extra_json
      )
      VALUES (now(), $1, $2::uuid, $3, $3, 'superadmin', 'internal_crm_sync',
        $4, 'internal_crm_sync', $5, $6, 'success', $7, $8::jsonb, $9::jsonb, $10::jsonb)
      `,
      [
        管理员.requestId,
        操作人编号,
        管理员.username,
        参数.actionCode,
        参数.targetId,
        参数.targetName,
        参数.message,
        JSON.stringify(参数.before || {}),
        JSON.stringify(参数.after || {}),
        JSON.stringify(参数.extra || {}),
      ],
    );
  }
}

interface 内部Crm凭据数据库行 {
  internal_crm_username: string | null;
  internal_crm_password_cipher_text: string | null;
  internal_crm_password_nonce: string | null;
  internal_crm_password_auth_tag: string | null;
  credential_version: number | null;
  credential_configured_at: Date | null;
  credential_configured_by_name?: string | null;
}

export function 解析内部Crm凭据状态(参数: {
  env: NodeJS.ProcessEnv;
  databaseRow?: 内部Crm凭据数据库行;
  encryptionKey?: Buffer;
}): 内部Crm凭据公开状态 {
  const 环境用户名 = String(参数.env.INTERNAL_CRM_USERNAME || "").trim();
  const 环境密码 = String(参数.env.INTERNAL_CRM_PASSWORD || "");
  const baseUrl = String(参数.env.INTERNAL_CRM_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const 可编辑 = Boolean(参数.encryptionKey);
  const 数据库用户名 = 参数.databaseRow?.internal_crm_username?.trim() || "";
  const 密文 = 参数.databaseRow?.internal_crm_password_cipher_text || "";
  const nonce = 参数.databaseRow?.internal_crm_password_nonce || "";
  const authTag = 参数.databaseRow?.internal_crm_password_auth_tag || "";
  const 存在页面配置 = Boolean(数据库用户名 || 密文 || nonce || authTag);
  if (存在页面配置) {
    const 密码完整 = Boolean(密文 && nonce && authTag);
    let needsReconfigure = false;
    let credentialError = "";
    if (!数据库用户名 || !密码完整) {
      credentialError = "页面保存的内部 CRM 集成账号配置不完整，请重新保存账号密码。";
    } else if (!参数.encryptionKey) {
      credentialError = "部署层未配置内部 CRM 凭据加密密钥，当前不能读取页面保存的账号密码。";
    } else {
      try {
        解密内部Crm凭据密码({ cipherText: 密文, nonce, authTag }, 参数.encryptionKey);
      } catch {
        needsReconfigure = true;
        credentialError = "已保存的内部 CRM 密码无法用当前加密密钥解密，请重新保存账号密码。";
      }
    }
    return {
      source: "database",
      baseUrl,
      username: 数据库用户名,
      passwordConfigured: 密码完整,
      credentialVersion: Number(参数.databaseRow?.credential_version || 0),
      configuredAt: 参数.databaseRow?.credential_configured_at?.toISOString() || null,
      configuredBy: 参数.databaseRow?.credential_configured_by_name || "",
      credentialEditable: 可编辑,
      needsReconfigure,
      credentialError,
    };
  }
  return {
    source: 环境用户名 || 环境密码 ? "environment" : "none",
    baseUrl,
    username: 环境用户名,
    passwordConfigured: Boolean(环境密码),
    credentialVersion: 0,
    configuredAt: null,
    configuredBy: "",
    credentialEditable: 可编辑,
    needsReconfigure: false,
    credentialError:
      (环境用户名 && !环境密码) || (!环境用户名 && 环境密码)
        ? "环境变量中的内部 CRM 集成账号或密码不完整。"
        : "",
  };
}

function 校验内部Crm凭据输入(输入: { username: string; password?: string }): {
  用户名: string;
  新密码: string;
} {
  const 用户名 = String(输入.username || "").trim();
  if (!用户名 || 用户名.length > 120) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_CREDENTIAL_INVALID",
      "内部 CRM 集成账号不能为空且不能超过 120 个字符。",
      400,
    );
  }
  const 新密码 = typeof 输入.password === "string" ? 输入.password : "";
  if (新密码.length > 256) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_CREDENTIAL_INVALID",
      "内部 CRM 集成密码不能超过 256 个字符。",
      400,
    );
  }
  return { 用户名, 新密码 };
}

function 是缺少字段或表错误(错误: unknown): boolean {
  const 数据库错误码 = (错误 as { code?: string } | null)?.code;
  return 数据库错误码 === "42P01" || 数据库错误码 === "42703";
}
