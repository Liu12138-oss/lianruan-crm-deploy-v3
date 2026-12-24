import { 响应表示业务会话失效 } from "./auth-client.js";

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
  monthConfirmedOrderAmount: number;
  activeOpportunityCount: number;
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
  stages: Record<
    "firstVisit" | "training" | "customerOpen" | "certification" | "registration" | "firstOrder",
    number
  >;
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

export interface 读取态势趋势参数 {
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
  stages: Array<{
    code:
      "firstVisit" | "training" | "customerOpen" | "certification" | "registration" | "firstOrder";
    name: string;
    count: number;
  }>;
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

interface 标准响应<T> {
  success: boolean;
  data?: T;
  error?: string | { code?: string; message?: string };
}

export async function 读取态势快照(): Promise<态势快照> {
  return 请求<态势快照>("/api/stage9/situation-awareness");
}

export async function 读取态势事件(cursor?: string, limit = 50): Promise<事件结果> {
  const 参数 = new URLSearchParams({ limit: String(limit) });
  if (cursor) 参数.set("after", cursor);
  return 请求<事件结果>(`/api/stage9/situation-awareness/events?${参数.toString()}`);
}

export async function 读取态势趋势(参数: 读取态势趋势参数 = {}): Promise<业务趋势结果> {
  const 查询 = new URLSearchParams();
  if (参数.startMonth) 查询.set("startMonth", 参数.startMonth);
  if (参数.endMonth) 查询.set("endMonth", 参数.endMonth);
  if (参数.scopeType) 查询.set("scopeType", 参数.scopeType);
  if (参数.scopeName) 查询.set("scopeName", 参数.scopeName);
  const 查询串 = 查询.toString();
  return 请求<业务趋势结果>(`/api/stage9/situation-awareness/trend${查询串 ? `?${查询串}` : ""}`);
}

export async function 读取态势下钻(参数: {
  level: "province" | "region";
  name: string;
  page?: number;
  pageSize?: number;
  metric?: 下钻口径;
}): Promise<下钻结果> {
  const 查询 = new URLSearchParams({
    level: 参数.level,
    name: 参数.name,
    page: String(参数.page || 1),
    pageSize: String(参数.pageSize || 20),
    metric: 参数.metric || "effective",
  });
  return 请求(`/api/stage9/situation-awareness/drilldown?${查询.toString()}`);
}

async function 请求<T>(地址: string): Promise<T> {
  const 响应 = await fetch(地址, { credentials: "include", cache: "no-store" });
  if (响应表示业务会话失效(响应)) {
    throw new Error("登录已失效，请重新登录。");
  }
  const 内容 = (await 响应.json().catch(() => null)) as 标准响应<T> | null;
  if (!响应.ok || !内容?.success || !内容.data) {
    const 错误 = 内容?.error;
    throw new Error(
      (typeof 错误 === "string" ? 错误 : 错误?.message) || "态势感知数据读取失败，请稍后重试。",
    );
  }
  return 内容.data;
}
