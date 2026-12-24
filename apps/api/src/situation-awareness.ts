import { 应用错误 } from "@lianruan/shared";
import { Pool } from "pg";

import type { 业务数据服务, 业务用户上下文, 当前业务用户 } from "./business-store.js";
import { 有效商机条件 } from "./opportunity-stage.js";
import {
  归类渠道状态,
  服务区域SQL,
  标准省份全称,
  确定渠道省份,
  解析主要服务城市,
  解析区域省份规则,
  读取省份简称,
  type 阶段代码,
} from "./regional-overview.js";

export interface 态势感知范围 {
  type: "national" | "region";
  name: string;
  provinceCount: number;
  regionCount: number;
}

export interface 态势感知指标 {
  annualTargetCompletionRate: number | null;
  targetCoverageRate: number;
  opportunityCount: number;
  opportunityAmount: number;
  confirmedOrderAmount: number;
  confirmedOrderCount: number;
  annualConfirmedOrderAmount: number;
  /** 兼容字段：原态势感知的本月确认订单金额。 */
  monthConfirmedOrderAmount: number;
  /** 兼容字段：原态势感知的进行中商机数。 */
  activeOpportunityCount: number;
  /** 兼容字段：原态势感知的进行中商机金额。 */
  activeOpportunityAmount: number;
  activePartnerCount: number;
  partnerCount: number;
  todayNewOpportunityCount: number;
  todayNewOrderCount: number;
}

export interface 未归属渠道 {
  id: string;
  name: string;
  code: string;
  region: string;
  city: string;
  reason: string;
}

export interface 未归属对账摘要 {
  unassignedChannelCount: number;
  unassignedOpportunityCount: number;
  unassignedOpportunityAmount: number;
  unassignedAnnualConfirmedOrderAmount: number;
  unassignedChannels: 未归属渠道[];
}

export interface 总部信息 {
  name: string;
  province: string;
  city: string;
}

export interface 覆盖省份 {
  name: string;
  shortName: string;
  registered: boolean;
  effective: boolean;
  channelCount: number;
  activeChannelCount: number;
  opportunityCount: number;
  opportunityAmount: number;
  annualConfirmedOrderAmount: number;
}

export interface 区域摘要 {
  name: string;
  bigRegion: string;
  provinces: string[];
  channelCount: number;
  activeChannelCount: number;
  opportunityCount: number;
  opportunityAmount: number;
  annualConfirmedOrderAmount: number;
  stages: Record<阶段代码, number>;
}

export interface 趋势点 {
  date: string;
  confirmedOrderAmount: number;
  orderCount: number;
  opportunityAmount: number;
  leadCount: number;
  registrationCount: number;
  opportunityCount: number;
}

export type 趋势范围类型 = "national" | "bigRegion" | "province" | "region";

export interface 业务趋势点 {
  month: string;
  customerCount: number;
  opportunityCount: number;
  opportunityAmount: number;
  orderCount: number;
  confirmedOrderAmount: number;
}

export interface 业务趋势汇总 {
  customerCount: number;
  opportunityCount: number;
  opportunityAmount: number;
  orderCount: number;
  confirmedOrderAmount: number;
  peakMonth: string;
}

export interface 业务趋势结果 {
  scope: { type: 趋势范围类型; name: string };
  startMonth: string;
  endMonth: string;
  dataAsOf: string;
  points: 业务趋势点[];
  summary: 业务趋势汇总;
}

export interface 业务趋势查询参数 {
  startMonth?: string;
  endMonth?: string;
  scopeType?: 趋势范围类型;
  scopeName?: string;
}

export interface 排行项 {
  rank: number;
  partnerId: string;
  partnerName: string;
  region: string;
  annualConfirmedOrderAmount: number;
}

export interface 态势快照 {
  scope: 态势感知范围;
  headquarters: 总部信息;
  generatedAt: string;
  dataAsOf: string;
  metrics: 态势感知指标;
  coverage: { provinces: 覆盖省份[]; unassignedChannelCount: number };
  reconciliation: 未归属对账摘要;
  regions: 区域摘要[];
  stages: Array<{ code: 阶段代码; name: string; count: number }>;
  trend: 趋势点[];
  ranking: 排行项[];
}

export interface 实时事件 {
  eventId: string;
  eventType:
    | "lead.created"
    | "registration.status_changed"
    | "opportunity.stage_changed"
    | "quote.status_changed"
    | "order.status_changed";
  objectType: string;
  objectId: string;
  objectNo: string;
  objectName: string;
  region: string;
  partnerName: string;
  amount: number | null;
  status: string;
  occurredAt: string;
}

export interface 事件游标 {
  occurredAt: string;
  eventId: string;
}

export interface 事件结果 {
  items: 实时事件[];
  nextCursor: string | null;
  hasMore: boolean;
  dataAsOf: string;
}

export interface 下钻渠道 {
  id: string;
  name: string;
  city: string;
  region: string;
  level: "primary" | "secondary" | "unclassified";
  status: string;
  statusName: string;
  opportunityCount: number;
  opportunityAmount: number;
  annualConfirmedOrderAmount: number;
}

export interface 网络渠道节点 {
  id: string;
  name: string;
  level: "primary" | "secondary" | "unclassified";
  province: string;
  city: string;
  region: string;
  status: string;
  statusName: string;
  parentId: string;
  parentName: string;
  childCount: number;
  opportunityCount: number;
  opportunityAmount: number;
  annualConfirmedOrderAmount: number;
}

export type 下钻口径 =
  | "effective"
  | "registered"
  | "opportunityCount"
  | "opportunityAmount"
  | "annualConfirmedOrderAmount";

export interface 下钻结果 {
  level: "province" | "region";
  name: string;
  metric: 下钻口径;
  summary: {
    channelCount: number;
    activeChannelCount: number;
    registered: boolean;
    effective: boolean;
    opportunityCount: number;
    opportunityAmount: number;
    annualConfirmedOrderAmount: number;
    primaryChannelCount: number;
    secondaryChannelCount: number;
    unclassifiedChannelCount: number;
  };
  regions: 区域摘要[];
  partners: {
    items: 下钻渠道[];
    total: number;
    page: number;
    pageSize: number;
  };
  network: {
    headquarters: 总部信息;
    nodes: 网络渠道节点[];
  };
}

export interface 态势感知服务 {
  读取快照(用户: 当前业务用户 | null): Promise<态势快照>;
  读取趋势(用户: 当前业务用户 | null, 参数?: 业务趋势查询参数): Promise<业务趋势结果>;
  读取事件(用户: 当前业务用户 | null, 参数: { cursor?: string; limit?: number }): Promise<事件结果>;
  读取下钻(
    用户: 当前业务用户 | null,
    参数: {
      level: "province" | "region";
      name: string;
      page: number;
      pageSize: number;
      metric?: 下钻口径;
    },
  ): Promise<下钻结果>;
  close(): Promise<void>;
}

interface 范围条件 {
  sql: string;
  params: unknown[];
}

interface 事件查询行 {
  event_id: string;
  object_id: string;
  object_no: string;
  object_name: string;
  region: string | null;
  partner_name: string | null;
  amount: string | number | null;
  status: string;
  occurred_at: Date | string;
}

interface 趋势月份区间 {
  startMonth: string;
  endMonth: string;
  endNextMonth: string;
}

interface 趋势渠道行 {
  id: string;
  region: string;
  big_region_name: string;
  city: string;
  service_area: string;
}

interface 趋势范围解析结果 {
  type: 趋势范围类型;
  name: string;
  partnerIds: string[] | null;
}

interface 商机聚合 {
  count: number;
  amount: number;
  activeCount: number;
  activeAmount: number;
  provinces: Map<string, { count: number; amount: number }>;
  regions: Map<string, { count: number; amount: number }>;
}

interface 订单聚合 {
  count: number;
  amount: number;
  provinces: Map<string, number>;
  regions: Map<string, number>;
}

const 快照缓存毫秒 = 30_000;
const 最大事件条数 = 100;
const 默认总部信息: 总部信息 = { name: "联软总部", province: "广东省", city: "深圳市" };
const 态势标准大区 = ["大东区", "大南区", "大北区", "大西区"] as const;
export function 创建态势感知服务(参数: {
  databaseUrl: string;
  businessService: 业务数据服务;
}): 态势感知服务 {
  return new PostgreSQL态势感知服务(参数.databaseUrl, 参数.businessService);
}

class PostgreSQL态势感知服务 implements 态势感知服务 {
  private readonly pool: Pool;
  private readonly 快照缓存 = new Map<string, { value: 态势快照; expiresAt: number }>();
  private readonly 进行中快照 = new Map<string, Promise<态势快照>>();

  public constructor(
    databaseUrl: string,
    private readonly businessService: 业务数据服务,
  ) {
    this.pool = new Pool({ connectionString: databaseUrl, max: 4 });
  }

