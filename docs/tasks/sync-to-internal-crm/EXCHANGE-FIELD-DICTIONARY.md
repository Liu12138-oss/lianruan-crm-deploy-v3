# 渠道 CRM 对外数据字典（客户、报备、商机、跟进）

> 版本：0.2（对接资料草案）  
> 整理日期：2026-12-02  
> 面向对象：内部 CRM 接收方  
> 数据方向：渠道 CRM → 内部 CRM，单向提供  
> 当前状态：字段盘点与建议交换契约，尚未实现同步接口

## 1. 文档用途与边界

本文整理渠道 CRM 当前已有、且可用于客户、报备、商机和跟进数据交换的字段。接收方负责字段映射、默认值、补录、缺字段降级和冲突处理；渠道 CRM 首期不新增内部 CRM 必填字段，不做反向同步，不接收内部 CRM 回写。

需要特别说明：

- 本文是建议交换契约，不代表现有 Webhook 或只读 OpenAPI 已经能够发送全部字段。
- 当前 Webhook 使用固定白名单，不支持历史事件补发；现有商机 OpenAPI 只覆盖商机核心字段，不覆盖完整客户档案、报备扩展档案和全部跟进明细。
- 已收到 `CRM商机新增字段映射与选项.xlsx`，其中商机模板共 50 个字段、新增页 31 个字段、新增页必填 21 个；逐项对照见 `OPPORTUNITY-FIELD-COMPARISON.md` 和 `OPPORTUNITY-FIELD-COMPARISON.csv`。内部 CRM 的最终接收规则仍以接收方确认为准。
- 本文不把内部 CRM 的选项编码写入渠道 CRM，也不擅自把渠道 CRM 的自由文本翻译成内部编码。
- `extra_json` 是历史输入混合容器，禁止整体透传。正式同步只能按本文列出的显式白名单读取。

配套机器可读文件：`docs/tasks/sync-to-internal-crm/EXCHANGE-FIELDS.csv`；商机专项文件为 `OPPORTUNITY-OUR-FIELDS.csv`、`OPPORTUNITY-FIELD-COMPARISON.csv`、`OPPORTUNITY-INTERNAL-OPTIONS.csv` 和 `OPPORTUNITY-SYNC-TABLE-STRUCTURE.csv`。

### 1.1 字段行统计

CSV 当前共 233 行。同一概念字段可能在不同实体中重复出现，例如客户、报备、商机都带 `customerId`，因此按“实体字段行”统计而不是按唯一字段名统计。

| 分组 | 字段行数 |
| --- | ---: |
| 客户 | 31 |
| 客户报备 | 55 |
| 商机 | 59 |
| 商机跟进 | 13 |
| 渠道快照 | 14 |
| 人员引用 | 8 |
| 区域引用 | 6 |
| 来源线索 | 7 |
| 最新报价 | 2 |
| 维保关联订单 | 5 |
| 审批历史 | 7 |
| 阶段历史 | 6 |
| 历史迁移 | 20 |
| 合计 | 233 |

按稳定性统计：稳定 42 行、条件稳定 76 行、部分稳定 49 行、派生 43 行、历史迁移 20 行、待确认 3 行。

## 2. 取值约定

| 项目 | 约定 |
| --- | --- |
| 时间 | 建议使用带时区的 ISO 8601 字符串，例如 `2026-11-30T10:00:00+08:00`；数据库原值为 `timestamptz`。 |
| 日期 | 使用 `YYYY-MM-DD`，例如 `2026-12-31`。 |
| 金额 | 使用 JSON 数值，保留两位小数，不使用千分位和货币符号，例如 `280000.00`。当前渠道 CRM 没有独立币种字段，业务口径按人民币处理，接收方需确认是否固定为 CNY。 |
| 布尔值 | 使用 `true` / `false`，不使用 `1` / `0` / `是` / `否`。 |
| 空值 | 标量无值时建议使用 `null`；数组无值时使用 `[]`。若接收接口要求空字符串，由对接层统一转换。 |
| 编码与名称 | 有稳定编码的字段同时提供 `code` 和 `name`。编码用于机器匹配，名称用于人工核对。 |
| 自由文本 | 历史值可能是自由文本。接收方不得把当前 UI 选项误认为数据库级封闭枚举。 |
| 标识 | UUID 是渠道 CRM 内部稳定标识；业务编号是面向业务人员的可读编号。二者不要混用。 |
| 个人与联系信息 | 联系人、电话、邮箱、地址属于敏感业务数据，接收方应限制访问、加密存储并约定留存期限。 |

### 2.1 稳定性标识

| 标识 | 含义 |
| --- | --- |
| 稳定 | 正式数据库列或当前主流程必填，结构长期可依赖。 |
| 条件稳定 | 只在特定状态下有值，例如已合并客户、已审批报备、维保商机关联订单。 |
| 部分稳定 | 当前写入 `extra_json`、由表单或历史流程写入，但数据库没有码表或非空约束；可能缺失或为自由文本。 |
| 派生 | 通过关联表或标准化函数计算得到，不是原表独立列。 |
| 历史迁移 | 来自 V2 历史迁移数据，仅部分客户的 `extra_json` 中存在，稳定性和语义均需接收方确认。 |
| 待确认 | 当前有数据来源，但删除、归档或对外语义尚未形成最终约定。 |

## 3. 主键与幂等建议

| 实体 | 建议幂等键 | 业务唯一编号 | 说明 |
| --- | --- | --- | --- |
| 客户 | `customerId` | `customerNo`（可选） | 当前客户没有正式客户编号列；`customerNo` 仅从扩展数据取得，不保证存在。不得把 UUID 兜底值当作真实客户编号。 |
| 客户报备 | `registrationId` 或 `registrationNo` | `registrationNo` | 报备编号格式为 `BB-提报账号-YYYYMMDD-四位流水`。 |
| 商机 | `opportunityId` 或 `opportunityNo` | `opportunityNo` | 商机编号格式为 `SJ-YYYYMMDD-四位流水`。 |
| 跟进记录 | `followupId` | 无 | 必须同时携带 `opportunityId`，以商机作为父实体。 |
| 渠道 | `partnerId` | `partnerNo` | `partnerNo` 依次取 `partner_code`、`v2_source_id`、UUID 兜底。 |
| 人员 | `userId` | `username` | `username` 在渠道 CRM 内唯一。 |
| 区域 | `regionId` | `regionCode` | `regionCode` 在渠道 CRM 内唯一。 |
| 来源线索 | `leadId` | `leadNo` | 仅作为商机或报备的来源引用。 |

客户去重不能只依赖客户名称。当前渠道 CRM 的报备查重同时校验归一化客户名称和统一社会信用代码；接收方需要确认自己的匹配规则，不能用客户名称单独覆盖已有客户。

## 4. 客户字段

