import type { Pool, PoolClient } from "pg";

export type 内部Crm同步实体类型 = "customer" | "opportunity";

export interface 内部Crm目录用户 {
  internalCrmUserId: string;
  displayName: string;
  email: string;
  departmentId: string;
  departmentName: string;
  statusCode: string;
  usable: boolean;
  syncedAt: string;
}

export interface 内部Crm目录状态 {
  total: number;
  usable: number;
  syncedAt: string | null;
  lastAttemptAt: string | null;
  requestedAt: string | null;
  syncError: string;
  stale: boolean;
}

export interface 写入内部Crm同步记录参数 {
  entityType: 内部Crm同步实体类型;
  sourceId: string;
  sourceNo?: string | null;
  sourceName?: string | null;
  parentSourceId?: string | null;
  regionManagerUserId?: string | null;
}

/**
 * 在业务审批事务内写入内部 CRM 同步事实。
 * 同一业务对象只保留一条记录；重复审批、并发提交不会重复创建内部客户或商机。
 */
export async function 写入内部Crm同步记录(
  client: PoolClient,
  参数: 写入内部Crm同步记录参数,
): Promise<void> {
  await client.query(
    `
    INSERT INTO integration.internal_crm_sync_records (
      entity_type, source_id, source_no, source_name, parent_source_id,
      region_manager_user_id, status_code, next_retry_at
    )
    VALUES ($1, $2::uuid, $3, $4, $5::uuid, $6::uuid, 'pending', now())
    ON CONFLICT (entity_type, source_id) DO UPDATE
    SET source_no = COALESCE(
          integration.internal_crm_sync_records.source_no,
          EXCLUDED.source_no
        ),
        source_name = COALESCE(
          integration.internal_crm_sync_records.source_name,
          EXCLUDED.source_name
        ),
        parent_source_id = COALESCE(
          integration.internal_crm_sync_records.parent_source_id,
          EXCLUDED.parent_source_id
        ),
        region_manager_user_id = COALESCE(
          integration.internal_crm_sync_records.region_manager_user_id,
          EXCLUDED.region_manager_user_id
        ),
        updated_at = now()
    WHERE integration.internal_crm_sync_records.status_code IN ('pending', 'failed', 'manual')
    `,
    [
      参数.entityType,
      参数.sourceId,
      参数.sourceNo || null,
      参数.sourceName || null,
      参数.parentSourceId || null,
      参数.regionManagerUserId || null,
    ],
  );
}

export async function 确保客户内部Crm同步记录(
  client: PoolClient,
  参数: {
    customerId: string;
    sourceNo?: string | null;
    sourceName?: string | null;
    regionManagerUserId?: string | null;
  },
): Promise<void> {
  await 写入内部Crm同步记录(client, {
    entityType: "customer",
    sourceId: 参数.customerId,
    sourceNo: 参数.sourceNo ?? null,
    sourceName: 参数.sourceName ?? null,
    regionManagerUserId: 参数.regionManagerUserId ?? null,
  });
}

export async function 写入商机内部Crm同步记录(
  client: PoolClient,
  参数: {
    opportunityId: string;
    customerId: string;
    sourceNo?: string | null;
    sourceName?: string | null;
    regionManagerUserId?: string | null;
  },
): Promise<void> {
  await 写入内部Crm同步记录(client, {
    entityType: "opportunity",
    sourceId: 参数.opportunityId,
    sourceNo: 参数.sourceNo ?? null,
    sourceName: 参数.sourceName ?? null,
    parentSourceId: 参数.customerId,
    regionManagerUserId: 参数.regionManagerUserId ?? null,
  });
}

