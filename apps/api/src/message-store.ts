import type { 消息个人偏好, 消息分类偏好, 消息通知摘要 } from "@lianruan/contracts";
import { 应用错误 } from "@lianruan/shared";
import { Pool } from "pg";

export interface 消息当前用户 {
  username: string;
}

export interface 消息通知查询 {
  category?: string | undefined;
  status?: string | undefined;
  keyword?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

export interface 消息通知列表 {
  items: 消息通知摘要[];
  nextCursor: string | null;
}

export interface 消息偏好更新 {
  inAppEnabled?: boolean | undefined;
  wecomEnabled?: boolean | undefined;
  smsEnabled?: boolean | undefined;
  emailEnabled?: boolean | undefined;
  doNotDisturbStart?: string | undefined;
  doNotDisturbEnd?: string | undefined;
  categoryPreferences?: Partial<Record<"todo" | "business" | "system" | "security", 消息分类偏好>>;
}

export interface 超30天未跟进项 {
  aggregateType: "registration" | "opportunity";
  aggregateId: string;
  businessNo: string;
  customerName: string;
  ownerName: string;
  partnerName: string;
  regionName: string;
  lastProgressDate: string;
  inactiveDays: number;
}

export interface 超30天未跟进提醒 {
  total: number;
  registrationCount: number;
  opportunityCount: number;
  items: 超30天未跟进项[];
}

export interface 消息数据服务 {
  查询通知(用户: 消息当前用户, 查询: 消息通知查询): Promise<消息通知列表>;
  查询未读数(用户: 消息当前用户): Promise<{ unreadCount: number }>;
  查询超30天未跟进(用户: 消息当前用户, limit: number): Promise<超30天未跟进提醒>;
  标记已读(用户: 消息当前用户, 通知编号: string): Promise<{ updated: boolean }>;
  标记全部已读(用户: 消息当前用户): Promise<{ updatedCount: number }>;
  归档通知(用户: 消息当前用户, 通知编号: string): Promise<{ updated: boolean }>;
  查询偏好(用户: 消息当前用户): Promise<消息个人偏好>;
  更新偏好(用户: 消息当前用户, 输入: 消息偏好更新): Promise<消息个人偏好>;
}

interface 消息服务参数 {
  databaseUrl?: string | undefined;
  pool?: Pool | undefined;
}

interface 通知行 {
  id: string;
  event_code: string;
  category_code: "todo" | "business" | "system" | "security";
  priority_code: "normal" | "strong" | "forced";
  aggregate_type: string;
  aggregate_id: string | null;
  target_action: "view" | "process" | "approve";
  title: string;
  body: string;
  status_code: "unread" | "read" | "archived";
  created_at: Date;
  read_at: Date | null;
  archived_at: Date | null;
  expires_at: Date | null;
}

interface 偏好行 {
  in_app_enabled: boolean;
  wecom_enabled: boolean;
  sms_enabled: boolean;
  email_enabled: boolean;
  do_not_disturb_start: string;
  do_not_disturb_end: string;
  category_preferences: Record<string, 消息分类偏好> | null;
}

interface 超30天未跟进行 {
  aggregate_type: "registration" | "opportunity";
  aggregate_id: string;
  business_no: string | null;
  customer_name: string | null;
  owner_name: string | null;
  partner_name: string | null;
  region_name: string | null;
  last_progress_date: string;
  inactive_days: number;
  total: string;
  registration_count: string;
  opportunity_count: string;
}

interface 游标 {
  createdAt: string;
  id: string;
}

const 允许分类 = new Set(["todo", "business", "system", "security"]);
const 允许状态 = new Set(["unread", "read", "archived"]);
const 时间格式 = /^([01]\d|2[0-3]):[0-5]\d$/;

export function 创建消息数据服务(参数: 消息服务参数 = {}): 消息数据服务 {
  if (!参数.databaseUrl && !参数.pool) return new 未配置数据库消息服务();
  return new PostgreSQL消息数据服务(参数.pool || new Pool({ connectionString: 参数.databaseUrl }));
}

class 未配置数据库消息服务 implements 消息数据服务 {
  private 不可用(): never {
    throw new 应用错误("V3_MESSAGE_DATABASE_UNAVAILABLE", "消息服务数据库尚未配置。", 503);
  }