客户字段来自 `crm.customers` 正式列和客户档案、报备表单写入的扩展字段。客户状态 `statusCode` 表示客户主档启用状态，不是销售跟进状态。

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `customerId` | 客户内部编号 | string(uuid) | UUID | 否 | `crm.customers.id` | `10000000-0000-4000-8000-000000000001` | 稳定 | 建议作为客户幂等主键。 |
| `customerNo` | 客户业务编号 | string | 自由文本 | 是 | `crm.customers.extra_json.customerNo`、`customerCode`、`客户编号` | `KH-20261130-0001` | 部分稳定 | 当前没有正式客户编号列；仅有扩展值时才提供，不保证存在。 |
| `customerName` | 客户名称 | string | 1～120 字符；不得包含控制字符和指定特殊符号 | 否 | `crm.customers.customer_name` | `示例科技有限公司` | 稳定 | 当前报备查重会用归一化名称。 |
| `creditCode` | 统一社会信用代码 | string | 18 位数字或大写字母 | 是 | `crm.customers.credit_code` | `91310000MA1EXAMPLE` | 稳定 | 客户创建时可空；报备流程通常会校验为 18 位。 |
| `customerStatusCode` | 客户状态编码 | string | `active`、`disabled`、`merged` | 否 | `crm.customers.status_code` | `active` | 稳定 | 表示客户主档启用、停用或已合并，不是销售跟进状态。 |
| `customerStatusName` | 客户状态名称 | string | `启用`、`停用`、`已合并` | 否 | 由 `customerStatusCode` 映射 | `启用` | 派生 | 接收方仍应以编码为准。 |
| `mergedToCustomerId` | 合并目标客户编号 | string(uuid) | UUID | 是 | `crm.customers.merged_to_customer_id` | `null` | 条件稳定 | 仅在客户已合并时有值。 |
| `industry` | 所属行业 | string | 当前 UI：金融、制造、政府/央企、医疗、教育、互联网、零售、能源、交通、其他 | 是 | `crm.customers.extra_json.industry` | `互联网` | 部分稳定 | 数据库无码表约束，历史值可能是自由文本。 |
| `enterpriseScale` | 企业规模 | string | 当前 UI：0-100人、100-300人、300-500人、500-1000人、1000-2000人、2000-5000人、5000人以上 | 是 | `crm.customers.extra_json.enterpriseScale` | `100-300人` | 部分稳定 | 数据库无码表约束；历史数据可能有 V2 `staff_size` 编码。 |
| `source` | 客户来源 | string | 当前 UI：渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他 | 是 | `crm.customers.extra_json.source` | `渠道推荐` | 部分稳定 | 数据库无码表约束，历史值可能是自由文本。 |
| `contactName` | 联系人 | string | 最长 80 字符 | 是 | `crm.customers.extra_json.contact` / `contactName` / `联系人` | `张示例` | 部分稳定 | 客户档案编辑可更新；不是独立联系人表。 |
| `contactTitle` | 联系人职务 | string | 最长 80 字符 | 是 | `crm.customers.extra_json.position` / `contactTitle` | `信息部经理` | 部分稳定 | 来源于客户档案或报备表单。 |
| `contactPhone` | 联系电话 | string | 手机号或带区号座机；最长 24 字符 | 是 | `crm.customers.extra_json.phone` / `contactPhone` / `mobile` | `13800000000` | 部分稳定 | 敏感字段。 |
| `contactEmail` | 联系邮箱 | string | 最长 254 字符 | 是 | `crm.customers.extra_json.email` / `contactEmail` | `contact@example.com` | 部分稳定 | 敏感字段。 |
| `registeredAddress` | 注册地址 | string | 最长 300 字符 | 是 | `crm.customers.extra_json.address` / `registeredAddress` / `注册地址` | `上海市浦东新区示例路 100 号` | 部分稳定 | 当前表单语义为注册地址。 |
| `cityName` | 城市 | string | 自由文本 | 是 | 优先 `crm.customers.city_name`，其次 `extra_json.city` | `上海市` | 部分稳定 | 当前没有全国标准行政区划编码。 |
| `legalPerson` | 法定代表人 | string | 最长 80 字符 | 是 | `crm.customers.extra_json.legalPerson` | `李示例` | 部分稳定 | 来源于工商信息或报备扩展。 |
| `companyStatus` | 经营状态 | string | 自由文本 | 是 | `crm.customers.extra_json.companyStatus` | `在营` | 部分稳定 | 没有数据库码表约束。 |
| `ownerUserId` | 客户负责人编号 | string(uuid) | UUID | 是 | `crm.customers.owner_user_id` | `20000000-0000-4000-8000-000000000001` | 稳定 | 负责人账号内部编号。 |
| `ownerUsername` | 客户负责人账号 | string | 登录账号 | 是 | 关联 `iam.users.username` | `demo.partner` | 派生 | 与 `ownerUserId` 同时提供。 |
| `ownerName` | 客户负责人姓名 | string | 自由文本 | 是 | 关联 `iam.users.display_name` | `王示例` | 派生 | 展示字段。 |
| `ownerDepartmentId` | 负责人部门编号 | string(uuid) | UUID | 是 | 关联账号的 `org_unit_id` | `null` | 部分稳定 | 渠道账号通常没有内部部门，不能承诺有值。 |
| `ownerDepartmentName` | 负责人部门名称 | string | 自由文本 | 是 | 关联 `org.org_units.unit_name` | `null` | 部分稳定 | 渠道账号通常为空。 |
| `owningPartnerId` | 归属渠道编号 | string(uuid) | UUID | 是 | `crm.customers.owner_partner_id` | `30000000-0000-4000-8000-000000000001` | 稳定 | 客户当前归属渠道。 |
| `owningPartnerNo` | 归属渠道业务编号 | string | 自由文本 | 是 | `partner_code`，缺失时用 `v2_source_id`，再兜底 UUID | `PARTNER-DEMO-001` | 条件稳定 | 渠道未维护业务编号时可能只有 UUID。 |
| `owningPartnerName` | 归属渠道名称 | string | 自由文本 | 是 | 关联 `channel.partners.partner_name` | `示例渠道有限公司` | 派生 | 展示字段。 |
| `regionId` | 所属区域编号 | string(uuid) | UUID | 是 | `crm.customers.region_id`；现有客户 Webhook 会在为空时按渠道或负责人区域兜底 | `40000000-0000-4000-8000-000000000001` | 条件稳定 | 兜底口径需在正式同步契约中确认。 |
| `regionName` | 所属区域名称 | string | 自由文本 | 是 | 关联 `org.regions.region_name` | `华东区` | 派生 | 展示字段。 |
| `archivedAt` | 客户归档时间 | string(timestamp) | ISO 8601 | 是 | `crm.customers.deleted_at` | `null` | 待确认 | 是否把归档解释为删除、停用或忽略，需要与接收方确认。 |
| `createdAt` | 客户创建时间 | string(timestamp) | ISO 8601 | 否 | `crm.customers.created_at` | `2026-11-30T10:00:00+08:00` | 稳定 | 渠道 CRM 记录创建时间。 |
| `updatedAt` | 客户更新时间 | string(timestamp) | ISO 8601 | 否 | `crm.customers.updated_at` | `2026-11-30T10:05:00+08:00` | 稳定 | 渠道 CRM 记录更新时间。 |

## 5. 客户报备字段