  public async 读取快照(用户: 当前业务用户 | null): Promise<态势快照> {
    const 上下文 = await this.读取上下文(用户);
    const 缓存键 = 创建缓存键(上下文);
    const 缓存 = this.快照缓存.get(缓存键);
    if (缓存 && 缓存.expiresAt > Date.now()) return 缓存.value;
    const 进行中 = this.进行中快照.get(缓存键);
    if (进行中) return 进行中;

    const 请求 = this.计算快照(上下文, 用户)
      .then((value) => {
        this.快照缓存.set(缓存键, { value, expiresAt: Date.now() + 快照缓存毫秒 });
        return value;
      })
      .finally(() => {
        this.进行中快照.delete(缓存键);
      });
    this.进行中快照.set(缓存键, 请求);
    return 请求;
  }

  public async 读取趋势(
    用户: 当前业务用户 | null,
    参数: 业务趋势查询参数 = {},
  ): Promise<业务趋势结果> {
    const 上下文 = await this.读取上下文(用户);
    const 月份 = 解析趋势月份区间(参数.startMonth, 参数.endMonth);
    if (!参数.scopeType && 参数.scopeName?.trim()) {
      throw new 应用错误("V3_SITUATION_TREND_INVALID", "缺少趋势区域层级。", 400);
    }
    const 范围 = await this.解析趋势范围(上下文, 参数.scopeType, 参数.scopeName);
    return this.查询业务趋势(月份, 范围);
  }

  public async 读取事件(
    用户: 当前业务用户 | null,
    参数: { cursor?: string; limit?: number },
  ): Promise<事件结果> {
    const 上下文 = await this.读取上下文(用户);
    const 游标 = 解析事件游标(参数.cursor);
    const 限制 = Math.min(Math.max(参数.limit || 50, 1), 最大事件条数);
    const 事件 = await this.查询事件(上下文, 游标, 限制);
    事件.sort((左, 右) =>
      游标
        ? 比较时间升序(左.occurredAt, 右.occurredAt) || 左.eventId.localeCompare(右.eventId)
        : 比较时间降序(左.occurredAt, 右.occurredAt) || 右.eventId.localeCompare(左.eventId),
    );
    const 截取 = 事件.slice(0, 限制);
    const 最新 = 游标
      ? 截取.at(-1)
      : [...事件].sort(
          (左, 右) =>
            比较时间降序(左.occurredAt, 右.occurredAt) || 右.eventId.localeCompare(左.eventId),
        )[0];
    return {
      items: 截取,
      nextCursor: 最新 ? 创建事件游标(最新.occurredAt, 最新.eventId) : 参数.cursor || null,
      hasMore: 事件.length > 限制,
      dataAsOf: new Date().toISOString(),
    };
  }

  public async 读取下钻(
    用户: 当前业务用户 | null,
    参数: {
      level: "province" | "region";
      name: string;
      page: number;
      pageSize: number;
      metric?: 下钻口径;
    },
  ): Promise<下钻结果> {
    const 上下文 = await this.读取上下文(用户);
    const 快照 = await this.读取快照(用户);
    const 页码 = Math.max(1, 参数.page);
    const 每页 = Math.min(Math.max(1, 参数.pageSize), 100);
    const 口径 = 参数.metric || "effective";
    if (参数.level === "province") {
      const 省份 = 快照.coverage.provinces.find((项) => 项.name === 参数.name);
      if (!省份)
        throw new 应用错误("V3_SITUATION_DRILLDOWN_INVALID", "省份不在当前账号范围内。", 403);
      const 渠道 = await this.查询下钻渠道(上下文, [], 页码, 每页, 口径, 省份.name);
      const 涉及区域名称 = new Set(渠道.nodes.map((节点) => 节点.region).filter(Boolean));
      const 区域 = 快照.regions.filter((项) => 涉及区域名称.has(项.name));
      const 层级数量 = 统计网络层级数量(渠道.nodes);
      return {
        level: "province",
        name: 省份.name,
        metric: 口径,
        summary: {
          channelCount: 省份.channelCount,
          activeChannelCount: 省份.activeChannelCount,
          registered: 省份.registered,
          effective: 省份.effective,
          opportunityCount: 省份.opportunityCount,
          opportunityAmount: 省份.opportunityAmount,
          annualConfirmedOrderAmount: 省份.annualConfirmedOrderAmount,
          ...层级数量,
        },
        regions: 区域,
        partners: 渠道.partners,
        network: { headquarters: 默认总部信息, nodes: 渠道.nodes },
      };
    }

    const 大区区域 = 快照.regions.filter((项) => 项.bigRegion === 参数.name);
    const 区域 = 大区区域.length ? null : 快照.regions.find((项) => 项.name === 参数.name);
    const 区域列表 = 大区区域.length ? 大区区域 : 区域 ? [区域] : [];
    if (!区域列表.length)
      throw new 应用错误("V3_SITUATION_DRILLDOWN_INVALID", "区域不在当前账号范围内。", 403);
    const 渠道 = await this.查询下钻渠道(
      上下文,
      区域列表.map((项) => 项.name),
      页码,
      每页,
      口径,
    );
    const 层级数量 = 统计网络层级数量(渠道.nodes);
    const 渠道总数 = 区域列表.reduce((合计, 项) => 合计 + 项.channelCount, 0);
    const 合作中渠道 = 区域列表.reduce((合计, 项) => 合计 + 项.activeChannelCount, 0);
    return {
      level: "region",
      name: 参数.name,
      metric: 口径,
      summary: {
        channelCount: 渠道总数,
        activeChannelCount: 合作中渠道,
        registered: 渠道总数 > 0,
        effective: 合作中渠道 > 0,
        opportunityCount: 区域列表.reduce((合计, 项) => 合计 + 项.opportunityCount, 0),
        opportunityAmount: 区域列表.reduce((合计, 项) => 合计 + 项.opportunityAmount, 0),
        annualConfirmedOrderAmount: 区域列表.reduce(
          (合计, 项) => 合计 + 项.annualConfirmedOrderAmount,
          0,
        ),
        ...层级数量,
      },
      regions: 区域列表,
      partners: 渠道.partners,
      network: { headquarters: 默认总部信息, nodes: 渠道.nodes },
    };
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }

  private async 读取上下文(用户: 当前业务用户 | null): Promise<业务用户上下文> {
    if (!用户) throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再访问态势感知。", 401);
    const 上下文 = await this.businessService.读取当前用户上下文(用户);
    if (!上下文 || (上下文.roleCode !== "superadmin" && 上下文.roleCode !== "region_manager")) {
      throw new 应用错误("V3_SITUATION_FORBIDDEN", "当前账号无权访问态势感知。", 403);
    }
    return 上下文;
  }

