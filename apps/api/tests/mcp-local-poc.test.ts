import crypto from "node:crypto";
import fs from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { 创建测试环境变量 } from "@lianruan/testing";
import { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";

import { 创建应用 } from "../src/index.js";

interface McpHttp服务 {
  server: Server;
  close(): Promise<void>;
}

interface Mcp配置 {
  port: number;
  [key: string]: unknown;
}

interface Mcp模块 {
  readMcpConfig(env: NodeJS.ProcessEnv, args: readonly string[]): Mcp配置;
}

interface Mcp传输模块 {
  启动Http服务(config: Mcp配置): Promise<McpHttp服务>;
}

const 待关闭资源: Array<() => Promise<void>> = [];
const 临时目录列表: string[] = [];

afterEach(async () => {
  await Promise.allSettled(待关闭资源.splice(0).map((关闭) => 关闭()));
  for (const 目录 of 临时目录列表.splice(0)) fs.rmSync(目录, { recursive: true, force: true });
});

describe("赤兔直连V3 MCP本地POC", () => {
  it("动态客户端经显式映射落到V3账号并读取真实只读数据", async () => {
    const 环境 = 创建测试环境变量({
      V3_DELIVERY_AUTH_ENABLED: "true",
      V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
      V3_DELIVERY_AUTH_USERS_JSON: "[]",
    });
    const pool = new Pool({ connectionString: 环境.DATABASE_URL });
    待关闭资源.push(async () => pool.end());

    const 用户 = await pool.query<{ id: string; username: string }>(
      `
      SELECT u.id::text AS id, u.username::text AS username
      FROM iam.users u
      JOIN iam.user_roles ur ON ur.user_id = u.id
      JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
      WHERE u.status_code = 'active' AND r.role_code = 'superadmin'
      ORDER BY u.created_at
      LIMIT 1
      `,
    );
    const 有效用户 = 用户.rows[0];
    if (!有效用户) throw new Error("本地POC未找到启用的超级管理员测试账号。");

    const 停用用户编号 = crypto.randomUUID();
    await pool.query(
      "INSERT INTO iam.users(id, username, display_name, status_code) VALUES($1::uuid, $2, $3, 'disabled')",
      [停用用户编号, `mcp-poc-disabled-${Date.now()}`, "MCP本地POC停用账号"],
    );
    待关闭资源.push(async () => {
      await pool.query("DELETE FROM iam.users WHERE id = $1::uuid", [停用用户编号]);
    });

    const 签发方 = "https://iam.example.com";
    const 资源地址 = "https://crmtoai.leagsoft.com/mcp";
    const 主体 = `redclaw-poc-${Date.now()}`;
    const 停用主体 = `redclaw-poc-disabled-${Date.now()}`;
    const { 公钥文件, 私钥文件 } = 创建主体断言密钥();
    const 身份映射文件 = 写入身份映射([
      { issuer: 签发方, subject: 主体, userId: 有效用户.id },
      { issuer: 签发方, subject: 停用主体, userId: 停用用户编号 },
    ]);

    const iam密钥 = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const 公钥JWK = iam密钥.publicKey.export({ format: "jwk" });
    const jwks服务 = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [{ ...公钥JWK, kid: "poc-key", use: "sig", alg: "RS256" }] }));
    });
    await 监听(jwks服务);
    待关闭资源.push(async () => 关闭服务(jwks服务));

    const api应用 = 创建应用({
      env: {
        ...环境,
        V3_MCP_API_ENABLED: "true",
        V3_MCP_API_PUBLIC_KEY_FILE: 公钥文件,
        V3_MCP_AUDIT_REQUIRED: "true",
      },
    });
    const api服务 = createServer(api应用);
    await 监听(api服务);
    待关闭资源.push(async () => {
      await 关闭服务(api服务);
      await api应用.locals.关闭资源?.();
    });

    const mcpDist = fileURLToPath(new URL("../../mcp/dist/", import.meta.url));
    const { readMcpConfig } = (await import(
      pathToFileURL(path.join(mcpDist, "config.js")).href
    )) as Mcp模块;
    const { 启动Http服务 } = (await import(
      pathToFileURL(path.join(mcpDist, "transports", "http.js")).href
    )) as Mcp传输模块;
    const config = readMcpConfig(
      {
        NODE_ENV: "production",
        V3_MCP_ENABLED: "true",
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
        V3_MCP_BIND_HOST: "127.0.0.1",
        V3_MCP_REAL_TOOLS_ENABLED: "true",
        V3_MCP_API_BASE_URL: `http://127.0.0.1:${读取端口(api服务)}/internal/mcp`,
        V3_MCP_SERVICE_KEY_FILE: 私钥文件,
        V3_MCP_OAUTH_ISSUER: 签发方,
        V3_MCP_OAUTH_RESOURCE: 资源地址,
        V3_MCP_OAUTH_AUDIENCE: 资源地址,
        V3_MCP_OAUTH_JWKS_URL: `http://127.0.0.1:${读取端口(jwks服务)}/jwks`,
        V3_MCP_IDENTITY_MAP_FILE: 身份映射文件,
      },
      [],
    );
    const mcp服务 = await 启动Http服务({ ...config, port: 0 });
    待关闭资源.push(async () => mcp服务.close());

    const 有效令牌 = 签发RS256令牌(iam密钥.privateKey, {
      issuer: 签发方,
      audience: 资源地址,
      subject: 主体,
      clientId: "redclaw-dynamic-client-poc",
    });
    const 工具列表 = await 调用MCP(读取端口(mcp服务.server), 有效令牌, "tools/list", {});
    const 工具名称 = ((工具列表.result as { tools: Array<{ name: string }> }).tools || []).map(
      (工具) => 工具.name,
    );
    expect(工具名称).toHaveLength(10);
    expect(工具名称).toContain("v3_opportunity_list");

    const 上下文 = await 调用工具(读取端口(mcp服务.server), 有效令牌, "v3_current_context", {});
    expect(上下文.structuredContent).toMatchObject({
      user: { userId: 有效用户.id, username: 有效用户.username },
    });

    const 报备 = await 调用工具(读取端口(mcp服务.server), 有效令牌, "v3_registration_list", {
      limit: 3,
    });
    const 报备数据 = 报备.structuredContent.items;
    expect(Array.isArray(报备数据)).toBe(true);
    if (!Array.isArray(报备数据)) throw new Error("报备工具未返回items数组。");
    expect(报备数据.length).toBeGreaterThan(0);

    const 商机 = await 调用工具(读取端口(mcp服务.server), 有效令牌, "v3_opportunity_list", {
      limit: 3,
    });
    const 商机数据 = 商机.structuredContent.items;
    expect(Array.isArray(商机数据)).toBe(true);
    if (!Array.isArray(商机数据)) throw new Error("商机工具未返回items数组。");
    expect(商机数据.length).toBeGreaterThan(0);

    const 停用令牌 = 签发RS256令牌(iam密钥.privateKey, {
      issuer: 签发方,
      audience: 资源地址,
      subject: 停用主体,
      clientId: "redclaw-dynamic-client-poc",
    });
    const 停用响应 = await 调用MCP(
      读取端口(mcp服务.server),
      停用令牌,
      "tools/call",
      { name: "v3_current_context", arguments: {} },
      "v3_current_context",
    );
    expect((停用响应.result as { isError?: boolean }).isError).toBe(true);
    expect(JSON.stringify(停用响应)).toContain("当前MCP用户不存在或不可用");

    const 未映射令牌 = 签发RS256令牌(iam密钥.privateKey, {
      issuer: 签发方,
      audience: 资源地址,
      subject: "unmapped-subject",
      clientId: "redclaw-dynamic-client-poc",
    });
    const 未映射响应 = await 原始MCP请求(读取端口(mcp服务.server), 未映射令牌, "tools/list", {});
    expect(未映射响应.status).toBe(401);
  }, 60_000);
});