  查询通知(): Promise<消息通知列表> {
    return Promise.reject(this.不可用());
  }

  查询未读数(): Promise<{ unreadCount: number }> {
    return Promise.reject(this.不可用());
  }

  查询超30天未跟进(): Promise<超30天未跟进提醒> {
    return Promise.reject(this.不可用());
  }

  标记已读(): Promise<{ updated: boolean }> {
    return Promise.reject(this.不可用());
  }

  标记全部已读(): Promise<{ updatedCount: number }> {
    return Promise.reject(this.不可用());
  }

  归档通知(): Promise<{ updated: boolean }> {
    return Promise.reject(this.不可用());
  }

  查询偏好(): Promise<消息个人偏好> {
    return Promise.reject(this.不可用());
  }

  更新偏好(): Promise<消息个人偏好> {
    return Promise.reject(this.不可用());
  }
}

class PostgreSQL消息数据服务 implements 消息数据服务 {
  public constructor(private readonly pool: Pool) {}

  public async 查询通知(用户: 消息当前用户, 查询: 消息通知查询): Promise<消息通知列表> {
    校验通知查询(查询);
    const 用户编号 = await this.查询有效用户编号(用户);
    const 参数: unknown[] = [用户编号];
    const 条件 = [
      "n.recipient_user_id = $1::uuid",
      "(n.expires_at IS NULL OR n.expires_at > now())",
    ];
    if (查询.category) {
      参数.push(查询.category);
      条件.push(`n.category_code = $${参数.length}`);
    }
    if (查询.status) {
      参数.push(查询.status);
      条件.push(`n.status_code = $${参数.length}`);
    } else {
      条件.push("n.status_code <> 'archived'");
    }
    if (查询.keyword) {
      参数.push(`%${查询.keyword}%`);
      条件.push(`(
        n.title ILIKE $${参数.length}
        OR n.body ILIKE $${参数.length}
        OR n.event_code ILIKE $${参数.length}
        OR n.id::text ILIKE $${参数.length}
        OR COALESCE(n.aggregate_id::text, '') ILIKE $${参数.length}
      )`);
    }
    const 游标 = 解析游标(查询.cursor);
    if (游标) {
      参数.push(游标.createdAt, 游标.id);
      条件.push(`(n.created_at, n.id) < ($${参数.length - 1}::timestamptz, $${参数.length}::uuid)`);
    }
    参数.push(查询.limit + 1);
    const result = await this.pool.query<通知行>(
      `
      SELECT n.id::text, n.event_code, n.category_code, n.priority_code, n.aggregate_type,
             n.aggregate_id::text, n.target_action, n.title, n.body, n.status_code,
             n.created_at, n.read_at, n.archived_at, n.expires_at
      FROM message.notifications n
      WHERE ${条件.join(" AND ")}
      ORDER BY n.created_at DESC, n.id DESC
      LIMIT $${参数.length}
      `,
      参数,
    );
    const hasMore = result.rows.length > 查询.limit;
    const rows = hasMore ? result.rows.slice(0, 查询.limit) : result.rows;
    const last = rows.at(-1);
    return {
      items: rows.map(转换通知),
      nextCursor: hasMore && last ? 编码游标(last.created_at, last.id) : null,
    };
  }

  public async 查询未读数(用户: 消息当前用户): Promise<{ unreadCount: number }> {
    const 用户编号 = await this.查询有效用户编号(用户);
    const result = await this.pool.query<{ count: string }>(
      `
      SELECT count(*)::text AS count
      FROM message.notifications
      WHERE recipient_user_id = $1::uuid
        AND status_code = 'unread'
        AND (expires_at IS NULL OR expires_at > now())
      `,
      [用户编号],
    );
    return { unreadCount: Number(result.rows[0]?.count || 0) };
  }

