import fs from "node:fs";

export interface McpIdentityBinding {
  issuer: string;
  subject: string;
  userId: string;
}

export class McpIdentityMapError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "McpIdentityMapError";
  }
}

const UUID格式 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const 绑定字段 = ["issuer", "subject", "userId"] as const;

export function 加载MCP身份映射(
  文件路径: string,
  预期签发方?: string,
): Map<string, McpIdentityBinding> {
  let 文本: string;
  try {
    文本 = fs.readFileSync(文件路径, "utf8").replace(/^\uFEFF/, "");
  } catch {
    throw new McpIdentityMapError("MCP身份映射文件不存在或不可读取。");
  }

  let 原始数据: unknown;
  try {
    原始数据 = JSON.parse(文本);
  } catch {
    throw new McpIdentityMapError("MCP身份映射文件不是合法JSON。");
  }
  if (!是普通对象(原始数据)) {
    throw new McpIdentityMapError("MCP身份映射文件顶层必须是对象。");
  }
  断言字段集合(原始数据, ["version", "bindings"], "MCP身份映射文件");
  if (原始数据.version !== 1) {
    throw new McpIdentityMapError("MCP身份映射文件version必须为1。");
  }
  if (!Array.isArray(原始数据.bindings) || 原始数据.bindings.length === 0) {
    throw new McpIdentityMapError("MCP身份映射文件bindings必须是非空数组。");
  }

  const 映射 = new Map<string, McpIdentityBinding>();
  const 已绑定用户 = new Set<string>();
  for (const [索引, 原始绑定] of 原始数据.bindings.entries()) {
    const 绑定 = 解析身份绑定(原始绑定, 索引, 预期签发方);
    const 键 = 生成身份映射键(绑定.issuer, 绑定.subject);
    if (映射.has(键)) {
      throw new McpIdentityMapError("MCP身份映射存在重复的issuer与subject组合。");
    }
    if (已绑定用户.has(绑定.userId.toLowerCase())) {
      throw new McpIdentityMapError("同一个V3用户不能绑定多个IAM主体。");
    }

    映射.set(键, 绑定);
    已绑定用户.add(绑定.userId.toLowerCase());
  }
  return 映射;
}

function 解析身份绑定(原始绑定: unknown, 索引: number, 预期签发方?: string): McpIdentityBinding {
  if (!是普通对象(原始绑定)) {
    throw new McpIdentityMapError(`MCP身份映射第${索引 + 1}项必须是对象。`);
  }
  断言字段集合(原始绑定, 绑定字段, `MCP身份映射第${索引 + 1}项`);

  const issuer = 读取必填文本(原始绑定.issuer, `第${索引 + 1}项issuer`);
  const subject = 读取必填文本(原始绑定.subject, `第${索引 + 1}项subject`);
  const userId = 读取必填文本(原始绑定.userId, `第${索引 + 1}项userId`);
  校验签发方(issuer, 索引 + 1);
  if (预期签发方 && issuer !== 预期签发方) {
    throw new McpIdentityMapError(`MCP身份映射第${索引 + 1}项issuer与V3_MCP_OAUTH_ISSUER不一致。`);
  }
  if (!UUID格式.test(userId)) {
    throw new McpIdentityMapError(`MCP身份映射第${索引 + 1}项userId不是合法UUID。`);
  }
  return { issuer, subject, userId };
}

export function 生成身份映射键(issuer: string, subject: string): string {
  return `${issuer}\u0000${subject}`;
}

export function 查询身份映射(
  映射: ReadonlyMap<string, McpIdentityBinding>,
  issuer: string,
  subject: string,
): McpIdentityBinding | null {
  return 映射.get(生成身份映射键(issuer, subject)) || null;
}

function 校验签发方(value: string, 索引: number): void {
  let 地址: URL;
  try {
    地址 = new URL(value);
  } catch {
    throw new McpIdentityMapError(`MCP身份映射第${索引}项issuer不是合法地址。`);
  }
  if (地址.protocol !== "https:" && 地址.protocol !== "http:") {
    throw new McpIdentityMapError(`MCP身份映射第${索引}项issuer必须使用HTTP或HTTPS。`);
  }
  if (地址.username || 地址.password || 地址.search || 地址.hash) {
    throw new McpIdentityMapError(`MCP身份映射第${索引}项issuer不能包含凭据、查询或片段。`);
  }
}

function 读取必填文本(value: unknown, 名称: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new McpIdentityMapError(`MCP身份映射${名称}必须是非空字符串。`);
  }
  return value.trim();
}

function 断言字段集合(
  记录: Record<string, unknown>,
  允许字段: readonly string[],
  名称: string,
): void {
  const 实际字段 = Object.keys(记录).sort();
  const 预期字段 = [...允许字段].sort();
  if (
    实际字段.length !== 预期字段.length ||
    实际字段.some((字段, 索引) => 字段 !== 预期字段[索引])
  ) {
    throw new McpIdentityMapError(`${名称}包含未知或缺失字段。`);
  }
}

function 是普通对象(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