  private async 计算快照(上下文: 业务用户上下文, 用户: 当前业务用户 | null): Promise<态势快照> {
    const 区域总览 = await this.businessService.读取区域经营总览(用户);
    const [目标, 今日, 商机, 年度订单, 累计订单, 渠道覆盖] = await Promise.all([
      this.查询年度目标(上下文),
      this.查询今日新增(上下文),
      this.查询商机聚合(上下文),
      this.查询年度订单聚合(上下文),
      this.查询累计订单聚合(上下文),
      this.查询渠道覆盖(上下文),
    ]);
    const [趋势, 排行] = await Promise.all([this.查询趋势(上下文), this.查询排行(上下文)]);
    const 目标完成率 = 目标.targetAmount > 0 ? 目标.confirmedOrderAmount / 目标.targetAmount : null;
    const 省份名称集合 = new Set<string>(区域总览.省份.map((省份) => 省份.名称));
    for (const 省份名称 of 渠道覆盖.省份覆盖.keys()) 省份名称集合.add(省份名称);
    if (上下文.roleCode === "superadmin") {
      for (const 省份 of 标准省份全称) 省份名称集合.add(省份);
    }
    const 省份排序 = (名称: string): number => {
      const 索引 = 标准省份全称.indexOf(名称 as (typeof 标准省份全称)[number]);
      return 索引 === -1 ? 标准省份全称.length : 索引;
    };
    const 省份覆盖率 = [...省份名称集合]
      .map((名称) => {
        const 覆盖 = 渠道覆盖.省份覆盖.get(名称) || {
          channelCount: 0,
          activeChannelCount: 0,
        };
        return {
          name: 名称,
          shortName: 读取省份简称(名称),
          registered: 覆盖.channelCount > 0,
          effective: 覆盖.activeChannelCount > 0,
          channelCount: 覆盖.channelCount,
          activeChannelCount: 覆盖.activeChannelCount,
          opportunityCount: 商机.provinces.get(名称)?.count || 0,
          opportunityAmount: 商机.provinces.get(名称)?.amount || 0,
          annualConfirmedOrderAmount: 年度订单.provinces.get(名称) || 0,
        };
      })
      .sort((左, 右) => 省份排序(左.name) - 省份排序(右.name));
    const 合作中渠道 = 区域总览.汇总.合作中渠道;
    const 渠道总数 = 区域总览.汇总.渠道总数;
    const 目标覆盖率 = 渠道总数 > 0 ? 目标.targetCount / 渠道总数 : 0;
    const 省份商机数 = 省份覆盖率.reduce((合计, 省份) => 合计 + 省份.opportunityCount, 0);
    const 省份商机金额 = 省份覆盖率.reduce((合计, 省份) => 合计 + 省份.opportunityAmount, 0);
    const 省份年度订单金额 = 省份覆盖率.reduce(
      (合计, 省份) => 合计 + 省份.annualConfirmedOrderAmount,
      0,
    );
    const 未归属对账: 未归属对账摘要 = {
      unassignedChannelCount: 渠道覆盖.未归属渠道.length,
      unassignedOpportunityCount: Math.max(0, 商机.count - 省份商机数),
      unassignedOpportunityAmount: Math.max(0, 两位小数(商机.amount - 省份商机金额)),
      unassignedAnnualConfirmedOrderAmount: Math.max(
        0,
        两位小数(年度订单.amount - 省份年度订单金额),
      ),
      unassignedChannels: 渠道覆盖.未归属渠道,
    };
    const 快照: 态势快照 = {
      scope: {
        type: 上下文.roleCode === "superadmin" ? "national" : "region",
        name: 区域总览.范围.名称,
        provinceCount: 省份覆盖率.length,
        regionCount: 区域总览.区域.length,
      },
      headquarters: 默认总部信息,
      generatedAt: new Date().toISOString(),
      dataAsOf: 区域总览.数据截至,
      metrics: {
        annualTargetCompletionRate: 目标完成率 === null ? null : 两位小数(目标完成率),
        targetCoverageRate: 四位小数(目标覆盖率),
        opportunityCount: 商机.count,
        opportunityAmount: 商机.amount,
        confirmedOrderAmount: 累计订单.amount,
        confirmedOrderCount: 累计订单.count,
        annualConfirmedOrderAmount: 年度订单.amount,
        monthConfirmedOrderAmount: 区域总览.汇总.确认订单金额,
        activeOpportunityCount: 商机.activeCount,
        activeOpportunityAmount: 商机.activeAmount,
        activePartnerCount: 合作中渠道,
        partnerCount: 渠道总数,
        todayNewOpportunityCount: 今日.opportunityCount,
        todayNewOrderCount: 今日.orderCount,
      },
      coverage: { provinces: 省份覆盖率, unassignedChannelCount: 渠道覆盖.未归属渠道.length },
      reconciliation: 未归属对账,
      stages: 区域总览.阶段.map((阶段) => ({
        code: 阶段.代码,
        name: 阶段.名称,
        count: 阶段.数量,
      })),
      regions: 区域总览.区域.map((区域) => ({
        name: 区域.名称,
        bigRegion: 区域.所属大区,
        provinces: 区域.省份列表,
        channelCount: 区域.渠道总数,
        activeChannelCount: 区域.合作中渠道,
        opportunityCount: 商机.regions.get(区域.名称)?.count || 0,
        opportunityAmount: 商机.regions.get(区域.名称)?.amount || 0,
        annualConfirmedOrderAmount: 年度订单.regions.get(区域.名称) || 0,
        stages: 区域.阶段,
      })),
      trend: 趋势,
      ranking: 排行,
    };
    return 快照;
  }

  private async 查询年度目标(上下文: 业务用户上下文): Promise<{
    targetCount: number;
    targetAmount: number;
    confirmedOrderAmount: number;
  }> {
    const 范围 = 创建范围条件(上下文, "p", 2);
    const 年 = 当前年();
    const 参数 = [年, ...范围.params];
    const [目标结果, 订单结果] = await Promise.all([
      this.pool.query<{ target_count: number; target_amount: string }>(
        `
        SELECT COUNT(*)::int AS target_count,
               COALESCE(SUM(t.target_amount), 0)::text AS target_amount
          FROM channel.partners p
          JOIN channel.partner_order_targets t
            ON t.partner_id = p.id AND t.target_year = $1
         WHERE p.status_code <> 'archived'
           AND (${范围.sql})
        `,
        参数,
      ),
      this.pool.query<{ confirmed_order_amount: string }>(
        `
        SELECT COALESCE(SUM(o.total_amount), 0)::text AS confirmed_order_amount
          FROM crm.orders o
          JOIN channel.partners p ON p.id = o.partner_id
          ${创建订单展示状态连接()}
         WHERE p.status_code <> 'archived'
           AND o.deleted_at IS NULL
           AND legacy.display_status IN ('confirmed','processing','shipped','completed')
           AND EXISTS (
             SELECT 1 FROM channel.partner_order_targets t
              WHERE t.partner_id = p.id AND t.target_year = $1
           )
           AND EXTRACT(YEAR FROM COALESCE((
             SELECT MIN(h.changed_at)
               FROM crm.order_status_history h
              WHERE h.order_id = o.id
                AND h.to_status_code IN ('confirmed','processing','shipped','completed')
           ), o.updated_at, o.created_at) AT TIME ZONE 'Asia/Shanghai') = $1
           AND (${范围.sql})
        `,
        参数,
      ),
    ]);
    return {
      targetCount: Number(目标结果.rows[0]?.target_count || 0),
      targetAmount: 数值(目标结果.rows[0]?.target_amount),
      confirmedOrderAmount: 数值(订单结果.rows[0]?.confirmed_order_amount),
    };
  }

