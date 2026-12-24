import crypto from "node:crypto";

import { 应用错误 } from "@lianruan/shared";
import { Pool, type PoolClient } from "pg";

import type { 业务数据服务, 业务用户上下文, 当前业务用户, 阶段9记录 } from "./business-store.js";
import { 商机阶段名称, 规范商机阶段 } from "./opportunity-stage.js";

export const 线索类型名称: Record<string, string> = {
  ordinary_sales: "普通销售线索",
  tender: "招投标线索",
  security_ransomware: "勒索事件",
  security_data_leak: "泄密事件",
  security_other: "其他安全事件",
};

export const 线索状态名称: Record<string, string> = {
  pending_followup: "待跟进",
  following: "跟进中",
  qualified: "已确认有效",
  converted: "已转客户报备",
  closed: "已关闭",
  archived: "已归档",
};

export const 线索认领状态名称: Record<string, string> = {
  not_required: "无需认领",
  unclaimed: "待渠道认领",
  pending: "待区管审批",
  approved: "已认领",
  rejected: "认领已驳回",
};

export const 线索来源名称: Record<string, string> = {
  channel_referral: "渠道推荐",
  marketing_event: "市场活动",
  existing_customer: "老客户推荐",
  exhibition: "展会获客",
  government_relation: "政府关系",
  website_inquiry: "网络询盘",
  tender_platform: "招投标平台",
  security_event: "安全事件",
  vulnerability_scan: "漏扫",
  sales_self_developed: "销售自拓",
  other: "其他",
};

export const 线索价值等级名称: Record<string, string> = {
  unrated: "待定",
  high: "重点机会线索",
  medium: "培育跟进线索",
  low: "潜在储备线索",
};

export type 线索导入模式 = "standard" | "tender";

interface 线索价值判定 {
  等级: string;
  依据: string;
}

/** 手动新建和漏扫来源固定高价值；批量导入默认中价值，低价值只允许后续人工调整。 */
function 判定新建线索价值等级(来源: string, 导入模式?: 线索导入模式): 线索价值判定 {
  if (来源 === "vulnerability_scan") {
    return { 等级: "high", 依据: "漏扫来源固定高价值" };
  }
  if (!导入模式) {
    return { 等级: "high", 依据: "手动新建线索固定高价值" };
  }
  return { 等级: "medium", 依据: "批量导入默认中价值" };
}

/** 编辑时允许区管或超管人工调整等级，但漏扫来源不能被降级。 */
function 判定更新线索价值等级(来源: string, 请求等级: string): 线索价值判定 {
  if (来源 === "vulnerability_scan") {
    return { 等级: "high", 依据: "漏扫来源固定高价值" };
  }
  return { 等级: 请求等级, 依据: "人工调整价值等级" };
}

export interface 导入行校验结果 {
  errors: string[];
  区域编号: string;
}

const 允许线索类型 = new Set(Object.keys(线索类型名称));
const 允许线索来源 = new Set(Object.keys(线索来源名称));
const 允许线索价值等级 = new Set(Object.keys(线索价值等级名称));

export interface 线索关键信号 {
  类型: string;
  内容: string;
  级别: string;
}

export interface 线索记录 {
  id: string;
  编号: string;
  标题: string;
  客户名称: string;
  区域编号: string;
  区域: string;
  渠道编号: string;
  渠道名称: string;
  负责人: string;
  负责人编号: string;
  线索类型: string;
  线索类型名称: string;
  来源: string;
  来源名称: string;
  联系人: string;
  联系电话: string;
  联系邮箱: string;
  需求摘要: string;
  行业: string;
  企业规模: string;
  客户资质: string;
  省份: string;
  城市: string;
  区县: string;
  定价策略: string;
  安全需求预估: number;
  关键信号: 线索关键信号[];
  招标信息: Record<string, string>;
  价值等级: string;
  价值等级名称: string;
  状态: string;
  状态名称: string;
  认领状态: string;
  认领状态名称: string;
  认领申请人: string;
  认领申请人编号: string;
  认领申请时间: string;
  认领审批编号: string;
  认领驳回原因: string;
  报备编号: string;
  报备状态: string;
  报备状态名称: string;
  创建时间: string;
  更新时间: string;
  rowVersion: number;
  原始数据: Record<string, unknown>;
}

export interface 线索跟进记录 {
  id: string;
  内容: string;
  记录人: string;
  记录时间: string;
}

export interface 线索操作记录 {
  id: string;
  动作: string;
  原状态: string;
  新状态: string;
  原因: string;
  操作人: string;
  发生时间: string;
}

export interface 线索关联报备 {
  id: string;
  编号: string;
  状态: string;
  状态名称: string;
  创建时间: string;
}

export interface 线索关联商机 {
  id: string;
  编号: string;
  名称: string;
  阶段: string;
  阶段名称: string;
  状态: string;
  状态名称: string;
  金额: number;
  创建时间: string;
}

export interface 线索操作权限 {
  编辑: boolean;
  跟进: boolean;
  关闭: boolean;
  归档: boolean;
  转报备: boolean;
  分派渠道: boolean;
  申请认领: boolean;
  撤销认领: boolean;
}

export interface 线索详情 extends 线索记录 {
  跟进记录: 线索跟进记录[];
  操作记录: 线索操作记录[];
  关联报备: 线索关联报备 | null;
  关联商机: 线索关联商机[];
  可操作: 线索操作权限;
}

export interface 线索列表查询 {
  keyword?: string;
  status?: string;
  type?: string;
  source?: string;
  regionId?: string;
  industry?: string;
  scale?: string;
  qualification?: string;
  province?: string;
  city?: string;
  district?: string;
  valueLevel?: string;
  dispatchStatus?: string;
  page?: number;
  pageSize?: number;
}

export interface 线索列表结果 {
  数据: 线索记录[];
  分页: { 页码: number; 每页: number; 总数: number };
  统计: {
    总数: number;
    待跟进: number;
    跟进中: number;
    已转合作伙伴: number;
    已转报备: number;
    本月新增: number;
    高价值: number;
    中价值: number;
    待派发: number;
    已指派: number;
    已转商机: number;
    待认领: number;
    已认领: number;
  };
}

