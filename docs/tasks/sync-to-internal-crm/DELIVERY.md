# 内部 CRM 同步交付说明

> 交付日期：2026-12-14  
> 适用主线：V3 工程化应用（`apps/api`、`apps/worker`、`apps/web`、`database/migrations`、`deploy/single-server`）  
> 任务方案：`docs/tasks/sync-to-internal-crm/DESIGN.md`

## 一、已实现范围

1. V3 客户报备由区管审批通过后，在审批事务内写入唯一的客户内部 CRM 同步事实。
2. V3 商机新增区管审批门禁：
   - 渠道人员手工新建商机进入待区管审批，审批通过前服务端禁止创建报价和订单。
   - 区管本人创建的商机、客户报备通过后自动生成的商机直接视为已通过。
   - 审核中心支持“商机报备审批”的通过和驳回。
3. 独立内部 CRM 同步任务进程 `worker-internal-crm` 领取客户和商机同步事实，调用内部 CRM 页面 JSON 接口创建最终客户和商机。
4. 执行顺序固定为客户优先：商机必须等待对应客户同步成功并取得内部客户编号后再创建。
5. 区管到内部 CRM 用户使用独立映射表 `integration.internal_crm_user_mappings`，写入负责人、客户审批提交人和所属部门，不改动泛微和企业微信既有身份映射。
6. 字段映射严格使用内部 CRM 实际参数名和选项编码，缺失字段使用确认的默认值，并在 `defaults_json` 中保存本次实际使用的默认值。
7. 代理商字段按 V3 归属渠道名称映射：客户“代理商名称1”取归属渠道，商机“代理商全称”取商机渠道，存在一级渠道时“对应分销区域总代”取一级渠道名称。
8. 幂等与防重复：
   - 每个 V3 客户、商机最多一条同步事实。
   - 客户优先按同步标记匹配，列表缺少备注时按“客户名称 + 统一社会信用代码”对账；同名但无法核验时禁止在重试中盲目创建。
   - 商机优先按同步标记匹配，无备注字段时按“商机名称 + 内部客户编号”对账。
   - 请求超时或无法确认结果时转为待人工处理，不自动重复创建。
9. 管理端入口 `/admin/internal-crm-sync`，仅超级管理员可见，支持查看统计、区管映射、暂停恢复、同步记录、最近调用尝试、内部编号、内部记录链接、默认值、失败原因和受控重试。
10. 客户和商机页面展示审批状态、内部 CRM 同步状态、内部编号、同步时间、默认值和失败原因。
11. 同步失败和待人工处理主动向有效超级管理员写入站内通知；普通成功不逐条通知。
12. 部署脚本已接入 `internal-crm` profile 的启动、停止、健康检查和备份还原服务列表。

## 二、主要变更文件

### 数据库

- `database/migrations/20261214_S10_056_内部CRM同步与商机审批.sql`
- `database/migrations/20261214_S10_056_内部CRM同步与商机审批.rollback.sql`

### 后端接口

- `apps/api/src/internal-crm-sync-store.ts`
- `apps/api/src/internal-crm-sync-service.ts`
- `apps/api/src/internal-crm-sync-routes.ts`
- `apps/api/src/business-store.ts`
- `apps/api/src/create-app.ts`

### 后台任务

- `apps/worker/src/internal-crm-client.ts`
- `apps/worker/src/internal-crm-mapper.ts`
- `apps/worker/src/internal-crm-worker.ts`
- `apps/worker/src/internal-crm-main.ts`
- `apps/worker/src/index.ts`

### 前端

- `apps/web/src/api/internal-crm-sync-client.ts`
- `apps/web/src/features/platform/InternalCrmSyncPage.vue`
- `apps/web/src/features/platform/PlatformCenterPage.vue`
- `apps/web/src/features/customer/CustomerManagementPage.vue`
- `apps/web/src/features/opportunity/OpportunityCenterPage.vue`
- `apps/web/src/features/opportunity/OpportunityCreatePage.vue`
- `apps/web/src/features/approval/ApprovalCenterPage.vue`
- `apps/web/src/router/index.ts`
- `apps/web/src/shared/navigation/admin-navigation.ts`

