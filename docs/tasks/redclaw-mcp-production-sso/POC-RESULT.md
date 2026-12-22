# 赤兔直连 V3 MCP 本地 POC 结果

## 1. 结论

本地 POC 已通过赤兔 `0.6.9` 实际客户端证明以下链路可运行：

```text
mock IAM RS256 令牌（动态客户端编号）
→ apps/mcp 校验签名、签发方、受众、有效期和 mcp:connect
→ issuer + subject 显式映射到 V3 用户 UUID
→ apps/api 每次调用查询 iam.users 并复核启用状态
→ 现有业务数据服务按 V3 用户权限查询 PostgreSQL
→ 返回报备和商机只读摘要
```

该结论只覆盖本地测试环境，不代表生产 IAM、生产证书、生产 443 入口或生产数据范围已经验收。

## 2. 已验证项

1. 动态客户端编号可连接；`V3_MCP_ALLOWED_CLIENTS` 为空时，显式身份映射是授权边界。
2. 令牌中的 `preferred_username` 不参与 V3 身份识别，接口返回数据库用户名。
3. 未映射主体返回 401。
4. 错误签发方、错误受众、过期令牌和缺少 `mcp:connect` 均返回 401。
5. 停用账号在进入业务查询前被拒绝，工具返回 `isError: true`。
6. 真实 MCP HTTP 服务可发现十个真实只读工具。
7. `v3_registration_list` 和 `v3_opportunity_list` 通过真实 API 和本地 PostgreSQL 返回数据。
8. 身份映射文件缺失、JSON 损坏、字段非法、重复主体和一对多绑定均拒绝启动。
9. 原有 MCP 模拟协议、真实工具适配、RedClaw stdio 兼容和 API MCP P0 安全测试通过。
10. 赤兔 `0.6.9` 可通过 Streamable HTTP 完成 2025-era `initialize`、`tools/list` 和 `tools/call`；真实账号上下文、商机和报备查询均成功。

## 3. 验证命令

```bash
npm --workspace @lianruan/mcp run check
npm --workspace @lianruan/mcp run test
npm --workspace @lianruan/api run check
npm --workspace @lianruan/mcp run build
npm --workspace @lianruan/api exec -- vitest run tests/mcp-local-poc.test.ts --maxWorkers=1 --minWorkers=1
npm --workspace @lianruan/api exec -- vitest run tests/mcp-routes.test.ts tests/mcp-p0-security.test.ts tests/mcp-local-poc.test.ts --maxWorkers=1 --minWorkers=1
```

## 4. 本地验证结果

- `apps/mcp` 类型检查通过。
- `apps/mcp` 全量测试：7 个测试文件、28 个用例通过。
- `apps/api` 类型检查通过。
- MCP 相关 API 定向测试：3 个测试文件、7 个用例通过。
- 一体化 POC 使用本地 mock JWKS、真实 API 应用、真实 MCP HTTP 服务、本地 PostgreSQL 和真实只读工具。

### 4.1 赤兔真实客户端实测

- 赤兔版本：`0.6.9`；MCP 客户端标识：`codex-mcp-client/0.2.8`。
- 初始问题：赤兔发送 `initialize` 和协议版本 `2025-06-18`，HTTP 端点只接受 `2026-07-28`，返回 HTTP 400。
- 修复方式：将 Streamable HTTP 的 `legacy` 策略由 `reject` 调整为 `stateless`，同一个 `/mcp` 端点同时服务现代协议和赤兔使用的 2025-era 协议。
- 修复后：`initialize`、`tools/list` 和 `tools/call` 均返回 200，赤兔界面显示 10 个工具。
- 实测模型：`MiMo-V2.6-Pro`。
- 实测账号：测试库启用的超级管理员 `liangwanqi`。
- 实测结果：`v3_current_context`、`v3_opportunity_list`（`limit=3`）和 `v3_registration_list`（`limit=3`）全部成功；商机返回 3 条，报备返回 3 条。
- 商机编号示例：`SJ-20261113-0472`、`SJ-20261113-0471`、`SJ-20261113-0470`。
- 报备编号示例：`KB003-1794550577290-REG-员工本人商机客户`、`KB003-1794550577290-REG-其他渠道商机客户`、`KB003-1794550577290-REG-其他渠道客户`。
- 本次通过本机回环透明代理记录协议请求，代理未改写请求体或响应体，实际业务查询由真实 MCP、真实 API 和本地 PostgreSQL 完成。
- 同名工具风险：模拟服务器和真实服务器同时提供 `v3_current_context` 时，赤兔会按工具名路由并可能命中错误服务。最终验证时已临时停用模拟服务器；正式环境不得同时启用带同名工具的模拟服务。

## 5. 尚未验证

1. 生产 IAM 是否为赤兔签发的现有令牌提供可接受的受众、资源或 Scope；本地 POC 使用 mock IAM。
2. 赤兔实际 OAuth 授权码流程、回调端口、刷新令牌和令牌刷新后的主体稳定性；本地 POC 已验证 Bearer Token、2025-era 握手、工具发现和工具调用，但未验证完整 OAuth 授权码流程。
3. 生产域名 `crmtoai.leagsoft.com` 的 443 入口、Nginx MCP server block 和证书挂载；当前未修改、未开放。
4. 生产 IAM 主体与 V3 用户 UUID 的真实映射清单和首批试点账号。
5. 非超级管理员的真实数据库数据范围一体化验证；本次真实查询使用测试库中启用的超级管理员账号，现有业务范围逻辑未修改。
6. 金额、成本和底价是否严格遵循现有角色字段权限。当前 MCP 摘要固定返回 `amount`，这是生产前必须单独收口的 P0 风险。
7. MCP 工具执行错误只返回中文信息，稳定业务错误码未透传到工具结果。

## 6. 生产前剩余工作

1. 确认生产 IAM 当前令牌的实际 `iss/aud/scope/resource/sub` 形态，并取得试点用户的主体值。
2. 由业务负责人维护试点显式映射文件，完成增删和停用流程。
3. 完成字段级金额、成本和底价权限复核，不以 MCP 自建规则替代 V3 字段权限。
4. 增加非超级管理员的真实数据范围和越权对象 E2E 验收。
5. 把稳定错误码透传到 MCP 工具结果，并补充审计断言。
6. 生产部署前再单独评审 443、证书、Nginx、Compose 和回退演练；本轮不授权这些变更。
7. 正式环境只启用一个 V3 真实 MCP 服务器，禁止与带同名工具的模拟服务器并行启用；配置和验收清单需要固化该约束。

## 7. 回退

本地回退只需撤回 MCP 专用身份映射、HTTP 认证调整、HTTP 旧协议兼容策略和 API 账号门禁；没有数据库迁移。生产运行保持：

```text
V3_MCP_ENABLED=false
V3_MCP_REAL_TOOLS_ENABLED=false
V3_MCP_API_ENABLED=false
```
