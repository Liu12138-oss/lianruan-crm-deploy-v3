import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";

import { readMcpConfig } from "../src/config.js";
import { type RunningMcpHttpServer, 启动Http服务 } from "../src/transports/http.js";
import { 创建测试配置 } from "./test-config.js";

let 服务: RunningMcpHttpServer | undefined;
const 临时目录列表: string[] = [];

afterEach(async () => {
  await 服务?.close();
  服务 = undefined;
  for (const 目录 of 临时目录列表.splice(0)) fs.rmSync(目录, { recursive: true, force: true });
});

describe("MCP Streamable HTTP骨架", () => {
  it("只绑定本机并通过单POST端点提供现代协议", async () => {
    const config = {
      ...创建测试配置({
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
      }),
      port: 0,
    };
    服务 = await 启动Http服务(config);
    const address = 服务.server.address();
    if (!address || typeof address === "string") throw new Error("未取得HTTP测试端口。");

    const client = new Client(
      { name: "http-protocol-test", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`)),
    );
    const { tools } = await client.listTools();

    expect(tools).toHaveLength(3);
    await client.close();
  });

  it("兼容赤兔0.6.9使用的2025协议握手", async () => {
    const config = {
      ...创建测试配置({
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
      }),
      port: 0,
    };
    服务 = await 启动Http服务(config);
    const address = 服务.server.address();
    if (!address || typeof address === "string") throw new Error("未取得HTTP测试端口。");

    const client = new Client(
      { name: "redclaw-0.6.9", version: "0.6.9" },
      { versionNegotiation: { mode: "legacy" } },
    );
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`)),
      );
      const { tools } = await client.listTools();

      expect(client.getProtocolEra()).toBe("legacy");
      expect(tools).toHaveLength(3);
    } finally {
      await client.close();
    }
  });

  it("健康检查可用且非MCP路径拒绝", async () => {
    const config = {
      ...创建测试配置({
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
      }),
      port: 0,
    };
    服务 = await 启动Http服务(config);
    const address = 服务.server.address();
    if (!address || typeof address === "string") throw new Error("未取得HTTP测试端口。");

    const health = await fetch(`http://127.0.0.1:${address.port}/health/live`);
    expect(health.status).toBe(200);
    const unknown = await fetch(`http://127.0.0.1:${address.port}/unknown`);
    expect(unknown.status).toBe(404);
  });

  it("远程模式返回受保护资源元数据并拒绝匿名请求", async () => {
    const config = readMcpConfig(
      {
        NODE_ENV: "production",
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
        V3_MCP_BIND_HOST: "0.0.0.0",
        V3_MCP_ALLOW_INTERNAL_HTTP: "true",
        V3_MCP_OAUTH_ISSUER: "https://iam.example.com",
        V3_MCP_OAUTH_RESOURCE: "https://mcp.example.com/mcp",
        V3_MCP_OAUTH_AUDIENCE: "https://mcp.example.com/mcp",
        V3_MCP_OAUTH_JWKS_URL: "https://iam.example.com/.well-known/jwks.json",
      },
      [],
    );
    服务 = await 启动Http服务({ ...config, port: 0 });
    const address = 服务.server.address();
    if (!address || typeof address === "string") throw new Error("未取得HTTP测试端口。");

    const metadata = await fetch(
      `http://127.0.0.1:${address.port}/.well-known/oauth-protected-resource`,
    );
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      resource: "https://mcp.example.com/mcp",
      authorization_servers: ["https://iam.example.com"],
    });

    const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("resource_metadata=");
  });

  it("远程模式接受由受信JWKS签发的逐用户JWT", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const publicJwk = await exportJWK(publicKey);
    publicJwk.kid = "test-key";
    const jwksServer = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, "127.0.0.1", resolve));
    const jwksAddress = jwksServer.address();
    if (!jwksAddress || typeof jwksAddress === "string") throw new Error("未取得JWKS测试端口。");
    const identityMapFile = 写入身份映射([
      {
        issuer: "https://iam.example.com",
        subject: "user-1",
        userId: "11111111-1111-4111-8111-111111111111",
      },
    ]);

    const config = readMcpConfig(
      {
        NODE_ENV: "production",
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
        V3_MCP_BIND_HOST: "0.0.0.0",
        V3_MCP_ALLOW_INTERNAL_HTTP: "true",
        V3_MCP_ALLOWED_CLIENTS: "test-client",
        V3_MCP_OAUTH_ISSUER: "https://iam.example.com",
        V3_MCP_OAUTH_RESOURCE: "https://mcp.example.com/mcp",
        V3_MCP_OAUTH_AUDIENCE: "https://mcp.example.com/mcp",
        V3_MCP_OAUTH_JWKS_URL: `http://127.0.0.1:${jwksAddress.port}/jwks`,
        V3_MCP_IDENTITY_MAP_FILE: identityMapFile,
      },
      [],
    );
    服务 = await 启动Http服务({ ...config, port: 0 });
    const address = 服务.server.address();
    if (!address || typeof address === "string") throw new Error("未取得HTTP测试端口。");

    const token = await new SignJWT({
      client_id: "test-client",
      preferred_username: "alice",
      scope: "mcp:connect",
      resource: "https://mcp.example.com/mcp",
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setIssuer("https://iam.example.com")
      .setAudience("https://mcp.example.com/mcp")
      .setSubject("user-1")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/list",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "remote-test", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { tools: [] } });
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
  });

  it("接受未登记动态客户端，并拒绝未映射、错误签发方、错误受众、过期和缺少Scope的令牌", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const publicJwk = await exportJWK(publicKey);
    publicJwk.kid = "poc-key";
    const jwksServer = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, "127.0.0.1", resolve));
    const jwksAddress = jwksServer.address();
    if (!jwksAddress || typeof jwksAddress === "string") throw new Error("未取得JWKS测试端口。");
    const identityMapFile = 写入身份映射([
      {
        issuer: "https://iam.example.com",
        subject: "mapped-subject",
        userId: "22222222-2222-4222-8222-222222222222",
      },
    ]);
    const config = readMcpConfig(
      {
        NODE_ENV: "production",
        V3_MCP_ENABLED: "true",
        V3_MCP_TRANSPORT: "streamable-http",
        V3_MCP_HTTP_ENABLED: "true",
        V3_MCP_BIND_HOST: "0.0.0.0",
        V3_MCP_ALLOW_INTERNAL_HTTP: "true",
        V3_MCP_OAUTH_ISSUER: "https://iam.example.com",
        V3_MCP_OAUTH_RESOURCE: "https://mcp.example.com/mcp",
        V3_MCP_OAUTH_AUDIENCE: "https://mcp.example.com/mcp",
        V3_MCP_OAUTH_JWKS_URL: `http://127.0.0.1:${jwksAddress.port}/jwks`,
        V3_MCP_IDENTITY_MAP_FILE: identityMapFile,
      },
      [],
    );
    服务 = await 启动Http服务({ ...config, port: 0 });
    const address = 服务.server.address();
    if (!address || typeof address === "string") throw new Error("未取得HTTP测试端口。");

    try {
      const 合法令牌 = await 签发令牌(privateKey, {
        issuer: "https://iam.example.com",
        audience: "https://mcp.example.com/mcp",
        subject: "mapped-subject",
        clientId: "redclaw-dynamic-client-123",
        scope: "mcp:connect",
      });
      expect((await 发送工具列表(address.port, 合法令牌)).status).toBe(200);

      const 未映射令牌 = await 签发令牌(privateKey, {
        issuer: "https://iam.example.com",
        audience: "https://mcp.example.com/mcp",
        subject: "unmapped-subject",
        clientId: "redclaw-dynamic-client-123",
        scope: "mcp:connect",
      });
      expect((await 发送工具列表(address.port, 未映射令牌)).status).toBe(401);

      const 错误签发方令牌 = await 签发令牌(privateKey, {
        issuer: "https://other-iam.example.com",
        audience: "https://mcp.example.com/mcp",
        subject: "mapped-subject",
        clientId: "redclaw-dynamic-client-123",
        scope: "mcp:connect",
      });
      expect((await 发送工具列表(address.port, 错误签发方令牌)).status).toBe(401);

      const 错误受众令牌 = await 签发令牌(privateKey, {
        issuer: "https://iam.example.com",
        audience: "https://other-resource.example.com/mcp",
        subject: "mapped-subject",
        clientId: "redclaw-dynamic-client-123",
        scope: "mcp:connect",
      });
      expect((await 发送工具列表(address.port, 错误受众令牌)).status).toBe(401);

      const 过期令牌 = await 签发令牌(privateKey, {
        issuer: "https://iam.example.com",
        audience: "https://mcp.example.com/mcp",
        subject: "mapped-subject",
        clientId: "redclaw-dynamic-client-123",
        scope: "mcp:connect",
        expiresAt: Math.floor(Date.now() / 1000) - 10,
      });
      expect((await 发送工具列表(address.port, 过期令牌)).status).toBe(401);

      const 缺少范围令牌 = await 签发令牌(privateKey, {
        issuer: "https://iam.example.com",
        audience: "https://mcp.example.com/mcp",
        subject: "mapped-subject",
        clientId: "redclaw-dynamic-client-123",
        scope: "",
      });
      expect((await 发送工具列表(address.port, 缺少范围令牌)).status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
    }
  });
});

function 写入身份映射(
  bindings: Array<{ issuer: string; subject: string; userId: string }>,
): string {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "v3-mcp-http-identity-"));
  临时目录列表.push(目录);
  const 文件 = path.join(目录, "identity-map.json");
  fs.writeFileSync(文件, JSON.stringify({ version: 1, bindings }, null, 2), "utf8");
  return 文件;
}

async function 签发令牌(
  privateKey: CryptoKey,
  input: {
    issuer: string;
    audience: string;
    subject: string;
    clientId: string;
    scope: string;
    expiresAt?: number;
  },
): Promise<string> {
  const token = new SignJWT({
    client_id: input.clientId,
    preferred_username: "令牌中的用户名不参与V3身份映射",
    scope: input.scope,
    resource: "https://mcp.example.com/mcp",
  })
    .setProtectedHeader({ alg: "RS256", kid: "poc-key" })
    .setIssuer(input.issuer)
    .setAudience(input.audience)
    .setSubject(input.subject)
    .setIssuedAt();
  if (input.expiresAt) token.setExpirationTime(input.expiresAt);
  else token.setExpirationTime("5m");
  return token.sign(privateKey);
}

async function 发送工具列表(port: number, token: string): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/list",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "remote-test", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}
