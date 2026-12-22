# CRM 业务事件外发 Webhook 交付报告

> 交付日期：2026-11-12；联调状态更新：2026-11-13；依赖安全修复更新：2026-11-16；生产受控开通：2026-11-16。生产环境 `10.20.3.10` 的本次开通记录见 5.5.1，覆盖文中此前“生产未访问、未核验”的描述。

## 1. 交付结论

Webhook 功能已完成开发并部署到测试环境：

- API、Webhook Worker、消息 Worker 和 Nginx 均运行正常，数据库迁移共 84 个版本。
- 后端镜像为 `lianruan-crm-v3-api:3.0.0-stage10.20261112-webhook-r1`。
- Worker 镜像为 `lianruan-crm-v3-worker:3.0.0-stage10.20261112-webhook-r1`。
- 前端镜像为 `lianruan-crm-v3-nginx:3.0.0-stage10.20261112-webhook-r2`。
- 正式管理页为 `/admin/webhook-integration`，入口为“管理配置 → 业务事件外发”，仅超级管理员可见。
- 部署当日全局外发保持关闭，11 类事件均未勾选，目标数为 0，投递事实数为 0；这是部署初始状态，后续人工配置见下文。

截至 2026-11-13 的当前联调状态如下：

- 第三方目标“渠道项目交付平台”已创建，编号为 `916366e9-0c95-4f63-a803-407376a45fcd`，地址为 `http://10.10.3.191:8080/api/integrations/crm/events`，当前状态为 `disabled`。
- 对方提供的 HMAC 共享密钥已通过管理接口写入目标，服务端使用 AES-256-GCM 加密保存，接口仅显示 `secretConfigured=true`、`secretVersion=1`；本报告不记录密钥明文。
- 全局外发已由用户 `liulonghai` 于 `2026-11-13 13:55:38 +08:00` 手动开启。
- 当前启用目标数为 0，启用事件数为 0/11，待投递、最终失败和契约错误均为 0；没有发生业务事件外发。
- 对方确认接收路由已实现但尚未开启；从测试环境实测该路径仍返回 `404`，因此真实试发与业务投递继续等待对方开启路由。
- 2026-11-16 已完成生产运行时严重和高危依赖处置：`npm audit --omit=dev` 为 0 漏洞，全仓 `npm audit` 为 0 严重、0 高危；当前工作区全量门禁通过，但尚未用该版本重新构建镜像或部署测试环境。

## 2. 已实现能力

### 2.1 业务事件

首期支持 11 类事件：

| 事件代码                           | 触发条件                                     |
| ---------------------------------- | -------------------------------------------- |
| `crm.registration.approved`        | 客户报备从其他状态首次进入已通过状态         |
| `crm.customer.created`             | 客户主数据实际新增                           |
| `crm.customer.updated`             | 客户业务字段实际变化                         |
| `crm.opportunity.created`          | 人工创建商机或报备通过后自动创建商机成功     |
| `crm.opportunity.updated`          | 商机除阶段、终态和跟进以外的业务字段实际变化 |
| `crm.opportunity.stage.changed`    | 商机标准阶段编码实际变化                     |
| `crm.opportunity.won`              | 商机业务状态首次变为赢单                     |
| `crm.opportunity.lost`             | 商机业务状态首次变为输单                     |
| `crm.opportunity.followup.created` | 商机跟进记录实际写入成功                     |
| `crm.order.confirmed`              | 订单首次进入已确认状态                       |
| `crm.order.status.changed`         | 订单确认后的履约状态变化                     |

事件在业务事务内写入 `ops.outbox_events`，快照固化在 `payload_json.webhookSnapshot`。投递与重试只读取该不可变快照，不重新查询业务表。载荷只包含最新值，不包含字段旧值、完整扩展 JSON、合同附件、报备附件、跟进附件、文件路径或临时下载凭证。

### 2.2 管理与投递