### 部署与配置

- `deploy/single-server/compose/docker-compose.yml`
- `deploy/single-server/config/v3.env.template`
- `deploy/single-server/scripts/start.sh`
- `deploy/single-server/scripts/stop.sh`
- `deploy/single-server/scripts/health-check.sh`
- `deploy/single-server/scripts/system-backup-restore.sh`
- `.env.example`

### 自动化测试

- `apps/worker/tests/internal-crm-mapper.test.ts`
- `apps/worker/tests/internal-crm-client.test.ts`
- `apps/api/tests/internal-crm-sync-routes.test.ts`
- `apps/api/tests/internal-crm-sync-migration.test.ts`
- `apps/web/tests/admin-internal-crm-sync.test.ts`

## 三、上线配置

内部 CRM 同步默认关闭。启用前需在 `v3.env` 配置：

```dotenv
INTERNAL_CRM_SYNC_ENABLED=true
INTERNAL_CRM_BASE_URL=http://内部CRM地址
INTERNAL_CRM_USERNAME=专用集成账号
INTERNAL_CRM_PASSWORD=专用集成密码
INTERNAL_CRM_POLL_INTERVAL_MS=5000
INTERNAL_CRM_CLAIM_BATCH_SIZE=10
INTERNAL_CRM_REQUEST_TIMEOUT_MS=30000
INTERNAL_CRM_MAX_ATTEMPTS=6
```

启用步骤：

1. 执行 S10_056 正向迁移。
2. 使用超级管理员进入 `/admin/internal-crm-sync`，按内部 CRM 用户编号维护全部区管映射。
3. 配置上述环境变量，确认 `worker-internal-crm` 容器已通过健康检查。
4. 使用带明显“联调测试”标识的客户报备和商机完成一次全链路验收。

## 四、已执行验证

| 验证项                                                          | 结果                                                            |
| --------------------------------------------------------------- | --------------------------------------------------------------- |
| 全仓 `npm run build`                                            | 通过，API、Worker、Web 均完成构建                               |
| Worker 全量测试                                                 | 82 项通过，11 项因未配置 `V3_TEST_DATABASE_URL` 跳过            |
| 内部 CRM 客户与商机字段映射单测                                 | 4 项通过                                                        |
| 内部 CRM 客户端登录、CSRF、Cookie、写入、状态回读和幂等查找单测 | 4 项通过                                                        |
| 内部 CRM 同步管理接口测试                                       | 3 项通过                                                        |
| 内部 CRM 迁移脚本静态测试                                       | 2 项通过；连接真实 PostgreSQL 的落库断言因本机无数据库跳过 1 项 |
| 管理端前端测试                                                  | 3 项通过                                                        |
| 本次新增/修改文件 ESLint                                        | 0 个错误；存在函数长度和复杂度提示性告警                        |
| 部署脚本 `bash -n`                                              | 通过                                                            |

## 五、未执行项与已知限制

1. 本机当前没有可用的 PostgreSQL 或 Docker 守护进程，未在本机实际执行 S10_056 正向迁移、重复执行、回滚和再迁移演练。
2. 尚未部署到 V3 测试环境 `10.9.86.66`，也未连接或修改生产环境 `10.20.3.10`；真实 V3 审批到内部 CRM 的端到端验收需要用户明确授权后执行。
3. 前端全量测试中，404 项通过，另有 2 项既有失败与本需求无关：
   - `apps/web/tests/certificate-state.test.ts`：证书操作按钮结构断言与当前证书页不一致。
   - `apps/web/tests/r36-audit-message-channel.test.ts`：渠道页缺少既有断言文案 `1 单 = 1 份`。
