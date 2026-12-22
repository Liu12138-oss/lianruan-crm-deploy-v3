# 商机只读 OpenAPI 联动交付报告

> 日期：2026-11-11  
> 采用技能：`hgrill-feature`  
> 结论：商机只读接口、接入文档和 OpenAPI 规范已完成并通过本次范围验收；未执行 Git 提交、生产部署和数据库变更。

## 1. 共识摘要

- 外部系统只读收集商机数据，不写回商机、客户、跟进、阶段、负责人或任何业务数据。
- 外部系统主动拉取，不建设 Webhook、实时推送、消息订阅或定时任务。
- 列表不传时间条件时全量分页；传 `updatedAfter`、`updatedBefore` 时按商机更新时间增量。
- `updatedAfter` 包含边界，`updatedBefore` 不包含边界。
- 返回核心商机字段和完整客户联系方式；稳定字段统一放在 `商机联动`，新系统不得依赖 `原始数据`。
- 保留现有 `/api/open/v1/opportunities` 列表路径和顶层响应结构，只做兼容扩展。
- 不改数据库结构、V3 页面、移动端、V2 兼容接口和其他开放资源行为。

## 2. 交付内容

### 2.1 接口能力

| 接口                                  | 能力                                                                 |
| ------------------------------------- | -------------------------------------------------------------------- |
| `GET /api/open/v1/opportunities`      | 全量分页或按商机更新时间增量读取；返回稳定联动字段和完整客户联系方式 |
| `GET /api/open/v1/opportunities/{id}` | 按数据库 UUID、商机业务编号或 V2 历史来源编号读取单条商机            |

两个接口均沿用现有 OpenAPI Bearer 鉴权、`opportunities` 资源授权、绑定用户数据范围、来源 IP 白名单和调用审计。

### 2.2 变更文件

| 文件                                                  | 用途                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| `apps/api/src/opportunity-stage.ts`                   | 新增统一标准阶段中文名函数，供开放接口稳定返回阶段名称                         |
| `apps/api/src/business-store.ts`                      | 新增商机联动结构、客户联系方式、标准阶段、跟进统计、增量过滤和商机详情查询能力 |
| `apps/api/src/business-routes.ts`                     | 新增商机详情路由和严格时间参数校验；时间参数仅对商机列表生效                   |
| `apps/api/tests/opportunity-openapi-readonly.test.ts` | 新增商机只读 OpenAPI 集成测试                                                  |
| `docs/opportunity-openapi-readonly-integration.md`    | 面向外部系统和大模型的商机接入说明                                             |
| `docs/openapi/opportunity-openapi-readonly-v1.yaml`   | 与 Markdown 一致的 OpenAPI 3.0 规范                                            |
| `docs/openapi-aiagent-api-contract.md`                | 顶部增加商机对接提示，指向新文档                                               |
| `docs/tasks/opportunity-openapi-readonly-sync/`       | 本次方案、决策日志、任务单、ADR 和交付报告                                     |

`business-store.ts` 和 `business-routes.ts` 中还包含用户原有的快速报价等其他未提交改动。本次只处理商机相关片段，未回退、覆盖或改写其他改动。

## 3. 契约摘要

### 3.1 列表

```text
GET /api/open/v1/opportunities?page=1&pageSize=100
```

```text
GET /api/open/v1/opportunities?updatedAfter=2026-11-10T00%3A00%3A00%2B08%3A00&page=1&pageSize=100
```

列表数据位于 `data.数据`，分页信息位于 `data.分页`。稳定业务字段位于每条记录的 `商机联动`。

### 3.2 详情

```text
GET /api/open/v1/opportunities/SJ-20261110-0034
```

详情 `data` 与列表单条记录的字段结构一致。不存在、不可见或超出绑定账号数据范围时统一返回 404。

### 3.3 时间规则

- 不带时间参数：全量分页。
- 只带 `updatedAfter`：`更新时间 >= updatedAfter`。
- 只带 `updatedBefore`：`更新时间 < updatedBefore`。
- 同时带两个参数：半开区间 `[updatedAfter, updatedBefore)`。
- 必须使用带时区的 ISO 8601 时间；URL 中的 `+` 必须编码为 `%2B`。
- 非法时间、缺少时区和反向区间返回 400 明确错误。

