import crypto from "node:crypto";

export const 业务事件目录 = [
  {
    code: "crm.registration.approved",
    name: "客户报备审批通过",
    description: "客户报备从其他状态首次进入已通过状态。",
    aggregateType: "registration",
    eventVersion: 1,
  },
  {
    code: "crm.customer.created",
    name: "客户档案创建",
    description: "客户主数据实际新增后触发。",
    aggregateType: "customer",
    eventVersion: 1,
  },
  {
    code: "crm.customer.updated",
    name: "客户档案更新",
    description: "客户名称、信用代码、联系人、联系方式、归属或负责人等业务字段实际变化后触发。",
    aggregateType: "customer",
    eventVersion: 1,
  },
  {
    code: "crm.opportunity.created",
    name: "商机创建",
    description: "人工创建商机或客户报备通过后自动创建商机成功时触发。",
    aggregateType: "opportunity",
    eventVersion: 1,
  },
  {
    code: "crm.opportunity.updated",
    name: "商机档案更新",
    description: "商机除阶段、终态和跟进以外的业务字段实际变化后触发。",
    aggregateType: "opportunity",
    eventVersion: 1,
  },
  {
    code: "crm.opportunity.stage.changed",
    name: "商机阶段变化",
    description: "商机标准阶段编码实际变化后触发。",
    aggregateType: "opportunity",
    eventVersion: 1,
  },
  {
    code: "crm.opportunity.won",
    name: "商机赢单",
    description: "商机业务状态首次变为赢单时触发。",
    aggregateType: "opportunity",
    eventVersion: 1,
  },
  {
    code: "crm.opportunity.lost",
    name: "商机输单",
    description: "商机业务状态首次变为输单时触发。",
    aggregateType: "opportunity",
    eventVersion: 1,
  },
  {
    code: "crm.opportunity.followup.created",
    name: "商机跟进新增",
    description: "商机跟进记录实际写入成功后触发，不包含跟进附件。",
    aggregateType: "opportunity",
    eventVersion: 1,
  },
  {
    code: "crm.order.confirmed",
    name: "订单确认",
    description: "订单从其他状态首次进入已确认状态时触发。",
    aggregateType: "order",
    eventVersion: 1,
  },
  {
    code: "crm.order.status.changed",
    name: "订单确认后状态变化",
    description: "订单已确认后的履约状态变化，确认动作由订单确认事件单独表达。",
    aggregateType: "order",
    eventVersion: 1,
  },
] as const;

export type 业务事件代码 = (typeof 业务事件目录)[number]["code"];

export type 业务事件定义 = (typeof 业务事件目录)[number];

export interface WebhookActor {
  userId: string;
  username: string;
  displayName: string;
}

export interface WebhookSnapshot {
  eventVersion: number;
  businessNo: string;
  actor: WebhookActor;
  data: Record<string, unknown>;
}

export interface WebhookEnvelope extends WebhookSnapshot {
  eventId: string;
  eventType: string;
  occurredAt: string;
  aggregateType: string;
  aggregateId: string;
}

export interface WebhookSourceEvent {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  occurredAt: Date | string;
  payload: Record<string, unknown>;
}

export const Webhook请求头名称 = {
  eventId: "X-Webhook-Event-Id",
  eventType: "X-Webhook-Event-Type",
  eventVersion: "X-Webhook-Event-Version",
  timestamp: "X-Webhook-Timestamp",
  requestId: "X-Webhook-Request-Id",
  signature: "X-Webhook-Signature",
} as const;

export const Webhook默认允许网段 = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];

export const Webhook最大尝试次数 = 6;

const 业务事件集合 = new Set<string>(业务事件目录.map((事件) => 事件.code));

export function 是业务事件代码(value: string): value is 业务事件代码 {
  return 业务事件集合.has(value);
}

export function 读取业务事件定义(value: string): 业务事件定义 | undefined {
  return 业务事件目录.find((事件) => 事件.code === value);
}

