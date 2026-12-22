import crypto from "node:crypto";
import { pinyin } from "pinyin-pro";

import { 应用错误 } from "@lianruan/shared";
import { Pool, type PoolClient } from "pg";

import { 规范化联系电话 } from "./phone-normalization.js";
import { 创建密码散列 } from "./auth-routes.js";
import {
  等级列表,
  方向列表,
  读取认证族,
  模板名称,
  模板编码,
} from "./certification-catalog.js";
import { 解析认证体系工作簿, type 体系表证书行 } from "./certification-workbook.js";
import {
  type 企业微信映射导入文件,
  type 企业微信映射导入用户,
  type 企业微信映射导入预览,
  type 企业微信有效身份,
  构建企业微信映射导入预览,
} from "./wecom-identity-import.js";

export interface 组织操作人 {
  username: string;
  requestId: string;
  role?: string;
}
export interface 外部身份映射查询参数 {
  keyword?: string;
  regionId?: string;
  roleCode?: string;
  provider: "all" | "eteams" | "wecom";
  mappingStatus: "all" | "complete" | "eteams_missing" | "wecom_missing" | "abnormal";
  includeInactive: boolean;
  page: number;
  pageSize: number;
}
export interface 组织幂等参数 {
  作用域: string;
  幂等键: string;
  请求哈希: string;
}
export interface 组织导入预览行 {
  row: number;
  status: "valid" | "error";
  data: Record<string, unknown>;
  errors: string[];
}

export interface 认证体系预览行 extends 体系表证书行 {
  partnerId: string;
  matchedPartnerName: string;
  userId: string;
  matchedMemberName: string;
  templateId: string;
  templateCode: string;
  templateName: string;
  plannedUsername: string;
  action: "新增" | "更新" | "新建账号" | "跳过";
  errors: string[];
}

export interface 认证体系预览 {
  total: number;
  matched: number;
  willCreate: number;
  willUpdate: number;
  willCreateAccounts: number;
  skippedNoPartner: number;
  skippedNoMember: number;
  skippedOther: number;
  sheetCount: number;
  skippedSheets: string[];
  plannedAccounts: Array<{ displayName: string; username: string; partnerName: string }>;
  rows: 认证体系预览行[];
}

export interface 认证体系导入结果 {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: Array<{ rowIndex: number; sheetName: string; name: string; message: string }>;
  createdAccounts: Array<{
    displayName: string;
    username: string;
    partnerName: string;
    initialPassword: string;
  }>;
}
export interface 组织导入预览 {
  batchId: string;
  taskId: string;
  rows: 组织导入预览行[];
  totalCount: number;
  validCount: number;
  errorCount: number;
  errorReportUrl: string;
}
export interface 组织导入任务 {
  id: string;
  type: string;
  status: string;
  batchId: string;
  totalCount: number;
  validCount: number;
  errorCount: number;
  importedCount: number;
  rows: 组织导入预览行[];
  errorReportUrl: string;
  createdAt: string;
  finishedAt: string | null;
}

/** 执行组织导入前统一抛出逐行校验结果，禁止先删除现有组织再依赖外键回滚。 */
function 抛出组织导入校验错误(预览行: 组织导入预览行[]): void {
  const 失败行 = 预览行.filter((row) => row.status === "error");
  if (!失败行.length) return;
  throw new 应用错误(
    "ORG_IMPORT_VALIDATION_FAILED",
    `导入数据校验失败：${失败行.map((row) => `第 ${row.row} 行 ${row.errors.join("；")}`).join("；")}`,
    400,
    { rows: 失败行 },
  );
}