  public async 查询超30天未跟进(用户: 消息当前用户, limit: number): Promise<超30天未跟进提醒> {
    const 用户编号 = await this.查询有效用户编号(用户);
    const 条数 = Math.min(100, Math.max(1, Number.isInteger(limit) ? limit : 20));
    const result = await this.pool.query<超30天未跟进行>(
      `
      WITH 会话用户 AS (
        SELECT id, region_id
          FROM iam.users
         WHERE id = $1::uuid AND status_code = 'active'
      ),
      渠道管理员范围 AS (
        SELECT DISTINCT member.partner_id
          FROM channel.partner_members member
          JOIN 会话用户 su ON su.id = member.user_id
         WHERE member.member_role_code = 'partner_admin'
           AND member.status_code = 'active'
           AND member.ended_at IS NULL
           AND member.archived_at IS NULL
      ),
      区管区域范围 AS (
        SELECT DISTINCT su.region_id
          FROM 会话用户 su
          JOIN iam.user_roles user_role ON user_role.user_id = su.id
          JOIN iam.roles role ON role.id = user_role.role_id AND role.status_code = 'active'
         WHERE su.region_id IS NOT NULL AND role.role_code = 'region_manager'
      ),
      最新跟进 AS (
        SELECT followup.opportunity_id, MAX(followup.followup_at) AS last_followup_at
          FROM crm.opportunity_followups followup
         GROUP BY followup.opportunity_id
      ),
      最新阶段 AS (
        SELECT stage_history.opportunity_id, MAX(stage_history.changed_at) AS last_stage_at
          FROM crm.opportunity_stage_history stage_history
         GROUP BY stage_history.opportunity_id
      ),
      字段变更 AS (
        SELECT audit_row.target_id, MAX(audit_row.created_at) AS last_changed_at
          FROM audit.audit_logs audit_row
         WHERE audit_row.module_code IN ('opportunity', 'opportunities')
           AND audit_row.action_code = 'opportunity.updated'
           AND COALESCE(audit_row.after_json->'changedFields', '[]'::jsonb)
               ?| ARRAY['amount', 'expectedClose']::text[]
         GROUP BY audit_row.target_id
      ),
      商机进展 AS (
        SELECT opportunity.id, opportunity.opportunity_no, opportunity.customer_id,
               opportunity.status_code, opportunity.owner_user_id, opportunity.partner_id,
               COALESCE(opportunity.region_id, partner.region_id) AS region_id,
               GREATEST(
                 opportunity.created_at,
                 COALESCE(followup.last_followup_at, opportunity.created_at),
                 COALESCE(stage.last_stage_at, opportunity.created_at),
                 COALESCE(field_change.last_changed_at, opportunity.created_at)
               ) AS last_progress_at
          FROM crm.opportunities opportunity
          LEFT JOIN channel.partners partner ON partner.id = opportunity.partner_id
          LEFT JOIN 最新跟进 followup ON followup.opportunity_id = opportunity.id
          LEFT JOIN 最新阶段 stage ON stage.opportunity_id = opportunity.id
          LEFT JOIN 字段变更 field_change ON field_change.target_id = opportunity.id::text
         WHERE opportunity.deleted_at IS NULL
      ),
      客户进展 AS (
        SELECT registration.id, registration.registration_no, registration.customer_id,
               registration.owner_user_id, registration.partner_id,
               COALESCE(registration.region_id, partner.region_id) AS region_id,
               GREATEST(
                 COALESCE(registration.approved_at, registration.created_at),
                 COALESCE(
                   latest_opportunity.last_progress_at,
                   COALESCE(registration.approved_at, registration.created_at)
                 )
               ) AS last_progress_at
          FROM crm.registrations registration
          JOIN crm.customers customer ON customer.id = registration.customer_id
          LEFT JOIN channel.partners partner ON partner.id = registration.partner_id
          LEFT JOIN LATERAL (
            SELECT MAX(opportunity.last_progress_at) AS last_progress_at
              FROM 商机进展 opportunity
             WHERE opportunity.customer_id = registration.customer_id
          ) latest_opportunity ON true
         WHERE registration.status_code IN ('approved', 'converted')
           AND registration.deleted_at IS NULL
           AND customer.deleted_at IS NULL
      ),
      超期明细 AS (
        SELECT 'opportunity'::text AS aggregate_type, opportunity.id AS aggregate_id,
               opportunity.opportunity_no AS business_no, customer.customer_name,
               COALESCE(owner.display_name, owner.username, '未指派') AS owner_name,
               COALESCE(partner.partner_name, '—') AS partner_name,
               COALESCE(region.region_name, '—') AS region_name,
               opportunity.last_progress_at,
               ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date
                 - (opportunity.last_progress_at AT TIME ZONE 'Asia/Shanghai')::date) AS inactive_days
          FROM 商机进展 opportunity
          JOIN 会话用户 su ON true
          JOIN crm.customers customer ON customer.id = opportunity.customer_id
          LEFT JOIN iam.users owner ON owner.id = opportunity.owner_user_id
          LEFT JOIN channel.partners partner ON partner.id = opportunity.partner_id
          LEFT JOIN org.regions region ON region.id = opportunity.region_id
         WHERE opportunity.status_code = 'active'
           AND (
             opportunity.owner_user_id = su.id
             OR opportunity.partner_id IN (SELECT partner_id FROM 渠道管理员范围)
             OR opportunity.region_id IN (SELECT region_id FROM 区管区域范围)
           )
        UNION ALL
        SELECT 'registration', registration.id, registration.registration_no, customer.customer_name,
               COALESCE(owner.display_name, owner.username, '未指派'),
               COALESCE(partner.partner_name, '—'),
               COALESCE(region.region_name, '—'),
               registration.last_progress_at,
               ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date
                 - (registration.last_progress_at AT TIME ZONE 'Asia/Shanghai')::date)
          FROM 客户进展 registration
          JOIN 会话用户 su ON true
          JOIN crm.customers customer ON customer.id = registration.customer_id
          LEFT JOIN iam.users owner ON owner.id = registration.owner_user_id
          LEFT JOIN channel.partners partner ON partner.id = registration.partner_id
          LEFT JOIN org.regions region ON region.id = registration.region_id
         WHERE (
           registration.owner_user_id = su.id
           OR registration.partner_id IN (SELECT partner_id FROM 渠道管理员范围)
           OR registration.region_id IN (SELECT region_id FROM 区管区域范围)
         )
      ),
      超期结果 AS (
        SELECT *,
               COUNT(*) OVER() AS total,
               COUNT(*) FILTER (WHERE aggregate_type = 'registration') OVER() AS registration_count,
               COUNT(*) FILTER (WHERE aggregate_type = 'opportunity') OVER() AS opportunity_count
          FROM 超期明细
         WHERE inactive_days > 30
      )
      SELECT aggregate_type, aggregate_id::text, COALESCE(business_no, '') AS business_no,
             COALESCE(customer_name, '') AS customer_name,
             COALESCE(owner_name, '未指派') AS owner_name,
             COALESCE(partner_name, '—') AS partner_name,
             COALESCE(region_name, '—') AS region_name,
             to_char(last_progress_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS last_progress_date,
             inactive_days, total, registration_count, opportunity_count
        FROM 超期结果
       ORDER BY inactive_days DESC, last_progress_at ASC, aggregate_id
       LIMIT $2
      `,
      [用户编号, 条数],
    );
    const first = result.rows[0];
    return {
      total: Number(first?.total ?? 0),
      registrationCount: Number(first?.registration_count ?? 0),
      opportunityCount: Number(first?.opportunity_count ?? 0),
      items: result.rows.map(转换超30天未跟进),
    };
  }