## 4. 验证结果

| 检查项                                   | 结果                                                 |
| ---------------------------------------- | ---------------------------------------------------- |
| 新增集成测试                             | 4/4 通过                                             |
| 主业务回归 `business.test.ts`            | 32/32 通过                                           |
| V2 兼容回归 `v2-compat.test.ts`          | 27/27 通过                                           |
| 移动端回归 `mobile-routes.test.ts`       | 7/7 通过                                             |
| 商机阶段回归 `opportunity-stage.test.ts` | 4/4 通过                                             |
| 相关测试合计                             | 74 项通过                                            |
| API 构建 `tsc -p tsconfig.build.json`    | 通过                                                 |
| ESLint `--quiet`                         | 通过，无错误                                         |
| Prettier 检查                            | 本次代码、新文档和 OpenAPI 文件通过                  |
| OpenAPI 3.0 校验                         | `swagger-cli validate` 通过                          |
| 本地启动冒烟                             | 健康检查正常；列表和详情返回 200；无时区时间返回 400 |
| 测试数据清理                             | 测试客户端、商机、客户、渠道和区域残留计数均为 0     |

多文件合并运行主业务与 V2 回归时，曾出现 2 个既有用例的时序波动：订单预审用例收到一次 404，V2 审批用例发生一次连接重置。两个用例单独复跑均通过，主业务 32 项和 V2 兼容 27 项分别整套复跑也全部通过；未发现与本次商机接口改动相关的失败。

## 5. 性能基线

本次在现有 749 条商机测试数据下完成本地冒烟：

- 列表每页 100 条约 0.84 至 1.42 秒。
- 单条详情约 0.086 秒。
- 未发现明显慢查询、锁等待或重复查询放大。

生产数据量增大后仍需关注商机列表的多段关联查询，以及兼容字段 `原始数据` 携带最近 100 条跟进正文和附件元数据带来的传输和查询成本。建议外部系统使用 `pageSize=100`、低并发分页，并只依赖 `商机联动` 稳定字段。

## 6. 安全要求

- 生产环境必须为对接系统单独创建 OpenAPI Client，禁止复用其他系统 Client。
- Client 仅授权 `opportunities`，不要授予通配符资源。
- 配置对接系统出口 IP 白名单；当前 IP 白名单在令牌签发阶段校验，访问令牌有效期为 7200 秒。
- 绑定专用 CRM 账号；需要全部商机时，该账号必须具备全部商机数据范围。
- 客户联系人、电话、邮箱和地址属于敏感信息，必须限定用途、访问权限、加密存储和留存期限。
- AppSecret 和访问令牌只保存在服务端，不得写入前端代码、日志、文档或代码仓库。

## 7. 已知限制

- 全量 API 类型检查 `npm --workspace @lianruan/api run check` 当前被用户原有未提交测试 `apps/api/tests/quick-quote-visibility.test.ts` 阻断：测试对象缺少 `规则版本`、`规则生效时间`。该问题与本次商机接口无关，按要求未修改。
- 旧契约文档 `docs/openapi-aiagent-api-contract.md` 只增加顶部商机对接提示，没有全篇重排历史表格；该文档不属于根项目格式脚本的覆盖范围。
- 当前接口不提供物理删除事件、阶段历史、完整跟进正文、附件内容或 Webhook。外部系统不得把“本批次不存在”直接解释为删除。

## 8. 回滚方式

- 代码回滚：按商机相关差异定向回退 `apps/api/src/opportunity-stage.ts`、`apps/api/src/business-store.ts` 和 `apps/api/src/business-routes.ts` 中的本次改动，不整体 `checkout` 文件，避免丢失用户已有的其他未提交改动。
- 文档回滚：删除新增商机文档与 OpenAPI 文件，并撤回旧契约文档顶部的提示。
- 数据回滚：不需要。本次未新增或修改数据库字段，未迁移数据，也未写回业务数据。
- 外部影响回滚：现有商机列表路径和响应结构未被替换，回退后存量调用方仍可使用原接口。

## 9. Git 与部署状态

- 未执行 Git 提交。
- 未推送远程仓库。
- 未部署生产环境。
- 未修改生产配置。
- 后续提交前仍需用户明确授权，并单独审查本次差异，排除用户其他未提交改动。