export interface 线索数据服务 {
  查询列表(查询: 线索列表查询, 用户: 当前业务用户 | null): Promise<线索列表结果>;
  查询详情(编号: string, 用户: 当前业务用户 | null): Promise<线索详情>;
  创建线索(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    选项?: {
      允许区域为空?: boolean;
      自动匹配区域?: boolean;
      允许联系人缺失?: boolean;
      导入模式?: 线索导入模式;
    },
  ): Promise<线索详情>;
  导入线索(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    模式: 线索导入模式,
  ): Promise<线索详情>;
  更新线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情>;
  分派渠道(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情>;
  批量分派渠道(
    编号列表: string[],
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<{ 成功: number }>;
  校验导入行(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    模式?: 线索导入模式,
  ): Promise<导入行校验结果>;
  申请认领(编号: string, 用户: 当前业务用户 | null): Promise<线索详情>;
  撤销认领(编号: string, 用户: 当前业务用户 | null): Promise<线索详情>;
  新增跟进(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情>;
  关闭线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情>;
  归档线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情>;
  转客户报备(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<{ 线索: 线索详情; 报备: 线索关联报备 }>;
  关闭?(): Promise<void>;
}

export function 创建线索数据服务(参数: {
  databaseUrl?: string;
  businessService: 业务数据服务;
}): 线索数据服务 {
  if (参数.databaseUrl) {
    return new PostgreSQL线索数据服务(参数.databaseUrl, 参数.businessService);
  }
  return new 内存线索数据服务(参数.businessService);
}

interface SQL线索行 {
  id: string;
  lead_no: string | null;
  lead_name: string;
  customer_name: string;
  credit_code: string | null;
  lead_type_code: string;
  source_code: string;
  source_name: string | null;
  region_id: string | null;
  region_name: string | null;
  partner_id: string | null;
  partner_name: string | null;
  owner_user_id: string | null;
  owner_user_name: string | null;
  created_by_name: string | null;
  contact_name: string;
  contact_phone: string;
  contact_email: string | null;
  requirement_summary: string;
  industry: string | null;
  enterprise_scale: string | null;
  customer_qualification: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  pricing_strategy: string | null;
  security_demand_amount: string | number | null;
  key_signals_json: unknown;
  tender_info_json: unknown;
  value_level: string;
  status_code: string;
  claim_status_code: string;
  claim_requested_by_user_id: string | null;
  claim_requested_by_name: string | null;
  claim_requested_at: string | null | Date;
  claim_approval_id: string | null;
  claimed_at: string | null | Date;
  claim_reject_reason: string | null;
  converted_registration_id: string | null;
  converted_at: string | null | Date;
  registration_no: string | null;
  registration_status: string | null;
  registration_created_at: string | null | Date;
  closed_at: string | null | Date;
  closed_reason: string | null;
  archived_at: string | null | Date;
  archive_reason: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  row_version: string | number;
  extra_json: Record<string, unknown> | null;
}

interface SQL跟进行 {
  id: string;
  followup_content: string;
  actor_name: string | null;
  followed_at: string | Date;
}

interface SQL事件行 {
  id: string;
  event_code: string;
  from_status_code: string | null;
  to_status_code: string | null;
  reason: string | null;
  actor_name: string | null;
  event_at: string | Date;
}

interface SQL关联商机行 {
  id: string;
  opportunity_no: string | null;
  opportunity_name: string | null;
  stage_code: string;
  raw_stage_name: string | null;
  status_code: string;
  expected_amount: string | number | null;
  created_at: string | Date;
}

interface 区域候选项 {
  id: string;
  region_code: string;
  region_name: string;
}

function 区域匹配词(值: string): string[] {
  const 文本 = String(值 || "")
    .trim()
    .toLowerCase()
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/\s+/g, "");
  const 片段 = 文本
    .split(/(?:特别行政区|自治区|自治州|地区|省|市|区|县|\(|\)|\/|、|,|，|·|-|—)+/)
    .map((项) => 项.trim())
    .filter((项) => 项.length >= 2);
  return [...new Set(片段)];
}

/** 导入数据常用“山东省”“广东省深圳市”等写法，按区域名称分词匹配，无法唯一命中时返回空。 */
export function 匹配区域编号(候选项: 区域候选项[], 原始值: string): string {
  const 值 = String(原始值 || "").trim();
  if (!值) return "";
  const 精确匹配 = 候选项.find((项) =>
    [项.id, 项.region_code, 项.region_name].some(
      (候选) =>
        String(候选 || "")
          .trim()
          .toLowerCase() === 值.toLowerCase(),
    ),
  );
  if (精确匹配) return 精确匹配.id;
  const 输入词 = 区域匹配词(值);
  if (!输入词.length) return "";
  let 最高分 = 0;
  let 命中项: 区域候选项 | null = null;
  let 最高分数量 = 0;
  for (const 项 of 候选项) {
    const 区域词 = 区域匹配词(项.region_name);
    const 命中词 = 区域词.filter((词) => 输入词.includes(词));
    const 分数 = 命中词.reduce((合计, 词) => 合计 + 词.length, 0);
    if (分数 <= 0) continue;
    if (分数 > 最高分) {
      最高分 = 分数;
      命中项 = 项;
      最高分数量 = 1;
    } else if (分数 === 最高分) {
      最高分数量++;
    }
  }
  return 最高分数量 === 1 ? 命中项?.id || "" : "";
}

/** 线索详情面向业务用户展示商机阶段，禁止直接透出 registered 等后端编码。 */
export function 关联商机阶段中文名称(阶段编码: unknown, 原始阶段名称: unknown): string {
  const 原始名称 = String(原始阶段名称 || "").trim();
  if (原始名称 === "谈判") return 原始名称;
  const 标准阶段 = 规范商机阶段(阶段编码) || 规范商机阶段(原始名称);
  return 商机阶段名称(标准阶段) || "客户建联";
}

class PostgreSQL线索数据服务 implements 线索数据服务 {
  private readonly pool: Pool;
  private readonly businessService: 业务数据服务;

  public constructor(databaseUrl: string, businessService: 业务数据服务) {
    this.pool = new Pool({ connectionString: databaseUrl, max: 5 });
    this.businessService = businessService;
  }

  public async 查询列表(查询: 线索列表查询, 用户: 当前业务用户 | null): Promise<线索列表结果> {
    const 上下文 = await this.读取上下文(用户);
    const 参数: unknown[] = [];
    const 条件 = ["l.status_code NOT IN ('closed', 'archived')"];
    this.追加列表条件(条件, 参数, 查询, 上下文);
    const where = 条件.join(" AND ");
    const from = 线索查询主体();
    const page = Math.max(1, Number(查询.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(查询.pageSize) || 20));
    const offset = (page - 1) * pageSize;
    const [统计结果, 数量结果, 列表结果] = await Promise.all([
      this.pool.query<{
        total: string;
        pending: string;
        following: string;
        transferred: string;
        converted: string;
        monthly: string;
        high_value: string;
        medium_value: string;
        pending_dispatch: string;
        assigned: string;
        converted_opportunity: string;
        pending_claim: string;
        claimed: string;
      }>(
        `
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (
            WHERE l.status_code = 'pending_followup' AND l.claim_status_code <> 'approved'
          )::text AS pending,
          COUNT(*) FILTER (WHERE l.status_code = 'following')::text AS following,
          COUNT(*) FILTER (
            WHERE l.claim_status_code = 'approved'
              AND l.status_code IN ('pending_followup','following','qualified')
          )::text AS transferred,
          COUNT(*) FILTER (WHERE l.status_code = 'converted')::text AS converted,
          COUNT(*) FILTER (
            WHERE l.created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai')
          )::text AS monthly,
          COUNT(*) FILTER (WHERE l.value_level = 'high')::text AS high_value,
          COUNT(*) FILTER (WHERE l.value_level = 'medium')::text AS medium_value,
          COUNT(*) FILTER (WHERE l.partner_id IS NULL)::text AS pending_dispatch,
          COUNT(*) FILTER (WHERE l.partner_id IS NOT NULL)::text AS assigned,
          COUNT(*) FILTER (
            WHERE EXISTS (
              SELECT 1 FROM crm.opportunities opportunity
              WHERE opportunity.source_lead_id = l.id::uuid
            )
          )::text AS converted_opportunity,
          COUNT(*) FILTER (
            WHERE l.partner_id IS NOT NULL
              AND l.claim_status_code = 'unclaimed'
              AND l.owner_user_id IS NULL
          )::text AS pending_claim,
          COUNT(*) FILTER (
            WHERE l.claim_status_code = 'approved'
              AND l.status_code IN ('pending_followup','following','qualified')
          )::text AS claimed
        FROM (${from} WHERE ${where}) l
        `,
        参数,
      ),
      this.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM (${from} WHERE ${where}) t`,
        参数,
      ),
      this.pool.query<SQL线索行>(
        `${from} WHERE ${where} ORDER BY l.updated_at DESC, l.id ASC LIMIT $${参数.length + 1} OFFSET $${参数.length + 2}`,
        [...参数, pageSize, offset],
      ),
    ]);
    const 统计 = 统计结果.rows[0];
    return {
      数据: 列表结果.rows.map(转线索记录),
      分页: { 页码: page, 每页: pageSize, 总数: Number(数量结果.rows[0]?.count || 0) },
      统计: {
        总数: Number(统计?.total || 0),
        待跟进: Number(统计?.pending || 0),
        跟进中: Number(统计?.following || 0),
        已转合作伙伴: Number(统计?.transferred || 0),
        已转报备: Number(统计?.converted || 0),
        本月新增: Number(统计?.monthly || 0),
        高价值: Number(统计?.high_value || 0),
        中价值: Number(统计?.medium_value || 0),
        待派发: Number(统计?.pending_dispatch || 0),
        已指派: Number(统计?.assigned || 0),
        已转商机: Number(统计?.converted_opportunity || 0),
        待认领: Number(统计?.pending_claim || 0),
        已认领: Number(统计?.claimed || 0),
      },
    };
  }

  public async 查询详情(编号: string, 用户: 当前业务用户 | null): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    const 参数: unknown[] = [];
    const 条件 = ["l.status_code IS NOT NULL", this.构建数据范围条件(上下文, 参数)];
    参数.push(编号);
    const result = await this.pool.query<SQL线索行>(
      `${线索查询主体()} WHERE ${条件.join(" AND ")} AND (l.id::text = $${参数.length} OR l.lead_no = $${参数.length}) LIMIT 1`,
      参数,
    );
    const row = result.rows[0];
    if (!row) throw new 应用错误("V3_LEAD_NOT_FOUND", "未找到线索或当前账号无权查看。", 404);
    const [跟进结果, 事件结果, 关联商机结果] = await Promise.all([
      this.pool.query<SQL跟进行>(
        `
        SELECT f.id::text AS id, f.followup_content, u.display_name AS actor_name, f.followed_at
        FROM crm.lead_followups f
        LEFT JOIN iam.users u ON u.id = f.actor_user_id
        WHERE f.lead_id = $1::uuid
        ORDER BY f.followed_at DESC, f.id DESC
        `,
        [row.id],
      ),
      this.pool.query<SQL事件行>(
        `
        SELECT e.id::text AS id, e.event_code, e.from_status_code, e.to_status_code,
          e.reason, u.display_name AS actor_name, e.event_at
        FROM crm.lead_events e
        LEFT JOIN iam.users u ON u.id = e.actor_user_id
        WHERE e.lead_id = $1::uuid
        ORDER BY e.event_at DESC, e.id DESC
        `,
        [row.id],
      ),
      this.pool.query<SQL关联商机行>(
        `
        SELECT
          opportunity.id::text AS id,
          opportunity.opportunity_no,
          COALESCE(
            NULLIF(opportunity.extra_json->>'name', ''),
            NULLIF(opportunity.extra_json->>'opportunityName', ''),
            opportunity.opportunity_no,
            opportunity.id::text
          ) AS opportunity_name,
          opportunity.stage_code,
          opportunity.raw_stage_name,
          opportunity.status_code,
          opportunity.expected_amount,
          opportunity.created_at
        FROM crm.opportunities opportunity
        WHERE opportunity.source_lead_id = $1::uuid
           OR (
             $2::uuid IS NOT NULL
             AND opportunity.registration_id = $2::uuid
           )
        ORDER BY opportunity.created_at ASC, opportunity.id ASC
        `,
        [row.id, row.converted_registration_id],
      ),
    ]);
    return this.组装详情(row, 跟进结果.rows, 事件结果.rows, 关联商机结果.rows, 上下文);
  }

  public async 创建线索(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    选项: {
      允许区域为空?: boolean;
      自动匹配区域?: boolean;
      允许联系人缺失?: boolean;
      导入模式?: 线索导入模式;
    } = {},
  ): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    校验内部管理员(上下文);
    const 字段 = 解析线索字段(输入, true, Boolean(选项.允许联系人缺失));
    const 价值判定 = 判定新建线索价值等级(字段.来源, 选项.导入模式);
    字段.价值等级 = 价值判定.等级;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 归属 = await this.校验线索归属(client, 字段, 上下文, !选项.允许区域为空, {
        允许区域为空: Boolean(选项.允许区域为空),
        自动匹配区域: Boolean(选项.自动匹配区域),
      });
      const 编号 = await this.生成编号(client, 上下文.username);
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO crm.leads (
          lead_no, lead_name, customer_name, credit_code, lead_type_code,
          source_code, source_name, region_id, partner_id, owner_user_id,
          created_by_user_id, updated_by_user_id, contact_name, contact_phone,
          contact_email, requirement_summary, status_code, claim_status_code,
          claimed_at, industry, enterprise_scale, customer_qualification,
          province, city, district, pricing_strategy, security_demand_amount,
          key_signals_json, tender_info_json, value_level, extra_json, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8::uuid, $9::uuid, $10::uuid,
          $11::uuid, $11::uuid, $12, $13, $14, $15, 'pending_followup',
          CASE
            WHEN $10::uuid IS NULL THEN 'unclaimed'
            ELSE 'approved'
          END,
          CASE WHEN $9::uuid IS NOT NULL AND $10::uuid IS NOT NULL THEN now() ELSE NULL END,
          $16, $17, $18, $19, $20, $21, $22, $23,
          $24::jsonb, $25::jsonb, $26, $27::jsonb,
          now(), now()
        )
        RETURNING id::text AS id
        `,
        [
          编号,
          字段.线索名称,
          字段.客户名称,
          字段.信用代码 || null,
          字段.线索类型,
          字段.来源,
          线索来源名称[字段.来源] || 字段.来源名称,
          归属.区域编号 || null,
          归属.渠道编号 || null,
          归属.负责人编号 || null,
          上下文.userId,
          字段.联系人,
          字段.联系电话,
          字段.联系邮箱 || null,
          字段.需求摘要,
          字段.行业 || null,
          字段.企业规模 || null,
          字段.客户资质 || null,
          字段.省份 || null,
          字段.城市 || null,
          字段.区县 || null,
          字段.定价策略 || null,
          字段.安全需求预估,
          JSON.stringify(字段.关键信号),
          JSON.stringify(字段.招标信息),
          字段.价值等级,
          JSON.stringify({ 价值等级判定依据: 价值判定.依据 }),
        ],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new 应用错误("V3_LEAD_CREATE_FAILED", "线索创建失败，请稍后重试。", 500);
      await this.写入事件(client, {
        leadId: id,
        eventCode: "lead.created",
        toStatus: "pending_followup",
        actorUserId: 上下文.userId,
        reason: 选项.导入模式 ? "批量导入线索" : "手动创建线索",
        extra: {
          leadNo: 编号,
          source: 字段.来源,
          leadType: 字段.线索类型,
          valueLevel: 字段.价值等级,
          valueReason: 价值判定.依据,
        },
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: "lead.created",
        对象编号: id,
        对象名称: 字段.线索名称,
        说明: `${选项.导入模式 ? "批量导入" : "新建"}线索「${字段.线索名称}」，初始状态为待跟进。`,
        变更后: { ...字段, ...归属, leadNo: 编号, 价值等级判定依据: 价值判定.依据 },
      });
      await client.query("COMMIT");
      return this.查询详情(id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 导入线索(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    模式: 线索导入模式,
  ): Promise<线索详情> {
    return this.创建线索(输入, 用户, {
      允许区域为空: true,
      自动匹配区域: true,
      允许联系人缺失: true,
      导入模式: 模式,
    });
  }

  public async 更新线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    校验内部管理员(上下文);
    const 当前 = await this.查询详情(编号, 用户);
    if (["closed", "archived"].includes(当前.状态)) {
      throw new 应用错误("V3_LEAD_STATUS_INVALID", "已关闭或已归档线索不能编辑。", 409);
    }
    const 字段 = 解析线索字段(输入, true, 当前.线索类型 === "tender");
    const 价值判定 = 判定更新线索价值等级(字段.来源, 字段.价值等级);
    字段.价值等级 = 价值判定.等级;
    const 含区域字段 = ["regionId", "region", "所属区域"].some((键) =>
      Object.prototype.hasOwnProperty.call(输入, 键),
    );
    const 含渠道字段 = ["partnerId", "partnerUuid", "渠道商"].some((键) =>
      Object.prototype.hasOwnProperty.call(输入, 键),
    );
    const 含负责人字段 = ["ownerUserId", "assignedUserId", "负责人"].some((键) =>
      Object.prototype.hasOwnProperty.call(输入, 键),
    );
    if (!含区域字段) 字段.区域编号 = 当前.区域编号;
    if (!含渠道字段) 字段.渠道编号 = 当前.渠道编号;
    if (!含负责人字段) 字段.负责人编号 = 当前.负责人编号;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 归属 = await this.校验线索归属(client, 字段, 上下文, false);
      const 归属变化 = 归属.渠道编号 !== 当前.渠道编号 || 归属.负责人编号 !== 当前.负责人编号;
      const 新认领状态 = 归属.负责人编号 ? "approved" : "unclaimed";
      const result = await client.query(
        `
        UPDATE crm.leads
        SET lead_name = $2, customer_name = $3, credit_code = $4,
            lead_type_code = $5, source_code = $6, source_name = $7,
            region_id = $8::uuid, partner_id = $9::uuid, owner_user_id = $10::uuid,
            contact_name = $11, contact_phone = $12, contact_email = $13,
            requirement_summary = $14, industry = $15, enterprise_scale = $16,
            customer_qualification = $17, province = $18, city = $19, district = $20,
            pricing_strategy = $21, security_demand_amount = $22,
            key_signals_json = $23::jsonb, tender_info_json = $24::jsonb,
            value_level = $25, updated_by_user_id = $26::uuid,
            extra_json = extra_json || $30::jsonb,
            claim_status_code = CASE WHEN $28::boolean THEN $29::text ELSE claim_status_code END,
            claimed_at = CASE WHEN $28::boolean THEN
              CASE WHEN $29::text = 'approved' THEN now() ELSE NULL END
              ELSE claimed_at END,
            claim_requested_by_user_id = CASE WHEN $28::boolean AND $29::text <> 'pending' THEN NULL
              ELSE claim_requested_by_user_id END,
            claim_requested_at = CASE WHEN $28::boolean AND $29::text <> 'pending' THEN NULL
              ELSE claim_requested_at END,
            claim_approval_id = CASE WHEN $28::boolean AND $29::text <> 'pending' THEN NULL
              ELSE claim_approval_id END,
            claim_reject_reason = CASE WHEN $28::boolean THEN NULL ELSE claim_reject_reason END,
            updated_at = now(), row_version = row_version + 1
        WHERE id = $1::uuid AND row_version = $27
        `,
        [
          当前.id,
          字段.线索名称,
          字段.客户名称,
          字段.信用代码 || null,
          字段.线索类型,
          字段.来源,
          线索来源名称[字段.来源] || 字段.来源名称,
          归属.区域编号,
          归属.渠道编号 || null,
          归属.负责人编号 || null,
          字段.联系人,
          字段.联系电话,
          字段.联系邮箱 || null,
          字段.需求摘要,
          字段.行业 || null,
          字段.企业规模 || null,
          字段.客户资质 || null,
          字段.省份 || null,
          字段.城市 || null,
          字段.区县 || null,
          字段.定价策略 || null,
          字段.安全需求预估,
          JSON.stringify(字段.关键信号),
          JSON.stringify(字段.招标信息),
          字段.价值等级,
          上下文.userId,
          当前.rowVersion,
          归属变化,
          新认领状态,
          JSON.stringify({ 价值等级判定依据: 价值判定.依据 }),
        ],
      );
      if (result.rowCount !== 1) {
        throw new 应用错误("V3_LEAD_VERSION_CONFLICT", "线索已被其他人修改，请刷新后重试。", 409);
      }
      if (归属变化) {
        await client.query(
          `
          UPDATE ops.approvals
          SET status_code = 'cancelled', updated_at = now(),
              extra_json = extra_json || $2::jsonb
          WHERE approval_type_code = 'lead_claim'
            AND target_id = $1::uuid
            AND status_code = 'pending'
          `,
          [
            当前.id,
            JSON.stringify({
              status: "cancelled",
              reviewRemark: "线索归属已调整，待审认领自动取消",
            }),
          ],
        );
      }
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: "lead.updated",
        fromStatus: 当前.状态,
        toStatus: 当前.状态,
        actorUserId: 上下文.userId,
        reason: "更新线索资料",
        extra: {
          before: 快照线索(当前),
          after: {
            ...字段,
            ...归属,
            claimStatus: 新认领状态,
            valueReason: 价值判定.依据,
          },
        },
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: "lead.updated",
        对象编号: 当前.id,
        对象名称: 字段.线索名称,
        说明: `更新线索「${字段.线索名称}」的基础信息。`,
        变更前: 快照线索(当前),
        变更后: { ...字段, ...归属, claimStatus: 新认领状态, 价值等级判定依据: 价值判定.依据 },
      });
      await client.query("COMMIT");
      return this.查询详情(当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 分派渠道(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    校验内部管理员(上下文);
    const 当前 = await this.查询详情(编号, 用户);
    if (["closed", "archived", "converted"].includes(当前.状态)) {
      throw new 应用错误(
        "V3_LEAD_ASSIGN_STATUS_INVALID",
        "已关闭、已归档或已转报备的线索不能重新分派。",
        409,
      );
    }
    if (!当前.区域编号) {
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "请先补齐线索所属区域，再进行渠道分派。", 409);
    }
    const 渠道编号 = 读取文本(输入, ["partnerId", "partnerUuid", "渠道商", "渠道编号"], "");
    if (!渠道编号) throw new 应用错误("V3_LEAD_PARTNER_REQUIRED", "请选择要分派的渠道商。", 400);
    const 负责人编号 = 读取文本(输入, ["ownerUserId", "assignedUserId", "负责人"], "");
    const 分派原因 = 校验文本(
      读取文本(输入, ["reason", "remark", "分派原因"]),
      "分派原因",
      500,
      true,
    );
    const 字段 = this.构建归属字段(当前, 渠道编号, 负责人编号);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 归属 = await this.校验线索归属(client, 字段, 上下文, false);
      const 锁 = await client.query<{ row_version: string }>(
        `SELECT row_version::text AS row_version FROM crm.leads WHERE id = $1::uuid FOR UPDATE`,
        [当前.id],
      );
      if (!锁.rows[0]) throw new 应用错误("V3_LEAD_NOT_FOUND", "未找到线索。", 404);
      const 认领状态 = 归属.负责人编号 ? "approved" : "unclaimed";
      const 更新 = await client.query(
        `
        UPDATE crm.leads
        SET partner_id = $2::uuid, owner_user_id = $3::uuid,
            claim_status_code = $4,
            claimed_at = CASE WHEN $3::uuid IS NOT NULL THEN now() ELSE NULL END,
            claim_requested_by_user_id = NULL, claim_requested_at = NULL,
            claim_approval_id = NULL, claim_reject_reason = NULL,
            updated_by_user_id = $5::uuid, updated_at = now(), row_version = row_version + 1
        WHERE id = $1::uuid
        `,
        [当前.id, 归属.渠道编号, 归属.负责人编号 || null, 认领状态, 上下文.userId],
      );
      if (更新.rowCount !== 1) {
        throw new 应用错误("V3_LEAD_ASSIGN_FAILED", "线索分派失败，请刷新后重试。", 409);
      }
      await client.query(
        `
        UPDATE ops.approvals
        SET status_code = 'cancelled', updated_at = now(),
            extra_json = extra_json || $2::jsonb
        WHERE approval_type_code = 'lead_claim'
          AND target_id = $1::uuid
          AND status_code = 'pending'
        `,
        [当前.id, JSON.stringify({ status: "cancelled", reviewRemark: "线索已重新分派" })],
      );
      const 事件代码 = 归属.负责人编号 ? "lead.assigned_owner" : "lead.assigned_partner";
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: 事件代码,
        fromStatus: 当前.状态,
        toStatus: 当前.状态,
        actorUserId: 上下文.userId,
        reason: 分派原因,
        extra: {
          partnerId: 归属.渠道编号,
          ownerUserId: 归属.负责人编号,
        },
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: "lead.assigned",
        对象编号: 当前.id,
        对象名称: 当前.标题,
        说明: 归属.负责人编号
          ? `将线索「${当前.标题}」分派给渠道并指定负责人。原因：${分派原因}`
          : `将线索「${当前.标题}」分派给渠道，等待渠道员工申请认领。原因：${分派原因}`,
        变更前: 快照线索(当前),
        变更后: {
          ...快照线索(当前),
          partnerId: 归属.渠道编号,
          ownerUserId: 归属.负责人编号,
          认领状态,
        },
      });
      await client.query("COMMIT");
      return this.查询详情(当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 批量分派渠道(
    编号列表: string[],
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<{ 成功: number }> {
    const 上下文 = await this.读取上下文(用户);
    校验内部管理员(上下文);
    const 去重编号 = [...new Set(编号列表.map((值) => String(值 || "").trim()).filter(Boolean))];
    if (!去重编号.length) {
      throw new 应用错误("V3_LEAD_BATCH_EMPTY", "请选择要派发的线索。", 400);
    }
    if (去重编号.length > 200) {
      throw new 应用错误("V3_LEAD_BATCH_TOO_LARGE", "单次批量派发不能超过 200 条线索。", 400);
    }
    const 编号模式 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!去重编号.every((编号) => 编号模式.test(编号))) {
      throw new 应用错误("V3_LEAD_BATCH_ID_INVALID", "批量派发包含无效的线索编号。", 400);
    }
    const 渠道编号原始值 = 读取文本(输入, ["partnerId", "partnerUuid", "渠道商", "渠道编号"], "");
    if (!渠道编号原始值) {
      throw new 应用错误("V3_LEAD_PARTNER_REQUIRED", "请选择要分派的渠道商。", 400);
    }
    const 负责人编号原始值 = 读取文本(输入, ["ownerUserId", "assignedUserId", "负责人"], "");
    const 分派原因 = 校验文本(
      读取文本(输入, ["reason", "remark", "分派原因"]),
      "分派原因",
      500,
      true,
    );
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 参数: unknown[] = [];
      const 数据范围条件 = this.构建数据范围条件(上下文, 参数);
      参数.push(去重编号);
      const 编号占位 = 参数.length;
      const 查询结果 = await client.query<{
        id: string;
        lead_no: string | null;
        lead_name: string;
        region_id: string | null;
        partner_id: string | null;
        owner_user_id: string | null;
        status_code: string;
        claim_status_code: string;
      }>(
        `
        SELECT l.id::text AS id, l.lead_no, l.lead_name, l.region_id::text AS region_id,
          l.partner_id::text AS partner_id, l.owner_user_id::text AS owner_user_id,
          l.status_code, l.claim_status_code
        FROM crm.leads l
        WHERE l.id = ANY($${编号占位}::uuid[]) AND (${数据范围条件})
        FOR UPDATE
        `,
        参数,
      );
      if (查询结果.rows.length !== 去重编号.length) {
        throw new 应用错误(
          "V3_LEAD_BATCH_SCOPE_FORBIDDEN",
          "部分线索不存在或不在当前账号的数据范围内，请刷新后重试。",
          403,
        );
      }
      const 区域集合 = new Set(查询结果.rows.map((行) => 行.region_id));
      if (区域集合.size !== 1) {
        throw new 应用错误(
          "V3_LEAD_BATCH_REGION_MISMATCH",
          "批量派发只能选择同一区域的线索，请按区域分批处理。",
          400,
        );
      }
      const 区域编号 = 查询结果.rows[0]?.region_id || "";
      if (!区域编号) {
        throw new 应用错误(
          "V3_LEAD_REGION_REQUIRED",
          "待补区域线索不能批量分派，请先补齐区域。",
          409,
        );
      }
      const 字段: 解析后的线索字段 = {
        线索名称: "",
        客户名称: "",
        信用代码: "",
        线索类型: "ordinary_sales",
        来源: "other",
        来源名称: "其他",
        区域编号,
        渠道编号: 渠道编号原始值,
        负责人编号: 负责人编号原始值,
        联系人: "",
        联系电话: "",
        联系邮箱: "",
        需求摘要: "",
        行业: "",
        企业规模: "",
        客户资质: "",
        省份: "",
        城市: "",
        区县: "",
        定价策略: "",
        安全需求预估: 0,
        关键信号: [],
        招标信息: {},
        价值等级: "unrated",
      };
      const 归属 = await this.校验线索归属(client, 字段, 上下文, false);
      const 认领状态 = 归属.负责人编号 ? "approved" : "unclaimed";
      for (const 行 of 查询结果.rows) {
        if (["closed", "archived", "converted"].includes(行.status_code)) {
          throw new 应用错误(
            "V3_LEAD_BATCH_STATUS_INVALID",
            `线索「${行.lead_name}」已关闭、已归档或已转报备，不能重新派发。`,
            409,
          );
        }
        await client.query(
          `
          UPDATE crm.leads
          SET partner_id = $2::uuid, owner_user_id = $3::uuid,
              claim_status_code = $4,
              claimed_at = CASE WHEN $3::uuid IS NOT NULL THEN now() ELSE NULL END,
              claim_requested_by_user_id = NULL, claim_requested_at = NULL,
              claim_approval_id = NULL, claim_reject_reason = NULL,
              updated_by_user_id = $5::uuid, updated_at = now(), row_version = row_version + 1
          WHERE id = $1::uuid
          `,
          [行.id, 归属.渠道编号, 归属.负责人编号 || null, 认领状态, 上下文.userId],
        );
        await client.query(
          `
          UPDATE ops.approvals
          SET status_code = 'cancelled', updated_at = now(),
              extra_json = extra_json || $2::jsonb
          WHERE approval_type_code = 'lead_claim'
            AND target_id = $1::uuid
            AND status_code = 'pending'
          `,
          [行.id, JSON.stringify({ status: "cancelled", reviewRemark: "线索已批量重新分派" })],
        );
        await this.写入事件(client, {
          leadId: 行.id,
          eventCode: 归属.负责人编号 ? "lead.assigned_owner" : "lead.assigned_partner",
          actorUserId: 上下文.userId,
          reason: 分派原因,
          extra: {
            partnerId: 归属.渠道编号,
            ownerUserId: 归属.负责人编号,
            batch: true,
          },
        });
        await this.写入审计(client, {
          用户,
          操作者编号: 上下文.userId,
          动作: "lead.batch_assigned",
          对象编号: 行.id,
          对象名称: 行.lead_name,
          说明: `批量分派线索「${行.lead_name}」到渠道。原因：${分派原因}`,
          变更前: { partnerId: 行.partner_id, ownerUserId: 行.owner_user_id },
          变更后: { partnerId: 归属.渠道编号, ownerUserId: 归属.负责人编号, 认领状态 },
        });
      }
      await client.query("COMMIT");
      return { 成功: 查询结果.rows.length };
    } catch (错误) {
      await client.query("ROLLBACK");
      throw 错误;
    } finally {
      client.release();
    }
  }

  /** 导入预检只做字段、区域、渠道和负责人校验，不写入任何业务数据。 */
  public async 校验导入行(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    _模式: 线索导入模式 = "standard",
  ): Promise<导入行校验结果> {
    try {
      const 上下文 = await this.读取上下文(用户);
      校验内部管理员(上下文);
      const 字段 = 解析线索字段(输入, true, true);
      const client = await this.pool.connect();
      try {
        const 归属 = await this.校验线索归属(client, 字段, 上下文, false, {
          允许区域为空: true,
          自动匹配区域: true,
        });
        return { errors: [], 区域编号: 归属.区域编号 };
      } finally {
        client.release();
      }
    } catch (错误) {
      const 信息 = 错误 instanceof Error ? 错误.message : "线索校验失败。";
      return { errors: [信息], 区域编号: "" };
    }
  }

  public async 申请认领(编号: string, 用户: 当前业务用户 | null): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    if (this.是内部管理员(上下文)) {
      throw new 应用错误("V3_LEAD_CLAIM_INTERNAL_FORBIDDEN", "内部账号无需申请认领线索。", 403);
    }
    if (!上下文.partnerIds.length) {
      throw new 应用错误(
        "V3_LEAD_CLAIM_PARTNER_REQUIRED",
        "当前账号未绑定渠道商，不能认领线索。",
        403,
      );
    }
    const 当前 = await this.查询详情(编号, 用户);
    if (["closed", "archived", "converted"].includes(当前.状态)) {
      throw new 应用错误(
        "V3_LEAD_CLAIM_STATUS_INVALID",
        "已关闭、已归档或已转报备的线索不能认领。",
        409,
      );
    }
    if (!当前.区域编号) {
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "该线索尚未归属区域，暂不能申请认领。", 409);
    }
    const 本渠道线索 = Boolean(当前.渠道编号 && 上下文.partnerIds.includes(当前.渠道编号));
    const 本区域待认领 = Boolean(
      !当前.渠道编号 && 上下文.regionId && 当前.区域编号 === 上下文.regionId,
    );
    if (!本渠道线索 && !本区域待认领) {
      throw new 应用错误(
        "V3_LEAD_CLAIM_SCOPE_FORBIDDEN",
        "只能认领本渠道商名下或本区域尚未分派的线索。",
        403,
      );
    }
    if (当前.负责人编号 === 上下文.userId) return 当前;
    if (当前.负责人编号) {
      throw new 应用错误("V3_LEAD_CLAIM_OWNER_EXISTS", "该线索已有负责人，不能重复认领。", 409);
    }
    if (当前.认领状态 === "pending") {
      throw new 应用错误("V3_LEAD_CLAIM_ALREADY_PENDING", "该线索已有待区管审批的认领申请。", 409);
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 锁 = await client.query<{
        id: string;
        lead_no: string | null;
        lead_name: string;
        customer_name: string;
        region_id: string | null;
        partner_id: string | null;
        owner_user_id: string | null;
        claim_status_code: string;
      }>(
        `
        SELECT id::text AS id, lead_no, lead_name, customer_name, region_id::text AS region_id,
          partner_id::text AS partner_id, owner_user_id::text AS owner_user_id,
          claim_status_code
        FROM crm.leads
        WHERE id = $1::uuid
        FOR UPDATE
        `,
        [当前.id],
      );
      const 线索 = 锁.rows[0];
      if (!线索) throw new 应用错误("V3_LEAD_NOT_FOUND", "未找到线索。", 404);
      const 认领渠道编号 = 线索.partner_id || 上下文.partnerIds[0] || "";
      if (!线索.partner_id && (!上下文.regionId || 线索.region_id !== 上下文.regionId)) {
        throw new 应用错误("V3_LEAD_CLAIM_SCOPE_FORBIDDEN", "只能认领本区域的待分派线索。", 403);
      }
      if (线索.owner_user_id && 线索.owner_user_id !== 上下文.userId) {
        throw new 应用错误("V3_LEAD_CLAIM_OWNER_EXISTS", "该线索已有负责人，不能重复认领。", 409);
      }
      if (["pending", "approved"].includes(线索.claim_status_code)) {
        throw new 应用错误(
          "V3_LEAD_CLAIM_ALREADY_PENDING",
          "该线索已有待审批或已通过的认领申请。",
          409,
        );
      }
      const 区管 = await client.query<{ exists: boolean }>(
        `
        SELECT EXISTS (
          SELECT 1
          FROM iam.users user_account
          JOIN iam.user_roles user_role ON user_role.user_id = user_account.id
          JOIN iam.roles role ON role.id = user_role.role_id AND role.status_code = 'active'
          WHERE user_account.status_code = 'active'
            AND role.role_code = 'region_manager'
            AND user_account.region_id = $1::uuid
        ) AS exists
        `,
        [线索.region_id],
      );
      if (!区管.rows[0]?.exists) {
        throw new 应用错误(
          "V3_LEAD_CLAIM_APPROVER_MISSING",
          "该线索所属区域未配置区管，暂不能提交认领。",
          409,
        );
      }
      const 审批结果 = await client.query<{ id: string }>(
        `
        INSERT INTO ops.approvals (
          v2_source_id, approval_type_code, target_type, target_id, applicant_user_id,
          applicant_partner_id, status_code, created_at, updated_at, extra_json
        )
        VALUES ($1, 'lead_claim', 'lead', $2::uuid, $3::uuid, $4::uuid, 'pending', now(), now(), $5::jsonb)
        RETURNING id::text AS id
        `,
        [
          `lead-claim:${当前.id}:${crypto.randomUUID()}`,
          当前.id,
          上下文.userId,
          认领渠道编号 || null,
          JSON.stringify({
            status: "pending",
            type: "lead_claim",
            targetName: 线索.lead_name,
            targetNo: 线索.lead_no || "",
            customerName: 线索.customer_name,
            targetPartnerName: 当前.渠道名称 || 上下文.partnerName,
            partnerUuid: 认领渠道编号,
            claimedFromUnassigned: !线索.partner_id,
            regionId: 线索.region_id,
            region: 当前.区域,
            ownerUserId: 线索.owner_user_id || "",
            ownerUserName: 当前.负责人 || "",
            applicantName: 上下文.displayName || 上下文.username,
            applicantUserId: 上下文.userId,
            createdBy: 上下文.displayName || 上下文.username,
            stepName: "区管审批",
          }),
        ],
      );
      const 审批编号 = 审批结果.rows[0]?.id;
      if (!审批编号) throw new 应用错误("V3_LEAD_CLAIM_SUBMIT_FAILED", "认领申请提交失败。", 500);
      await client.query(
        `
        INSERT INTO ops.approval_events (approval_id, event_code, to_status_code, reason, extra_json)
        VALUES ($1::uuid, 'submit', 'pending', $2, $3::jsonb)
        `,
        [
          审批编号,
          `渠道员工${上下文.displayName || 上下文.username}申请认领线索`,
          JSON.stringify({ actorName: 上下文.displayName || 上下文.username }),
        ],
      );
      await client.query(
        `
        UPDATE crm.leads
        SET claim_status_code = 'pending', claim_requested_by_user_id = $2::uuid,
            claim_requested_at = now(), claim_approval_id = $3::uuid,
            partner_id = COALESCE(partner_id, $4::uuid),
            claim_reject_reason = NULL, updated_at = now(), row_version = row_version + 1
        WHERE id = $1::uuid
        `,
        [当前.id, 上下文.userId, 审批编号, 认领渠道编号 || null],
      );
      await client.query(
        `
        INSERT INTO ops.outbox_events (
          event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
        )
        VALUES ('crm.lead.claim.pending', 'lead', $1::uuid, $2::jsonb, 'pending', now())
        `,
        [
          当前.id,
          JSON.stringify({
            approvalId: 审批编号,
            leadId: 当前.id,
            regionId: 线索.region_id,
            partnerId: 认领渠道编号,
            applicantUserId: 上下文.userId,
          }),
        ],
      );
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: "lead.claim_requested",
        fromStatus: 当前.状态,
        toStatus: 当前.状态,
        actorUserId: 上下文.userId,
        reason: "渠道员工申请将线索转为本人负责",
        extra: { approvalId: 审批编号 },
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: "lead.claim_requested",
        对象编号: 当前.id,
        对象名称: 当前.标题,
        说明: `渠道员工申请认领线索「${当前.标题}」，等待所属区管审批。`,
        变更前: { claimStatus: 当前.认领状态, ownerUserId: 当前.负责人编号 },
        变更后: { claimStatus: "待区管审批", approvalId: 审批编号 },
      });
      await client.query("COMMIT");
      return this.查询详情(当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 撤销认领(编号: string, 用户: 当前业务用户 | null): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    const 当前 = await this.查询详情(编号, 用户);
    if (当前.认领状态 !== "pending") {
      throw new 应用错误("V3_LEAD_CLAIM_NOT_PENDING", "该线索没有待处理的认领申请。", 409);
    }
    if (当前.认领申请人编号 !== 上下文.userId) {
      throw new 应用错误("V3_LEAD_CLAIM_CANCEL_FORBIDDEN", "只能撤销本人提交的认领申请。", 403);
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 审批详情 = await client.query<{ extra_json: Record<string, unknown> | null }>(
        `SELECT extra_json FROM ops.approvals WHERE id = $1::uuid`,
        [当前.认领审批编号],
      );
      const 来自区域待认领 = Boolean(审批详情.rows[0]?.extra_json?.claimedFromUnassigned);
      const 更新审批 = await client.query(
        `
        UPDATE ops.approvals
        SET status_code = 'cancelled', updated_at = now(),
            extra_json = extra_json || $2::jsonb
        WHERE id = $1::uuid AND status_code = 'pending' AND approval_type_code = 'lead_claim'
        `,
        [
          当前.认领审批编号,
          JSON.stringify({ status: "cancelled", reviewRemark: "申请人撤销认领" }),
        ],
      );
      if (更新审批.rowCount !== 1) {
        throw new 应用错误(
          "V3_LEAD_CLAIM_ALREADY_PROCESSED",
          "认领申请已处理，请刷新后重试。",
          409,
        );
      }
      if (当前.认领审批编号) {
        await client.query(
          `
          INSERT INTO ops.approval_events (approval_id, event_code, from_status_code, to_status_code, reason, extra_json)
          VALUES ($1::uuid, 'cancel', 'pending', 'cancelled', $2, $3::jsonb)
          `,
          [
            当前.认领审批编号,
            "申请人撤销认领",
            JSON.stringify({ actorName: 上下文.displayName || 上下文.username }),
          ],
        );
      }
      await client.query(
        `
        UPDATE crm.leads
        SET claim_status_code = 'unclaimed', claim_requested_by_user_id = NULL,
            claim_requested_at = NULL, claim_approval_id = NULL, claim_reject_reason = NULL,
            partner_id = CASE WHEN $2::boolean THEN NULL ELSE partner_id END,
            updated_at = now(), row_version = row_version + 1
        WHERE id = $1::uuid
        `,
        [当前.id, 来自区域待认领],
      );
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: "lead.claim_cancelled",
        fromStatus: 当前.状态,
        toStatus: 当前.状态,
        actorUserId: 上下文.userId,
        reason: "渠道员工撤销认领申请",
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: "lead.claim_cancelled",
        对象编号: 当前.id,
        对象名称: 当前.标题,
        说明: `渠道员工撤销线索「${当前.标题}」的认领申请。`,
        变更前: { claimStatus: "待区管审批", approvalId: 当前.认领审批编号 },
        变更后: { claimStatus: "待渠道认领" },
      });
      await client.query("COMMIT");
      return this.查询详情(当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 新增跟进(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    const 当前 = await this.查询详情(编号, 用户);
    if (["closed", "archived"].includes(当前.状态)) {
      throw new 应用错误("V3_LEAD_STATUS_INVALID", "已关闭或已归档线索不能新增跟进。", 409);
    }
    if (!this.可跟进线索(当前, 上下文)) {
      throw new 应用错误(
        "V3_LEAD_FOLLOWUP_FORBIDDEN",
        "该线索由渠道承接但尚未完成个人认领，请先申请认领并由区管审批。",
        403,
      );
    }
    const 内容 = 校验文本(
      读取文本(输入, ["content", "followupContent", "跟进内容"]),
      "跟进内容",
      2000,
      true,
    );
    const 新状态 = 当前.状态 === "pending_followup" ? "following" : 当前.状态;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO crm.lead_followups (lead_id, actor_user_id, followup_content)
        VALUES ($1::uuid, $2::uuid, $3)
        RETURNING id::text AS id
        `,
        [当前.id, 上下文.userId, 内容],
      );
      if (新状态 !== 当前.状态) {
        await client.query(
          `
          UPDATE crm.leads
          SET status_code = $2, updated_at = now(), row_version = row_version + 1
          WHERE id = $1::uuid
          `,
          [当前.id, 新状态],
        );
      }
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: "lead.followup_added",
        fromStatus: 当前.状态,
        toStatus: 新状态,
        actorUserId: 上下文.userId,
        reason: 内容,
        extra: { followupId: result.rows[0]?.id || "" },
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: "lead.followup_added",
        对象编号: 当前.id,
        对象名称: 当前.标题,
        说明: `记录线索跟进：${内容.slice(0, 120)}`,
        变更后: { content: 内容, status: 新状态 },
      });
      await client.query("COMMIT");
      return this.查询详情(当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 关闭线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    校验内部管理员(上下文);
    const 当前 = await this.查询详情(编号, 用户);
    if (["closed", "archived"].includes(当前.状态)) {
      throw new 应用错误("V3_LEAD_STATUS_INVALID", "线索已关闭或已归档。", 409);
    }
    const 原因 = 校验文本(
      读取文本(输入, ["reason", "closeReason", "关闭原因"]),
      "关闭原因",
      500,
      true,
    );
    return this.变更归档类状态(当前, "closed", 原因, 上下文, 用户);
  }

  public async 归档线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.读取上下文(用户);
    校验超级管理员(上下文);
    const 当前 = await this.查询详情(编号, 用户);
    if (当前.状态 === "archived") {
      throw new 应用错误("V3_LEAD_STATUS_INVALID", "线索已归档。", 409);
    }
    const 原因 = 校验文本(
      读取文本(输入, ["reason", "archiveReason", "归档原因"]),
      "归档原因",
      500,
      true,
    );
    return this.变更归档类状态(当前, "archived", 原因, 上下文, 用户);
  }

  public async 转客户报备(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<{ 线索: 线索详情; 报备: 线索关联报备 }> {
    const 上下文 = await this.读取上下文(用户);
    const client = await this.pool.connect();
    let 已加锁 = false;
    try {
      await client.query("SELECT pg_advisory_lock(hashtext($1))", [`crm.lead.convert:${编号}`]);
      已加锁 = true;
      await client.query("BEGIN");
      const 当前 = await this.查询详情(编号, 用户);
      if (["closed", "archived"].includes(当前.状态)) {
        throw new 应用错误("V3_LEAD_STATUS_INVALID", "已关闭或已归档线索不能转客户报备。", 409);
      }
      if (!当前.区域编号) {
        throw new 应用错误("V3_LEAD_REGION_REQUIRED", "请先补齐线索所属区域，再转客户报备。", 409);
      }
      if (!this.可跟进线索(当前, 上下文)) {
        throw new 应用错误(
          "V3_LEAD_CONVERT_CLAIM_REQUIRED",
          "该线索由渠道承接但尚未完成个人认领，请先申请认领并由区管审批。",
          403,
        );
      }
      if (!this.可转客户报备(当前, 上下文)) {
        if (!this.是内部管理员(上下文)) {
          throw new 应用错误(
            "V3_LEAD_CONVERT_SCOPE_FORBIDDEN",
            "渠道账号只能将本渠道线索转为客户报备。",
            403,
          );
        }
        throw new 应用错误(
          "V3_LEAD_REGISTRATION_ALREADY_ACTIVE",
          `该线索已有关联客户报备（${当前.报备状态名称 || 当前.报备编号}），不能重复提交。`,
          409,
        );
      }
      const 内部管理员 = this.是内部管理员(上下文);
      const 渠道编号 = 内部管理员
        ? 读取文本(输入, ["partnerId", "partnerUuid", "渠道商", "渠道编号"], 当前.渠道编号)
        : 当前.渠道编号;
      const 负责人编号 = 内部管理员
        ? 读取文本(输入, ["ownerUserId", "assignedUserId", "负责人"], 当前.负责人编号)
        : 当前.负责人编号;
      if (内部管理员 && !渠道编号) {
        throw new 应用错误("V3_LEAD_PARTNER_REQUIRED", "请选择客户报备归属渠道商后再提交。", 400);
      }
      const 归属 = await this.校验线索归属(
        client,
        this.构建归属字段(当前, 渠道编号, 负责人编号),
        上下文,
        false,
      );
      const 报备输入 = this.构建报备输入(当前, 输入, 归属);
      const 报备记录 =
        当前.关联报备 && ["rejected", "cancelled", "draft"].includes(当前.报备状态)
          ? await this.businessService.更新报备(
              当前.关联报备.id,
              { ...报备输入, status: "pending" },
              用户,
            )
          : await this.businessService.创建报备(报备输入, 用户);
      const 报备编号 = 读取报备字段(报备记录, "编号") || 报备记录.id;
      const 报备状态 = 读取报备字段(报备记录, "状态") || "pending";
      await client.query(
        `
        UPDATE crm.leads
        SET status_code = 'converted', converted_registration_id = $2::uuid,
            partner_id = $4::uuid, owner_user_id = $5::uuid,
            claim_status_code = CASE WHEN $5::uuid IS NULL THEN 'unclaimed' ELSE 'approved' END,
            claimed_at = CASE WHEN $5::uuid IS NULL THEN NULL ELSE now() END,
            claim_requested_by_user_id = NULL, claim_requested_at = NULL,
            claim_approval_id = NULL, claim_reject_reason = NULL,
            converted_at = COALESCE(converted_at, now()), updated_by_user_id = $3::uuid,
            updated_at = now(), row_version = row_version + 1
        WHERE id = $1::uuid
        `,
        [当前.id, 报备记录.id, 上下文.userId, 归属.渠道编号, 归属.负责人编号 || null],
      );
      await client.query(
        `
        UPDATE ops.approvals
        SET status_code = 'cancelled', updated_at = now(),
            extra_json = extra_json || $2::jsonb
        WHERE approval_type_code = 'lead_claim'
          AND target_id = $1::uuid
          AND status_code = 'pending'
        `,
        [当前.id, JSON.stringify({ status: "cancelled", reviewRemark: "线索已转客户报备" })],
      );
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: 当前.关联报备
          ? "lead.registration_resubmitted"
          : "lead.converted_to_registration",
        fromStatus: 当前.状态,
        toStatus: "converted",
        actorUserId: 上下文.userId,
        reason: 当前.关联报备 ? "客户报备驳回后重新提交" : "线索转客户报备",
        extra: {
          registrationId: 报备记录.id,
          registrationNo: 报备编号,
          hasOpportunity: 读取布尔(报备输入, ["hasOpportunity", "同时报备商机"], true),
          projectName: 读取文本(报备输入, ["projectName", "项目名称"], ""),
          partnerId: 归属.渠道编号,
          ownerUserId: 归属.负责人编号,
        },
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作: 当前.关联报备 ? "lead.registration_resubmitted" : "lead.converted",
        对象编号: 当前.id,
        对象名称: 当前.标题,
        说明: 当前.关联报备
          ? `线索「${当前.标题}」关联的客户报备已重新提交审核${读取布尔(报备输入, ["hasOpportunity"], true) ? "，审批通过后将同步生成商机" : ""}。`
          : `线索「${当前.标题}」已转为客户报备「${报备编号}」${读取布尔(报备输入, ["hasOpportunity"], true) ? "，审批通过后将同步生成商机" : ""}。`,
        变更前: { status: 当前.状态, registrationId: 当前.关联报备?.id || "" },
        变更后: {
          status: "converted",
          registrationId: 报备记录.id,
          registrationNo: 报备编号,
          hasOpportunity: 读取布尔(报备输入, ["hasOpportunity"], true),
          projectName: 读取文本(报备输入, ["projectName", "项目名称"], ""),
          partnerId: 归属.渠道编号,
          ownerUserId: 归属.负责人编号,
        },
      });
      await client.query("COMMIT");
      return {
        线索: await this.查询详情(当前.id, 用户),
        报备: {
          id: 报备记录.id,
          编号: 报备编号,
          状态: 报备状态,
          状态名称: 读取报备字段(报备记录, "状态名称") || 状态显示(报备状态),
          创建时间: 读取报备字段(报备记录, "创建时间"),
        },
      };
    } catch (错误) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw 错误;
    } finally {
      if (已加锁) {
        await client
          .query("SELECT pg_advisory_unlock(hashtext($1))", [`crm.lead.convert:${编号}`])
          .catch(() => undefined);
      }
      client.release();
    }
  }

  public async 关闭(): Promise<void> {
    await this.pool.end();
  }

  private async 变更归档类状态(
    当前: 线索详情,
    新状态: "closed" | "archived",
    原因: string,
    上下文: 业务用户上下文,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 状态列 =
        新状态 === "closed"
          ? "status_code = 'closed', closed_at = now(), closed_by_user_id = $4::uuid, closed_reason = $3"
          : "status_code = 'archived', archived_at = now(), archived_by_user_id = $4::uuid, archive_reason = $3";
      const result = await client.query(
        `
        UPDATE crm.leads
        SET ${状态列}, updated_by_user_id = $4::uuid, updated_at = now(),
            row_version = row_version + 1
        WHERE id = $1::uuid AND row_version = $2
        `,
        [当前.id, 当前.rowVersion, 原因, 上下文.userId],
      );
      if (result.rowCount !== 1) {
        throw new 应用错误("V3_LEAD_VERSION_CONFLICT", "线索已被其他人修改，请刷新后重试。", 409);
      }
      const 动作 = 新状态 === "closed" ? "lead.closed" : "lead.archived";
      const 说明 = 新状态 === "closed" ? "关闭线索" : "归档线索";
      await this.写入事件(client, {
        leadId: 当前.id,
        eventCode: 动作,
        fromStatus: 当前.状态,
        toStatus: 新状态,
        actorUserId: 上下文.userId,
        reason: 原因,
      });
      await this.写入审计(client, {
        用户,
        操作者编号: 上下文.userId,
        动作,
        对象编号: 当前.id,
        对象名称: 当前.标题,
        说明: `${说明}「${当前.标题}」。原因：${原因}`,
        变更前: { status: 当前.状态 },
        变更后: { status: 新状态, reason: 原因 },
      });
      await client.query("COMMIT");
      return this.查询详情(当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private 构建报备输入(
    当前: 线索详情,
    输入: Record<string, unknown>,
    归属?: { 渠道编号: string; 负责人编号: string },
  ): Record<string, unknown> {
    const 原始 = 当前.原始数据 || {};
    // 线索最终要沉淀为客户和商机；默认同时报备商机，只有用户明确取消时才仅报备客户。
    const 同时报备商机 = 读取布尔(输入, ["hasOpportunity", "同时报备商机"], true);
    const 项目名称 = 读取文本(输入, ["projectName", "project", "项目名称"], 当前.标题);
    const 端点范围 = 读取文本(输入, ["endpointRange", "预计端点范围", "预计端点数量"], "");
    const 区管销售编号 = 读取文本(
      输入,
      ["assignedRegionManagerUserId", "区管销售", "regionManagerUserId"],
      "",
    );
    const 预计金额 = 读取文本(输入, ["estimatedAmt", "amount", "预计金额"], "");
    const 预计签约时间 = 读取文本(输入, ["signDate", "expectedClose", "预计签约日期"], "");
    const 项目备注 = 读取文本(输入, ["projectNotes", "项目备注"], 当前.需求摘要);
    const 保护期 = 读取文本(输入, ["protectDays", "保护期天数"], "");
    return {
      customer: 当前.客户名称,
      ...(读取文本(原始, ["creditCode", "统一社会信用代码"])
        ? { creditCode: 读取文本(原始, ["creditCode", "统一社会信用代码"]) }
        : {}),
      contact: 当前.联系人,
      phone: 当前.联系电话,
      ...(当前.联系邮箱 ? { email: 当前.联系邮箱 } : {}),
      ...(当前.行业 ? { industry: 当前.行业 } : {}),
      ...(当前.企业规模 ? { enterpriseScale: 当前.企业规模 } : {}),
      ...(当前.客户资质 ? { customerQualification: 当前.客户资质 } : {}),
      ...(当前.省份 ? { province: 当前.省份 } : {}),
      ...(当前.城市 ? { city: 当前.城市 } : {}),
      ...(当前.区县 ? { district: 当前.区县 } : {}),
      ...(当前.省份 || 当前.城市 || 当前.区县
        ? { address: [当前.省份, 当前.城市, 当前.区县].filter(Boolean).join("") }
        : {}),
      source: 当前.来源名称 || 当前.来源,
      notes: 当前.需求摘要,
      region: 当前.区域编号,
      ...(归属?.渠道编号 || 当前.渠道编号 ? { partnerId: 归属?.渠道编号 || 当前.渠道编号 } : {}),
      ...(归属?.负责人编号 || 当前.负责人编号
        ? { ownerUserId: 归属?.负责人编号 || 当前.负责人编号 }
        : {}),
      leadId: 当前.id,
      leadNo: 当前.编号,
      leadName: 当前.标题,
      leadTypeCode: 当前.线索类型,
      leadSourceCode: 当前.来源,
      fromLead: true,
      hasOpportunity: 同时报备商机,
      ...(同时报备商机
        ? {
            projectName: 项目名称,
            endpointRange: 端点范围,
            assignedRegionManagerUserId: 区管销售编号,
            ...(预计金额 ? { estimatedAmt: 预计金额 } : {}),
            ...(预计签约时间 ? { signDate: 预计签约时间 } : {}),
            ...(项目备注 ? { projectNotes: 项目备注 } : {}),
            ...(保护期 ? { protectDays: 保护期 } : {}),
          }
        : {}),
      ...(读取文本(输入, ["remark", "notes", "报备说明"])
        ? { remark: 读取文本(输入, ["remark", "notes", "报备说明"]) }
        : {}),
    };
  }

  private 追加列表条件(
    条件: string[],
    参数: unknown[],
    查询: 线索列表查询,
    上下文: 业务用户上下文,
  ): void {
    条件.push(this.构建数据范围条件(上下文, 参数));
    const 关键词 = String(查询.keyword || "").trim();
    if (关键词) {
      参数.push(`%${关键词}%`);
      条件.push(`(
        COALESCE(l.lead_no, '') ILIKE $${参数.length}
        OR l.lead_name ILIKE $${参数.length}
        OR l.customer_name ILIKE $${参数.length}
        OR l.contact_name ILIKE $${参数.length}
        OR l.contact_phone ILIKE $${参数.length}
        OR COALESCE(l.source_name, '') ILIKE $${参数.length}
      )`);
    }
    if (查询.status === "transferred_to_partner") {
      // 已流转到渠道并有负责人：展示为“已转合作伙伴”，未转客户报备前都归入该口径。
      条件.push(
        `l.claim_status_code = 'approved' AND l.status_code IN ('pending_followup','following','qualified')`,
      );
    } else if (查询.status === "pending_followup") {
      // 待跟进只包含尚未流转到合作伙伴的线索。
      条件.push(`l.status_code = 'pending_followup' AND l.claim_status_code <> 'approved'`);
    } else if (查询.status && 线索状态名称[查询.status]) {
      参数.push(查询.status);
      条件.push(`l.status_code = $${参数.length}`);
    }
    if (查询.type && 允许线索类型.has(查询.type)) {
      参数.push(查询.type);
      条件.push(`l.lead_type_code = $${参数.length}`);
    }
    if (查询.source && 允许线索来源.has(查询.source)) {
      参数.push(查询.source);
      条件.push(`l.source_code = $${参数.length}`);
    }
    if (查询.regionId) {
      参数.push(查询.regionId);
      条件.push(`l.region_id::uuid = $${参数.length}::uuid`);
    }
    if (查询.industry) {
      参数.push(查询.industry);
      条件.push(`l.industry = $${参数.length}`);
    }
    if (查询.scale) {
      参数.push(查询.scale);
      条件.push(`l.enterprise_scale = $${参数.length}`);
    }
    if (查询.qualification) {
      参数.push(查询.qualification);
      条件.push(`l.customer_qualification = $${参数.length}`);
    }
    if (查询.province) {
      参数.push(`%${查询.province}%`);
      条件.push(`COALESCE(l.province, '') ILIKE $${参数.length}`);
    }
    if (查询.city) {
      参数.push(`%${查询.city}%`);
      条件.push(`COALESCE(l.city, '') ILIKE $${参数.length}`);
    }
    if (查询.district) {
      参数.push(`%${查询.district}%`);
      条件.push(`COALESCE(l.district, '') ILIKE $${参数.length}`);
    }
    if (查询.valueLevel && 允许线索价值等级.has(查询.valueLevel)) {
      参数.push(查询.valueLevel);
      条件.push(`l.value_level = $${参数.length}`);
    }
    if (查询.dispatchStatus === "pending") {
      条件.push(`l.partner_id::uuid IS NULL`);
    } else if (查询.dispatchStatus === "assigned") {
      条件.push(`l.partner_id::uuid IS NOT NULL`);
    } else if (查询.dispatchStatus === "pending_claim") {
      条件.push(
        `l.partner_id::uuid IS NOT NULL AND l.claim_status_code = 'unclaimed' AND l.owner_user_id::uuid IS NULL`,
      );
    } else if (查询.dispatchStatus === "claimed") {
      条件.push(`l.claim_status_code = 'approved'`);
    }
  }

  private 构建数据范围条件(上下文: 业务用户上下文, 参数: unknown[]): string {
    if (!上下文) return "false";
    if (this.是超级管理员(上下文)) return "true";
    if (this.是区域管理员(上下文)) {
      if (!上下文.regionId) return "false";
      参数.push(上下文.regionId);
      return `l.region_id::uuid = $${参数.length}::uuid`;
    }
    const 条件: string[] = [];
    if (上下文.partnerIds.length) {
      参数.push(上下文.partnerIds);
      条件.push(`l.partner_id::uuid = ANY($${参数.length}::uuid[])`);
    }
    if (上下文.partnerIds.length && 上下文.regionId) {
      参数.push(上下文.regionId);
      条件.push(
        `(l.partner_id::uuid IS NULL AND l.region_id::uuid = $${参数.length}::uuid AND l.status_code IN ('pending_followup','following'))`,
      );
    }
    if (上下文.userId) {
      参数.push(上下文.userId);
      条件.push(`l.owner_user_id::uuid = $${参数.length}::uuid`);
    }
    return 条件.length ? `(${条件.join(" OR ")})` : "false";
  }

  private 构建归属字段(当前: 线索记录, 渠道编号: string, 负责人编号: string): 解析后的线索字段 {
    return {
      线索名称: 当前.标题,
      客户名称: 当前.客户名称,
      信用代码: 读取文本(当前.原始数据, ["creditCode", "统一社会信用代码"]),
      线索类型: 当前.线索类型,
      来源: 当前.来源,
      来源名称: 当前.来源名称,
      区域编号: 当前.区域编号,
      渠道编号,
      负责人编号,
      联系人: 当前.联系人,
      联系电话: 当前.联系电话,
      联系邮箱: 当前.联系邮箱,
      需求摘要: 当前.需求摘要,
      行业: 当前.行业,
      企业规模: 当前.企业规模,
      客户资质: 当前.客户资质,
      省份: 当前.省份,
      城市: 当前.城市,
      区县: 当前.区县,
      定价策略: 当前.定价策略,
      安全需求预估: 当前.安全需求预估,
      关键信号: 当前.关键信号,
      招标信息: 当前.招标信息,
      价值等级: 当前.价值等级,
    };
  }

  private async 校验线索归属(
    client: PoolClient,
    字段: 解析后的线索字段,
    上下文: 业务用户上下文,
    requireRegion: boolean,
    选项: { 允许区域为空?: boolean; 自动匹配区域?: boolean } = {},
  ): Promise<{ 区域编号: string; 渠道编号: string; 负责人编号: string }> {
    const 区域编号 = await this.校验区域(client, 字段.区域编号, 上下文, requireRegion, 选项);
    let 渠道编号 = 字段.渠道编号;
    let 负责人编号 = 字段.负责人编号;
    if (负责人编号) {
      const 账号 = await client.query<{ id: string }>(
        `
        SELECT id::text AS id
        FROM iam.users
        WHERE id::text = $1
           OR v2_source_id = $1
           OR username::text = $1
           OR extra_json->>'id' = $1
           OR extra_json->>'userId' = $1
        LIMIT 1
        `,
        [负责人编号],
      );
      if (!账号.rows[0]) {
        throw new 应用错误("V3_LEAD_OWNER_NOT_FOUND", "所选负责人账号不存在。", 400);
      }
      负责人编号 = 账号.rows[0].id;
    }
    if (!渠道编号 && 负责人编号) {
      const 归属渠道 = await client.query<{ ids: string[] }>(
        `
        SELECT array_agg(DISTINCT pm.partner_id::text) AS ids
        FROM channel.partner_members pm
        JOIN channel.partners p ON p.id = pm.partner_id AND p.status_code = 'active'
        WHERE pm.user_id = $1::uuid AND pm.archived_at IS NULL
        `,
        [负责人编号],
      );
      const 渠道列表 = 归属渠道.rows[0]?.ids || [];
      if (渠道列表.length === 1) 渠道编号 = 渠道列表[0] || "";
      if (渠道列表.length > 1) {
        throw new 应用错误(
          "V3_LEAD_PARTNER_REQUIRED",
          "该负责人属于多个渠道，请同时选择线索归属渠道商。",
          400,
        );
      }
    }
    if (渠道编号) {
      const 渠道 = await client.query<{ id: string; region_id: string | null }>(
        `
        SELECT id::text AS id, region_id::text AS region_id
        FROM channel.partners
        WHERE status_code = 'active'
          AND (id::text = $1 OR v2_source_id = $1 OR partner_code = $1)
        LIMIT 1
        `,
        [渠道编号],
      );
      const row = 渠道.rows[0];
      if (!row) throw new 应用错误("V3_LEAD_PARTNER_NOT_FOUND", "所选渠道商不存在或已停用。", 400);
      渠道编号 = row.id;
      if (row.region_id && row.region_id !== 区域编号) {
        throw new 应用错误(
          "V3_LEAD_PARTNER_REGION_MISMATCH",
          "渠道商与线索必须属于同一区域。",
          400,
        );
      }
      if (负责人编号) {
        const 成员 = await client.query<{ exists: boolean }>(
          `
          SELECT EXISTS (
            SELECT 1 FROM channel.partner_members
            WHERE partner_id = $1::uuid AND user_id = $2::uuid AND archived_at IS NULL
          ) AS exists
          `,
          [渠道编号, 负责人编号],
        );
        if (!成员.rows[0]?.exists) {
          throw new 应用错误("V3_LEAD_OWNER_PARTNER_MISMATCH", "负责人不属于所选渠道商。", 400);
        }
      }
    }
    return { 区域编号, 渠道编号, 负责人编号 };
  }

  private async 校验区域(
    client: PoolClient,
    区域编号: string,
    上下文: 业务用户上下文,
    required: boolean,
    选项: { 允许区域为空?: boolean; 自动匹配区域?: boolean } = {},
  ): Promise<string> {
    const 值 = String(区域编号 || "").trim();
    if (!值) {
      if (required) throw new 应用错误("V3_LEAD_REGION_REQUIRED", "请选择线索所属区域。", 400);
      if (选项.允许区域为空 && this.是超级管理员(上下文)) return "";
      if (选项.允许区域为空) {
        throw new 应用错误("V3_LEAD_REGION_REQUIRED", "区域管理员不能导入待补区域线索。", 403);
      }
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "线索所属区域不能为空。", 400);
    }
    const result = await client.query<{ id: string }>(
      `
      SELECT id::text AS id FROM org.regions
      WHERE status_code = 'active' AND (id::text = $1 OR region_code = $1 OR region_name = $1)
      LIMIT 1
      `,
      [值],
    );
    let id = result.rows[0]?.id || "";
    if (!id && 选项.自动匹配区域) {
      const 候选项 = await client.query<区域候选项>(
        `
        SELECT id::text AS id, region_code, region_name
        FROM org.regions
        WHERE status_code = 'active'
        `,
      );
      id = 匹配区域编号(候选项.rows, 值);
    }
    if (!id && 选项.允许区域为空) {
      if (this.是超级管理员(上下文)) return "";
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "区域管理员不能导入待补区域线索。", 403);
    }
    if (!id) throw new 应用错误("V3_LEAD_REGION_NOT_FOUND", "所选区域不存在或已停用。", 400);
    if (this.是区域管理员(上下文) && 上下文.regionId && id !== 上下文.regionId) {
      throw new 应用错误("V3_LEAD_REGION_FORBIDDEN", "区域管理员只能维护本区域线索。", 403);
    }
    return id;
  }

  private async 生成编号(client: PoolClient, username: string): Promise<string> {
    const result = await client.query<{ 编号: string }>(
      `SELECT crm.next_business_number('lead', $1) AS "编号"`,
      [username],
    );
    const 编号 = result.rows[0]?.编号;
    if (!编号) throw new 应用错误("V3_LEAD_NUMBER_FAILED", "线索编号生成失败。", 500);
    return 编号;
  }

  private async 读取上下文(用户: 当前业务用户 | null): Promise<业务用户上下文> {
    const 上下文 = await this.businessService.读取当前用户上下文(用户);
    if (!上下文) throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再维护线索。", 401);
    return 上下文;
  }

  private 是超级管理员(上下文: 业务用户上下文 | null): boolean {
    return 上下文?.roleCode === "superadmin";
  }

  private 是区域管理员(上下文: 业务用户上下文 | null): boolean {
    return (
      上下文?.roleCode === "region_manager" ||
      (上下文?.roleCode === "admin" && Boolean(上下文.regionId))
    );
  }

  private 是内部管理员(上下文: 业务用户上下文 | null): boolean {
    return this.是超级管理员(上下文) || this.是区域管理员(上下文);
  }

  private 可转客户报备(当前: 线索记录, 上下文: 业务用户上下文): boolean {
    if (["closed", "archived"].includes(当前.状态)) return false;
    if (!当前.区域编号) return false;
    if (!当前.报备编号) return true;
    if (["rejected", "cancelled", "draft"].includes(当前.报备状态)) return true;
    return false;
  }

  private 可跟进线索(当前: 线索记录, 上下文: 业务用户上下文): boolean {
    if (["closed", "archived"].includes(当前.状态)) return false;
    if (this.是内部管理员(上下文)) {
      if (this.是超级管理员(上下文)) return true;
      return Boolean(上下文.regionId && 当前.区域编号 === 上下文.regionId);
    }
    return Boolean(
      当前.渠道编号 &&
      上下文.partnerIds.includes(当前.渠道编号) &&
      当前.负责人编号 === 上下文.userId,
    );
  }

  private 组装详情(
    row: SQL线索行,
    跟进记录: SQL跟进行[],
    操作记录: SQL事件行[],
    关联商机记录: SQL关联商机行[],
    上下文: 业务用户上下文,
  ): 线索详情 {
    const 记录 = 转线索记录(row);
    const 是内部 = this.是内部管理员(上下文);
    const 同区域 =
      this.是超级管理员(上下文) || !上下文.regionId || row.region_id === 上下文.regionId;
    const 渠道匹配 = Boolean(row.partner_id && 上下文.partnerIds.includes(row.partner_id));
    const 本人负责 = Boolean(row.owner_user_id && row.owner_user_id === 上下文.userId);
    const 区域待认领 = Boolean(
      !row.partner_id && 上下文.regionId && row.region_id === 上下文.regionId,
    );
    const 已归属区域 = Boolean(row.region_id);
    const 可跟进 = this.可跟进线索(记录, 上下文);
    const 可转 =
      已归属区域 && 可跟进 && (是内部 ? 同区域 : 渠道匹配) && this.可转客户报备(记录, 上下文);
    const 可申请认领 =
      已归属区域 &&
      !是内部 &&
      (渠道匹配 || 区域待认领) &&
      !row.owner_user_id &&
      ["unclaimed", "rejected"].includes(row.claim_status_code || "unclaimed") &&
      可跟进基础状态(记录.状态);
    const 可撤销认领 =
      !是内部 &&
      row.claim_status_code === "pending" &&
      row.claim_requested_by_user_id === 上下文.userId;
    return {
      ...记录,
      跟进记录: 跟进记录.map((项) => ({
        id: 项.id,
        内容: 项.followup_content,
        记录人: 项.actor_name || "系统",
        记录时间: 格式化时间(项.followed_at),
      })),
      操作记录: 操作记录.map((项) => ({
        id: 项.id,
        动作: 项.event_code,
        原状态: 项.from_status_code || "",
        新状态: 项.to_status_code || "",
        原因: 项.reason || "",
        操作人: 项.actor_name || "系统",
        发生时间: 格式化时间(项.event_at),
      })),
      关联报备: row.converted_registration_id
        ? {
            id: row.converted_registration_id,
            编号: row.registration_no || row.converted_registration_id,
            状态: row.registration_status || "",
            状态名称: 状态显示(row.registration_status || ""),
            创建时间: 格式化时间(row.registration_created_at),
          }
        : null,
      关联商机: 关联商机记录.map((项) => ({
        id: 项.id,
        编号: 项.opportunity_no || 项.id,
        名称: 项.opportunity_name || 项.opportunity_no || 项.id,
        阶段: 项.stage_code,
        阶段名称: 关联商机阶段中文名称(项.stage_code, 项.raw_stage_name),
        状态: 项.status_code,
        状态名称: 状态显示(项.status_code),
        金额: Number(项.expected_amount || 0),
        创建时间: 格式化时间(项.created_at),
      })),
      可操作: {
        编辑: 是内部 && 同区域 && 可跟进,
        跟进: 可跟进,
        关闭: 是内部 && 同区域 && 可跟进,
        归档: this.是超级管理员(上下文) && 记录.状态 !== "archived",
        转报备: 可转,
        分派渠道: 已归属区域 && 是内部 && 同区域 && 可跟进基础状态(记录.状态),
        申请认领: 可申请认领,
        撤销认领: 可撤销认领,
      },
    };
  }

  private async 写入事件(
    client: PoolClient,
    参数: {
      leadId: string;
      eventCode: string;
      fromStatus?: string;
      toStatus?: string;
      actorUserId: string;
      reason: string;
      extra?: Record<string, unknown>;
    },
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO crm.lead_events (
        lead_id, event_code, from_status_code, to_status_code,
        actor_user_id, reason, extra_json
      )
      VALUES ($1::uuid, $2, $3, $4, $5::uuid, $6, $7::jsonb)
      `,
      [
        参数.leadId,
        参数.eventCode,
        参数.fromStatus || null,
        参数.toStatus || null,
        参数.actorUserId,
        参数.reason,
        JSON.stringify(参数.extra || {}),
      ],
    );
  }

  private async 写入审计(
    client: PoolClient,
    参数: {
      用户: 当前业务用户 | null;
      操作者编号: string;
      动作: string;
      对象编号: string;
      对象名称: string;
      说明: string;
      变更前?: unknown;
      变更后?: unknown;
    },
  ): Promise<void> {
    await client.query(
      `
      INSERT INTO audit.audit_logs (
        created_at, request_id, actor_user_id, actor_username, actor_name, actor_role,
        module_code, action_code, target_type, target_id, target_name,
        result_code, message, before_json, after_json, extra_json
      )
      VALUES (
        now(), $1, $2::uuid, $3, $4, $5, 'lead', $6, 'lead', $7, $8,
        'success', $9, $10::jsonb, $11::jsonb, $12::jsonb
      )
      `,
      [
        参数.用户?.requestId || `lead.${crypto.randomBytes(8).toString("hex")}`,
        参数.操作者编号,
        参数.用户?.username || "system",
        参数.用户?.displayName || "系统",
        参数.用户?.roleName || "system",
        参数.动作,
        参数.对象编号,
        参数.对象名称,
        参数.说明,
        JSON.stringify(参数.变更前 || {}),
        JSON.stringify(参数.变更后 || {}),
        JSON.stringify({ source: "lead.manual" }),
      ],
    );
  }
}

interface 解析后的线索字段 {
  线索名称: string;
  客户名称: string;
  信用代码: string;
  线索类型: string;
  来源: string;
  来源名称: string;
  区域编号: string;
  渠道编号: string;
  负责人编号: string;
  联系人: string;
  联系电话: string;
  联系邮箱: string;
  需求摘要: string;
  行业: string;
  企业规模: string;
  客户资质: string;
  省份: string;
  城市: string;
  区县: string;
  定价策略: string;
  安全需求预估: number;
  关键信号: 线索关键信号[];
  招标信息: Record<string, string>;
  价值等级: string;
}

function 解析线索字段(
  输入: Record<string, unknown>,
  required: boolean,
  允许联系人缺失 = false,
): 解析后的线索字段 {
  const 线索类型 =
    读取文本(输入, ["leadType", "type", "线索类型"], "ordinary_sales") || "ordinary_sales";
  if (!允许线索类型.has(线索类型)) {
    throw new 应用错误("V3_LEAD_TYPE_INVALID", "线索类型不正确。", 400);
  }
  const 来源 = 读取文本(输入, ["source", "线索来源"], "");
  if (!来源 || !允许线索来源.has(来源)) {
    throw new 应用错误("V3_LEAD_SOURCE_INVALID", "请选择有效的线索来源。", 400);
  }
  const 联系人 = 校验文本(
    读取文本(输入, ["contact", "联系人"]),
    "联系人",
    50,
    false,
    required && !允许联系人缺失,
  );
  const 联系电话 = 校验文本(
    读取文本(输入, ["phone", "联系电话"]),
    "联系电话",
    24,
    false,
    required && !允许联系人缺失,
  );
  if (
    联系电话 &&
    !/^(?:1\d{10}|0\d{2,3}-?\d{7,8}(?:-\d{1,6})?|400-?\d{3}-?\d{4})$/.test(联系电话)
  ) {
    throw new 应用错误(
      "V3_LEAD_PHONE_INVALID",
      "联系电话格式不正确，请填写 11 位手机号、400 电话或带区号的固定电话。",
      400,
    );
  }
  const 联系邮箱 = 校验文本(读取文本(输入, ["email", "联系邮箱"]), "联系邮箱", 254, false, false);
  if (联系邮箱 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(联系邮箱)) {
    throw new 应用错误("V3_LEAD_EMAIL_INVALID", "联系邮箱格式不正确。", 400);
  }
  const 信用代码 = String(读取文本(输入, ["creditCode", "统一社会信用代码"], ""))
    .replace(/\s+/g, "")
    .toUpperCase();
  if (信用代码 && !/^[0-9A-Z]{18}$/.test(信用代码)) {
    throw new 应用错误(
      "V3_LEAD_CREDIT_CODE_INVALID",
      "统一社会信用代码应为 18 位数字或大写字母。",
      400,
    );
  }
  const 价值等级原始值 = 读取文本(输入, ["valueLevel", "价值等级"], "unrated");
  const 价值等级别名: Record<string, string> = {
    待定: "unrated",
    unrated: "unrated",
    高: "high",
    高价值: "high",
    高价值线索: "high",
    重点机会: "high",
    重点机会线索: "high",
    high: "high",
    中: "medium",
    中价值: "medium",
    中价值线索: "medium",
    培育跟进: "medium",
    培育跟进线索: "medium",
    medium: "medium",
    低: "low",
    低价值: "low",
    低价值线索: "low",
    潜在储备: "low",
    潜在储备线索: "low",
    low: "low",
  };
  const 价值等级 = 价值等级别名[价值等级原始值] || "";
  if (!价值等级 || !允许线索价值等级.has(价值等级)) {
    throw new 应用错误("V3_LEAD_VALUE_LEVEL_INVALID", "价值等级不正确。", 400);
  }
  const 安全需求原始值 = 读取文本(输入, ["securityDemandAmount", "安全需求预估"], "");
  let 安全需求预估 = 0;
  if (安全需求原始值) {
    const 数字 = Number(安全需求原始值);
    if (!Number.isFinite(数字) || 数字 < 0 || 数字 > 1_000_000_000) {
      throw new 应用错误("V3_LEAD_SECURITY_DEMAND_INVALID", "安全需求预估必须是非负数字。", 400);
    }
    安全需求预估 = 数字;
  }
  return {
    线索名称: 校验文本(
      读取文本(输入, ["leadName", "name", "线索名称"]),
      "线索名称",
      120,
      false,
      required,
    ),
    客户名称: 校验文本(
      读取文本(输入, ["customer", "customerName", "客户名称"]),
      "客户名称",
      120,
      false,
      required,
    ),
    信用代码,
    线索类型,
    来源,
    来源名称: 线索来源名称[来源] || 来源,
    区域编号: 读取文本(输入, ["regionId", "region", "所属区域"], ""),
    渠道编号: 读取文本(输入, ["partnerId", "partnerUuid", "渠道商"], ""),
    负责人编号: 读取文本(输入, ["ownerUserId", "assignedUserId", "负责人"], ""),
    联系人,
    联系电话,
    联系邮箱,
    需求摘要: 校验文本(
      读取文本(输入, ["requirement", "summary", "需求摘要"]),
      "需求摘要",
      2000,
      true,
      required,
    ),
    行业: 校验文本(读取文本(输入, ["industry", "行业"]), "行业", 40, false, false),
    企业规模: 校验文本(
      读取文本(输入, ["enterpriseScale", "企业规模", "scale"]),
      "企业规模",
      40,
      false,
      false,
    ),
    客户资质: 校验文本(
      读取文本(输入, ["customerQualification", "客户资质", "qualification"]),
      "客户资质",
      40,
      false,
      false,
    ),
    省份: 校验文本(读取文本(输入, ["province", "省份", "省"]), "省份", 40, false, false),
    城市: 校验文本(读取文本(输入, ["city", "城市", "市"]), "城市", 40, false, false),
    区县: 校验文本(读取文本(输入, ["district", "区县", "区"]), "区县", 40, false, false),
    定价策略: 校验文本(
      读取文本(输入, ["pricingStrategy", "定价策略"]),
      "定价策略",
      100,
      false,
      false,
    ),
    安全需求预估,
    关键信号: 解析关键信号(输入.keySignals ?? 输入["关键信号"]),
    招标信息: 解析招标信息(输入.tenderInfo ?? 输入["招标信息"]),
    价值等级,
  };
}

/** 关键信号既支持数组，也支持“类型|内容|级别”的多行文本，统一收敛为结构化数组。 */
function 解析关键信号(原始值: unknown): 线索关键信号[] {
  let 列表: unknown[] = [];
  if (Array.isArray(原始值)) {
    列表 = 原始值;
  } else if (typeof 原始值 === "string" && 原始值.trim()) {
    const 文本值 = 原始值.trim();
    if (文本值.startsWith("[")) {
      try {
        const 解析值 = JSON.parse(文本值);
        列表 = Array.isArray(解析值) ? 解析值 : [];
      } catch {
        throw new 应用错误("V3_LEAD_KEY_SIGNALS_INVALID", "关键信号格式不正确。", 400);
      }
    } else {
      列表 = 文本值.split(/\r?\n/);
    }
  }
  const 结果: 线索关键信号[] = [];
  for (const 项 of 列表.slice(0, 20)) {
    let 类型 = "";
    let 内容 = "";
    let 级别 = "";
    if (typeof 项 === "string") {
      const 片段 = 项.split("|").map((值) => 值.trim());
      类型 = 片段[0] || "";
      内容 = 片段[1] || "";
      级别 = 片段[2] || "";
    } else if (项 && typeof 项 === "object") {
      const 对象 = 项 as Record<string, unknown>;
      类型 = 读取文本(对象, ["类型", "type"], "");
      内容 = 读取文本(对象, ["内容", "content"], "");
      级别 = 读取文本(对象, ["级别", "level"], "");
    }
    if (!类型 && !内容 && !级别) continue;
    结果.push({
      类型: 校验文本(类型, "关键信号类型", 50, false, false),
      内容: 校验文本(内容, "关键信号内容", 100, false, false),
      级别: 校验文本(级别, "关键信号级别", 20, false, false),
    });
  }
  return 结果;
}

/** 招标信息支持对象或 JSON 文本，字段统一为状态、标题、编号和链接。 */
function 解析招标信息(原始值: unknown): Record<string, string> {
  if (!原始值) return {};
  let 对象: Record<string, unknown> | null = null;
  if (typeof 原始值 === "string") {
    try {
      对象 = JSON.parse(原始值);
    } catch {
      // 允许“状态|标题|编号|链接”的单行写法，便于批量导入。
      const 片段 = 原始值.split("|").map((值) => 值.trim());
      对象 = {
        状态: 片段[0] || "",
        标题: 片段[1] || "",
        编号: 片段[2] || "",
        链接: 片段[3] || "",
      };
    }
  } else if (typeof 原始值 === "object") {
    对象 = 原始值 as Record<string, unknown>;
  }
  if (!对象 || Array.isArray(对象)) return {};
  const 结果: Record<string, string> = {};
  const 状态 = 读取文本(对象, ["状态", "status"], "");
  const 标题 = 读取文本(对象, ["标题", "title"], "");
  const 编号 = 读取文本(对象, ["编号", "no", "tenderNo"], "");
  const 链接 = 读取文本(对象, ["链接", "url", "link"], "");
  const 数据来源 = 读取文本(对象, ["数据来源", "source"], "");
  const 发布时间 = 读取文本(对象, ["发布时间", "publishTime"], "");
  const 开标时间 = 读取文本(对象, ["开标时间", "openTime"], "");
  const 类别 = 读取文本(对象, ["类别", "category"], "");
  if (状态) 结果.状态 = 校验文本(状态, "招标状态", 30, false, false);
  if (标题) 结果.标题 = 校验文本(标题, "招标标题", 200, false, false);
  if (编号) 结果.编号 = 校验文本(编号, "招标编号", 80, false, false);
  if (链接) 结果.链接 = 校验文本(链接, "招标链接", 500, false, false);
  if (数据来源) 结果.数据来源 = 校验文本(数据来源, "数据来源", 100, false, false);
  if (发布时间) 结果.发布时间 = 校验文本(发布时间, "发布时间", 100, false, false);
  if (开标时间) 结果.开标时间 = 校验文本(开标时间, "开标时间", 100, false, false);
  if (类别) 结果.类别 = 校验文本(类别, "类别", 100, false, false);
  return 结果;
}

function 校验文本(
  原值: string,
  字段名: string,
  最大长度: number,
  允许多行: boolean,
  必填 = true,
): string {
  const 值 = String(原值 || "").trim();
  if (!值) {
    if (必填) throw new 应用错误("V3_LEAD_FIELD_REQUIRED", `请填写${字段名}。`, 400);
    return "";
  }
  if (值.length > 最大长度) {
    throw new 应用错误("V3_LEAD_FIELD_TOO_LONG", `${字段名}不能超过 ${最大长度} 个字符。`, 400);
  }
  for (const 字符 of 值) {
    const 码点 = 字符.codePointAt(0) ?? 0;
    if (码点 === 0x7f || (码点 < 0x20 && (!允许多行 || ![0x09, 0x0a, 0x0d].includes(码点)))) {
      throw new 应用错误("V3_LEAD_FIELD_INVALID", `${字段名}包含不允许的控制字符。`, 400);
    }
  }
  if (允许多行 ? /<[A-Za-z/!][^>]*>/.test(值) : /[<>]/.test(值)) {
    throw new 应用错误("V3_LEAD_FIELD_INVALID", `${字段名}不能包含 HTML 标签或尖括号。`, 400);
  }
  return 值;
}

function 线索查询主体(): string {
  return `
    SELECT
      l.id::text AS id,
      l.lead_no,
      l.lead_name,
      l.customer_name,
      l.credit_code,
      l.lead_type_code,
      l.source_code,
      l.source_name,
      l.region_id::text AS region_id,
      r.region_name,
      l.partner_id::text AS partner_id,
      p.partner_name,
      l.owner_user_id::text AS owner_user_id,
      u.display_name AS owner_user_name,
      creator.display_name AS created_by_name,
      l.contact_name,
      l.contact_phone,
      l.contact_email,
      l.requirement_summary,
      l.industry,
      l.enterprise_scale,
      l.customer_qualification,
      l.province,
      l.city,
      l.district,
      l.pricing_strategy,
      l.security_demand_amount,
      l.key_signals_json,
      l.tender_info_json,
      l.value_level,
      l.status_code,
      l.claim_status_code,
      l.claim_requested_by_user_id::text AS claim_requested_by_user_id,
      claimant.display_name AS claim_requested_by_name,
      l.claim_requested_at,
      l.claim_approval_id::text AS claim_approval_id,
      l.claimed_at,
      l.claim_reject_reason,
      l.converted_registration_id::text AS converted_registration_id,
      l.converted_at,
      report.registration_no,
      report.status_code AS registration_status,
      report.created_at AS registration_created_at,
      l.closed_at,
      l.closed_reason,
      l.archived_at,
      l.archive_reason,
      l.created_at,
      l.updated_at,
      l.row_version,
      l.extra_json
    FROM crm.leads l
    LEFT JOIN org.regions r ON r.id = l.region_id
    LEFT JOIN channel.partners p ON p.id = l.partner_id
    LEFT JOIN iam.users u ON u.id = l.owner_user_id
    LEFT JOIN iam.users claimant ON claimant.id = l.claim_requested_by_user_id
    LEFT JOIN iam.users creator ON creator.id = l.created_by_user_id
    LEFT JOIN crm.registrations report ON report.id = l.converted_registration_id
  `;
}

function 读取关键信号集合(原始值: unknown): 线索关键信号[] {
  if (!Array.isArray(原始值)) return [];
  return 原始值
    .filter((项): 项 is Record<string, unknown> => Boolean(项 && typeof 项 === "object"))
    .map((项) => ({
      类型: 读取文本(项, ["类型", "type"], ""),
      内容: 读取文本(项, ["内容", "content"], ""),
      级别: 读取文本(项, ["级别", "level"], ""),
    }))
    .filter((项) => 项.类型 || 项.内容 || 项.级别);
}

function 读取招标信息对象(原始值: unknown): Record<string, string> {
  if (!原始值 || typeof 原始值 !== "object" || Array.isArray(原始值)) return {};
  const 对象 = 原始值 as Record<string, unknown>;
  const 结果: Record<string, string> = {};
  for (const [键, 值] of Object.entries(对象)) {
    if (typeof 值 === "string" && 值.trim()) 结果[键] = 值.trim();
  }
  return 结果;
}

function 转线索记录(row: SQL线索行): 线索记录 {
  const 状态 = row.status_code;
  return {
    id: row.id,
    编号: row.lead_no || row.id,
    标题: row.lead_name,
    客户名称: row.customer_name,
    区域编号: row.region_id || "",
    区域: row.region_name || "",
    渠道编号: row.partner_id || "",
    渠道名称: row.partner_name || "",
    负责人: row.owner_user_name || "",
    负责人编号: row.owner_user_id || "",
    线索类型: row.lead_type_code,
    线索类型名称: 线索类型名称[row.lead_type_code] || row.lead_type_code,
    来源: row.source_code,
    来源名称: row.source_name || 线索来源名称[row.source_code] || row.source_code,
    联系人: row.contact_name,
    联系电话: row.contact_phone,
    联系邮箱: row.contact_email || "",
    需求摘要: row.requirement_summary,
    行业: row.industry || "",
    企业规模: row.enterprise_scale || "",
    客户资质: row.customer_qualification || "",
    省份: row.province || "",
    城市: row.city || "",
    区县: row.district || "",
    定价策略: row.pricing_strategy || "",
    安全需求预估: Number(row.security_demand_amount || 0),
    关键信号: 读取关键信号集合(row.key_signals_json),
    招标信息: 读取招标信息对象(row.tender_info_json),
    价值等级: row.value_level || "unrated",
    价值等级名称: 线索价值等级名称[row.value_level || "unrated"] || "待定",
    状态,
    状态名称: 线索显示状态名称(状态, row.claim_status_code || "not_required"),
    认领状态: row.claim_status_code || "not_required",
    认领状态名称:
      线索认领状态名称[row.claim_status_code || "not_required"] ||
      row.claim_status_code ||
      "无需认领",
    认领申请人: row.claim_requested_by_name || "",
    认领申请人编号: row.claim_requested_by_user_id || "",
    认领申请时间: 格式化时间(row.claim_requested_at),
    认领审批编号: row.claim_approval_id || "",
    认领驳回原因: row.claim_reject_reason || "",
    报备编号: row.registration_no || "",
    报备状态: row.registration_status || "",
    报备状态名称: 状态显示(row.registration_status || ""),
    创建时间: 格式化时间(row.created_at),
    更新时间: 格式化时间(row.updated_at),
    rowVersion: Number(row.row_version || 1),
    原始数据: {
      ...(row.extra_json || {}),
      id: row.lead_no || row.id,
      uuid: row.id,
      creditCode: row.credit_code || "",
      createdByName: row.created_by_name || "",
      convertedAt: 格式化时间(row.converted_at),
      claimStatus: row.claim_status_code || "not_required",
      claimRequestedAt: 格式化时间(row.claim_requested_at),
      claimedAt: 格式化时间(row.claimed_at),
      closedAt: 格式化时间(row.closed_at),
      closedReason: row.closed_reason || "",
      archivedAt: 格式化时间(row.archived_at),
      archiveReason: row.archive_reason || "",
    },
  };
}

/** 已由渠道承接的线索统一展示为“已转合作伙伴”，转报备后仍展示报备状态。 */
export function 线索显示状态名称(状态: string, 认领状态: string): string {
  if (认领状态 === "approved" && ["pending_followup", "following", "qualified"].includes(状态)) {
    return "已转合作伙伴";
  }
  return 线索状态名称[状态] || 状态;
}

function 快照线索(记录: 线索记录): Record<string, unknown> {
  return {
    线索名称: 记录.标题,
    客户名称: 记录.客户名称,
    区域: 记录.区域,
    渠道: 记录.渠道名称,
    负责人: 记录.负责人,
    线索类型: 记录.线索类型,
    来源: 记录.来源,
    联系人: 记录.联系人,
    联系电话: 记录.联系电话,
    需求摘要: 记录.需求摘要,
    行业: 记录.行业,
    企业规模: 记录.企业规模,
    客户资质: 记录.客户资质,
    省份: 记录.省份,
    城市: 记录.城市,
    区县: 记录.区县,
    定价策略: 记录.定价策略,
    安全需求预估: 记录.安全需求预估,
    关键信号: 记录.关键信号,
    招标信息: 记录.招标信息,
    价值等级: 记录.价值等级,
    状态: 记录.状态,
    认领状态: 记录.认领状态名称,
  };
}

function 校验内部管理员(上下文: 业务用户上下文): void {
  if (
    !["superadmin", "region_manager"].includes(上下文.roleCode) &&
    !(上下文.roleCode === "admin" && 上下文.regionId)
  ) {
    throw new 应用错误(
      "V3_LEAD_PERMISSION_DENIED",
      "只有超级管理员和区域管理员可以维护线索。",
      403,
    );
  }
}

function 校验超级管理员(上下文: 业务用户上下文): void {
  if (上下文.roleCode !== "superadmin") {
    throw new 应用错误("V3_LEAD_ARCHIVE_FORBIDDEN", "只有超级管理员可以归档线索。", 403);
  }
}

function 可跟进基础状态(状态: string): boolean {
  return !["closed", "archived", "converted"].includes(状态);
}

function 读取文本(来源: Record<string, unknown>, keys: string[], fallback = ""): string {
  for (const 键 of keys) {
    const 值 = 来源[键];
    if (typeof 值 === "string" && 值.trim()) return 值.trim();
    if (typeof 值 === "number" && Number.isFinite(值)) return String(值);
  }
  return fallback;
}

function 读取布尔(来源: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const 键 of keys) {
    const 值 = 来源[键];
    if (typeof 值 === "boolean") return 值;
    if (typeof 值 === "number") return 值 !== 0;
    if (typeof 值 === "string") {
      const 文本值 = 值.trim().toLowerCase();
      if (["true", "1", "yes", "是", "开启"].includes(文本值)) return true;
      if (["false", "0", "no", "否", "关闭"].includes(文本值)) return false;
    }
  }
  return fallback;
}

function 读取报备字段(记录: 阶段9记录, 键: "编号" | "状态" | "状态名称" | "创建时间"): string {
  return String((记录 as unknown as Record<string, unknown>)[键] ?? "");
}

function 状态显示(状态: string): string {
  const 映射: Record<string, string> = {
    draft: "草稿",
    pending: "待审核",
    approved: "已通过",
    rejected: "已驳回",
    cancelled: "已取消",
    converted: "已转商机",
    active: "进行中",
    won: "已赢单",
    lost: "已输单",
  };
  return 映射[状态] || 状态 || "未关联";
}

function 格式化时间(值: string | Date | null): string {
  if (!值) return "";
  return 值 instanceof Date ? 值.toISOString() : 值;
}

class 内存线索数据服务 implements 线索数据服务 {
  private readonly businessService: 业务数据服务;
  private readonly 线索 = new Map<string, 线索详情>();