  public async 标记已读(用户: 消息当前用户, 通知编号: string): Promise<{ updated: boolean }> {
    const 用户编号 = await this.查询有效用户编号(用户);
    await this.必须属于当前用户(用户编号, 通知编号);
    const result = await this.pool.query(
      `
      UPDATE message.notifications
      SET status_code = CASE WHEN status_code = 'unread' THEN 'read' ELSE status_code END,
          read_at = CASE WHEN status_code = 'unread' THEN now() ELSE read_at END,
          updated_at = now()
      WHERE id = $1::uuid AND recipient_user_id = $2::uuid
      `,
      [通知编号, 用户编号],
    );
    return { updated: result.rowCount === 1 };
  }

  public async 标记全部已读(用户: 消息当前用户): Promise<{ updatedCount: number }> {
    const 用户编号 = await this.查询有效用户编号(用户);
    const result = await this.pool.query(
      `
      UPDATE message.notifications
      SET status_code = 'read', read_at = now(), updated_at = now()
      WHERE recipient_user_id = $1::uuid AND status_code = 'unread'
      `,
      [用户编号],
    );
    return { updatedCount: result.rowCount || 0 };
  }

  public async 归档通知(用户: 消息当前用户, 通知编号: string): Promise<{ updated: boolean }> {
    const 用户编号 = await this.查询有效用户编号(用户);
    await this.必须属于当前用户(用户编号, 通知编号);
    const result = await this.pool.query(
      `
      UPDATE message.notifications
      SET status_code = 'archived', archived_at = COALESCE(archived_at, now()), updated_at = now()
      WHERE id = $1::uuid AND recipient_user_id = $2::uuid
      `,
      [通知编号, 用户编号],
    );
    return { updated: result.rowCount === 1 };
  }