- 超级管理员可手动勾选事件类型，支持任意子集；保存后持久化，勾选或取消勾选均不补发历史事件。
- 可维护多个内网 IP 目标；每个目标的协议、IP、端口、路径和密钥独立配置。
- 同一事件广播给所有当前符合生效时间且启用的目标；每个“事件 × 目标”有独立投递事实、尝试次数、下次重试和暂停状态。
- 支持目标新增、编辑、启用、停用、暂停、恢复、密钥轮换和单目标试发。
- 支持按事件编号、目标、事件类型、状态和时间筛选投递记录，并查看脱敏后的尝试详情。
- 重试间隔为 30 秒、2 分钟、10 分钟、1 小时和 6 小时，总尝试次数 6；`2xx` 成功，`3xx` 不跟随，可重试错误和不可重试错误分类处理。
- 同一目标连续 5 次完整投递最终失败后自动暂停，成功投递清零连续失败次数；自动暂停只能由超级管理员手动恢复。
- 全局关闭、目标暂停或事件取消勾选时，不新建事实；已建立但未完成的事实在恢复后继续，不补发暂停期间事件。
- 业务事务不等待第三方响应；第三方不可用不会回滚客户、报备、商机或订单。

### 2.3 安全与权限

- 所有管理接口仅允许超级管理员访问；写接口校验同源、二次确认和字段白名单。
- 目标密钥使用 AES-256-GCM 加密保存，接口、日志、审计和错误摘要不回显明文；编辑时密钥留空表示保持原值。
- 请求使用每目标独立 HMAC-SHA256、时间戳和请求编号；接收方可按接口契约验签。
- 目标只接受允许网段内的 IPv4 字面量，拒绝域名、回环、链路本地、云元数据地址、用户信息、查询参数、URL 片段和重定向。
- HTTPS 始终验证证书；HTTP 目标在页面持续显示明文风险提示，不关闭 HMAC 或日志脱敏。

## 3. 关键实现位置

- 事件目录、快照和业务事件写入：`apps/api/src/webhook-events.ts`、`packages/shared/src/outbound-webhook.ts`
- 管理接口：`apps/api/src/webhook-routes.ts`
- 设置、目标、投递事实和查询：`apps/api/src/webhook-store.ts`
- 独立任务进程：`apps/worker/src/webhook-main.ts`、`apps/worker/src/webhook-worker.ts`
- 密钥加密：`packages/config/src/webhook-secrets.ts`
- 正式 Vue 页面：`apps/web/src/features/platform/WebhookIntegrationPage.vue`
- 前端 API 客户端：`apps/web/src/api/webhook-client.ts`
- 路由与菜单：`apps/web/src/router/index.ts`、`apps/web/src/shared/navigation/admin-navigation.ts`
- 数据库迁移与回滚：`database/migrations/20261112_S10_040_业务事件外发Webhook.sql`、`database/migrations/20261112_S10_040_业务事件外发Webhook.rollback.sql`
- 第三方接口契约：`docs/integrations/业务事件外发Webhook接口契约.md`

## 4. 测试环境部署记录

### 4.1 组件

| 组件           | 镜像或状态                                                       |
| -------------- | ---------------------------------------------------------------- |
| API 1          | `lianruan-crm-v3-api:3.0.0-stage10.20261112-webhook-r1`，健康    |
| API 2          | `lianruan-crm-v3-api:3.0.0-stage10.20261112-webhook-r1`，健康    |
| Webhook Worker | `lianruan-crm-v3-worker:3.0.0-stage10.20261112-webhook-r1`，健康 |
| 消息 Worker    | 同一 Worker 镜像，关键、集成、维护任务均健康                     |
| Nginx          | `lianruan-crm-v3-nginx:3.0.0-stage10.20261112-webhook-r2`，健康  |
| PostgreSQL     | `postgres:16.4-alpine`，84 个迁移版本                            |

### 4.2 前端静态资源

- 页面入口：`index-CBc-Lmwt.js`
- 入口 SHA-256：`d502324cd7b49a171d9eaec554dc7cff58e80c420e5db7b540febd11515d51b8`
- Webhook 页面 JS：`WebhookIntegrationPage-nCcl5GZ_.js`
- Webhook 页面 JS SHA-256：`8552f27cc71a9478a401e7ece404285e4c8766eb588140cdc76cc1da5c7ee193`
- Webhook 页面 CSS：`WebhookIntegrationPage-CLQWjADH.css`
- Webhook 页面 CSS SHA-256：`e2111768655003a90e8442c097a313308d23eb2116cd1d8bd0212d4671f8bfa5`
- `index.html` SHA-256：`1195bd9a9001fa2bfc9eca00381d5e65c2bf8c2f9031bb71c3d9205975c93e26`