  public constructor(businessService: 业务数据服务) {
    this.businessService = businessService;
  }

  public async 查询列表(查询: 线索列表查询, 用户: 当前业务用户 | null): Promise<线索列表结果> {
    const 上下文 = await this.业务上下文(用户);
    const 列表 = [...this.线索.values()].filter((项) => {
      if (["closed", "archived"].includes(项.状态)) return false;
      if (!this.可查看(项, 上下文)) return false;
      if (查询.keyword) {
        const 关键词 = 查询.keyword.toLowerCase();
        if (
          ![项.编号, 项.标题, 项.客户名称, 项.联系人, 项.联系电话]
            .join(" ")
            .toLowerCase()
            .includes(关键词)
        )
          return false;
      }
      if (查询.status === "transferred_to_partner") {
        if (
          项.认领状态 !== "approved" ||
          !["pending_followup", "following", "qualified"].includes(项.状态)
        )
          return false;
      } else if (查询.status === "pending_followup") {
        if (项.状态 !== "pending_followup" || 项.认领状态 === "approved") return false;
      } else if (查询.status && 项.状态 !== 查询.status) return false;
      if (查询.type && 项.线索类型 !== 查询.type) return false;
      if (查询.source && 项.来源 !== 查询.source) return false;
      if (查询.regionId && 项.区域编号 !== 查询.regionId) return false;
      if (查询.industry && 项.行业 !== 查询.industry) return false;
      if (查询.scale && 项.企业规模 !== 查询.scale) return false;
      if (查询.qualification && 项.客户资质 !== 查询.qualification) return false;
      if (查询.province && !项.省份.includes(查询.province)) return false;
      if (查询.city && !项.城市.includes(查询.city)) return false;
      if (查询.district && !项.区县.includes(查询.district)) return false;
      if (查询.valueLevel && 项.价值等级 !== 查询.valueLevel) return false;
      if (查询.dispatchStatus === "pending" && 项.渠道编号) return false;
      if (查询.dispatchStatus === "assigned" && !项.渠道编号) return false;
      if (查询.dispatchStatus === "pending_claim" && (!项.渠道编号 || 项.负责人编号)) return false;
      if (查询.dispatchStatus === "claimed" && 项.认领状态 !== "approved") return false;
      return true;
    });
    // 指标与当前列表使用同一批筛选结果，保证顶部数字和页签条目一致。
    const 统计列表 = 列表;
    const page = Math.max(1, Number(查询.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(查询.pageSize) || 20));
    return {
      数据: 列表
        .slice((page - 1) * pageSize, page * pageSize)
        .map((项) => ({ ...项, 可操作: this.计算可操作(项, 上下文) })),
      分页: { 页码: page, 每页: pageSize, 总数: 列表.length },
      统计: {
        总数: 统计列表.length,
        待跟进: 统计列表.filter(
          (项) => 项.状态 === "pending_followup" && 项.认领状态 !== "approved",
        ).length,
        跟进中: 统计列表.filter((项) => 项.状态 === "following").length,
        已转合作伙伴: 统计列表.filter(
          (项) =>
            项.认领状态 === "approved" &&
            ["pending_followup", "following", "qualified"].includes(项.状态),
        ).length,
        已转报备: 统计列表.filter((项) => 项.状态 === "converted").length,
        本月新增: 统计列表.filter(
          (项) => 项.创建时间.slice(0, 7) === new Date().toISOString().slice(0, 7),
        ).length,
        高价值: 统计列表.filter((项) => 项.价值等级 === "high").length,
        中价值: 统计列表.filter((项) => 项.价值等级 === "medium").length,
        待派发: 统计列表.filter((项) => !项.渠道编号).length,
        已指派: 统计列表.filter((项) => Boolean(项.渠道编号)).length,
        已转商机: 统计列表.filter((项) => 项.关联商机.length > 0).length,
        待认领: 统计列表.filter(
          (项) => Boolean(项.渠道编号) && !项.负责人编号 && 项.认领状态 === "unclaimed",
        ).length,
        已认领: 统计列表.filter((项) => 项.认领状态 === "approved").length,
      },
    };
  }