export interface 内部Crm同步记录列表参数 {
  entityType?: 内部Crm同步实体类型 | "";
  statusCode?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export async function 查询内部Crm同步记录列表(
  pool: Pool,
  参数: 内部Crm同步记录列表参数 = {},
): Promise<{
  数据: Array<Record<string, unknown>>;
  分页: { 页码: number; 每页: number; 总数: number };
}> {
  const 页码 = Math.max(1, Number(参数.page || 1));
  const 每页 = Math.min(100, Math.max(1, Number(参数.pageSize || 20)));
  const 条件: string[] = ["1 = 1"];
  const 值: unknown[] = [];
  if (参数.entityType) {
    值.push(参数.entityType);
    条件.push(`r.entity_type = $${值.length}`);
  }
  if (参数.statusCode) {
    值.push(参数.statusCode);
    条件.push(`r.status_code = $${值.length}`);
  }
  if (参数.keyword?.trim()) {
    值.push(`%${参数.keyword.trim()}%`);
    条件.push(
      `(COALESCE(r.source_name, '') ILIKE $${值.length}
        OR COALESCE(r.source_no, '') ILIKE $${值.length}
        OR COALESCE(r.external_id, '') ILIKE $${值.length}
        OR COALESCE(r.external_no, '') ILIKE $${值.length})`,
    );
  }
  const where = 条件.join(" AND ");
  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM integration.internal_crm_sync_records r WHERE ${where}`,
    值,
  );
  const result = await pool.query<{
    id: string;
    entity_type: 内部Crm同步实体类型;
    source_id: string;
    source_no: string | null;
    source_name: string | null;
    parent_source_id: string | null;
    region_manager_user_id: string | null;
    region_manager_name: string | null;
    internal_crm_user_id: string | null;
    status_code: string;
    external_id: string | null;
    external_no: string | null;
    external_state: string | null;
    external_state_checked_at: Date | null;
    defaults_json: Record<string, unknown>;
    attempt_count: number;
    last_attempt_at: Date | null;
    succeeded_at: Date | null;
    next_retry_at: Date | null;
    last_error: string | null;
    attempts_json: Array<Record<string, unknown>> | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `
    SELECT r.id::text AS id, r.entity_type, r.source_id::text AS source_id,
      r.source_no, r.source_name, r.parent_source_id::text AS parent_source_id,
      r.region_manager_user_id::text AS region_manager_user_id,
      manager.display_name AS region_manager_name,
      r.internal_crm_user_id, r.status_code, r.external_id, r.external_no,
      r.external_state, r.external_state_checked_at, r.defaults_json,
      r.attempt_count, r.last_attempt_at, r.succeeded_at, r.next_retry_at,
      r.last_error, COALESCE(attempt_history.attempts, '[]'::jsonb) AS attempts_json,
      r.created_at, r.updated_at
    FROM integration.internal_crm_sync_records r
    LEFT JOIN iam.users manager ON manager.id = r.region_manager_user_id
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'attemptNo', recent.attempt_no,
            'requestId', recent.request_id,
            'statusCode', recent.status_code,
            'httpStatus', recent.http_status,
            'durationMs', recent.duration_ms,
            'errorSummary', COALESCE(recent.error_summary, ''),
            'responseSummary', COALESCE(recent.response_summary, ''),
            'startedAt', recent.started_at,
            'finishedAt', recent.finished_at
          )
          ORDER BY recent.attempt_no DESC
        ),
        '[]'::jsonb
      ) AS attempts
      FROM (
        SELECT attempt_no, request_id, status_code, http_status, duration_ms,
          error_summary, response_summary, started_at, finished_at
        FROM integration.internal_crm_sync_attempts
        WHERE sync_record_id = r.id
        ORDER BY attempt_no DESC
        LIMIT 5
      ) recent
    ) attempt_history ON true
    WHERE ${where}
    ORDER BY r.updated_at DESC, r.id ASC
    LIMIT $${值.length + 1} OFFSET $${值.length + 2}
    `,
    [...值, 每页, (页码 - 1) * 每页],
  );
  return {
    数据: result.rows.map((row) => ({
      id: row.id,
      entityType: row.entity_type,
      sourceId: row.source_id,
      sourceNo: row.source_no || "",
      sourceName: row.source_name || "",
      parentSourceId: row.parent_source_id || "",
      regionManagerUserId: row.region_manager_user_id || "",
      regionManagerName: row.region_manager_name || "",
      internalCrmUserId: row.internal_crm_user_id || "",
      statusCode: row.status_code,
      externalId: row.external_id || "",
      externalNo: row.external_no || "",
      externalState: row.external_state || "",
      externalStateCheckedAt: row.external_state_checked_at?.toISOString() || null,
      defaults: row.defaults_json || {},
      attemptCount: Number(row.attempt_count || 0),
      lastAttemptAt: row.last_attempt_at?.toISOString() || null,
      succeededAt: row.succeeded_at?.toISOString() || null,
      nextRetryAt: row.next_retry_at?.toISOString() || null,
      lastError: row.last_error || "",
      尝试: (row.attempts_json || []).map((attempt) => ({
        attemptNo: Number(attempt.attemptNo || 0),
        requestId: String(attempt.requestId || ""),
        statusCode: String(attempt.statusCode || ""),
        httpStatus: attempt.httpStatus === null ? null : Number(attempt.httpStatus),
        durationMs: attempt.durationMs === null ? null : Number(attempt.durationMs),
        errorSummary: String(attempt.errorSummary || ""),
        responseSummary: String(attempt.responseSummary || ""),
        startedAt: attempt.startedAt ? new Date(String(attempt.startedAt)).toISOString() : null,
        finishedAt: attempt.finishedAt ? new Date(String(attempt.finishedAt)).toISOString() : null,
      })),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    })),
    分页: {
      页码,
      每页,
      总数: Number(countResult.rows[0]?.count || 0),
    },
  };
}

/** 超管可把失败或待人工记录重新放回待处理队列；不修改已成功的同步结果。 */
export async function 重试内部Crm同步记录(pool: Pool, id: string): Promise<boolean> {
  const result = await pool.query(
    `
    UPDATE integration.internal_crm_sync_records
    SET status_code = 'pending', next_retry_at = now(), locked_until = NULL,
        last_error = NULL, updated_at = now()
    WHERE id::text = $1 AND status_code IN ('failed', 'manual')
    RETURNING id
    `,
    [id],
  );
  return Boolean(result.rows[0]);
}

export async function 查询内部Crm区管映射列表(pool: Pool): Promise<Array<Record<string, unknown>>> {
  const result = await pool.query<{
    user_id: string;
    username: string;
    display_name: string | null;
    email: string | null;
    region_name: string | null;
    internal_crm_user_id: string | null;
    internal_crm_username: string | null;
    internal_crm_department_id: string | null;
    status_code: string | null;
  }>(
    `
    SELECT u.id::text AS user_id, u.username::text AS username, u.display_name,
      u.email::text AS email, reg.region_name,
      mapping.internal_crm_user_id, mapping.internal_crm_username,
      mapping.internal_crm_department_id, mapping.status_code
    FROM iam.users u
    JOIN iam.user_roles ur ON ur.user_id = u.id
    JOIN iam.roles role ON role.id = ur.role_id AND role.status_code = 'active'
    LEFT JOIN org.regions reg ON reg.id = u.region_id
    LEFT JOIN integration.internal_crm_user_mappings mapping ON mapping.user_id = u.id
    WHERE role.role_code = 'region_manager' AND u.status_code = 'active'
      AND NOT EXISTS (
        SELECT 1
        FROM iam.user_roles super_user_role
        JOIN iam.roles super_role
          ON super_role.id = super_user_role.role_id
         AND super_role.status_code = 'active'
         AND super_role.role_code = 'superadmin'
        WHERE super_user_role.user_id = u.id
      )
    ORDER BY reg.region_name NULLS LAST, u.display_name NULLS LAST, u.username
    `,
  );
  return result.rows.map((row) => ({
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name || row.username,
    email: row.email || "",
    regionName: row.region_name || "",
    internalCrmUserId: row.internal_crm_user_id || "",
    internalCrmUsername: row.internal_crm_username || "",
    internalCrmDepartmentId: row.internal_crm_department_id || "",
    statusCode: row.status_code || "unmapped",
  }));
}

export async function 保存内部Crm区管映射(
  pool: Pool,
  参数: {
    userId: string;
    internalCrmUserId: string;
    internalCrmUsername?: string;
    internalCrmDepartmentId?: string;
    statusCode?: "active" | "disabled";
  },
): Promise<void> {
  const 内部用户编号 = String(参数.internalCrmUserId || "").trim();
  if (!内部用户编号) {
    throw new Error("内部 CRM 用户编号不能为空。");
  }
  await pool.query(
    `
    INSERT INTO integration.internal_crm_user_mappings (
      user_id, internal_crm_user_id, internal_crm_username,
      internal_crm_department_id, status_code
    )
    VALUES ($1::uuid, $2, NULLIF($3, ''), NULLIF($4, ''), $5)
    ON CONFLICT (user_id) DO UPDATE
    SET internal_crm_user_id = EXCLUDED.internal_crm_user_id,
        internal_crm_username = EXCLUDED.internal_crm_username,
        internal_crm_department_id = EXCLUDED.internal_crm_department_id,
        status_code = EXCLUDED.status_code,
        updated_at = now()
    `,
    [
      参数.userId,
      内部用户编号,
      String(参数.internalCrmUsername || "").trim(),
      String(参数.internalCrmDepartmentId || "").trim(),
      参数.statusCode || "active",
    ],
  );
}

export interface 内部Crm同步运行状态 {
  paused: boolean;
  pauseReason: string;
  updatedAt: string | null;
  updatedByUserId: string;
  updatedByName: string;
}

export async function 读取内部Crm同步运行状态(pool: Pool): Promise<内部Crm同步运行状态> {
  const result = await pool.query<{
    paused: boolean;
    pause_reason: string | null;
    updated_at: Date;
    updated_by_user_id: string | null;
    updated_by_name: string | null;
  }>(
    `
    SELECT s.paused, s.pause_reason, s.updated_at,
      s.updated_by_user_id::text AS updated_by_user_id,
      u.display_name AS updated_by_name
    FROM integration.internal_crm_sync_settings s
    LEFT JOIN iam.users u ON u.id = s.updated_by_user_id
    WHERE s.id = 'default'
    LIMIT 1
    `,
  );
  const row = result.rows[0];
  return {
    paused: Boolean(row?.paused),
    pauseReason: row?.pause_reason || "",
    updatedAt: row?.updated_at?.toISOString() || null,
    updatedByUserId: row?.updated_by_user_id || "",
    updatedByName: row?.updated_by_name || "",
  };
}

export async function 更新内部Crm同步暂停状态(
  pool: Pool,
  参数: {
    paused: boolean;
    reason?: string;
    userId?: string | null;
  },
): Promise<void> {
  await pool.query(
    `
    INSERT INTO integration.internal_crm_sync_settings (
      id, paused, pause_reason, updated_by_user_id, updated_at
    )
    VALUES ('default', $1, NULLIF($2, ''), $3::uuid, now())
    ON CONFLICT (id) DO UPDATE
    SET paused = EXCLUDED.paused,
        pause_reason = EXCLUDED.pause_reason,
        updated_by_user_id = EXCLUDED.updated_by_user_id,
        updated_at = now()
    `,
    [参数.paused, String(参数.reason || "").trim(), 参数.userId || null],
  );
}

export async function 读取内部Crm目录状态(pool: Pool): Promise<内部Crm目录状态> {
  try {
    const result = await pool.query<{
      directory_synced_at: Date | null;
      directory_last_attempt_at: Date | null;
      directory_sync_requested_at: Date | null;
      directory_sync_error: string | null;
      total: string;
      usable: string;
    }>(
      `
      SELECT s.directory_synced_at, s.directory_last_attempt_at,
        s.directory_sync_requested_at, s.directory_sync_error,
        (SELECT COUNT(*)::text FROM integration.internal_crm_directory_users) AS total,
        (SELECT COUNT(*)::text FROM integration.internal_crm_directory_users WHERE usable) AS usable
      FROM integration.internal_crm_sync_settings s
      WHERE s.id = 'default'
      LIMIT 1
      `,
    );
    const row = result.rows[0];
    const syncedAt = row?.directory_synced_at?.toISOString() || null;
    return {
      total: Number(row?.total || 0),
      usable: Number(row?.usable || 0),
      syncedAt,
      lastAttemptAt: row?.directory_last_attempt_at?.toISOString() || null,
      requestedAt: row?.directory_sync_requested_at?.toISOString() || null,
      syncError: row?.directory_sync_error || "",
      stale: !syncedAt || Date.now() - Date.parse(syncedAt) > 24 * 60 * 60 * 1000,
    };
  } catch (错误) {
    if (是缺少目录结构错误(错误)) return 空内部Crm目录状态();
    throw 错误;
  }
}

export async function 请求内部Crm目录同步(pool: Pool): Promise<void> {
  await pool.query(
    `
    INSERT INTO integration.internal_crm_sync_settings (
      id, directory_sync_requested_at, directory_sync_error
    )
    VALUES ('default', now(), NULL)
    ON CONFLICT (id) DO UPDATE
    SET directory_sync_requested_at = now(),
        directory_sync_error = NULL
    `,
  );
}

export async function 查询内部Crm目录用户(
  pool: Pool,
  参数: { keyword?: string; page?: number; pageSize?: number } = {},
): Promise<{
  数据: 内部Crm目录用户[];
  分页: { 页码: number; 每页: number; 总数: number };
}> {
  const 页码 = Math.max(1, Number(参数.page || 1));
  const 每页 = Math.min(100, Math.max(1, Number(参数.pageSize || 20)));
  const 条件: string[] = ["1 = 1"];
  const 值: unknown[] = [];
  if (参数.keyword?.trim()) {
    值.push(`%${参数.keyword.trim()}%`);
    条件.push(
      `(d.display_name ILIKE $${值.length}
        OR COALESCE(d.email, '') ILIKE $${值.length}
        OR d.internal_crm_user_id ILIKE $${值.length}
        OR COALESCE(d.department_name, '') ILIKE $${值.length})`,
    );
  }
  const where = 条件.join(" AND ");
  try {
    const countResult = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM integration.internal_crm_directory_users d WHERE ${where}`,
      值,
    );
    const result = await pool.query<内部Crm目录用户数据库行>(
      `
      SELECT d.internal_crm_user_id, d.display_name, d.email, d.department_id,
        d.department_name, d.status_code, d.usable, d.synced_at
      FROM integration.internal_crm_directory_users d
      WHERE ${where}
      ORDER BY d.usable DESC, d.display_name NULLS LAST, d.internal_crm_user_id
      LIMIT $${值.length + 1} OFFSET $${值.length + 2}
      `,
      [...值, 每页, (页码 - 1) * 每页],
    );
    return {
      数据: result.rows.map(映射内部Crm目录用户),
      分页: { 页码, 每页, 总数: Number(countResult.rows[0]?.count || 0) },
    };
  } catch (错误) {
    if (是缺少目录结构错误(错误)) {
      return { 数据: [], 分页: { 页码, 每页, 总数: 0 } };
    }
    throw 错误;
  }
}