上述摘要与测试环境镜像内静态文件逐项一致。

### 4.3 备份与发布目录

- 后端部署前备份：`/opt/lianruan-crm-v3/backups/webhook-r1-20261112-121334`
- 前端部署前备份：`/opt/lianruan-crm-v3/backups/webhook-r2-20261112-122706`
- 前端薄镜像发布目录：`/opt/lianruan-crm-v3/releases/webhook-r2-20261112-122706`
- 前端薄镜像只替换 `/usr/share/nginx/html`，基础镜像为部署前的 `3.0.0-stage10.20261112-region-select-r1`。

## 5. 验证结果

### 5.1 已通过

- 2026-11-16 当前工作区重新执行 `npm run verify` 全量通过：PostgreSQL 测试库准备、Prettier、Lint 与类型检查、全部工作区测试、E2E、生产构建和构建产物敏感信息扫描均成功。
- 测试统计：API 43 个测试文件、298 项（291 通过、7 跳过）；MCP 7 个测试文件、28 项；Worker 11 个测试文件、85 项（74 通过、11 跳过）；Web 65 个测试文件、320 项；E2E 桌面与移动共 60 项，全部通过。
- 随机失败修复：API 测试依赖 `supertest` 升级到 `7.3.2`，消除旧版临时服务器生命周期竞态；离职交接 Worker 测试区域名称增加随机后缀，避免唯一约束冲突；E2E 补齐统一消息、平台投递、商机归属、报价试算和旧版管理页依赖接口的模拟。未修改鉴权、权限和业务校验。
- Webhook 接口、管理存储和 Worker 关键测试已包含在上述全量测试中并通过。
- Web、API、Worker 类型检查、生产构建和构建产物敏感信息扫描通过。
- 测试环境 `/health/live` 和 `/health/ready` 均返回 `200`，依赖 PostgreSQL、Redis 和配置检查正常。
- `/admin`、`/admin/webhook-integration` 和 Webhook 页面 JS/CSS 均返回 `200`。
- 部署当日使用超级管理员真实登录后，页面正常加载，无浏览器控制台错误或失败请求；页面显示全局关闭、启用目标 0、11 类事件均未勾选、投递记录为空。
- 部署当日管理概览接口 `/api/integrations/webhooks/overview` 返回 `200`；数据库核对全局开关为 `false`、启用事件 0、目标 0、投递事实 0；81 条历史消费事实均为 `ignored`，未产生对外投递。
- Webhook Worker 最近日志无报错，启动日志中的目标密钥和数据库凭据已掩码。

### 5.2 未执行

- 面向 `http://10.10.3.191:8080/api/integrations/crm/events` 的真实试发和业务事件投递：对方说明接收路由已实现但尚未开启，测试环境实测路径返回 `404`；HMAC 密钥已提供并加密保存，但双方签名一致性仍待真实请求验证。
- 3 个目标、每秒 10 个事件持续 5 分钟的性能压测，以及 10 万条投递事实下的列表查询 P95 验收。
- 完整的第三方安全渗透测试。
- 当前工作区已完成全量门禁，但尚未用该版本重新构建镜像并部署到测试环境；测试环境仍运行 `3.0.0-stage10.20261112-webhook-r1` API/Worker 和 `webhook-r2` Nginx。依赖漏洞项已在本轮完成处置，不属于剩余未执行项。

以上未执行项不能标记为通过，也不影响测试环境功能部署；其中真实联调是上线前必须完成的阻断项。

### 5.3 目标网络探测