export function 校验Webhook快照(value: unknown): value is WebhookSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const 快照 = value as Record<string, unknown>;
  if (!Number.isInteger(快照.eventVersion) || Number(快照.eventVersion) !== 1) return false;
  if (typeof 快照.businessNo !== "string" || 快照.businessNo.length > 256) return false;
  if (!校验WebhookActor(快照.actor)) return false;
  return Boolean(快照.data && typeof 快照.data === "object" && !Array.isArray(快照.data));
}

export function 校验WebhookActor(value: unknown): value is WebhookActor {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actor = value as Record<string, unknown>;
  return (
    typeof actor.userId === "string" &&
    typeof actor.username === "string" &&
    typeof actor.displayName === "string" &&
    actor.userId.length <= 128 &&
    actor.username.length <= 128 &&
    actor.displayName.length <= 256
  );
}

export function 组装Webhook信封(来源: WebhookSourceEvent, 快照: WebhookSnapshot): WebhookEnvelope {
  if (!是业务事件代码(来源.eventType)) throw new Error("发件箱事件类型不在 Webhook 事件目录内。");
  if (!校验Webhook快照(快照)) throw new Error("Webhook 快照结构不合法。");
  const occurredAt =
    来源.occurredAt instanceof Date
      ? 来源.occurredAt.toISOString()
      : new Date(来源.occurredAt).toISOString();
  return {
    eventId: 来源.eventId,
    eventType: 来源.eventType,
    eventVersion: 快照.eventVersion,
    occurredAt,
    aggregateType: 来源.aggregateType,
    aggregateId: 来源.aggregateId,
    businessNo: 快照.businessNo,
    actor: 快照.actor,
    data: 快照.data,
  };
}

export function 计算Webhook签名(
  密钥: string,
  时间戳: string,
  请求编号: string,
  原始请求体: string | Buffer,
): string {
  return crypto
    .createHmac("sha256", 密钥)
    .update(`${时间戳}\n${请求编号}\n`)
    .update(原始请求体)
    .digest("hex");
}

export function 计算Webhook载荷摘要(原始请求体: string | Buffer): string {
  return crypto.createHash("sha256").update(原始请求体).digest("hex");
}

export function 读取Webhook重试等待毫秒(已执行尝试次数: number): number | null {
  const 等待秒数 = [30, 120, 600, 3600, 21600][Math.max(0, 已执行尝试次数 - 1)];
  return 等待秒数 === undefined ? null : 等待秒数 * 1000;
}

export function 构建Webhook试发信封(参数: {
  testId: string;
  occurredAt: Date | string;
  targetId: string;
  targetName: string;
}): WebhookEnvelope {
  const occurredAt =
    参数.occurredAt instanceof Date
      ? 参数.occurredAt.toISOString()
      : new Date(参数.occurredAt).toISOString();
  return {
    eventId: 参数.testId,
    eventType: "webhook.test",
    eventVersion: 1,
    occurredAt,
    aggregateType: "opportunity",
    aggregateId: 参数.targetId,
    businessNo: `TEST-${参数.testId}`,
    actor: { userId: "", username: "", displayName: "系统" },
    data: {
      test: true,
      message: "业务事件外发连通性与签名测试，不包含真实业务数据。",
      target: { targetId: 参数.targetId, targetName: 参数.targetName },
      audit: { action: "webhook.test", changedFields: [], occurredAt },
    },
  };
}

