import { 处理业务会话失效 } from "./auth-client.js";

export interface Webhook就绪状态 {
  workerEnabled: boolean;
  encryptionKeyConfigured: boolean;
  httpPlaintextRisk: boolean;
  historicalReplaySupported: boolean;
}

export interface Webhook事件配置 {
  eventCode: string;
  eventName: string;
  description: string;
  eventVersion: number;
  enabled: boolean;
  effectiveAt: string | null;
  rowVersion: number;
}

export interface Webhook目标配置 {
  targetId: string;
  targetName: string;
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  endpoint: string;
  statusCode: "enabled" | "paused" | "disabled";
  statusReason: string;
  effectiveAt: string | null;
  rowVersion: number;
  secretConfigured: true;
  secretVersion: number;
  failedDeliveryCount: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastHttpStatus: number | null;
  lastErrorSummary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Webhook概览 {
  global: {
    enabled: boolean;
    effectiveAt: string | null;
    rowVersion: number;
    updatedAt: string;
  };
  events: Webhook事件配置[];
  targets: Webhook目标配置[];
  stats: {
    enabledTargetCount: number;
    pendingDeliveryCount: number;
    failedDeliveryCount: number;
    contractErrorCount: number;
  };
  readiness: Webhook就绪状态;
}

export interface Webhook目标保存输入 {
  targetName: string;
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
  secret?: string;
  rowVersion?: number;
}

export interface Webhook试发结果 {
  testId: string;
  targetId: string;
  statusCode: string;
  attemptCount: number;
  httpStatus: number | null;
  resultSummary: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Webhook投递摘要 {
  deliveryId: string;
  eventId: string;
  eventCode: string;
  targetId: string;
  targetName: string;
  statusCode: string;
  attemptCount: number;
  nextAttemptAt: string | null;
  lastHttpStatus: number | null;
  lastErrorSummary: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface Webhook投递详情 extends Webhook投递摘要 {
  attempts: Array<{
    attemptNumber: number;
    requestId: string;
    statusCode: string;
    httpStatus: number | null;
    durationMs: number;
    errorSummary: string | null;
    responseSummary: string | null;
    startedAt: string;
    finishedAt: string;
  }>;
}

export interface Webhook投递列表 {
  items: Webhook投递摘要[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Webhook投递筛选 {
  page: number;
  pageSize: number;
  eventId?: string;
  targetId?: string;
  eventCode?: string;
  statusCode?: string;
  from?: string;
  to?: string;
}

export type Webhook目标状态动作 = "enable" | "disable" | "pause" | "resume";

interface 标准接口响应<T> {
  success?: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

const 接口前缀 = "/api/integrations/webhooks";

async function 发送Webhook请求<T>(路径: string, 初始化: RequestInit = {}): Promise<T> {
  const 请求头 = new Headers(初始化.headers);
  if (初始化.body && !请求头.has("content-type")) {
    请求头.set("content-type", "application/json");
  }

  let 响应: Response;
  try {
    响应 = await fetch(`${接口前缀}${路径}`, {
      ...初始化,
      credentials: "include",
      headers: 请求头,
    });
  } catch {
    throw new Error("网络连接失败，请检查网络后重试。");
  }

  const 内容 = (await 响应.json().catch(() => null)) as 标准接口响应<T> | null;
  if (响应.status === 401) {
    处理业务会话失效();
  }
  if (!响应.ok || !内容?.success || 内容.data === undefined) {
    throw new Error(
      内容?.error?.message || `业务事件外发请求失败（HTTP ${响应.status}），请稍后重试。`,
    );
  }
  return 内容.data;
}

export function 读取Webhook概览(): Promise<Webhook概览> {
  return 发送Webhook请求<Webhook概览>("/overview");
}

export function 更新Webhook全局开关(enabled: boolean): Promise<Webhook概览> {
  return 发送Webhook请求<Webhook概览>("/state", {
    method: "PUT",
    body: JSON.stringify({ enabled, confirm: true }),
  });
}

export function 保存Webhook事件设置(
  events: Array<{ eventCode: string; enabled: boolean }>,
): Promise<Webhook概览> {
  return 发送Webhook请求<Webhook概览>("/events", {
    method: "PUT",
    body: JSON.stringify({ events, confirm: true }),
  });
}

export function 新增Webhook目标(输入: Webhook目标保存输入): Promise<Webhook目标配置> {
  return 发送Webhook请求<Webhook目标配置>("/targets", {
    method: "POST",
    body: JSON.stringify({ ...输入, confirm: true }),
  });
}

export function 编辑Webhook目标(
  targetId: string,
  输入: Webhook目标保存输入,
): Promise<Webhook目标配置> {
  return 发送Webhook请求<Webhook目标配置>(`/targets/${encodeURIComponent(targetId)}`, {
    method: "PUT",
    body: JSON.stringify({ ...输入, confirm: true }),
  });
}

export function 切换Webhook目标状态(
  targetId: string,
  action: Webhook目标状态动作,
  reason: string,
  rowVersion: number,
): Promise<Webhook目标配置> {
  return 发送Webhook请求<Webhook目标配置>(`/targets/${encodeURIComponent(targetId)}/status`, {
    method: "PUT",
    body: JSON.stringify({ action, reason, rowVersion, confirm: true }),
  });
}

export function 创建Webhook试发(
  targetId: string,
): Promise<{ testId: string; statusCode: "queued" }> {
  return 发送Webhook请求<{ testId: string; statusCode: "queued" }>(
    `/targets/${encodeURIComponent(targetId)}/test`,
    {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    },
  );
}

export function 查询Webhook试发(targetId: string, testId: string): Promise<Webhook试发结果> {
  return 发送Webhook请求<Webhook试发结果>(
    `/targets/${encodeURIComponent(targetId)}/tests/${encodeURIComponent(testId)}`,
  );
}

export function 查询Webhook投递(筛选: Webhook投递筛选): Promise<Webhook投递列表> {
  const 参数 = new URLSearchParams({
    page: String(Math.max(1, 筛选.page)),
    pageSize: String(Math.max(1, Math.min(100, 筛选.pageSize))),
  });
  for (const 键 of ["eventId", "targetId", "eventCode", "statusCode", "from", "to"] as const) {
    const 值 = 筛选[键];
    if (值) 参数.set(键, 值);
  }
  return 发送Webhook请求<Webhook投递列表>(`/deliveries?${参数.toString()}`);
}

export function 查询Webhook投递详情(deliveryId: string): Promise<Webhook投递详情> {
  return 发送Webhook请求<Webhook投递详情>(`/deliveries/${encodeURIComponent(deliveryId)}`);
}