  private async 查询今日新增(上下文: 业务用户上下文): Promise<{
    opportunityCount: number;
    orderCount: number;
  }> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 商机范围 = 创建商机范围条件(上下文, 1);
    const [商机, 订单] = await Promise.all([
      this.pool.query<{ count: number }>(
        `
        SELECT COUNT(*)::int AS count
          FROM crm.opportunities o
          LEFT JOIN channel.partners p ON p.id = o.partner_id
         WHERE o.deleted_at IS NULL
           AND ${有效商机条件()}
           AND o.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'
           AND (${商机范围.sql})
        `,
        商机范围.params,
      ),
      this.pool.query<{ count: number }>(
        `
        SELECT COUNT(*)::int AS count
          FROM crm.orders o
          LEFT JOIN channel.partners p ON p.id = o.partner_id
         WHERE o.deleted_at IS NULL
           AND o.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'
           AND (${范围.sql})
        `,
        范围.params,
      ),
    ]);
    return {
      opportunityCount: Number(商机.rows[0]?.count || 0),
      orderCount: Number(订单.rows[0]?.count || 0),
    };
  }

  private async 查询渠道覆盖(上下文: 业务用户上下文): Promise<{
    省份覆盖: Map<string, { channelCount: number; activeChannelCount: number }>;
    未归属渠道: 未归属渠道[];
  }> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 结果 = await this.pool.query<{
      id: string;
      partner_code: string | null;
      partner_name: string;
      region: string;
      city: string;
      service_area: string;
      status_code: string;
      extra_status: string;
    }>(
      `
      SELECT p.id::text AS id,
             p.partner_code,
             p.partner_name,
             COALESCE(NULLIF(reg.region_name, ''), NULLIF(p.extra_json->>'region', ''), '') AS region,
             COALESCE(
               NULLIF(p.city_name, ''),
               NULLIF(p.extra_json->>'city', ''),
               ''
             ) AS city,
             COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area,
             p.status_code,
             COALESCE(p.extra_json->>'status', '') AS extra_status
        FROM channel.partners p
        LEFT JOIN org.regions reg ON reg.id = p.region_id
       WHERE p.status_code <> 'archived'
         AND (${范围.sql})
       ORDER BY p.partner_name
      `,
      范围.params,
    );
    const 省份覆盖 = new Map<string, { channelCount: number; activeChannelCount: number }>();
    const 未归属渠道列表: 未归属渠道[] = [];
    for (const 行 of 结果.rows) {
      const 主要服务城市 = 解析主要服务城市(行.service_area);
      const 省份 = 确定渠道省份(行.region, 行.city, 行.service_area);
      if (!省份) {
        未归属渠道列表.push({
          id: 行.id,
          name: 行.partner_name,
          code: 行.partner_code || "",
          region: 行.region,
          city: 主要服务城市 || 行.city,
          reason: 行.service_area.trim()
            ? "服务区域无法识别，无法归属到具体省份"
            : 行.city.trim()
              ? "所在城市无法识别，无法归属到具体省份"
              : "未填写服务区域和所在城市",
        });
        continue;
      }
      const 统计 = 省份覆盖.get(省份) || { channelCount: 0, activeChannelCount: 0 };
      统计.channelCount += 1;
      if (归类渠道状态(行.status_code, 行.extra_status) === "合作中") {
        统计.activeChannelCount += 1;
      }
      省份覆盖.set(省份, 统计);
    }
    未归属渠道列表.sort(
      (左, 右) =>
        左.region.localeCompare(右.region, "zh-CN") ||
        左.city.localeCompare(右.city, "zh-CN") ||
        左.name.localeCompare(右.name, "zh-CN"),
    );
    return { 省份覆盖, 未归属渠道: 未归属渠道列表 };
  }

  private async 查询商机聚合(上下文: 业务用户上下文): Promise<商机聚合> {
    const 范围 = 创建商机范围条件(上下文, 1);
    const 结果 = await this.pool.query<{
      region: string;
      city: string;
      service_area: string;
      count: number;
      amount: string;
      active_count: number;
      active_amount: string;
    }>(
      `
      SELECT COALESCE(
               NULLIF(p_region.region_name, ''),
               NULLIF(p.extra_json->>'region', ''),
               NULLIF(o_region.region_name, ''),
               NULLIF(o.extra_json->>'region', ''),
               ''
             ) AS region,
             COALESCE(
               NULLIF(p.city_name, ''),
               NULLIF(p.extra_json->>'city', ''),
               ''
             ) AS city,
             COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area,
             COUNT(*)::int AS count,
             COALESCE(SUM(o.expected_amount), 0)::text AS amount,
             COUNT(*) FILTER (WHERE ${商机进行中条件()})::int AS active_count,
             COALESCE(SUM(o.expected_amount) FILTER (WHERE ${商机进行中条件()}), 0)::text AS active_amount
        FROM crm.opportunities o
        LEFT JOIN channel.partners p ON p.id = o.partner_id
        LEFT JOIN org.regions o_region ON o_region.id = o.region_id
        LEFT JOIN org.regions p_region ON p_region.id = p.region_id
       WHERE o.deleted_at IS NULL
         AND ${有效商机条件()}
         AND (${范围.sql})
       GROUP BY 1, 2, 3
      `,
      范围.params,
    );
    const 省份 = new Map<string, { count: number; amount: number }>();
    const 区域 = new Map<string, { count: number; amount: number }>();
    let count = 0;
    let amount = 0;
    let activeCount = 0;
    let activeAmount = 0;
    for (const 行 of 结果.rows) {
      const 数量 = Number(行.count || 0);
      const 金额 = 数值(行.amount);
      count += 数量;
      amount += 金额;
      activeCount += Number(行.active_count || 0);
      activeAmount += 数值(行.active_amount);
      加入聚合(区域, 行.region, 数量, 金额);
      const 省份名称 = 确定渠道省份(行.region, 行.city, 行.service_area);
      if (省份名称) 加入聚合(省份, 省份名称, 数量, 金额);
    }
    return { count, amount, activeCount, activeAmount, provinces: 省份, regions: 区域 };
  }

  private async 查询累计订单聚合(上下文: 业务用户上下文): Promise<订单聚合> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 结果 = await this.pool.query<{
      region: string;
      city: string;
      service_area: string;
      count: number;
      amount: string;
    }>(
      `
      SELECT region, service_area, city, COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::text AS amount
        FROM (
          SELECT COALESCE(NULLIF(p.extra_json->>'region', ''), NULLIF(r.region_name, ''), '') AS region,
                 COALESCE(
                   NULLIF(p.city_name, ''),
                   NULLIF(p.extra_json->>'city', ''),
                   ''
                 ) AS city,
                 COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area,
                 o.total_amount AS amount
            FROM crm.orders o
            LEFT JOIN channel.partners p ON p.id = o.partner_id
            LEFT JOIN org.regions r ON r.id = p.region_id
            ${创建订单展示状态连接()}
           WHERE o.deleted_at IS NULL
             AND legacy.display_status IN ('confirmed','processing','shipped','completed')
             AND (${范围.sql})
        ) visible_order
       GROUP BY region, service_area, city
      `,
      范围.params,
    );
    const 省份 = new Map<string, number>();
    const 区域 = new Map<string, number>();
    let amount = 0;
    let count = 0;
    for (const 行 of 结果.rows) {
      const 金额 = 数值(行.amount);
      amount += 金额;
      count += Number(行.count || 0);
      累加金额(区域, 行.region, 金额);
      const 省份名称 = 确定渠道省份(行.region, 行.city, 行.service_area);
      if (省份名称) 累加金额(省份, 省份名称, 金额);
    }
    return { count, amount, provinces: 省份, regions: 区域 };
  }

  private async 查询年度订单聚合(上下文: 业务用户上下文): Promise<订单聚合> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 结果 = await this.pool.query<{
      region: string;
      city: string;
      service_area: string;
      amount: string;
    }>(
      `
      SELECT COALESCE(NULLIF(p.extra_json->>'region', ''), r.region_name, '') AS region,
             COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area,
             COALESCE(NULLIF(p.city_name, ''), NULLIF(p.extra_json->>'city', ''), '') AS city,
             COALESCE(SUM(o.total_amount), 0)::text AS amount
        FROM crm.orders o
        JOIN channel.partners p ON p.id = o.partner_id
        LEFT JOIN org.regions r ON r.id = p.region_id
        ${创建订单展示状态连接()}
       WHERE p.status_code <> 'archived'
         AND o.deleted_at IS NULL
         AND legacy.display_status IN ('confirmed','processing','shipped','completed')
         AND EXTRACT(YEAR FROM COALESCE((
               SELECT MIN(h.changed_at)
                 FROM crm.order_status_history h
                WHERE h.order_id = o.id
                  AND h.to_status_code IN ('confirmed','processing','shipped','completed')
             ), o.updated_at, o.created_at) AT TIME ZONE 'Asia/Shanghai') =
             EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Shanghai')
         AND (${范围.sql})
       GROUP BY 1, 2, 3
      `,
      范围.params,
    );
    const 省份 = new Map<string, number>();
    const 区域 = new Map<string, number>();
    let amount = 0;
    for (const 行 of 结果.rows) {
      const 金额 = 数值(行.amount);
      amount += 金额;
      累加金额(区域, 行.region, 金额);
      const 省份名称 = 确定渠道省份(行.region, 行.city, 行.service_area);
      if (省份名称) 累加金额(省份, 省份名称, 金额);
    }
    return { count: 0, amount, provinces: 省份, regions: 区域 };
  }

  private async 解析趋势范围(
    上下文: 业务用户上下文,
    请求类型?: 趋势范围类型,
    请求名称?: string,
  ): Promise<趋势范围解析结果> {
    const 名称 = (请求名称 || "").trim();
    const 类型 = 请求类型 || (上下文.roleCode === "superadmin" ? "national" : "region");

    if (上下文.roleCode === "superadmin") {
      if (类型 === "national") {
        if (名称 && 名称 !== "全国") {
          throw new 应用错误("V3_SITUATION_TREND_INVALID", "全国范围名称不合法。", 400);
        }
        return { type: "national", name: "全国", partnerIds: null };
      }
      if (类型 === "bigRegion") {
        if (!名称 || !(态势标准大区 as readonly string[]).includes(名称)) {
          throw new 应用错误("V3_SITUATION_TREND_INVALID", "大区范围不合法。", 400);
        }
        const 渠道 = await this.查询趋势渠道(上下文);
        return {
          type: "bigRegion",
          name: 名称,
          partnerIds: 渠道.filter((行) => 行.big_region_name === 名称).map((行) => 行.id),
        };
      }
      if (类型 === "province") {
        if (!名称 || !(标准省份全称 as readonly string[]).includes(名称)) {
          throw new 应用错误("V3_SITUATION_TREND_INVALID", "省份范围不合法。", 400);
        }
        const 渠道 = await this.查询趋势渠道(上下文);
        return {
          type: "province",
          name: 名称,
          partnerIds: 渠道
            .filter((行) => 确定渠道省份(行.region, 行.city, 行.service_area) === 名称)
            .map((行) => 行.id),
        };
      }
      throw new 应用错误("V3_SITUATION_TREND_INVALID", "超管趋势范围只支持全国、大区或省份。", 400);
    }

    const 本区域 = 上下文.regionName.trim();
    if (!本区域) {
      throw new 应用错误(
        "V3_SITUATION_SCOPE_REQUIRED",
        "当前区域管理员缺少正式辖区名称，请先完善组织与数据范围。",
        403,
      );
    }
    if (类型 === "region") {
      if (名称 && 名称 !== 本区域) {
        throw new 应用错误("V3_SITUATION_TREND_FORBIDDEN", "当前账号只能查看本区域趋势。", 403);
      }
      const 渠道 = await this.查询趋势渠道(上下文);
      return { type: "region", name: 本区域, partnerIds: 渠道.map((行) => 行.id) };
    }
    if (类型 === "province") {
      const 渠道 = await this.查询趋势渠道(上下文);
      const 允许省份 = new Set<string>(解析区域省份规则(本区域)?.省份列表 || []);
      for (const 行 of 渠道) {
        const 省份 = 确定渠道省份(行.region, 行.city, 行.service_area);
        if (省份) 允许省份.add(省份);
      }
      if (!名称 || !允许省份.has(名称)) {
        throw new 应用错误("V3_SITUATION_TREND_FORBIDDEN", "省份不在当前账号范围内。", 403);
      }
      return {
        type: "province",
        name: 名称,
        partnerIds: 渠道
          .filter((行) => 确定渠道省份(行.region, 行.city, 行.service_area) === 名称)
          .map((行) => 行.id),
      };
    }
    throw new 应用错误(
      "V3_SITUATION_TREND_FORBIDDEN",
      "区管账号只能查看本区域及下属省份趋势。",
      403,
    );
  }

  private async 查询趋势渠道(上下文: 业务用户上下文): Promise<趋势渠道行[]> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 结果 = await this.pool.query<趋势渠道行>(
      `
      SELECT p.id::text AS id,
             COALESCE(NULLIF(reg.region_name, ''), NULLIF(p.extra_json->>'region', ''), '') AS region,
             COALESCE(
               CASE WHEN reg.region_level = 'big_region' THEN reg.region_name END,
               NULLIF(big_reg.region_name, ''),
               NULLIF(p.extra_json->>'bigRegion', ''),
               ''
             ) AS big_region_name,
             COALESCE(NULLIF(p.city_name, ''), NULLIF(p.extra_json->>'city', ''), '') AS city,
             COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area
        FROM channel.partners p
        LEFT JOIN org.regions reg ON reg.id = p.region_id
        LEFT JOIN org.regions big_reg
          ON big_reg.id = reg.parent_region_id
         AND big_reg.region_level = 'big_region'
       WHERE (${范围.sql})
      `,
      范围.params,
    );
    return 结果.rows;
  }

  private async 查询业务趋势(月份: 趋势月份区间, 范围: 趋势范围解析结果): Promise<业务趋势结果> {
    const 范围条件 = 创建趋势范围条件(范围, 3);
    const 参数 = [月份.startMonth, 月份.endNextMonth, ...范围条件.params];
    const [客户结果, 商机结果, 订单结果] = await Promise.all([
      this.pool.query<{ month: string; count: number }>(
        `
        SELECT to_char(r.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM') AS month,
               COUNT(*)::int AS count
          FROM crm.registrations r
          JOIN channel.partners p ON p.id = r.partner_id
         WHERE p.status_code <> 'archived'
           AND r.deleted_at IS NULL
           AND r.created_at >= ($1::text || '-01')::timestamp AT TIME ZONE 'Asia/Shanghai'
           AND r.created_at < ($2::text || '-01')::timestamp AT TIME ZONE 'Asia/Shanghai'
           AND (${范围条件.sql})
         GROUP BY month
        `,
        参数,
      ),
      this.pool.query<{ month: string; count: number; amount: string }>(
        `
        SELECT to_char(o.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM') AS month,
               COUNT(*)::int AS count,
               COALESCE(SUM(o.expected_amount), 0)::text AS amount
          FROM crm.opportunities o
          LEFT JOIN channel.partners p ON p.id = o.partner_id
         WHERE o.deleted_at IS NULL
           AND ${有效商机条件()}
           AND o.created_at >= ($1::text || '-01')::timestamp AT TIME ZONE 'Asia/Shanghai'
           AND o.created_at < ($2::text || '-01')::timestamp AT TIME ZONE 'Asia/Shanghai'
           AND (${范围条件.sql})
         GROUP BY month
        `,
        参数,
      ),
      this.pool.query<{ month: string; count: number; amount: string }>(
        `
        SELECT to_char(订单.confirmed_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM') AS month,
               COUNT(*)::int AS count,
               COALESCE(SUM(订单.total_amount), 0)::text AS amount
          FROM (
            SELECT o.total_amount,
                   COALESCE((
                     SELECT MIN(h.changed_at)
                       FROM crm.order_status_history h
                      WHERE h.order_id = o.id
                        AND h.to_status_code IN ('confirmed','processing','shipped','completed')
                   ), o.updated_at, o.created_at) AS confirmed_at
              FROM crm.orders o
              LEFT JOIN channel.partners p ON p.id = o.partner_id
              ${创建订单展示状态连接()}
             WHERE o.deleted_at IS NULL
               AND legacy.display_status IN ('confirmed','processing','shipped','completed')
               AND (${范围条件.sql})
          ) 订单
         WHERE 订单.confirmed_at >= ($1::text || '-01')::timestamp AT TIME ZONE 'Asia/Shanghai'
           AND 订单.confirmed_at < ($2::text || '-01')::timestamp AT TIME ZONE 'Asia/Shanghai'
         GROUP BY month
        `,
        参数,
      ),
    ]);

    const 客户表 = new Map(客户结果.rows.map((行) => [行.month, Number(行.count || 0)]));
    const 商机表 = new Map(
      商机结果.rows.map((行) => [
        行.month,
        { count: Number(行.count || 0), amount: 数值(行.amount) },
      ]),
    );
    const 订单表 = new Map(
      订单结果.rows.map((行) => [
        行.month,
        { count: Number(行.count || 0), amount: 数值(行.amount) },
      ]),
    );
    const points = 创建月份序列(月份.startMonth, 月份.endMonth).map((month) => ({
      month,
      customerCount: 客户表.get(month) || 0,
      opportunityCount: 商机表.get(month)?.count || 0,
      opportunityAmount: 商机表.get(month)?.amount || 0,
      orderCount: 订单表.get(month)?.count || 0,
      confirmedOrderAmount: 订单表.get(month)?.amount || 0,
    }));
    let 峰值月份 = "";
    let 峰值数量 = 0;
    for (const 点 of points) {
      const 数量 = 点.customerCount + 点.opportunityCount + 点.orderCount;
      if (数量 > 峰值数量) {
        峰值月份 = 点.month;
        峰值数量 = 数量;
      }
    }
    return {
      scope: { type: 范围.type, name: 范围.name },
      startMonth: 月份.startMonth,
      endMonth: 月份.endMonth,
      dataAsOf: new Date().toISOString(),
      points,
      summary: {
        customerCount: points.reduce((合计, 点) => 合计 + 点.customerCount, 0),
        opportunityCount: points.reduce((合计, 点) => 合计 + 点.opportunityCount, 0),
        opportunityAmount: 两位小数(points.reduce((合计, 点) => 合计 + 点.opportunityAmount, 0)),
        orderCount: points.reduce((合计, 点) => 合计 + 点.orderCount, 0),
        confirmedOrderAmount: 两位小数(
          points.reduce((合计, 点) => 合计 + 点.confirmedOrderAmount, 0),
        ),
        peakMonth: 峰值月份,
      },
    };
  }

  private async 查询趋势(上下文: 业务用户上下文): Promise<趋势点[]> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 商机范围 = 创建商机范围条件(上下文, 1);
    const [订单, 线索, 报备, 商机] = await Promise.all([
      this.pool.query<{ day: string; count: number; amount: string }>(
        `
        SELECT to_char(COALESCE((
                 SELECT MIN(h.changed_at)
                   FROM crm.order_status_history h
                  WHERE h.order_id = o.id
                    AND h.to_status_code IN ('confirmed','processing','shipped','completed')
               ), o.updated_at, o.created_at) AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS count,
               COALESCE(SUM(o.total_amount), 0)::text AS amount
          FROM crm.orders o
          LEFT JOIN channel.partners p ON p.id = o.partner_id
          ${创建订单展示状态连接()}
         WHERE o.deleted_at IS NULL
           AND legacy.display_status IN ('confirmed','processing','shipped','completed')
           AND COALESCE((
                 SELECT MIN(h.changed_at)
                   FROM crm.order_status_history h
                  WHERE h.order_id = o.id
                    AND h.to_status_code IN ('confirmed','processing','shipped','completed')
               ), o.updated_at, o.created_at) >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai' - interval '29 days'
           AND (${范围.sql})
         GROUP BY day
          ORDER BY day
        `,
        范围.params,
      ),
      this.pool.query<{ day: string; count: number }>(
        `
        SELECT to_char(l.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS count
          FROM crm.leads l
          JOIN channel.partners p ON p.id = l.partner_id
         WHERE p.status_code <> 'archived'
           AND l.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai' - interval '29 days'
           AND (${范围.sql})
         GROUP BY day
          ORDER BY day
        `,
        范围.params,
      ),
      this.pool.query<{ day: string; count: number }>(
        `
        SELECT to_char(r.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS count
          FROM crm.registrations r
          JOIN channel.partners p ON p.id = r.partner_id
         WHERE p.status_code <> 'archived'
           AND r.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai' - interval '29 days'
           AND (${范围.sql})
         GROUP BY day
          ORDER BY day
        `,
        范围.params,
      ),
      this.pool.query<{ day: string; count: number; amount: string }>(
        `
        SELECT to_char(o.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS count,
               COALESCE(SUM(o.expected_amount), 0)::text AS amount
          FROM crm.opportunities o
          LEFT JOIN channel.partners p ON p.id = o.partner_id
         WHERE o.deleted_at IS NULL
           AND ${有效商机条件()}
           AND o.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai' - interval '29 days'
           AND (${商机范围.sql})
         GROUP BY day
          ORDER BY day
        `,
        商机范围.params,
      ),
    ]);
    const 订单表 = new Map(
      订单.rows.map((行) => [行.day, { count: Number(行.count || 0), amount: 数值(行.amount) }]),
    );
    const 线索表 = new Map(线索.rows.map((行) => [行.day, Number(行.count)]));
    const 报备表 = new Map(报备.rows.map((行) => [行.day, Number(行.count)]));
    const 商机表 = new Map(
      商机.rows.map((行) => [行.day, { count: Number(行.count), amount: 数值(行.amount) }]),
    );
    return 创建近三十日日期().map((date) => ({
      date,
      confirmedOrderAmount: 订单表.get(date)?.amount || 0,
      orderCount: 订单表.get(date)?.count || 0,
      leadCount: 线索表.get(date) || 0,
      registrationCount: 报备表.get(date) || 0,
      opportunityCount: 商机表.get(date)?.count || 0,
      opportunityAmount: 商机表.get(date)?.amount || 0,
    }));
  }

  private async 查询排行(上下文: 业务用户上下文): Promise<排行项[]> {
    const 范围 = 创建范围条件(上下文, "p", 2);
    const 年 = 当前年();
    const 结果 = await this.pool.query<{
      partner_id: string;
      partner_name: string;
      region: string;
      amount: string;
    }>(
      `
      SELECT p.id::text AS partner_id,
             p.partner_name,
             COALESCE(p.extra_json->>'region', '') AS region,
             COALESCE(SUM(o.total_amount), 0)::text AS amount
        FROM channel.partners p
        JOIN crm.orders o ON o.partner_id = p.id
        ${创建订单展示状态连接()}
       WHERE p.status_code <> 'archived'
         AND o.deleted_at IS NULL
         AND legacy.display_status IN ('confirmed','processing','shipped','completed')
         AND EXTRACT(YEAR FROM COALESCE((
               SELECT MIN(h.changed_at)
                 FROM crm.order_status_history h
                WHERE h.order_id = o.id
                  AND h.to_status_code IN ('confirmed','processing','shipped','completed')
             ), o.updated_at, o.created_at) AT TIME ZONE 'Asia/Shanghai') = $1
         AND (${范围.sql})
       GROUP BY p.id, p.partner_name, p.extra_json->>'region'
       ORDER BY COALESCE(SUM(o.total_amount), 0) DESC, p.partner_name
       LIMIT 10
      `,
      [年, ...范围.params],
    );
    return 结果.rows.map((行, 索引) => ({
      rank: 索引 + 1,
      partnerId: 行.partner_id,
      partnerName: 行.partner_name,
      region: 行.region,
      annualConfirmedOrderAmount: 数值(行.amount),
    }));
  }

  private async 查询事件(
    上下文: 业务用户上下文,
    游标: 事件游标 | null,
    限制: number,
  ): Promise<实时事件[]> {
    const 范围 = 创建范围条件(上下文, "p", 1);
    const [线索, 报备, 商机, 报价, 订单] = await Promise.all([
      this.查询事件片段(
        "lead.created",
        "lead",
        `
        SELECT l.id::text AS event_id, l.id::text AS object_id,
               COALESCE(l.lead_no, '') AS object_no,
               COALESCE(l.lead_name, '') AS object_name,
               COALESCE(p.extra_json->>'region', '') AS region,
               COALESCE(p.partner_name, '') AS partner_name,
               NULL::text AS amount,
               l.status_code AS status,
               l.created_at AS occurred_at
          FROM crm.leads l
          JOIN channel.partners p ON p.id = l.partner_id
         WHERE p.status_code <> 'archived'
           AND (${范围.sql})
        `,
        范围.params,
        游标,
        限制,
      ),
      this.查询事件片段(
        "registration.status_changed",
        "registration",
        `
        SELECT e.id::text AS event_id, r.id::text AS object_id,
               COALESCE(r.registration_no, '') AS object_no,
               COALESCE(c.customer_name, '') AS object_name,
               COALESCE(p.extra_json->>'region', '') AS region,
               COALESCE(p.partner_name, '') AS partner_name,
               NULL::text AS amount,
               COALESCE(e.to_status_code, '') AS status,
               e.event_at AS occurred_at
          FROM crm.registration_events e
          JOIN crm.registrations r ON r.id = e.registration_id
          LEFT JOIN crm.customers c ON c.id = r.customer_id
          JOIN channel.partners p ON p.id = r.partner_id
         WHERE p.status_code <> 'archived'
           AND (${范围.sql})
        `,
        范围.params,
        游标,
        限制,
      ),
      this.查询事件片段(
        "opportunity.stage_changed",
        "opportunity",
        `
        SELECT h.id::text AS event_id, o.id::text AS object_id,
               COALESCE(o.opportunity_no, '') AS object_no,
               COALESCE(c.customer_name, '') AS object_name,
               COALESCE(p.extra_json->>'region', '') AS region,
               COALESCE(p.partner_name, '') AS partner_name,
               o.expected_amount::text AS amount,
               COALESCE(h.to_stage_code, '') AS status,
               h.changed_at AS occurred_at
          FROM crm.opportunity_stage_history h
          JOIN crm.opportunities o ON o.id = h.opportunity_id
          LEFT JOIN crm.customers c ON c.id = o.customer_id
          JOIN channel.partners p ON p.id = o.partner_id
         WHERE p.status_code <> 'archived'
           AND (${范围.sql})
        `,
        范围.params,
        游标,
        限制,
      ),
      this.查询事件片段(
        "quote.status_changed",
        "quote",
        `
        SELECT h.id::text AS event_id, q.id::text AS object_id,
               COALESCE(q.quote_no, '') AS object_no,
               COALESCE(q.quote_no, '') AS object_name,
               COALESCE(p.extra_json->>'region', '') AS region,
               COALESCE(p.partner_name, '') AS partner_name,
               q.total_amount::text AS amount,
               COALESCE(h.to_status_code, '') AS status,
               h.changed_at AS occurred_at
          FROM crm.quote_status_history h
          JOIN crm.quotes q ON q.id = h.quote_id
          JOIN channel.partners p ON p.id = q.partner_id
         WHERE p.status_code <> 'archived'
           AND (${范围.sql})
        `,
        范围.params,
        游标,
        限制,
      ),
      this.查询事件片段(
        "order.status_changed",
        "order",
        `
        SELECT h.id::text AS event_id, o.id::text AS object_id,
               COALESCE(o.order_no, '') AS object_no,
               COALESCE(o.order_no, '') AS object_name,
               COALESCE(p.extra_json->>'region', '') AS region,
               COALESCE(p.partner_name, '') AS partner_name,
               o.total_amount::text AS amount,
               COALESCE(h.to_status_code, '') AS status,
               h.changed_at AS occurred_at
          FROM crm.order_status_history h
          JOIN crm.orders o ON o.id = h.order_id
          JOIN channel.partners p ON p.id = o.partner_id
         WHERE p.status_code <> 'archived'
           AND (${范围.sql})
        `,
        范围.params,
        游标,
        限制,
      ),
    ]);
    return [线索, 报备, 商机, 报价, 订单].flat();
  }

  private async 查询事件片段(
    eventType: 实时事件["eventType"],
    objectType: string,
    sql: string,
    params: unknown[],
    cursor: 事件游标 | null,
    limit: number,
  ): Promise<实时事件[]> {
    const 查询参数 = [...params];
    let 游标条件 = "";
    if (cursor) {
      查询参数.push(cursor.occurredAt);
      const 时间参数 = `$${查询参数.length}`;
      查询参数.push(cursor.eventId);
      const 编号参数 = `$${查询参数.length}`;
      游标条件 = `AND (occurred_at > ${时间参数}::timestamptz OR (occurred_at = ${时间参数}::timestamptz AND event_id::uuid > ${编号参数}::uuid))`;
    }
    const 方向 = cursor ? "ASC" : "DESC";
    const 结果 = await this.pool.query<事件查询行>(
      `
      WITH 事件 AS (${sql})
      SELECT * FROM 事件
      WHERE true ${游标条件}
      ORDER BY occurred_at ${方向}, event_id ${方向}
      LIMIT ${limit}
      `,
      查询参数,
    );
    return 结果.rows.map((行) => ({
      eventId: 行.event_id,
      eventType,
      objectType,
      objectId: 行.object_id,
      objectNo: 行.object_no,
      objectName: 行.object_name,
      region: 行.region || "",
      partnerName: 行.partner_name || "",
      amount: 行.amount === null ? null : 数值(行.amount),
      status: 行.status,
      occurredAt: 时间文本(行.occurred_at) || new Date(0).toISOString(),
    }));
  }

  private async 查询下钻渠道(
    上下文: 业务用户上下文,
    区域名称: string[],
    页码: number,
    每页: number,
    口径: 下钻口径,
    省份名称?: string,
  ): Promise<{ partners: 下钻结果["partners"]; nodes: 网络渠道节点[] }> {
    if (!区域名称.length && !省份名称) {
      return {
        partners: { items: [], total: 0, page: 页码, pageSize: 每页 },
        nodes: [],
      };
    }
    const 范围 = 创建范围条件(上下文, "p", 1);
    const 参数 = [...范围.params];
    let 区域条件 = "";
    if (!省份名称 && 区域名称.length) {
      参数.push(区域名称);
      区域条件 = `
         AND (
           COALESCE(p.extra_json->>'region', '') = ANY($${参数.length}::text[])
           OR p.region_id IN (
             SELECT id FROM org.regions WHERE region_name = ANY($${参数.length}::text[])
           )
         )
      `;
    }
    const 结果 = await this.pool.query<{
      id: string;
      partner_name: string;
      city_name: string;
      service_area: string;
      region: string;
      status_code: string;
      extra_status: string;
      partner_level_code: string | null;
      parent_partner_id: string | null;
      parent_partner_name: string | null;
      child_count: number | string;
    }>(
      `
      SELECT p.id::text AS id, p.partner_name,
             COALESCE(
               NULLIF(p.city_name, ''),
               NULLIF(p.extra_json->>'city', ''),
               ''
             ) AS city_name,
             COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area,
             COALESCE(NULLIF(reg.region_name, ''), NULLIF(p.extra_json->>'region', ''), '') AS region,
             p.status_code, COALESCE(p.extra_json->>'status', '') AS extra_status,
             p.partner_level_code,
             parent.id::text AS parent_partner_id,
             parent.partner_name AS parent_partner_name,
             (
               SELECT COUNT(*)::int
                 FROM channel.partner_relations child_relation
                WHERE child_relation.parent_partner_id = p.id
                  AND child_relation.ended_at IS NULL
             ) AS child_count
        FROM channel.partners p
        LEFT JOIN org.regions reg ON reg.id = p.region_id
        LEFT JOIN LATERAL (
          SELECT parent_partner.id, parent_partner.partner_name
            FROM channel.partner_relations relation
            JOIN channel.partners parent_partner ON parent_partner.id = relation.parent_partner_id
           WHERE relation.child_partner_id = p.id
             AND relation.ended_at IS NULL
           ORDER BY relation.started_at DESC NULLS LAST, relation.id DESC
           LIMIT 1
        ) parent ON TRUE
       WHERE p.status_code <> 'archived'
         AND (${范围.sql})
         ${区域条件}
       ORDER BY p.partner_name
      `,
      参数,
    );
    const 全部 = 结果.rows.filter((行) => {
      if (省份名称) return 确定渠道省份(行.region, 行.city_name, 行.service_area) === 省份名称;
      return 区域名称.length === 1 ? true : 区域名称.includes(行.region);
    });
    const 业务指标 = await this.查询渠道下钻指标(全部.map((行) => 行.id));
    const 节点 = 全部
      .map((行) => {
        const level = 识别渠道网络层级(行.partner_level_code);
        const 指标 = 业务指标.get(行.id) || {
          opportunityCount: 0,
          opportunityAmount: 0,
          annualConfirmedOrderAmount: 0,
        };
        return {
          id: 行.id,
          name: 行.partner_name,
          level,
          province: 确定渠道省份(行.region, 行.city_name, 行.service_area) || 省份名称 || "",
          city: 解析主要服务城市(行.service_area) || 行.city_name,
          region: 行.region,
          status: 行.extra_status || 行.status_code,
          statusName: 渠道状态名称(行.status_code, 行.extra_status),
          parentId: level === "secondary" ? 行.parent_partner_id || "" : "",
          parentName: level === "secondary" ? 行.parent_partner_name || "" : "",
          childCount: level === "primary" ? Number(行.child_count) || 0 : 0,
          ...指标,
        } satisfies 网络渠道节点;
      })
      .sort((左, 右) => 比较下钻渠道(左, 右, 口径));
    const 起始 = (页码 - 1) * 每页;
    return {
      partners: {
        items: 节点.slice(起始, 起始 + 每页).map((项) => ({
          id: 项.id,
          name: 项.name,
          city: 项.city,
          region: 项.region,
          level: 项.level,
          status: 项.status,
          statusName: 项.statusName,
          opportunityCount: 项.opportunityCount,
          opportunityAmount: 项.opportunityAmount,
          annualConfirmedOrderAmount: 项.annualConfirmedOrderAmount,
        })),
        total: 节点.length,
        page: 页码,
        pageSize: 每页,
      },
      nodes: 节点,
    };
  }

  private async 查询渠道下钻指标(
    渠道编号: string[],
  ): Promise<
    Map<
      string,
      { opportunityCount: number; opportunityAmount: number; annualConfirmedOrderAmount: number }
    >
  > {
    const 结果 = new Map<
      string,
      { opportunityCount: number; opportunityAmount: number; annualConfirmedOrderAmount: number }
    >();
    if (!渠道编号.length) return 结果;

    const [商机, 年度订单] = await Promise.all([
      this.pool.query<{ partner_id: string; count: number; amount: string }>(
        `
        SELECT o.partner_id::text AS partner_id,
               COUNT(*)::int AS count,
               COALESCE(SUM(o.expected_amount), 0)::text AS amount
          FROM crm.opportunities o
         WHERE o.partner_id = ANY($1::uuid[])
           AND o.deleted_at IS NULL
           AND ${有效商机条件()}
         GROUP BY o.partner_id
        `,
        [渠道编号],
      ),
      this.pool.query<{ partner_id: string; amount: string }>(
        `
        SELECT o.partner_id::text AS partner_id,
               COALESCE(SUM(o.total_amount), 0)::text AS amount
          FROM crm.orders o
          ${创建订单展示状态连接()}
         WHERE o.partner_id = ANY($1::uuid[])
           AND o.deleted_at IS NULL
           AND legacy.display_status IN ('confirmed','processing','shipped','completed')
           AND EXTRACT(YEAR FROM COALESCE((
                 SELECT MIN(h.changed_at)
                   FROM crm.order_status_history h
                  WHERE h.order_id = o.id
                    AND h.to_status_code IN ('confirmed','processing','shipped','completed')
               ), o.updated_at, o.created_at) AT TIME ZONE 'Asia/Shanghai') =
               EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Shanghai')
         GROUP BY o.partner_id
        `,
        [渠道编号],
      ),
    ]);

    for (const 行 of 商机.rows) {
      结果.set(行.partner_id, {
        opportunityCount: Number(行.count || 0),
        opportunityAmount: 数值(行.amount),
        annualConfirmedOrderAmount: 0,
      });
    }
    for (const 行 of 年度订单.rows) {
      const 当前 = 结果.get(行.partner_id) || {
        opportunityCount: 0,
        opportunityAmount: 0,
        annualConfirmedOrderAmount: 0,
      };
      当前.annualConfirmedOrderAmount = 数值(行.amount);
      结果.set(行.partner_id, 当前);
    }
    return 结果;
  }
}