报备字段来自 `crm.registrations` 正式列、报备提交快照，以及审批事件汇总。报备编号是当前对外最稳定的业务编号。

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `registrationId` | 报备内部编号 | string(uuid) | UUID | 否 | `crm.registrations.id` | `50000000-0000-4000-8000-000000000001` | 稳定 | 建议作为报备幂等主键。 |
| `registrationNo` | 报备编号 | string | `BB-提报账号-YYYYMMDD-四位流水` | 否 | `crm.registrations.registration_no` | `BB-demo.partner-20261130-0001` | 稳定 | 迁移数据可能使用 `v2_source_id` 作为编号兜底。 |
| `v2SourceId` | V2 历史来源编号 | string | 原始编号 | 是 | `crm.registrations.v2_source_id` | `V2-REG-100001` | 条件稳定 | 仅迁移记录有值，不应作为新记录主键。 |
| `customerId` | 客户内部编号 | string(uuid) | UUID | 否 | `crm.registrations.customer_id` | `10000000-0000-4000-8000-000000000001` | 稳定 | 关联客户主档。 |
| `customerName` | 客户名称 | string | 自由文本 | 否 | `crm.customers.customer_name`，兜底 `extra_json.customer` | `示例科技有限公司` | 稳定 | 报备提交时的客户名称快照。 |
| `creditCode` | 统一社会信用代码 | string | 18 位数字或大写字母 | 是 | 优先 `crm.customers.credit_code`，其次 `extra_json.creditCode` | `91310000MA1EXAMPLE` | 条件稳定 | 客户主档无值时可从报备扩展取得。 |
| `contactName` | 联系人 | string | 最长 50 字符 | 是 | `crm.registrations.extra_json.contact` | `张示例` | 部分稳定 | 报备提交快照。 |
| `contactTitle` | 联系人职务 | string | 最长 80 字符 | 是 | `extra_json.position` / `contactTitle` | `信息部经理` | 部分稳定 | 报备提交快照。 |
| `contactPhone` | 联系电话 | string | 手机号或座机 | 是 | `extra_json.phone` | `13800000000` | 部分稳定 | 敏感字段。 |
| `contactEmail` | 联系邮箱 | string | 邮箱 | 是 | `extra_json.email` | `contact@example.com` | 部分稳定 | 敏感字段。 |
| `industry` | 所属行业 | string | 当前 UI 行业选项 | 是 | `extra_json.industry` | `互联网` | 部分稳定 | 自由文本。 |
| `enterpriseScale` | 企业规模 | string | 当前 UI 企业规模选项 | 是 | `extra_json.enterpriseScale` | `100-300人` | 部分稳定 | 自由文本；历史值可能有 V2 编码。 |
| `source` | 客户来源 | string | 当前 UI 客户来源选项 | 是 | `extra_json.source` | `渠道推荐` | 部分稳定 | 自由文本。 |
| `registeredAddress` | 注册地址 | string | 最长 300 字符 | 是 | `extra_json.address` | `上海市浦东新区示例路 100 号` | 部分稳定 | 报备提交快照。 |
| `cityName` | 城市 | string | 自由文本 | 是 | `extra_json.city` | `上海市` | 部分稳定 | 没有标准行政区划编码。 |
| `legalPerson` | 法定代表人 | string | 最长 80 字符 | 是 | `extra_json.legalPerson` | `李示例` | 部分稳定 | 工商信息扩展。 |
| `companyStatus` | 经营状态 | string | 自由文本 | 是 | `extra_json.companyStatus` | `在营` | 部分稳定 | 工商信息扩展。 |
| `partnerId` | 报备渠道编号 | string(uuid) | UUID | 是 | `crm.registrations.partner_id` | `30000000-0000-4000-8000-000000000001` | 条件稳定 | 报备必须归属渠道时由服务端确认。 |
| `partnerNo` | 报备渠道业务编号 | string | 自由文本 | 是 | `partner_code`、`v2_source_id`、UUID 依次兜底 | `PARTNER-DEMO-001` | 条件稳定 | 渠道业务编号可能缺失。 |
| `partnerName` | 报备渠道名称 | string | 自由文本 | 是 | 关联 `channel.partners.partner_name` | `示例渠道有限公司` | 派生 | 展示字段。 |
| `ownerUserId` | 报备负责人编号 | string(uuid) | UUID | 是 | `crm.registrations.owner_user_id` | `20000000-0000-4000-8000-000000000001` | 条件稳定 | 报备提交时的负责人。 |
| `ownerUsername` | 报备负责人账号 | string | 登录账号 | 是 | 关联 `iam.users.username` | `demo.partner` | 派生 | 与 `ownerUserId` 同时提供。 |
| `ownerName` | 报备负责人姓名 | string | 自由文本 | 是 | 关联 `iam.users.display_name` | `王示例` | 派生 | 展示字段。 |
| `assignedRegionManagerUserId` | 区管销售编号 | string(uuid) | UUID | 是 | `crm.registrations.extra_json.assignedRegionManagerUserId` | `20000000-0000-4000-8000-000000000002` | 条件稳定 | 仅在报备同时报备商机且指定区管时有值。 |
| `assignedRegionManagerName` | 区管销售姓名 | string | 自由文本 | 是 | `extra_json.assignedRegionManagerName` | `赵示例` | 条件稳定 | 展示字段。 |
| `regionId` | 所属区域编号 | string(uuid) | UUID | 是 | `crm.registrations.region_id` | `40000000-0000-4000-8000-000000000001` | 条件稳定 | 由服务端归属解析。 |
| `regionName` | 所属区域名称 | string | 自由文本 | 是 | 关联 `org.regions.region_name` | `华东区` | 派生 | 展示字段。 |
| `statusCode` | 报备状态编码 | string | `draft`、`pending`、`approved`、`rejected`、`cancelled`、`converted` | 否 | `crm.registrations.status_code` | `approved` | 稳定 | 报备审批状态，不是客户状态。 |
| `statusName` | 报备状态名称 | string | `草稿`、`待审核`、`已通过`、`已驳回`、`已取消`、`已转商机` | 否 | 由 `statusCode` 映射 | `已通过` | 派生 | 接收方以编码为准。 |
| `submittedAt` | 报备提交时间 | string(timestamp) | ISO 8601 | 是 | `crm.registrations.submitted_at` | `2026-11-30T10:00:00+08:00` | 稳定 | 当前新建报备会写入。 |
| `approvedAt` | 报备通过时间 | string(timestamp) | ISO 8601 | 是 | `crm.registrations.approved_at` | `2026-11-30T11:00:00+08:00` | 条件稳定 | 仅审批通过或直接通过时有值。 |
| `protectDays` | 保护期天数 | integer | 1～3650；默认 180；UI 常用 90/180/365 | 是 | `extra_json.protectDays` | `180` | 部分稳定 | 老数据可能没有该字段。 |
| `expireAt` | 保护期到期日 | string(date) | `YYYY-MM-DD` | 是 | `extra_json.expireAt` | `2027-05-29` | 条件稳定 | 仅审批通过时计算。 |
| `hasOpportunity` | 是否同时报备商机 | boolean | `true` / `false` | 是 | `extra_json.hasOpportunity` | `true` | 部分稳定 | 仅表示提交时勾选，不等于商机已创建成功。 |
| `projectName` | 项目名称 | string | 最长 120 字符 | 是 | `extra_json.projectName` | `示例终端安全项目` | 部分稳定 | 同时报备商机时填写。 |
| `endpointRange` | 预计端点范围 | string | 当前 UI：10~19、20~49、50~99、100~199、200~500、500以上 | 是 | `extra_json.endpointRange` | `100~199` | 部分稳定 | 自由文本，历史值格式可能不同。 |
| `projectNotes` | 项目备注 | string | 最长 2000 字符 | 是 | `extra_json.projectNotes` | `客户计划本季度完成选型。` | 部分稳定 | 项目级备注。 |
| `requirementNotes` | 项目需求说明 | string | 最长 2000 字符 | 是 | `extra_json.notes` | `需要终端安全和数据防泄漏能力。` | 部分稳定 | 当前报备表单中的“项目需求”，不能等同于客户备注。 |
| `submittedByUserId` | 提报人编号 | string(uuid) | UUID | 是 | `extra_json.submittedByUserId` | `20000000-0000-4000-8000-000000000001` | 部分稳定 | 当前由提报上下文写入。 |
| `submittedByUsername` | 提报人账号 | string | 登录账号 | 是 | `extra_json.submittedByUsername` | `demo.partner` | 部分稳定 | 与提报人编号同时提供。 |
| `submittedByName` | 提报人姓名 | string | 自由文本 | 是 | `extra_json.submittedByName` | `王示例` | 部分稳定 | 展示字段。 |
| `approvedByName` | 审批人姓名 | string | 自由文本 | 是 | `extra_json.approvedBy` / `reviewedByName` | `赵示例` | 部分稳定 | 当前保存的是显示名，不是审批人 UUID。 |
| `convertedOpportunityId` | 转入商机编号 | string(uuid) | UUID | 是 | `extra_json.convertedOpportunityId` | `60000000-0000-4000-8000-000000000001` | 条件稳定 | 报备转商机或自动创建商机后有值。 |
| `convertedAt` | 转商机时间 | string(timestamp) | ISO 8601 | 是 | `extra_json.convertedAt` | `2026-11-30T11:05:00+08:00` | 条件稳定 | 只有转商机后存在。 |
| `opportunityName` | 转入商机名称 | string | 自由文本 | 是 | `extra_json.opportunityName` | `示例终端安全项目` | 条件稳定 | 展示用快照。 |
| `sourceLeadId` | 来源线索编号 | string(uuid) | UUID | 是 | `crm.leads.id`，兜底 `extra_json.leadId` | `70000000-0000-4000-8000-000000000001` | 条件稳定 | 由线索转报备时存在。 |
| `sourceLeadNo` | 来源线索业务编号 | string | `XS-YYYYMMDD-四位流水` | 是 | `crm.leads.lead_no`，兜底 `extra_json.leadNo` | `XS-20261101-0001` | 条件稳定 | 展示与追溯用。 |
| `sourceLeadName` | 来源线索名称 | string | 自由文本 | 是 | `crm.leads.lead_name`，兜底 `extra_json.leadName` | `示例客户终端改造线索` | 条件稳定 | 线索名称快照。 |
| `sourceLeadTypeCode` | 来源线索类型编码 | string | `ordinary_sales`、`tender`、`security_ransomware`、`security_data_leak`、`security_other` | 是 | `crm.leads.lead_type_code`，兜底 `extra_json.leadTypeCode` | `ordinary_sales` | 条件稳定 | 线索类型编码。 |
| `sourceLeadTypeName` | 来源线索类型名称 | string | 普通销售线索、招投标线索、勒索事件、泄密事件、其他安全事件 | 是 | 由线索类型映射 | `普通销售线索` | 派生 | 未知编码原样返回。 |
| `approvalHistory` | 报备审批历史 | array&lt;object&gt; | 对象结构见“复合字段结构” | 是 | `ops.approvals` + `ops.approval_events` 聚合 | 见 JSON 示例 | 条件稳定 | 包含驳回、重新提交和通过过程，不应被当前状态覆盖。 |
| `rowVersion` | 记录版本号 | integer | 正整数 | 否 | `crm.registrations.row_version` | `3` | 稳定 | 可用于检测并发更新。 |
| `archivedAt` | 报备归档时间 | string(timestamp) | ISO 8601 | 是 | `crm.registrations.deleted_at` | `null` | 待确认 | 删除/取消语义需与接收方约定。 |
| `createdAt` | 报备创建时间 | string(timestamp) | ISO 8601 | 否 | `crm.registrations.created_at` | `2026-11-30T10:00:00+08:00` | 稳定 | 渠道 CRM 记录创建时间。 |
| `updatedAt` | 报备更新时间 | string(timestamp) | ISO 8601 | 否 | `crm.registrations.updated_at` | `2026-11-30T11:00:00+08:00` | 稳定 | 渠道 CRM 记录更新时间。 |

## 6. 商机字段