export async function 查询内部Crm目录相关用户(
  pool: Pool,
  参数: { internalCrmUserIds?: string[]; displayNames?: string[]; emails?: string[] },
): Promise<内部Crm目录用户[]> {
  const 用户编号列表 = 去重文本(参数.internalCrmUserIds || []);
  const 姓名列表 = 去重文本(参数.displayNames || []);
  const 邮箱列表 = 去重文本(参数.emails || []).map((邮箱) => 邮箱.toLowerCase());
  if (!用户编号列表.length && !姓名列表.length && !邮箱列表.length) return [];
  try {
    const result = await pool.query<内部Crm目录用户数据库行>(
      `
      SELECT d.internal_crm_user_id, d.display_name, d.email, d.department_id,
        d.department_name, d.status_code, d.usable, d.synced_at
      FROM integration.internal_crm_directory_users d
      WHERE d.internal_crm_user_id = ANY($1::text[])
         OR d.display_name = ANY($2::text[])
         OR lower(COALESCE(d.email, '')) = ANY($3::text[])
      ORDER BY d.usable DESC, d.display_name NULLS LAST, d.internal_crm_user_id
      `,
      [用户编号列表, 姓名列表, 邮箱列表],
    );
    return result.rows.map(映射内部Crm目录用户);
  } catch (错误) {
    if (是缺少目录结构错误(错误)) return [];
    throw 错误;
  }
}