  public async 查询详情(编号: string, 用户: 当前业务用户 | null): Promise<线索详情> {
    const 上下文 = await this.业务上下文(用户);
    const 记录 = [...this.线索.values()].find((项) => 项.id === 编号 || 项.编号 === 编号);
    if (!记录 || !this.可查看(记录, 上下文)) {
      throw new 应用错误("V3_LEAD_NOT_FOUND", "未找到线索或当前账号无权查看。", 404);
    }
    return { ...记录, 可操作: this.计算可操作(记录, 上下文) };
  }

  public async 创建线索(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    选项: {
      允许区域为空?: boolean;
      自动匹配区域?: boolean;
      允许联系人缺失?: boolean;
      导入模式?: 线索导入模式;
    } = {},
  ): Promise<线索详情> {
    const 上下文 = await this.业务上下文(用户);
    校验内部管理员(上下文);
    const 字段 = 解析线索字段(输入, true, Boolean(选项.允许联系人缺失));
    const 价值判定 = 判定新建线索价值等级(字段.来源, 选项.导入模式);
    字段.价值等级 = 价值判定.等级;
    const 区域编号 = this.规范化内存区域编号(
      字段.区域编号,
      上下文,
      Boolean(选项.允许区域为空),
      Boolean(选项.自动匹配区域),
    );
    const 编号 = `XS-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${String(this.线索.size + 1).padStart(4, "0")}`;
    const 记录: 线索详情 = {
      id: crypto.randomUUID(),
      编号,
      标题: 字段.线索名称,
      客户名称: 字段.客户名称,
      区域编号,
      区域: 区域编号,
      渠道编号: 字段.渠道编号,
      渠道名称: "",
      负责人: "",
      负责人编号: 字段.负责人编号,
      线索类型: 字段.线索类型,
      线索类型名称: 线索类型名称[字段.线索类型] || 字段.线索类型,
      来源: 字段.来源,
      来源名称: 字段.来源名称,
      联系人: 字段.联系人,
      联系电话: 字段.联系电话,
      联系邮箱: 字段.联系邮箱,
      需求摘要: 字段.需求摘要,
      行业: 字段.行业,
      企业规模: 字段.企业规模,
      客户资质: 字段.客户资质,
      省份: 字段.省份,
      城市: 字段.城市,
      区县: 字段.区县,
      定价策略: 字段.定价策略,
      安全需求预估: 字段.安全需求预估,
      关键信号: 字段.关键信号,
      招标信息: 字段.招标信息,
      价值等级: 字段.价值等级,
      价值等级名称: 线索价值等级名称[字段.价值等级] || "待定",
      状态: "pending_followup",
      状态名称: 线索显示状态名称("pending_followup", 字段.负责人编号 ? "approved" : "unclaimed"),
      认领状态: 字段.负责人编号 ? "approved" : "unclaimed",
      认领状态名称: 字段.负责人编号 ? "已认领" : "待渠道认领",
      认领申请人: "",
      认领申请人编号: "",
      认领申请时间: "",
      认领审批编号: "",
      认领驳回原因: "",
      报备编号: "",
      报备状态: "",
      报备状态名称: "",
      创建时间: new Date().toISOString(),
      更新时间: new Date().toISOString(),
      rowVersion: 1,
      原始数据: { ...字段, 区域编号, 价值等级判定依据: 价值判定.依据 },
      跟进记录: [],
      操作记录: [],
      关联报备: null,
      关联商机: [],
      可操作: {
        编辑: false,
        跟进: false,
        关闭: false,
        归档: false,
        转报备: false,
        分派渠道: false,
        申请认领: false,
        撤销认领: false,
      },
    };
    记录.可操作 = this.计算可操作(记录, 上下文);
    this.线索.set(记录.id, 记录);
    return 记录;
  }