function 创建缓存键(上下文: 业务用户上下文): string {
  return `${上下文.roleCode}:${上下文.regionId || ""}:${上下文.regionName || ""}`;
}

function 创建范围条件(上下文: 业务用户上下文, 别名: string, 起始序号: number): 范围条件 {
  if (上下文.roleCode === "superadmin") return { sql: "TRUE", params: [] };
  const 条件: string[] = [];
  const 参数: unknown[] = [];
  let 序号 = 起始序号;
  if (上下文.partnerIds.length) {
    条件.push(`${别名}.id = ANY($${序号}::uuid[])`);
    参数.push(上下文.partnerIds);
    序号 += 1;
  }
  if (上下文.regionId) {
    条件.push(`${别名}.region_id = $${序号}::uuid`);
    参数.push(上下文.regionId);
    序号 += 1;
  }
  if (上下文.regionName) {
    条件.push(`${别名}.extra_json->>'region' = $${序号}`);
    参数.push(上下文.regionName);
  }
  return { sql: 条件.length ? `(${条件.join(" OR ")})` : "FALSE", params: 参数 };
}

/** 商机业绩按渠道商所属区域收紧；不能再用商机自身区域扩缩范围。 */
function 创建商机范围条件(上下文: 业务用户上下文, 起始序号: number): 范围条件 {
  if (上下文.roleCode === "superadmin") return { sql: "TRUE", params: [] };
  const 条件: string[] = [];
  const 参数: unknown[] = [];
  let 序号 = 起始序号;
  if (上下文.regionId) {
    条件.push(`p.region_id = $${序号}::uuid`);
    参数.push(上下文.regionId);
    序号 += 1;
  }
  if (上下文.regionName) {
    条件.push(`p.extra_json->>'region' ILIKE $${序号}`);
    参数.push("%" + 上下文.regionName + "%");
    序号 += 1;
  }
  if (上下文.partnerIds.length) {
    条件.push(`p.id = ANY($${序号}::uuid[])`);
    参数.push(上下文.partnerIds);
  }
  return { sql: 条件.length ? `(${条件.join(" OR ")})` : "FALSE", params: 参数 };
}