- 探测来源：测试环境 `10.9.86.66`。
- 目标：`http://10.10.3.191:8080/api/integrations/crm/events`。
- `GET`、`OPTIONS` 与 `HEAD` 均返回 `404 Not Found`，响应头为 `Server: nginx/1.27.5`，响应体为 `{"detail":"Not Found"}`。
- 端口连接耗时约 3 毫秒，说明目标主机和 8080 端口可达；当前问题集中在接收路由或路径前缀，不是网络不可达。
- 未发送业务事件、试发请求或 HMAC 签名请求。

### 5.4 当前配置状态（2026-11-13 只读复核）

- `/api/integrations/webhooks/overview` 返回 `200`，Webhook Worker、目标密钥加密配置和数据库访问均可用。
- 目标 `916366e9-0c95-4f63-a803-407376a45fcd` 的状态为 `disabled`，停用原因为“新增目标默认停用，请先试发”；`secretConfigured=true`，`secretVersion=1`，尚未产生最近 HTTP 状态或错误摘要。
- 全局开关为开启状态，生效时间为 `2026-11-13T05:55:38.719Z`（北京时间 `13:55:38`），由用户手动设置，本轮未改变该选择。
- 启用目标数为 0，启用事件数为 0/11，待投递数、最终失败数和契约错误数均为 0；目标停用且事件未勾选，因此全局开关开启不会产生外发。
- 当前仍未执行真实试发，后续以对方开启接收路由为前提；不得在路由未开启时反复发送业务请求。

### 5.5 生产准入复核与依赖安全修复（2026-11-16 更新）

结论：严重和高危依赖已处置，当前分支仍不具备直接更新生产的条件。剩余阻断项与对方接收路由无关，主要是发布版本收敛、生产基线核验和未完成的上线门禁。

- 2026-11-16 重新执行 `npm run verify` 通过，覆盖 PostgreSQL 生产同构迁移、格式、Lint、类型检查、全部工作区测试、E2E、生产构建和产物敏感信息扫描。
- Web、API、Worker、MCP 类型检查与构建通过；`npm ci --omit=dev --dry-run` 和完整 `npm ci --dry-run` 均通过，锁文件可用于生产安装。
- 修复前 `npm audit --omit=dev` 为 23 个漏洞，其中 2 个严重、12 个高危、9 个中危；修复后生产依赖为 0 漏洞。
- 修复后全仓 `npm audit` 为 0 严重、0 高危、13 个中危；13 个中危全部位于 `@typescript-eslint`、`vue-tsc`、`minimatch` 等开发/测试工具链，不进入生产运行时镜像，后续 CI 维护仍需继续收敛。
- `express@5.3.0` 与传递依赖 `proxy-addr@2.0.8` 修复伪造来源 IP 风险；该风险会影响开放接口 IP 白名单、登录失败限流和审计来源 IP。
- `body-parser@2.4.0` 修复压缩请求体尾随字节导致的拒绝服务；`multer@2.5.0` 修复 multipart 拒绝服务、文件描述符泄漏、磁盘残留和大小限制绕过竞态，影响文件上传与导入链路。
- MCP SDK 升级为 `@modelcontextprotocol/node@2.1.2`、`@modelcontextprotocol/server@2.4.0`、`@modelcontextprotocol/client@2.4.0`，修复 HTTP 请求体和 JSON-RPC 批处理无上限、跨客户端消息串流及 Bearer 令牌跨服务接受风险。
- `zod@4.6.7` 修复超大约束集合导致的内存耗尽；`xlsx` 切换到 SheetJS 官方 CDN 分发的 `0.20.3`，修复 npm registry `0.18.5` 无官方补丁的问题。中文 `.xlsx`、`.xls` 临时文件往返验证通过；如生产需要导入特殊字符集的旧版 `.xls`，仍需使用真实样本抽验。
- `vue@3.5.45`、`vite@6.4.6`、`happy-dom@21.0.4` 以及传递依赖 `hono@4.13.18`、`@hono/node-server@2.1.8` 已升级；Web 测试与构建工具已迁入 `devDependencies`，不进入生产运行时依赖。
- 开发工具链升级 `vitest@4.1.12`、`brace-expansion` 和 `js-yaml`，消除测试运行器原型污染/远程代码执行及命令行拒绝服务风险；同步移除 Vitest 4 已删除的 `--minWorkers` 参数。
- API 回归测试同步修正两处测试夹具：`IMP-08` 根据可选历史来源动态生成 PostgreSQL 参数编号，`quote-profit-routes` 将生效时间设置为 1 分钟前以消除 Docker 数据库毫秒级时钟竞争。未修改生产业务逻辑。
- 当前工作树仍混合多个并行功能，尚未形成仅包含 Webhook 的发布提交、标签或可复现离线包；不能把当前混合工作树直接制作为生产升级包。
- 数据库迁移正向执行、独立回滚、回滚幂等和回滚后重新正向迁移均已在隔离测试库通过；生产环境 `10.20.3.10` 的当前版本、迁移版本和配置基线尚未核验。
- 性能压测、完整第三方安全渗透测试和上线审批仍未完成。