  public async 导入线索(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    模式: 线索导入模式,
  ): Promise<线索详情> {
    return this.创建线索(输入, 用户, {
      允许区域为空: true,
      自动匹配区域: true,
      允许联系人缺失: true,
      导入模式: 模式,
    });
  }

  public async 更新线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 记录 = await this.查询详情(编号, 用户);
    const 上下文 = await this.业务上下文(用户);
    校验内部管理员(上下文);
    if (["closed", "archived"].includes(记录.状态)) {
      throw new 应用错误("V3_LEAD_STATUS_INVALID", "已关闭或已归档线索不能编辑。", 409);
    }
    const 字段 = 解析线索字段(输入, true, 记录.线索类型 === "tender");
    const 价值判定 = 判定更新线索价值等级(字段.来源, 字段.价值等级);
    字段.价值等级 = 价值判定.等级;
    const 区域编号 = this.规范化内存区域编号(字段.区域编号, 上下文, false, true);
    const 更新: 线索详情 = {
      ...记录,
      标题: 字段.线索名称,
      客户名称: 字段.客户名称,
      区域编号,
      区域: 区域编号,
      渠道编号: 字段.渠道编号,
      负责人编号: 字段.负责人编号,
      线索类型: 字段.线索类型,
      线索类型名称: 线索类型名称[字段.线索类型] || 字段.线索类型,
      来源: 字段.来源,
      来源名称: 字段.来源名称,
      联系人: 字段.联系人,
      联系电话: 字段.联系电话,
      联系邮箱: 字段.联系邮箱,
      需求摘要: 字段.需求摘要,
      行业: 字段.行业,
      企业规模: 字段.企业规模,
      客户资质: 字段.客户资质,
      省份: 字段.省份,
      城市: 字段.城市,
      区县: 字段.区县,
      定价策略: 字段.定价策略,
      安全需求预估: 字段.安全需求预估,
      关键信号: 字段.关键信号,
      招标信息: 字段.招标信息,
      价值等级: 字段.价值等级,
      价值等级名称: 线索价值等级名称[字段.价值等级] || "待定",
      认领状态: 字段.负责人编号 ? "approved" : "unclaimed",
      认领状态名称: 字段.负责人编号 ? "已认领" : "待渠道认领",
      认领申请人: "",
      认领申请人编号: "",
      认领申请时间: "",
      认领审批编号: "",
      认领驳回原因: "",
      状态名称: 线索显示状态名称(记录.状态, 字段.负责人编号 ? "approved" : "unclaimed"),
      更新时间: new Date().toISOString(),
      rowVersion: 记录.rowVersion + 1,
      原始数据: { ...记录.原始数据, ...字段, 区域编号, 价值等级判定依据: 价值判定.依据 },
    };
    更新.可操作 = this.计算可操作(更新, 上下文);
    this.线索.set(更新.id, 更新);
    return 更新;
  }