/** 与工作台订单列表保持一致，只把页面显示的正式成交状态计入累计成交。 */
function 创建订单展示状态连接(): string {
  return `
    LEFT JOIN LATERAL (
      SELECT raw.redacted_json
        FROM migration.v2_raw_records raw
       WHERE raw.entity_name = 'orders'
         AND raw.source_id = o.v2_source_id
       ORDER BY raw.source_updated_at DESC NULLS LAST, raw.created_at DESC
       LIMIT 1
    ) v2_raw ON TRUE
    LEFT JOIN LATERAL (
      SELECT CASE
        WHEN o.v2_source_id IS NOT NULL
          AND COALESCE(
            NULLIF(migration.v2_data(v2_raw.redacted_json)->>'status', ''),
            NULLIF(o.extra_json->>'status', '')
          ) IN ('draft', 'pending', 'confirmed', 'rejected', 'cancelled', 'processing', 'shipped', 'completed')
          AND NOT EXISTS (
            SELECT 1
              FROM crm.order_status_history history
             WHERE history.order_id = o.id
               AND COALESCE(history.reason, '') <> '升级补齐订单审批状态机初始记录'
          )
        THEN COALESCE(
          NULLIF(migration.v2_data(v2_raw.redacted_json)->>'status', ''),
          NULLIF(o.extra_json->>'status', ''),
          o.status_code
        )
        ELSE o.status_code
      END AS display_status
    ) legacy ON TRUE
  `;
}