  public async 查询偏好(用户: 消息当前用户): Promise<消息个人偏好> {
    const 用户编号 = await this.查询有效用户编号(用户);
    const result = await this.pool.query<偏好行>(
      `
      INSERT INTO message.user_preferences (user_id)
      VALUES ($1::uuid)
      ON CONFLICT (user_id) DO UPDATE SET updated_at = message.user_preferences.updated_at
      RETURNING in_app_enabled, wecom_enabled, sms_enabled, email_enabled,
                category_preferences,
                to_char(do_not_disturb_start, 'HH24:MI') AS do_not_disturb_start,
                to_char(do_not_disturb_end, 'HH24:MI') AS do_not_disturb_end
      `,
      [用户编号],
    );
    return 转换偏好(result.rows[0]);
  }

  public async 更新偏好(用户: 消息当前用户, 输入: 消息偏好更新): Promise<消息个人偏好> {
    校验偏好更新(输入);
    const 用户编号 = await this.查询有效用户编号(用户);
    const 当前 = await this.查询偏好(用户);
    const 下一项 = {
      inAppEnabled: 输入.inAppEnabled ?? 当前.inAppEnabled,
      wecomEnabled: 输入.wecomEnabled ?? 当前.wecomEnabled,
      smsEnabled: 输入.smsEnabled ?? 当前.smsEnabled,
      emailEnabled: 输入.emailEnabled ?? 当前.emailEnabled,
      doNotDisturbStart: 输入.doNotDisturbStart ?? 当前.doNotDisturbStart,
      doNotDisturbEnd: 输入.doNotDisturbEnd ?? 当前.doNotDisturbEnd,
      categoryPreferences: {
        ...当前.categoryPreferences,
        ...(输入.categoryPreferences || {}),
      },
    };
    const result = await this.pool.query<偏好行>(
      `
      UPDATE message.user_preferences
      SET in_app_enabled = $2, wecom_enabled = $3, sms_enabled = $4, email_enabled = $5,
          do_not_disturb_start = $6::time, do_not_disturb_end = $7::time,
          category_preferences = $8::jsonb, updated_at = now()
      WHERE user_id = $1::uuid
      RETURNING in_app_enabled, wecom_enabled, sms_enabled, email_enabled,
                category_preferences,
                to_char(do_not_disturb_start, 'HH24:MI') AS do_not_disturb_start,
                to_char(do_not_disturb_end, 'HH24:MI') AS do_not_disturb_end
      `,
      [
        用户编号,
        下一项.inAppEnabled,
        下一项.wecomEnabled,
        下一项.smsEnabled,
        下一项.emailEnabled,
        下一项.doNotDisturbStart,
        下一项.doNotDisturbEnd,
        JSON.stringify(下一项.categoryPreferences),
      ],
    );
    return 转换偏好(result.rows[0]);
  }

  private async 查询有效用户编号(用户: 消息当前用户): Promise<string> {
    const result = await this.pool.query<{ id: string }>(
      `
      SELECT id::text
      FROM iam.users
      WHERE lower(username) = lower($1) AND status_code = 'active'
      LIMIT 1
      `,
      [用户.username],
    );
    if (!result.rows[0]?.id) {
      throw new 应用错误(
        "V3_MESSAGE_SESSION_SUBJECT_INVALID",
        "当前登录账号不可使用消息服务。",
        403,
      );
    }
    return result.rows[0].id;
  }