4. 全仓 ESLint 存在既有的未使用导入问题：`CustomerManagementPage.vue` 中的 `读取用户列表`；本次未做无关清理。

## 六、回退方案

1. 先在管理端暂停同步，或将 `INTERNAL_CRM_SYNC_ENABLED` 改为 `false` 后停止 `worker-internal-crm`，保留同步事实和审计记录。
2. 回退应用镜像到上一稳定版本，保留已同步到内部 CRM 的客户和商机，不自动删除。
3. 如需回退数据库，执行 S10_056 回退脚本；脚本在存在非已通过状态的商机审批记录时会拒绝回退，避免丢失审批状态。

## 七、2026-12-15 补充：内部 CRM 用户目录与页面映射

### 1. 新增能力

1. 新增 S10_057 数据库迁移和回退脚本，建立 `integration.internal_crm_directory_users` 目录缓存表；目录表只保存内部用户编号、姓名、邮箱、部门编号、部门名称、状态和可用标记，不保存手机号、OTP 密钥、薪资和密码。
2. 内部 CRM 同步任务支持用户目录刷新：按 24 小时自动刷新，或在管理页手动发起刷新；任务暂停期间仍可执行只读目录刷新。刷新时先将旧缓存完整替换，失败则保留旧缓存并记录脱敏错误。
3. 管理端新增目录能力：
   - 展示同步开关、任务进程、内部 CRM 地址、集成账号和密码的配置状态。
   - 展示内部 CRM 用户目录状态、最近同步时间、错误、分页列表和搜索。
   - 新增“刷新内部 CRM 用户”按钮，仅提交刷新请求，由独立任务进程执行。
   - 区管映射表展示同名或同邮箱内部 CRM 候选，管理员点击“填入”并核对后才能保存；不会按姓名自动绑定。
4. 新增受控接口：
   - `GET /api/integrations/internal-crm/directory`：分页查询目录缓存。
   - `POST /api/integrations/internal-crm/directory/sync`：请求刷新目录，要求同源并写审计。

### 2. 内部 CRM 账号与区管映射核查结果

内部 CRM 当前没有 V3 渠道 CRM 专用集成账号；现有接口角色账号为金蝶接口专用账号（`2223800`）、经管专用接口账号（`2223811`）、金蝶接口专用账号2（`2223820`），不属于 V3 同步，不能复用；CRM管理员（`2224742`）为超级管理员，不用于正式同步。用户密码为哈希保存，无法从数据库反查。上线前需由内部 CRM 管理员创建专用账号并提供账号密码。

已核验的 V3 区管到内部 CRM 用户映射如下（不含密码、邮箱等敏感信息）；同名候选仍需在管理页核对保存：

| V3 区管 | 内部 CRM 用户编号 | 部门编号 | 内部 CRM 部门 |
| --- | ---: | ---: | --- |
| 俞彩虹 | `2223924` | `5503` | 商务管理部 |
| 汪春朝 | `2223986` | `5772` | 大北区-北区（政府企业）-销售 |
| 刘成洲 | `2224456` | `5649` | 大东区-江苏区 |
| 陈经泽 | `2223988` | `5651` | 大东区-安徽区 |
| 黄传虎 | `2223943` | `5651` | 大东区-安徽区 |
| 和树蓉 | `2224483` | `5604` | 大北区-山东区 |
| 陈一鸣 | `2224582` | `5779` | 大北区-山东区-销售 |
| 房妙琴 | `2224056` | `5755` | 大南区-广州实验特区 |
| 任光明 | `2223429` | `5648` | 大东区-浙赣区 |
| 林豪文 | `2224595` | `5768` | 大南区-深圳区-销售 |
| 王海蓝 | `2224695` | `5756` | 大南区-深圳区 |

未在内部 CRM 找到：陈沁雨（V3 账号 `chenqinyu`）、西区管理员（V3 账号 `admin_west`）。

### 3. 真实验证结果