function 渠道状态名称(statusCode: string, extraStatus: string): string {
  if (extraStatus === "pending" || statusCode === "pending") return "待审核";
  if (extraStatus === "rejected" || statusCode === "rejected") return "未通过";
  if (extraStatus === "disabled" || statusCode === "disabled") return "已停用";
  if (statusCode === "active") return "合作中";
  return extraStatus || statusCode || "未知";
}

export function 识别渠道网络层级(
  partnerLevelCode: string | null | undefined,
): "primary" | "secondary" | "unclassified" {
  const 层级 = String(partnerLevelCode || "")
    .trim()
    .toLowerCase();
  if (层级 === "primary") return "primary";
  if (层级 === "secondary") return "secondary";
  return "unclassified";
}

function 统计网络层级数量(nodes: 网络渠道节点[]): {
  primaryChannelCount: number;
  secondaryChannelCount: number;
  unclassifiedChannelCount: number;
} {
  return {
    primaryChannelCount: nodes.filter((节点) => 节点.level === "primary").length,
    secondaryChannelCount: nodes.filter((节点) => 节点.level === "secondary").length,
    unclassifiedChannelCount: nodes.filter((节点) => 节点.level === "unclassified").length,
  };
}

function 比较下钻渠道(左: 网络渠道节点, 右: 网络渠道节点, 口径: 下钻口径): number {
  const 层级顺序: Record<网络渠道节点["level"], number> = {
    primary: 0,
    secondary: 1,
    unclassified: 2,
  };
  const 层级差 = 层级顺序[左.level] - 层级顺序[右.level];
  if (层级差) return 层级差;

  const 指标差 = 渠道口径值(右, 口径) - 渠道口径值(左, 口径);
  if (指标差) return 指标差;
  return 左.name.localeCompare(右.name, "zh-CN");
}