### 5.5.1 生产受控开通记录（2026-11-16）

- 生产环境 `10.20.3.10` 已核验：API、Webhook Worker、Nginx、PostgreSQL 和 Redis 容器正常；发布前 API 基线版本为 `3.0.0-stage10.20261113-mcp-webhook-ui-r1`。
- 接收端 `http://10.10.3.191:8080/api/integrations/crm/events` 已从测试环境访问时的 `404` 变为可用；生产服务器访问未签名请求返回 `401`，说明来源 IP 已放行，签名校验已生效。
- 已通过正式管理接口创建“渠道项目交付平台”目标，目标编号为 `7882baf4-a17e-40ba-99e6-d70013228416`，HMAC 密钥已加密保存，未在文档、日志和回复中记录明文。
- 自动化试发记录因本地试发信封使用 `aggregateType=webhook_target` 被接收端以 `HTTP 400` 拒绝；接收端返回“aggregateType 不在契约取值范围内”。改用合法 `aggregateType=opportunity` 的 `webhook.test` 合成事件后，接收端返回 `200`、`accepted=true`、`status=ignored`，未写入真实业务数据。
- 已按“目标 → 事件 → 全局”的顺序完成生产开通：目标状态为 `enabled`，全局开关生效时间为 `2026-11-16 11:31:56 +08:00`；当前启用事件为 `crm.registration.approved`、`crm.opportunity.created`、`crm.opportunity.won`、`crm.opportunity.lost`、`crm.order.confirmed`，共 5 个。
- 开通后复核：启用目标 1 个、待投递 0、最终失败 0、契约错误 0；开通生效后尚未产生真实业务事件投递记录。启用前历史事件不补发。
- 生产 `admin` 超级管理员账号仍标记为必须修改密码；开通操作使用现有超级管理员登录态完成，建议立即轮换默认密码并复核管理员账号安全。
- 本次已定位并修复管理页试发固定失败：试发信封原使用接收端不接受的 `aggregateType=webhook_target`，接收端返回 `HTTP 400`；源码已改为契约允许的 `aggregateType=opportunity`，并补充共享包断言。共享包 28 项测试、API Webhook 单元测试和 Worker Webhook 单元测试均通过。
- 生产采用派生 API 镜像最小热修，未重建 Worker、Nginx，也未修改数据库、目标、事件和全局开关。新镜像为 `lianruan-crm-v3-api:3.0.0-stage10.20261116-webhook-testfix-r1`，镜像编号为 `sha256:8dd01d972c734ee060abf516a3b76a3a12e52e9336d804ab2e70653fcb855e30`；发布前旧镜像编号为 `sha256:485e97a4626c6122cd348646387b0e0dbe8dee7468dfc1e9ed0a95b33c00e12f`。`api-1`、`api-2` 依次重建并均为 `healthy`，两者 `/health/ready` 均返回 `200`，容器内共享包 SHA-256 均为 `1e28b6611b6db52054a06fef0cb9a44e1c91be9b87b32c6aad05b0d9891985b3`。
- 发布备份目录为 `/opt/lianruan-crm-v3/backups/webhook-testfix-20261116-120316`，发布构建目录为 `/opt/lianruan-crm-v3/releases/webhook-testfix-20261116-120316`；备份包含发布前 Compose、`.env`、`v3.env`、旧镜像编号、旧共享包哈希和 Compose 差异。
- 生产正式管理接口试发已通过：试发编号 `b834c15a-b3a9-4bd0-958a-d2e0b70c996c`，创建返回 `HTTP 202`，Worker 第 1 次处理成功，最终状态 `succeeded`，`attemptCount=1`、`httpStatus=200`，结果摘要为“HTTP 200，验签连通性测试成功。”，未写入真实业务数据。
- 试发后复核：启用目标 1 个、待投递 0、最终失败 0、契约错误 0；目标、事件和全局开关均保持发布前状态。
- 回退方式：仅将生产 Compose 中 `api-1`、`api-2` 的镜像恢复为 `lianruan-crm-v3-api:3.0.0-stage10.20261113-mcp-webhook-ui-r1`，依次执行 `docker compose up -d --no-deps --force-recreate api-1` 和 `api-2`；本次无数据库迁移，不需要回退数据。

