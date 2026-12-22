# V3 受控只读 MCP 服务

本应用实现 MCP `2026-07-28`。stdio 和 Streamable HTTP 入口同时兼容赤兔 0.5.22、0.6.9 使用的 2025-era `initialize` 握手；HTTP 的 2025 流量按无状态逐请求服务，现代客户端仍走 `2026-07-28` 的 `server/discover`。默认只提供模拟工具；启用真实工具后通过内部 API 读取 V3 数据，不连接数据库、不执行写操作，也不改变 V3 业务状态。

## 当前能力

- `server/discover`
- `tools/list`
- `tools/call`
- stdio 传输
- 本机 Streamable HTTP 骨架
- Streamable HTTP 兼容 `2025-06-18` 的 `initialize` 握手
- 三个模拟工具：
  - `v3_current_context`
  - `v3_product_search`
  - `v3_registration_list`

所有工具均为只读，声明 `readOnlyHint`、`destructiveHint`、`idempotentHint` 和 `openWorldHint`，并提供严格输入、输出 JSON Schema。

## 构建和测试

```bash
npm --workspace @lianruan/mcp run build
npm --workspace @lianruan/mcp run check
npm --workspace @lianruan/mcp run test
npm --workspace @lianruan/mcp run test:protocol
npm --workspace @lianruan/mcp run test:redclaw
```

## RedClaw 本地配置

RedClaw 首期使用 stdio：

```text
名称：lianruan-v3-mcp-internal
传输：STDIO
启动命令：node
参数：/绝对路径/lianruan-crm-deploy-v3/apps/mcp/dist/server.js --transport stdio
工具超时：60 秒或以上
环境变量：
  V3_MCP_ENABLED=true
  V3_MCP_TRANSPORT=stdio
  V3_MCP_LOCAL_TEST_MODE=true
  V3_MCP_LOCAL_TEST_USER=internal-demo
```

渠道模拟用户使用独立服务进程，环境变量改为 `V3_MCP_LOCAL_TEST_USER=channel-demo`。不得在同一进程中混用两个测试用户。

同一赤兔工作区不要同时启用模拟服务器和真实服务器中的同名工具。赤兔按工具名路由，同名工具会导致运行时优先命中其中一个，表现为“不支持”或调用结果来自错误服务器。本地联调真实服务时应临时停用模拟服务器。

`V3_MCP_LOCAL_TEST_MODE` 只允许在 `NODE_ENV=test` 或 `NODE_ENV=development` 时启用，生产启动会直接失败。

## 本机 HTTP

阶段一只允许绑定 `127.0.0.1`：

```bash
V3_MCP_ENABLED=true \
V3_MCP_TRANSPORT=streamable-http \
V3_MCP_HTTP_ENABLED=true \
V3_MCP_LOCAL_TEST_MODE=true \
V3_MCP_LOCAL_TEST_USER=internal-demo \
NODE_ENV=development \
node apps/mcp/dist/server.js --transport streamable-http
```

外部 MCP 在 HTTPS 就绪前保持关闭。容器内部明文 HTTP 必须显式设置 `V3_MCP_ALLOW_INTERNAL_HTTP=true`，且只能位于独立 `mcp_net`，不得发布宿主机公网端口。

## 安全边界

- 模拟模式不读取真实业务数据；真实模式只能通过 `apps/api` 内部只读接口读取。
- 不持有数据库、Redis 主状态或 Docker 凭据。
- 不接受客户端传入的用户、角色、渠道、区域或数据范围。
- 不实现写工具、任意 SQL、文件读取或命令执行。
- stdout 只用于 MCP 协议消息，日志只写 stderr。

## 真实只读工具

真实模式必须配置 `V3_MCP_REAL_TOOLS_ENABLED=true`、`V3_MCP_API_BASE_URL` 和 Ed25519 私钥文件。本地联调还需要真实测试用户的 `V3_MCP_LOCAL_TEST_USER_ID`、`V3_MCP_LOCAL_TEST_USERNAME`；生产和远程模式使用 OAuth/IAM JWT 主体，不读取本地测试身份覆盖。

真实模式注册十个只读工具，内部 API 使用 `X-V3-MCP-Principal` Ed25519 签名断言、60秒有效期和 `jti` 防重放。远程HTTP使用 OAuth 2.1 Bearer JWT、JWKS、issuer、audience 和客户端/用户白名单；外部HTTPS未就绪时保持关闭。

## 远程 OAuth 与显式身份映射

对于没有专用客户端、客户端行为不可控的 MCP 接入方，远程模式不再依赖固定 `client_id`。OAuth 令牌验签后必须按 `issuer + subject` 查询显式映射，禁止使用令牌中的用户名、邮箱或手机号猜测 V3 账号。

配置：

```text
V3_MCP_OAUTH_ISSUER=https://iam.example.com
V3_MCP_OAUTH_RESOURCE=https://crmtoai.leagsoft.com/mcp
V3_MCP_OAUTH_AUDIENCE=https://crmtoai.leagsoft.com/mcp
V3_MCP_OAUTH_JWKS_URL=https://iam.example.com/.well-known/jwks.json
V3_MCP_IDENTITY_MAP_FILE=/app/secrets/mcp_identity_map.json
```

映射文件格式：

```json
{
  "version": 1,
  "bindings": [
    {
      "issuer": "https://iam.example.com",
      "subject": "iam-subject-001",
      "userId": "00000000-0000-4000-8000-000000000101"
    }
  ]
}
```

约束：

- `issuer + subject` 必须唯一，同一个 V3 用户不得绑定多个 IAM 主体。
- 文件不存在、JSON 损坏、字段非法或重复映射时启动失败，不降级放行。
- `V3_MCP_ALLOWED_CLIENTS` 为空时，以显式映射名单作为授权边界，允许使用动态客户端编号；配置非空时仍必须命中附加客户端白名单。
- `V3_MCP_ALLOWED_USERS` 和 `V3_MCP_DENIED_USERS` 在显式映射模式下使用 V3 用户 UUID；默认 `*` 不额外收紧。
- `/internal/mcp` 每次调用都会实时查询 `iam.users`，账号停用、锁定或不存在时在进入业务查询前拒绝。

## 本地一体化 POC

先构建 MCP 产物，再运行真实 PostgreSQL、真实 API、真实 MCP HTTP 和十个真实工具的集成测试：

```bash
npm --workspace @lianruan/mcp run build
npm --workspace @lianruan/api exec -- vitest run tests/mcp-local-poc.test.ts --maxWorkers=1
```

该测试覆盖动态客户端、显式映射、未映射主体、停用账号、十个工具发现、报备和商机真实查询。测试使用本地 mock JWKS，不连接生产 IAM，不使用生产证书。