function 渠道口径值(渠道: 网络渠道节点, 口径: 下钻口径): number {
  if (口径 === "opportunityCount") return 渠道.opportunityCount;
  if (口径 === "opportunityAmount") return 渠道.opportunityAmount;
  if (口径 === "annualConfirmedOrderAmount") return 渠道.annualConfirmedOrderAmount;
  if (口径 === "effective") return 渠道.status === "active" && 渠道.statusName === "合作中" ? 1 : 0;
  return 1;
}

/**
 * 与工作台、商机作战一致：进行中商机必须是有效商机，并排除已成单阶段。
 */
export function 商机进行中条件(): string {
  return `
    ${有效商机条件("o")}
    AND COALESCE(o.status_code, '') NOT IN ('won')
    AND COALESCE(o.stage_code, '') NOT IN ('won')
    AND CONCAT_WS(' ', o.status_code, o.stage_code, o.raw_stage_name) !~* '(赢单|成交|成单|won|100)'
  `;
}

function 加入聚合(
  目标: Map<string, { count: number; amount: number }>,
  键: string,
  数量: number,
  金额: number,
): void {
  if (!键) return;
  const 当前 = 目标.get(键) || { count: 0, amount: 0 };
  当前.count += 数量;
  当前.amount += 金额;
  目标.set(键, 当前);
}

function 累加金额(目标: Map<string, number>, 键: string, 金额: number): void {
  if (!键) return;
  目标.set(键, (目标.get(键) || 0) + 金额);
}

function 解析事件游标(value: string | undefined): 事件游标 | null {
  if (!value) return null;
  const [occurredAt, eventId] = value.split("|");
  if (!occurredAt || !eventId || !/^[0-9a-f-]{36}$/i.test(eventId)) {
    throw new 应用错误("V3_SITUATION_CURSOR_INVALID", "事件游标不合法。", 400);
  }
  const 时间 = new Date(occurredAt);
  if (Number.isNaN(时间.getTime())) {
    throw new 应用错误("V3_SITUATION_CURSOR_INVALID", "事件游标不合法。", 400);
  }
  return { occurredAt: 时间.toISOString(), eventId };
}

function 创建事件游标(occurredAt: string, eventId: string): string {
  return `${occurredAt}|${eventId}`;
}

function 比较时间升序(左: string, 右: string): number {
  return new Date(左).getTime() - new Date(右).getTime();
}

function 比较时间降序(左: string, 右: string): number {
  return 比较时间升序(右, 左);
}

function 时间文本(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function 数值(value: string | number | null | undefined): number {
  const 结果 = Number(value || 0);
  return Number.isFinite(结果) ? 结果 : 0;
}

function 两位小数(value: number): number {
  return Math.round(value * 100) / 100;
}

function 四位小数(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function 创建趋势范围条件(范围: 趋势范围解析结果, 起始序号: number): 范围条件 {
  if (范围.partnerIds === null) return { sql: "TRUE", params: [] };
  if (!范围.partnerIds.length) return { sql: "FALSE", params: [] };
  return { sql: `p.id = ANY($${起始序号}::uuid[])`, params: [范围.partnerIds] };
}

function 解析趋势月份区间(startMonth?: string, endMonth?: string): 趋势月份区间 {
  const 结束月份 = (endMonth || 当前月份文本()).trim();
  校验趋势月份(结束月份, "结束月份");
  const 开始月份 = (startMonth || 月份偏移(结束月份, -11)).trim();
  校验趋势月份(开始月份, "开始月份");
  if (开始月份 > 结束月份) {
    throw new 应用错误("V3_SITUATION_TREND_INVALID", "开始月份不能晚于结束月份。", 400);
  }
  return {
    startMonth: 开始月份,
    endMonth: 结束月份,
    endNextMonth: 月份偏移(结束月份, 1),
  };
}

function 校验趋势月份(value: string, 字段: string): void {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)) {
    throw new 应用错误("V3_SITUATION_TREND_INVALID", `${字段}格式不正确，请使用 YYYY-MM。`, 400);
  }
  const 年份 = Number(value.slice(0, 4));
  if (年份 < 2000 || 年份 > 2100) {
    throw new 应用错误("V3_SITUATION_TREND_INVALID", `${字段}超出允许范围。`, 400);
  }
}

function 月份偏移(month: string, delta: number): string {
  const [年份文本, 月份文本] = month.split("-");
  const 年份 = Number(年份文本 || 0);
  const 月份 = Number(月份文本 || 1);
  const 总月数 = 年份 * 12 + (月份 - 1) + delta;
  const 新年份 = Math.floor(总月数 / 12);
  const 新月份 = (总月数 % 12) + 1;
  return `${String(新年份).padStart(4, "0")}-${String(新月份).padStart(2, "0")}`;
}

function 创建月份序列(startMonth: string, endMonth: string): string[] {
  const 月份列表: string[] = [];
  let 当前月份 = startMonth;
  while (当前月份 <= endMonth) {
    月份列表.push(当前月份);
    当前月份 = 月份偏移(当前月份, 1);
  }
  return 月份列表;
}

function 当前月份文本(): string {
  const 部分 = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const 年 = 部分.find((项) => 项.type === "year")?.value || "1970";
  const 月 = 部分.find((项) => 项.type === "month")?.value || "01";
  return `${年}-${月}`;
}

function 当前年(): number {
  return Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", year: "numeric" }).format(
      new Date(),
    ),
  );
}

function 创建近三十日日期(): string[] {
  const 格式 = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return Array.from({ length: 30 }, (_, index) => {
    const 日期 = new Date(Date.now() - (29 - index) * 86_400_000);
    return 格式.format(日期);
  });
}
