import { 处理业务会话失效 } from "./auth-client.js";

export interface 内部Crm同步概览统计 {
  总数: number;
  排队中: number;
  同步中: number;
  已送达: number;
  同步失败: number;
  待人工处理: number;
}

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

export interface 内部Crm凭据状态 {
  source: "database" | "environment" | "none";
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

export interface 内部Crm同步记录项 {
  id: string;
  entityType: "customer" | "opportunity";
  sourceId: string;
  sourceNo: string;
  sourceName: string;
  parentSourceId: string;
  regionManagerUserId: string;
  regionManagerName: string;
  internalCrmUserId: string;
  statusCode: string;
  externalId: string;
  externalNo: string;
  externalUrl?: string;
  externalState: string;
  defaults: Record<string, unknown>;
  attemptCount: number;
  lastAttemptAt: string | null;
  succeededAt: string | null;
  nextRetryAt: string | null;
  lastError: string;
  尝试?: Array<{
    attemptNo: number;
    requestId: string;
    statusCode: string;
    httpStatus: number | null;
    durationMs: number | null;
    errorSummary: string;
    responseSummary: string;
    startedAt: string | null;
    finishedAt: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface 内部Crm区管映射项 {
  userId: string;
  username: string;
  displayName: string;
  email: string;
  regionName: string;
  internalCrmUserId: string;
  internalCrmUsername: string;
  internalCrmDepartmentId: string;
  statusCode: string;
  internalCrmDirectoryUser?: 内部Crm目录用户 | null;
  internalCrmCandidates?: 内部Crm目录用户[];
}

export interface 内部Crm同步概览 {
  统计: 内部Crm同步概览统计;
  记录: {
    数据: 内部Crm同步记录项[];
    分页: { 页码: number; 每页: number; 总数: number };
  };
  区管映射: 内部Crm区管映射项[];
  目录状态: 内部Crm目录状态;
  凭据状态: 内部Crm凭据状态;
  运行状态: {
    paused: boolean;
    pauseReason: string;
    updatedAt: string | null;
    updatedByUserId: string;
    updatedByName: string;
  };
  运行条件: {
    workerEnabled: boolean;
    businessSyncEnabled: boolean;
    directorySyncIntervalHours: number;
    baseUrlConfigured: boolean;
    accountConfigured: boolean;
    passwordConfigured: boolean;
    credentialSource: "database" | "environment" | "none";
    credentialEditable: boolean;
    credentialError: string;
  };
}

export interface 内部Crm同步筛选 {
  entityType?: string;
  statusCode?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface 内部Crm区管映射保存输入 {
  internalCrmUserId: string;
  internalCrmUsername?: string;
  internalCrmDepartmentId?: string;
  statusCode?: "active" | "disabled";
}

export interface 内部Crm集成账号保存输入 {
  username: string;
  password?: string;
}

export interface 内部Crm目录筛选 {
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface 内部Crm用户目录结果 {
  数据: 内部Crm目录用户[];
  分页: { 页码: number; 每页: number; 总数: number };
  状态: 内部Crm目录状态;
}

interface 标准接口响应<T> {
  success?: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

const 接口前缀 = "/api/integrations/internal-crm";

async function 发送内部Crm请求<T>(路径: string, 初始化: RequestInit = {}): Promise<T> {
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
  if (响应.status === 401) 处理业务会话失效();
  if (!响应.ok || !内容?.success || 内容.data === undefined) {
    throw new Error(内容?.error?.message || `内部 CRM 同步请求失败（HTTP ${响应.status}）。`);
  }
  return 内容.data;
}

export function 读取内部Crm同步概览(筛选: 内部Crm同步筛选 = {}): Promise<内部Crm同步概览> {
  const 参数 = new URLSearchParams();
  if (筛选.entityType) 参数.set("entityType", 筛选.entityType);
  if (筛选.statusCode) 参数.set("statusCode", 筛选.statusCode);
  if (筛选.keyword) 参数.set("keyword", 筛选.keyword);
  if (筛选.page) 参数.set("page", String(筛选.page));
  if (筛选.pageSize) 参数.set("pageSize", String(筛选.pageSize));
  const 后缀 = 参数.toString() ? `?${参数.toString()}` : "";
  return 发送内部Crm请求<内部Crm同步概览>(`/overview${后缀}`, { cache: "no-store" });
}

export function 保存内部Crm区管映射(
  userId: string,
  输入: 内部Crm区管映射保存输入,
): Promise<{ items: 内部Crm区管映射项[] }> {
  return 发送内部Crm请求(`/mappings/${encodeURIComponent(userId)}`, {
    method: "PUT",
    body: JSON.stringify(输入),
  });
}

export function 读取内部Crm用户目录(筛选: 内部Crm目录筛选 = {}): Promise<内部Crm用户目录结果> {
  const 参数 = new URLSearchParams();
  if (筛选.keyword) 参数.set("keyword", 筛选.keyword);
  if (筛选.page) 参数.set("page", String(筛选.page));
  if (筛选.pageSize) 参数.set("pageSize", String(筛选.pageSize));
  const 后缀 = 参数.toString() ? `?${参数.toString()}` : "";
  return 发送内部Crm请求<内部Crm用户目录结果>(`/directory${后缀}`, { cache: "no-store" });
}

export function 请求刷新内部Crm用户目录(): Promise<{ 状态: 内部Crm目录状态 }> {
  return 发送内部Crm请求<{ 状态: 内部Crm目录状态 }>("/directory/sync", { method: "POST" });
}

export function 保存内部Crm集成账号(
  输入: 内部Crm集成账号保存输入,
): Promise<{ 凭据状态: 内部Crm凭据状态 }> {
  return 发送内部Crm请求<{ 凭据状态: 内部Crm凭据状态 }>("/credentials", {
    method: "PUT",
    body: JSON.stringify(输入),
  });
}

export function 重试内部Crm同步记录(id: string): Promise<{ id: string; statusCode: string }> {
  return 发送内部Crm请求(`/records/${encodeURIComponent(id)}/retry`, { method: "POST" });
}

export function 更新内部Crm同步状态(
  paused: boolean,
  reason = "",
): Promise<{
  运行状态: 内部Crm同步概览["运行状态"];
}> {
  return 发送内部Crm请求("/state", {
    method: "PUT",
    body: JSON.stringify({ paused, reason }),
  });
}