商机字段来自 `crm.opportunities` 正式列、商机扩展数据、关联客户、关联报备、来源线索、最新报价和维保关联订单。商机本身没有独立联系人列，联系人和注册地址来自关联客户。

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `opportunityId` | 商机内部编号 | string(uuid) | UUID | 否 | `crm.opportunities.id` | `60000000-0000-4000-8000-000000000001` | 稳定 | 建议作为商机幂等主键。 |
| `opportunityNo` | 商机编号 | string | `SJ-YYYYMMDD-四位流水` | 否 | `crm.opportunities.opportunity_no` | `SJ-20261130-0001` | 稳定 | 迁移数据可能用 V2 来源编号兜底。 |
| `v2SourceId` | V2 历史来源编号 | string | 原始编号 | 是 | `crm.opportunities.v2_source_id` | `V2-OPP-200001` | 条件稳定 | 仅迁移记录有值。 |
| `opportunityName` | 商机名称 | string | 自由文本；当前 UI 必填 | 是 | `extra_json.name` / `opportunityName` | `示例终端安全项目` | 部分稳定 | 无正式独立列，当前页面以扩展字段作为标题。 |
| `customerId` | 客户内部编号 | string(uuid) | UUID | 否 | `crm.opportunities.customer_id` | `10000000-0000-4000-8000-000000000001` | 稳定 | 商机必须关联客户。 |
| `customerName` | 客户名称 | string | 自由文本 | 是 | 关联 `crm.customers.customer_name` | `示例科技有限公司` | 派生 | 接收方应优先按 `customerId` 关联。 |
| `creditCode` | 统一社会信用代码 | string | 18 位数字或大写字母 | 是 | 关联 `crm.customers.credit_code` | `91310000MA1EXAMPLE` | 派生 | 用于接收方辅助匹配客户。 |
| `contactName` | 联系人 | string | 自由文本 | 是 | 关联客户 `extra_json.contact` | `张示例` | 派生 | 商机没有独立联系人列。 |
| `contactTitle` | 联系人职务 | string | 自由文本 | 是 | 关联客户 `extra_json.position` / `contactTitle` | `信息部经理` | 派生 | 客户快照。 |
| `contactPhone` | 联系电话 | string | 手机号或座机 | 是 | 关联客户 `extra_json.phone` | `13800000000` | 派生 | 敏感字段。 |
| `contactEmail` | 联系邮箱 | string | 邮箱 | 是 | 关联客户 `extra_json.email` | `contact@example.com` | 派生 | 敏感字段。 |
| `registeredAddress` | 注册地址 | string | 自由文本 | 是 | 关联客户 `extra_json.address` | `上海市浦东新区示例路 100 号` | 派生 | 客户快照。 |
| `registrationId` | 关联报备编号 | string(uuid) | UUID | 是 | `crm.opportunities.registration_id` | `50000000-0000-4000-8000-000000000001` | 条件稳定 | 人工商机或历史商机可能为空。 |
| `registrationNo` | 关联报备业务编号 | string | `BB-提报账号-YYYYMMDD-四位流水` | 是 | 关联 `crm.registrations.registration_no` | `BB-demo.partner-20261130-0001` | 条件稳定 | 展示与追溯用。 |
| `sourceLeadId` | 来源线索编号 | string(uuid) | UUID | 是 | `crm.opportunities.source_lead_id`，兜底报备 `extra_json.leadId` | `70000000-0000-4000-8000-000000000001` | 条件稳定 | 线索转商机时存在。 |
| `sourceLeadNo` | 来源线索业务编号 | string | `XS-YYYYMMDD-四位流水` | 是 | `crm.leads.lead_no`，兜底报备 `leadNo` | `XS-20261101-0001` | 条件稳定 | 展示与追溯用。 |
| `sourceLeadName` | 来源线索名称 | string | 自由文本 | 是 | `crm.leads.lead_name`，兜底报备 `leadName` | `示例客户终端改造线索` | 条件稳定 | 线索名称快照。 |
| `sourceLeadTypeCode` | 来源线索类型编码 | string | `ordinary_sales`、`tender`、`security_ransomware`、`security_data_leak`、`security_other` | 是 | `crm.leads.lead_type_code`，兜底报备 `leadTypeCode` | `ordinary_sales` | 条件稳定 | 线索类型编码。 |
| `sourceLeadTypeName` | 来源线索类型名称 | string | 普通销售线索、招投标线索、勒索事件、泄密事件、其他安全事件 | 是 | 由 `sourceLeadTypeCode` 映射 | `普通销售线索` | 派生 | 未知编码原样返回。 |
| `partnerId` | 最终归属渠道编号 | string(uuid) | UUID | 是 | `crm.opportunities.partner_id` | `30000000-0000-4000-8000-000000000001` | 条件稳定 | 商机最终归属的渠道，可能是二级渠道。 |
| `partnerNo` | 最终归属渠道业务编号 | string | 自由文本 | 是 | `partner_code`、`v2_source_id`、UUID 依次兜底 | `PARTNER-DEMO-001` | 条件稳定 | 渠道业务编号可能缺失。 |
| `partnerName` | 最终归属渠道名称 | string | 自由文本 | 是 | 关联 `channel.partners.partner_name` | `示例渠道有限公司` | 派生 | 展示字段。 |
| `primaryPartnerId` | 一级渠道编号 | string(uuid) | UUID | 是 | `crm.opportunities.primary_partner_id` | `30000000-0000-4000-8000-000000000002` | 条件稳定 | 当前区管与渠道指派流程会写该字段。 |
| `primaryPartnerNo` | 一级渠道业务编号 | string | 自由文本 | 是 | 关联一级渠道 `partner_code` / `v2_source_id` / UUID | `PARTNER-PRIMARY-DEMO` | 条件稳定 | 展示与匹配用。 |
| `primaryPartnerName` | 一级渠道名称 | string | 自由文本 | 是 | 关联一级渠道 `partner_name` | `示例一级渠道有限公司` | 派生 | 展示字段。 |
| `secondaryPartnerId` | 二级渠道编号 | string(uuid) | UUID | 是 | 最终归属渠道为 `secondary` 时取 `partner_id` | `30000000-0000-4000-8000-000000000001` | 条件稳定 | 不是二级渠道时为空。 |
| `secondaryPartnerNo` | 二级渠道业务编号 | string | 自由文本 | 是 | 二级渠道 `partner_code` / `v2_source_id` / UUID | `PARTNER-DEMO-001` | 条件稳定 | 不是二级渠道时为空。 |
| `secondaryPartnerName` | 二级渠道名称 | string | 自由文本 | 是 | 二级渠道 `partner_name` | `示例渠道有限公司` | 派生 | 不是二级渠道时为空。 |
| `ownerUserId` | 商机负责人编号 | string(uuid) | UUID | 是 | `crm.opportunities.owner_user_id` | `20000000-0000-4000-8000-000000000001` | 条件稳定 | 商机跟进负责人。 |
| `ownerUsername` | 商机负责人账号 | string | 登录账号 | 是 | 关联 `iam.users.username` | `demo.partner` | 派生 | 与负责人编号同时提供。 |
| `ownerName` | 商机负责人姓名 | string | 自由文本 | 是 | 关联 `iam.users.display_name` | `王示例` | 派生 | 展示字段。 |
| `assignedRegionManagerUserId` | 区管销售编号 | string(uuid) | UUID | 是 | `crm.opportunities.assigned_region_manager_user_id` | `20000000-0000-4000-8000-000000000002` | 条件稳定 | 订单审批责任人，渠道账号不能作为该角色。 |
| `assignedRegionManagerName` | 区管销售姓名 | string | 自由文本 | 是 | 关联区管账号 `display_name` | `赵示例` | 派生 | 展示字段。 |
| `regionId` | 所属区域编号 | string(uuid) | UUID | 是 | `crm.opportunities.region_id` | `40000000-0000-4000-8000-000000000001` | 条件稳定 | 服务端归属解析结果。 |
| `regionName` | 所属区域名称 | string | 自由文本 | 是 | 关联 `org.regions.region_name` | `华东区` | 派生 | 展示字段。 |
| `stageCode` | 标准商机阶段编码 | string | `customer_contact`、`demand_discovery`、`customer_solution`、`poc_trial`、`project_approval`、`tender`、`won`、`lost`、`cancelled` | 否 | 由原始阶段经 `规范商机阶段` 标准化 | `demand_discovery` | 派生 | 建议接收方优先使用该字段，不要直接依赖数据库原始阶段编码。 |
| `stageName` | 标准商机阶段名称 | string | 客户建联、需求挖掘、客户方案、POC 试用、立项推进、招投标、成单、输单、项目取消 | 否 | 由 `stageCode` 映射 | `需求挖掘` | 派生 | 展示字段。 |
| `rawStageCode` | 原始阶段编码 | string | 当前数据库常见值：`registered`、`budget`、`design`、`testing`、`70`、`negotiation`、`won`、`lost`、`cancelled`；历史数据可能含百分比或中文 | 是 | `crm.opportunities.stage_code` | `budget` | 条件稳定 | 用于追溯原始值，不作为接收方首选阶段键。 |
| `rawStageName` | 原始阶段名称 | string | 自由文本 | 是 | `crm.opportunities.raw_stage_name` | `需求挖掘` | 部分稳定 | 可能为空或含历史百分比、中文名称。 |
| `statusCode` | 商机业务状态编码 | string | `active`、`won`、`lost`、`cancelled` | 否 | `crm.opportunities.status_code` | `active` | 稳定 | 表示商机是否仍在推进或已结束。 |
| `statusName` | 商机业务状态名称 | string | `推进中`、`已赢单`、`已丢单`、`已取消` | 否 | 由 `statusCode` 映射 | `推进中` | 派生 | 接收方以编码为准。 |
| `businessTypeCode` | 业务类型编码 | string | `product`、`maintenance` | 否 | `crm.opportunities.business_type_code` | `maintenance` | 稳定 | 产品商机或维保商机。 |
| `businessTypeName` | 业务类型名称 | string | 产品、维保 | 否 | 由 `businessTypeCode` 映射 | `维保` | 派生 | 展示字段。 |
| `expectedAmount` | 预计金额 | number | 非负数值，两位小数 | 否 | `crm.opportunities.expected_amount` | `280000.00` | 稳定 | 当前新建页面要求大于 0，但数据库允许历史记录为 0。 |
| `expectedCloseDate` | 预计签约日期 | string(date) | `YYYY-MM-DD` | 是 | `extra_json.expectedClose` / `signDate` | `2026-12-31` | 部分稳定 | 无正式独立列。 |
| `source` | 商机来源 | string | 当前 UI：渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他 | 是 | `extra_json.source` | `渠道推荐` | 部分稳定 | 自由文本。 |
| `endpointRange` | 预计端点范围 | string | 当前 UI：10~19、20~49、50~99、100~199、200~500、500以上 | 是 | `extra_json.endpoints` / `endpointRange` | `100~199` | 部分稳定 | 不同页面写入的键可能不同。 |
| `projectNotes` | 项目备注 | string | 自由文本 | 是 | `extra_json.projectNotes`；部分历史输入可能写入 `notes` | `客户计划本季度完成选型。` | 部分稳定 | `notes` 在不同历史路径中语义不完全一致，同步实现需单独确认。 |
| `latestQuoteId` | 最新报价内部编号 | string(uuid) | UUID | 是 | 按 `created_at` 倒序关联 `crm.quotes` 的最新一条 | `80000000-0000-4000-8000-000000000001` | 条件稳定 | 只提供最新报价，不提供全部报价历史。 |
| `latestQuoteNo` | 最新报价编号 | string | `BJ-提报账号-YYYYMMDD-四位流水` | 是 | 最新报价 `quote_no` / `v2_source_id` / UUID 兜底 | `BJ-demo.partner-20261120-0001` | 条件稳定 | 无报价时为空。 |
| `linkedProductOrderIds` | 关联产品订单编号数组 | array&lt;string(uuid)&gt; | UUID 数组 | 是 | `crm.maintenance_opportunity_product_orders` | `["90000000-0000-4000-8000-000000000001"]` | 条件稳定 | 仅维保商机可能有关联；产品商机为 `[]`。 |
| `linkedProductOrders` | 关联产品订单摘要数组 | array&lt;object&gt; | 对象结构见“复合字段结构” | 是 | 维保商机关联订单聚合 | 见 JSON 示例 | 条件稳定 | 只提供编号、状态和金额摘要，不提供完整订单明细。 |
| `followupCount` | 跟进次数 | integer | 非负整数 | 否 | 统计关联 `crm.opportunity_followups` | `2` | 派生 | 当前聚合口径为跟进记录总数。 |
| `latestFollowupAt` | 最近跟进时间 | string(timestamp) | ISO 8601 | 是 | 关联跟进记录 `MAX(followup_at)` | `2026-11-30T14:30:00+08:00` | 派生 | 无跟进时为空。 |
| `stageHistory` | 商机阶段历史 | array&lt;object&gt; | 对象结构见“复合字段结构” | 是 | `crm.opportunity_stage_history` | 见 JSON 示例 | 条件稳定 | 已稳定落库，但现有商机 OpenAPI 不返回该数组，正式同步需显式读取。 |
| `rowVersion` | 记录版本号 | integer | 正整数 | 否 | `crm.opportunities.row_version` | `5` | 稳定 | 可用于并发检测。 |
| `archivedAt` | 商机归档时间 | string(timestamp) | ISO 8601 | 是 | `crm.opportunities.deleted_at` | `null` | 待确认 | 删除/取消对外语义需与接收方约定。 |
| `createdAt` | 商机创建时间 | string(timestamp) | ISO 8601 | 否 | `crm.opportunities.created_at` | `2026-11-30T11:10:00+08:00` | 稳定 | 渠道 CRM 记录创建时间。 |
| `updatedAt` | 商机更新时间 | string(timestamp) | ISO 8601 | 否 | `crm.opportunities.updated_at` | `2026-11-30T14:30:00+08:00` | 稳定 | 渠道 CRM 记录更新时间。 |