function 创建主体断言密钥(): { 公钥文件: string; 私钥文件: string } {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "v3-mcp-poc-"));
  临时目录列表.push(目录);
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const 公钥文件 = path.join(目录, "mcp-public.pem");
  const 私钥文件 = path.join(目录, "mcp-private.pem");
  fs.writeFileSync(公钥文件, publicKey.export({ type: "spki", format: "pem" }));
  fs.writeFileSync(私钥文件, privateKey.export({ type: "pkcs8", format: "pem" }));
  return { 公钥文件, 私钥文件 };
}

function 写入身份映射(
  bindings: Array<{ issuer: string; subject: string; userId: string }>,
): string {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "v3-mcp-poc-map-"));
  临时目录列表.push(目录);
  const 文件 = path.join(目录, "identity-map.json");
  fs.writeFileSync(文件, JSON.stringify({ version: 1, bindings }, null, 2), "utf8");
  return 文件;
}

function 签发RS256令牌(
  privateKey: crypto.KeyObject,
  input: { issuer: string; audience: string; subject: string; clientId: string },
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: "poc-key" }),
    "utf8",
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: input.issuer,
      aud: input.audience,
      sub: input.subject,
      client_id: input.clientId,
      preferred_username: "令牌自报名称不得作为V3身份",
      scope: "mcp:connect",
      resource: input.audience,
      iat: now,
      exp: now + 300,
    }),
    "utf8",
  ).toString("base64url");
  const signature = crypto
    .sign("RSA-SHA256", Buffer.from(`${header}.${payload}`, "utf8"), privateKey)
    .toString("base64url");
  return `${header}.${payload}.${signature}`;
}

async function 调用工具(
  port: number,
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ structuredContent: Record<string, unknown> & { items?: unknown[] } }> {
  const payload = await 调用MCP(port, token, "tools/call", { name, arguments: args }, name);
  const result = payload.result as {
    isError?: boolean;
    structuredContent?: Record<string, unknown> & { items?: unknown[] };
    content?: Array<{ text?: string }>;
  };
  if (result.isError) {
    throw new Error(`MCP工具调用失败：${JSON.stringify(result)}`);
  }
  if (!result.structuredContent) throw new Error("MCP工具未返回结构化内容。");
  return { structuredContent: result.structuredContent };
}

async function 调用MCP(
  port: number,
  token: string,
  method: string,
  params: Record<string, unknown>,
  name?: string,
): Promise<{ result: unknown; error?: unknown }> {
  const response = await 原始MCP请求(port, token, method, params, name);
  if (response.status !== 200) throw new Error(`MCP请求失败，HTTP ${response.status}`);
  const payload = (await response.json()) as { result?: unknown; error?: unknown };
  if (payload.error) throw new Error(`MCP协议错误：${JSON.stringify(payload.error)}`);
  return { result: payload.result };
}

async function 原始MCP请求(
  port: number,
  token: string,
  method: string,
  params: Record<string, unknown>,
  name?: string,
): Promise<Response> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": method,
  };
  if (name) headers["mcp-name"] = name;
  return fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: crypto.randomUUID(),
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "local-poc", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

async function 监听(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

async function 关闭服务(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function 读取端口(server: Server): number {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("未取得本地POC服务端口。");
  return address.port;
}