### 5.6 数据库回滚演练（2026-11-13）

- 演练库：`lianruan_crm_v3_rollback_test`，与共享测试库和测试环境隔离；演练后未访问生产环境。
- 演练步骤：全量正向迁移 → 核对初始结构 → 执行 `S10_041` 回滚 → 执行 `S10_040` 回滚 → 核对结构与业务数据 → 重复执行两份回滚 → 重新执行两份正向迁移。
- 回滚前结构：8 张 `integration.webhook_*` 表、商机 2 个新增字段，Webhook 消费、投递和试发事实均为 0。
- 回滚结果：8 张 Webhook 表和 2 个商机字段全部移除；`ops.outbox_events`、商机、订单、审批计数前后保持不变，分别为 0、43、1、21。
- 幂等结果：两份回滚脚本重复执行成功，缺失对象以 `NOTICE` 跳过，没有删除其他表或业务记录。
- 恢复结果：重新执行 `S10_040`、`S10_041` 后恢复 8 张表和 2 个字段，业务数据计数仍为 0、43、1、21。
- 操作注意：回滚脚本不会自动删除 `migration.schema_migrations` 账本项。目标环境永久回退后如需再次升级，必须先核对该账本并按发布手册处理，不能让迁移执行器把已回退版本误判为已应用。

## 6. 使用步骤

1. 使用超级管理员登录测试环境 `http://10.9.86.66`。
2. 进入“管理配置 → 业务事件外发”。
3. 当前“渠道项目交付平台”目标已创建并保持停用，不要重复新增；仅在接入其他平台时点击“新增目标”，填写目标名称、协议、内网 IP、端口、路径和独立密钥。新增目标默认停用。
4. 待对方开启接收路由后，对目标执行试发，确认接收方验签、时间窗和 HTTP 状态符合契约。
5. 勾选需要推送的事件类型并保存；事件勾选不影响此前已经建立的事实。
6. 当前全局开关已开启；在目标仍停用、事件仍为 0/11 时不会产生外发。试发通过后再启用目标和勾选所需事件，避免在接收能力未确认前产生真实投递。
7. 在“投递记录”中按事件编号、目标、状态或时间排查；失败目标达到阈值后需人工恢复。

当前测试环境已完成第 1、2 步验证；第 3 步的目标创建与密钥加密保存已完成，目标仍停用。第 4 步等待对方开启接收路由，第 5 至 7 步尚未执行。

## 7. 回退步骤

以下为测试环境历史全量回退步骤；本次生产 API 最小热修的回退方式和编号见 5.5.1，不需要回退数据库。

1. 先在管理页关闭全局外发，停止创建新的投递事实。
2. 停止 Webhook 任务：`cd /opt/lianruan-crm-v3/compose && docker compose --profile webhook stop worker-webhook`。
3. 仅回退前端：将 `.env` 的 `V3_NGINX_IMAGE_TAG` 恢复为 `3.0.0-stage10.20261112-region-select-r1`，执行 `docker compose --env-file .env -f docker-compose.yml up -d --no-deps nginx`。
4. 全量回退后端时，核对 `/opt/lianruan-crm-v3/backups/webhook-r1-20261112-121334/compose.env`，确认上一版 `V3_IMAGE_TAG=3.0.0-stage10.20261111-openapi-manage-r1` 和 Nginx 标签后，恢复受影响服务；不要直接覆盖未审查的整个 `.env`。
5. 保留数据库中的设置、目标、消费事实和投递事实用于排查。只有用户明确要求永久移除功能时，才执行迁移回滚脚本；回滚不得修改或删除 `ops.outbox_events` 既有记录。