## 7. 商机跟进字段

跟进记录来自 `crm.opportunity_followups`。当前页面只采集“下一步计划”，没有独立的“下次跟进时间”输入，因此 `nextActionAt` 字段虽然存在，但通常为空，不能宣称稳定必填。

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `followupId` | 跟进记录编号 | string(uuid) | UUID | 否 | `crm.opportunity_followups.id` | `a0000000-0000-4000-8000-000000000001` | 稳定 | 建议作为跟进幂等主键。 |
| `opportunityId` | 关联商机编号 | string(uuid) | UUID | 否 | `crm.opportunity_followups.opportunity_id` | `60000000-0000-4000-8000-000000000001` | 稳定 | 父实体键。 |
| `followupAt` | 跟进时间 | string(timestamp) | ISO 8601 | 否 | `crm.opportunity_followups.followup_at` | `2026-11-30T14:30:00+08:00` | 稳定 | 当前写入时间为操作时刻。 |
| `actorUserId` | 跟进人编号 | string(uuid) | UUID | 是 | `crm.opportunity_followups.actor_user_id` | `20000000-0000-4000-8000-000000000001` | 条件稳定 | 操作账号。 |
| `actorUsername` | 跟进人账号 | string | 登录账号 | 是 | 关联 `iam.users.username` | `demo.partner` | 派生 | 与跟进人编号同时提供。 |
| `actorName` | 跟进人姓名 | string | 自由文本 | 是 | 关联账号 `display_name`，兜底 `extra_json.actorName` | `王示例` | 派生 | 展示字段。 |
| `method` | 跟进方式 | string | 当前 UI：电话沟通、现场拜访、线上会议、微信沟通、客户反馈 | 是 | `extra_json.method` | `电话沟通` | 部分稳定 | 自由文本。 |
| `stageCode` | 跟进时标准阶段编码 | string | 同商机标准阶段编码 | 是 | `extra_json.stage` 或阶段历史回推后标准化 | `demand_discovery` | 派生 | 旧跟进记录可能只能按阶段历史回推。 |
| `stageName` | 跟进时标准阶段名称 | string | 同商机标准阶段名称 | 是 | 由 `stageCode` 映射 | `需求挖掘` | 派生 | 展示字段。 |
| `rawStageCode` | 跟进时原始阶段编码 | string | 数据库原始阶段值 | 是 | `extra_json.stage` 或阶段历史 `to_stage_code` | `budget` | 部分稳定 | 用于追溯原始值。 |
| `content` | 本次沟通内容 | string | 最长 2000 字符 | 否 | `crm.opportunity_followups.content` | `客户确认本期优先建设终端安全能力。` | 稳定 | 可能包含业务敏感信息。 |
| `nextStep` | 下一步计划 | string | 最长 500 字符 | 是 | `extra_json.nextStep` | `下周提供方案初稿。` | 部分稳定 | 当前页面可填写，但不是所有历史记录都有。 |
| `nextActionAt` | 下次跟进时间 | string(timestamp) | ISO 8601 | 是 | `crm.opportunity_followups.next_action_at` | `null` | 部分稳定 | 当前页面通常不采集，不能作为稳定必填字段。 |

## 8. 关联对象字段

以下对象只在接收方需要完整引用信息时发送。最小同步可以只发送主实体中的 `xxxId`、`xxxNo`、`xxxName`，接收方按编号自行关联。

### 8.1 渠道快照（partner）

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `partner.partnerId` | 渠道内部编号 | string(uuid) | UUID | 否 | `channel.partners.id` | `30000000-0000-4000-8000-000000000001` | 稳定 | 最小关联键。 |
| `partner.v2SourceId` | 渠道 V2 历史来源编号 | string | 原始编号 | 是 | `channel.partners.v2_source_id` | `V2-PARTNER-300001` | 条件稳定 | 仅迁移记录有值。 |
| `partner.partnerNo` | 渠道业务编号 | string | 自由文本 | 是 | `partner_code`，缺失时用 `v2_source_id`，再兜底 UUID | `PARTNER-DEMO-001` | 条件稳定 | 渠道业务编号可能为空。 |
| `partner.partnerName` | 渠道名称 | string | 自由文本 | 否 | `channel.partners.partner_name` | `示例渠道有限公司` | 稳定 | 展示与匹配用。 |
| `partner.partnerLevelCode` | 渠道层级编码 | string | `none`、`primary`、`secondary` | 否 | `channel.partners.partner_level_code` | `secondary` | 稳定 | 渠道分级。 |
| `partner.partnerLevelName` | 渠道层级名称 | string | 未分级、一级渠道、二级渠道 | 否 | 由 `partnerLevelCode` 映射 | `二级渠道` | 派生 | 展示字段。 |
| `partner.regionId` | 渠道所属区域编号 | string(uuid) | UUID | 是 | `channel.partners.region_id` | `40000000-0000-4000-8000-000000000001` | 条件稳定 | 渠道区域可能为空。 |
| `partner.cityName` | 渠道城市 | string | 自由文本 | 是 | `channel.partners.city_name` | `上海市` | 部分稳定 | 自由文本。 |
| `partner.contactName` | 渠道联系人 | string | 自由文本 | 是 | `channel.partners.contact_name` | `钱示例` | 部分稳定 | 敏感字段。 |
| `partner.contactPhone` | 渠道联系电话 | string | 手机号或座机 | 是 | `channel.partners.contact_phone` | `13800000001` | 部分稳定 | 敏感字段。 |
| `partner.contactEmail` | 渠道联系邮箱 | string | 邮箱 | 是 | `channel.partners.contact_email` | `partner@example.com` | 部分稳定 | 敏感字段。 |
| `partner.statusCode` | 渠道状态编码 | string | `pending`、`active`、`rejected`、`disabled`、`archived` | 否 | `channel.partners.status_code` | `active` | 稳定 | 当前数据库约束包含审批后的状态。 |
| `partner.statusName` | 渠道状态名称 | string | 待审批、启用、已驳回、停用、归档 | 否 | 由 `partner.statusCode` 映射 | `启用` | 派生 | 展示字段。 |
| `partner.joinedOn` | 渠道加入日期 | string(date) | `YYYY-MM-DD` | 是 | `channel.partners.joined_on` | `2025-01-01` | 条件稳定 | 可能为空。 |

### 8.2 人员引用（user）

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `user.userId` | 人员内部编号 | string(uuid) | UUID | 是 | `iam.users.id` | `20000000-0000-4000-8000-000000000001` | 稳定 | 最小关联键。 |
| `user.v2SourceId` | 人员 V2 历史来源编号 | string | 原始编号 | 是 | `iam.users.v2_source_id` | `V2-USER-200001` | 条件稳定 | 仅迁移记录有值。 |
| `user.username` | 登录账号 | string | 登录名 | 否 | `iam.users.username` | `demo.partner` | 稳定 | 渠道 CRM 内唯一。 |
| `user.displayName` | 姓名 | string | 自由文本 | 否 | `iam.users.display_name` | `王示例` | 稳定 | 展示字段。 |
| `user.statusCode` | 账号状态编码 | string | `active`、`disabled`、`locked` | 否 | `iam.users.status_code` | `active` | 稳定 | 账号状态。 |
| `user.regionId` | 账号所属区域编号 | string(uuid) | UUID | 是 | `iam.users.region_id` | `40000000-0000-4000-8000-000000000001` | 条件稳定 | 渠道账号可能为空。 |
| `user.orgUnitId` | 账号所属组织编号 | string(uuid) | UUID | 是 | `iam.users.org_unit_id` | `null` | 条件稳定 | 渠道账号通常没有内部部门。 |
| `user.orgUnitName` | 账号所属组织名称 | string | 自由文本 | 是 | 关联 `org.org_units.unit_name` | `null` | 派生 | 渠道账号通常为空。 |

### 8.3 区域引用（region）

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `region.regionId` | 区域内部编号 | string(uuid) | UUID | 是 | `org.regions.id` | `40000000-0000-4000-8000-000000000001` | 稳定 | 最小关联键。 |
| `region.regionCode` | 区域编码 | string | 唯一编码 | 否 | `org.regions.region_code` | `REGION-DEMO-001` | 稳定 | 渠道 CRM 内唯一。 |
| `region.regionName` | 区域名称 | string | 自由文本 | 否 | `org.regions.region_name` | `华东区` | 稳定 | 展示字段。 |
| `region.regionLevel` | 区域层级 | string | `country`、`big_region`、`region`、`province`、`city` | 否 | `org.regions.region_level` | `region` | 稳定 | 区域自身层级。 |
| `region.parentRegionId` | 父区域编号 | string(uuid) | UUID | 是 | `org.regions.parent_region_id` | `40000000-0000-4000-8000-000000000000` | 条件稳定 | 顶级区域为空。 |
| `region.parentRegionName` | 父区域名称 | string | 自由文本 | 是 | 关联父区域 `region_name` | `中国区` | 派生 | 顶级区域为空。 |