  private async 必须属于当前用户(用户编号: string, 通知编号: string): Promise<void> {
    if (!是UUID(通知编号))
      throw new 应用错误("V3_MESSAGE_NOTIFICATION_NOT_FOUND", "通知不存在。", 404);
    const result = await this.pool.query(
      "SELECT 1 FROM message.notifications WHERE id = $1::uuid AND recipient_user_id = $2::uuid LIMIT 1",
      [通知编号, 用户编号],
    );
    if (result.rowCount !== 1) {
      throw new 应用错误("V3_MESSAGE_NOTIFICATION_NOT_FOUND", "通知不存在。", 404);
    }
  }
}

function 转换通知(row: 通知行): 消息通知摘要 {
  return {
    id: row.id,
    eventCode: row.event_code,
    categoryCode: row.category_code,
    priorityCode: row.priority_code,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    targetAction: row.target_action,
    title: row.title,
    body: row.body,
    statusCode: row.status_code,
    createdAt: row.created_at.toISOString(),
    readAt: row.read_at?.toISOString() || null,
    archivedAt: row.archived_at?.toISOString() || null,
    expiresAt: row.expires_at?.toISOString() || null,
  };
}

function 转换超30天未跟进(row: 超30天未跟进行): 超30天未跟进项 {
  return {
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    businessNo: row.business_no || "",
    customerName: row.customer_name || "",
    ownerName: row.owner_name || "未指派",
    partnerName: row.partner_name || "—",
    regionName: row.region_name || "—",
    lastProgressDate: row.last_progress_date,
    inactiveDays: Number(row.inactive_days || 0),
  };
}

function 转换偏好(row: 偏好行 | undefined): 消息个人偏好 {
  if (!row) throw new 应用错误("V3_MESSAGE_PREFERENCE_UNAVAILABLE", "消息偏好读取失败。", 500);
  return {
    inAppEnabled: row.in_app_enabled,
    wecomEnabled: row.wecom_enabled,
    smsEnabled: row.sms_enabled,
    emailEnabled: row.email_enabled,
    doNotDisturbStart: row.do_not_disturb_start,
    doNotDisturbEnd: row.do_not_disturb_end,
    categoryPreferences: row.category_preferences || {},
  };
}

function 校验通知查询(查询: 消息通知查询): void {
  if (查询.category && !允许分类.has(查询.category)) {
    throw new 应用错误("V3_MESSAGE_CATEGORY_INVALID", "通知分类无效。", 400);
  }
  if (查询.status && !允许状态.has(查询.status)) {
    throw new 应用错误("V3_MESSAGE_STATUS_INVALID", "通知状态无效。", 400);
  }
  if (查询.keyword && 查询.keyword.length > 120) {
    throw new 应用错误("V3_MESSAGE_KEYWORD_TOO_LONG", "检索关键词不能超过 120 个字符。", 400);
  }
}

function 校验偏好更新(输入: 消息偏好更新): void {
  if (输入.doNotDisturbStart && !时间格式.test(输入.doNotDisturbStart)) {
    throw new 应用错误("V3_MESSAGE_PREFERENCE_INVALID", "免打扰开始时间必须为 HH:mm。", 400);
  }
  if (输入.doNotDisturbEnd && !时间格式.test(输入.doNotDisturbEnd)) {
    throw new 应用错误("V3_MESSAGE_PREFERENCE_INVALID", "免打扰结束时间必须为 HH:mm。", 400);
  }
  for (const [分类, 偏好] of Object.entries(输入.categoryPreferences || {})) {
    if (!允许分类.has(分类)) {
      throw new 应用错误("V3_MESSAGE_PREFERENCE_INVALID", "消息分类偏好包含未知分类。", 400);
    }
    if (!偏好 || typeof 偏好 !== "object") {
      throw new 应用错误("V3_MESSAGE_PREFERENCE_INVALID", "消息分类偏好格式无效。", 400);
    }
    for (const 渠道 of ["inAppEnabled", "wecomEnabled", "smsEnabled", "emailEnabled"]) {
      if (typeof (偏好 as unknown as Record<string, unknown>)[渠道] !== "boolean") {
        throw new 应用错误("V3_MESSAGE_PREFERENCE_INVALID", "消息分类渠道开关必须为布尔值。", 400);
      }
    }
  }
}

function 解析游标(value: string | undefined): 游标 | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as 游标;
    if (!parsed.createdAt || !是UUID(parsed.id) || Number.isNaN(Date.parse(parsed.createdAt)))
      throw new Error();
    return parsed;
  } catch {
    throw new 应用错误("V3_MESSAGE_CURSOR_INVALID", "通知游标无效。", 400);
  }
}

function 编码游标(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString(
    "base64url",
  );
}

function 是UUID(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
