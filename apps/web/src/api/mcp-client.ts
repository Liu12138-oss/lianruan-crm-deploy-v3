import { 处理业务会话失效 } from "./auth-client.js";

export interface MCP服务状态 {
  serviceEnabled: boolean;
  apiBridgeEnabled: boolean;
  realToolsEnabled: boolean;
  protocolVersion: string;
  internalPath: string;
  externalHttpsRequired: boolean;
  publicKeyConfigured: boolean;
  serviceKeyConfigured: boolean;
  identityMappingConfigured: boolean;
  localTestMode: boolean;
}

export interface MCP只读工具 {
  code: string;
  name: string;
  description: string;
  readOnly: boolean;
}

export interface MCP审计记录 {
  calledAt: string;
  toolCode: string;
  toolName: string;
  operator: string;
  resultCode: "success" | "failed";
  resultName: string;
}

export interface MCP审计摘要 {
  available: boolean;
  windowHours: number;
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  lastCalledAt: string | null;
  recentCalls: MCP审计记录[];
  notice: string;
}

export interface MCP概览 {
  service: MCP服务状态;
  tools: MCP只读工具[];
  audit: MCP审计摘要;
}

interface 标准接口响应<T> {
  success?: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

const 接口地址 = "/api/integrations/mcp/overview";

export async function 读取MCP概览(): Promise<MCP概览> {
  let 响应: Response;
  try {
    响应 = await fetch(接口地址, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new Error("网络连接失败，请检查网络后重试。");
  }

  const 内容 = (await 响应.json().catch(() => null)) as 标准接口响应<MCP概览> | null;
  if (响应.status === 401) {
    处理业务会话失效();
  }
  if (!响应.ok || !内容?.success || !内容.data) {
    throw new Error(内容?.error?.message || `MCP 接入信息加载失败（HTTP ${响应.status}）。`);
  }
  return 内容.data;
}