| 验证项 | 结果 |
| --- | --- |
| 内部 CRM 真实只读目录读取 | 通过；经 V3 测试机 `app_net` 读取到 1366 个用户，耗时约 13.3 秒；刘成洲返回用户编号 `2224456`、部门编号 `5649`（大东区-江苏区）；返回对象仅包含最小化字段 |
| 内部 CRM 容器网络连通性 | `worker-internal-crm` 所使用的 `app_net` 可访问 `http://10.10.3.244`；仅挂 `data_net` 的通用 `worker` 不可访问 |
| 全仓构建 | 通过 |
| Worker 全量测试 | 83 项通过，11 项因未配置测试数据库跳过 |
| API 内部 CRM 与商机审批测试 | 12 项通过，1 项真实数据库迁移断言跳过 |
| Web 内部 CRM 管理页测试 | 3 项通过 |
| 本次改动文件 Prettier 检查 | 通过 |
| 本次改动文件 ESLint | 0 个错误；存在函数长度和复杂度提示性告警 |

### 4. 部署与启用步骤

1. 在 V3 测试环境执行 S10_057 正向迁移。
2. 由内部 CRM 管理员创建并提供一个仅用于 V3 渠道 CRM 的专用集成账号和密码。
3. 在 V3 测试环境 `v3.env` 配置 `INTERNAL_CRM_SYNC_ENABLED=true`、`INTERNAL_CRM_USERNAME`、`INTERNAL_CRM_PASSWORD`，启动 `worker-internal-crm`。
4. 使用超级管理员进入 `/admin/internal-crm-sync`，点击“刷新内部 CRM 用户”，等待目录同步完成后，核验并保存 11 个区管映射。
5. 观察 `江苏测试0002` 的 `pending` 同步记录是否被领取并成功创建内部客户；确认无误后再考虑对 `江苏测试0001` 做受控补同步。

## 八、2026-12-15 补充：页面集成账号管理与手动区管映射同步

### 1. 新增能力

1. 管理页新增“内部 CRM 集成账号”卡片，超级管理员可修改内部 CRM 账号用户名和密码；密码输入为只写，页面和接口不回显明文或密文。
2. 新增 S10_058 迁移和回退脚本，为 `integration.internal_crm_sync_settings` 增加账号用户名、AES-256-GCM 密码密文、nonce、authTag、配置版本、配置时间和配置人字段。
3. 页面保存的账号密码使用部署环境独立密钥 `INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY` 加密；页面配置优先于 `INTERNAL_CRM_USERNAME`、`INTERNAL_CRM_PASSWORD` 环境变量，页面未配置时回退环境变量；页面配置不完整或无法解密时不与环境变量混用密码。
4. 任务进程每轮同步前读取页面账号配置版本；页面保存后 `credential_version` 递增，任务进程在数秒内重建内部 CRM 客户端，无需重启容器。没有可用账号时任务进程保持等待，不领取同步记录，避免把待同步记录误判为失败。
5. 管理页新增手动区管映射流程：
   - 保存内部 CRM 集成账号。
   - 点击“手动同步内部 CRM 用户”，拉取全部用户、部门、部门编号和可用状态。
   - 在区管身份映射卡查看同名或同邮箱候选；点击“填入唯一匹配”只填入唯一候选草稿，不自动保存。
   - 存在多个候选、未匹配或已有不同手工映射时不会覆盖，必须人工处理。
   - 人工核对后点击“保存全部映射”，统一提交所有已修改的区管映射。
6. 内部 CRM 地址继续由部署环境 `INTERNAL_CRM_BASE_URL` 管理，页面只读展示；首期不在页面修改内部 CRM 地址。

### 2. 主要变更文件