## 8. 风险与上线前阻断项

- 生产接收端 `10.10.3.191:8080/api/integrations/crm/events` 已于 2026-11-16 实测可用：未签名请求返回 `401`，使用合法试发信封返回 `200`；测试环境此前的 `404` 记录不代表生产当前状态。
- 目标 HMAC 共享密钥已通过生产正式试发验证，接收端返回“HTTP 200，验签连通性测试成功。”；密钥明文不得写入文档、日志、工单或回复。
- 真实业务事件仍需在启用的事件实际发生时观察接收端幂等和业务落库结果，不能用一次试发替代端到端业务验收。
- 若使用 HTTP，页面会保留明文风险提示；不得通过关闭签名、忽略证书或跳过日志脱敏规避。
- 投递事实不会自动清理，运维需监控 `integration.webhook_event_consumptions`、`webhook_deliveries` 和 `webhook_delivery_attempts` 的增长。
- 当前测试环境全局开关为开启状态，但启用目标数为 0、事件数为 0/11；一旦同时启用目标和勾选事件，就会产生真实出站请求，必须先完成试发和业务验收。
- 当前工作区全量门禁和迁移回滚演练已经通过，但工作树仍混合多个并行功能，尚未形成可审计的生产发布版本；不能直接把当前工作树制作为生产升级包。
- 生产依赖严重和高危漏洞门禁已通过：`npm audit --omit=dev` 为 0，全仓为 0 严重、0 高危、13 个开发工具链中危。中危项不进入生产镜像，但应继续在 CI 维护中收敛。
- 如生产需要导入特殊字符集的旧版 `.xls`，应在发布前使用真实样本完成中文兼容性抽验；本轮中文 `.xlsx`、`.xls` 基础往返验证已通过。
- `xlsx@0.20.3` 通过 SheetJS 官方 CDN 安装，锁文件已固定 `integrity`；生产构建机必须允许访问 `cdn.sheetjs.com`，否则应将该 tarball 纳入内部制品库后再构建。
- 本轮依赖审计覆盖 npm 依赖；生产 Docker 基础镜像 `node:22.13.1-bookworm-slim`、`nginx:1.27-alpine` 的系统包和镜像 CVE 扫描尚未执行，仍属于剩余生产安全门禁。
- Webhook 回滚脚本不会自动删除迁移账本项；永久回退后如需重新升级，必须人工核对 `migration.schema_migrations`，防止迁移执行器跳过已回退版本。
- 本次生产 API 最小热修已在取得明确授权后执行，并完成版本、迁移状态、备份和回退路径核对；后续任何生产更新仍须重复上述前置核查。

## 9. 结论

Webhook 后端、Worker、数据库和正式管理页面已完成开发、构建、部署与测试环境冒烟。生产环境已于 2026-11-16 完成 API 最小热修：两个 API 实例切换到派生镜像 `3.0.0-stage10.20261116-webhook-testfix-r1` 并均通过健康与就绪检查，正式试发返回 `HTTP 200` 且试发记录状态为 `succeeded`。生产目标“渠道项目交付平台”保持启用，当前启用 5 个事件，全局开关保持开启；试发后的待投递、最终失败和契约错误均为 0。

当前分支的严重和高危依赖已全部清零，生产依赖审计为 0 漏洞，全量验证、测试、Lint、格式检查、构建和独立回滚演练均已通过。本次生产发布只替换 API 派生镜像中的共享包编译文件，没有使用混合工作树整体构建，也没有修改数据库、Worker、Nginx、目标、事件或全局开关。仍需继续完成真实业务事件端到端验收、性能压测、完整安全验收和后续可审计发布版本收敛；这些事项不阻断本次已验证的试发链路。