  public async 分派渠道(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.业务上下文(用户);
    校验内部管理员(上下文);
    const 当前 = await this.查询详情(编号, 用户);
    if (["closed", "archived", "converted"].includes(当前.状态)) {
      throw new 应用错误(
        "V3_LEAD_ASSIGN_STATUS_INVALID",
        "已关闭、已归档或已转报备的线索不能重新分派。",
        409,
      );
    }
    if (!当前.区域编号) {
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "请先补齐线索所属区域，再进行渠道分派。", 409);
    }
    const 渠道编号 = 读取文本(输入, ["partnerId", "partnerUuid", "渠道商", "渠道编号"], "");
    if (!渠道编号) throw new 应用错误("V3_LEAD_PARTNER_REQUIRED", "请选择要分派的渠道商。", 400);
    校验文本(读取文本(输入, ["reason", "remark", "分派原因"]), "分派原因", 500, true);
    const 负责人编号 = 读取文本(输入, ["ownerUserId", "assignedUserId", "负责人"], "");
    const 更新: 线索详情 = {
      ...当前,
      渠道编号,
      负责人编号,
      认领状态: 负责人编号 ? "approved" : "unclaimed",
      认领状态名称: 负责人编号 ? "已认领" : "待渠道认领",
      认领申请人: "",
      认领申请人编号: "",
      认领申请时间: "",
      认领审批编号: "",
      认领驳回原因: "",
      状态名称: 线索显示状态名称(当前.状态, 负责人编号 ? "approved" : "unclaimed"),
      更新时间: new Date().toISOString(),
      rowVersion: 当前.rowVersion + 1,
      原始数据: { ...当前.原始数据, partnerId: 渠道编号, ownerUserId: 负责人编号 },
    };
    this.线索.set(更新.id, 更新);
    return 更新;
  }

  public async 批量分派渠道(
    编号列表: string[],
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<{ 成功: number }> {
    const 去重编号 = [...new Set(编号列表.map((值) => String(值 || "").trim()).filter(Boolean))];
    if (!去重编号.length) {
      throw new 应用错误("V3_LEAD_BATCH_EMPTY", "请选择要派发的线索。", 400);
    }
    for (const 编号 of 去重编号) {
      await this.分派渠道(编号, 输入, 用户);
    }
    return { 成功: 去重编号.length };
  }

  public async 校验导入行(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
    _模式: 线索导入模式 = "standard",
  ): Promise<导入行校验结果> {
    try {
      const 上下文 = await this.业务上下文(用户);
      校验内部管理员(上下文);
      const 字段 = 解析线索字段(输入, true, true);
      const 区域编号 = this.规范化内存区域编号(字段.区域编号, 上下文, true, true);
      return { errors: [], 区域编号 };
    } catch (错误) {
      return {
        errors: [错误 instanceof Error ? 错误.message : "线索校验失败。"],
        区域编号: "",
      };
    }
  }

  public async 申请认领(编号: string, 用户: 当前业务用户 | null): Promise<线索详情> {
    const 上下文 = await this.业务上下文(用户);
    if (this.是超级管理员上下文(上下文) || this.是区域管理员上下文(上下文)) {
      throw new 应用错误("V3_LEAD_CLAIM_INTERNAL_FORBIDDEN", "内部账号无需申请认领线索。", 403);
    }
    const 当前 = await this.查询详情(编号, 用户);
    if (!当前.区域编号) {
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "该线索尚未归属区域，暂不能申请认领。", 409);
    }
    const 本渠道线索 = Boolean(当前.渠道编号 && 上下文.partnerIds.includes(当前.渠道编号));
    const 本区域待认领 = Boolean(
      !当前.渠道编号 && 上下文.regionId && 当前.区域编号 === 上下文.regionId,
    );
    if (!本渠道线索 && !本区域待认领) {
      throw new 应用错误(
        "V3_LEAD_CLAIM_SCOPE_FORBIDDEN",
        "只能认领本渠道商名下或本区域尚未分派的线索。",
        403,
      );
    }
    if (当前.负责人编号 && 当前.负责人编号 !== 上下文.userId) {
      throw new 应用错误("V3_LEAD_CLAIM_OWNER_EXISTS", "该线索已有负责人，不能重复认领。", 409);
    }
    if (当前.负责人编号 === 上下文.userId) return 当前;
    if (当前.认领状态 === "pending") {
      throw new 应用错误("V3_LEAD_CLAIM_ALREADY_PENDING", "该线索已有待区管审批的认领申请。", 409);
    }
    if (!可跟进基础状态(当前.状态)) {
      throw new 应用错误("V3_LEAD_CLAIM_STATUS_INVALID", "当前线索状态不能认领。", 409);
    }
    const 认领渠道编号 = 当前.渠道编号 || 上下文.partnerIds[0] || "";
    const 更新: 线索详情 = {
      ...当前,
      渠道编号: 认领渠道编号,
      渠道名称: 当前.渠道名称 || 上下文.partnerName,
      认领状态: "pending",
      认领状态名称: "待区管审批",
      认领申请人: 上下文.displayName || 上下文.username || "渠道员工",
      认领申请人编号: 上下文.userId,
      认领申请时间: new Date().toISOString(),
      认领审批编号: "",
      认领驳回原因: "",
      更新时间: new Date().toISOString(),
      rowVersion: 当前.rowVersion + 1,
      原始数据: { ...当前.原始数据, claimedFromUnassigned: !当前.渠道编号 },
    };
    this.线索.set(更新.id, 更新);
    return 更新;
  }

  public async 撤销认领(编号: string, 用户: 当前业务用户 | null): Promise<线索详情> {
    const 当前 = await this.查询详情(编号, 用户);
    const 上下文 = await this.业务上下文(用户);
    if (当前.认领状态 !== "pending" || 当前.认领申请人编号 !== 上下文.userId) {
      throw new 应用错误("V3_LEAD_CLAIM_CANCEL_FORBIDDEN", "只能撤销本人待审批的认领申请。", 403);
    }
    const 更新: 线索详情 = {
      ...当前,
      ...(当前.原始数据.claimedFromUnassigned ? { 渠道编号: "", 渠道名称: "" } : {}),
      认领状态: "unclaimed",
      认领状态名称: "待渠道认领",
      认领申请人: "",
      认领申请人编号: "",
      认领申请时间: "",
      认领审批编号: "",
      认领驳回原因: "",
      更新时间: new Date().toISOString(),
      rowVersion: 当前.rowVersion + 1,
    };
    this.线索.set(更新.id, 更新);
    return 更新;
  }

  public async 新增跟进(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 记录 = await this.查询详情(编号, 用户);
    if (["closed", "archived"].includes(记录.状态)) {
      throw new 应用错误("V3_LEAD_STATUS_INVALID", "已关闭或已归档线索不能新增跟进。", 409);
    }
    const 上下文 = await this.业务上下文(用户);
    if (!this.可跟进记录(记录, 上下文)) {
      throw new 应用错误(
        "V3_LEAD_FOLLOWUP_FORBIDDEN",
        "该线索由渠道承接但尚未完成个人认领，请先申请认领并由区管审批。",
        403,
      );
    }
    const 内容 = 校验文本(
      读取文本(输入, ["content", "followupContent", "跟进内容"]),
      "跟进内容",
      2000,
      true,
    );
    const 更新: 线索详情 = {
      ...记录,
      状态: 记录.状态 === "pending_followup" ? "following" : 记录.状态,
      状态名称:
        记录.状态 === "pending_followup" ? 线索状态名称.following || "跟进中" : 记录.状态名称,
      更新时间: new Date().toISOString(),
      跟进记录: [
        {
          id: crypto.randomUUID(),
          内容,
          记录人: 用户?.displayName || "系统",
          记录时间: new Date().toISOString(),
        },
        ...记录.跟进记录,
      ],
    };
    this.线索.set(更新.id, 更新);
    return 更新;
  }

  public async 关闭线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    return this.变更状态(编号, "closed", 输入, 用户);
  }

  public async 归档线索(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.业务上下文(用户);
    校验超级管理员(上下文);
    return this.变更状态(编号, "archived", 输入, 用户);
  }

  public async 转客户报备(
    编号: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<{ 线索: 线索详情; 报备: 线索关联报备 }> {
    const 当前 = await this.查询详情(编号, 用户);
    const 上下文 = await this.业务上下文(用户);
    if (!this.可跟进记录(当前, 上下文)) {
      throw new 应用错误(
        "V3_LEAD_CONVERT_CLAIM_REQUIRED",
        "该线索由渠道承接但尚未完成个人认领，请先申请认领并由区管审批。",
        403,
      );
    }
    if (!当前.区域编号) {
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "请先补齐线索所属区域，再转客户报备。", 409);
    }
    if (!this.可转客户报备(当前)) {
      throw new 应用错误(
        "V3_LEAD_REGISTRATION_ALREADY_ACTIVE",
        "该线索已有关联客户报备，不能重复提交。",
        409,
      );
    }
    const 内部管理员 = this.是超级管理员上下文(上下文) || this.是区域管理员上下文(上下文);
    const 渠道编号 = 内部管理员
      ? 读取文本(输入, ["partnerId", "partnerUuid", "渠道商", "渠道编号"], 当前.渠道编号)
      : 当前.渠道编号;
    const 负责人编号 = 内部管理员
      ? 读取文本(输入, ["ownerUserId", "assignedUserId", "负责人"], 当前.负责人编号)
      : 当前.负责人编号;
    if (内部管理员 && !渠道编号) {
      throw new 应用错误("V3_LEAD_PARTNER_REQUIRED", "请选择客户报备归属渠道商后再提交。", 400);
    }
    const 同时报备商机 = 读取布尔(输入, ["hasOpportunity", "同时报备商机"], true);
    const 项目名称 = 读取文本(输入, ["projectName", "project", "项目名称"], 当前.标题);
    const 端点范围 = 读取文本(输入, ["endpointRange", "预计端点范围", "预计端点数量"], "");
    const 区管销售编号 = 读取文本(
      输入,
      ["assignedRegionManagerUserId", "区管销售", "regionManagerUserId"],
      "",
    );
    const 报备输入 = {
      customer: 当前.客户名称,
      contact: 当前.联系人,
      phone: 当前.联系电话,
      ...(当前.联系邮箱 ? { email: 当前.联系邮箱 } : {}),
      ...(当前.行业 ? { industry: 当前.行业 } : {}),
      ...(当前.企业规模 ? { enterpriseScale: 当前.企业规模 } : {}),
      ...(当前.客户资质 ? { customerQualification: 当前.客户资质 } : {}),
      ...(当前.省份 ? { province: 当前.省份 } : {}),
      ...(当前.城市 ? { city: 当前.城市 } : {}),
      ...(当前.区县 ? { district: 当前.区县 } : {}),
      ...(当前.省份 || 当前.城市 || 当前.区县
        ? { address: [当前.省份, 当前.城市, 当前.区县].filter(Boolean).join("") }
        : {}),
      source: 当前.来源名称,
      notes: 当前.需求摘要,
      region: 当前.区域编号,
      ...(渠道编号 ? { partnerId: 渠道编号 } : {}),
      ...(负责人编号 ? { ownerUserId: 负责人编号 } : {}),
      leadId: 当前.id,
      leadNo: 当前.编号,
      leadName: 当前.标题,
      leadTypeCode: 当前.线索类型,
      leadSourceCode: 当前.来源,
      fromLead: true,
      hasOpportunity: 同时报备商机,
      ...(同时报备商机
        ? {
            projectName: 项目名称,
            endpointRange: 端点范围,
            assignedRegionManagerUserId: 区管销售编号,
            ...(读取文本(输入, ["estimatedAmt", "amount", "预计金额"])
              ? { estimatedAmt: 读取文本(输入, ["estimatedAmt", "amount", "预计金额"]) }
              : {}),
            ...(读取文本(输入, ["signDate", "expectedClose", "预计签约日期"])
              ? { signDate: 读取文本(输入, ["signDate", "expectedClose", "预计签约日期"]) }
              : {}),
            ...(读取文本(输入, ["projectNotes", "项目备注"])
              ? { projectNotes: 读取文本(输入, ["projectNotes", "项目备注"]) }
              : {}),
            ...(读取文本(输入, ["protectDays", "保护期天数"])
              ? { protectDays: 读取文本(输入, ["protectDays", "保护期天数"]) }
              : {}),
          }
        : {}),
      ...(读取文本(输入, ["remark", "notes", "报备说明"])
        ? { remark: 读取文本(输入, ["remark", "notes", "报备说明"]) }
        : {}),
    };
    const 报备记录 =
      当前.关联报备 && ["rejected", "cancelled", "draft"].includes(当前.报备状态)
        ? await this.businessService.更新报备(
            当前.关联报备.id,
            { ...报备输入, status: "pending" },
            用户,
          )
        : await this.businessService.创建报备(报备输入, 用户);
    const 报备编号 = 读取报备字段(报备记录, "编号") || 报备记录.id;
    const 报备状态 = 读取报备字段(报备记录, "状态") || "pending";
    const 报备: 线索关联报备 = {
      id: 报备记录.id,
      编号: 报备编号,
      状态: 报备状态,
      状态名称: 读取报备字段(报备记录, "状态名称") || 状态显示(报备状态),
      创建时间: 读取报备字段(报备记录, "创建时间"),
    };
    const 更新: 线索详情 = {
      ...当前,
      渠道编号,
      负责人编号,
      状态: "converted",
      状态名称: 线索状态名称.converted || "已转客户报备",
      认领状态: 负责人编号 ? "approved" : "unclaimed",
      认领状态名称: 负责人编号 ? "已认领" : "待渠道认领",
      认领申请人: "",
      认领申请人编号: "",
      认领申请时间: "",
      认领审批编号: "",
      认领驳回原因: "",
      报备编号,
      报备状态,
      报备状态名称: 报备.状态名称,
      关联报备: 报备,
      更新时间: new Date().toISOString(),
    };
    this.线索.set(更新.id, 更新);
    return { 线索: 更新, 报备 };
  }

  private async 变更状态(
    编号: string,
    状态: "closed" | "archived",
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<线索详情> {
    const 上下文 = await this.业务上下文(用户);
    校验内部管理员(上下文);
    const 当前 = await this.查询详情(编号, 用户);
    const 原因 = 校验文本(
      读取文本(输入, [
        "reason",
        状态 === "closed" ? "closeReason" : "archiveReason",
        状态 === "closed" ? "关闭原因" : "归档原因",
      ]),
      状态 === "closed" ? "关闭原因" : "归档原因",
      500,
      true,
    );
    const 更新: 线索详情 = {
      ...当前,
      状态,
      状态名称: 线索状态名称[状态] || 状态,
      更新时间: new Date().toISOString(),
      原始数据: { ...当前.原始数据, reason: 原因 },
    };
    this.线索.set(更新.id, 更新);
    return 更新;
  }

  /**
   * 内存服务无法查询真实区域目录，只承认区域编号和当前账号区域名称。
   * 其余地区文本按本次业务口径归一为空，由超级管理员后续补齐。
   */
  private 规范化内存区域编号(
    原始值: string,
    上下文: 业务用户上下文,
    允许为空: boolean,
    自动匹配区域: boolean,
  ): string {
    const 文本 = String(原始值 || "").trim();
    if (!文本) {
      if (允许为空 && this.是超级管理员上下文(上下文)) return "";
      if (允许为空) {
        throw new 应用错误("V3_LEAD_REGION_REQUIRED", "区域管理员不能导入待补区域线索。", 403);
      }
      throw new 应用错误("V3_LEAD_REGION_REQUIRED", "请选择线索所属区域。", 400);
    }
    let 区域编号 = "";
    if (上下文.regionId && (文本 === 上下文.regionId || 文本 === 上下文.regionName)) {
      区域编号 = 上下文.regionId;
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(文本)) {
      区域编号 = 文本;
    } else if (自动匹配区域 && 允许为空 && this.是超级管理员上下文(上下文)) {
      return "";
    }
    if (!区域编号) {
      if (允许为空) {
        throw new 应用错误("V3_LEAD_REGION_REQUIRED", "区域管理员不能导入待补区域线索。", 403);
      }
      throw new 应用错误("V3_LEAD_REGION_NOT_FOUND", "所选区域不存在或已停用。", 400);
    }
    if (this.是区域管理员上下文(上下文) && 上下文.regionId && 区域编号 !== 上下文.regionId) {
      throw new 应用错误("V3_LEAD_REGION_FORBIDDEN", "区域管理员只能维护本区域线索。", 403);
    }
    return 区域编号;
  }

  private 计算可操作(记录: 线索详情, 上下文: 业务用户上下文): 线索详情["可操作"] {
    const 内部 = this.是超级管理员上下文(上下文) || this.是区域管理员上下文(上下文);
    const 同区域 =
      this.是超级管理员上下文(上下文) || !上下文.regionId || 记录.区域编号 === 上下文.regionId;
    const 渠道匹配 = Boolean(记录.渠道编号 && 上下文.partnerIds.includes(记录.渠道编号));
    const 区域待认领 = Boolean(
      !记录.渠道编号 && 上下文.regionId && 记录.区域编号 === 上下文.regionId,
    );
    const 已归属区域 = Boolean(记录.区域编号);
    const 可跟进 = this.可跟进记录(记录, 上下文);
    const 基础可操作 = 可跟进基础状态(记录.状态);
    return {
      编辑: 内部 && 同区域 && 可跟进,
      跟进: 可跟进,
      关闭: 内部 && 同区域 && 可跟进,
      归档: this.是超级管理员上下文(上下文) && 记录.状态 !== "archived",
      转报备: 已归属区域 && 可跟进 && (内部 ? 同区域 : 渠道匹配) && this.可转客户报备(记录),
      分派渠道: 已归属区域 && 内部 && 同区域 && 基础可操作,
      申请认领:
        已归属区域 &&
        !内部 &&
        (渠道匹配 || 区域待认领) &&
        !记录.负责人编号 &&
        ["unclaimed", "rejected"].includes(记录.认领状态) &&
        基础可操作,
      撤销认领: !内部 && 记录.认领状态 === "pending" && 记录.认领申请人编号 === 上下文.userId,
    };
  }

  private 可转客户报备(记录: 线索详情): boolean {
    if (!记录.区域编号) return false;
    if (!记录.关联报备) return true;
    return ["rejected", "cancelled", "draft"].includes(记录.报备状态);
  }

  private 可查看(记录: 线索详情, 上下文: 业务用户上下文): boolean {
    if (this.是超级管理员上下文(上下文)) return true;
    if (this.是区域管理员上下文(上下文))
      return Boolean(上下文.regionId && 记录.区域编号 === 上下文.regionId);
    if (上下文.partnerIds.includes(记录.渠道编号)) return true;
    if (
      !记录.渠道编号 &&
      上下文.partnerIds.length &&
      上下文.regionId &&
      记录.区域编号 === 上下文.regionId &&
      ["pending_followup", "following"].includes(记录.状态)
    )
      return true;
    return 记录.负责人编号 === 上下文.userId;
  }

  private 可跟进记录(记录: 线索详情, 上下文: 业务用户上下文): boolean {
    if (["closed", "archived"].includes(记录.状态)) return false;
    if (this.是超级管理员上下文(上下文)) return true;
    if (this.是区域管理员上下文(上下文)) {
      return Boolean(上下文.regionId && 记录.区域编号 === 上下文.regionId);
    }
    return Boolean(
      记录.渠道编号 &&
      上下文.partnerIds.includes(记录.渠道编号) &&
      记录.负责人编号 === 上下文.userId,
    );
  }

  private 是超级管理员上下文(上下文: 业务用户上下文): boolean {
    return 上下文.roleCode === "superadmin";
  }

  private 是区域管理员上下文(上下文: 业务用户上下文): boolean {
    return (
      上下文.roleCode === "region_manager" ||
      (上下文.roleCode === "admin" && Boolean(上下文.regionId))
    );
  }

  private async 业务上下文(用户: 当前业务用户 | null): Promise<业务用户上下文> {
    const 上下文 = await this.businessService.读取当前用户上下文(用户);
    if (!上下文) throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再维护线索。", 401);
    return 上下文;
  }
}