export function 校验Webhook目标地址(参数: {
  protocol: string;
  ip: string;
  port: number;
  path: string;
  allowedCidrs?: string[];
}): { valid: boolean; message: string; normalizedIp?: string } {
  if (参数.protocol !== "http" && 参数.protocol !== "https") {
    return { valid: false, message: "目标协议只允许 http 或 https。" };
  }
  const 解析IP = 解析IPv4(参数.ip);
  if (!解析IP) return { valid: false, message: "目标地址必须是 IPv4 字面量，不能填写域名。" };
  if (!Number.isInteger(参数.port) || 参数.port < 1 || 参数.port > 65535) {
    return { valid: false, message: "目标端口必须是 1 至 65535 的整数。" };
  }
  const 路径问题 = 校验Webhook路径(参数.path);
  if (路径问题) return { valid: false, message: 路径问题 };
  if (是禁止的WebhookIP(解析IP)) {
    return { valid: false, message: "目标地址不能使用回环、链路本地、组播或保留地址。" };
  }
  const 允许网段 = 参数.allowedCidrs?.length ? 参数.allowedCidrs : Webhook默认允许网段;
  const 网段列表 = 允许网段.map(解析CIDR);
  if (网段列表.some((网段) => !网段)) {
    return { valid: false, message: "允许网段配置不合法，请检查 WEBHOOK_ALLOWED_CIDRS。" };
  }
  if (!网段列表.some((网段) => 网段 && 网段包含(网段, 解析IP))) {
    return { valid: false, message: "目标地址不在允许的内网网段内。" };
  }
  return { valid: true, message: "", normalizedIp: 格式化IPv4(解析IP) };
}

export function 构建Webhook目标地址(参数: {
  protocol: "http" | "https";
  ip: string;
  port: number;
  path: string;
}): string {
  return `${参数.protocol}://${参数.ip}:${参数.port}${参数.path}`;
}

export function 校验Webhook路径(路径: string): string | null {
  if (!路径.startsWith("/")) return "目标路径必须以 / 开头。";
  if (路径.length > 2048) return "目标路径不能超过 2048 个字符。";
  if (/[?#\\]/.test(路径) || 包含Webhook控制字符(路径)) {
    return "目标路径不能包含查询参数、片段或控制字符。";
  }
  if (路径.split("/").some((片段) => 片段 === "..")) return "目标路径不能包含上级目录。";
  return null;
}

function 包含Webhook控制字符(value: string): boolean {
  for (const 字符 of value) {
    const 编码 = 字符.codePointAt(0) ?? 0;
    if (编码 <= 0x1f || 编码 === 0x7f) return true;
  }
  return false;
}

export function 解析IPv4(value: string): number | null {
  const 片段 = String(value || "").split(".");
  if (片段.length !== 4) return null;
  let 结果 = 0;
  for (const 部分 of 片段) {
    if (!/^\d{1,3}$/.test(部分)) return null;
    const 数值 = Number(部分);
    if (数值 < 0 || 数值 > 255) return null;
    结果 = 结果 * 256 + 数值;
  }
  return 结果 >>> 0;
}

export function 格式化IPv4(value: number): string {
  return [24, 16, 8, 0].map((位移) => (value >>> 位移) & 255).join(".");
}

interface 解析后CIDR {
  网络地址: number;
  掩码: number;
}

function 解析CIDR(value: string): 解析后CIDR | null {
  const [地址, 前缀文本] = String(value || "").split("/");
  const 网络地址 = 解析IPv4(地址 || "");
  if (网络地址 === null || !/^\d{1,2}$/.test(前缀文本 || "")) return null;
  const 前缀 = Number(前缀文本);
  if (前缀 < 0 || 前缀 > 32) return null;
  const 掩码 = 前缀 === 0 ? 0 : (0xffffffff << (32 - 前缀)) >>> 0;
  return { 网络地址: (网络地址 & 掩码) >>> 0, 掩码 };
}

function 网段包含(网段: 解析后CIDR, 地址: number): boolean {
  return (地址 & 网段.掩码) >>> 0 === 网段.网络地址;
}

function 是禁止的WebhookIP(地址: number): boolean {
  const 首段 = 地址 >>> 24;
  if (首段 === 0 || 首段 === 127 || 首段 >= 224) return true;
  if ((地址 & 0xffff0000) >>> 0 === 0xa9fe0000) return true;
  if (地址 === 0xa9fea9fe) return true;
  return false;
}