### 8.4 来源线索引用（sourceLead）

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sourceLead.leadId` | 线索内部编号 | string(uuid) | UUID | 是 | `crm.leads.id` | `70000000-0000-4000-8000-000000000001` | 条件稳定 | 只有线索转商机或转报备时存在。 |
| `sourceLead.leadNo` | 线索编号 | string | `XS-YYYYMMDD-四位流水` | 是 | `crm.leads.lead_no` | `XS-20261101-0001` | 条件稳定 | 展示与追溯用。 |
| `sourceLead.leadName` | 线索名称 | string | 自由文本 | 是 | `crm.leads.lead_name` | `示例客户终端改造线索` | 条件稳定 | 线索名称快照。 |
| `sourceLead.leadTypeCode` | 线索类型编码 | string | `ordinary_sales`、`tender`、`security_ransomware`、`security_data_leak`、`security_other` | 是 | `crm.leads.lead_type_code` | `ordinary_sales` | 条件稳定 | 线索类型编码。 |
| `sourceLead.leadTypeName` | 线索类型名称 | string | 普通销售线索、招投标线索、勒索事件、泄密事件、其他安全事件 | 是 | 由 `leadTypeCode` 映射 | `普通销售线索` | 派生 | 展示字段。 |
| `sourceLead.sourceCode` | 线索来源编码 | string | `channel_referral`、`marketing_event`、`existing_customer`、`exhibition`、`government_relation`、`website_inquiry`、`tender_platform`、`security_event`、`sales_self_developed`、`other` | 是 | `crm.leads.source_code` | `channel_referral` | 条件稳定 | 线索来源编码。 |
| `sourceLead.sourceName` | 线索来源名称 | string | 渠道推荐、市场活动、老客户推荐、展会获客、政府关系、网络询盘、招投标平台、安全事件、销售自拓、其他 | 是 | `crm.leads.source_name`，兜底来源映射 | `渠道推荐` | 派生 | 展示字段。 |

### 8.5 最新报价引用（latestQuote）

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `latestQuote.quoteId` | 报价内部编号 | string(uuid) | UUID | 是 | 最新 `crm.quotes.id` | `80000000-0000-4000-8000-000000000001` | 条件稳定 | 无报价时为空。 |
| `latestQuote.quoteNo` | 报价编号 | string | `BJ-提报账号-YYYYMMDD-四位流水` | 是 | 最新 `crm.quotes.quote_no` | `BJ-demo.partner-20261120-0001` | 条件稳定 | 当前只稳定提供最新报价编号，不提供全部报价历史。 |

### 8.6 维保关联产品订单摘要（linkedProductOrders）

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `linkedProductOrders[].orderId` | 产品订单内部编号 | string(uuid) | UUID | 否 | `crm.orders.id` | `90000000-0000-4000-8000-000000000001` | 条件稳定 | 仅维保商机关联订单数组内出现。 |
| `linkedProductOrders[].orderNo` | 产品订单编号 | string | `LS-提报账号-YYYYMMDD-四位流水` | 否 | `order_no` / `v2_source_id` / UUID 兜底 | `LS-demo.partner-20261115-0001` | 条件稳定 | 业务编号可能使用兜底值。 |
| `linkedProductOrders[].statusCode` | 产品订单状态编码 | string | 当前订单状态机编码 | 否 | `crm.orders.status_code` | `confirmed` | 条件稳定 | 原样透传，详细状态见订单枚举。 |
| `linkedProductOrders[].statusName` | 产品订单状态名称 | string | 由订单状态映射 | 是 | 订单模块映射 | `已确认` | 派生 | 展示字段。 |
| `linkedProductOrders[].totalAmount` | 产品订单金额 | number | 非负数值 | 否 | `crm.orders.total_amount` | `88800.00` | 条件稳定 | 两位小数。 |

## 9. 复合字段结构

### 9.1 `approvalHistory[]`

| 子字段 | 中文名 | 类型 | 当前来源 | 示例值 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `approvalHistory[].eventCode` | 审批事件编码 | string | `ops.approval_events.event_code` | `approve` | 事件代码可能包括 `submit`、`approve`、`reject`、`cancel`、`region_approve`、`opportunity_created` 等，暂不承诺封闭枚举。 |
| `approvalHistory[].fromStatusCode` | 变更前状态 | string | `ops.approval_events.from_status_code` | `pending` | 可能为空。 |
| `approvalHistory[].toStatusCode` | 变更后状态 | string | `ops.approval_events.to_status_code` | `approved` | 可能为空。 |
| `approvalHistory[].reason` | 审批意见或原因 | string | `ops.approval_events.reason` | `资料完整，同意通过。` | 可能包含敏感业务信息。 |
| `approvalHistory[].actorName` | 操作人姓名 | string | 关联账号 `display_name`，兜底扩展值，最终兜底“系统” | `赵示例` | 不是稳定 UUID。 |
| `approvalHistory[].approvalStage` | 审批环节 | string | `ops.approval_events.extra_json.approvalStage` | `region` | 可能为空。 |
| `approvalHistory[].occurredAt` | 事件时间 | string(timestamp) | `ops.approval_events.event_at` | `2026-11-30T11:00:00+08:00` | 按时间升序排列。 |

### 9.2 `stageHistory[]`

| 子字段 | 中文名 | 类型 | 当前来源 | 示例值 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `stageHistory[].fromStageCode` | 变更前原始阶段编码 | string | `crm.opportunity_stage_history.from_stage_code` | `registered` | 可能为空。 |
| `stageHistory[].toStageCode` | 变更后原始阶段编码 | string | `crm.opportunity_stage_history.to_stage_code` | `budget` | 原始阶段编码。 |
| `stageHistory[].rawStageName` | 原始阶段名称 | string | `crm.opportunity_stage_history.raw_stage_name` | `需求挖掘` | 可能包含历史自由文本。 |
| `stageHistory[].actorUserId` | 操作人编号 | string(uuid) | `crm.opportunity_stage_history.actor_user_id` | `20000000-0000-4000-8000-000000000001` | 可能为空。 |
| `stageHistory[].actorName` | 操作人姓名 | string | 关联账号姓名 | `王示例` | 可能为空。 |
| `stageHistory[].changedAt` | 阶段变更时间 | string(timestamp) | `crm.opportunity_stage_history.changed_at` | `2026-11-30T13:00:00+08:00` | 按时间排序。 |

### 9.3 `linkedProductOrders[]`

见 8.6 节。该数组只用于维保商机。订单明细、合同、附件和其他订单扩展字段不在本字典内。

## 10. 枚举与选项

### 10.1 客户状态

| 编码 | 名称 | 说明 |
| --- | --- | --- |
| `active` | 启用 | 客户主档正常可用。 |
| `disabled` | 停用 | 客户主档停用。 |
| `merged` | 已合并 | 客户已合并到其他客户，合并目标见 `mergedToCustomerId`。 |

### 10.2 报备状态

| 编码 | 名称 | 说明 |
| --- | --- | --- |
| `draft` | 草稿 | 尚未正式提交。 |
| `pending` | 待审核 | 已提交，等待审批。 |
| `approved` | 已通过 | 审批通过。 |
| `rejected` | 已驳回 | 审批驳回。 |
| `cancelled` | 已取消 | 报备取消。 |
| `converted` | 已转商机 | 已创建或关联商机。 |

### 10.3 商机业务状态

| 编码 | 名称 | 说明 |
| --- | --- | --- |
| `active` | 推进中 | 商机仍在推进。 |
| `won` | 已赢单 | 已成交。 |
| `lost` | 已丢单 | 已输单。 |
| `cancelled` | 已取消 | 项目取消。 |

### 10.4 商机阶段

| 标准阶段编码 | 标准阶段名称 | 进度 | 当前数据库常见原始编码或兼容值 |
| --- | --- | --- | --- |
| `customer_contact` | 客户建联 | 10% | `registered`、`contacted`、`1`、`10` |
| `demand_discovery` | 需求挖掘 | 20%-30% | `budget`、`quoted`、`20`、`30` |
| `customer_solution` | 客户方案 | 40% | `design`、`40` |
| `poc_trial` | POC 试用 | 50% | `testing`、`poc`、`50` |
| `project_approval` | 立项推进 | 60%-70% | `70`、`project`、`approval`、`budget_approved`、`60`、`65` |
| `tender` | 招投标 | 80%-90% | `negotiation`、`tender`、`bidding`、`80`、`90` |
| `won` | 成单 | 100% | `won`、`赢单`、`成交`、`100` |
| `lost` | 输单 | 无 | `lost`、`输单`、`丢单` |
| `cancelled` | 项目取消 | 无 | `cancelled`、`项目取消`、`已取消` |

数据库 `stage_code` 当前常见列出值为 `registered`、`budget`、`design`、`testing`、`70`、`negotiation`、`won`、`lost`、`cancelled`；历史数据还可能使用百分比、中文阶段名或其他兼容值。对外同步必须同时提供标准 `stageCode` 和原始 `rawStageCode`，不能只给数据库原始编码。

### 10.5 业务类型、渠道与账号

| 字段 | 可选值 |
| --- | --- |
| 商机业务类型 | `product` 产品、`maintenance` 维保 |
| 渠道层级 | `none` 未分级、`primary` 一级渠道、`secondary` 二级渠道 |
| 渠道状态 | `pending` 待审批、`active` 启用、`rejected` 已驳回、`disabled` 停用、`archived` 归档 |
| 账号状态 | `active` 启用、`disabled` 停用、`locked` 锁定 |
| 区域层级 | `country` 国家、`big_region` 大区、`region` 区域、`province` 省、`city` 市 |

### 10.6 线索类型与来源

| 字段 | 编码与名称 |
| --- | --- |
| 线索类型 | `ordinary_sales` 普通销售线索；`tender` 招投标线索；`security_ransomware` 勒索事件；`security_data_leak` 泄密事件；`security_other` 其他安全事件 |
| 线索来源 | `channel_referral` 渠道推荐；`marketing_event` 市场活动；`existing_customer` 老客户推荐；`exhibition` 展会获客；`government_relation` 政府关系；`website_inquiry` 网络询盘；`tender_platform` 招投标平台；`security_event` 安全事件；`sales_self_developed` 销售自拓；`other` 其他 |

### 10.7 当前 UI 文本选项

以下值是当前页面选项，不是数据库级码表。历史数据可能是同一含义的其他文本，同步时应发送原始值，由接收方映射。

| 字段 | 当前 UI 选项 |
| --- | --- |
| 行业 | 金融、制造、政府/央企、医疗、教育、互联网、零售、能源、交通、其他 |
| 企业规模 | 0-100人、100-300人、300-500人、500-1000人、1000-2000人、2000-5000人、5000人以上 |
| 客户来源 / 商机来源 | 渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他 |
| 端点范围 | 10~19、20~49、50~99、100~199、200~500、500以上 |
| 跟进方式 | 电话沟通、现场拜访、线上会议、微信沟通、客户反馈 |
| 报备保护期 | 页面常用 90 天、180 天、365 天；后端允许 1～3650 天，默认 180 天 |

### 10.8 关联产品订单状态

当前订单状态机编码如下。关联产品订单摘要只透传原始编码和映射名称，不承诺接收方沿用同一状态机。

| 编码 | 名称 |
| --- | --- |
| `draft` | 草稿 |
| `pending_primary_confirm` | 待一级确认 |
| `primary_confirmed` | 一级已确认 |
| `primary_rejected` | 一级已驳回 |
| `pending_superadmin_confirm` | 待超管确认 |
| `returned_to_region` | 已退回区管 |
| `returned_to_primary` | 已退回一级 |
| `returned_to_secondary` | 已退回二级 |
| `confirmed` | 已确认 |
| `rejected` | 已驳回 |
| `cancelled` | 已取消 |
| `revision_requested` | 待回退修改审核 |
| `replaced` | 已替换 |
| `processing` | 处理中 |
| `shipped` | 已发货 |
| `completed` | 已完成 |

`pending`、`region_pending` 等值可能出现在历史或兼容数据中，正式同步应原样提供，不能静默映射。

## 11. 历史迁移扩展字段

这些字段来自 V2 客户迁移数据，当前存放在部分客户的 `crm.customers.extra_json` 中。它们不是当前新增客户流程的稳定字段，是否纳入同步必须由双方另行确认。

历史编码只原样提供，接收方不得依据编码数值推断客户等级、人员规模或跟进状态。仓库没有这些编码的权威中文映射。

| 建议交换字段名 | 中文字段名 | 类型 | 格式或枚举 | 可空 | 当前来源 | 示例值 | 稳定性 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `legacy.legacyId` | V2 客户主键 | string/number | 原值 | 是 | `extra_json.legacy_id` | `90000001` | 历史迁移 | V2 客户记录标识，不是当前 UUID。 |
| `legacy.legacySource` | V2 来源编码 | string | 原值 | 是 | `extra_json.legacy_source` | `89097` | 历史迁移 | 观察到 18 类原始值，仓库没有中文映射。 |
| `legacy.category` | V2 客户分类编码 | string/number | 观察值：`195181`、`88996`、`88997`、`88998`、`89100`、`89102`、`89103`、`89104`、`89105` | 是 | `extra_json.category` | `88998` | 历史迁移 | 不得据此推断客户等级或客户分类中文含义。 |
| `legacy.staffSize` | V2 人员规模编码 | string/number | 观察值：`88985`、`88986`、`88987`、`88988`、`88989`、`88990`、`89119`、`89120` | 是 | `extra_json.staff_size` | `88986` | 历史迁移 | 不是人数区间本身，必须由接收方确认字典。 |
| `legacy.status` | V2 跟进状态编码 | string/number | 观察值：`88991`、`88992`、`88993`、`88994` | 是 | `extra_json.status` | `88994` | 历史迁移 | 不是当前 `customerStatusCode`。 |
| `legacy.parentId` | V2 上级客户标识 | string/number | 原值 | 是 | `extra_json.parent_id` | `90000002` | 历史迁移 | 当前客户主档没有正式父子客户关系，不能直接写入当前关系。 |
| `legacy.path` | V2 客户路径 | string | 以 `/` 分隔的原值 | 是 | `extra_json.path` | `0/90000002/90000001` | 历史迁移 | 仅历史层级字符串。 |
| `legacy.departmentId` | V2 部门标识 | string/number | 原值 | 是 | `extra_json.department_id` | `5700001` | 历史迁移 | 原系统部门标识，不是当前组织 UUID。 |
| `legacy.revisitAt` | V2 最近跟进时间 | string(timestamp) | 原值 | 是 | `extra_json.revisit_at` | `2025-01-01 09:00:00` | 历史迁移 | 时间语义需接收方确认。 |
| `legacy.realRevisitAt` | V2 实际跟进时间 | string(timestamp) | 原值 | 是 | `extra_json.real_revisit_at` | `2025-01-02 10:00:00` | 历史迁移 | 当前新增流程没有独立维护。 |
| `legacy.creatorId` | V2 创建人标识 | string/number | 原值 | 是 | `extra_json.creator_id` | `2200001` | 历史迁移 | 原系统人员标识，需要接收方映射。 |
| `legacy.beforeUserId` | V2 前负责人标识 | string/number | 原值 | 是 | `extra_json.before_user_id` | `2200002` | 历史迁移 | 不是当前 `ownerUserId`。 |
| `legacy.beforeDepartmentId` | V2 前所属部门标识 | string/number | 原值 | 是 | `extra_json.before_department_id` | `5600001` | 历史迁移 | 不是当前组织 UUID。 |
| `legacy.flowIntoAt` | V2 划入公海时间 | string(timestamp) | 原值 | 是 | `extra_json.flow_into_at` | `2025-03-01 09:00:00` | 历史迁移 | 当前没有正式公海时间字段。 |
| `legacy.expectFlowAt` | V2 预计划入公海时间 | string(timestamp) | 原值 | 是 | `extra_json.expect_flow_at` | `2026-12-31 00:00:00` | 历史迁移 | 仅在历史数据出现时提供。 |
| `legacy.statusUpdatedAt` | V2 状态更新时间 | string(timestamp) | 原值 | 是 | `extra_json.status_updated_at` | `2025-01-01 09:00:00` | 历史迁移 | 时间语义需接收方确认。 |
| `legacy.beforeCustomerCommonSettingId` | V2 前公海设置标识 | string/number | 原值 | 是 | `extra_json.before_customer_common_setting_id` | `1800001` | 历史迁移 | 不是当前公海实体。 |
| `legacy.approveStatus` | V2 审批状态编码 | string/number | 观察值：`1`、`2`、`3`、`4` | 是 | `extra_json.approve_status` | `3` | 历史迁移 | 仓库没有语义映射，不得等同于当前报备状态。 |
| `legacy.approveDenyType` | V2 审批拒绝类型 | string/number | 原值 | 是 | `extra_json.approve_deny_type` | `0` | 历史迁移 | 仓库没有语义映射。 |
| `legacy.customFieldTemplateId` | V2 自定义字段模板标识 | string/number | 原值 | 是 | `extra_json.custom_field_template_id` | `2000001` | 历史迁移 | 仅历史配置标识。 |

## 12. 不纳入本次交换的数据

以下内容不得进入对外字段字典或同步载荷：

- 密码散列、密码算法、会话、访问令牌、刷新令牌、AppSecret、HMAC 密钥、Cookie 和其他认证凭据。
- 附件正文、附件二进制、上传临时文件、对象存储键、下载地址、内部文件路径、文件哈希以外的内部存储信息。
- `iam.password_credentials`、`iam.external_identities`、权限、角色、数据范围绑定、登录审计和请求级安全审计。
- `ops.files` 中与文件存储、下载和预览相关的内部字段。
- 客户 `normalized_name`、报备/商机内部匹配辅助列、`extra_json` 原对象、现有接口的兼容字段 `原始数据`。
- `deleted_by_user_id`、`delete_approval_id`、`delete_reason`、内部审批主键、审批任务分配人和内部审计日志。是否只发送“已归档”状态，需在删除语义确认后决定。
- 第三方主键和内部系统标识，例如迁移数据中的 `qixinbao_id`、`cio_pid`、`name_pinyin`、`organization_id`、`user_id`，除非接收方明确需要并完成隐私评估。
- 客户别名表 `crm.customer_aliases`。当前仅建议用于渠道 CRM 内部查重；如接收方需要，必须另行确认字段、用途和留存期限。
- 内部数据库连接信息、服务地址、部署路径、任务编号和运维日志。

## 13. JSON 示例

以下数据全部为虚构，仅用于说明字段格式。正式同步必须另行完成脱敏、权限、加密和留存评估。

### 13.1 客户

```json
{
  "customerId": "10000000-0000-4000-8000-000000000001",
  "customerNo": "KH-20261130-0001",
  "customerName": "示例科技有限公司",
  "creditCode": "91310000MA1EXAMPLE",
  "customerStatusCode": "active",
  "customerStatusName": "启用",
  "mergedToCustomerId": null,
  "industry": "互联网",
  "enterpriseScale": "100-300人",
  "source": "渠道推荐",
  "contactName": "张示例",
  "contactTitle": "信息部经理",
  "contactPhone": "13800000000",
  "contactEmail": "contact@example.com",
  "registeredAddress": "上海市浦东新区示例路 100 号",
  "cityName": "上海市",
  "legalPerson": "李示例",
  "companyStatus": "在营",
  "ownerUserId": "20000000-0000-4000-8000-000000000001",
  "ownerUsername": "demo.partner",
  "ownerName": "王示例",
  "ownerDepartmentId": null,
  "ownerDepartmentName": null,
  "owningPartnerId": "30000000-0000-4000-8000-000000000001",
  "owningPartnerNo": "PARTNER-DEMO-001",
  "owningPartnerName": "示例渠道有限公司",
  "regionId": "40000000-0000-4000-8000-000000000001",
  "regionName": "华东区",
  "archivedAt": null,
  "createdAt": "2026-11-30T10:00:00+08:00",
  "updatedAt": "2026-11-30T10:05:00+08:00"
}
```

### 13.2 客户报备

```json
{
  "registrationId": "50000000-0000-4000-8000-000000000001",
  "registrationNo": "BB-demo.partner-20261130-0001",
  "v2SourceId": "V2-REG-100001",
  "customerId": "10000000-0000-4000-8000-000000000001",
  "customerName": "示例科技有限公司",
  "creditCode": "91310000MA1EXAMPLE",
  "contactName": "张示例",
  "contactTitle": "信息部经理",
  "contactPhone": "13800000000",
  "contactEmail": "contact@example.com",
  "industry": "互联网",
  "enterpriseScale": "100-300人",
  "source": "渠道推荐",
  "registeredAddress": "上海市浦东新区示例路 100 号",
  "cityName": "上海市",
  "legalPerson": "李示例",
  "companyStatus": "在营",
  "partnerId": "30000000-0000-4000-8000-000000000001",
  "partnerNo": "PARTNER-DEMO-001",
  "partnerName": "示例渠道有限公司",
  "ownerUserId": "20000000-0000-4000-8000-000000000001",
  "ownerUsername": "demo.partner",
  "ownerName": "王示例",
  "assignedRegionManagerUserId": "20000000-0000-4000-8000-000000000002",
  "assignedRegionManagerName": "赵示例",
  "regionId": "40000000-0000-4000-8000-000000000001",
  "regionName": "华东区",
  "statusCode": "approved",
  "statusName": "已通过",
  "submittedAt": "2026-11-30T10:00:00+08:00",
  "approvedAt": "2026-11-30T11:00:00+08:00",
  "protectDays": 180,
  "expireAt": "2027-05-29",
  "hasOpportunity": true,
  "projectName": "示例终端安全项目",
  "endpointRange": "100~199",
  "projectNotes": "客户计划本季度完成选型。",
  "requirementNotes": "需要终端安全和数据防泄漏能力。",
  "submittedByUserId": "20000000-0000-4000-8000-000000000001",
  "submittedByUsername": "demo.partner",
  "submittedByName": "王示例",
  "approvedByName": "赵示例",
  "convertedOpportunityId": "60000000-0000-4000-8000-000000000001",
  "convertedAt": "2026-11-30T11:05:00+08:00",
  "opportunityName": "示例终端安全项目",
  "sourceLeadId": "70000000-0000-4000-8000-000000000001",
  "sourceLeadNo": "XS-20261101-0001",
  "sourceLeadName": "示例客户终端改造线索",
  "sourceLeadTypeCode": "ordinary_sales",
  "sourceLeadTypeName": "普通销售线索",
  "approvalHistory": [
    {
      "eventCode": "submit",
      "fromStatusCode": "draft",
      "toStatusCode": "pending",
      "reason": "提交客户报备。",
      "actorName": "王示例",
      "approvalStage": "",
      "occurredAt": "2026-11-30T10:00:00+08:00"
    },
    {
      "eventCode": "approve",
      "fromStatusCode": "pending",
      "toStatusCode": "approved",
      "reason": "资料完整，同意通过。",
      "actorName": "赵示例",
      "approvalStage": "region",
      "occurredAt": "2026-11-30T11:00:00+08:00"
    }
  ],
  "rowVersion": 3,
  "archivedAt": null,
  "createdAt": "2026-11-30T10:00:00+08:00",
  "updatedAt": "2026-11-30T11:05:00+08:00"
}
```

### 13.3 商机

```json
{
  "opportunityId": "60000000-0000-4000-8000-000000000001",
  "opportunityNo": "SJ-20261130-0001",
  "v2SourceId": null,
  "opportunityName": "示例终端安全项目",
  "customerId": "10000000-0000-4000-8000-000000000001",
  "customerName": "示例科技有限公司",
  "creditCode": "91310000MA1EXAMPLE",
  "contactName": "张示例",
  "contactTitle": "信息部经理",
  "contactPhone": "13800000000",
  "contactEmail": "contact@example.com",
  "registeredAddress": "上海市浦东新区示例路 100 号",
  "registrationId": "50000000-0000-4000-8000-000000000001",
  "registrationNo": "BB-demo.partner-20261130-0001",
  "sourceLeadId": "70000000-0000-4000-8000-000000000001",
  "sourceLeadNo": "XS-20261101-0001",
  "sourceLeadName": "示例客户终端改造线索",
  "sourceLeadTypeCode": "ordinary_sales",
  "sourceLeadTypeName": "普通销售线索",
  "partnerId": "30000000-0000-4000-8000-000000000001",
  "partnerNo": "PARTNER-DEMO-001",
  "partnerName": "示例渠道有限公司",
  "primaryPartnerId": "30000000-0000-4000-8000-000000000002",
  "primaryPartnerNo": "PARTNER-PRIMARY-DEMO",
  "primaryPartnerName": "示例一级渠道有限公司",
  "secondaryPartnerId": "30000000-0000-4000-8000-000000000001",
  "secondaryPartnerNo": "PARTNER-DEMO-001",
  "secondaryPartnerName": "示例渠道有限公司",
  "ownerUserId": "20000000-0000-4000-8000-000000000001",
  "ownerUsername": "demo.partner",
  "ownerName": "王示例",
  "assignedRegionManagerUserId": "20000000-0000-4000-8000-000000000002",
  "assignedRegionManagerName": "赵示例",
  "regionId": "40000000-0000-4000-8000-000000000001",
  "regionName": "华东区",
  "stageCode": "demand_discovery",
  "stageName": "需求挖掘",
  "rawStageCode": "budget",
  "rawStageName": "需求挖掘",
  "statusCode": "active",
  "statusName": "推进中",
  "businessTypeCode": "maintenance",
  "businessTypeName": "维保",
  "expectedAmount": 280000.00,
  "expectedCloseDate": "2026-12-31",
  "source": "渠道推荐",
  "endpointRange": "100~199",
  "projectNotes": "客户计划本季度完成选型。",
  "latestQuoteId": "80000000-0000-4000-8000-000000000001",
  "latestQuoteNo": "BJ-demo.partner-20261120-0001",
  "linkedProductOrderIds": [
    "90000000-0000-4000-8000-000000000001"
  ],
  "linkedProductOrders": [
    {
      "orderId": "90000000-0000-4000-8000-000000000001",
      "orderNo": "LS-demo.partner-20261115-0001",
      "statusCode": "confirmed",
      "statusName": "已确认",
      "totalAmount": 88800.00
    }
  ],
  "followupCount": 2,
  "latestFollowupAt": "2026-11-30T14:30:00+08:00",
  "stageHistory": [
    {
      "fromStageCode": "registered",
      "toStageCode": "budget",
      "rawStageName": "需求挖掘",
      "actorUserId": "20000000-0000-4000-8000-000000000001",
      "actorName": "王示例",
      "changedAt": "2026-11-30T13:00:00+08:00"
    }
  ],
  "rowVersion": 5,
  "archivedAt": null,
  "createdAt": "2026-11-30T11:10:00+08:00",
  "updatedAt": "2026-11-30T14:30:00+08:00"
}
```

### 13.4 商机跟进

```json
{
  "followupId": "a0000000-0000-4000-8000-000000000001",
  "opportunityId": "60000000-0000-4000-8000-000000000001",
  "followupAt": "2026-11-30T14:30:00+08:00",
  "actorUserId": "20000000-0000-4000-8000-000000000001",
  "actorUsername": "demo.partner",
  "actorName": "王示例",
  "method": "电话沟通",
  "stageCode": "demand_discovery",
  "stageName": "需求挖掘",
  "rawStageCode": "budget",
  "content": "客户确认本期优先建设终端安全能力。",
  "nextStep": "下周提供方案初稿。",
  "nextActionAt": null
}
```

### 13.5 关联对象

```json
{
  "partner": {
    "partnerId": "30000000-0000-4000-8000-000000000001",
    "v2SourceId": "V2-PARTNER-300001",
    "partnerNo": "PARTNER-DEMO-001",
    "partnerName": "示例渠道有限公司",
    "partnerLevelCode": "secondary",
    "partnerLevelName": "二级渠道",
    "regionId": "40000000-0000-4000-8000-000000000001",
    "cityName": "上海市",
    "contactName": "钱示例",
    "contactPhone": "13800000001",
    "contactEmail": "partner@example.com",
    "statusCode": "active",
    "statusName": "启用",
    "joinedOn": "2025-01-01"
  },
  "user": {
    "userId": "20000000-0000-4000-8000-000000000001",
    "v2SourceId": "V2-USER-200001",
    "username": "demo.partner",
    "displayName": "王示例",
    "statusCode": "active",
    "regionId": "40000000-0000-4000-8000-000000000001",
    "orgUnitId": null,
    "orgUnitName": null
  },
  "region": {
    "regionId": "40000000-0000-4000-8000-000000000001",
    "regionCode": "REGION-DEMO-001",
    "regionName": "华东区",
    "regionLevel": "region",
    "parentRegionId": "40000000-0000-4000-8000-000000000000",
    "parentRegionName": "中国区"
  },
  "sourceLead": {
    "leadId": "70000000-0000-4000-8000-000000000001",
    "leadNo": "XS-20261101-0001",
    "leadName": "示例客户终端改造线索",
    "leadTypeCode": "ordinary_sales",
    "leadTypeName": "普通销售线索",
    "sourceCode": "channel_referral",
    "sourceName": "渠道推荐"
  }
}
```

## 14. 对接前仍需确认的事项

1. 内部 CRM 的商机提报字段清单和选项编码已收到并完成整理；仍需确认接收方实际使用的字段映射、必填校验、默认值、缺字段降级和是否接受我方原始值。
2. 是否同步 V2 历史迁移字段；如果同步，接收方能否解释 `category`、`staff_size`、`status`、`approve_status` 等原始编码。
3. 同步触发时点：报备提交、报备审批通过、商机创建、商机更新、跟进新增，还是由统一变更日志驱动。
4. 全量初始化与增量更新的边界；是否需要历史事件补发和失败重试。
5. 接收接口、网络访问、认证方式、签名、IP 白名单、超时和重试策略。
6. 幂等键、版本冲突处理、客户重复匹配规则，以及接收方缺字段时的默认值或待补录策略。
7. 客户、报备、商机的删除、取消、合并和归档如何对外表达，是否需要 tombstone 或状态撤回。
8. 联系人、电话、邮箱、地址等敏感字段的最小化范围、加密方式、访问权限和留存期限。

在上述事项确认前，不应把本字典描述为已上线接口，也不应据此直接创建同步代码、数据库迁移或部署配置。