- 数据库：`database/migrations/20261215_S10_058_内部CRM集成账号配置.sql` 及回退脚本。
- 配置与加密：`packages/config/src/internal-crm-secrets.ts`、`packages/config/src/index.ts`。
- 任务进程：`apps/worker/src/internal-crm-main.ts`、`apps/worker/src/internal-crm-worker.ts`。
- 后端接口：`apps/api/src/internal-crm-sync-service.ts`、`apps/api/src/internal-crm-sync-routes.ts`、`apps/api/src/create-app.ts`。
- 前端：`apps/web/src/api/internal-crm-sync-client.ts`、`apps/web/src/features/platform/InternalCrmSyncPage.vue`、`apps/web/src/features/platform/internal-crm-mapping-draft.ts`。
- 部署配置：`.env.example`、`deploy/single-server/config/v3.env.template`、`deploy/single-server/scripts/start.sh`、`deploy/single-server/scripts/health-check.sh`。

### 3. 页面手动同步操作说明

1. 超级管理员进入 `/admin/internal-crm-sync`。
2. 在“内部 CRM 集成账号”卡片填写内部 CRM 账号；首次保存或更换密码时填写新密码和确认密码，保存后页面不回显密码。
3. 点击“手动同步内部 CRM 用户”，等待目录刷新完成；页面会展示内部 CRM 用户总数、最近同步时间和错误。
4. 在“区管身份映射”卡查看同名或同邮箱候选；点击“填入唯一匹配”填入唯一候选草稿。
5. 逐行核对内部 CRM 用户编号、姓名和部门编号；存在多个候选或未匹配的区管需手工填写。
6. 点击“保存全部映射”，确认后保存；随后观察同步记录是否被领取并成功创建内部客户和商机。

### 4. 验证结果

| 验证项 | 结果 |
| --- | --- |
| 配置加密与脱敏测试 | 4 项通过 |
| Worker 全量测试 | 86 项通过，11 项因未配置测试数据库跳过 |
| API 内部 CRM、凭据解析、迁移与商机审批测试 | 19 项通过，1 项真实数据库断言跳过 |
| Web 内部 CRM 管理页与区管映射草稿测试 | 6 项通过 |
| Worker、API、Web 类型检查 | 通过 |
| 全仓 `npm run build` | 通过 |
| 部署脚本 `bash -n` | 通过 |
| 本次改动文件 ESLint | 0 个错误；存在函数长度和复杂度提示性告警 |

### 5. 测试环境启用前仍需完成

1. 在 V3 测试环境执行 S10_057 和 S10_058 正向迁移。
2. 在 `v3.env` 配置一次 `INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY`（32 字节 Base64，禁止提交到仓库），并确认 `INTERNAL_CRM_SYNC_ENABLED=true`、`INTERNAL_CRM_BASE_URL=http://10.10.3.244`。
3. 部署新镜像并启动 `worker-internal-crm`。
4. 当前测试可先由超级管理员在管理页保存内部 CRM 超级管理员账号用于验证；生产前仍应通过同一页面切换为专用集成账号。

## 九、2026-12-15 补充：内部 CRM 客户同步改为待发起

1. 客户同步表单不再提交 `customer[approve_status]=applying` 与 `commit=提交审批`，改为 `customer[approve_status]=""` 且不传 `commit`，由内部 CRM 以 `approve_status=null` 保存为待发起状态，供区管补充资料后再发起审批。
2. V3 同步记录新增外部状态 `pending_submit`，同步管理页显示为“待发起”；继续保持对内部 CRM 审批状态的回读，区管发起审批后可更新为待审批、已通过或已驳回。
3. 验证结果：`zuomeijun` 新建、`liuchengzhou` 审批通过的客户同步到内部 CRM 后，内部 CRM 客户编号 `1142395`，`approve_status=null`、`pending_step=null`、`submit_applying_at=null`，编辑页仅显示“保存”而不显示“提交审批”；V3 同步记录为 `succeeded`、`external_state=pending_submit`。
4. 说明：此前已提交审批的测试客户 `1142389` 仍保持内部待审批状态，未被本次变更回退。