interface 内部Crm目录用户数据库行 {
  internal_crm_user_id: string;
  display_name: string;
  email: string | null;
  department_id: string | null;
  department_name: string | null;
  status_code: string | null;
  usable: boolean;
  synced_at: Date;
}

function 映射内部Crm目录用户(row: 内部Crm目录用户数据库行): 内部Crm目录用户 {
  return {
    internalCrmUserId: row.internal_crm_user_id,
    displayName: row.display_name,
    email: row.email || "",
    departmentId: row.department_id || "",
    departmentName: row.department_name || "",
    statusCode: row.status_code || "",
    usable: Boolean(row.usable),
    syncedAt: row.synced_at.toISOString(),
  };
}

function 空内部Crm目录状态(): 内部Crm目录状态 {
  return {
    total: 0,
    usable: 0,
    syncedAt: null,
    lastAttemptAt: null,
    requestedAt: null,
    syncError: "",
    stale: true,
  };
}

function 是缺少目录结构错误(错误: unknown): boolean {
  const 数据库错误码 = (错误 as { code?: string } | null)?.code;
  return 数据库错误码 === "42P01" || 数据库错误码 === "42703";
}

function 去重文本(值列表: string[]): string[] {
  return Array.from(new Set(值列表.map((值) => String(值 || "").trim()).filter(Boolean)));
}