export interface 组织数据服务 {
  查询组织树(): Promise<unknown>;
  查询渠道组织树(): Promise<unknown>;
  查询渠道成员档案(id: string, actor: 组织操作人): Promise<unknown>;
  保存渠道成员档案(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询区域列表(): Promise<unknown>;
  新建区域(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新区域(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  预览部门导入(input: Record<string, unknown>, actor: 组织操作人): Promise<组织导入预览>;
  导入部门(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  导出部门(): Promise<unknown>;
  预览成员导入(input: Record<string, unknown>, actor: 组织操作人): Promise<组织导入预览>;
  导入成员(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  导出成员(): Promise<unknown>;
  查询组织导入任务(id: string): Promise<组织导入任务 | null>;
  生成组织导入错误报告(id: string): Promise<Buffer | null>;
  查询组织详情(id: string): Promise<unknown>;
  新建组织(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新组织(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新组织状态(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询岗位(orgUnitId?: string): Promise<unknown>;
  新建岗位(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新岗位(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新岗位状态(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询任职(orgUnitId?: string): Promise<unknown>;
  新建任职(userId: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新任职(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  结束任职(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询负责人关系(subordinateAssignmentId?: string): Promise<unknown>;
  新建负责人关系(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新负责人关系(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  结束负责人关系(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询业务角色(): Promise<unknown>;
  新建业务角色(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新业务角色(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新业务角色状态(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询成员业务角色(筛选?: {
    businessRoleId?: string;
    staffAssignmentId?: string;
    partnerMemberId?: string;
  }): Promise<unknown>;
  指派成员业务角色(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  结束成员业务角色(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询证书模板(筛选?: {
    category?: string;
    family?: string;
    level?: string;
    directionCode?: string;
  }): Promise<unknown>;
  新建证书模板(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  更新证书模板(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询成员证书(
    userId?: string,
    筛选?: {
      orgUnitId?: string;
      partnerId?: string;
      regionId?: string;
      category?: string;
      family?: string;
      level?: string;
      directionCode?: string;
      issueStatus?: string;
      templateName?: string;
      partnerIds?: string[];
    },
  ): Promise<unknown>;
  读取证书伙伴范围(username: string): Promise<string[]>;
  查询证书导入行(
    rows: Record<string, unknown>[],
    partnerIds?: string[],
  ): Promise<unknown>;
  执行证书导入(
    rows: Record<string, unknown>[],
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<unknown>;
  预览认证体系表(内容: Buffer, partnerIds?: string[]): Promise<认证体系预览>;
  执行认证体系表导入(
    内容: Buffer,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<认证体系导入结果>;
  颁发证书(
    userId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<unknown>;
  延期证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<unknown>;
  撤销证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<unknown>;
  更新成员证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<unknown>;
  删除成员证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<unknown>;
  同步管理账号(actor: 组织操作人): Promise<unknown>;
  统计未归集管理账号(): Promise<unknown>;
  删除用户(userId: string, actor: 组织操作人): Promise<unknown>;
  查询数据范围(subjectType: string, subjectId: string): Promise<unknown>;
  保存数据范围(
    subjectType: string,
    subjectId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  停用数据范围(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询离职交接(): Promise<unknown>;
  预览离职影响(userId: string): Promise<unknown>;
  查询离职交接详情(id: string): Promise<unknown>;
  发起离职交接(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  预览账号恢复(userId: string): Promise<unknown>;
  恢复账号(userId: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  预览账号归档清理(userId: string): Promise<unknown>;
  归档清理账号(userId: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  预览重复账号归并(userId: string, keepUserId: string): Promise<unknown>;
  归并重复账号(userId: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  重试离职扫描(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  关闭离职交接(id: string, input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  预览渠道商同步(): Promise<unknown>;
  执行渠道商同步(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  查询泛微OA身份(userId: string): Promise<unknown>;
  查询外部身份映射(参数: 外部身份映射查询参数): Promise<unknown>;
  新建泛微OA身份候选(
    userId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  更新泛微OA身份候选(
    userId: string,
    candidateId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  确认泛微OA身份候选(
    userId: string,
    candidateId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  驳回泛微OA身份候选(
    userId: string,
    candidateId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  停用泛微OA身份(
    userId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  预览泛微OA身份接管(userId: string, externalSubject: string): Promise<unknown>;
  接管泛微OA身份(
    userId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ): Promise<unknown>;
  查询账号冲突(): Promise<unknown>;
  预览企业微信身份导入(file: 企业微信映射导入文件): Promise<企业微信映射导入预览>;
  确认企业微信身份导入(file: 企业微信映射导入文件, actor: 组织操作人): Promise<unknown>;
  校正企业微信身份(input: Record<string, unknown>, actor: 组织操作人): Promise<unknown>;
  执行幂等<T>(参数: 组织幂等参数, 操作: () => Promise<T>): Promise<T>;
}

export function 创建组织数据服务(参数: { databaseUrl?: string }): 组织数据服务 {
  return new PostgreSQL组织数据服务(参数.databaseUrl);
}

class PostgreSQL组织数据服务 implements 组织数据服务 {
  private readonly pool: Pool;
  public constructor(databaseUrl?: string) {
    if (!databaseUrl)
      throw new 应用错误("ORG_DATABASE_UNAVAILABLE", "组织架构数据库尚未配置。", 503);
    this.pool = new Pool({ connectionString: databaseUrl });
  }
  async 查询组织树() {
    const { rows } = await this.pool.query(
      'SELECT id::text, unit_code AS "unitCode", unit_name AS "unitName", unit_type AS "unitType", parent_unit_id::text AS "parentUnitId", region_id::text AS "regionId", status_code AS "statusCode", sort_order AS "sortOrder", row_version AS "rowVersion" FROM org.org_units WHERE unit_type NOT LIKE \'channel_%\' AND status_code IN (\'active\',\'draft\',\'disabled\') ORDER BY path_code, sort_order, unit_code',
    );
    const 成员 = await this.pool.query(
      'SELECT a.org_unit_id::text AS "orgUnitId", u.id::text AS "userId", u.username AS "username", u.display_name AS "displayName", a.id::text AS "assignmentId" FROM org.staff_assignments a JOIN iam.users u ON u.id=a.user_id WHERE a.expired_at IS NULL ORDER BY u.display_name',
    );
    const 成员映射 = new Map<
      string,
      Array<{ userId: string; username: string; displayName: string; assignmentId: string }>
    >();
    for (const m of 成员.rows as Array<{
      orgUnitId: string;
      userId: string;
      username: string;
      displayName: string;
      assignmentId: string;
    }>) {
      if (!成员映射.has(m.orgUnitId)) 成员映射.set(m.orgUnitId, []);
      成员映射.get(m.orgUnitId)!.push({
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        assignmentId: m.assignmentId,
      });
    }
    return 构建树(rows, 成员映射);
  }
  async 查询渠道组织树() {
    const [区域, 商, 成员] = await Promise.all([
      this.pool.query(
        'SELECT id::text AS "id", region_code AS "regionCode", region_name AS "regionName", parent_region_id::text AS "parentRegionId", region_level AS "regionLevel", status_code AS "statusCode", row_version AS "rowVersion" FROM org.regions WHERE status_code = \'active\' ORDER BY region_name',
      ),
      this.pool.query(
        'SELECT id::text AS "id", partner_code AS "partnerCode", partner_name AS "partnerName", partner_level_code AS "partnerLevelCode", region_id::text AS "regionId", status_code AS "statusCode" FROM channel.partners ORDER BY normalized_name',
      ),
      this.pool.query(
        'SELECT pm.id::text AS "id", pm.partner_id::text AS "partnerId", pp.partner_name AS "partnerName", pp.partner_code AS "partnerCode", u.id::text AS "userId", u.username AS "username", u.display_name AS "displayName", u.phone AS "phone", u.email AS "email", pm.member_role_code AS "memberRoleCode", pm.status_code AS "statusCode", pm.started_at AS "startedAt", pm.row_version AS "rowVersion" FROM channel.partner_members pm JOIN iam.users u ON u.id=pm.user_id LEFT JOIN channel.partners pp ON pp.id=pm.partner_id WHERE pm.archived_at IS NULL ORDER BY u.display_name',
      ),
    ]);
    const 区域节点 = new Map<
      string,
      {
        id: string;
        name: string;
        type: string;
        regionLevel: string;
        parentRegionId: string | null;
        rowVersion: number;
        children: Array<Record<string, unknown>>;
      }
    >();
    for (const r of 区域.rows as Array<{
      id: string;
      regionName: string;
      regionLevel: string;
      parentRegionId: string | null;
      rowVersion: number;
    }>) {
      区域节点.set(r.id, {
        id: r.id,
        name: r.regionName,
        type: r.regionLevel === "big_region" ? "big_region" : "region",
        regionLevel: r.regionLevel,
        parentRegionId: r.parentRegionId,
        rowVersion: r.rowVersion,
        children: [],
      });
    }
    const 商节点 = new Map<
      string,
      {
        children: Array<Record<string, unknown>>;
        members: Array<Record<string, unknown>>;
        [key: string]: unknown;
      }
    >(
      (商.rows as Array<{ id: string }>).map((p) => [
        p.id,
        {
          ...p,
          members: [],
          children: [],
        },
      ]),
    );
    const 成员映射 = new Map<
      string,
      Array<{
        id: string;
        userId: string;
        username: string;
        displayName: string;
        phone: string;
        email: string;
        memberRoleCode: string;
        statusCode: string;
        startedAt: string;
        rowVersion: number;
        partnerName: string;
        partnerCode: string;
      }>
    >();
    for (const m of 成员.rows as Array<{
      id: string;
      partnerId: string;
      userId: string;
      username: string;
      displayName: string;
      phone: string;
      email: string;
      memberRoleCode: string;
      statusCode: string;
      startedAt: string;
      rowVersion: number;
      partnerName: string;
      partnerCode: string;
    }>) {
      if (!成员映射.has(m.partnerId)) 成员映射.set(m.partnerId, []);
      成员映射.get(m.partnerId)!.push({
        id: m.id,
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        phone: m.phone || "",
        email: m.email || "",
        memberRoleCode: m.memberRoleCode,
        statusCode: m.statusCode,
        startedAt: m.startedAt || "",
        rowVersion: m.rowVersion,
        partnerName: m.partnerName || "",
        partnerCode: m.partnerCode || "",
      });
    }
    const 未分配渠道商: Array<Record<string, unknown>> = [];
    for (const p of 商.rows as Array<{ id: string; regionId: string | null }>) {
      const 节点 = 商节点.get(p.id)!;
      节点.members = 成员映射.get(p.id) || [];
      const 归属区域 = p.regionId ? 区域节点.get(p.regionId) : undefined;
      // 渠道商只能挂在正式区域下；历史数据若直接挂到大区/全国，统一进入未分配区域，
      // 避免渠道组织树同时出现“大区→渠道商”和“大区→区域→渠道商”两种层级。
      if (归属区域 && !["country", "big_region"].includes(归属区域.regionLevel)) {
        归属区域.children.push(节点);
      } else 未分配渠道商.push(节点);
    }
    const 被引用 = new Set<string>();
    for (const r of 区域.rows as Array<{ id: string; parentRegionId: string | null }>) {
      const 父 = r.parentRegionId ? 区域节点.get(r.parentRegionId) : undefined;
      if (父 && 父.regionLevel !== "country") {
        父.children.push(区域节点.get(r.id)!);
        被引用.add(r.id);
      }
    }
    const roots: Array<Record<string, unknown>> = [];
    for (const r of 区域.rows as Array<{ id: string; regionLevel: string }>) {
      if (被引用.has(r.id)) continue;
      if (r.regionLevel === "country") continue;
      const 节点 = 区域节点.get(r.id)!;
      // 没有下辖区域的大区不进入渠道组织树，防止历史重复大区显示为空壳根节点。
      if (节点.regionLevel === "big_region" && 节点.children.length === 0) continue;
      roots.push(节点);
    }
    if (未分配渠道商.length) {
      roots.push({
        id: "unassigned",
        name: "未分配区域",
        type: "unassigned",
        children: 未分配渠道商,
      });
    }
    return { items: roots };
  }
  async 查询渠道成员档案(id: string, _actor: 组织操作人) {
    const member = await this.pool.query(
      `SELECT pm.id::text AS id,pm.row_version AS "rowVersion",pm.user_id::text AS "userId",
         pm.partner_id::text AS "partnerId",p.partner_name AS "partnerName",
         COALESCE(p.v2_source_id,p.partner_code,p.id::text) AS "partnerExternalId",
         pm.member_role_code AS "memberRoleCode",pm.status_code AS "memberStatusCode",
         u.username::text AS username,u.display_name AS name,COALESCE(u.phone,'') AS phone,
         COALESCE(u.email::text,'') AS email,u.status_code AS "userStatusCode",
         COALESCE(effective_role.role_code,
           CASE WHEN COALESCE(u.extra_json->>'staffRole',u.extra_json->>'title','') ~ '技术'
             THEN 'channel_technical' ELSE 'channel_sales' END) AS "businessRoleCode",
         COALESCE(effective_role.role_name,
           CASE WHEN COALESCE(u.extra_json->>'staffRole',u.extra_json->>'title','') ~ '技术'
             THEN '技术' ELSE '销售' END) AS "businessRoleName"
       FROM channel.partner_members pm
       JOIN channel.partners p ON p.id=pm.partner_id
       JOIN iam.users u ON u.id=pm.user_id
       LEFT JOIN LATERAL (
         SELECT b.role_code,b.role_name
         FROM org.member_business_roles m
         JOIN org.business_roles b ON b.id=m.business_role_id
         WHERE m.partner_member_id=pm.id AND m.expired_at IS NULL
           AND b.role_code IN ('channel_sales','channel_technical')
         ORDER BY m.is_primary_display DESC,m.effective_at DESC
         LIMIT 1
       ) effective_role ON true
       WHERE pm.id=$1::uuid AND pm.archived_at IS NULL`,
      [id],
    );
    if (!member.rows[0]) throw 不存在("渠道成员");
    const userId = member.rows[0].userId as string;
    const [certifications, templates] = await Promise.all([
      this.pool.query(
        `SELECT c.id::text AS id,c.certification_template_id::text AS "certificationTemplateId",
           t.template_name AS "templateName",t.category,c.certificate_no AS "certificateNo",
           c.issued_on AS "issuedOn",c.expires_on AS "expiresOn",c.status_code AS "statusCode",
           c.row_version AS "rowVersion"
         FROM org.member_certifications c
         JOIN org.certification_templates t ON t.id=c.certification_template_id
         WHERE c.user_id=$1::uuid
         ORDER BY CASE c.status_code WHEN 'active' THEN 0 ELSE 1 END,c.expires_on NULLS LAST,c.created_at DESC`,
        [userId],
      ),
      this.pool.query(
        `SELECT id::text AS id,template_code AS "templateCode",template_name AS "templateName",
           category,issuer_name AS "issuerName",validity_months AS "validityMonths"
         FROM org.certification_templates
         WHERE status_code='active'
         ORDER BY template_name,template_code`,
      ),
    ]);
    return {
      ...member.rows[0],
      certifications: certifications.rows,
      certificationTemplates: templates.rows,
    };
  }
  async 保存渠道成员档案(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    const roleCode = 枚举(input, "businessRoleCode", ["channel_sales", "channel_technical"]);
    const templateIds = 可选标识数组(input, "grantCertificationTemplateIds");
    const revokedCertificationIds = 可选标识数组(input, "revokeCertificationIds");
    await this.事务(async (db) => {
      const before = await db.query(
        `SELECT pm.id::text AS id,pm.row_version,pm.user_id::text AS user_id,
           pm.status_code,pm.archived_at,u.display_name,u.phone,u.email::text AS email,u.extra_json
         FROM channel.partner_members pm
         JOIN iam.users u ON u.id=pm.user_id
         WHERE pm.id=$1::uuid
         FOR UPDATE OF pm,u`,
        [id],
      );
      const member = before.rows[0];
      if (!member) throw 不存在("渠道成员");
      if (Number(member.row_version) !== 版本(input)) throw 冲突();
      if (member.archived_at)
        throw new 应用错误("ORG_CHANNEL_MEMBER_ARCHIVED", "已归档的渠道成员不能修改资料。", 409);
      if (member.status_code !== "active")
        throw new 应用错误(
          "ORG_CHANNEL_MEMBER_DISABLED",
          "已停用的渠道成员不能修改角色或证书。",
          409,
        );

      const name = 文本(input, "name", member.display_name);
      const phone = input.phone === undefined ? member.phone || "" : 字符串值(input, "phone");
      const email = input.email === undefined ? member.email || "" : 字符串值(input, "email");
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new 应用错误("ORG_REQUEST_INVALID", "邮箱格式不正确。", 400);
      const 规范化手机号 = 规范化联系电话(phone);
      if (规范化手机号) {
        const 手机号冲突 = await db.query<{ username: string }>(
          `SELECT username::text AS username FROM iam.users
            WHERE iam.normalize_phone(phone)=$1 AND id<>$2::uuid
            LIMIT 1`,
          [规范化手机号, member.user_id],
        );
        if (手机号冲突.rows[0]) {
          throw new 应用错误(
            "ORG_PHONE_DUPLICATED",
            `联系电话已被账号「${手机号冲突.rows[0].username}」使用，请更换。`,
            409,
          );
        }
      }
      const roleName = roleCode === "channel_technical" ? "技术" : "销售";
      const actorUserId = await this.操作人(db, actor);

      const role = await db.query<{ id: string }>(
        `SELECT id::text AS id FROM org.business_roles
         WHERE role_code=$1 AND domain_code='channel' AND status_code='active'
         FOR UPDATE`,
        [roleCode],
      );
      if (!role.rows[0])
        throw new 应用错误("ORG_BUSINESS_ROLE_DISABLED", "销售或技术业务角色尚未初始化。", 409);
      if (templateIds.length) {
        const templateCount = await db.query<{ total: number }>(
          `SELECT count(*)::int AS total FROM org.certification_templates
           WHERE id=ANY($1::uuid[]) AND status_code='active'`,
          [templateIds],
        );
        if (templateCount.rows[0]?.total !== templateIds.length)
          throw new 应用错误("ORG_CERTIFICATION_TEMPLATE_INVALID", "所选证书不存在或已停用。", 409);
      }

      await db.query(
        `UPDATE iam.users
         SET display_name=$1,phone=NULLIF($2,''),email=NULLIF($3,'')::citext,updated_at=now(),
           extra_json=extra_json || jsonb_build_object(
             'name',$1::text,'phone',$2::text,'email',$3::text,
             'staffRole',$4::text,'businessRoleCode',$6::text
           )
         WHERE id=$5::uuid`,
        [name, phone, email, roleName, member.user_id, roleCode],
      );
      await db.query(
        `UPDATE org.member_business_roles m
         SET expired_at=now(),row_version=m.row_version+1
         FROM org.business_roles b
         WHERE m.business_role_id=b.id AND m.partner_member_id=$1::uuid
           AND m.expired_at IS NULL AND b.domain_code='channel' AND b.id<>$2::uuid`,
        [id, role.rows[0].id],
      );
      await db.query(
        `INSERT INTO org.member_business_roles(
           business_role_id,partner_member_id,is_primary_display,effective_at,created_by_user_id
         )
         SELECT $1::uuid,$2::uuid,true,now(),$3::uuid
         WHERE NOT EXISTS (
           SELECT 1 FROM org.member_business_roles
           WHERE business_role_id=$1::uuid AND partner_member_id=$2::uuid AND expired_at IS NULL
         )`,
        [role.rows[0].id, id, actorUserId],
      );
      await db.query(
        `UPDATE org.member_business_roles
         SET is_primary_display=true,row_version=row_version+1
         WHERE business_role_id=$1::uuid AND partner_member_id=$2::uuid
           AND expired_at IS NULL AND is_primary_display=false`,
        [role.rows[0].id, id],
      );
      if (revokedCertificationIds.length) {
        const revoked = await db.query(
          `UPDATE org.member_certifications
           SET status_code='revoked',revoke_reason='管理员在统一成员资料中取消授权',revoked_at=now(),
             updated_at=now(),row_version=row_version+1
           WHERE user_id=$1::uuid AND id=ANY($2::uuid[]) AND status_code='active'
           RETURNING id`,
          [member.user_id, revokedCertificationIds],
        );
        if (revoked.rowCount !== revokedCertificationIds.length)
          throw new 应用错误(
            "ORG_CERTIFICATION_INVALID",
            "待撤销证书不存在、已撤销或不属于该成员。",
            409,
          );
      }
      await db.query(
        `INSERT INTO org.member_certifications(
           user_id,certification_template_id,issuer_name,issued_on,expires_on,created_by_user_id
         )
         SELECT $1::uuid,t.id,t.issuer_name,current_date,
           CASE WHEN t.validity_months IS NULL THEN NULL
             ELSE (current_date + make_interval(months=>t.validity_months))::date END,
           $3::uuid
         FROM org.certification_templates t
         WHERE t.id=ANY($2::uuid[]) AND t.status_code='active'
           AND NOT EXISTS (
             SELECT 1 FROM org.member_certifications c
             WHERE c.user_id=$1::uuid AND c.certification_template_id=t.id AND c.status_code='active'
           )`,
        [member.user_id, templateIds, actorUserId],
      );
      const version = await db.query(
        `UPDATE channel.partner_members
         SET row_version=row_version+1,updated_at=now()
         WHERE id=$1::uuid AND row_version=$2
         RETURNING row_version AS "rowVersion"`,
        [id, 版本(input)],
      );
      if (!version.rows[0]) throw 冲突();
      await 审计(
        db,
        actor,
        actorUserId,
        "channel_member.profile_updated",
        id,
        {
          name,
          phone,
          email,
          businessRoleCode: roleCode,
          grantCertificationTemplateIds: templateIds,
          revokeCertificationIds: revokedCertificationIds,
          rowVersion: version.rows[0].rowVersion,
        },
        before.rows[0],
      );
    });
    return this.查询渠道成员档案(id, actor);
  }
  async 查询区域列表() {
    const { rows } = await this.pool.query(
      'SELECT id::text, region_code AS "regionCode", region_name AS "regionName", parent_region_id::text AS "parentRegionId", region_level AS "regionLevel", status_code AS "statusCode", row_version AS "rowVersion" FROM org.regions WHERE status_code=\'active\' ORDER BY region_code',
    );
    return { items: rows };
  }
  async 新建区域(input: Record<string, unknown>, actor: 组织操作人) {
    const name = 文本(input, "regionName");
    const level = 枚举(
      input,
      "regionLevel",
      ["big_region", "region", "province", "city"],
      "region",
    );
    const parent = 可选标识(input, "parentRegionId");
    const code = 可选文本(input, "regionCode") || "AUTO-" + crypto.randomBytes(6).toString("hex");
    return this.写入(
      'INSERT INTO org.regions(region_code,region_name,parent_region_id,region_level) VALUES($1,$2,$3::uuid,$4) RETURNING id::text,region_code AS "regionCode",region_name AS "regionName",parent_region_id::text AS "parentRegionId",region_level AS "regionLevel",status_code AS "statusCode",row_version AS "rowVersion"',
      [code, name, parent, level],
      actor,
      "region.created",
    );
  }
  async 更新区域(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.regions", id);
      if (before.status_code !== "active")
        throw new 应用错误("ORG_REGION_DISABLED", "已停用的区域不能编辑。", 409);
      const parent = 可选标识(input, "parentRegionId") ?? before.parent_region_id;
      if (parent) {
        const 环 = await db.query(
          "SELECT 1 FROM org.regions WHERE id=$1::uuid AND parent_region_id IS NOT NULL",
          [parent],
        );
        if (环.rows.length)
          throw new 应用错误("ORG_REGION_PARENT_INVALID", "不能把区域挂到渠道商或子区域下。", 409);
      }
      const r = await db.query(
        `UPDATE org.regions SET region_name=$1,parent_region_id=$2::uuid,row_version=row_version+1
         WHERE id=$3::uuid AND row_version=$4
         RETURNING id::text,region_code AS "regionCode",region_name AS "regionName",
           parent_region_id::text AS "parentRegionId",region_level AS "regionLevel",
           status_code AS "statusCode",row_version AS "rowVersion"`,
        [文本(input, "regionName", before.region_name), parent, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "region.updated", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 预览部门导入(input: Record<string, unknown>, actor: 组织操作人) {
    const rows = 读取行数组(input);
    if (!rows.length) throw new 应用错误("ORG_IMPORT_EMPTY", "导入内容为空。", 400);
    const 预览行 = await this.校验部门导入行(this.pool, rows);
    return this.创建组织导入任务("org_units", actor, 预览行);
  }
  async 导入部门(input: Record<string, unknown>, actor: 组织操作人) {
    const rows = 读取行数组(input);
    if (!rows.length) throw new 应用错误("ORG_IMPORT_EMPTY", "导入内容为空。", 400);
    const 全量覆盖 = input.replaceAll === true;
    const 任务编号 = await this.确保组织导入任务(
      "org_units",
      actor,
      rows,
      可选文本(input, "taskId") || "",
    );
    try {
      const 结果 = await this.事务(async (db) => {
        const user = await this.操作人(db, actor);
        const 预览行 = await this.校验部门导入行(db, rows);
        抛出组织导入校验错误(预览行);
        if (全量覆盖) {
          // 仅当用户明确选择全量覆盖时才清理内部组织，避免“仅导入通过行”误删文件未包含的部门。
          await db.query(
            "UPDATE iam.users SET org_unit_id=NULL WHERE org_unit_id IN (SELECT id FROM org.org_units WHERE unit_type NOT LIKE 'channel_%')",
          );
          await db.query(
            "DELETE FROM org.staff_assignments WHERE org_unit_id IN (SELECT id FROM org.org_units WHERE unit_type NOT LIKE 'channel_%')",
          );
          await db.query(
            "DELETE FROM org.positions WHERE org_unit_id IN (SELECT id FROM org.org_units WHERE unit_type NOT LIKE 'channel_%')",
          );
          await db.query("DELETE FROM org.org_units WHERE unit_type NOT LIKE 'channel_%'");
        }
        const 编号映射 = new Map<string, string>();
        if (!全量覆盖) {
          const 已有部门 = await db.query<{ id: string; unit_name: string }>(
            `SELECT id::text AS id, unit_name
               FROM org.org_units
              WHERE unit_type NOT LIKE 'channel_%'
              ORDER BY path_code, created_at`,
          );
          for (const 部门 of 已有部门.rows) 编号映射.set(部门.unit_name.trim(), 部门.id);
        }
        for (const row of rows) {
          const name = 文本(row, "name");
          const parentName = 可选文本(row, "parentName");
          const parentId = parentName ? 编号映射.get(parentName) : null;
          if (parentName && !parentId)
            throw new 应用错误(
              "ORG_IMPORT_PARENT_MISSING",
              `上级部门不存在或顺序错误：${parentName}`,
              400,
            );
          const status = 枚举(row, "statusCode", ["draft", "active", "disabled"], "active");
          const 已有编号 = 全量覆盖 ? null : 编号映射.get(name);
          let id: string;
          if (已有编号) {
            id = 已有编号;
            if (parentId) {
              await db.query("SELECT org.assert_no_cycle($1::uuid,$2::uuid)", [已有编号, parentId]);
              await db.query("SELECT org.assert_unit_parent_compatible($1::uuid,$2::uuid)", [
                已有编号,
                parentId,
              ]);
            }
            await db.query(
              `UPDATE org.org_units
                  SET parent_unit_id=$1::uuid,status_code=$2,sort_order=$3,
                      updated_at=now(),row_version=row_version+1
                WHERE id=$4::uuid`,
              [parentId, status, 整数(row, "sortOrder", 0), 已有编号],
            );
          } else {
            id = crypto.randomUUID();
            await db.query(
              "INSERT INTO org.org_units(id,unit_code,unit_name,unit_type,parent_unit_id,status_code,sort_order,created_by_user_id) VALUES($1,$2,$3,'department',$4::uuid,$5,$6,$7::uuid)",
              [id, 生成组织编码(), name, parentId, status, 整数(row, "sortOrder", 0), user],
            );
            if (parentId)
              await db.query("SELECT org.assert_unit_parent_compatible($1::uuid,$2::uuid)", [
                id,
                parentId,
              ]);
          }
          编号映射.set(name, id);
        }
        await db.query("SELECT org.rebuild_unit_paths()");
        await 审计(db, actor, user, "units.imported", "", {
          imported: rows.length,
          replaceAll: 全量覆盖,
        });
        return { imported: rows.length, taskId: 任务编号, replaceAll: 全量覆盖 };
      });
      await this.完成组织导入任务(任务编号, 结果.imported, "succeeded");
      return 结果;
    } catch (error) {
      await this.完成组织导入任务(
        任务编号,
        0,
        "failed",
        String((error as Error)?.message || error),
      );
      throw error;
    }
  }
  async 导出部门() {
    const { rows } = await this.pool.query(
      'SELECT id::text, unit_name AS "name", parent_unit_id::text AS "parentUnitId", sort_order AS "sortOrder", status_code AS "statusCode" FROM org.org_units WHERE unit_type NOT LIKE \'channel_%\' ORDER BY path_code',
    );
    const 名称映射 = new Map(
      (rows as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]),
    );
    return {
      items: (
        rows as Array<{
          id: string;
          name: string;
          parentUnitId: string | null;
          sortOrder: number;
          statusCode: string;
        }>
      ).map((r) => ({
        name: r.name,
        parentName: r.parentUnitId ? 名称映射.get(r.parentUnitId) || null : null,
        sortOrder: r.sortOrder,
        statusCode: r.statusCode,
      })),
    };
  }
  async 预览成员导入(input: Record<string, unknown>, actor: 组织操作人) {
    const rows = 读取行数组(input);
    if (!rows.length) throw new 应用错误("ORG_IMPORT_EMPTY", "导入内容为空。", 400);
    const 预览行 = await this.校验成员导入行(this.pool, rows);
    return this.创建组织导入任务("org_staff", actor, 预览行);
  }
  async 导入成员(input: Record<string, unknown>, actor: 组织操作人) {
    const rows = 读取行数组(input);
    if (!rows.length) throw new 应用错误("ORG_IMPORT_EMPTY", "导入内容为空。", 400);
    const 全量覆盖 = input.replaceAll === true;
    const 任务编号 = await this.确保组织导入任务(
      "org_staff",
      actor,
      rows,
      可选文本(input, "taskId") || "",
    );
    try {
      const 结果 = await this.事务(async (db) => {
        const user = await this.操作人(db, actor);
        const 预览行 = await this.校验成员导入行(db, rows);
        抛出组织导入校验错误(预览行);
        if (全量覆盖)
          await db.query(
            "DELETE FROM org.staff_assignments WHERE org_unit_id IN (SELECT id FROM org.org_units WHERE unit_type NOT LIKE 'channel_%')",
          );
        for (const row of rows) {
          const deptName = 文本(row, "departmentName");
          const username = 文本(row, "username");
          const dept = await db.query(
            "SELECT id FROM org.org_units WHERE unit_name=$1 AND unit_type NOT LIKE 'channel_%' AND status_code IN ('active','draft') LIMIT 1",
            [deptName],
          );
          if (!dept.rows[0])
            throw new 应用错误("ORG_IMPORT_DEPARTMENT_MISSING", `部门不存在：${deptName}`, 400);
          const u = await db.query(
            "SELECT id FROM iam.users WHERE lower(username)=lower($1) AND status_code='active'",
            [username],
          );
          if (!u.rows[0])
            throw new 应用错误("ORG_IMPORT_USER_MISSING", `用户不存在或不可用：${username}`, 400);
          const 已有任职 = 全量覆盖
            ? { rows: [] as Array<{ id: string }> }
            : await db.query<{ id: string }>(
                `SELECT id::text AS id
                   FROM org.staff_assignments
                  WHERE user_id=$1::uuid AND expired_at IS NULL
                    AND org_unit_id IN (
                      SELECT id FROM org.org_units WHERE unit_type NOT LIKE 'channel_%'
                    )
                  ORDER BY is_primary DESC, created_at
                  LIMIT 1
                  FOR UPDATE`,
                [u.rows[0].id],
              );
          if (已有任职.rows[0]) {
            await db.query(
              `UPDATE org.staff_assignments
                  SET org_unit_id=$1::uuid,
                      position_id=CASE WHEN org_unit_id=$1::uuid THEN position_id ELSE NULL END,
                      is_primary=true,updated_at=now(),row_version=row_version+1
                WHERE id=$2::uuid`,
              [dept.rows[0].id, 已有任职.rows[0].id],
            );
          } else {
            await db.query(
              "INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary,effective_at,created_by_user_id) VALUES($1::uuid,$2::uuid,NULL,true,now(),$3::uuid)",
              [u.rows[0].id, dept.rows[0].id, user],
            );
          }
        }
        await 审计(db, actor, user, "staff.imported", "", {
          imported: rows.length,
          replaceAll: 全量覆盖,
        });
        return { imported: rows.length, taskId: 任务编号, replaceAll: 全量覆盖 };
      });
      await this.完成组织导入任务(任务编号, 结果.imported, "succeeded");
      return 结果;
    } catch (error) {
      await this.完成组织导入任务(
        任务编号,
        0,
        "failed",
        String((error as Error)?.message || error),
      );
      throw error;
    }
  }
  async 查询组织导入任务(id: string): Promise<组织导入任务 | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const 结果 = await this.pool.query<{
      id: string;
      type: string;
      status: string;
      created_at: string;
      finished_at: string | null;
      extra_json: Record<string, unknown> | null;
    }>(
      `SELECT id::text AS id, business_type_code AS type, status_code AS status,
              created_at::text AS created_at, finished_at::text AS finished_at, extra_json
         FROM ops.import_export_tasks
        WHERE id=$1::uuid AND task_type_code='import'
          AND business_type_code IN ('org_units','org_staff')
        LIMIT 1`,
      [id],
    );
    const row = 结果.rows[0];
    if (!row) return null;
    const extra = row.extra_json || {};
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      batchId: String(extra.batchId || ""),
      totalCount: Number(extra.totalCount || 0),
      validCount: Number(extra.validCount || 0),
      errorCount: Number(extra.errorCount || 0),
      importedCount: Number(extra.importedCount || 0),
      rows: Array.isArray(extra.rows) ? (extra.rows as 组织导入预览行[]) : [],
      errorReportUrl: String(extra.errorReportUrl || ""),
      createdAt: row.created_at,
      finishedAt: row.finished_at,
    };
  }
  async 生成组织导入错误报告(id: string): Promise<Buffer | null> {
    const 任务 = await this.查询组织导入任务(id);
    if (!任务) return null;
    const 转义 = (值: unknown) => `"${String(值 ?? "").replaceAll('"', '""')}"`;
    const 失败行 = 任务.rows.filter((row) => row.status === "error");
    const 行数据 = [
      ["行号", "错误信息", "部门名称", "上级部门", "用户名", "所属部门"].map(转义).join(","),
      ...失败行.map((row) =>
        [
          row.row,
          row.errors.join("；"),
          读取导入文本(row.data, "name"),
          读取导入文本(row.data, "parentName"),
          读取导入文本(row.data, "username"),
          读取导入文本(row.data, "departmentName"),
        ]
          .map(转义)
          .join(","),
      ),
    ];
    return Buffer.from(`\uFEFF${行数据.join("\r\n")}`, "utf8");
  }
  async 导出成员() {
    const { rows } = await this.pool.query(
      `SELECT u.username AS "username", u.display_name AS "displayName", o.unit_name AS "departmentName", a.effective_at AS "effectiveAt"
         FROM org.staff_assignments a
         JOIN iam.users u ON u.id=a.user_id
         JOIN org.org_units o ON o.id=a.org_unit_id
        WHERE o.unit_type NOT LIKE 'channel_%' AND a.expired_at IS NULL
        ORDER BY o.path_code, u.username`,
    );
    return { items: rows };
  }
  async 查询组织详情(id: string) {
    const { rows } = await this.pool.query(
      'SELECT id::text, unit_code AS "unitCode", unit_name AS "unitName", unit_type AS "unitType", parent_unit_id::text AS "parentUnitId", status_code AS "statusCode", sort_order AS "sortOrder", row_version AS "rowVersion" FROM org.org_units WHERE id=$1::uuid',
      [id],
    );
    if (!rows[0]) throw 不存在("组织");
    return rows[0];
  }
  async 新建组织(input: Record<string, unknown>, actor: 组织操作人) {
    const name = 文本(input, "unitName"),
      parent = 可选标识(input, "parentUnitId");
    const type = 可选文本(input, "unitType") || "department";
    if (
      ![
        "headquarters",
        "division",
        "big_region",
        "region",
        "province",
        "city",
        "department",
        "team",
        "channel_company",
        "channel_department",
        "channel_team",
      ].includes(type)
    )
      throw new 应用错误("ORG_REQUEST_INVALID", "unitType不合法。", 400);
    const code = 可选文本(input, "unitCode") || 生成组织编码();
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      const r = await db.query(
        'INSERT INTO org.org_units(unit_code,unit_name,unit_type,parent_unit_id,status_code,sort_order,created_by_user_id) VALUES($1,$2,$3,$4::uuid,\'draft\',$5,$6::uuid) RETURNING id::text,unit_code AS "unitCode",unit_name AS "unitName",row_version AS "rowVersion"',
        [code, name, type, parent, 整数(input, "sortOrder", 0), user],
      );
      if (parent)
        await db.query("SELECT org.assert_unit_parent_compatible($1::uuid,$2::uuid)", [
          r.rows[0].id,
          parent,
        ]);
      await db.query("SELECT org.rebuild_unit_paths()");
      await 审计(db, actor, user, "unit.created", r.rows[0].id, r.rows[0]);
      return r.rows[0];
    });
  }
  async 更新组织(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.org_units", id);
      const version = 版本(input);
      const parent = Object.prototype.hasOwnProperty.call(input, "parentUnitId")
        ? 可选标识(input, "parentUnitId")
        : before.parent_unit_id;
      await db.query("SELECT org.assert_no_cycle($1::uuid,$2::uuid)", [id, parent]);
      await db.query("SELECT org.assert_unit_parent_compatible($1::uuid,$2::uuid)", [id, parent]);
      const r = await db.query(
        'UPDATE org.org_units SET unit_name=$1,parent_unit_id=$2::uuid,sort_order=$3,updated_at=now(),row_version=row_version+1 WHERE id=$4::uuid AND row_version=$5 RETURNING id::text,unit_name AS "unitName",parent_unit_id::text AS "parentUnitId",row_version AS "rowVersion"',
        [
          文本(input, "unitName", before.unit_name),
          parent,
          整数(input, "sortOrder", before.sort_order),
          id,
          version,
        ],
      );
      if (!r.rows[0]) throw 冲突();
      await db.query("SELECT org.rebuild_unit_paths()");
      await 审计(db, actor, await this.操作人(db, actor), "unit.updated", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 更新组织状态(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    const status = 枚举(input, "statusCode", ["draft", "active", "disabled", "archived"]);
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.org_units", id);
      if (status === "archived") await db.query("SELECT org.assert_archivable($1::uuid)", [id]);
      const r = await db.query(
        'UPDATE org.org_units SET status_code=$1,row_version=row_version+1,updated_at=now() WHERE id=$2::uuid AND row_version=$3 RETURNING id::text,status_code AS "statusCode",row_version AS "rowVersion"',
        [status, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      await 审计(
        db,
        actor,
        await this.操作人(db, actor),
        "unit.status_changed",
        id,
        r.rows[0],
        before,
      );
      return r.rows[0];
    });
  }
  async 查询岗位(orgUnitId?: string) {
    const q = await this.pool.query(
      'SELECT id::text,org_unit_id::text AS "orgUnitId",position_code AS "positionCode",position_name AS "positionName",category,status_code AS "statusCode",row_version AS "rowVersion" FROM org.positions WHERE ($1::uuid IS NULL OR org_unit_id=$1::uuid) ORDER BY position_code',
      [orgUnitId || null],
    );
    return { items: q.rows };
  }
  async 新建岗位(input: Record<string, unknown>, actor: 组织操作人) {
    const unit = 标识(input, "orgUnitId"),
      code = 文本(input, "positionCode"),
      name = 文本(input, "positionName");
    return this.写入(
      'INSERT INTO org.positions(org_unit_id,position_code,position_name,category,created_by_user_id) VALUES($1::uuid,$2,$3,$4,$5::uuid) RETURNING id::text,position_code AS "positionCode",position_name AS "positionName",row_version AS "rowVersion"',
      [
        unit,
        code,
        name,
        枚举(input, "category", ["management", "sales", "support", "functional", "other"], "other"),
      ],
      actor,
      "position.created",
    );
  }
  async 更新岗位(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.写入(
      'UPDATE org.positions SET position_name=$1,category=$2,updated_at=now(),row_version=row_version+1 WHERE id=$3::uuid AND row_version=$4 RETURNING id::text,position_name AS "positionName",row_version AS "rowVersion"',
      [
        文本(input, "positionName"),
        枚举(input, "category", ["management", "sales", "support", "functional", "other"]),
        id,
        版本(input),
      ],
      actor,
      "position.updated",
      id,
    );
  }
  async 更新岗位状态(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.写入(
      'UPDATE org.positions SET status_code=$1,updated_at=now(),row_version=row_version+1 WHERE id=$2::uuid AND row_version=$3 RETURNING id::text,status_code AS "statusCode",row_version AS "rowVersion"',
      [枚举(input, "statusCode", ["active", "disabled"]), id, 版本(input)],
      actor,
      "position.status_changed",
      id,
    );
  }
  async 查询任职(orgUnitId?: string) {
    // 树节点 members 与成员接口统一为「直属成员」口径；页面点击部门时再递归汇总子部门，
    // 避免同一部门在接口层已展开、页面又递归一次造成人数翻倍。
    const q = await this.pool.query(
      `SELECT a.id::text,u.display_name AS "displayName",u.username AS "username",a.user_id::text AS "userId",a.org_unit_id::text AS "orgUnitId",a.position_id::text AS "positionId",p.position_name AS "positionName",a.is_primary AS "isPrimary",a.effective_at AS "effectiveAt",a.expired_at AS "expiredAt",a.row_version AS "rowVersion"
         FROM org.staff_assignments a
         JOIN iam.users u ON u.id=a.user_id
         LEFT JOIN org.positions p ON p.id=a.position_id
        WHERE a.expired_at IS NULL
          AND ($1::uuid IS NULL OR a.org_unit_id = $1::uuid)
        ORDER BY u.display_name`,
      [orgUnitId || null],
    );
    return { items: q.rows };
  }
  async 新建任职(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const unit = 标识(input, "orgUnitId"),
        position = 可选标识(input, "positionId");
      const user = await this.操作人(db, actor);
      await 锁定任职账号(db, userId);
      const current = await db.query(
        "SELECT 1 FROM org.staff_assignments WHERE user_id=$1::uuid AND expired_at IS NULL LIMIT 1",
        [userId],
      );
      if (current.rows[0])
        throw new 应用错误(
          "ORG_ASSIGNMENT_SINGLE_ACTIVE_ONLY",
          "当前人员已有有效任职，请直接调整现有部门或岗位。",
          409,
        );
      const r = await db.query(
        'INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary,effective_at,created_by_user_id) VALUES($1::uuid,$2::uuid,$3::uuid,true,now(),$4::uuid) RETURNING id::text,row_version AS "rowVersion"',
        [userId, unit, position, user],
      );
      await db.query("SELECT org.assert_assignment_consistent($1::uuid)", [r.rows[0].id]);
      await 同步任职账号区域(db, userId, unit);
      await 审计(db, actor, user, "assignment.created", r.rows[0].id, r.rows[0]);
      return r.rows[0];
    });
  }
  async 更新任职(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    const unit = 标识(input, "orgUnitId");
    const position = 可选标识(input, "positionId");
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.staff_assignments", id);
      await 锁定任职账号(db, String(before.user_id));
      const r = await db.query(
        `UPDATE org.staff_assignments
         SET org_unit_id=$1::uuid,position_id=$2::uuid,is_primary=true,
             updated_at=now(),row_version=row_version+1
         WHERE id=$3::uuid AND expired_at IS NULL AND row_version=$4
         RETURNING id::text,org_unit_id::text AS "orgUnitId",position_id::text AS "positionId",
           is_primary AS "isPrimary",row_version::integer AS "rowVersion"`,
        [unit, position, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      await db.query("SELECT org.assert_assignment_consistent($1::uuid)", [id]);
      await 同步任职账号区域(db, String(before.user_id), unit);
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "assignment.updated", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 结束任职(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.staff_assignments", id);
      await 锁定任职账号(db, String(before.user_id));
      const r = await db.query(
        `UPDATE org.staff_assignments
         SET expired_at=GREATEST(now(),effective_at+interval '1 millisecond'),
             updated_at=now(),row_version=row_version+1
         WHERE id=$1::uuid AND expired_at IS NULL AND row_version=$2
         RETURNING id::text,row_version AS "rowVersion"`,
        [id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "assignment.expired", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 查询负责人关系(subordinateAssignmentId?: string) {
    const q = await this.pool.query(
      `SELECT r.id::text AS id, r.subordinate_assignment_id::text AS "subordinateAssignmentId",
         r.manager_assignment_id::text AS "managerAssignmentId", r.relation_type AS "relationType",
         r.effective_at AS "effectiveAt", r.expired_at AS "expiredAt", r.row_version AS "rowVersion",
         subordinate_user.display_name AS "subordinateDisplayName",
         manager_user.display_name AS "managerDisplayName"
       FROM org.manager_relations r
       JOIN org.staff_assignments subordinate ON subordinate.id=r.subordinate_assignment_id
       JOIN iam.users subordinate_user ON subordinate_user.id=subordinate.user_id
       JOIN org.staff_assignments manager ON manager.id=r.manager_assignment_id
       JOIN iam.users manager_user ON manager_user.id=manager.user_id
       WHERE ($1::uuid IS NULL OR r.subordinate_assignment_id=$1::uuid)
       ORDER BY r.expired_at NULLS FIRST, r.effective_at DESC`,
      [subordinateAssignmentId || null],
    );
    return { items: q.rows };
  }
  async 新建负责人关系(input: Record<string, unknown>, actor: 组织操作人) {
    const subordinate = 标识(input, "subordinateAssignmentId");
    const manager = 标识(input, "managerAssignmentId");
    const relationType = 枚举(input, "relationType", ["direct", "matrix", "temporary"], "direct");
    const effectiveAt = 可选时间(input, "effectiveAt") || new Date().toISOString();
    const expiredAt = 可选时间(input, "expiredAt");
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      await 校验负责人关系(db, {
        subordinateAssignmentId: subordinate,
        managerAssignmentId: manager,
        relationType,
        effectiveAt,
        expiredAt,
      });
      const r = await db.query(
        `INSERT INTO org.manager_relations(
           subordinate_assignment_id,manager_assignment_id,relation_type,effective_at,expired_at,created_by_user_id
         ) VALUES($1::uuid,$2::uuid,$3,$4::timestamptz,$5::timestamptz,$6::uuid)
         RETURNING id::text AS id, subordinate_assignment_id::text AS "subordinateAssignmentId",
           manager_assignment_id::text AS "managerAssignmentId", relation_type AS "relationType",
           effective_at AS "effectiveAt", expired_at AS "expiredAt", row_version AS "rowVersion"`,
        [subordinate, manager, relationType, effectiveAt, expiredAt, user],
      );
      await 审计(db, actor, user, "manager_relation.created", r.rows[0].id, r.rows[0]);
      return r.rows[0];
    });
  }
  async 更新负责人关系(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.manager_relations", id);
      const effectiveAt = 可选时间(input, "effectiveAt") || 时间值(before.effective_at);
      const expiredAt =
        input.expiredAt === undefined
          ? before.expired_at
            ? 时间值(before.expired_at)
            : null
          : 可选时间(input, "expiredAt");
      if (before.expired_at && expiredAt === null)
        throw new 应用错误(
          "ORG_RELATION_INVALID",
          "已结束的负责人关系不能重新启用，请新建关系。",
          409,
        );
      const subordinate = 标识默认(
        input,
        "subordinateAssignmentId",
        before.subordinate_assignment_id,
      );
      const manager = 标识默认(input, "managerAssignmentId", before.manager_assignment_id);
      const relationType = 枚举(
        input,
        "relationType",
        ["direct", "matrix", "temporary"],
        before.relation_type,
      );
      await 校验负责人关系(db, {
        subordinateAssignmentId: subordinate,
        managerAssignmentId: manager,
        relationType,
        effectiveAt,
        expiredAt,
        排除关系Id: id,
      });
      const r = await db.query(
        `UPDATE org.manager_relations
         SET subordinate_assignment_id=$1::uuid,manager_assignment_id=$2::uuid,relation_type=$3,
           effective_at=$4::timestamptz,expired_at=$5::timestamptz,row_version=row_version+1
         WHERE id=$6::uuid AND row_version=$7
         RETURNING id::text AS id, subordinate_assignment_id::text AS "subordinateAssignmentId",
           manager_assignment_id::text AS "managerAssignmentId", relation_type AS "relationType",
           effective_at AS "effectiveAt", expired_at AS "expiredAt", row_version AS "rowVersion"`,
        [subordinate, manager, relationType, effectiveAt, expiredAt, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "manager_relation.updated", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 结束负责人关系(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.manager_relations", id);
      if (before.expired_at) throw new 应用错误("ORG_RELATION_INVALID", "负责人关系已结束。", 409);
      const expiredAt = 可选时间(input, "expiredAt") || new Date().toISOString();
      if (时间毫秒(expiredAt) <= 时间毫秒(before.effective_at))
        throw new 应用错误("ORG_RELATION_INVALID", "结束时间必须晚于生效时间。", 409);
      const r = await db.query(
        `UPDATE org.manager_relations SET expired_at=$1::timestamptz,row_version=row_version+1
         WHERE id=$2::uuid AND expired_at IS NULL AND row_version=$3
         RETURNING id::text AS id,expired_at AS "expiredAt",row_version AS "rowVersion"`,
        [expiredAt, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "manager_relation.expired", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 查询业务角色() {
    const q = await this.pool.query(
      `SELECT r.id::text,r.role_code AS "roleCode",r.role_name AS "roleName",r.domain_code AS "domainCode",
         r.category,r.status_code AS "statusCode",r.row_version AS "rowVersion",
         r.linked_certification_template_id::text AS "linkedCertificationTemplateId",
         t.template_name AS "linkedCertificationTemplateName"
       FROM org.business_roles r
       LEFT JOIN org.certification_templates t ON t.id=r.linked_certification_template_id
       ORDER BY r.role_code`,
    );
    return { items: q.rows };
  }
  async 新建业务角色(input: Record<string, unknown>, actor: 组织操作人) {
    const linkedTemplate = 可选标识(input, "linkedCertificationTemplateId");
    return this.写入(
      'INSERT INTO org.business_roles(role_code,role_name,domain_code,category,linked_certification_template_id,created_by_user_id) VALUES($1,$2,$3,$4,$5::uuid,$6::uuid) RETURNING id::text,role_code AS "roleCode",role_name AS "roleName",linked_certification_template_id::text AS "linkedCertificationTemplateId",row_version AS "rowVersion"',
      [
        文本(input, "roleCode"),
        文本(input, "roleName"),
        枚举(input, "domainCode", ["internal", "channel"]),
        枚举(
          input,
          "category",
          [
            "sales",
            "pre_sales",
            "post_sales",
            "tech_engineer",
            "business_assistant",
            "manager",
            "other",
          ],
          "other",
        ),
        linkedTemplate,
      ],
      actor,
      "business_role.created",
    );
  }
  async 更新业务角色(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.business_roles", id);
      if (input.domainCode !== undefined && input.domainCode !== before.domain_code)
        throw new 应用错误(
          "ORG_BUSINESS_ROLE_DOMAIN_IMMUTABLE",
          "业务角色创建后不能变更所属域。",
          409,
        );
      const r = await db.query(
        `UPDATE org.business_roles SET role_name=$1,category=$2,description=$3,
           linked_certification_template_id=$4::uuid,updated_at=now(),row_version=row_version+1
         WHERE id=$5::uuid AND row_version=$6
         RETURNING id::text AS id,role_code AS "roleCode",role_name AS "roleName",
           domain_code AS "domainCode",category,status_code AS "statusCode",
           linked_certification_template_id::text AS "linkedCertificationTemplateId",
           row_version AS "rowVersion"`,
        [
          文本(input, "roleName", before.role_name),
          枚举(
            input,
            "category",
            [
              "sales",
              "pre_sales",
              "post_sales",
              "tech_engineer",
              "business_assistant",
              "manager",
              "other",
            ],
            before.category,
          ),
          可选文本默认(input, "description", before.description),
          标识默认(input, "linkedCertificationTemplateId", before.linked_certification_template_id),
          id,
          版本(input),
        ],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "business_role.updated", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 更新业务角色状态(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.business_roles", id);
      const r = await db.query(
        `UPDATE org.business_roles SET status_code=$1,updated_at=now(),row_version=row_version+1
         WHERE id=$2::uuid AND row_version=$3
         RETURNING id::text AS id,status_code AS "statusCode",row_version AS "rowVersion"`,
        [枚举(input, "statusCode", ["active", "disabled"]), id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      await 审计(db, actor, user, "business_role.status_changed", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 查询成员业务角色(
    筛选: {
      businessRoleId?: string;
      staffAssignmentId?: string;
      partnerMemberId?: string;
    } = {},
  ) {
    const q = await this.pool.query(
      `SELECT m.id::text AS id,m.business_role_id::text AS "businessRoleId",b.role_code AS "roleCode",
         b.role_name AS "roleName",b.domain_code AS "domainCode",
         m.staff_assignment_id::text AS "staffAssignmentId",m.partner_member_id::text AS "partnerMemberId",
         COALESCE(internal_user.id,channel_user.id)::text AS "userId",
         COALESCE(internal_user.display_name,channel_user.display_name) AS "displayName",
         m.is_primary_display AS "isPrimaryDisplay",m.effective_at AS "effectiveAt",
         m.expired_at AS "expiredAt",m.row_version AS "rowVersion",
         m.source_code AS "sourceCode",m.certification_id::text AS "certificationId",
         ct.template_name AS "certificationTemplateName"
       FROM org.member_business_roles m
       LEFT JOIN org.member_certifications mc ON mc.id=m.certification_id
       LEFT JOIN org.certification_templates ct ON ct.id=mc.certification_template_id
       JOIN org.business_roles b ON b.id=m.business_role_id
       LEFT JOIN org.staff_assignments assignment ON assignment.id=m.staff_assignment_id
       LEFT JOIN iam.users internal_user ON internal_user.id=assignment.user_id
       LEFT JOIN channel.partner_members member ON member.id=m.partner_member_id
       LEFT JOIN iam.users channel_user ON channel_user.id=member.user_id
       WHERE ($1::uuid IS NULL OR m.business_role_id=$1::uuid)
         AND ($2::uuid IS NULL OR m.staff_assignment_id=$2::uuid)
         AND ($3::uuid IS NULL OR m.partner_member_id=$3::uuid)
       ORDER BY b.role_code, m.expired_at NULLS FIRST, m.effective_at DESC`,
      [筛选.businessRoleId || null, 筛选.staffAssignmentId || null, 筛选.partnerMemberId || null],
    );
    return { items: q.rows };
  }
  async 指派成员业务角色(input: Record<string, unknown>, actor: 组织操作人) {
    const businessRoleId = 标识(input, "businessRoleId");
    const staffAssignmentId = 可选标识(input, "staffAssignmentId");
    const partnerMemberId = 可选标识(input, "partnerMemberId");
    if ((staffAssignmentId ? 1 : 0) + (partnerMemberId ? 1 : 0) !== 1)
      throw new 应用错误(
        "ORG_MEMBER_ROLE_TARGET_INVALID",
        "业务角色必须且只能关联一条内部任职或渠道成员关系。",
        400,
      );
    const effectiveAt = 可选时间(input, "effectiveAt") || new Date().toISOString();
    const expiredAt = 可选时间(input, "expiredAt");
    if (expiredAt && 时间毫秒(expiredAt) <= 时间毫秒(effectiveAt))
      throw new 应用错误("ORG_MEMBER_ROLE_INVALID", "成员业务角色到期时间必须晚于生效时间。", 409);
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      const role = await 锁定(db, "org.business_roles", businessRoleId);
      if (role.status_code !== "active")
        throw new 应用错误("ORG_BUSINESS_ROLE_DISABLED", "已停用的业务角色不能再指派。", 409);
      const member = await 锁定业务角色成员(db, staffAssignmentId, partnerMemberId);
      if (role.domain_code !== member.domainCode)
        throw new 应用错误(
          "ORG_MEMBER_ROLE_DOMAIN_MISMATCH",
          "内部与渠道业务角色不能跨域指派。",
          409,
        );
      校验关系有效期(member, effectiveAt, expiredAt, "成员关系");
      await 锁定成员业务角色范围(db, staffAssignmentId, partnerMemberId);
      if (
        ["internal_sales", "internal_technical", "channel_sales", "channel_technical"].includes(
          String(role.role_code),
        )
      ) {
        const current = await db.query<{ business_role_id: string }>(
          `SELECT m.business_role_id::text
           FROM org.member_business_roles m
           JOIN org.business_roles b ON b.id=m.business_role_id
           WHERE m.expired_at IS NULL
             AND (($1::uuid IS NOT NULL AND m.staff_assignment_id=$1::uuid)
               OR ($2::uuid IS NOT NULL AND m.partner_member_id=$2::uuid))
             AND b.role_code IN ('internal_sales','internal_technical','channel_sales','channel_technical')
           FOR UPDATE OF m`,
          [staffAssignmentId, partnerMemberId],
        );
        if (current.rows.some((item) => item.business_role_id === businessRoleId))
          throw new 应用错误("ORG_MEMBER_ROLE_UNCHANGED", "当前人员已经是所选业务角色。", 409);
        await db.query(
          `UPDATE org.member_business_roles m
           SET expired_at=GREATEST(now(),m.effective_at+interval '1 millisecond'),
               row_version=m.row_version+1
           FROM org.business_roles b
           WHERE b.id=m.business_role_id AND m.expired_at IS NULL
             AND (($1::uuid IS NOT NULL AND m.staff_assignment_id=$1::uuid)
               OR ($2::uuid IS NOT NULL AND m.partner_member_id=$2::uuid))
             AND b.role_code IN ('internal_sales','internal_technical','channel_sales','channel_technical')`,
          [staffAssignmentId, partnerMemberId],
        );
      }
      await 校验成员业务角色不重叠(db, {
        businessRoleId,
        staffAssignmentId,
        partnerMemberId,
        effectiveAt,
        expiredAt,
        isPrimaryDisplay: 布尔(input, "isPrimaryDisplay", false),
      });
      const r = await db.query(
        `INSERT INTO org.member_business_roles(
           business_role_id,staff_assignment_id,partner_member_id,is_primary_display,effective_at,expired_at,created_by_user_id
         ) VALUES($1::uuid,$2::uuid,$3::uuid,$4,$5::timestamptz,$6::timestamptz,$7::uuid)
         RETURNING id::text AS id,business_role_id::text AS "businessRoleId",
           staff_assignment_id::text AS "staffAssignmentId",partner_member_id::text AS "partnerMemberId",
           is_primary_display AS "isPrimaryDisplay",effective_at AS "effectiveAt",expired_at AS "expiredAt",
           row_version AS "rowVersion"`,
        [
          businessRoleId,
          staffAssignmentId,
          partnerMemberId,
          布尔(input, "isPrimaryDisplay", false),
          effectiveAt,
          expiredAt,
          user,
        ],
      );
      // D-02：这里只记录业务身份，绝不自动写入 IAM 权限或权限角色映射。
      await 审计(db, actor, user, "member_business_role.assigned", r.rows[0].id, r.rows[0]);
      return r.rows[0];
    });
  }
  async 结束成员业务角色(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.member_business_roles", id);
      if (before.expired_at)
        throw new 应用错误("ORG_MEMBER_ROLE_INVALID", "成员业务角色已到期。", 409);
      const expiredAt = 可选时间(input, "expiredAt") || new Date().toISOString();
      if (时间毫秒(expiredAt) <= 时间毫秒(before.effective_at))
        throw new 应用错误("ORG_MEMBER_ROLE_INVALID", "到期时间必须晚于生效时间。", 409);
      const r = await db.query(
        `UPDATE org.member_business_roles SET expired_at=$1::timestamptz,row_version=row_version+1
         WHERE id=$2::uuid AND expired_at IS NULL AND row_version=$3
         RETURNING id::text AS id,expired_at AS "expiredAt",row_version AS "rowVersion"`,
        [expiredAt, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const user = await this.操作人(db, actor);
      // D-02：到期只结束业务角色事实，不自动撤销 IAM 权限。
      await 审计(db, actor, user, "member_business_role.expired", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 查询证书模板(筛选: {
    category?: string;
    family?: string;
    level?: string;
    directionCode?: string;
  } = {}) {
    const q = await this.pool.query(
      `SELECT id::text,template_code AS "templateCode",template_name AS "templateName",
              category,issuer_name AS "issuerName",validity_months AS "validityMonths",
              certification_family AS "certificationFamily",
              certification_level AS "certificationLevel",
              direction_code AS "directionCode",direction_name AS "directionName",
              product_family AS "productFamily",
              certification_product_name AS "certificationProductName",
              is_legacy AS "isLegacy",
              status_code AS "statusCode",row_version AS "rowVersion",
              COALESCE(products.items,'[]'::jsonb) AS products
         FROM org.certification_templates t
         LEFT JOIN LATERAL (
           SELECT jsonb_agg(jsonb_build_object(
             'refType',p.product_ref_type,
             'refId',COALESCE(NULLIF(p.product_code,''),p.product_ref_id::text),
             'code',COALESCE(p.product_code,''),
             'name',p.product_name
           ) ORDER BY p.product_ref_type,p.product_name) AS items
           FROM org.certification_template_products p
           WHERE p.certification_template_id=t.id
         ) products ON true
        WHERE ($1::text IS NULL OR category=$1::text)
          AND ($2::text IS NULL OR certification_family=$2::text)
          AND ($3::text IS NULL OR certification_level=$3::text)
          AND ($4::text IS NULL OR direction_code=$4::text)
        ORDER BY template_code`,
      [筛选.category || null, 筛选.family || null, 筛选.level || null, 筛选.directionCode || null],
    );
    return { items: q.rows };
  }
  async 新建证书模板(input: Record<string, unknown>, actor: 组织操作人) {
    const 产品引用 = 读取证书产品引用(input);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      const 产品 = await 解析证书产品(db, 产品引用);
      const 认证族 = 读取认证族(
        可选文本(input, "certificationFamily") || 可选文本(input, "family"),
        "other",
      );
      const 等级 = 可选文本(input, "certificationLevel") || 可选文本(input, "level") || 等级列表(认证族)[0] || "";
      const 方向 = 读取模板方向(input, 认证族);
      const r = await db.query(
        `INSERT INTO org.certification_templates(
           template_code,template_name,category,issuer_name,validity_months,created_by_user_id,
           certification_family,certification_level,direction_code,direction_name,product_family,
           certification_product_name,is_legacy
         ) VALUES($1,$2,$3,$4,$5,$6::uuid,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id::text,template_code AS "templateCode",template_name AS "templateName",
           category,issuer_name AS "issuerName",validity_months AS "validityMonths",
           certification_family AS "certificationFamily",certification_level AS "certificationLevel",
           direction_code AS "directionCode",direction_name AS "directionName",
           product_family AS "productFamily",certification_product_name AS "certificationProductName",
           is_legacy AS "isLegacy",
           status_code AS "statusCode",row_version AS "rowVersion"`,
        [
          文本(input, "templateCode"),
          文本(input, "templateName"),
          读取证书类别(input, "other"),
          可选文本(input, "issuerName"),
          可选正整数(input, "validityMonths") ?? 24,
          操作人,
          认证族,
          等级 || null,
          方向.code || null,
          方向.name || null,
          方向.productFamily || null,
          可选文本(input, "certificationProductName") || 方向.productName || null,
          读取布尔值(input, "isLegacy"),
        ],
      );
      const 模板 = r.rows[0]!;
      await 保存证书模板产品(db, 模板.id, 产品);
      await 审计(db, actor, 操作人, "certification_template.created", 模板.id, {
        ...模板,
        products: 产品,
      });
      return { ...模板, products: 产品 };
    });
  }
  async 更新证书模板(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const before = await 锁定(db, "org.certification_templates", id);
      const 产品 = await 解析证书产品(db, 读取证书产品引用(input));
      const 认证族 = 读取认证族(
        可选文本(input, "certificationFamily") || before.certification_family,
        "other",
      );
      const 等级 =
        可选文本(input, "certificationLevel") || before.certification_level || 等级列表(认证族)[0] || "";
      const 方向 = 读取模板方向(input, 认证族, before);
      const r = await db.query(
        `UPDATE org.certification_templates
            SET template_name=$1,category=$2,issuer_name=$3,validity_months=$4,
                certification_family=$7,certification_level=$8,direction_code=$9,
                direction_name=$10,product_family=$11,certification_product_name=$13,
                is_legacy=$12,updated_at=now(),row_version=row_version+1
          WHERE id=$5::uuid AND row_version=$6
          RETURNING id::text,template_code AS "templateCode",template_name AS "templateName",
                    category,issuer_name AS "issuerName",validity_months AS "validityMonths",
                    certification_family AS "certificationFamily",certification_level AS "certificationLevel",
                    direction_code AS "directionCode",direction_name AS "directionName",
                    product_family AS "productFamily",certification_product_name AS "certificationProductName",
                    is_legacy AS "isLegacy",
                    status_code AS "statusCode",row_version AS "rowVersion"`,
        [
          文本(input, "templateName", before.template_name),
          读取证书类别(input, before.category),
          可选文本默认(input, "issuerName", before.issuer_name),
          可选正整数(input, "validityMonths") ?? before.validity_months ?? 24,
          id,
          版本(input),
          认证族,
          等级 || null,
          方向.code || null,
          方向.name || null,
          方向.productFamily || null,
          读取布尔值(input, "isLegacy", Boolean(before.is_legacy)),
          可选文本(input, "certificationProductName") || before.certification_product_name || null,
        ],
      );
      if (!r.rows[0]) throw 冲突();
      await 保存证书模板产品(db, id, 产品);
      const user = await this.操作人(db, actor);
      const 更新后 = { ...r.rows[0], products: 产品 };
      await 审计(db, actor, user, "certification_template.updated", id, 更新后, before);
      return 更新后;
    });
  }
  async 查询成员证书(
    userId?: string,
    筛选: {
      orgUnitId?: string;
      partnerId?: string;
      regionId?: string;
      category?: string;
      family?: string;
      level?: string;
      directionCode?: string;
      issueStatus?: string;
      templateName?: string;
      partnerIds?: string[];
    } = {},
  ) {
    const { rows } = await this.pool.query(
      `SELECT c.id::text AS "id",c.user_id::text AS "userId",u.display_name AS "displayName",
              u.username::text AS "username",
              t.id::text AS "certificationTemplateId",t.template_code AS "templateCode",
              t.template_name AS "templateName",t.category AS "category",
              t.certification_family AS "certificationFamily",
              t.certification_level AS "certificationLevel",
              t.direction_code AS "directionCode",t.direction_name AS "directionName",
              t.product_family AS "productFamily",
              t.certification_product_name AS "certificationProductName",
              t.is_legacy AS "isLegacy",
              t.issuer_name AS "templateIssuerName",
              c.certificate_no AS "certificateNo",c.issuer_name AS "issuerName",
              c.issued_on AS "issuedOn",c.expires_on AS "expiresOn",c.status_code AS "statusCode",
              c.issue_status_code AS "issueStatusCode",
              c.exam_written_score AS "examWrittenScore",
              c.exam_interview_score AS "examInterviewScore",
              c.issue_batch AS "issueBatch",
              c.certification_region AS "certificationRegion",
              c.source_code AS "sourceCode",c.import_remark AS "importRemark",
              c.revoke_reason AS "revokeReason",c.row_version AS "rowVersion",
              ia.org_unit_id::text AS "orgUnitId",ou.unit_name AS "orgUnitName",
              COALESCE(c.partner_id,pm.partner_id)::text AS "partnerId",
              COALESCE(c.partner_name_snapshot,pp.partner_name) AS "partnerName",
              reg.region_name AS "regionName",
              role.role_code AS "businessRoleCode",role.role_name AS "businessRoleName",
              COALESCE(products.items,'[]'::jsonb) AS products
       FROM org.member_certifications c
       JOIN iam.users u ON u.id=c.user_id
       JOIN org.certification_templates t ON t.id=c.certification_template_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'refType',p.product_ref_type,
           'refId',COALESCE(NULLIF(p.product_code,''),p.product_ref_id::text),
           'code',COALESCE(p.product_code,''),'name',p.product_name
         ) ORDER BY p.product_ref_type,p.product_name) AS items
         FROM org.certification_template_products p
         WHERE p.certification_template_id=t.id
       ) products ON true
       LEFT JOIN LATERAL (
         SELECT org_unit_id FROM org.staff_assignments WHERE user_id=c.user_id AND expired_at IS NULL
         ORDER BY is_primary DESC, effective_at DESC LIMIT 1
       ) ia ON true
       LEFT JOIN org.org_units ou ON ou.id=ia.org_unit_id
       LEFT JOIN LATERAL (
         SELECT partner_id FROM channel.partner_members
         WHERE user_id=c.user_id AND status_code='active' AND archived_at IS NULL
         ORDER BY started_at DESC LIMIT 1
       ) pm ON true
       LEFT JOIN channel.partners pp ON pp.id=COALESCE(c.partner_id,pm.partner_id)
       LEFT JOIN org.regions reg ON reg.id=pp.region_id
       LEFT JOIN LATERAL (
         SELECT b.role_code,b.role_name
         FROM channel.partner_members role_pm
         JOIN org.member_business_roles mbr ON mbr.partner_member_id=role_pm.id
         JOIN org.business_roles b ON b.id=mbr.business_role_id
         WHERE role_pm.user_id=c.user_id AND role_pm.status_code='active'
           AND role_pm.archived_at IS NULL AND mbr.expired_at IS NULL
           AND b.domain_code='channel'
         ORDER BY mbr.is_primary_display DESC,mbr.effective_at DESC
         LIMIT 1
       ) role ON true
       WHERE ($1::uuid IS NULL OR c.user_id=$1::uuid)
         AND ($2::uuid IS NULL OR EXISTS (
           SELECT 1
           FROM org.staff_assignments sa
           JOIN org.org_units sau ON sau.id=sa.org_unit_id
           WHERE sa.user_id=c.user_id AND sa.expired_at IS NULL
             AND sau.path_code <@ (SELECT path_code FROM org.org_units WHERE id=$2::uuid)
         ))
         AND ($3::uuid IS NULL OR EXISTS (
           SELECT 1 FROM channel.partner_members cpm
           WHERE cpm.user_id=c.user_id AND cpm.partner_id=$3::uuid
             AND cpm.status_code='active' AND cpm.archived_at IS NULL
         ))
         AND ($4::uuid IS NULL OR EXISTS (
           SELECT 1
           FROM channel.partner_members cpm
           JOIN channel.partners cp ON cp.id=cpm.partner_id
           WHERE cpm.user_id=c.user_id AND cpm.status_code='active' AND cpm.archived_at IS NULL
             AND cp.region_id IN (
               WITH RECURSIVE 子树 AS (
                 SELECT id FROM org.regions WHERE id=$4::uuid
                 UNION ALL
                 SELECT r.id FROM org.regions r JOIN 子树 ON r.parent_region_id=子树.id
               )
               SELECT id FROM 子树
             )
         ))
         AND ($5::text IS NULL OR t.category=$5::text)
         AND ($6::text IS NULL OR t.template_name ILIKE '%' || $6::text || '%')
         AND ($7::uuid[] IS NULL OR EXISTS (
           SELECT 1 FROM channel.partner_members cpm
           WHERE cpm.user_id=c.user_id AND cpm.partner_id=ANY($7::uuid[])
             AND cpm.status_code='active' AND cpm.archived_at IS NULL
         ))
         AND ($8::text IS NULL OR t.certification_family=$8::text)
         AND ($9::text IS NULL OR t.certification_level=$9::text)
         AND ($10::text IS NULL OR t.direction_code=$10::text)
         AND ($11::text IS NULL OR c.issue_status_code=$11::text)
       ORDER BY c.expires_on NULLS LAST`,
      [
        userId || null,
        筛选.orgUnitId || null,
        筛选.partnerId || null,
        筛选.regionId || null,
        筛选.category || null,
        筛选.templateName || null,
        筛选.partnerIds && 筛选.partnerIds.length ? 筛选.partnerIds : null,
        筛选.family || null,
        筛选.level || null,
        筛选.directionCode || null,
        筛选.issueStatus || null,
      ],
    );
    return { items: rows };
  }
  async 读取证书伙伴范围(username: string) {
    const r = await this.pool.query<{ partnerIds: string[] }>(
      `WITH RECURSIVE 区域树 AS (
         SELECT r.id FROM org.regions r
         JOIN iam.users u ON u.region_id=r.id
         WHERE lower(u.username::text)=lower($1)
         UNION ALL
         SELECT child.id FROM org.regions child JOIN 区域树 parent ON child.parent_region_id=parent.id
       )
       SELECT COALESCE(array_agg(DISTINCT p.id::text), ARRAY[]::text[]) AS "partnerIds"
       FROM channel.partners p
       WHERE p.status_code='active' AND p.region_id IN (SELECT id FROM 区域树)`,
      [username],
    );
    return r.rows[0]?.partnerIds || [];
  }
  async 查询证书导入行(rows: Record<string, unknown>[], partnerIds?: string[]) {
    const 结果 = await 解析证书导入数据(this.pool, rows, partnerIds, false);
    return {
      total: 结果.length,
      valid: 结果.filter((行) => 行.errors.length === 0).length,
      invalid: 结果.filter((行) => 行.errors.length > 0).length,
      rows: 结果,
    };
  }
  async 执行证书导入(
    rows: Record<string, unknown>[],
    actor: 组织操作人,
    partnerIds?: string[],
  ) {
    return this.事务(
      async (db) => {
        const 操作人 = await this.操作人(db, actor);
        const 解析结果 = await 解析证书导入数据(db, rows, partnerIds, true);
        const 错误行 = 解析结果.filter((行) => 行.errors.length > 0);
        let 新增 = 0;
        let 更新 = 0;
        for (const 行 of 解析结果) {
          if (行.errors.length || !行.userId || !行.templateId) continue;
          if (行.existingCertificationId) {
            const 更新结果 = await db.query(
              `UPDATE org.member_certifications
               SET issued_on=COALESCE($1::date,issued_on),expires_on=$2::date,
                 certificate_no=COALESCE($3,certificate_no),updated_at=now(),row_version=row_version+1
               WHERE id=$4::uuid AND status_code='active'`,
              [行.issuedOn || null, 行.expiresOn || null, 行.certificateNo || null, 行.existingCertificationId],
            );
            if (更新结果.rowCount !== 1) {
              行.errors.push("有效证书状态已变化，请刷新后重试。");
              continue;
            }
            await 审计(db, actor, 操作人, "certification.extended", 行.existingCertificationId, 行);
            更新 += 1;
          } else {
            const 新增结果 = await db.query<{ id: string }>(
              `INSERT INTO org.member_certifications(
                 user_id,certification_template_id,certificate_no,issuer_name,issued_on,expires_on,created_by_user_id
               ) VALUES($1::uuid,$2::uuid,$3,$4,$5::date,$6::date,$7::uuid)
               RETURNING id::text AS id`,
              [
                行.userId,
                行.templateId,
                行.certificateNo || null,
                行.templateIssuerName || null,
                行.issuedOn,
                行.expiresOn || null,
                操作人,
              ],
            );
            await 审计(db, actor, 操作人, "certification.issued", 新增结果.rows[0]?.id || null, 行);
            新增 += 1;
          }
        }
        return {
          success: 新增 + 更新,
          created: 新增,
          updated: 更新,
          failed: 错误行.length,
          errors: 错误行,
        };
      },
      { serializable: true },
    );
  }
  async 预览认证体系表(内容: Buffer, partnerIds?: string[]): Promise<认证体系预览> {
    const 解析 = 解析认证体系工作簿(内容);
    const 已见编号 = new Set<string>();
    const 行结果: 认证体系预览行[] = [];
    let matched = 0;
    let willCreate = 0;
    let willUpdate = 0;
    let willCreateAccounts = 0;
    const 已用登录名 = await 载入已用登录名(this.pool);
    const 待建账号 = new Map<
      string,
      { displayName: string; username: string; partnerName: string }
    >();
    let skippedNoPartner = 0;
    let skippedNoMember = 0;
    let skippedOther = 0;
    const 预览行 = [...解析.rows].sort(
      (甲, 乙) =>
        (甲.issuedOn || "").localeCompare(乙.issuedOn || "") || 甲.rowIndex - 乙.rowIndex,
    );
    for (const 行 of 预览行) {
      const 匹配 = await 匹配体系渠道成员(this.pool, 行, partnerIds);
      const 模板 = await 查找体系模板(this.pool, 行);
      const errors = 匹配.errors.filter((错误) => !错误.startsWith("未匹配渠道成员"));
      if (行.dataError) errors.push(行.dataError);
      if (行.certificateNo) {
        if (已见编号.has(行.certificateNo)) errors.push("证书编号在文件内重复，导入时将跳过。");
        else 已见编号.add(行.certificateNo);
      }
      let action: 认证体系预览行["action"] = "新增";
      let plannedUsername = "";
      if (!匹配.partnerId) {
        action = "跳过";
        skippedNoPartner += 1;
      } else if (!匹配.userId) {
        const 非活跃 = errors.length
          ? null
          : await 查找非活跃渠道同名成员(this.pool, 匹配.partnerId, 行.name);
        if (errors.length || 非活跃) {
          action = "跳过";
          skippedOther += 1;
          if (非活跃)
            errors.push(
              `同名成员「${非活跃.displayName}」已存在但未启用（账号：${非活跃.username}），请先恢复账号或人工处理。`,
            );
        } else {
          action = "新建账号";
          willCreate += 1;
          matched += 1;
          const 账号键 = `${匹配.partnerId}|${行.name}`;
          const 已计划 = 待建账号.get(账号键);
          if (已计划) {
            plannedUsername = 已计划.username;
          } else {
            plannedUsername = 生成姓名登录名(行.name, 已用登录名);
            待建账号.set(账号键, {
              displayName: 行.name,
              username: plannedUsername,
              partnerName: 匹配.partnerName,
            });
          }
        }
      } else if (errors.length) {
        action = "跳过";
        skippedOther += 1;
      } else {
        const 现有 = await 查找现有体系证书(this.pool, 匹配.userId, 模板?.id || "");
        if (现有) {
          action = "更新";
          willUpdate += 1;
        } else {
          action = "新增";
          willCreate += 1;
        }
        matched += 1;
      }
      行结果.push({
        ...行,
        partnerId: 匹配.partnerId,
        matchedPartnerName: 匹配.partnerName,
        userId: 匹配.userId,
        matchedMemberName: 匹配.userName,
        templateId: 模板?.id || "",
        templateCode: 模板?.templateCode || 模板编码(行.level, 行.directionCode, 行.isLegacy),
        templateName: 模板?.templateName || 模板名称(行.level, 行.directionName, 行.isLegacy),
        plannedUsername,
        action,
        errors,
      });
    }
    willCreateAccounts = 待建账号.size;
    return {
      total: 解析.rows.length,
      matched,
      willCreate,
      willUpdate,
      willCreateAccounts,
      skippedNoPartner,
      skippedNoMember,
      skippedOther,
      sheetCount: 解析.sheetCount,
      skippedSheets: 解析.skippedSheets,
      plannedAccounts: [...待建账号.values()],
      rows: [...行结果]
        .sort((甲, 乙) => Number(甲.action === "跳过") - Number(乙.action === "跳过"))
        .slice(0, 300),
    };
  }
  async 执行认证体系表导入(
    内容: Buffer,
    actor: 组织操作人,
    partnerIds?: string[],
  ): Promise<认证体系导入结果> {
    const 解析 = 解析认证体系工作簿(内容);
    return this.事务(
      async (db) => {
        const 操作人 = await this.操作人(db, actor);
        const 已用登录名 = await 载入已用登录名(db);
        const 已见编号 = new Set<string>();
        let created = 0;
        let updated = 0;
        let skipped = 0;
        const createdAccounts: 认证体系导入结果["createdAccounts"] = [];
        const errors: 认证体系导入结果["errors"] = [];
        const 导入行 = [...解析.rows].sort(
          (甲, 乙) =>
            (甲.issuedOn || "").localeCompare(乙.issuedOn || "") || 甲.rowIndex - 乙.rowIndex,
        );
        for (const 行 of 导入行) {
          await db.query("SAVEPOINT cert_import_row");
          let 本行成功 = true;
          try {
            const 匹配 = await 匹配体系渠道成员(db, 行, partnerIds);
            if (!匹配.partnerId) {
              skipped += 1;
              errors.push({ rowIndex: 行.rowIndex, sheetName: 行.sheetName, name: 行.name, message: "未匹配渠道商，已跳过。" });
              continue;
            }
            if (行.dataError) {
              skipped += 1;
              errors.push({ rowIndex: 行.rowIndex, sheetName: 行.sheetName, name: 行.name, message: 行.dataError });
              continue;
            }
            if (行.certificateNo) {
              if (已见编号.has(行.certificateNo)) {
                skipped += 1;
                errors.push({ rowIndex: 行.rowIndex, sheetName: 行.sheetName, name: 行.name, message: "证书编号在文件内重复，已跳过。" });
                continue;
              }
              已见编号.add(行.certificateNo);
            }
            if (!匹配.userId) {
              const 非活跃 = await 查找非活跃渠道同名成员(db, 匹配.partnerId, 行.name);
              if (非活跃) {
                skipped += 1;
                errors.push({
                  rowIndex: 行.rowIndex,
                  sheetName: 行.sheetName,
                  name: 行.name,
                  message: `同名成员「${非活跃.displayName}」已存在但未启用（账号：${非活跃.username}），请先恢复账号或人工处理。`,
                });
                continue;
              }
              const 新账号 = await 创建导入技术账号(
                db,
                匹配.partnerId,
                匹配.partnerName,
                行.name,
                操作人,
                actor,
                已用登录名,
              );
              if (!新账号) {
                skipped += 1;
                errors.push({
                  rowIndex: 行.rowIndex,
                  sheetName: 行.sheetName,
                  name: 行.name,
                  message: "无法自动创建技术员工账号，已跳过。",
                });
                continue;
              }
              匹配.userId = 新账号.userId;
              匹配.userName = 新账号.displayName;
              if (新账号.initialPassword) {
                createdAccounts.push({
                  displayName: 新账号.displayName,
                  username: 新账号.username,
                  partnerName: 匹配.partnerName,
                  initialPassword: 新账号.initialPassword,
                });
              }
            }
            const 模板 = await 创建或查找体系模板(db, 行, 操作人);
            const 现有 = await 查找现有体系证书(db, 匹配.userId, 模板.id);
            if (现有?.statusCode === "revoked") {
              skipped += 1;
              errors.push({ rowIndex: 行.rowIndex, sheetName: 行.sheetName, name: 行.name, message: "该证书已撤销，不自动恢复。" });
              continue;
            }
            if (await 查找证书编号占用(db, 行.certificateNo, 匹配.userId)) {
              skipped += 1;
              errors.push({ rowIndex: 行.rowIndex, sheetName: 行.sheetName, name: 行.name, message: "证书编号已被其他成员使用。" });
              continue;
            }
            const 状态 = 行.issueStatusCode === "pending_issue" ? "pending" : "active";
            if (现有?.id) {
              await db.query(
                `UPDATE org.member_certifications
                 SET certification_template_id=$2::uuid,certificate_no=$3,issuer_name=$4,
                   issued_on=$5::date,expires_on=$6::date,status_code=$7,issue_status_code=$8,
                   exam_written_score=$9,exam_interview_score=$10,issue_batch=$11,
                   certification_region=$12,partner_id=$13::uuid,partner_name_snapshot=$14,
                   source_code='excel_import',import_remark=$15,updated_at=now(),row_version=row_version+1
                 WHERE id=$1::uuid`,
                [
                  现有.id,
                  模板.id,
                  行.certificateNo || null,
                  模板.issuerName || "联软科技",
                  行.issuedOn,
                  行.expiresOn,
                  状态,
                  行.issueStatusCode,
                  行.writtenScore,
                  行.interviewScore,
                  行.issueBatch || null,
                  行.region || null,
                  匹配.partnerId,
                  匹配.partnerName,
                  行.remark || null,
                ],
              );
              await 审计(db, actor, 操作人, "certification.import_updated", 现有.id, { ...行, ...匹配 });
              updated += 1;
            } else {
              const 新增结果 = await db.query<{ id: string }>(
                `INSERT INTO org.member_certifications(
                   user_id,certification_template_id,certificate_no,issuer_name,issued_on,expires_on,
                   created_by_user_id,status_code,issue_status_code,exam_written_score,exam_interview_score,
                   issue_batch,certification_region,partner_id,partner_name_snapshot,source_code,import_remark
                 ) VALUES($1::uuid,$2::uuid,$3,$4,$5::date,$6::date,$7::uuid,$8,$9,$10,$11,$12,$13,$14::uuid,$15,'excel_import',$16)
                 RETURNING id::text AS id`,
                [
                  匹配.userId,
                  模板.id,
                  行.certificateNo || null,
                  模板.issuerName || "联软科技",
                  行.issuedOn,
                  行.expiresOn,
                  操作人,
                  状态,
                  行.issueStatusCode,
                  行.writtenScore,
                  行.interviewScore,
                  行.issueBatch || null,
                  行.region || null,
                  匹配.partnerId,
                  匹配.partnerName,
                  行.remark || null,
                ],
              );
              await 审计(db, actor, 操作人, "certification.imported", 新增结果.rows[0]?.id || null, {
                ...行,
                ...匹配,
              });
              created += 1;
            }
          } catch (错误) {
            本行成功 = false;
            skipped += 1;
            errors.push({
              rowIndex: 行.rowIndex,
              sheetName: 行.sheetName,
              name: 行.name,
              message: 错误 instanceof Error ? 错误.message : "导入失败。",
            });
          } finally {
            if (本行成功) await db.query("RELEASE SAVEPOINT cert_import_row");
            else await db.query("ROLLBACK TO SAVEPOINT cert_import_row");
          }
        }
        return {
          created,
          updated,
          skipped,
          failed: errors.length,
          errors: errors.slice(0, 500),
          createdAccounts,
        };
      },
      { serializable: true },
    );
  }
  async 颁发证书(
    userId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ) {
    const templateId = 标识(input, "certificationTemplateId");
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 校验用户证书维护范围(db, userId, partnerIds);
      await 校验可颁发证书(db, userId, templateId);
      const 模板 = await db.query<{ validityMonths: number | null; issuerName: string | null }>(
        `SELECT validity_months AS "validityMonths",issuer_name AS "issuerName"
         FROM org.certification_templates WHERE id=$1::uuid`,
        [templateId],
      );
      const 颁发日期 = 可选日期(input, "issuedOn") || new Date().toISOString().slice(0, 10);
      const 到期日期 =
        可选日期(input, "expiresOn") ||
        (模板.rows[0]?.validityMonths
          ? 按月份增加日期(颁发日期, 模板.rows[0].validityMonths)
          : "");
      const 渠道 = await db.query<{ partnerId: string; partnerName: string }>(
        `SELECT p.id::text AS "partnerId",p.partner_name AS "partnerName"
         FROM channel.partner_members pm
         JOIN channel.partners p ON p.id=pm.partner_id
         WHERE pm.user_id=$1::uuid AND pm.status_code='active' AND pm.archived_at IS NULL
         ORDER BY pm.is_primary DESC,pm.updated_at DESC LIMIT 1`,
        [userId],
      );
      const r = await db.query(
        `INSERT INTO org.member_certifications(
           user_id,certification_template_id,certificate_no,issuer_name,issued_on,expires_on,created_by_user_id,
           issue_status_code,exam_written_score,exam_interview_score,issue_batch,certification_region,
           partner_id,partner_name_snapshot,source_code,import_remark
         ) VALUES($1::uuid,$2::uuid,$3,$4,$5::date,$6::date,$7::uuid,$8,$9,$10,$11,$12,$13::uuid,$14,$15,$16)
         RETURNING id::text,row_version AS "rowVersion"`,
        [
          userId,
          templateId,
          可选文本(input, "certificateNo"),
          可选文本(input, "issuerName") || 模板.rows[0]?.issuerName || null,
          颁发日期,
          到期日期 || null,
          操作人,
          可选文本(input, "issueStatusCode") || "issued",
          可选数字(input, "examWrittenScore"),
          可选数字(input, "examInterviewScore"),
          可选文本(input, "issueBatch"),
          可选文本(input, "certificationRegion"),
          可选文本(input, "partnerId") || 渠道.rows[0]?.partnerId || null,
          可选文本(input, "partnerNameSnapshot") || 渠道.rows[0]?.partnerName || null,
          可选文本(input, "sourceCode") || "manual",
          可选文本(input, "importRemark"),
        ],
      );
      const 证书 = r.rows[0];
      await 审计(db, actor, 操作人, "certification.issued", 证书.id, 证书);
      return 证书;
    });
  }
  async 延期证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ) {
    return this.事务(async (db) => {
      const 当前 = await db.query<{ userId: string }>(
        "SELECT user_id::text AS \"userId\" FROM org.member_certifications WHERE id=$1::uuid FOR UPDATE",
        [id],
      );
      if (!当前.rows[0]) throw 冲突();
      await 校验用户证书维护范围(db, 当前.rows[0].userId, partnerIds);
      const r = await db.query(
        'UPDATE org.member_certifications SET expires_on=$1::date,updated_at=now(),row_version=row_version+1 WHERE id=$2::uuid AND status_code=\'active\' AND row_version=$3 RETURNING id::text,expires_on AS "expiresOn",row_version AS "rowVersion"',
        [日期(input, "expiresOn"), id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const 操作人 = await this.操作人(db, actor);
      await 审计(db, actor, 操作人, "certification.extended", id, r.rows[0]);
      return r.rows[0];
    });
  }
  async 撤销证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ) {
    const reason = 文本(input, "reason");
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      const 当前 = await db.query<{ userId: string }>(
        "SELECT user_id::text AS \"userId\" FROM org.member_certifications WHERE id=$1::uuid FOR UPDATE",
        [id],
      );
      if (!当前.rows[0]) throw 冲突();
      await 校验用户证书维护范围(db, 当前.rows[0].userId, partnerIds);
      const r = await db.query(
        `UPDATE org.member_certifications SET status_code='revoked',revoke_reason=$1,revoked_at=now(),updated_at=now(),row_version=row_version+1
         WHERE id=$2::uuid AND status_code='active' AND row_version=$3
         RETURNING id::text,status_code AS "statusCode",row_version AS "rowVersion"`,
        [reason, id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const 证书 = r.rows[0];
      await 审计(db, actor, 操作人, "certification.revoked", id, 证书);
      return 证书;
    });
  }
  async 更新成员证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    partnerIds?: string[],
  ) {
    return this.事务(async (db) => {
      const 当前结果 = await db.query<{
        id: string;
        userId: string;
        certificationTemplateId: string;
        certificateNo: string | null;
        issuerName: string | null;
        issuedOn: Date | string;
        expiresOn: Date | string | null;
        statusCode: string;
        issueStatusCode: string;
        examWrittenScore: number | null;
        examInterviewScore: number | null;
        issueBatch: string | null;
        certificationRegion: string | null;
        importRemark: string | null;
        rowVersion: string;
      }>(
        `SELECT c.id::text AS id,c.user_id::text AS "userId",
                c.certification_template_id::text AS "certificationTemplateId",
                c.certificate_no AS "certificateNo",c.issuer_name AS "issuerName",
                c.issued_on AS "issuedOn",c.expires_on AS "expiresOn",
                c.status_code AS "statusCode",c.issue_status_code AS "issueStatusCode",
                c.exam_written_score AS "examWrittenScore",
                c.exam_interview_score AS "examInterviewScore",
                c.issue_batch AS "issueBatch",c.certification_region AS "certificationRegion",
                c.import_remark AS "importRemark",c.row_version::text AS "rowVersion"
         FROM org.member_certifications c
         WHERE c.id=$1::uuid FOR UPDATE OF c`,
        [id],
      );
      const 当前 = 当前结果.rows[0];
      if (!当前) throw 不存在("证书");
      if (当前.statusCode === "revoked")
        throw new 应用错误("V3_CERTIFICATION_REVOKED_EDIT", "已撤销证书不能编辑，请删除后重新颁发。", 409);
      await 校验用户证书维护范围(db, 当前.userId, partnerIds);
      const 模板Id = 可选文本(input, "certificationTemplateId") || 当前.certificationTemplateId;
      const 模板 = await db.query<{ validityMonths: number | null; issuerName: string | null }>(
        `SELECT validity_months AS "validityMonths",issuer_name AS "issuerName"
         FROM org.certification_templates WHERE id=$1::uuid AND status_code='active'`,
        [模板Id],
      );
      if (!模板.rows[0])
        throw new 应用错误("V3_CERTIFICATION_TEMPLATE_INVALID", "证书模板不存在或已停用。", 409);
      const 颁发日期 = 可选日期(input, "issuedOn") || 证书日期文本(当前.issuedOn);
      if (!颁发日期)
        throw new 应用错误("V3_CERTIFICATION_ISSUE_DATE_REQUIRED", "请填写颁发日期。", 400);
      const 到期日期 =
        可选日期(input, "expiresOn") ||
        (模板.rows[0].validityMonths
          ? 按月份增加日期(颁发日期, 模板.rows[0].validityMonths)
          : "");
      if (到期日期 && 到期日期 < 颁发日期)
        throw new 应用错误("V3_CERTIFICATION_EXPIRY_INVALID", "到期日期不能早于颁发日期。", 400);
      const 发证状态 = 可选文本(input, "issueStatusCode") || 当前.issueStatusCode || "issued";
      const 状态 = 发证状态 === "pending_issue" ? "pending" : "active";
      const r = await db.query(
        `UPDATE org.member_certifications
         SET certification_template_id=$2::uuid,certificate_no=$3,issuer_name=$4,
             issued_on=$5::date,expires_on=$6::date,status_code=$7,issue_status_code=$8,
             exam_written_score=$9,exam_interview_score=$10,issue_batch=$11,
             certification_region=$12,import_remark=$13,updated_at=now(),row_version=row_version+1
         WHERE id=$1::uuid AND row_version=$14
         RETURNING id::text,row_version AS "rowVersion"`,
        [
          id,
          模板Id,
          可选文本(input, "certificateNo") || null,
          可选文本(input, "issuerName") || 模板.rows[0].issuerName || 当前.issuerName,
          颁发日期,
          到期日期 || null,
          状态,
          发证状态,
          可选数字(input, "examWrittenScore"),
          可选数字(input, "examInterviewScore"),
          可选文本(input, "issueBatch") || null,
          可选文本(input, "certificationRegion") || null,
          可选文本(input, "importRemark") || null,
          版本(input) || 当前.rowVersion,
        ],
      );
      if (!r.rows[0]) throw 冲突();
      const 操作人 = await this.操作人(db, actor);
      await 审计(db, actor, 操作人, "certification.updated", id, r.rows[0], 当前);
      return r.rows[0];
    });
  }
  async 删除成员证书(
    id: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
    _partnerIds?: string[],
  ) {
    if (actor.role !== "superadmin")
      throw new 应用错误("V3_CERTIFICATION_DELETE_FORBIDDEN", "只有超级管理员可以删除证书。", 403);
    const 原因 = 可选文本(input, "reason");
    if (!原因)
      throw new 应用错误("V3_CERTIFICATION_DELETE_REASON_REQUIRED", "请填写删除原因。", 400);
    if (原因.length > 500)
      throw new 应用错误("V3_CERTIFICATION_DELETE_REASON_TOO_LONG", "删除原因不能超过 500 字。", 400);
    return this.事务(async (db) => {
      const 当前 = await db.query<Record<string, unknown>>(
        `SELECT c.*,u.display_name AS "displayName",t.template_name AS "templateName"
         FROM org.member_certifications c
         JOIN iam.users u ON u.id=c.user_id
         JOIN org.certification_templates t ON t.id=c.certification_template_id
         WHERE c.id=$1::uuid FOR UPDATE OF c`,
        [id],
      );
      if (!当前.rows[0]) throw 不存在("证书");
      const 操作人 = await this.操作人(db, actor);
      await db.query(
        `UPDATE org.member_business_roles
         SET certification_id=NULL,row_version=row_version+1
         WHERE certification_id=$1::uuid`,
        [id],
      );
      await db.query("DELETE FROM org.member_certifications WHERE id=$1::uuid", [id]);
      await 审计(db, actor, 操作人, "certification.deleted", id, {
        ...当前.rows[0],
        删除原因: 原因,
      });
      return { deleted: true, id };
    });
  }
  async 统计未归集管理账号() {
    const { rows } = await this.pool.query(
      `SELECT count(*)::int AS total
       FROM iam.users u
       JOIN iam.user_roles ur ON ur.user_id=u.id
       JOIN iam.roles r ON r.id=ur.role_id
       WHERE r.role_code IN ('superadmin','region_manager','admin') AND u.status_code='active'
         AND NOT EXISTS (
           SELECT 1 FROM org.staff_assignments sa
           WHERE sa.user_id=u.id AND sa.expired_at IS NULL
         )`,
    );
    return { unassigned: rows[0]?.total || 0 };
  }
  async 同步管理账号(actor: 组织操作人) {
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      const 根 = await db.query(
        "SELECT id FROM org.org_units WHERE parent_unit_id IS NULL AND unit_type NOT LIKE 'channel_%' AND status_code='active' ORDER BY created_at LIMIT 1",
      );
      if (!根.rows[0])
        throw new 应用错误("ORG_ROOT_UNIT_MISSING", "组织架构缺少根部门，请先创建根组织。", 400);
      const 根Id = 根.rows[0].id;
      const 已归集 = new Set<string>(
        (
          await db.query(
            "SELECT DISTINCT user_id FROM org.staff_assignments WHERE expired_at IS NULL",
          )
        ).rows.map((r: { user_id: string }) => r.user_id),
      );
      const 角色 = new Map<string, string>();
      for (const 编码 of ["superadmin", "region_manager", "admin"]) {
        const r = await db.query("SELECT id::text AS id FROM iam.roles WHERE role_code=$1", [编码]);
        if (r.rows[0]) 角色.set(编码, r.rows[0].id);
      }
      const 统计 = { superadmin: 0, regionManager: 0, admin: 0, skipped: 0, departmentsCreated: 0 };
      // 超管归集到根部门
      if (角色.has("superadmin")) {
        const 用户 = await db.query(
          "SELECT u.id::text AS id,u.display_name AS \"displayName\" FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id WHERE ur.role_id=$1::uuid AND u.status_code='active'",
          [角色.get("superadmin")],
        );
        for (const 行 of 用户.rows as Array<{ id: string; displayName: string }>) {
          if (已归集.has(行.id)) {
            统计.skipped++;
            continue;
          }
          await db.query(
            "INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary,effective_at,created_by_user_id,source_code) VALUES($1::uuid,$2::uuid,NULL,true,now(),$3::uuid,'manual')",
            [行.id, 根Id, 操作人],
          );
          已归集.add(行.id);
          统计.superadmin++;
          await 审计(db, actor, 操作人, "assignment.created", null, {
            userId: 行.id,
            orgUnitId: 根Id,
            displayName: 行.displayName,
          });
        }
      }
      // 管理员（admin）归集到根部门，保证全部管理账号在组织树可见
      if (角色.has("admin")) {
        const 用户 = await db.query(
          "SELECT u.id::text AS id,u.display_name AS \"displayName\" FROM iam.users u JOIN iam.user_roles ur ON ur.user_id=u.id WHERE ur.role_id=$1::uuid AND u.status_code='active'",
          [角色.get("admin")],
        );
        for (const 行 of 用户.rows as Array<{ id: string; displayName: string }>) {
          if (已归集.has(行.id)) {
            统计.skipped++;
            continue;
          }
          await db.query(
            "INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary,effective_at,created_by_user_id,source_code) VALUES($1::uuid,$2::uuid,NULL,true,now(),$3::uuid,'manual')",
            [行.id, 根Id, 操作人],
          );
          已归集.add(行.id);
          统计.admin++;
          await 审计(db, actor, 操作人, "assignment.created", null, {
            userId: 行.id,
            orgUnitId: 根Id,
            displayName: 行.displayName,
          });
        }
      }
      // 区管按负责区域归集到内部区域部门（根 → 大区 → 区域），无区域则挂根部门
      if (角色.has("region_manager")) {
        const 区管 = await db.query(
          `SELECT u.id::text AS id,u.display_name AS "displayName",u.region_id::text AS "regionId",
                  r.region_name AS "regionName",r.parent_region_id::text AS "bigRegionId",
                  b.region_name AS "bigRegionName"
           FROM iam.users u
           JOIN iam.user_roles ur ON ur.user_id=u.id
           LEFT JOIN org.regions r ON r.id=u.region_id
           LEFT JOIN org.regions b ON b.id=r.parent_region_id
           WHERE ur.role_id=$1::uuid AND u.status_code='active'`,
          [角色.get("region_manager")],
        );
        const 部门缓存 = new Map<string, string>();
        const 取部门 = async (名称: string, 父Id: string): Promise<string> => {
          const 键 = 父Id + "|" + 名称;
          if (部门缓存.has(键)) return 部门缓存.get(键)!;
          const 已有 = await db.query(
            "SELECT id::text AS id FROM org.org_units WHERE parent_unit_id=$1::uuid AND unit_name=$2 AND unit_type NOT LIKE 'channel_%' AND status_code='active' ORDER BY created_at LIMIT 1",
            [父Id, 名称],
          );
          if (已有.rows[0]) {
            部门缓存.set(键, 已有.rows[0].id);
            return 已有.rows[0].id;
          }
          const 新建 = await db.query(
            "INSERT INTO org.org_units(unit_code,unit_name,unit_type,parent_unit_id,status_code,sort_order,created_by_user_id) VALUES($1,$2,'department',$3::uuid,'active',0,$4::uuid) RETURNING id::text AS id",
            [生成组织编码(), 名称, 父Id, 操作人],
          );
          统计.departmentsCreated++;
          部门缓存.set(键, 新建.rows[0].id);
          await 审计(db, actor, 操作人, "unit.created", null, {
            unitName: 名称,
            parentUnitId: 父Id,
          });
          return 新建.rows[0].id;
        };
        for (const 行 of 区管.rows as Array<{
          id: string;
          displayName: string;
          regionId: string | null;
          regionName: string | null;
          bigRegionId: string | null;
          bigRegionName: string | null;
        }>) {
          if (已归集.has(行.id)) {
            统计.skipped++;
            continue;
          }
          let 部门Id = 根Id;
          if (行.regionId && 行.regionName) {
            if (行.bigRegionId && 行.bigRegionName) {
              const 大区Id = await 取部门(行.bigRegionName, 根Id);
              部门Id = await 取部门(行.regionName, 大区Id);
            } else {
              部门Id = await 取部门(行.regionName, 根Id);
            }
          }
          await db.query(
            "INSERT INTO org.staff_assignments(user_id,org_unit_id,position_id,is_primary,effective_at,created_by_user_id,source_code) VALUES($1::uuid,$2::uuid,NULL,true,now(),$3::uuid,'manual')",
            [行.id, 部门Id, 操作人],
          );
          已归集.add(行.id);
          统计.regionManager++;
          await 审计(db, actor, 操作人, "assignment.created", null, {
            userId: 行.id,
            orgUnitId: 部门Id,
            displayName: 行.displayName,
          });
        }
      }
      await 审计(db, actor, 操作人, "admin_accounts.synced", null, 统计);
      return 统计;
    });
  }
  async 删除用户(userId: string, actor: 组织操作人) {
    void userId;
    void actor;
    throw new 应用错误(
      "ORG_PHYSICAL_DELETE_DISABLED",
      "业务账号不允许物理删除，请先预览影响并发起停用归档与离职交接。",
      409,
    );
  }
  async 查询数据范围(subjectType: string, subjectId: string) {
    断言数据范围主体类型(subjectType, false);
    if (subjectType === "user") return { subjectType, subjectId, runtimeApplied: false, items: [] };
    const q = await this.pool.query(
      `SELECT id::text, role_id::text AS "roleId", resource_code AS "resourceCode",
              scope_type AS "scopeType", scope_ref_id::text AS "scopeRefId",
              status_code AS "statusCode", row_version AS "rowVersion"
       FROM iam.data_scope_bindings
       WHERE role_id=$1::uuid
       ORDER BY resource_code, scope_type, created_at`,
      [subjectId],
    );
    return { subjectType, subjectId, runtimeApplied: false, items: q.rows };
  }
  async 保存数据范围(
    subjectType: string,
    subjectId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ) {
    断言数据范围主体类型(subjectType, true);
    const resourceCode = 枚举(input, "resourceCode", 数据范围资源代码);
    const scopeType = 枚举(input, "scopeType", 数据范围类型);
    const scopeRefId = 可选标识(input, "scopeRefId");
    校验数据范围引用(scopeType, scopeRefId);
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      await 断言数据范围角色有效(db, subjectId);
      await 断言数据范围引用有效(db, scopeType, scopeRefId);
      const existing = await db.query(
        `SELECT * FROM iam.data_scope_bindings
         WHERE role_id=$1::uuid AND resource_code=$2 AND scope_type=$3
           AND scope_ref_id IS NOT DISTINCT FROM $4::uuid AND status_code='active'
         FOR UPDATE`,
        [subjectId, resourceCode, scopeType, scopeRefId],
      );
      if (existing.rows[0]) {
        const before = existing.rows[0];
        const r = await db.query(
          `UPDATE iam.data_scope_bindings
           SET updated_at=now(), row_version=row_version+1, created_by_user_id=$1::uuid
           WHERE id=$2::uuid AND row_version=$3
           RETURNING id::text, role_id::text AS "roleId", resource_code AS "resourceCode",
                     scope_type AS "scopeType", scope_ref_id::text AS "scopeRefId",
                     status_code AS "statusCode", row_version AS "rowVersion"`,
          [user, before.id, 版本(input)],
        );
        if (!r.rows[0]) throw 冲突();
        await 递增角色成员授权版本(db, subjectId);
        await 审计(db, actor, user, "data_scope.bound", r.rows[0].id, r.rows[0], before);
        return { runtimeApplied: false, ...r.rows[0] };
      }
      if (input.rowVersion !== undefined)
        throw new 应用错误(
          "ORG_DATA_SCOPE_NOT_FOUND",
          "数据范围绑定不存在，不能使用历史版本更新。",
          404,
        );
      const r = await db.query(
        `INSERT INTO iam.data_scope_bindings(
           role_id, resource_code, scope_type, scope_ref_id, created_by_user_id
         ) VALUES($1::uuid,$2,$3,$4::uuid,$5::uuid)
         RETURNING id::text, role_id::text AS "roleId", resource_code AS "resourceCode",
                   scope_type AS "scopeType", scope_ref_id::text AS "scopeRefId",
                   status_code AS "statusCode", row_version AS "rowVersion"`,
        [subjectId, resourceCode, scopeType, scopeRefId, user],
      );
      await 递增角色成员授权版本(db, subjectId);
      await 审计(db, actor, user, "data_scope.bound", r.rows[0].id, r.rows[0]);
      return { runtimeApplied: false, ...r.rows[0] };
    });
  }
  async 停用数据范围(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      const before = await 锁定(db, "iam.data_scope_bindings", id);
      const r = await db.query(
        `UPDATE iam.data_scope_bindings
         SET status_code='disabled', updated_at=now(), row_version=row_version+1
         WHERE id=$1::uuid AND status_code='active' AND row_version=$2
         RETURNING id::text, role_id::text AS "roleId", resource_code AS "resourceCode",
                   scope_type AS "scopeType", scope_ref_id::text AS "scopeRefId",
                   status_code AS "statusCode", row_version AS "rowVersion"`,
        [id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      const 角色 = await db.query<{ roleId: string }>(
        'SELECT role_id::text AS "roleId" FROM iam.data_scope_bindings WHERE id=$1::uuid',
        [id],
      );
      if (角色.rows[0]) await 递增角色成员授权版本(db, 角色.rows[0].roleId);
      await 审计(db, actor, user, "data_scope.unbound", id, r.rows[0], before);
      return { runtimeApplied: false, ...r.rows[0] };
    });
  }
  async 查询离职交接() {
    const q = await this.pool.query(
      'SELECT h.id::text,h.user_id::text AS "userId",u.display_name AS "displayName",h.status_code AS "statusCode",h.effective_at AS "effectiveAt",h.row_version AS "rowVersion" FROM org.offboarding_handover h JOIN iam.users u ON u.id=h.user_id ORDER BY h.created_at DESC',
    );
    return { items: q.rows };
  }
  async 发起离职交接(input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor),
        target = 标识(input, "userId");
      await 锁定交接目标账号(db, target);
      const 上下文 = await 查询交接上下文(db, target);
      校验可发起账号交接(上下文, actor);
      if (
        上下文.statusCode !== "active" ||
        !["active", "reactivated"].includes(上下文.offboardingStatus)
      )
        throw new 应用错误("ORG_OFFBOARDING_USER_UNAVAILABLE", "该账号已停用或已在交接中。", 409);
      const 确认账号 = 文本(input, "confirmationUsername");
      if (确认账号.toLowerCase() !== 上下文.username.toLowerCase())
        throw new 应用错误(
          "ORG_OFFBOARDING_CONFIRMATION_INVALID",
          "二次确认账号与目标账号不一致。",
          400,
        );
      const 影响 = await 查询交接影响(db, 上下文);
      let 候选人 = await 查询交接候选人(db, 上下文);
      let 接收人 = 可选标识(input, "replacementUserId");
      const 必须交接管理覆盖 = 上下文.roleCodes.some((角色) =>
        ["superadmin", "admin", "region_manager"].includes(角色),
      );
      const 必须选择接收人 = 影响.totalCount > 0 || 必须交接管理覆盖;
      if (!接收人 && 必须选择接收人 && 候选人.length === 1) 接收人 = 候选人[0]!.id;
      if (接收人) {
        await 锁定交接接收账号(db, 接收人);
        候选人 = await 查询交接候选人(db, 上下文);
      }
      if (必须选择接收人 && !接收人)
        throw new 应用错误(
          "ORG_OFFBOARDING_RECIPIENT_REQUIRED",
          候选人.length
            ? "存在待交接业务，请选择符合范围的接收人。"
            : "不存在符合范围的有效接收人，请先补充同区域区管或其他超级管理员。",
          409,
        );
      if (接收人 && !候选人.some((候选) => 候选.id === 接收人))
        throw new 应用错误(
          "ORG_OFFBOARDING_RECIPIENT_INVALID",
          "接收人必须是符合目标账号角色和区域范围的有效账号。",
          409,
        );
      const 生效时间 = 时间(input, "effectiveAt");
      if (Date.parse(生效时间) > Date.now() + 60_000)
        throw new 应用错误(
          "ORG_OFFBOARDING_EFFECTIVE_AT_INVALID",
          "停用归档提交后立即生效，生效时间不能晚于当前时间。",
          400,
        );
      const r = await db.query(
        `INSERT INTO org.offboarding_handover(
           user_id,effective_at,replacement_user_id,reason,created_by_user_id,scan_requested_at,
           target_role_codes,target_region_id
         ) VALUES($1::uuid,$2::timestamptz,$3::uuid,$4,$5::uuid,now(),$6::text[],$7::uuid)
         RETURNING id::text,status_code AS "statusCode",scan_requested_at AS "scanRequestedAt",
                   row_version AS "rowVersion"`,
        [target, 生效时间, 接收人, 文本(input, "reason"), user, 上下文.roleCodes, 上下文.regionId],
      );
      await db.query(
        "UPDATE iam.users SET status_code='disabled',offboarding_status='offboarding',offboarding_handover_id=$1::uuid,updated_at=now(),row_version=row_version+1 WHERE id=$2::uuid",
        [r.rows[0].id, target],
      );
      await db.query(
        `UPDATE org.staff_assignments
         SET expired_at=GREATEST(now(),effective_at+interval '1 millisecond'),
             updated_at=now(),row_version=row_version+1
         WHERE user_id=$1::uuid AND expired_at IS NULL`,
        [target],
      );
      await db.query(
        `UPDATE org.manager_relations
         SET expired_at=GREATEST(now(),effective_at+interval '1 millisecond'),row_version=row_version+1
         WHERE expired_at IS NULL
           AND (
             subordinate_assignment_id IN (SELECT id FROM org.staff_assignments WHERE user_id=$1::uuid)
             OR manager_assignment_id IN (SELECT id FROM org.staff_assignments WHERE user_id=$1::uuid)
           )`,
        [target],
      );
      await db.query(
        `UPDATE org.member_business_roles
         SET expired_at=GREATEST(now(),effective_at+interval '1 millisecond'),row_version=row_version+1
         WHERE expired_at IS NULL
           AND (
             staff_assignment_id IN (SELECT id FROM org.staff_assignments WHERE user_id=$1::uuid)
             OR partner_member_id IN (SELECT id FROM channel.partner_members WHERE user_id=$1::uuid)
           )`,
        [target],
      );
      await db.query(
        `UPDATE channel.partner_members
         SET status_code='disabled',
             ended_at=COALESCE(ended_at,GREATEST(now(),started_at+interval '1 millisecond')),
             expired_at=COALESCE(expired_at,GREATEST(now(),effective_at+interval '1 millisecond'))
         WHERE user_id=$1::uuid AND status_code='active'`,
        [target],
      );
      await db.query(
        `INSERT INTO org.offboarding_role_snapshots(
           handover_id,user_id,role_id,role_code,role_name,captured_by_user_id
         )
         SELECT $1::uuid,$2::uuid,角色.id,角色.role_code,角色.role_name,$3::uuid
         FROM iam.user_roles 用户角色
         JOIN iam.roles 角色 ON 角色.id=用户角色.role_id
         WHERE 用户角色.user_id=$2::uuid
         ON CONFLICT (handover_id,role_id) DO NOTHING`,
        [r.rows[0].id, target, user],
      );
      await db.query("DELETE FROM iam.user_roles WHERE user_id=$1::uuid", [target]);
      await db.query(
        "INSERT INTO ops.outbox_events(event_type,aggregate_type,aggregate_id,payload_json) VALUES('org.offboarding.scan_requested','offboarding_handover',$1::uuid,$2::jsonb)",
        [r.rows[0].id, JSON.stringify({ handoverId: r.rows[0].id })],
      );
      const 结果 = {
        ...r.rows[0],
        userId: target,
        replacementUserId: 接收人 || null,
        accountDisabled: true,
        affectedCount: 影响.totalCount,
      };
      const 是否重复账号归并 = input.operationType === "duplicate_account_merge";
      await 审计(
        db,
        actor,
        user,
        是否重复账号归并 ? "account.merge_initiated" : "offboarding.initiated",
        r.rows[0].id,
        { ...结果, ...(是否重复账号归并 ? { operationType: "duplicate_account_merge" } : {}) },
        {
          userId: target,
          username: 上下文.username,
          statusCode: 上下文.statusCode,
          offboardingStatus: 上下文.offboardingStatus,
        },
      );
      return 结果;
    });
  }
  async 预览账号恢复(userId: string) {
    const 用户 = await 查询账号恢复上下文(this.pool, userId);
    const 历史角色 = await 查询离职角色快照(this.pool, 用户.handoverId);
    const 外部身份 = await 查询外部身份摘要(this.pool, [userId]);
    return {
      user: 用户,
      readOnly: true,
      canReactivate: 可恢复账号(用户),
      previousRoles: 历史角色,
      externalIdentities: 外部身份,
      externalIdentityPolicy: "retain_no_transfer",
      notice:
        "恢复后仅按本次提交的新角色和新内部任职授权；历史角色、业务负责人、审计记录和外部身份映射均不自动回滚。",
    };
  }
  async 恢复账号(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    const roleIds = 标识数组(input, "roleIds");
    if (!roleIds.length)
      throw new 应用错误(
        "ORG_REACTIVATION_ROLE_REQUIRED",
        "恢复账号时至少选择一个有效系统角色。",
        400,
      );
    const orgUnitId = 标识(input, "orgUnitId");
    const positionId = 可选标识(input, "positionId");
    const reason = 受限文本(input, "reason", 200);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 锁定交接目标账号(db, userId);
      const 用户 = await 查询账号恢复上下文(db, userId);
      if (!可恢复账号(用户))
        throw new 应用错误(
          "ORG_REACTIVATION_NOT_ALLOWED",
          "仅已完成交接且处于已离职状态的账号可以恢复，请先完成或关闭原交接单。",
          409,
        );
      const 确认账号 = 文本(input, "confirmationUsername");
      if (确认账号.toLowerCase() !== 用户.username.toLowerCase())
        throw new 应用错误(
          "ORG_REACTIVATION_CONFIRMATION_INVALID",
          "二次确认账号与目标账号不一致。",
          400,
        );
      const 有效角色 = await db.query<{ id: string }>(
        "SELECT id::text AS id FROM iam.roles WHERE id::text=ANY($1::text[]) AND status_code='active' FOR KEY SHARE",
        [roleIds],
      );
      if (有效角色.rows.length !== roleIds.length)
        throw new 应用错误("ORG_REACTIVATION_ROLE_INVALID", "存在无效或已停用的系统角色。", 409);
      const 组织 = await db.query<{ id: string }>(
        `SELECT id::text AS id FROM org.org_units
         WHERE id=$1::uuid AND status_code='active' AND channel_partner_id IS NULL FOR KEY SHARE`,
        [orgUnitId],
      );
      if (!组织.rows[0])
        throw new 应用错误("ORG_REACTIVATION_ORG_UNIT_INVALID", "请选择有效的内部组织。", 409);
      if (positionId) {
        const 岗位 = await db.query<{ id: string }>(
          `SELECT id::text AS id FROM org.positions
           WHERE id=$1::uuid AND org_unit_id=$2::uuid AND status_code='active' FOR KEY SHARE`,
          [positionId, orgUnitId],
        );
        if (!岗位.rows[0])
          throw new 应用错误(
            "ORG_REACTIVATION_POSITION_INVALID",
            "所选岗位不存在、已停用或不属于该内部组织。",
            409,
          );
      }
      const 有效任职 = await db.query(
        "SELECT 1 FROM org.staff_assignments WHERE user_id=$1::uuid AND expired_at IS NULL",
        [userId],
      );
      if (有效任职.rows[0])
        throw new 应用错误(
          "ORG_REACTIVATION_ASSIGNMENT_CONFLICT",
          "该账号已有有效内部任职，不能重复恢复。",
          409,
        );
      if (用户.handoverStatus === "completed")
        await db.query(
          `UPDATE org.offboarding_handover
           SET status_code='closed',closed_at=COALESCE(closed_at,now()),row_version=row_version+1
           WHERE id=$1::uuid AND status_code='completed'`,
          [用户.handoverId],
        );
      const 更新账号 = await db.query<{ authorizationVersion: number }>(
        `UPDATE iam.users
         SET status_code='active',offboarding_status='reactivated',updated_at=now(),row_version=row_version+1
         WHERE id=$1::uuid
         RETURNING row_version::int AS "authorizationVersion"`,
        [userId],
      );
      await db.query("DELETE FROM iam.user_roles WHERE user_id=$1::uuid", [userId]);
      await db.query(
        `INSERT INTO iam.user_roles(user_id,role_id)
         SELECT $1::uuid,id FROM iam.roles WHERE id::text=ANY($2::text[])`,
        [userId, roleIds],
      );
      const 任职 = await db.query<{ id: string }>(
        `INSERT INTO org.staff_assignments(
           user_id,org_unit_id,position_id,is_primary,effective_at,created_by_user_id
         ) VALUES($1::uuid,$2::uuid,$3::uuid,true,now(),$4::uuid)
         RETURNING id::text AS id`,
        [userId, orgUnitId, positionId, 操作人],
      );
      await db.query("SELECT org.assert_assignment_consistent($1::uuid)", [任职.rows[0]!.id]);
      const 结果 = {
        userId,
        username: 用户.username,
        statusCode: "active",
        offboardingStatus: "reactivated",
        roleIds,
        orgUnitId,
        positionId,
        assignmentId: 任职.rows[0]!.id,
        authorizationVersion: 更新账号.rows[0]!.authorizationVersion,
        businessOwnershipRestored: false,
        externalIdentitiesChanged: false,
      };
      await 审计(db, actor, 操作人, "account.reactivated", userId, 结果, {
        statusCode: 用户.statusCode,
        offboardingStatus: 用户.offboardingStatus,
        handoverId: 用户.handoverId,
        handoverStatus: 用户.handoverStatus,
        reason,
      });
      return 结果;
    });
  }
  async 预览账号归档清理(userId: string) {
    return 查询账号归档预览(this.pool, userId);
  }
  async 归档清理账号(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    const reason = 受限文本(input, "reason", 200);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 锁定交接目标账号(db, userId);
      const 预览 = await 查询账号归档预览(db, userId);
      if (!预览.canArchive)
        throw new 应用错误(
          "ORG_ACCOUNT_ARCHIVE_NOT_ALLOWED",
          "该账号尚未完成交接、不是停用状态，或仍有未处理交接项，不能归档清理。",
          409,
        );
      const 用户 = await 查询账号恢复上下文(db, userId);
      if (版本(input) !== 用户.rowVersion) throw 冲突();
      const 确认账号 = 文本(input, "confirmationUsername");
      if (确认账号.toLowerCase() !== 用户.username.toLowerCase())
        throw new 应用错误(
          "ORG_ACCOUNT_ARCHIVE_CONFIRMATION_INVALID",
          "二次确认账号与目标账号不一致。",
          400,
        );
      const 归档登录名 = `archived--${userId}`;
      const 归档 = await db.query(
        `INSERT INTO iam.account_archives(
           user_id,original_username,archived_username,reason,archived_by_user_id
         ) VALUES($1::uuid,$2::citext,$3::citext,$4,$5::uuid)
         RETURNING archived_at AS "archivedAt"`,
        [userId, 用户.username, 归档登录名, reason, 操作人],
      );
      const 更新 = await db.query(
        `UPDATE iam.users
            SET username=$1::citext,updated_at=now(),row_version=row_version+1
          WHERE id=$2::uuid AND row_version=$3
          RETURNING row_version::int AS "rowVersion"`,
        [归档登录名, userId, 用户.rowVersion],
      );
      if (!更新.rows[0]) throw 冲突();
      const 结果 = {
        userId,
        originalUsername: 用户.username,
        archivedUsername: 归档登录名,
        archivedAt: 归档.rows[0]?.archivedAt || null,
        rowVersion: 更新.rows[0].rowVersion,
      };
      await 审计(db, actor, 操作人, "account.archived", userId, { ...结果, reason }, 用户);
      return 结果;
    });
  }
  async 预览重复账号归并(userId: string, keepUserId: string) {
    if (userId === keepUserId)
      throw new 应用错误("ORG_ACCOUNT_MERGE_SAME_USER", "来源账号和保留账号不能相同。", 400);
    const [来源账号, 保留账号] = await Promise.all([
      查询交接上下文(this.pool, userId),
      查询交接上下文(this.pool, keepUserId),
    ]);
    const 影响 = await 查询交接影响(this.pool, 来源账号);
    const 候选人 = await 查询交接候选人(this.pool, 来源账号);
    const 可作为接收人 = 候选人.some((候选) => 候选.id === keepUserId);
    const 外部身份 = await 查询外部身份摘要(this.pool, [userId, keepUserId]);
    const 可归并 =
      来源账号.statusCode === "active" &&
      ["active", "reactivated"].includes(来源账号.offboardingStatus) &&
      保留账号.statusCode === "active" &&
      ["active", "reactivated"].includes(保留账号.offboardingStatus) &&
      可作为接收人;
    return {
      readOnly: true,
      sourceUser: 来源账号,
      keepUser: 保留账号,
      canMerge: 可归并,
      eligibleRecipient: 可作为接收人,
      totalCount: 影响.totalCount,
      items: 影响.items,
      externalIdentities: 外部身份,
      externalIdentityPolicy: "retain_no_transfer",
      notice:
        "归并只会把来源账号当前业务负责人交接给保留账号并停用来源账号；不会合并系统角色，也不会迁移、停用或删除泛微和企业微信身份映射。",
    };
  }
  async 归并重复账号(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    const keepUserId = 标识(input, "keepUserId");
    const 预览 = (await this.预览重复账号归并(userId, keepUserId)) as { canMerge: boolean };
    if (!预览.canMerge)
      throw new 应用错误(
        "ORG_ACCOUNT_MERGE_RECIPIENT_INVALID",
        "保留账号当前不具备接收来源账号业务的角色或区域资格。",
        409,
      );
    return this.发起离职交接(
      {
        userId,
        replacementUserId: keepUserId,
        effectiveAt: input.effectiveAt || new Date().toISOString(),
        reason: 文本(input, "reason"),
        confirmationUsername: 文本(input, "confirmationUsername"),
        operationType: "duplicate_account_merge",
      },
      actor,
    );
  }
  async 预览离职影响(userId: string) {
    const 用户 = await 查询交接上下文(this.pool, userId);
    const 影响 = await 查询交接影响(this.pool, 用户);
    const 候选人 = await 查询交接候选人(this.pool, 用户);
    const 必须交接管理覆盖 = 用户.roleCodes.some((角色) =>
      ["superadmin", "admin", "region_manager"].includes(角色),
    );
    return {
      user: 用户,
      readOnly: true,
      automaticChanges: [],
      totalCount: 影响.totalCount,
      requiresReplacement: 影响.totalCount > 0 || 必须交接管理覆盖,
      recommendedReplacementUserId: 候选人.length === 1 ? 候选人[0]!.id : null,
      candidates: 候选人,
      items: 影响.items.map((item) => ({
        ...item,
        handling:
          item.domainCode === "approval" ? "retain_history_dynamic_reassign" : "automatic_transfer",
      })),
    };
  }
  async 查询离职交接详情(id: string) {
    const handover = await this.pool.query(
      `SELECT h.id::text, h.user_id::text AS "userId", u.display_name AS "displayName",
              h.replacement_user_id::text AS "replacementUserId", h.reason,
              h.status_code AS "statusCode", h.effective_at AS "effectiveAt",
              h.scan_requested_at AS "scanRequestedAt", h.scan_completed_at AS "scanCompletedAt",
              h.scan_retry_count AS "scanRetryCount", h.closed_at AS "closedAt",
              h.row_version AS "rowVersion"
       FROM org.offboarding_handover h JOIN iam.users u ON u.id=h.user_id WHERE h.id=$1::uuid`,
      [id],
    );
    if (!handover.rows[0]) throw 不存在("交接单");
    const items = await this.pool.query(
      `SELECT id::text, domain_code AS "domainCode", object_id::text AS "objectId",
              status_code AS "statusCode", transfer_strategy AS "transferStrategy",
              actual_recipient_user_id::text AS "actualRecipientUserId", error_summary AS "errorSummary",
              detail_json AS "detail", scanned_at AS "scannedAt", retry_count AS "retryCount",
              row_version AS "rowVersion"
       FROM org.offboarding_handover_items WHERE handover_id=$1::uuid ORDER BY domain_code, created_at`,
      [id],
    );
    return { ...handover.rows[0], items: items.rows, automaticChanges: [] };
  }
  async 重试离职扫描(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      const before = await 锁定(db, "org.offboarding_handover", id);
      if (["closed", "cancelled"].includes(before.status_code))
        throw new 应用错误("ORG_OFFBOARDING_CLOSED", "已关闭或已取消的交接单不能重新扫描。", 409);
      const r = await db.query(
        `UPDATE org.offboarding_handover
         SET status_code='pending_scan', scan_requested_at=now(), scan_retry_count=scan_retry_count+1,
             row_version=row_version+1
         WHERE id=$1::uuid AND row_version=$2
         RETURNING id::text, status_code AS "statusCode", scan_requested_at AS "scanRequestedAt",
                   scan_retry_count AS "scanRetryCount", row_version AS "rowVersion"`,
        [id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      await db.query(
        `INSERT INTO ops.outbox_events(event_type,aggregate_type,aggregate_id,payload_json)
         VALUES('org.offboarding.scan_requested','offboarding_handover',$1::uuid,$2::jsonb)`,
        [id, JSON.stringify({ handoverId: id, source: "manual_retry" })],
      );
      await 审计(db, actor, user, "offboarding.scan_retried", id, r.rows[0], before);
      return r.rows[0];
    });
  }
  async 关闭离职交接(id: string, input: Record<string, unknown>, actor: 组织操作人) {
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      const before = await 锁定(db, "org.offboarding_handover", id);
      if (before.status_code !== "scanned" && before.status_code !== "completed")
        throw new 应用错误("ORG_OFFBOARDING_NOT_READY", "交接扫描尚未完成，不能关闭交接单。", 409);
      const remaining = await db.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM org.offboarding_handover_items
         WHERE handover_id=$1::uuid AND status_code IN ('pending','transferring','failed')`,
        [id],
      );
      if (Number(remaining.rows[0]?.count || 0) > 0)
        throw new 应用错误(
          "ORG_OFFBOARDING_ITEMS_PENDING",
          "仍有未处理交接项，请完成人工处理后再关闭。",
          409,
        );
      const r = await db.query(
        `UPDATE org.offboarding_handover SET status_code='closed', closed_at=now(), row_version=row_version+1
         WHERE id=$1::uuid AND row_version=$2
         RETURNING id::text, status_code AS "statusCode", closed_at AS "closedAt", row_version AS "rowVersion"`,
        [id, 版本(input)],
      );
      if (!r.rows[0]) throw 冲突();
      await db.query(
        `INSERT INTO ops.outbox_events(event_type,aggregate_type,aggregate_id,payload_json)
         VALUES('org.offboarding.closed','offboarding_handover',$1::uuid,$2::jsonb)`,
        [id, JSON.stringify({ handoverId: id })],
      );
      await 审计(db, actor, user, "offboarding.closed", id, r.rows[0], before);
      return r.rows[0];
    });
  }

  // ---- 渠道商与组织架构同步（v1：channel.partners → org.regions 单向，差异预览 + 一键同步） ----
  // 数据一致性约束（DEC-0011）：渠道域组织必须关联唯一 channel.partners，故当前仅允许以
  // channel.partners 作为事实来源单向同步到 org.regions；反向写回留接口钩子，未启用。
  async 预览渠道商同步() {
    const 区域 = await this.pool.query(
      'SELECT id::text AS id, region_code AS "regionCode", region_name AS "regionName", region_level AS "regionLevel" FROM org.regions',
    );
    const 区域ByCode = new Map<string, { id: string; regionName: string }>();
    for (const r of 区域.rows as Array<{ regionCode: string; id: string; regionName: string }>) {
      if (!区域ByCode.has(r.regionCode))
        区域ByCode.set(r.regionCode, { id: r.id, regionName: r.regionName });
    }
    const 伙伴 = await this.pool.query(
      `SELECT id::text AS id, partner_code AS "partnerCode", partner_name AS "partnerName",
              region_id::text AS "regionId"
       FROM channel.partners WHERE status_code='active' ORDER BY partner_code`,
    );
    const 缺失 = [] as Array<{ partnerCode: string; partnerName: string }>;
    for (const p of 伙伴.rows as Array<{
      regionId: string | null;
      partnerCode: string;
      partnerName: string;
    }>) {
      if (!p.regionId) 缺失.push({ partnerCode: p.partnerCode, partnerName: p.partnerName });
    }
    return {
      orgRegionCount: 区域.rows.length,
      channelPartnerCount: 伙伴.rows.length,
      missingRegionPartners: 缺失,
      summary: `组织架构已存在 ${区域.rows.length} 个渠道区域，${伙伴.rows.length} 个渠道商中有 ${缺失.length} 个未关联区域。`,
    };
  }

  async 执行渠道商同步(input: Record<string, unknown>, actor: 组织操作人) {
    const 仅预览 = input["dryRun"] === true;
    const 操作人 = (
      await this.pool.query(
        "SELECT id::text FROM iam.users WHERE lower(username)=lower($1) AND status_code='active'",
        [actor.username],
      )
    ).rows[0]?.id as string | undefined;
    if (!操作人) throw new 应用错误("ORG_SUBJECT_INVALID", "当前组织管理员账号不可用。", 403);

    return this.事务(async (db) => {
      const 伙伴 = await db.query(
        `SELECT id::text AS id, partner_code AS "partnerCode", partner_name AS "partnerName",
                normalized_name AS "normalizedName", partner_level_code AS "partnerLevelCode",
                region_id::text AS "regionId"
         FROM channel.partners WHERE status_code='active' ORDER BY partner_code`,
      );
      let 创建区域 = 0,
        关联伙伴 = 0;
      const 详情: Array<{ partnerCode: string; regionCode: string; action: "create" | "link" }> =
        [];
      for (const p of 伙伴.rows as Array<{
        id: string;
        partnerCode: string;
        partnerName: string;
        normalizedName: string;
        partnerLevelCode: string;
        regionId: string | null;
      }>) {
        if (p.regionId) continue;
        // 以 partnerCode 作为 regionCode（已确认去重），保证 region_id 与 channel.partners 一一对应（DEC-0011）
        const 编码 = p.partnerCode;
        if (!仅预览) {
          const 已有 = await db.query(
            "SELECT id::text AS id FROM org.regions WHERE region_code=$1",
            [编码],
          );
          let 区域Id: string;
          if (已有.rows[0]) {
            区域Id = 已有.rows[0].id;
          } else {
            const 新建 = await db.query(
              `INSERT INTO org.regions(region_code, region_name, region_level, status_code, sort_order, created_by_user_id)
               VALUES ($1, $2, 'region', 'active', 0, $3::uuid) RETURNING id::text AS id`,
              [编码, p.partnerName, 操作人],
            );
            区域Id = 新建.rows[0].id;
            创建区域++;
            await 审计(db, actor, 操作人, "region.created", null, {
              regionCode: 编码,
              regionName: p.partnerName,
              source: "channel-sync",
            });
          }
          await db.query(
            "UPDATE channel.partners SET region_id=$1::uuid, updated_at=now() WHERE id=$2::uuid",
            [区域Id, p.id],
          );
          关联伙伴++;
          await 审计(db, actor, 操作人, "partner.region_linked", p.id, null, {
            regionId: 区域Id,
            regionCode: 编码,
          });
        }
        详情.push({
          partnerCode: p.partnerCode,
          regionCode: 编码,
          action: 仅预览 ? "create" : "create",
        });
      }
      return {
        dryRun: 仅预览,
        partnerScanned: 伙伴.rows.length,
        regionCreated: 仅预览 ? 详情.length : 创建区域,
        partnerLinked: 仅预览 ? 详情.length : 关联伙伴,
        details: 详情,
      };
    });
  }
  async 查询泛微OA身份(userId: string) {
    const [用户, 正式映射, 候选, 企业微信映射] = await Promise.all([
      this.pool.query(
        `SELECT id::text AS id,username::text AS username,display_name AS "displayName",status_code AS "statusCode"
         FROM iam.users WHERE id=$1::uuid`,
        [userId],
      ),
      this.pool.query(
        `SELECT id::text AS id,external_subject AS "externalSubject",external_username AS "externalUsername",
                status_code AS "statusCode",created_at AS "createdAt",updated_at AS "updatedAt",row_version::int AS "rowVersion"
         FROM iam.external_identities
         WHERE user_id=$1::uuid AND provider_code='eteams'
         ORDER BY CASE status_code WHEN 'active' THEN 0 ELSE 1 END,created_at DESC`,
        [userId],
      ),
      this.pool.query(
        `SELECT c.id::text AS id,c.external_subject AS "externalSubject",c.external_username AS "externalUsername",
                c.source_code AS "sourceCode",c.status_code AS "statusCode",c.verification_note AS "verificationNote",
                c.rejected_reason AS "rejectedReason",c.verified_at AS "verifiedAt",
                verifier.username::text AS "verifiedByUsername",verifier.display_name AS "verifiedByName",
                c.created_at AS "createdAt",c.updated_at AS "updatedAt",c.row_version::int AS "rowVersion"
         FROM iam.external_identity_candidates c
         LEFT JOIN iam.users verifier ON verifier.id=c.verified_by_user_id
         WHERE c.user_id=$1::uuid AND c.provider_code='eteams'
         ORDER BY c.created_at DESC`,
        [userId],
      ),
      this.pool.query(
        `SELECT id::text AS id,external_subject AS "externalSubject",external_username AS "externalUsername",
                status_code AS "statusCode",created_at AS "createdAt",updated_at AS "updatedAt",
                row_version::int AS "rowVersion"
         FROM iam.external_identities
         WHERE user_id=$1::uuid AND provider_code='wecom' AND status_code='active'
         ORDER BY created_at DESC`,
        [userId],
      ),
    ]);
    if (!用户.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
    return {
      user: 用户.rows[0],
      formalIdentity: 正式映射.rows.find((item) => item.statusCode === "active") || null,
      inactiveFormalIdentities: 正式映射.rows.filter((item) => item.statusCode !== "active"),
      candidates: 候选.rows,
      wecomIdentities: 企业微信映射.rows,
    };
  }
  async 查询外部身份映射(参数: 外部身份映射查询参数) {
    let 参数序号 = 1;
    const 关键词序号 = 参数.keyword ? 参数序号++ : 0;
    const 区域序号 = 参数.regionId ? 参数序号++ : 0;
    const 角色序号 = 参数.roleCode ? 参数序号++ : 0;
    const 条件 = [
      参数.includeInactive ? "TRUE" : "u.status_code = 'active'",
      参数.keyword
        ? `(u.username ILIKE $${关键词序号} OR u.display_name ILIKE $${关键词序号})`
        : "TRUE",
      参数.regionId ? `u.region_id = $${区域序号}::uuid` : "TRUE",
      参数.roleCode
        ? `EXISTS (SELECT 1 FROM iam.user_roles urf JOIN iam.roles rrf ON rrf.id=urf.role_id WHERE urf.user_id=u.id AND rrf.role_code=$${角色序号} AND rrf.status_code='active')`
        : "TRUE",
    ].join(" AND ");
    const 参数值: unknown[] = [];
    if (参数.keyword) 参数值.push(`%${参数.keyword}%`);
    if (参数.regionId) 参数值.push(参数.regionId);
    if (参数.roleCode) 参数值.push(参数.roleCode);
    const provider条件 =
      参数.provider === "eteams"
        ? "AND (eteams_total > 0 OR eteams_pending > 0)"
        : 参数.provider === "wecom"
          ? "AND wecom_total > 0"
          : "";
    const 状态条件 =
      参数.mappingStatus === "complete"
        ? "AND eteams_status = 'active' AND wecom_status = 'active'"
        : 参数.mappingStatus === "eteams_missing"
          ? "AND eteams_status IN ('missing','pending','disabled')"
          : 参数.mappingStatus === "wecom_missing"
            ? "AND wecom_status IN ('missing','disabled')"
            : 参数.mappingStatus === "abnormal"
              ? "AND (eteams_status IN ('disabled','duplicate') OR wecom_status IN ('disabled','duplicate'))"
              : "";
    const 基础查询 = `
      WITH role_stats AS (
        SELECT ur.user_id,
               array_agg(r.role_code ORDER BY r.role_code) FILTER (WHERE r.status_code='active') AS role_codes,
               array_agg(r.role_name ORDER BY r.role_code) FILTER (WHERE r.status_code='active') AS role_names
        FROM iam.user_roles ur JOIN iam.roles r ON r.id=ur.role_id
        GROUP BY ur.user_id
      ), eteams_stats AS (
        SELECT e.user_id,
               count(*) FILTER (WHERE e.status_code='active')::int AS eteams_active,
               count(*)::int AS eteams_total,
               count(*) FILTER (WHERE e.status_code<>'active')::int AS eteams_inactive,
               max(e.external_subject) FILTER (WHERE e.status_code='active') AS eteams_subject,
               max(e.external_username) FILTER (WHERE e.status_code='active') AS eteams_username,
               max(e.updated_at) FILTER (WHERE e.status_code='active') AS eteams_updated_at,
               (max(e.row_version) FILTER (WHERE e.status_code='active'))::int AS eteams_row_version,
               bool_or(e.status_code='active' AND sc.subject_count > 1) AS eteams_subject_duplicate
        FROM iam.external_identities e
        LEFT JOIN (
          SELECT provider_code, external_subject, count(*)::int AS subject_count
          FROM iam.external_identities WHERE status_code='active'
          GROUP BY provider_code, external_subject
        ) sc ON sc.provider_code=e.provider_code AND sc.external_subject=e.external_subject
        WHERE e.provider_code='eteams'
        GROUP BY e.user_id
      ), candidate_stats AS (
        SELECT c.user_id, count(*) FILTER (WHERE c.status_code='pending')::int AS eteams_pending,
               max(c.external_subject) FILTER (WHERE c.status_code='pending') AS candidate_subject,
               max(c.external_username) FILTER (WHERE c.status_code='pending') AS candidate_username
        FROM iam.external_identity_candidates c
        WHERE c.provider_code='eteams'
        GROUP BY c.user_id
      ), wecom_stats AS (
        SELECT e.user_id,
               count(*) FILTER (WHERE e.status_code='active')::int AS wecom_active,
               count(*)::int AS wecom_total,
               count(*) FILTER (WHERE e.status_code<>'active')::int AS wecom_inactive,
               max(e.external_subject) FILTER (WHERE e.status_code='active') AS wecom_subject,
               max(e.external_username) FILTER (WHERE e.status_code='active') AS wecom_username,
               max(e.updated_at) FILTER (WHERE e.status_code='active') AS wecom_updated_at,
               (max(e.row_version) FILTER (WHERE e.status_code='active'))::int AS wecom_row_version,
               bool_or(e.status_code='active' AND sc.subject_count > 1) AS wecom_subject_duplicate
        FROM iam.external_identities e
        LEFT JOIN (
          SELECT provider_code, external_subject, count(*)::int AS subject_count
          FROM iam.external_identities WHERE status_code='active'
          GROUP BY provider_code, external_subject
        ) sc ON sc.provider_code=e.provider_code AND sc.external_subject=e.external_subject
        WHERE e.provider_code='wecom'
        GROUP BY e.user_id
      ), base AS (
        SELECT u.id::text AS user_id, u.username::text AS username, u.display_name,
               u.status_code, u.region_id::text AS region_id, rg.region_name,
               内部任职.org_unit_name AS internal_org_unit_name,
               COALESCE(rs.role_codes, ARRAY[]::text[]) AS role_codes,
               COALESCE(rs.role_names, ARRAY[]::text[]) AS role_names,
               COALESCE(es.eteams_total,0) AS eteams_total,
               CASE WHEN COALESCE(es.eteams_active,0)>1 OR COALESCE(es.eteams_subject_duplicate,false) THEN 'duplicate'
                    WHEN COALESCE(es.eteams_active,0)=1 THEN 'active'
                    WHEN COALESCE(cs.eteams_pending,0)>0 THEN 'pending'
                    WHEN COALESCE(es.eteams_inactive,0)>0 THEN 'disabled' ELSE 'missing' END AS eteams_status,
               es.eteams_subject, es.eteams_username, es.eteams_updated_at, es.eteams_row_version,
               cs.eteams_pending, cs.candidate_subject, cs.candidate_username,
               COALESCE(ws.wecom_total,0) AS wecom_total,
               CASE WHEN COALESCE(ws.wecom_active,0)>1 OR COALESCE(ws.wecom_subject_duplicate,false) THEN 'duplicate'
                    WHEN COALESCE(ws.wecom_active,0)=1 THEN 'active'
                    WHEN COALESCE(ws.wecom_inactive,0)>0 THEN 'disabled' ELSE 'missing' END AS wecom_status,
               ws.wecom_subject, ws.wecom_username, ws.wecom_updated_at, ws.wecom_row_version
        FROM iam.users u
        JOIN LATERAL (
          SELECT ou.unit_name AS org_unit_name
          FROM org.staff_assignments sa
          JOIN org.org_units ou ON ou.id=sa.org_unit_id
          WHERE sa.user_id=u.id
            AND sa.expired_at IS NULL
            AND ou.unit_type NOT LIKE 'channel_%'
            AND ou.status_code IN ('active','draft')
          ORDER BY sa.is_primary DESC,sa.effective_at DESC,sa.id
          LIMIT 1
        ) 内部任职 ON TRUE
        LEFT JOIN org.regions rg ON rg.id=u.region_id
        LEFT JOIN role_stats rs ON rs.user_id=u.id
        LEFT JOIN eteams_stats es ON es.user_id=u.id
        LEFT JOIN candidate_stats cs ON cs.user_id=u.id
        LEFT JOIN wecom_stats ws ON ws.user_id=u.id
        WHERE ${条件}
      ), filtered AS (
        SELECT * FROM base WHERE TRUE ${provider条件} ${状态条件}
      )`;
    // 外部身份映射的卡片口径必须是「映射记录数」，不能复用 total（total 是目录内账号数）。
    const 映射统计结果 = await this.pool.query(
      `${基础查询} SELECT
          count(*)::int AS "mappingTotal",
          count(*) FILTER (WHERE e.status_code='active')::int AS "mappingActive",
          count(*) FILTER (WHERE e.status_code='active' AND e.provider_code='eteams')::int AS "mappingEteamsActive",
          count(*) FILTER (WHERE e.status_code='active' AND e.provider_code='wecom')::int AS "mappingWecomActive"
        FROM filtered f JOIN iam.external_identities e ON e.user_id = f.user_id::uuid`,
      参数值,
    );
    const countResult = await this.pool.query(
      `${基础查询} SELECT count(*)::int AS total,
        count(*) FILTER (WHERE eteams_status='active')::int AS "eteamsActive",
        count(*) FILTER (WHERE eteams_status='missing')::int AS "eteamsMissing",
        count(*) FILTER (WHERE eteams_status='pending')::int AS "eteamsPending",
        count(*) FILTER (WHERE wecom_status='active')::int AS "wecomActive",
        count(*) FILTER (WHERE wecom_status='missing')::int AS "wecomMissing",
        count(*) FILTER (WHERE eteams_status IN ('disabled','duplicate') OR wecom_status IN ('disabled','duplicate'))::int AS abnormal
        FROM filtered`,
      参数值,
    );
    const offset = (参数.page - 1) * 参数.pageSize;
    const rows = await this.pool.query(
      `${基础查询} SELECT user_id AS "userId", username, display_name AS "displayName", status_code AS "statusCode",
        region_id AS "regionId", region_name AS "regionName", internal_org_unit_name AS "internalOrgUnitName",
        role_codes AS "roleCodes", role_names AS "roleNames",
        jsonb_build_object('status', eteams_status, 'externalSubject', eteams_subject, 'externalUsername', eteams_username,
          'updatedAt', eteams_updated_at, 'rowVersion', eteams_row_version) AS eteams,
        CASE WHEN eteams_pending > 0 THEN jsonb_build_object('status','pending','externalSubject',candidate_subject,'externalUsername',candidate_username) END AS "eteamsCandidate",
        jsonb_build_object('status', wecom_status, 'externalSubject', wecom_subject, 'externalUsername', wecom_username,
          'updatedAt', wecom_updated_at, 'rowVersion', wecom_row_version) AS wecom
       FROM filtered ORDER BY display_name, username, user_id LIMIT $${参数值.length + 1} OFFSET $${参数值.length + 2}`,
      [...参数值, 参数.pageSize, offset],
    );
    const summary = countResult.rows[0] || {};
    const 映射统计 = 映射统计结果.rows[0] || {};
    return {
      items: rows.rows,
      summary: {
        total: Number(summary.total || 0),
        mappingTotal: Number(映射统计.mappingTotal || 0),
        mappingActive: Number(映射统计.mappingActive || 0),
        mappingEteamsActive: Number(映射统计.mappingEteamsActive || 0),
        mappingWecomActive: Number(映射统计.mappingWecomActive || 0),
        eteamsActive: Number(summary.eteamsActive || 0),
        eteamsMissing: Number(summary.eteamsMissing || 0),
        eteamsPending: Number(summary.eteamsPending || 0),
        wecomActive: Number(summary.wecomActive || 0),
        wecomMissing: Number(summary.wecomMissing || 0),
        abnormal: Number(summary.abnormal || 0),
      },
      pagination: { page: 参数.page, pageSize: 参数.pageSize, total: Number(summary.total || 0) },
    };
  }
  async 新建泛微OA身份候选(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    const 候选 = 读取泛微OA候选输入(input);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 校验泛微OA目标账号(db, userId);
      await 校验泛微OA候选可写入(db, userId, 候选.externalSubject);
      const 结果 = await db.query(
        `INSERT INTO iam.external_identity_candidates(
           user_id,provider_code,external_subject,external_username,source_code,created_by_user_id
         ) VALUES($1::uuid,'eteams',$2,$3,$4,$5::uuid)
         RETURNING id::text AS id,external_subject AS "externalSubject",external_username AS "externalUsername",
                   source_code AS "sourceCode",status_code AS "statusCode",created_at AS "createdAt",row_version AS "rowVersion"`,
        [userId, 候选.externalSubject, 候选.externalUsername, 候选.sourceCode, 操作人],
      );
      await 审计(
        db,
        actor,
        操作人,
        "eteams_identity.candidate_created",
        结果.rows[0].id,
        结果.rows[0],
      );
      return 结果.rows[0];
    });
  }
  async 更新泛微OA身份候选(
    userId: string,
    candidateId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ) {
    const 候选 = 读取泛微OA候选输入(input);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 校验泛微OA目标账号(db, userId);
      const 原记录 = await 查询并锁定泛微OA候选(db, userId, candidateId);
      if (原记录.status_code !== "pending")
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_CANDIDATE_FINALIZED",
          "已完成核验的候选不能再修改。",
          409,
        );
      if (Number(原记录.row_version) !== 版本(input)) throw 冲突();
      await 校验泛微OA候选可写入(db, userId, 候选.externalSubject, candidateId);
      const 结果 = await db.query(
        `UPDATE iam.external_identity_candidates
         SET external_subject=$1,external_username=$2,source_code=$3,updated_at=now(),row_version=row_version+1
         WHERE id=$4::uuid AND row_version=$5
         RETURNING id::text AS id,external_subject AS "externalSubject",external_username AS "externalUsername",
                   source_code AS "sourceCode",status_code AS "statusCode",updated_at AS "updatedAt",row_version AS "rowVersion"`,
        [候选.externalSubject, 候选.externalUsername, 候选.sourceCode, candidateId, 版本(input)],
      );
      if (!结果.rows[0]) throw 冲突();
      await 审计(
        db,
        actor,
        操作人,
        "eteams_identity.candidate_updated",
        candidateId,
        结果.rows[0],
        原记录,
      );
      return 结果.rows[0];
    });
  }
  async 确认泛微OA身份候选(
    userId: string,
    candidateId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ) {
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 校验泛微OA目标账号(db, userId);
      const 候选 = await 查询并锁定泛微OA候选(db, userId, candidateId);
      if (候选.status_code !== "pending")
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_CANDIDATE_FINALIZED",
          "该候选已完成核验，不能重复确认。",
          409,
        );
      if (Number(候选.row_version) !== 版本(input)) throw 冲突();
      const 已有用户映射 = await db.query(
        `SELECT id::text AS id,external_subject
         FROM iam.external_identities
         WHERE user_id=$1::uuid AND provider_code='eteams' AND status_code='active'
         FOR UPDATE`,
        [userId],
      );
      if (已有用户映射.rows[0])
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_ALREADY_CONFIRMED",
          "该账号已有已确认的泛微 OA 身份，禁止直接覆盖；请先停用旧映射并保留核验记录。",
          409,
        );
      const 已有外部映射 = await db.query(
        `SELECT user_id::text AS "userId"
         FROM iam.external_identities
         WHERE provider_code='eteams' AND external_subject=$1 AND status_code='active'
         FOR UPDATE`,
        [候选.external_subject],
      );
      if (已有外部映射.rows[0])
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_SUBJECT_BOUND",
          "该泛微 OA userid 已绑定其他有效账号，不能重复确认。",
          409,
        );
      const 正式映射 = await db.query(
        `INSERT INTO iam.external_identities(
           user_id,provider_code,external_subject,external_username,status_code
         ) VALUES($1::uuid,'eteams',$2,$3,'active')
         RETURNING id::text AS id,external_subject AS "externalSubject",external_username AS "externalUsername",
                   status_code AS "statusCode",created_at AS "createdAt",updated_at AS "updatedAt",row_version AS "rowVersion"`,
        [userId, 候选.external_subject, 候选.external_username],
      );
      const 已确认候选 = await db.query(
        `UPDATE iam.external_identity_candidates
         SET status_code='confirmed',verification_note=$1,verified_by_user_id=$2::uuid,verified_at=now(),
             updated_at=now(),row_version=row_version+1
         WHERE id=$3::uuid AND row_version=$4
         RETURNING id::text AS id,status_code AS "statusCode",verification_note AS "verificationNote",
                   verified_at AS "verifiedAt",row_version AS "rowVersion"`,
        [可选受限文本(input, "verificationNote", 500), 操作人, candidateId, 版本(input)],
      );
      if (!已确认候选.rows[0]) throw 冲突();
      await 审计(
        db,
        actor,
        操作人,
        "eteams_identity.confirmed",
        正式映射.rows[0].id,
        { formalIdentity: 正式映射.rows[0], candidate: 已确认候选.rows[0] },
        候选,
      );
      return { formalIdentity: 正式映射.rows[0], candidate: 已确认候选.rows[0] };
    });
  }
  async 驳回泛微OA身份候选(
    userId: string,
    candidateId: string,
    input: Record<string, unknown>,
    actor: 组织操作人,
  ) {
    const 原因 = 受限文本(input, "rejectedReason", 200);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 校验泛微OA目标账号(db, userId);
      const 候选 = await 查询并锁定泛微OA候选(db, userId, candidateId);
      if (候选.status_code !== "pending")
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_CANDIDATE_FINALIZED",
          "该候选已完成核验，不能重复驳回。",
          409,
        );
      if (Number(候选.row_version) !== 版本(input)) throw 冲突();
      const 结果 = await db.query(
        `UPDATE iam.external_identity_candidates
         SET status_code='rejected',rejected_reason=$1,verified_by_user_id=$2::uuid,verified_at=now(),
             updated_at=now(),row_version=row_version+1
         WHERE id=$3::uuid AND row_version=$4
         RETURNING id::text AS id,status_code AS "statusCode",rejected_reason AS "rejectedReason",
                   verified_at AS "verifiedAt",row_version AS "rowVersion"`,
        [原因, 操作人, candidateId, 版本(input)],
      );
      if (!结果.rows[0]) throw 冲突();
      await 审计(
        db,
        actor,
        操作人,
        "eteams_identity.candidate_rejected",
        candidateId,
        结果.rows[0],
        候选,
      );
      return 结果.rows[0];
    });
  }
  async 停用泛微OA身份(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    const 映射Id = 标识(input, "identityId");
    const 原因 = 受限文本(input, "reason", 200);
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 校验泛微OA目标账号(db, userId, true);
      const 原映射 = await db.query(
        `SELECT id::text AS id,user_id::text AS "userId",external_subject AS "externalSubject",
                external_username AS "externalUsername",status_code,row_version
         FROM iam.external_identities
         WHERE id=$1::uuid AND user_id=$2::uuid AND provider_code='eteams'
         FOR UPDATE`,
        [映射Id, userId],
      );
      if (!原映射.rows[0])
        throw new 应用错误("ORG_EXTERNAL_IDENTITY_NOT_FOUND", "泛微 OA 正式身份不存在。", 404);
      if (原映射.rows[0].status_code !== "active")
        throw new 应用错误("ORG_EXTERNAL_IDENTITY_DISABLED", "该泛微 OA 身份已停用。", 409);
      if (Number(原映射.rows[0].row_version) !== 版本(input)) throw 冲突();
      const 结果 = await db.query(
        `UPDATE iam.external_identities
         SET status_code='disabled',updated_at=now(),row_version=row_version+1
         WHERE id=$1::uuid AND row_version=$2
         RETURNING id::text AS id,external_subject AS "externalSubject",external_username AS "externalUsername",
                   status_code AS "statusCode",updated_at AS "updatedAt",row_version AS "rowVersion"`,
        [映射Id, 版本(input)],
      );
      if (!结果.rows[0]) throw 冲突();
      await 审计(
        db,
        actor,
        操作人,
        "eteams_identity.disabled",
        映射Id,
        { identity: 结果.rows[0], reason: 原因 },
        原映射.rows[0],
      );
      return 结果.rows[0];
    });
  }
  async 预览泛微OA身份接管(userId: string, externalSubject: string) {
    const [目标账号, 来源, 目标映射, 待核验] = await Promise.all([
      查询账号恢复上下文(this.pool, userId),
      this.pool.query(
        `SELECT e.id::text AS "identityId",e.user_id::text AS "sourceUserId",
              u.username::text AS "sourceUsername",u.display_name AS "sourceDisplayName",
              u.status_code AS "sourceStatusCode",u.offboarding_status AS "sourceOffboardingStatus",
              e.external_subject AS "externalSubject",e.external_username AS "externalUsername",
              e.row_version::int AS "sourceRowVersion"
         FROM iam.external_identities e
         JOIN iam.users u ON u.id=e.user_id
        WHERE e.provider_code='eteams' AND e.external_subject=$1 AND e.status_code='active'`,
        [externalSubject],
      ),
      this.pool.query(
        `SELECT id::text AS id FROM iam.external_identities
          WHERE user_id=$1::uuid AND provider_code='eteams' AND status_code='active'`,
        [userId],
      ),
      this.pool.query(
        `SELECT id::text AS id FROM iam.external_identity_candidates
          WHERE user_id=$1::uuid AND provider_code='eteams' AND status_code='pending'`,
        [userId],
      ),
    ]);
    const 来源映射 = 来源.rows[0] || null;
    const canTakeover = Boolean(
      来源映射 &&
      来源映射.sourceUserId !== userId &&
      来源映射.sourceStatusCode === "disabled" &&
      目标账号.statusCode === "active" &&
      !目标账号.archivedUsername &&
      !目标映射.rows[0] &&
      !待核验.rows[0],
    );
    return {
      readOnly: true,
      targetUser: 目标账号,
      sourceIdentity: 来源映射,
      canTakeover,
      notice: canTakeover
        ? "确认后来源映射将停用，目标账号获得该泛微 userid；旧映射和审计记录保留。"
        : "仅允许把已停用账号的有效泛微映射接管给未绑定映射的启用账号。",
    };
  }
  async 接管泛微OA身份(userId: string, input: Record<string, unknown>, actor: 组织操作人) {
    const externalSubject = 受限文本(input, "externalSubject", 200);
    const reason = 受限文本(input, "reason", 200);
    const confirmationUsername = 文本(input, "confirmationUsername");
    const sourceConfirmationUsername = 文本(input, "sourceConfirmationUsername");
    return this.事务(async (db) => {
      const 操作人 = await this.操作人(db, actor);
      await 锁定交接目标账号(db, userId);
      const 目标账号 = await 查询账号恢复上下文(db, userId);
      if (目标账号.statusCode !== "active")
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_USER_INACTIVE",
          "目标账号必须处于启用状态。",
          409,
        );
      if (confirmationUsername.toLowerCase() !== 目标账号.username.toLowerCase())
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_TAKEOVER_CONFIRMATION_INVALID",
          "二次确认账号与目标账号不一致。",
          400,
        );
      const 来源 = await db.query(
        `SELECT e.id::text AS "identityId",e.user_id::text AS "sourceUserId",
                u.username::text AS "sourceUsername",u.display_name AS "sourceDisplayName",
                u.status_code AS "sourceStatusCode",e.external_subject AS "externalSubject",
                e.external_username AS "externalUsername",e.row_version::int AS "sourceRowVersion"
           FROM iam.external_identities e
           JOIN iam.users u ON u.id=e.user_id
          WHERE e.provider_code='eteams' AND e.external_subject=$1 AND e.status_code='active'
          FOR UPDATE`,
        [externalSubject],
      );
      const 来源映射 = 来源.rows[0];
      if (!来源映射)
        throw new 应用错误("ORG_EXTERNAL_IDENTITY_NOT_FOUND", "未找到该有效泛微 OA userid。", 404);
      if (来源映射.sourceUserId === userId)
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_TAKEOVER_SAME_USER",
          "来源账号和目标账号不能相同。",
          400,
        );
      if (sourceConfirmationUsername.toLowerCase() !== 来源映射.sourceUsername.toLowerCase())
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_TAKEOVER_SOURCE_CONFIRMATION_INVALID",
          "来源账号二次确认不一致。",
          400,
        );
      if (来源映射.sourceStatusCode !== "disabled")
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_TAKEOVER_SOURCE_ACTIVE",
          "只有已停用来源账号的泛微映射可以接管。",
          409,
        );
      const 已有目标映射 = await db.query(
        `SELECT id::text AS id FROM iam.external_identities
          WHERE user_id=$1::uuid AND provider_code='eteams' AND status_code='active'
          FOR UPDATE`,
        [userId],
      );
      if (已有目标映射.rows[0])
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_ALREADY_CONFIRMED",
          "目标账号已有有效泛微 OA 身份，请先停用后再接管。",
          409,
        );
      const 待核验 = await db.query(
        `SELECT 1 FROM iam.external_identity_candidates
          WHERE user_id=$1::uuid AND provider_code='eteams' AND status_code='pending'
          LIMIT 1 FOR KEY SHARE`,
        [userId],
      );
      if (待核验.rows[0])
        throw new 应用错误(
          "ORG_EXTERNAL_IDENTITY_CANDIDATE_PENDING",
          "目标账号已有待核验泛微身份，请先完成或驳回。",
          409,
        );
      const 停用来源 = await db.query(
        `UPDATE iam.external_identities
            SET status_code='disabled',updated_at=now(),row_version=row_version+1
          WHERE id=$1::uuid AND status_code='active'
          RETURNING id::text AS id,external_subject AS "externalSubject",status_code AS "statusCode",
                    row_version::int AS "rowVersion"`,
        [来源映射.identityId],
      );
      if (!停用来源.rows[0]) throw 冲突();
      const 新映射 = await db.query(
        `INSERT INTO iam.external_identities(user_id,provider_code,external_subject,external_username,status_code)
         VALUES($1::uuid,'eteams',$2,$3,'active')
         RETURNING id::text AS id,user_id::text AS "userId",external_subject AS "externalSubject",
                   external_username AS "externalUsername",status_code AS "statusCode",row_version::int AS "rowVersion"`,
        [userId, 来源映射.externalSubject, 来源映射.externalUsername],
      );
      const 结果 = {
        sourceIdentity: 停用来源.rows[0],
        activeIdentity: 新映射.rows[0],
        sourceUserId: 来源映射.sourceUserId,
        targetUserId: userId,
      };
      await 审计(
        db,
        actor,
        操作人,
        "eteams_identity.takeover",
        新映射.rows[0].id,
        { ...结果, reason },
        来源映射,
      );
      return 结果;
    });
  }
  async 查询账号冲突() {
    const 结果 = await this.pool.query<{
      id: string;
      username: string;
      displayName: string;
      statusCode: string;
      regionName: string | null;
      roleNames: string[];
      currentBusinessCount: number;
    }>(
      `WITH 同名启用账号 AS (
         SELECT display_name
         FROM iam.users
         WHERE status_code='active'
         GROUP BY display_name
         HAVING count(*) > 1
       )
       SELECT u.id::text AS id,u.username::text AS username,u.display_name AS "displayName",
              u.status_code AS "statusCode",region.region_name AS "regionName",
              COALESCE(角色.role_names,ARRAY[]::text[]) AS "roleNames",
              COALESCE(当前业务.total_count,0)::int AS "currentBusinessCount"
       FROM iam.users u
       JOIN 同名启用账号 同名 ON 同名.display_name=u.display_name
       LEFT JOIN LATERAL (
         SELECT region_name
         FROM org.regions
         WHERE id=COALESCE(
           u.region_id,
           (
             SELECT ou.region_id
             FROM org.staff_assignments sa
             JOIN org.org_units ou ON ou.id=sa.org_unit_id
             WHERE sa.user_id=u.id AND sa.expired_at IS NULL
             ORDER BY sa.is_primary DESC,sa.effective_at DESC
             LIMIT 1
           )
         )
       ) region ON true
       LEFT JOIN LATERAL (
         SELECT array_agg(r.role_name ORDER BY r.role_name) AS role_names
         FROM iam.user_roles ur
         JOIN iam.roles r ON r.id=ur.role_id AND r.status_code='active'
         WHERE ur.user_id=u.id
       ) 角色 ON true
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS total_count
         FROM (
           SELECT id FROM crm.customers WHERE owner_user_id=u.id AND status_code='active'
           UNION ALL SELECT id FROM crm.registrations
             WHERE owner_user_id=u.id AND status_code IN ('draft','pending','approved')
           UNION ALL SELECT id FROM crm.opportunities WHERE owner_user_id=u.id AND status_code='active'
           UNION ALL SELECT id FROM crm.quotes
             WHERE owner_user_id=u.id AND status_code IN ('draft','submitted','approved')
           UNION ALL SELECT id FROM crm.orders
             WHERE owner_user_id=u.id AND status_code IN (
               'draft','pending_primary_confirm','primary_confirmed','pending_superadmin_confirm',
               'confirmed','processing','shipped'
             )
         ) 当前对象
       ) 当前业务 ON true
       WHERE u.status_code='active'
       ORDER BY u.display_name,u.username`,
    );
    const 分组 = new Map<string, Array<(typeof 结果.rows)[number]>>();
    for (const item of 结果.rows)
      分组.set(item.displayName, [...(分组.get(item.displayName) || []), item]);
    return {
      sameDisplayNameGroups: [...分组.entries()].map(([displayName, users]) => ({
        displayName,
        users,
      })),
    };
  }
  async 预览企业微信身份导入(file: 企业微信映射导入文件) {
    return this.构建企业微信身份导入预览(this.pool, file);
  }
  async 确认企业微信身份导入(file: 企业微信映射导入文件, actor: 组织操作人) {
    return this.事务(
      async (db) => {
        const 操作人 = await this.操作人(db, actor);
        const 预览 = await this.构建企业微信身份导入预览(db, file);
        if (预览.summary.blocked > 0)
          throw new 应用错误(
            "ORG_WECOM_IMPORT_BLOCKED",
            "企业微信映射预览存在阻断项，不能确认导入。",
            409,
            { summary: 预览.summary },
          );

        const 新增行 = 预览.rows.filter((item) => item.status === "ready" && item.user);
        if (!新增行.length)
          throw new 应用错误(
            "ORG_WECOM_IMPORT_NOTHING_TO_IMPORT",
            "没有可新增的企业微信身份；请检查预览结果后重试。",
            409,
            { summary: 预览.summary },
          );

        const 新增身份: Array<{
          id: string;
          userId: string;
          username: string;
          displayName: string;
          wecomUserId: string;
          rowNumber: number;
        }> = [];
        for (const row of 新增行) {
          const 身份 = await db.query<{
            id: string;
            userId: string;
            externalSubject: string;
            externalUsername: string | null;
          }>(
            `INSERT INTO iam.external_identities(
               user_id,provider_code,external_subject,external_username,status_code
             ) VALUES($1::uuid,'wecom',$2,$3,'active')
             RETURNING id::text AS id,user_id::text AS "userId",external_subject AS "externalSubject",
                       external_username AS "externalUsername"`,
            [row.user!.id, row.wecomUserId, row.displayName],
          );
          const 新身份 = 身份.rows[0];
          if (!新身份)
            throw new 应用错误(
              "ORG_WECOM_IMPORT_WRITE_FAILED",
              "企业微信身份写入后未返回记录，导入已回滚。",
              500,
            );
          const 记录 = {
            id: 新身份.id,
            userId: 新身份.userId,
            username: row.user!.username,
            displayName: row.displayName,
            wecomUserId: 新身份.externalSubject,
            rowNumber: row.rowNumber,
          };
          新增身份.push(记录);
          await 审计(db, actor, 操作人, "wecom_identity.imported", 记录.id, {
            ...记录,
            sourceFileName: file.fileName,
            sourceSha256: file.sourceSha256,
          });
        }
        return {
          imported: 新增身份.length,
          unchanged: 预览.summary.unchanged,
          waitingForUser: 预览.summary.waitingForUser,
          blocked: 0,
          sourceSha256: file.sourceSha256,
          identities: 新增身份,
        };
      },
      { serializable: true },
    );
  }
  async 校正企业微信身份(input: Record<string, unknown>, actor: 组织操作人) {
    const 校正 = 读取企业微信身份校正输入(input);
    return this.事务(
      async (db) => {
        const 操作人 = await this.操作人(db, actor);
        const 目标账号 = await db.query<{
          id: string;
          username: string;
          displayName: string;
          statusCode: string;
        }>(
          `SELECT id::text AS id,username::text AS username,display_name AS "displayName",status_code AS "statusCode"
           FROM iam.users
           WHERE id=$1::uuid
           FOR UPDATE`,
          [校正.targetUserId],
        );
        const 目标 = 目标账号.rows[0];
        if (!目标) throw new 应用错误("ORG_USER_NOT_FOUND", "目标 V3 账号不存在。", 404);
        if (目标.statusCode !== "active")
          throw new 应用错误(
            "ORG_WECOM_IDENTITY_TARGET_INACTIVE",
            "目标 V3 账号未启用，不能校正企业微信身份。",
            409,
          );
        if (目标.username.toLowerCase() !== 校正.confirmationUsername.toLowerCase())
          throw new 应用错误(
            "ORG_WECOM_IDENTITY_CONFIRMATION_INVALID",
            "二次确认账号与目标 V3 账号不一致。",
            400,
          );

        const 当前映射 = await db.query<企业微信有效身份>(
          `SELECT e.id::text AS id,e.user_id::text AS "userId",e.external_subject AS "externalSubject",
                  e.external_username AS "externalUsername",e.status_code AS "statusCode",
                  e.row_version::int AS "rowVersion",u.username::text AS "userUsername",
                  u.display_name AS "userDisplayName",u.status_code AS "userStatusCode"
           FROM iam.external_identities e
           JOIN iam.users u ON u.id=e.user_id
           WHERE e.provider_code='wecom'
             AND (e.user_id=$1::uuid OR e.external_subject=$2)
           FOR UPDATE OF e`,
          [校正.targetUserId, 校正.wecomUserId],
        );
        const 需确认映射 = 当前映射.rows.filter(
          (item) =>
            (item.userId === 校正.targetUserId && item.statusCode === "active") ||
            item.externalSubject === 校正.wecomUserId,
        );
        if (!映射版本集合一致(需确认映射, 校正.expectedIdentities))
          throw new 应用错误(
            "ORG_WECOM_IDENTITY_PREVIEW_STALE",
            "企业微信映射已变化，请重新上传文件并核对阻断项后再校正。",
            409,
          );
        const 已一致映射 = 需确认映射[0];
        if (
          需确认映射.length === 1 &&
          已一致映射?.statusCode === "active" &&
          已一致映射.userId === 校正.targetUserId &&
          已一致映射.externalSubject === 校正.wecomUserId
        )
          throw new 应用错误(
            "ORG_WECOM_IDENTITY_ALREADY_MATCHED",
            "目标账号已绑定该企业微信 UserId。",
            409,
          );

        const 待停用 = 需确认映射.filter((item) => item.statusCode === "active");
        const 停用结果 = await Promise.all(
          待停用.map(async (item) => {
            const result = await db.query<企业微信有效身份>(
              `UPDATE iam.external_identities
               SET status_code='disabled',updated_at=now(),row_version=row_version+1
               WHERE id=$1::uuid AND row_version=$2
               RETURNING id::text AS id,user_id::text AS "userId",external_subject AS "externalSubject",
                         external_username AS "externalUsername",status_code AS "statusCode",
                         row_version::int AS "rowVersion"`,
              [item.id, item.rowVersion],
            );
            if (!result.rows[0]) throw 冲突();
            return {
              ...result.rows[0],
              ...(item.userUsername ? { userUsername: item.userUsername } : {}),
              ...(item.userDisplayName ? { userDisplayName: item.userDisplayName } : {}),
              ...(item.userStatusCode ? { userStatusCode: item.userStatusCode } : {}),
            };
          }),
        );
        const 新映射 = await db.query<企业微信有效身份>(
          `INSERT INTO iam.external_identities(
             user_id,provider_code,external_subject,external_username,status_code
           ) VALUES($1::uuid,'wecom',$2,$3,'active')
           RETURNING id::text AS id,user_id::text AS "userId",external_subject AS "externalSubject",
                     external_username AS "externalUsername",status_code AS "statusCode",row_version::int AS "rowVersion"`,
          [目标.id, 校正.wecomUserId, 目标.displayName],
        );
        const 有效映射 = 新映射.rows[0];
        if (!有效映射)
          throw new 应用错误(
            "ORG_WECOM_IDENTITY_CORRECTION_FAILED",
            "企业微信身份校正未生成有效映射。",
            500,
          );
        const 输出 = {
          targetUserId: 目标.id,
          wecomUserId: 校正.wecomUserId,
          disabledIdentities: 停用结果.map(企业微信身份输出),
          activeIdentity: 企业微信身份输出({
            ...有效映射,
            userUsername: 目标.username,
            userDisplayName: 目标.displayName,
            userStatusCode: 目标.statusCode,
          }),
        };
        await 审计(
          db,
          actor,
          操作人,
          "wecom_identity.corrected",
          有效映射.id,
          { ...输出, reason: 校正.reason },
          {
            expectedIdentities: 校正.expectedIdentities,
            identities: 需确认映射.map(企业微信身份输出),
          },
        );
        return 输出;
      },
      { serializable: true },
    );
  }
  async 执行幂等<T>(参数: 组织幂等参数, 操作: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO ops.idempotency_keys(scope_code,idem_key,request_hash,status_code,expires_at)
         VALUES($1,$2,$3,'processing',now() + interval '24 hours')
         ON CONFLICT(scope_code,idem_key) DO NOTHING RETURNING id::text AS id`,
        [参数.作用域, 参数.幂等键, 参数.请求哈希],
      );
      if (!inserted.rows[0]) {
        const existing = await client.query<{
          request_hash: string;
          status_code: "processing" | "succeeded" | "failed";
          response_json: T | null;
          expires_at: Date;
        }>(
          `SELECT request_hash,status_code,response_json,expires_at FROM ops.idempotency_keys
           WHERE scope_code=$1 AND idem_key=$2 FOR UPDATE`,
          [参数.作用域, 参数.幂等键],
        );
        const record = existing.rows[0];
        if (!record || record.request_hash !== 参数.请求哈希)
          throw new 应用错误("ORG_IDEMPOTENCY_CONFLICT", "幂等键已用于不同的请求内容。", 409);
        if (record.status_code === "succeeded" && record.response_json !== null) {
          await client.query("COMMIT");
          return record.response_json;
        }
        if (record.status_code !== "failed" && new Date(record.expires_at).getTime() > Date.now())
          throw new 应用错误("ORG_IDEMPOTENCY_PROCESSING", "请求正在处理中，请稍后重试。", 409);
        await client.query(
          `UPDATE ops.idempotency_keys SET status_code='processing',response_hash=NULL,response_json=NULL,
             expires_at=now() + interval '24 hours' WHERE scope_code=$1 AND idem_key=$2`,
          [参数.作用域, 参数.幂等键],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    try {
      const response = await 操作();
      await this.pool.query(
        `UPDATE ops.idempotency_keys SET status_code='succeeded',response_hash=$3,response_json=$4::jsonb
         WHERE scope_code=$1 AND idem_key=$2 AND status_code='processing'`,
        [
          参数.作用域,
          参数.幂等键,
          crypto.createHash("sha256").update(JSON.stringify(response)).digest("hex"),
          JSON.stringify(response),
        ],
      );
      return response;
    } catch (error) {
      await this.pool.query(
        "UPDATE ops.idempotency_keys SET status_code='failed' WHERE scope_code=$1 AND idem_key=$2 AND status_code='processing'",
        [参数.作用域, 参数.幂等键],
      );
      throw error;
    }
  }
  private async 写入(
    sql: string,
    params: unknown[],
    actor: 组织操作人,
    action: string,
    id?: string,
  ) {
    return this.事务(async (db) => {
      const user = await this.操作人(db, actor);
      const 需要操作人参数 = sql.includes("$" + String(params.length + 1));
      const r = await db.query(sql, 需要操作人参数 ? [...params, user] : params);
      if (!r.rows[0]) throw 冲突();
      await 审计(db, actor, user, action, id || r.rows[0].id, r.rows[0]);
      return r.rows[0];
    });
  }
  private async 构建企业微信身份导入预览(
    db: Pick<Pool, "query"> | PoolClient,
    file: 企业微信映射导入文件,
  ): Promise<企业微信映射导入预览> {
    const 姓名列表 = [...new Set(file.rows.map((item) => item.displayName).filter(Boolean))];
    const 账号列表 = [...new Set(file.rows.map((item) => item.wecomUserId).filter(Boolean))];
    const 用户 = await db.query<企业微信映射导入用户>(
      `SELECT id::text AS id,username::text AS username,display_name AS "displayName",status_code AS "statusCode"
       FROM iam.users
       WHERE display_name = ANY($1::text[])`,
      [姓名列表],
    );
    const 用户编号 = 用户.rows.map((item) => item.id);
    const 身份 = await db.query<企业微信有效身份>(
      `SELECT e.id::text AS id,e.user_id::text AS "userId",e.external_subject AS "externalSubject",
              e.external_username AS "externalUsername",e.status_code AS "statusCode",
              e.row_version::int AS "rowVersion",u.username::text AS "userUsername",
              u.display_name AS "userDisplayName",u.status_code AS "userStatusCode"
       FROM iam.external_identities e
       JOIN iam.users u ON u.id=e.user_id
       WHERE e.provider_code='wecom'
         AND (e.user_id = ANY($1::uuid[]) OR e.external_subject = ANY($2::text[]))`,
      [用户编号, 账号列表],
    );
    return 构建企业微信映射导入预览(file, 用户.rows, 身份.rows);
  }
  private async 校验部门导入行(
    db: Pick<Pool, "query"> | PoolClient,
    rows: Record<string, unknown>[],
  ): Promise<组织导入预览行[]> {
    const 已有部门 = await db.query<{ unit_name: string }>(
      "SELECT unit_name FROM org.org_units WHERE unit_type NOT LIKE 'channel_%' AND status_code IN ('active','draft')",
    );
    const 已有名称 = new Set(已有部门.rows.map((row) => row.unit_name.trim()));
    const 已出现名称 = new Set<string>();
    return rows.map((data, index) => {
      const errors: string[] = [];
      const name = 读取导入文本(data, "name");
      const parentName = 读取导入文本(data, "parentName");
      const statusCode = 读取导入文本(data, "statusCode") || "active";
      if (!name) errors.push("部门名称不能为空。");
      if (name.length > 100) errors.push("部门名称不能超过 100 个字符。");
      if (name && 已出现名称.has(name)) errors.push(`部门名称重复：${name}`);
      if (name && !已出现名称.has(name)) 已出现名称.add(name);
      if (parentName && !已有名称.has(parentName) && !已出现名称.has(parentName))
        errors.push(`上级部门不存在或未排在当前行之前：${parentName}`);
      if (!["active", "draft", "disabled"].includes(statusCode))
        errors.push("状态只能是 active、draft 或 disabled。");
      return {
        row: index + 1,
        status: errors.length ? "error" : "valid",
        data,
        errors,
      };
    });
  }
  private async 校验成员导入行(
    db: Pick<Pool, "query"> | PoolClient,
    rows: Record<string, unknown>[],
  ): Promise<组织导入预览行[]> {
    const 部门 = await db.query<{ unit_name: string; total: string }>(
      `SELECT unit_name, COUNT(*)::text AS total
         FROM org.org_units
        WHERE unit_type NOT LIKE 'channel_%' AND status_code IN ('active','draft')
        GROUP BY unit_name`,
    );
    const 部门数量 = new Map(部门.rows.map((row) => [row.unit_name.trim(), Number(row.total)]));
    const 用户名列表 = Array.from(
      new Set(rows.map((row) => 读取导入文本(row, "username").toLowerCase()).filter(Boolean)),
    );
    const 用户 = 用户名列表.length
      ? await db.query<{ username: string }>(
          "SELECT lower(username::text) AS username FROM iam.users WHERE lower(username::text)=ANY($1::text[]) AND status_code='active'",
          [用户名列表],
        )
      : { rows: [] as Array<{ username: string }> };
    const 有效用户 = new Set(用户.rows.map((row) => row.username));
    const 已出现用户 = new Set<string>();
    return rows.map((data, index) => {
      const errors: string[] = [];
      const username = 读取导入文本(data, "username");
      const departmentName = 读取导入文本(data, "departmentName");
      const 用户键 = username.toLowerCase();
      if (!username) errors.push("用户名不能为空。");
      if (!departmentName) errors.push("部门名称不能为空。");
      if (用户键 && 已出现用户.has(用户键)) errors.push(`同一用户只能出现一次：${username}`);
      if (用户键 && !已出现用户.has(用户键)) 已出现用户.add(用户键);
      if (username && !有效用户.has(用户键)) errors.push(`用户不存在或不可用：${username}`);
      if (departmentName) {
        const 数量 = 部门数量.get(departmentName) || 0;
        if (数量 === 0) errors.push(`部门不存在：${departmentName}`);
        if (数量 > 1) errors.push(`部门名称不唯一，请先在组织架构中消除重名：${departmentName}`);
      }
      return {
        row: index + 1,
        status: errors.length ? "error" : "valid",
        data,
        errors,
      };
    });
  }
  private async 创建组织导入任务(
    type: "org_units" | "org_staff",
    actor: 组织操作人,
    预览行: 组织导入预览行[],
  ): Promise<组织导入预览> {
    const batchId = `ORG-IMPORT-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const validCount = 预览行.filter((row) => row.status === "valid").length;
    const errorCount = 预览行.length - validCount;
    const 结果 = await this.pool.query<{ id: string }>(
      `INSERT INTO ops.import_export_tasks(
         task_type_code,business_type_code,status_code,requested_by_user_id,
         progress_percent,started_at,extra_json
       ) VALUES(
         'import',$1,'queued',
         (SELECT id FROM iam.users WHERE lower(username::text)=lower($2) LIMIT 1),
         0,now(),$3::jsonb
       ) RETURNING id::text AS id`,
      [
        type,
        actor.username,
        JSON.stringify({
          batchId,
          totalCount: 预览行.length,
          validCount,
          errorCount,
          uploadedBy: actor.username,
          rows: 预览行,
        }),
      ],
    );
    const taskId = 结果.rows[0]?.id;
    if (!taskId) throw new 应用错误("ORG_IMPORT_TASK_FAILED", "组织导入任务创建失败。", 500);
    const errorReportUrl = this.组织导入错误报告地址(type, taskId);
    await this.pool.query(
      `UPDATE ops.import_export_tasks SET extra_json=extra_json || $2::jsonb WHERE id=$1::uuid`,
      [taskId, JSON.stringify({ errorReportUrl })],
    );
    return {
      batchId,
      taskId,
      rows: 预览行,
      totalCount: 预览行.length,
      validCount,
      errorCount,
      errorReportUrl,
    };
  }
  private async 确保组织导入任务(
    type: "org_units" | "org_staff",
    actor: 组织操作人,
    rows: Record<string, unknown>[],
    taskId: string,
  ): Promise<string> {
    if (taskId) {
      const 已有 = await this.查询组织导入任务(taskId);
      if (!已有) throw new 应用错误("ORG_IMPORT_TASK_NOT_FOUND", "组织导入任务不存在。", 404);
      if (已有.type !== type)
        throw new 应用错误("ORG_IMPORT_TASK_TYPE_MISMATCH", "导入任务类型不匹配。", 409);
      return taskId;
    }
    const 预览 = await this.创建组织导入任务(
      type,
      actor,
      rows.map((data, index) => ({ row: index + 1, status: "valid", data, errors: [] })),
    );
    return 预览.taskId;
  }
  private async 完成组织导入任务(
    taskId: string,
    importedCount: number,
    status: "succeeded" | "failed",
    errorMessage = "",
  ): Promise<void> {
    await this.pool.query(
      `UPDATE ops.import_export_tasks
          SET status_code=$2,progress_percent=100,finished_at=now(),
              error_message=NULLIF($3,''),extra_json=extra_json || $4::jsonb
        WHERE id=$1::uuid`,
      [
        taskId,
        status,
        errorMessage,
        JSON.stringify({ importedCount, status, finishedAt: new Date().toISOString() }),
      ],
    );
  }
  private 组织导入错误报告地址(type: "org_units" | "org_staff", taskId: string): string {
    return type === "org_units"
      ? `/api/org/units/import/tasks/${taskId}/errors.csv`
      : `/api/org/staff/import/tasks/${taskId}/errors.csv`;
  }
  private async 事务<T>(
    action: (db: PoolClient) => Promise<T>,
    options: { serializable?: boolean } = {},
  ): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      if (options.serializable) await db.query("SET TRANSACTION ISOLATION LEVEL SERIALIZABLE");
      const v = await action(db);
      await db.query("COMMIT");
      return v;
    } catch (e) {
      await db.query("ROLLBACK");
      throw 转换数据库错误(e);
    } finally {
      db.release();
    }
  }
  private async 操作人(db: PoolClient, actor: 组织操作人): Promise<string> {
    const r = await db.query(
      "SELECT id::text FROM iam.users WHERE lower(username)=lower($1) AND status_code='active'",
      [actor.username],
    );
    if (!r.rows[0]) throw new 应用错误("ORG_SUBJECT_INVALID", "当前组织管理员账号不可用。", 403);
    return r.rows[0].id;
  }
}
function 构建树(
  rows: any[],
  成员映射?: Map<string, Array<{ username: string; displayName: string; assignmentId: string }>>,
) {
  const map = new Map(
    rows.map((r) => [r.id, { ...r, members: 成员映射?.get(r.id) || [], children: [] as any[] }]),
  );
  const roots: any[] = [];
  for (const node of map.values()) {
    const parent = node.parentUnitId && map.get(node.parentUnitId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return { items: roots };
}

function 生成组织编码() {
  return `AUTO-${crypto.randomBytes(6).toString("hex")}-${Date.now().toString(36)}`;
}

function 读取导入文本(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  return value === null || value === undefined ? "" : String(value).trim();
}

function 读取行数组(v: Record<string, unknown>) {
  const rows = v["rows"];
  if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== "object" || Array.isArray(r)))
    throw new 应用错误("ORG_REQUEST_INVALID", "rows必须是对象数组。", 400);
  return rows as Record<string, unknown>[];
}
async function 锁定(db: PoolClient, table: string, id: string) {
  const r = await db.query(`SELECT * FROM ${table} WHERE id=$1::uuid FOR UPDATE`, [id]);
  if (!r.rows[0]) throw 不存在("记录");
  return r.rows[0];
}
async function 校验负责人关系(
  db: PoolClient,
  参数: {
    subordinateAssignmentId: string;
    managerAssignmentId: string;
    relationType: string;
    effectiveAt: string;
    expiredAt: string | null;
    排除关系Id?: string;
  },
) {
  if (参数.expiredAt && 时间毫秒(参数.expiredAt) <= 时间毫秒(参数.effectiveAt))
    throw new 应用错误("ORG_RELATION_INVALID", "负责人关系结束时间必须晚于生效时间。", 409);
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [参数.subordinateAssignmentId]);
  const assignments = await db.query<{
    id: string;
    user_id: string;
    effective_at: Date;
    expired_at: Date | null;
  }>(
    `SELECT id::text,user_id::text,effective_at,expired_at FROM org.staff_assignments
     WHERE id=ANY($1::uuid[]) FOR UPDATE`,
    [[参数.subordinateAssignmentId, 参数.managerAssignmentId]],
  );
  if (assignments.rows.length !== 2) throw 不存在("任职");
  const subordinate = assignments.rows.find((item) => item.id === 参数.subordinateAssignmentId);
  const manager = assignments.rows.find((item) => item.id === 参数.managerAssignmentId);
  if (!subordinate || !manager) throw 不存在("任职");
  if (subordinate.user_id === manager.user_id)
    throw new 应用错误(
      "ORG_RELATION_SELF_REFERENCE",
      "负责人不能是同一用户的另一条任职记录。",
      409,
    );
  校验关系有效期(subordinate, 参数.effectiveAt, 参数.expiredAt, "下属任职");
  校验关系有效期(manager, 参数.effectiveAt, 参数.expiredAt, "负责人任职");
  if (参数.relationType !== "direct") return;
  const conflict = await db.query(
    `SELECT 1 FROM org.manager_relations
     WHERE subordinate_assignment_id=$1::uuid AND relation_type='direct'
       AND ($2::uuid IS NULL OR id<>$2::uuid)
       AND tstzrange(effective_at,COALESCE(expired_at,'infinity'::timestamptz),'[)')
           && tstzrange($3::timestamptz,COALESCE($4::timestamptz,'infinity'::timestamptz),'[)')
     LIMIT 1`,
    [参数.subordinateAssignmentId, 参数.排除关系Id || null, 参数.effectiveAt, 参数.expiredAt],
  );
  if (conflict.rows[0])
    throw new 应用错误(
      "ORG_DIRECT_MANAGER_CONFLICT",
      "同一任职在同一有效期内只能有一位直属负责人。",
      409,
    );
}
async function 锁定业务角色成员(
  db: PoolClient,
  staffAssignmentId: string | null,
  partnerMemberId: string | null,
): Promise<{ domainCode: "internal" | "channel"; effective_at: Date; expired_at: Date | null }> {
  if (staffAssignmentId) {
    const r = await db.query<{ effective_at: Date; expired_at: Date | null }>(
      "SELECT effective_at,expired_at FROM org.staff_assignments WHERE id=$1::uuid FOR UPDATE",
      [staffAssignmentId],
    );
    if (!r.rows[0]) throw 不存在("内部任职");
    return { domainCode: "internal", ...r.rows[0] };
  }
  const r = await db.query<{ effective_at: Date; expired_at: Date | null; status_code: string }>(
    "SELECT effective_at,expired_at,status_code FROM channel.partner_members WHERE id=$1::uuid FOR UPDATE",
    [partnerMemberId],
  );
  if (!r.rows[0]) throw 不存在("渠道成员");
  if (r.rows[0].status_code !== "active")
    throw new 应用错误("ORG_CHANNEL_MEMBER_DISABLED", "已停用的渠道成员不能指派业务角色。", 409);
  return { domainCode: "channel", ...r.rows[0] };
}
function 校验关系有效期(
  relation: { effective_at: Date; expired_at: Date | null },
  effectiveAt: string,
  expiredAt: string | null,
  名称: string,
) {
  if (时间毫秒(effectiveAt) < 时间毫秒(relation.effective_at))
    throw new 应用错误("ORG_RELATION_TIME_INVALID", `${名称}尚未在该生效时间启用。`, 409);
  if (relation.expired_at && (!expiredAt || 时间毫秒(expiredAt) > 时间毫秒(relation.expired_at)))
    throw new 应用错误("ORG_RELATION_TIME_INVALID", `${名称}的有效期不足以覆盖该关系。`, 409);
}
async function 锁定成员业务角色范围(
  db: PoolClient,
  staffAssignmentId: string | null,
  partnerMemberId: string | null,
) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
    staffAssignmentId ? `staff:${staffAssignmentId}` : `partner:${partnerMemberId}`,
  ]);
}
async function 校验成员业务角色不重叠(
  db: PoolClient,
  参数: {
    businessRoleId: string;
    staffAssignmentId: string | null;
    partnerMemberId: string | null;
    effectiveAt: string;
    expiredAt: string | null;
    isPrimaryDisplay: boolean;
  },
) {
  const duplicate = await db.query(
    `SELECT 1 FROM org.member_business_roles
     WHERE business_role_id=$1::uuid
       AND (($2::uuid IS NOT NULL AND staff_assignment_id=$2::uuid)
         OR ($3::uuid IS NOT NULL AND partner_member_id=$3::uuid))
       AND tstzrange(effective_at,COALESCE(expired_at,'infinity'::timestamptz),'[)')
           && tstzrange($4::timestamptz,COALESCE($5::timestamptz,'infinity'::timestamptz),'[)') LIMIT 1`,
    [
      参数.businessRoleId,
      参数.staffAssignmentId,
      参数.partnerMemberId,
      参数.effectiveAt,
      参数.expiredAt,
    ],
  );
  if (duplicate.rows[0])
    throw new 应用错误(
      "ORG_MEMBER_ROLE_CONFLICT",
      "同一成员在重叠有效期内不能重复持有同一业务角色。",
      409,
    );
  if (!参数.isPrimaryDisplay) return;
  const primary = await db.query(
    `SELECT 1 FROM org.member_business_roles
     WHERE is_primary_display=true
       AND (($1::uuid IS NOT NULL AND staff_assignment_id=$1::uuid)
         OR ($2::uuid IS NOT NULL AND partner_member_id=$2::uuid))
       AND tstzrange(effective_at,COALESCE(expired_at,'infinity'::timestamptz),'[)')
           && tstzrange($3::timestamptz,COALESCE($4::timestamptz,'infinity'::timestamptz),'[)') LIMIT 1`,
    [参数.staffAssignmentId, 参数.partnerMemberId, 参数.effectiveAt, 参数.expiredAt],
  );
  if (primary.rows[0])
    throw new 应用错误(
      "ORG_PRIMARY_BUSINESS_ROLE_CONFLICT",
      "同一成员在同一有效期内只能有一个主显示业务角色。",
      409,
    );
}
async function 审计(
  db: PoolClient,
  actor: 组织操作人,
  user: string,
  action: string,
  id: string | null,
  after: unknown,
  before?: unknown,
) {
  await db.query(
    "INSERT INTO audit.audit_logs(created_at,request_id,actor_user_id,actor_username,actor_name,actor_role,module_code,action_code,target_type,target_id,result_code,message,before_json,after_json,extra_json) VALUES(now(),$1,$2::uuid,$3,$3,$4,'organization',$5,'organization',$6,'success','组织架构操作',$7::jsonb,$8::jsonb,'{}'::jsonb)",
    [
      actor.requestId,
      user,
      actor.username,
      actor.role || "superadmin",
      action,
      id,
      JSON.stringify(before || {}),
      JSON.stringify(after),
    ],
  );
}

interface 交接账号上下文 {
  id: string;
  username: string;
  displayName: string;
  statusCode: string;
  offboardingStatus: string;
  regionId: string | null;
  regionName: string | null;
  roleCodes: string[];
}

interface 交接候选人 {
  id: string;
  username: string;
  displayName: string;
  regionId: string | null;
  regionName: string | null;
  roleCodes: string[];
}

interface 交接影响项 {
  domainCode: string;
  domainName: string;
  affectedCount: number;
}

interface 账号恢复上下文 {
  id: string;
  username: string;
  displayName: string;
  statusCode: string;
  offboardingStatus: string;
  handoverId: string | null;
  handoverStatus: string | null;
  rowVersion: number;
  archivedUsername: string | null;
}

interface 外部身份摘要 {
  id: string;
  userId: string;
  providerCode: string;
  externalSubject: string;
  externalUsername: string | null;
  statusCode: string;
}

async function 递增角色成员授权版本(db: PoolClient, roleId: string): Promise<void> {
  await db.query(
    `UPDATE iam.users u
        SET row_version=u.row_version+1,updated_at=now()
       FROM iam.user_roles ur
      WHERE ur.user_id=u.id AND ur.role_id=$1::uuid`,
    [roleId],
  );
}

async function 查询账号恢复上下文(db: Pool | PoolClient, userId: string): Promise<账号恢复上下文> {
  const 结果 = await db.query<账号恢复上下文>(
    `SELECT u.id::text AS id,u.username::text AS username,u.display_name AS "displayName",
            u.status_code AS "statusCode",u.offboarding_status AS "offboardingStatus",
            u.offboarding_handover_id::text AS "handoverId",h.status_code AS "handoverStatus",
            u.row_version::int AS "rowVersion",aa.archived_username::text AS "archivedUsername"
       FROM iam.users u
       LEFT JOIN org.offboarding_handover h ON h.id=u.offboarding_handover_id
       LEFT JOIN iam.account_archives aa ON aa.user_id=u.id
      WHERE u.id=$1::uuid`,
    [userId],
  );
  if (!结果.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
  return 结果.rows[0];
}

async function 查询账号归档预览(db: Pool | PoolClient, userId: string) {
  const [用户, 未完成交接项] = await Promise.all([
    查询账号恢复上下文(db, userId),
    db.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM org.offboarding_handover_items i
         JOIN org.offboarding_handover h ON h.id=i.handover_id
        WHERE h.user_id=$1::uuid AND i.status_code IN ('pending','transferring','failed')`,
      [userId],
    ),
  ]);
  const remainingItemCount = Number(未完成交接项.rows[0]?.count || 0);
  const canArchive =
    用户.statusCode === "disabled" &&
    用户.offboardingStatus === "offboarded" &&
    Boolean(用户.handoverId) &&
    ["completed", "closed"].includes(用户.handoverStatus || "") &&
    !用户.archivedUsername &&
    remainingItemCount === 0;
  return {
    readOnly: true,
    user: 用户,
    canArchive,
    remainingItemCount,
    notice: canArchive
      ? "归档会保留账号主键、业务引用和审计，仅释放原登录名；归档后该历史账号不能恢复登录。"
      : "只有已完成交接、已停用且不存在未处理交接项的账号可以归档清理。",
  };
}

function 可恢复账号(用户: 账号恢复上下文): boolean {
  return (
    用户.statusCode === "disabled" &&
    用户.offboardingStatus === "offboarded" &&
    Boolean(用户.handoverId) &&
    ["completed", "closed"].includes(用户.handoverStatus || "") &&
    !用户.archivedUsername
  );
}

async function 查询离职角色快照(db: Pool | PoolClient, handoverId: string | null) {
  if (!handoverId) return [];
  const 结果 = await db.query<{
    id: string;
    roleCode: string;
    roleName: string;
  }>(
    `SELECT role_id::text AS id,role_code AS "roleCode",role_name AS "roleName"
       FROM org.offboarding_role_snapshots
      WHERE handover_id=$1::uuid
      ORDER BY role_code`,
    [handoverId],
  );
  return 结果.rows;
}

async function 查询外部身份摘要(db: Pool | PoolClient, userIds: string[]): Promise<外部身份摘要[]> {
  if (!userIds.length) return [];
  const 结果 = await db.query<外部身份摘要>(
    `SELECT id::text AS id,user_id::text AS "userId",provider_code AS "providerCode",
            external_subject AS "externalSubject",external_username AS "externalUsername",
            status_code AS "statusCode"
       FROM iam.external_identities
      WHERE user_id=ANY($1::uuid[])
      ORDER BY user_id,provider_code,external_subject`,
    [userIds],
  );
  return 结果.rows;
}

async function 查询交接上下文(db: Pool | PoolClient, userId: string): Promise<交接账号上下文> {
  const 结果 = await db.query<交接账号上下文>(
    `SELECT
       u.id::text AS id,
       u.username::text AS username,
       u.display_name AS "displayName",
       u.status_code AS "statusCode",
       u.offboarding_status AS "offboardingStatus",
       COALESCE(u.region_id, 主职.region_id)::text AS "regionId",
       region.region_name AS "regionName",
       COALESCE(角色.role_codes, ARRAY[]::text[]) AS "roleCodes"
     FROM iam.users u
     LEFT JOIN LATERAL (
       SELECT ou.region_id
       FROM org.staff_assignments sa
       JOIN org.org_units ou ON ou.id=sa.org_unit_id
       WHERE sa.user_id=u.id AND sa.expired_at IS NULL
       ORDER BY sa.is_primary DESC, sa.effective_at DESC
       LIMIT 1
     ) 主职 ON true
     LEFT JOIN org.regions region ON region.id=COALESCE(u.region_id, 主职.region_id)
     LEFT JOIN LATERAL (
       SELECT array_agg(r.role_code ORDER BY r.role_code) AS role_codes
       FROM iam.user_roles ur
       JOIN iam.roles r ON r.id=ur.role_id AND r.status_code='active'
       WHERE ur.user_id=u.id
     ) 角色 ON true
     WHERE u.id=$1::uuid`,
    [userId],
  );
  if (!结果.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
  return 结果.rows[0];
}

async function 查询交接影响(
  db: Pool | PoolClient,
  target: 交接账号上下文,
): Promise<{ items: 交接影响项[]; totalCount: number }> {
  const 结果 = await db.query<交接影响项>(
    `SELECT domain_code AS "domainCode", domain_name AS "domainName", affected_count::int AS "affectedCount"
     FROM (
       SELECT 'customer'::text AS domain_code, '客户'::text AS domain_name, count(*) AS affected_count
       FROM crm.customers WHERE owner_user_id=$1::uuid AND status_code='active'
       UNION ALL SELECT 'registration','报备',count(*) FROM crm.registrations
         WHERE owner_user_id=$1::uuid AND status_code IN ('draft','pending','approved')
       UNION ALL SELECT 'opportunity','商机',count(*) FROM crm.opportunities
         WHERE owner_user_id=$1::uuid AND status_code='active'
       UNION ALL SELECT 'quote','报价',count(*) FROM crm.quotes
         WHERE owner_user_id=$1::uuid AND status_code IN ('draft','submitted','approved')
       UNION ALL SELECT 'order','订单',count(*) FROM crm.orders
         WHERE owner_user_id=$1::uuid AND status_code IN (
           'draft','pending_primary_confirm','primary_confirmed','pending_superadmin_confirm',
           'confirmed','processing','shipped'
         )
       UNION ALL SELECT 'approval','动态待办',count(*) FROM (
         SELECT approval.id
         FROM ops.approvals approval
         LEFT JOIN crm.registrations registration
           ON approval.target_type='registration' AND registration.id=approval.target_id
         LEFT JOIN crm.orders orders
           ON approval.target_type='order' AND orders.id=approval.target_id
         LEFT JOIN channel.partners partner
           ON partner.id=COALESCE(registration.partner_id,orders.partner_id,approval.applicant_partner_id)
         WHERE approval.status_code IN ('active','pending')
           AND (
             $2::boolean
             OR (
               $3::boolean
               AND $4::uuid IS NOT NULL
               AND COALESCE(
                 registration.region_id::text,
                 partner.region_id::text,
                 approval.extra_json->>'regionId',
                 ''
               )=$4::text
             )
           )
         UNION ALL
         SELECT registration.id
         FROM crm.registrations registration
         WHERE registration.status_code='pending'
           AND NOT EXISTS (
             SELECT 1 FROM ops.approvals approval
             WHERE approval.target_type='registration' AND approval.target_id=registration.id
           )
           AND (
             $2::boolean
             OR ($3::boolean AND $4::uuid IS NOT NULL AND registration.region_id=$4::uuid)
           )
       ) 待办
     ) affected
     ORDER BY domain_code`,
    [
      target.id,
      target.roleCodes.includes("superadmin"),
      target.roleCodes.some((角色) => ["admin", "region_manager"].includes(角色)),
      target.regionId,
    ],
  );
  const items = 结果.rows.map((item) => ({ ...item, affectedCount: Number(item.affectedCount) }));
  return { items, totalCount: items.reduce((总数, item) => 总数 + item.affectedCount, 0) };
}

async function 查询交接候选人(
  db: Pool | PoolClient,
  target: 交接账号上下文,
): Promise<交接候选人[]> {
  const 目标为超级管理员 = target.roleCodes.includes("superadmin");
  const 结果 = await db.query<交接候选人>(
    `SELECT
       u.id::text AS id,
       u.username::text AS username,
       u.display_name AS "displayName",
       COALESCE(u.region_id, 主职.region_id)::text AS "regionId",
       region.region_name AS "regionName",
       COALESCE(角色.role_codes, ARRAY[]::text[]) AS "roleCodes"
     FROM iam.users u
     LEFT JOIN LATERAL (
       SELECT ou.region_id
       FROM org.staff_assignments sa
       JOIN org.org_units ou ON ou.id=sa.org_unit_id
       WHERE sa.user_id=u.id AND sa.expired_at IS NULL
       ORDER BY sa.is_primary DESC,sa.effective_at DESC
       LIMIT 1
     ) 主职 ON true
     LEFT JOIN org.regions region ON region.id=COALESCE(u.region_id, 主职.region_id)
     LEFT JOIN LATERAL (
       SELECT array_agg(r.role_code ORDER BY r.role_code) AS role_codes
       FROM iam.user_roles ur
       JOIN iam.roles r ON r.id=ur.role_id AND r.status_code='active'
       WHERE ur.user_id=u.id
     ) 角色 ON true
     WHERE u.id<>$1::uuid
       AND u.status_code='active'
       AND u.offboarding_status IN ('active','reactivated')
       AND (
         ($2::boolean AND 'superadmin'=ANY(COALESCE(角色.role_codes,ARRAY[]::text[])))
         OR (
           NOT $2::boolean
           AND (
             'superadmin'=ANY(COALESCE(角色.role_codes,ARRAY[]::text[]))
             OR (
               COALESCE(角色.role_codes,ARRAY[]::text[]) && ARRAY['admin','region_manager']::text[]
               AND $3::uuid IS NOT NULL
               AND COALESCE(u.region_id, 主职.region_id)=$3::uuid
             )
           )
         )
       )
     ORDER BY CASE WHEN lower(u.username::text)='admin' THEN 0 ELSE 1 END,u.display_name,u.username`,
    [target.id, 目标为超级管理员, target.regionId],
  );
  return 结果.rows;
}

async function 锁定交接目标账号(db: PoolClient, userId: string): Promise<void> {
  const 结果 = await db.query("SELECT 1 FROM iam.users WHERE id=$1::uuid FOR UPDATE", [userId]);
  if (!结果.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
}

async function 锁定任职账号(db: PoolClient, userId: string): Promise<void> {
  const 结果 = await db.query("SELECT id FROM iam.users WHERE id=$1::uuid FOR UPDATE", [userId]);
  if (!结果.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
}

/** 任职是账号数据范围的正式来源；部门调整必须在同一事务同步账号区域。 */
async function 同步任职账号区域(db: PoolClient, userId: string, orgUnitId: string): Promise<void> {
  await db.query(
    `WITH 唯一匹配 AS (
       SELECT ou.id AS unit_id, MIN(r.id::text)::uuid AS region_id
         FROM org.org_units ou
         JOIN org.regions r
           ON r.region_level='region'
          AND r.status_code='active'
          AND btrim(r.region_name)=btrim(ou.unit_name)
        WHERE ou.id=$1::uuid
          AND ou.region_id IS NULL
        GROUP BY ou.id
       HAVING count(*)=1
     )
     UPDATE org.org_units ou
        SET region_id=唯一匹配.region_id,updated_at=now()
       FROM 唯一匹配
      WHERE ou.id=唯一匹配.unit_id`,
    [orgUnitId],
  );
  const 区域 = await db.query<{
    regionId: string | null;
    regionName: string | null;
    bigRegionName: string | null;
    unitName: string;
  }>(
    `SELECT ou.region_id::text AS "regionId",r.region_name AS "regionName",
            b.region_name AS "bigRegionName",ou.unit_name AS "unitName"
       FROM org.org_units ou
       LEFT JOIN org.regions r ON r.id=ou.region_id
       LEFT JOIN org.regions b ON b.id=r.parent_region_id
      WHERE ou.id=$1::uuid`,
    [orgUnitId],
  );
  const 行 = 区域.rows[0];
  if (!行) throw new 应用错误("ORG_UNIT_NOT_FOUND", "任职部门不存在。", 404);
  if (!行.regionId) {
    const 角色 = await db.query<{ roleCodes: string[] }>(
      `SELECT COALESCE(array_agg(r.role_code ORDER BY r.role_code)
                       FILTER (WHERE r.status_code='active'),ARRAY[]::text[]) AS "roleCodes"
         FROM iam.user_roles ur
         JOIN iam.roles r ON r.id=ur.role_id
        WHERE ur.user_id=$1::uuid`,
      [userId],
    );
    const 角色编码 = 角色.rows[0]?.roleCodes || [];
    const 需要区域 = 角色编码.some((编码) => ["admin", "region_manager"].includes(编码));
    if (需要区域 && !角色编码.includes("superadmin"))
      throw new 应用错误(
        "ORG_UNIT_REGION_UNBOUND",
        `任职部门“${行.unitName}”尚未绑定正式区域，不能调整区域管理账号。请先为部门绑定区域。`,
        409,
      );
  }
  await db.query(
    `UPDATE iam.users
        SET region_id=$2::uuid,
            extra_json=extra_json || jsonb_build_object(
              'region',COALESCE($3,''),
              'bigRegion',COALESCE($4,'')
            ),
            updated_at=now(),
            row_version=row_version+1
      WHERE id=$1::uuid`,
    [userId, 行.regionId, 行.regionName, 行.bigRegionName],
  );
}

async function 锁定交接接收账号(db: PoolClient, userId: string): Promise<void> {
  const 结果 = await db.query("SELECT id FROM iam.users WHERE id=$1::uuid FOR UPDATE", [userId]);
  if (!结果.rows[0])
    throw new 应用错误("ORG_OFFBOARDING_RECIPIENT_INVALID", "接收人账号不存在。", 409);
}

function 校验可发起账号交接(target: 交接账号上下文, actor: 组织操作人) {
  if (target.username.toLowerCase() === actor.username.toLowerCase())
    throw new 应用错误("ORG_SELF_DELETE_FORBIDDEN", "不能停用并归档当前登录账号。", 400);
  if (target.username.toLowerCase() === "admin")
    throw new 应用错误(
      "ORG_ADMIN_DELETE_FORBIDDEN",
      "内置 admin 超级管理员账号不可停用归档。",
      403,
    );
}

async function 校验可颁发证书(db: PoolClient, userId: string, templateId: string): Promise<void> {
  const 用户 = await db.query<{ status_code: string }>(
    "SELECT status_code FROM iam.users WHERE id=$1::uuid FOR UPDATE",
    [userId],
  );
  if (!用户.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
  if (用户.rows[0].status_code !== "active")
    throw new 应用错误("ORG_CERTIFICATION_MEMBER_INACTIVE", "已停用账号不能颁发证书。", 409);

  const 模板 = await db.query(
    "SELECT 1 FROM org.certification_templates WHERE id=$1::uuid AND status_code='active' FOR KEY SHARE",
    [templateId],
  );
  if (!模板.rows[0])
    throw new 应用错误("ORG_CERTIFICATION_TEMPLATE_INVALID", "所选证书不存在或已停用。", 409);

  const 有效成员关系 = await db.query(
    `SELECT EXISTS(
       SELECT 1 FROM org.staff_assignments
       WHERE user_id=$1::uuid AND expired_at IS NULL
     ) OR EXISTS(
       SELECT 1 FROM channel.partner_members
       WHERE user_id=$1::uuid AND status_code='active' AND archived_at IS NULL
     ) AS valid`,
    [userId],
  );
  if (有效成员关系.rows[0]?.valid !== true)
    throw new 应用错误(
      "ORG_CERTIFICATION_MEMBERSHIP_REQUIRED",
      "只能为具有有效内部任职或有效渠道成员关系的账号颁发证书。",
      409,
    );
}

interface 证书产品引用 {
  refType: "category" | "module" | "feature" | "hardware" | "package";
  refId: string;
}

interface 已解析证书产品 extends 证书产品引用 {
  code: string;
  name: string;
}

interface 证书导入解析行 {
  rowIndex: number;
  userId: string;
  username: string;
  displayName: string;
  partnerName: string;
  templateId: string;
  templateCode: string;
  templateName: string;
  templateIssuerName: string;
  category: string;
  issuedOn: string;
  expiresOn: string;
  certificateNo: string;
  existingCertificationId: string;
  action: "新增" | "更新期限";
  errors: string[];
}

interface 体系模板行 {
  id: string;
  templateCode: string;
  templateName: string;
  issuerName: string;
  validityMonths: number | null;
  certificationProductName: string | null;
}

interface 体系匹配结果 {
  partnerId: string;
  partnerName: string;
  userId: string;
  userName: string;
  errors: string[];
}

async function 匹配体系渠道成员(
  db: Pick<Pool, "query"> | PoolClient,
  行: 体系表证书行,
  partnerIds?: string[],
): Promise<体系匹配结果> {
  const 结果: 体系匹配结果 = { partnerId: "", partnerName: "", userId: "", userName: "", errors: [] };
  const 渠道名 = String(行.partnerName || "").trim();
  if (!渠道名) {
    结果.errors.push("渠道商名称为空。");
    return 结果;
  }
  const 紧凑 = 渠道名.replace(/\s+/g, "");
  const 宽松 = 渠道名.replace(/[\s（）()]/g, "");
  const 渠道 = await db.query<{ id: string; partnerName: string }>(
    `SELECT id::text AS id,partner_name AS "partnerName"
     FROM channel.partners
     WHERE status_code='active' AND deleted_at IS NULL
       AND (regexp_replace(partner_name,'\\s+','','g')=$1
            OR regexp_replace(partner_name,'[\\s（）()]','','g')=$2)
       AND ($3::uuid[] IS NULL OR id=ANY($3::uuid[]))
     ORDER BY partner_name LIMIT 5`,
    [紧凑, 宽松, partnerIds && partnerIds.length ? partnerIds : null],
  );
  if (!渠道.rows.length) {
    结果.errors.push(`未匹配渠道商「${渠道名}」。`);
    return 结果;
  }
  if (渠道.rows.length > 1) {
    结果.errors.push(`渠道商「${渠道名}」匹配到多个，无法确定。`);
    return 结果;
  }
  const 渠道行 = 渠道.rows[0];
  if (!渠道行) {
    结果.errors.push(`未匹配渠道商「${渠道名}」。`);
    return 结果;
  }
  结果.partnerId = 渠道行.id;
  结果.partnerName = 渠道行.partnerName;

  const 姓名 = String(行.name || "").trim();
  const 姓名紧凑 = 姓名.replace(/\s+/g, "");
  const 姓名宽松 = 姓名.replace(/[\s（）()]/g, "");
  const 成员 = await db.query<{ id: string; displayName: string }>(
    `SELECT u.id::text AS id,u.display_name AS "displayName"
     FROM iam.users u
     JOIN channel.partner_members pm ON pm.user_id=u.id
     WHERE pm.partner_id=$1::uuid AND pm.status_code='active' AND pm.archived_at IS NULL
       AND u.status_code='active'
       AND (regexp_replace(u.display_name,'\\s+','','g')=$2
            OR regexp_replace(u.display_name,'[\\s（）()]','','g')=$3)
     ORDER BY u.display_name LIMIT 5`,
    [结果.partnerId, 姓名紧凑, 姓名宽松],
  );
  if (!成员.rows.length) {
    结果.errors.push(`未匹配渠道成员「${姓名}」。`);
    return 结果;
  }
  if (成员.rows.length > 1) {
    结果.errors.push(`成员「${姓名}」在渠道内匹配到多个，无法确定。`);
    return 结果;
  }
  const 成员行 = 成员.rows[0];
  if (!成员行) {
    结果.errors.push(`未匹配渠道成员「${姓名}」。`);
    return 结果;
  }
  结果.userId = 成员行.id;
  结果.userName = 成员行.displayName;
  return 结果;
}

async function 查找体系模板(
  db: Pick<Pool, "query"> | PoolClient,
  行: 体系表证书行,
): Promise<体系模板行 | null> {
  const 结果 = await db.query<体系模板行>(
    `SELECT id::text AS id,template_code AS "templateCode",template_name AS "templateName",
            COALESCE(issuer_name,'') AS "issuerName",validity_months AS "validityMonths",
            certification_product_name AS "certificationProductName"
     FROM org.certification_templates
     WHERE status_code='active'
       AND certification_family=$1
       AND COALESCE(certification_level,'')=$2
       AND COALESCE(direction_code,'')=$3
       AND is_legacy=$4
     ORDER BY created_at,id LIMIT 1`,
    [行.family, 行.level, 行.directionCode, 行.isLegacy],
  );
  return 结果.rows[0] || null;
}

async function 查找非活跃渠道同名成员(
  db: Pick<Pool, "query"> | PoolClient,
  partnerId: string,
  displayName: string,
): Promise<{ username: string; displayName: string; userStatusCode: string; memberStatusCode: string } | null> {
  const 姓名 = String(displayName || "").replace(/\s+/g, "").trim();
  if (!姓名) return null;
  const 结果 = await db.query<{
    username: string;
    displayName: string;
    userStatusCode: string;
    memberStatusCode: string;
  }>(
    `SELECT u.username::text AS username,u.display_name AS "displayName",
            u.status_code AS "userStatusCode",pm.status_code AS "memberStatusCode"
     FROM iam.users u
     JOIN channel.partner_members pm ON pm.user_id=u.id
     WHERE pm.partner_id=$1::uuid
       AND (regexp_replace(u.display_name,'\\s+','','g')=$2
            OR regexp_replace(u.display_name,'[\\s（）()]','','g')=$3)
       AND (u.status_code <> 'active' OR pm.status_code <> 'active' OR pm.archived_at IS NOT NULL)
     ORDER BY pm.updated_at DESC LIMIT 1`,
    [partnerId, 姓名, 姓名.replace(/[（）()]/g, "")],
  );
  return 结果.rows[0] || null;
}

async function 创建导入技术账号(
  db: PoolClient,
  partnerId: string,
  partnerName: string,
  displayName: string,
  操作人: string,
  actor: 组织操作人,
  已用登录名: Set<string>,
): Promise<{ userId: string; username: string; displayName: string; initialPassword: string } | null> {
  const 姓名 = String(displayName || "").replace(/\s+/g, "").trim();
  if (!姓名) return null;

  const 现有 = await db.query<{ id: string; username: string; displayName: string }>(
    `SELECT u.id::text AS id,u.username::text AS username,u.display_name AS "displayName"
     FROM iam.users u
     JOIN channel.partner_members pm ON pm.user_id=u.id
     WHERE pm.partner_id=$1::uuid AND pm.status_code='active' AND pm.archived_at IS NULL
       AND u.status_code='active'
       AND (regexp_replace(u.display_name,'\\s+','','g')=$2
            OR regexp_replace(u.display_name,'[\\s（）()]','','g')=$3)
     ORDER BY u.display_name LIMIT 1`,
    [partnerId, 姓名, 姓名.replace(/[（）()]/g, "")],
  );
  if (现有.rows[0]) {
    return {
      userId: 现有.rows[0].id,
      username: 现有.rows[0].username,
      displayName: 现有.rows[0].displayName,
      initialPassword: "",
    };
  }

  const 渠道 = await db.query<{ regionId: string | null }>(
    `SELECT region_id::text AS "regionId"
     FROM channel.partners
     WHERE id=$1::uuid AND status_code='active' AND deleted_at IS NULL`,
    [partnerId],
  );
  if (!渠道.rows[0]) return null;

  const username = 生成姓名登录名(姓名, 已用登录名);
  const 初始密码 = `Lr${crypto.randomBytes(6).toString("base64url").replace(/[-_]/g, "").slice(0, 8)}`;
  const 用户 = await db.query<{ id: string }>(
    `INSERT INTO iam.users(username,display_name,status_code,phone,email,region_id,extra_json)
     VALUES($1::citext,$2,'active',NULL,NULL,$3::uuid,$4::jsonb)
     RETURNING id::text AS id`,
    [
      username,
      姓名,
      渠道.rows[0].regionId,
      JSON.stringify({
        role: "staff",
        staffRole: "技术成员",
        businessRoleCode: "channel_technical",
        partnerId,
        accountRole: "staff",
        createdBy: "certificate-import",
        source: "certificate_import",
        mustChangePassword: true,
      }),
    ],
  );
  const userId = 用户.rows[0]?.id;
  if (!userId) return null;

  await db.query(
    `INSERT INTO channel.partner_members(partner_id,user_id,member_role_code,status_code)
     VALUES($1::uuid,$2::uuid,'staff','active')
     ON CONFLICT (partner_id,user_id) DO UPDATE
     SET member_role_code='staff',status_code='active',ended_at=NULL,
         archived_at=NULL,archive_reason=NULL,updated_at=now(),
         row_version=channel.partner_members.row_version+1`,
    [partnerId, userId],
  );
  await db.query(
    `INSERT INTO iam.password_credentials(user_id,password_hash,algorithm,must_change_password,changed_at)
     VALUES($1::uuid,$2,'scrypt',true,now())
     ON CONFLICT (user_id) DO UPDATE
     SET password_hash=EXCLUDED.password_hash,algorithm='scrypt',
         must_change_password=true,changed_at=now()`,
    [userId, 创建密码散列(初始密码)],
  );
  await 审计(db, actor, 操作人, "certification.import_account_created", userId, {
    displayName: 姓名,
    username,
    partnerId,
    partnerName,
  });
  return { userId, username, displayName: 姓名, initialPassword: 初始密码 };
}

async function 载入已用登录名(
  db: Pick<Pool, "query"> | PoolClient,
): Promise<Set<string>> {
  const 结果 = await db.query<{ username: string }>("SELECT username::text AS username FROM iam.users");
  return new Set(结果.rows.map((行) => 行.username.toLowerCase()));
}

function 生成姓名登录名(姓名: string, 已用登录名: Set<string>): string {
  const 全拼 = pinyin(姓名, { toneType: "none", type: "array", nonZh: "removed" })
    .join("")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 32);
  const 基础 = 全拼 || `user${crypto.createHash("sha1").update(姓名).digest("hex").slice(0, 6)}`;
  let 候选 = 基础;
  for (let 序号 = 2; 已用登录名.has(候选.toLowerCase()); 序号 += 1) {
    候选 = `${基础}${序号}`.slice(0, 40);
  }
  已用登录名.add(候选.toLowerCase());
  return 候选;
}

async function 创建或查找体系模板(
  db: Pick<Pool, "query"> | PoolClient,
  行: 体系表证书行,
  操作人: string,
): Promise<体系模板行> {
  const 已有 = await 查找体系模板(db, 行);
  if (已有) return 已有;
  const 结果 = await db.query<体系模板行>(
    `INSERT INTO org.certification_templates(
       template_code,template_name,category,issuer_name,validity_months,
       certification_family,certification_level,direction_code,direction_name,
       product_family,certification_product_name,is_legacy,created_by_user_id
     ) VALUES($1,$2,$3,'联软科技',24,$4,$5,$6,$7,$8,$9,$10,$11::uuid)
     ON CONFLICT (template_code) DO UPDATE SET
       template_name=EXCLUDED.template_name,category=EXCLUDED.category,
       certification_family=EXCLUDED.certification_family,
       certification_level=EXCLUDED.certification_level,
       direction_code=EXCLUDED.direction_code,direction_name=EXCLUDED.direction_name,
       product_family=EXCLUDED.product_family,
       certification_product_name=EXCLUDED.certification_product_name,
       is_legacy=EXCLUDED.is_legacy,
       updated_at=now(),row_version=org.certification_templates.row_version+1
     RETURNING id::text AS id,template_code AS "templateCode",template_name AS "templateName",
       COALESCE(issuer_name,'') AS "issuerName",validity_months AS "validityMonths",
       certification_product_name AS "certificationProductName"`,
    [
      模板编码(行.level, 行.directionCode, 行.isLegacy),
      模板名称(行.level, 行.directionName, 行.isLegacy),
      体系模板类别(行),
      行.family,
      行.level,
      行.directionCode,
      行.directionName,
      行.productFamily || null,
      行.productName || null,
      行.isLegacy,
      操作人,
    ],
  );
  return 结果.rows[0]!;
}

async function 查找现有体系证书(
  db: Pick<Pool, "query"> | PoolClient,
  userId: string,
  templateId: string,
): Promise<{
  id: string;
  userId: string;
  statusCode: string;
  certificateNo: string;
  issuedOn: string;
  expiresOn: string;
} | null> {
  const 字段 =
    `id::text AS id,user_id::text AS "userId",status_code AS "statusCode",` +
    `COALESCE(certificate_no,'') AS "certificateNo",` +
    `COALESCE(issued_on::text,'') AS "issuedOn",COALESCE(expires_on::text,'') AS "expiresOn"`;
  if (!templateId) return null;
  const 结果 = await db.query<{
    id: string;
    userId: string;
    statusCode: string;
    certificateNo: string;
    issuedOn: string;
    expiresOn: string;
  }>(
    `SELECT ${字段}
     FROM org.member_certifications
     WHERE user_id=$1::uuid AND certification_template_id=$2::uuid
       AND status_code IN ('active','pending','expired','revoked')
     ORDER BY CASE status_code WHEN 'active' THEN 0 WHEN 'pending' THEN 1 WHEN 'revoked' THEN 2 ELSE 3 END,
              issued_on DESC NULLS LAST,created_at DESC,id
     LIMIT 1`,
    [userId, templateId],
  );
  return 结果.rows[0] || null;
}

async function 查找证书编号占用(
  db: Pick<Pool, "query"> | PoolClient,
  certificateNo: string,
  userId: string,
): Promise<boolean> {
  if (!certificateNo) return false;
  const 结果 = await db.query(
    `SELECT 1 FROM org.member_certifications
     WHERE certificate_no=$1 AND user_id<>$2::uuid
     LIMIT 1`,
    [certificateNo, userId],
  );
  return 结果.rows.length > 0;
}

function 体系模板类别(行: 体系表证书行): string {
  if (行.family === "after_sales") return "post_sales";
  if (行.family === "pre_sales") return "pre_sales";
  return "other";
}

const 证书类别集合 = new Set(["pre_sales", "post_sales", "product", "service", "other"]);

function 读取证书类别(input: Record<string, unknown>, fallback = "other"): string {
  const 类别 = 可选文本(input, "category") || fallback;
  if (!证书类别集合.has(类别))
    throw new 应用错误(
      "ORG_CERTIFICATION_CATEGORY_INVALID",
      "证书类别仅支持售前、售后、产品、服务和其他。",
      400,
    );
  return 类别;
}

function 读取布尔值(
  input: Record<string, unknown>,
  key: string,
  fallback = false,
): boolean {
  const 值 = input[key];
  if (typeof 值 === "boolean") return 值;
  if (值 === 1 || 值 === "1" || 值 === "true") return true;
  if (值 === 0 || 值 === "0" || 值 === "false") return false;
  return fallback;
}

function 读取模板方向(
  input: Record<string, unknown>,
  认证族: ReturnType<typeof 读取认证族>,
  before?: Record<string, unknown>,
): { code: string; name: string; productFamily: string; productName: string } {
  const 方向编码 = 可选文本(input, "directionCode") || String(before?.direction_code || "");
  const 方向名称 = 可选文本(input, "directionName") || String(before?.direction_name || "");
  const 产品族 = 可选文本(input, "productFamily") || String(before?.product_family || "");
  const 命中 = 方向列表(认证族).find(
    (方向) =>
      (方向编码 && 方向.code === 方向编码) ||
      (方向名称 && 方向.name.toLowerCase() === 方向名称.toLowerCase()),
  );
  if (命中) return { ...命中, productName: 命中.productName || 产品族 };
  return { code: 方向编码, name: 方向名称 || 方向编码, productFamily: 产品族, productName: 产品族 };
}

function 读取证书产品引用(input: Record<string, unknown>): 证书产品引用[] {
  const 原始 = Array.isArray(input.products) ? input.products : input.productRefs;
  if (!Array.isArray(原始)) return [];
  const 去重 = new Map<string, 证书产品引用>();
  for (const item of 原始) {
    if (!item || typeof item !== "object") continue;
    const 项 = item as Record<string, unknown>;
    const refType = 可选文本(项, "refType") || 可选文本(项, "type") || "";
    const refId = 可选文本(项, "refId") || 可选文本(项, "id") || "";
    if (!["category", "module", "feature", "hardware", "package"].includes(refType)) continue;
    if (!refId || refId.length > 120) continue;
    去重.set(`${refType}:${refId}`, { refType: refType as 证书产品引用["refType"], refId });
  }
  return [...去重.values()];
}

async function 解析证书产品(
  db: Pick<Pool, "query"> | PoolClient,
  引用列表: 证书产品引用[],
): Promise<已解析证书产品[]> {
  if (!引用列表.length) return [];
  const 表映射 = {
    category: ["catalog.product_categories", "category_code", "category_name"],
    module: ["catalog.product_modules", "module_code", "module_name"],
    feature: ["catalog.product_features", "feature_code", "feature_name"],
    hardware: ["catalog.hardware_products", "hardware_code", "hardware_name"],
    package: ["catalog.product_packages", "package_code", "package_name"],
  } as const;
  const 结果: 已解析证书产品[] = [];
  for (const 引用 of 引用列表) {
    const [表, 编码列, 名称列] = 表映射[引用.refType];
    const r = await db.query<{ id: string; code: string | null; name: string }>(
      `SELECT id::text AS id,${编码列} AS code,${名称列} AS name FROM ${表}
       WHERE (id::text=$1 OR ${编码列}=$1) AND status_code='active'`,
      [引用.refId],
    );
    if (!r.rows[0])
      throw new 应用错误(
        "ORG_CERTIFICATION_PRODUCT_INVALID",
        "证书绑定的产品不存在或已停用。",
        409,
      );
    结果.push({
      ...引用,
      refId: r.rows[0].id,
      code: r.rows[0].code || "",
      name: r.rows[0].name,
    });
  }
  return 结果;
}

async function 保存证书模板产品(
  db: PoolClient,
  templateId: string,
  产品列表: 已解析证书产品[],
): Promise<void> {
  await db.query("DELETE FROM org.certification_template_products WHERE certification_template_id=$1::uuid", [
    templateId,
  ]);
  for (const 产品 of 产品列表) {
    await db.query(
      `INSERT INTO org.certification_template_products(
         certification_template_id,product_ref_type,product_ref_id,product_code,product_name
       ) VALUES($1::uuid,$2,$3::uuid,$4,$5)`,
      [templateId, 产品.refType, 产品.refId, 产品.code || null, 产品.name],
    );
  }
}

async function 校验用户证书维护范围(
  db: Pick<Pool, "query"> | PoolClient,
  userId: string,
  partnerIds?: string[],
): Promise<void> {
  if (partnerIds === undefined) return;
  if (!partnerIds.length)
    throw new 应用错误("ORG_CERTIFICATION_SCOPE_EMPTY", "当前账号没有可维护的渠道范围。", 403);
  const r = await db.query(
    `SELECT 1 FROM channel.partner_members
     WHERE user_id=$1::uuid AND partner_id=ANY($2::uuid[])
       AND status_code='active' AND archived_at IS NULL LIMIT 1`,
    [userId, partnerIds],
  );
  if (!r.rows[0])
    throw new 应用错误("ORG_CERTIFICATION_SCOPE_FORBIDDEN", "不能维护本区域外成员的证书。", 403);
}

function 证书日期文本(value: unknown): string {
  const 文本值 = String(value || "").trim();
  if (!文本值) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(文本值))
    throw new 应用错误("ORG_CERTIFICATION_DATE_INVALID", "证书日期必须使用 YYYY-MM-DD 格式。", 400);
  return 文本值;
}

function 按月份增加日期(issueDate: string, months: number | null): string {
  if (!months) return "";
  const d = new Date(`${issueDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

async function 解析证书导入数据(
  db: Pick<Pool, "query"> | PoolClient,
  rows: Record<string, unknown>[],
  partnerIds: string[] | undefined,
  forUpdate: boolean,
): Promise<证书导入解析行[]> {
  if (!rows.length) throw new 应用错误("ORG_CERT_IMPORT_EMPTY", "没有可导入的证书行。", 400);
  if (rows.length > 1000)
    throw new 应用错误("ORG_CERT_IMPORT_TOO_MANY", "单次最多导入 1000 行证书。", 400);
  const 已见 = new Set<string>();
  const 结果: 证书导入解析行[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const raw = rows[index] || {};
    const 行: 证书导入解析行 = {
      rowIndex: index + 2,
      userId: "",
      username: 可选文本(raw, "username") || 可选文本(raw, "登录账号") || "",
      displayName: "",
      partnerName: "",
      templateId: "",
      templateCode: 可选文本(raw, "templateCode") || 可选文本(raw, "证书编码") || "",
      templateName: 可选文本(raw, "templateName") || 可选文本(raw, "证书名称") || "",
      templateIssuerName: "",
      category: "other",
      issuedOn: "",
      expiresOn: "",
      certificateNo: 可选文本(raw, "certificateNo") || 可选文本(raw, "证书编号") || "",
      existingCertificationId: "",
      action: "新增",
      errors: [],
    };
    try {
      if (!行.username) throw new Error("缺少登录账号。");
      if (!行.templateCode && !行.templateName) throw new Error("缺少证书编码或证书名称。");
      const 渠道编码 =
        可选文本(raw, "partnerCode") ||
        可选文本(raw, "渠道商编码") ||
        可选文本(raw, "渠道商名称") ||
        "";
      const 用户 = await db.query<{
        id: string;
        username: string;
        displayName: string;
        partnerId: string;
        partnerName: string;
      }>(
        `SELECT u.id::text AS id,u.username::text AS username,u.display_name AS "displayName",
                p.id::text AS "partnerId",p.partner_name AS "partnerName"
         FROM iam.users u
         JOIN channel.partner_members pm ON pm.user_id=u.id
         JOIN channel.partners p ON p.id=pm.partner_id
         WHERE lower(u.username::text)=lower($1) AND u.status_code='active'
           AND pm.status_code='active' AND pm.archived_at IS NULL AND p.status_code='active'
           AND ($2='' OR p.v2_source_id=$2 OR p.partner_code=$2 OR p.id::text=$2 OR p.partner_name=$2)
           AND ($3::uuid[] IS NULL OR p.id=ANY($3::uuid[]))
         ORDER BY pm.is_primary DESC,pm.updated_at DESC LIMIT 1`,
        [行.username, 渠道编码, partnerIds || null],
      );
      if (!用户.rows[0])
        throw new Error("未找到该登录账号在当前区域范围内的有效渠道成员关系。");
      行.userId = 用户.rows[0].id;
      行.username = 用户.rows[0].username;
      行.displayName = 用户.rows[0].displayName;
      行.partnerName = 用户.rows[0].partnerName;

      const 模板 = await db.query<{
        id: string;
        templateCode: string;
        templateName: string;
        category: string;
        issuerName: string;
        validityMonths: number | null;
      }>(
        `SELECT id::text AS id,template_code AS "templateCode",template_name AS "templateName",
                category,issuer_name AS "issuerName",validity_months AS "validityMonths"
         FROM org.certification_templates
         WHERE status_code='active'
           AND (($1<>'' AND template_code=$1) OR ($2<>'' AND template_name=$2))
         ORDER BY CASE WHEN template_code=$1 THEN 0 ELSE 1 END LIMIT 1`,
        [行.templateCode, 行.templateName],
      );
      if (!模板.rows[0]) throw new Error("证书模板不存在或已停用。");
      行.templateId = 模板.rows[0].id;
      行.templateCode = 模板.rows[0].templateCode;
      行.templateName = 模板.rows[0].templateName;
      行.templateIssuerName = 模板.rows[0].issuerName || "";
      行.category = 模板.rows[0].category;

      const 日期键 = `user:${行.userId}|template:${行.templateId}`;
      if (已见.has(日期键)) throw new Error("同一文件内存在重复的成员和证书模板组合。");
      已见.add(日期键);

      行.issuedOn = 证书日期文本(raw.issuedOn || raw["颁发日期"]) || new Date().toISOString().slice(0, 10);
      行.expiresOn =
        证书日期文本(raw.expiresOn || raw["到期日期"]) ||
        按月份增加日期(行.issuedOn, 模板.rows[0].validityMonths);
      if (行.expiresOn && 行.expiresOn < 行.issuedOn)
        throw new Error("到期日期不能早于颁发日期。");

      const 现有 = await db.query<{ id: string }>(
        `SELECT id::text AS id FROM org.member_certifications
         WHERE user_id=$1::uuid AND certification_template_id=$2::uuid AND status_code='active'
         ${forUpdate ? "FOR UPDATE" : ""} LIMIT 1`,
        [行.userId, 行.templateId],
      );
      if (现有.rows[0]) {
        行.existingCertificationId = 现有.rows[0].id;
        行.action = "更新期限";
      }
    } catch (error) {
      行.errors.push(error instanceof Error ? error.message : "证书导入行校验失败。");
    }
    结果.push(行);
  }
  return 结果;
}

interface 泛微OA候选输入 {
  externalSubject: string;
  externalUsername: string;
  sourceCode: "manual" | "eteams_directory";
}

interface 企业微信身份校正输入 {
  targetUserId: string;
  wecomUserId: string;
  expectedIdentities: Array<{ identityId: string; rowVersion: number }>;
  reason: string;
  confirmationUsername: string;
}

function 读取泛微OA候选输入(input: Record<string, unknown>): 泛微OA候选输入 {
  return {
    externalSubject: 受限文本(input, "externalSubject", 200),
    externalUsername: 受限文本(input, "externalUsername", 200),
    sourceCode: 枚举(input, "sourceCode", ["manual", "eteams_directory"], "manual") as
      "manual" | "eteams_directory",
  };
}

function 读取企业微信身份校正输入(input: Record<string, unknown>): 企业微信身份校正输入 {
  const wecomUserId = 受限文本(input, "wecomUserId", 128);
  if (/\s/.test(wecomUserId) || 包含控制字符(wecomUserId))
    throw new 应用错误("ORG_REQUEST_INVALID", "wecomUserId格式不合法。", 400);
  const 原始映射 = input.expectedIdentities;
  if (!Array.isArray(原始映射) || 原始映射.length < 1 || 原始映射.length > 3)
    throw new 应用错误("ORG_REQUEST_INVALID", "expectedIdentities必须包含1至3条映射。", 400);
  const expectedIdentities = 原始映射.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new 应用错误("ORG_REQUEST_INVALID", "expectedIdentities元素必须是对象。", 400);
    const 映射 = item as Record<string, unknown>;
    const rowVersion = 整数(映射, "rowVersion");
    if (rowVersion < 1)
      throw new 应用错误("ORG_REQUEST_INVALID", "expectedIdentities中的rowVersion不合法。", 400);
    return { identityId: 标识(映射, "identityId"), rowVersion };
  });
  if (new Set(expectedIdentities.map((item) => item.identityId)).size !== expectedIdentities.length)
    throw new 应用错误("ORG_REQUEST_INVALID", "expectedIdentities不能包含重复映射。", 400);
  return {
    targetUserId: 标识(input, "targetUserId"),
    wecomUserId,
    expectedIdentities,
    reason: 受限文本(input, "reason", 200),
    confirmationUsername: 受限文本(input, "confirmationUsername", 200),
  };
}

function 映射版本集合一致(
  当前映射: 企业微信有效身份[],
  预期映射: 企业微信身份校正输入["expectedIdentities"],
): boolean {
  if (当前映射.length !== 预期映射.length) return false;
  const 预期版本 = new Map(预期映射.map((item) => [item.identityId, item.rowVersion]));
  return 当前映射.every((item) => 预期版本.get(item.id) === Number(item.rowVersion));
}

function 企业微信身份输出(identity: 企业微信有效身份) {
  return {
    id: identity.id,
    userId: identity.userId,
    username: identity.userUsername || identity.userId,
    displayName: identity.userDisplayName || identity.externalUsername || identity.userId,
    externalSubject: identity.externalSubject,
    statusCode: identity.statusCode,
    rowVersion: Number(identity.rowVersion || 1),
  };
}

function 包含控制字符(value: string): boolean {
  return [...value].some((character) => {
    const code = character.codePointAt(0) || 0;
    return code <= 31 || code === 127;
  });
}

async function 校验泛微OA目标账号(
  db: PoolClient,
  userId: string,
  允许停用账号 = false,
): Promise<void> {
  const 用户 = await db.query<{ status_code: string }>(
    "SELECT status_code FROM iam.users WHERE id=$1::uuid FOR KEY SHARE",
    [userId],
  );
  if (!用户.rows[0]) throw new 应用错误("ORG_USER_NOT_FOUND", "用户不存在。", 404);
  if (
    用户.rows[0].status_code !== "active" &&
    !(允许停用账号 && 用户.rows[0].status_code === "disabled")
  )
    throw new 应用错误(
      "ORG_EXTERNAL_IDENTITY_USER_INACTIVE",
      "已停用账号不能维护泛微 OA 身份。",
      409,
    );
}

async function 查询并锁定泛微OA候选(db: PoolClient, userId: string, candidateId: string) {
  const 结果 = await db.query(
    `SELECT id::text AS id,user_id::text AS "userId",external_subject,external_username,source_code,
            status_code,row_version,verification_note,rejected_reason,verified_at
     FROM iam.external_identity_candidates
     WHERE id=$1::uuid AND user_id=$2::uuid AND provider_code='eteams'
     FOR UPDATE`,
    [candidateId, userId],
  );
  if (!结果.rows[0])
    throw new 应用错误(
      "ORG_EXTERNAL_IDENTITY_CANDIDATE_NOT_FOUND",
      "泛微 OA 身份候选不存在。",
      404,
    );
  return 结果.rows[0];
}

async function 校验泛微OA候选可写入(
  db: PoolClient,
  userId: string,
  externalSubject: string,
  排除候选Id?: string,
): Promise<void> {
  const 已确认 = await db.query(
    `SELECT 1 FROM iam.external_identities
     WHERE user_id=$1::uuid AND provider_code='eteams' AND status_code='active'
     LIMIT 1 FOR KEY SHARE`,
    [userId],
  );
  if (已确认.rows[0])
    throw new 应用错误(
      "ORG_EXTERNAL_IDENTITY_ALREADY_CONFIRMED",
      "该账号已有已确认的泛微 OA 身份，不能再新增候选。",
      409,
    );
  const 已绑定 = await db.query(
    `SELECT 1 FROM iam.external_identities
     WHERE provider_code='eteams' AND external_subject=$1 AND status_code='active'
     LIMIT 1 FOR KEY SHARE`,
    [externalSubject],
  );
  if (已绑定.rows[0])
    throw new 应用错误(
      "ORG_EXTERNAL_IDENTITY_SUBJECT_BOUND",
      "该泛微 OA userid 已绑定其他有效账号，不能登记为候选。",
      409,
    );
  const 待核验 = await db.query(
    `SELECT id::text AS id,user_id::text AS "userId"
     FROM iam.external_identity_candidates
     WHERE provider_code='eteams' AND status_code='pending'
       AND (user_id=$1::uuid OR external_subject=$2)
       AND ($3::uuid IS NULL OR id<>$3::uuid)
     LIMIT 1 FOR UPDATE`,
    [userId, externalSubject, 排除候选Id || null],
  );
  if (!待核验.rows[0]) return;
  if (待核验.rows[0].userId === userId)
    throw new 应用错误(
      "ORG_EXTERNAL_IDENTITY_CANDIDATE_PENDING",
      "该账号已有待核验的泛微 OA 身份，请先完成核验、驳回或更正。",
      409,
    );
  throw new 应用错误(
    "ORG_EXTERNAL_IDENTITY_SUBJECT_PENDING",
    "该泛微 OA userid 已作为其他账号的待核验候选，不能重复登记。",
    409,
  );
}

function 受限文本(v: Record<string, unknown>, k: string, 最大长度: number) {
  const 值 = 文本(v, k);
  if (值.length > 最大长度)
    throw new 应用错误("ORG_REQUEST_INVALID", `${k}长度不能超过${最大长度}个字符。`, 400);
  return 值;
}

function 可选受限文本(v: Record<string, unknown>, k: string, 最大长度: number) {
  const 值 = 可选文本(v, k);
  if (值 && 值.length > 最大长度)
    throw new 应用错误("ORG_REQUEST_INVALID", `${k}长度不能超过${最大长度}个字符。`, 400);
  return 值;
}

function 文本(v: Record<string, unknown>, k: string, d?: string) {
  const x = v[k];
  if (typeof x === "string" && x.trim()) return x.trim();
  if (d !== undefined) return d;
  throw new 应用错误("ORG_REQUEST_INVALID", `请填写${k}。`, 400);
}
function 可选文本(v: Record<string, unknown>, k: string) {
  const x = v[k];
  return typeof x === "string" && x.trim() ? x.trim() : null;
}
function 字符串值(v: Record<string, unknown>, k: string) {
  const x = v[k];
  if (typeof x !== "string") throw new 应用错误("ORG_REQUEST_INVALID", `${k}必须为文本。`, 400);
  return x.trim();
}
function 标识(v: Record<string, unknown>, k: string) {
  const x = 文本(v, k);
  if (!/^[0-9a-f-]{36}$/i.test(x))
    throw new 应用错误("ORG_REQUEST_INVALID", `${k}格式不合法。`, 400);
  return x;
}
function 标识默认(v: Record<string, unknown>, k: string, d: unknown) {
  if (v[k] === undefined) {
    const value = String(d);
    if (!/^[0-9a-f-]{36}$/i.test(value))
      throw new 应用错误("ORG_REQUEST_INVALID", `${k}格式不合法。`, 400);
    return value;
  }
  return 标识(v, k);
}
function 可选标识(v: Record<string, unknown>, k: string) {
  return v[k] === undefined || v[k] === null || v[k] === "" ? null : 标识(v, k);
}
function 标识数组(v: Record<string, unknown>, k: string) {
  const values = v[k];
  if (!Array.isArray(values)) throw new 应用错误("ORG_REQUEST_INVALID", `${k}必须为数组。`, 400);
  const result = [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
  if (result.some((value) => !/^[0-9a-f-]{36}$/i.test(value)))
    throw new 应用错误("ORG_REQUEST_INVALID", `${k}包含不合法的标识。`, 400);
  return result;
}
function 可选标识数组(v: Record<string, unknown>, k: string) {
  return v[k] === undefined ? [] : 标识数组(v, k);
}
function 可选文本默认(v: Record<string, unknown>, k: string, d: unknown) {
  if (v[k] === undefined) return d === null || d === undefined ? null : String(d);
  return 可选文本(v, k);
}
function 枚举(v: Record<string, unknown>, k: string, all: string[], d?: string) {
  const x = 文本(v, k, d);
  if (!all.includes(x)) throw new 应用错误("ORG_REQUEST_INVALID", `${k}不合法。`, 400);
  return x;
}
function 整数(v: Record<string, unknown>, k: string, d?: number) {
  const x = v[k] ?? d;
  if (!Number.isInteger(x)) {
    const 提示 = k === "rowVersion" ? "数据版本信息缺失，请刷新页面后重试。" : `${k}必须为整数。`;
    throw new 应用错误("ORG_REQUEST_INVALID", 提示, 400);
  }
  return x as number;
}
function 布尔(v: Record<string, unknown>, k: string, d: boolean) {
  const x = v[k] ?? d;
  if (typeof x !== "boolean") throw new 应用错误("ORG_REQUEST_INVALID", `${k}必须为布尔值。`, 400);
  return x;
}
function 版本(v: Record<string, unknown>) {
  const x = 整数(v, "rowVersion");
  if (x < 1) throw new 应用错误("ORG_REQUEST_INVALID", "rowVersion不合法。", 400);
  return x;
}
function 日期(v: Record<string, unknown>, k: string) {
  const x = 文本(v, k);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x))
    throw new 应用错误("ORG_REQUEST_INVALID", `${k}必须为日期。`, 400);
  return x;
}
function 可选日期(v: Record<string, unknown>, k: string) {
  return v[k] === undefined || v[k] === null || v[k] === "" ? null : 日期(v, k);
}
function 可选正整数(v: Record<string, unknown>, k: string) {
  if (v[k] === undefined || v[k] === null || v[k] === "") return null;
  const x = 整数(v, k);
  if (x < 1) throw new 应用错误("ORG_REQUEST_INVALID", `${k}必须大于零。`, 400);
  return x;
}

function 可选数字(v: Record<string, unknown>, k: string): number | null {
  if (v[k] === undefined || v[k] === null || v[k] === "") return null;
  const x = Number(v[k]);
  if (!Number.isFinite(x)) return null;
  return x;
}
const 数据范围资源代码 = [
  "organization",
  "customer",
  "registration",
  "opportunity",
  "quote",
  "order",
];
const 数据范围类型 = ["all", "org_subtree", "region", "partner", "self"];

function 断言数据范围主体类型(subjectType: string, 写入: boolean) {
  if (subjectType === "role") return;
  if (subjectType === "user" && 写入)
    throw new 应用错误(
      "DATA_SCOPE_USER_OVERRIDE_DISABLED",
      "首期不支持用户级数据范围写入，请维护角色级数据范围。",
      409,
    );
  if (subjectType === "user") return;
  throw new 应用错误("ORG_REQUEST_INVALID", "数据范围主体类型仅支持 role 或 user。", 400);
}
function 校验数据范围引用(scopeType: string, scopeRefId: string | null) {
  const 需要引用 = ["org_subtree", "region", "partner"].includes(scopeType);
  if (需要引用 !== Boolean(scopeRefId))
    throw new 应用错误(
      "ORG_DATA_SCOPE_REFERENCE_INVALID",
      需要引用 ? "当前范围类型必须提供范围引用。" : "当前范围类型不允许提供范围引用。",
      400,
    );
}
async function 断言数据范围角色有效(db: PoolClient, roleId: string) {
  const role = await db.query(
    "SELECT 1 FROM iam.roles WHERE id=$1::uuid AND status_code='active' FOR KEY SHARE",
    [roleId],
  );
  if (!role.rows[0])
    throw new 应用错误(
      "ORG_DATA_SCOPE_ROLE_INVALID",
      "数据范围关联的权限角色不存在或已停用。",
      409,
    );
}
async function 断言数据范围引用有效(db: PoolClient, scopeType: string, scopeRefId: string | null) {
  if (!scopeRefId) return;
  const 查询 =
    scopeType === "org_subtree"
      ? "SELECT 1 FROM org.org_units WHERE id=$1::uuid AND status_code IN ('draft','active')"
      : scopeType === "region"
        ? "SELECT 1 FROM org.regions WHERE id=$1::uuid AND status_code='active'"
        : "SELECT 1 FROM channel.partners WHERE id=$1::uuid AND status_code='active'";
  const ref = await db.query(查询, [scopeRefId]);
  if (!ref.rows[0])
    throw new 应用错误("ORG_DATA_SCOPE_REFERENCE_INVALID", "数据范围引用不存在或不可用。", 409);
}
function 时间(v: Record<string, unknown>, k: string) {
  const x = 文本(v, k);
  if (Number.isNaN(Date.parse(x)))
    throw new 应用错误("ORG_REQUEST_INVALID", `${k}必须为时间。`, 400);
  return x;
}
function 可选时间(v: Record<string, unknown>, k: string) {
  return v[k] === undefined || v[k] === null || v[k] === "" ? null : 时间(v, k);
}
function 时间值(value: unknown) {
  const text = value instanceof Date ? value.toISOString() : String(value);
  if (Number.isNaN(Date.parse(text)))
    throw new 应用错误("ORG_REQUEST_INVALID", "时间格式不合法。", 400);
  return text;
}
function 时间毫秒(value: unknown) {
  const valueText = 时间值(value);
  return Date.parse(valueText);
}
function 不存在(x: string) {
  return new 应用错误("ORG_NOT_FOUND", `${x}不存在。`, 404);
}
function 冲突() {
  return new 应用错误("ORG_VERSION_CONFLICT", "数据已被其他管理员更新，请刷新后重试。", 409);
}
function 转换数据库错误(error: unknown) {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    String((error as { code?: unknown }).code) === "23503"
  )
    return new 应用错误(
      "ORG_USER_HAS_REFERENCE",
      "该用户仍被业务、审批、消息或配置数据引用，请先完成交接后再删除。",
      409,
    );
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    ["23505", "23P01", "23514"].includes(String((error as { code?: unknown }).code))
  )
    return new 应用错误("ORG_CONFLICT", "组织数据约束校验失败，请检查后重试。", 409);
  return error;
}
