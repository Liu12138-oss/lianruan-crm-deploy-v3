# 新建商机同步到内部 CRM：表结构建议

> 数据方向：渠道 CRM → 内部 CRM，单向。  
> 建议逻辑表名：`channel_opportunity_sync`。  
> 事件类型：`opportunity.created`。  
> 字段总数：54 个字段，其中 6 个同步元数据、48 个商机数据字段。  
> 本文件是逻辑字段结构，不是特定数据库的可执行 DDL。

## 结构摘要

| 项目 | 建议 |
| --- | --- |
| 逻辑表名 | `channel_opportunity_sync` |
| 事件类型 | `opportunity.created` |
| 记录粒度 | 每个新建商机 1 条事件记录 |
| 主键 | `event_id` |
| 商机业务唯一键 | `source_system` + `source_opportunity_id` |
| 字段命名 | 报文 camelCase；列名 snake_case |
| 时间格式 | ISO 8601，带时区 |

## 对方必填字段覆盖

对方新增页 21 个必填字段中，我方直接有 3 个、部分有 8 个、没有 10 个；另有隐藏必填 `[客户]创建人` 当前没有稳定来源。全部必填 22 个字段行的覆盖为：有 3 个、部分有 8 个、无 11 个。

### 本表未包含的必填字段

- 签约季度
- 生态项目分类
- 信创项目
- 实施方
- 签约承诺
- 售前
- 产品解决方案
- 行业解决方案
- 平行解决方案
- 被续签合同号
- [客户]创建人

这些字段由接收方按自己的规则处理为空值、默认值、人工补录或拒绝；渠道 CRM 首期不补字段。

## 新增必填字段覆盖明细

| 区段 | 对方字段 | 我方可用性 | 我方对应字段 | 本表是否包含 | 处理说明 |
| --- | --- | --- | --- | --- | --- |
| 新增页 | 签约季度 | 无 | 无 | 否 | 当前没有独立“签约季度”字段；expectedCloseDate 是预计签单日期，不建议自行派生后冒充已有值。 |
| 新增页 | 生态项目分类 | 无 | 无 | 否 | 当前没有“生态项目分类”字段。 |
| 新增页 | 信创项目 | 无 | 无 | 否 | 当前没有“信创项目”字段。 |
| 新增页 | 实施方 | 无 | 无 | 否 | 当前没有“实施方”字段；渠道名称不能替代实施方。 |
| 新增页 | 签约承诺 | 无 | 无 | 否 | 当前没有“签约承诺”字段。 |
| 新增页 | 售前 | 无 | 无 | 否 | 当前没有“售前”字段；负责人或部门不能替代售前角色。 |
| 新增页 | 产品解决方案 | 无 | 无 | 否 | 当前没有“产品解决方案”多选字段；关联产品订单摘要不能替代解决方案。 |
| 新增页 | 行业解决方案 | 无 | 无 | 否 | 当前没有“行业解决方案”字段。 |
| 新增页 | 平行解决方案 | 无 | 无 | 否 | 当前没有“平行解决方案”多选字段。 |
| 新增页 | 被续签合同号 | 无 | 无 | 否 | 当前没有“被续签合同号”字段；关联报价或订单编号不能等同合同号。 |
| 隐藏/系统 | [客户]创建人 | 无 | 无 | 否 | 客户表没有创建人字段，审计日志不作为稳定交换字段；该字段在对方模板中为必填，是明确缺口。 |
| 新增页 | 代理商全称 | 部分有 | partnerName；primaryPartnerName | 是 | 渠道名称不保证等于对方“代理商全称”，也不保证是工商登记全称。 |
| 新增页 | 线索编号 | 部分有 | sourceLeadNo | 是 | 只有线索转商机或报备来源时存在；编号格式与对方不同，人工商机为空。 |
| 新增页 | 销售阶段（成功率） | 部分有 | stageCode；stageName；rawStageCode；rawStageName | 是 | 对方使用成功率文本和 field_values ID，值域及阶段口径不同；同步时应同时发送标准阶段码和原始阶段码，由接收方映射。 |
| 新增页 | 项目现状及关键点 | 部分有 | projectNotes | 是 | 项目备注语义接近，但不保证包含对方要求的“项目现状及关键点”结构；接收方需允许为空或补录。 |
| 新增页 | 项目类别 | 部分有 | businessTypeCode；businessTypeName | 是 | 对方有产品、扩容、服务、租用、开发五种；我方只有产品和维保，不能完整映射。 |
| 新增页 | 商机来源 | 部分有 | source | 是 | 对方有 27 个商机来源选项；我方 7 个值为自由文本，接收方负责映射。 |
| 新增页 | 关联产品 | 部分有 | linkedProductOrderIds；linkedProductOrders | 是 | 仅维保商机可能有关联；这是维保产品订单摘要，不等同于对方完整产品目录的多对多关系。 |
| 新增页 | 预计签单日期 | 部分有 | expectedCloseDate | 是 | 值存于扩展字段，不是正式列；当前新建页面选填，不能保证有值。 |
| 新增页 | 项目名称 | 有 | opportunityName | 是 | 值存于扩展字段，但当前新建商机流程要求必填。 |
| 新增页 | 最终客户 | 有 | customerId；customerName；creditCode | 是 | 可直接提供客户内部编号、名称和信用代码；接收方按自身客户匹配规则处理。 |
| 新增页 | 预计有效收入 | 有 | expectedAmount | 是 | 可直接提供；接收方仍应按自己的金额精度和币种规则处理。 |

## 字段明细

| 序号 | 分组 | JSON字段名 | 建议列名 | 中文字段名 | 类型 | 可空 | 我方必填 | 值域或格式 | 示例值 | 当前来源 |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 同步元数据 | `syncVersion` | `sync_version` | 结构版本 | string | 否 | 是 | 固定值：1.0 | 1.0 | 同步程序生成 |
| 2 | 同步元数据 | `eventId` | `event_id` | 同步事件编号 | uuid | 否 | 是 | UUID | 90000000-0000-4000-8000-000000000101 | 同步程序生成 |
| 3 | 同步元数据 | `eventType` | `event_type` | 事件类型 | string | 否 | 是 | 固定值：opportunity.created | opportunity.created | 同步程序生成 |
| 4 | 同步元数据 | `eventTime` | `event_time` | 事件发生时间 | timestamp | 否 | 是 | ISO 8601，带时区 | 2026-12-02T10:00:00+08:00 | 同步程序生成 |
| 5 | 同步元数据 | `sourceSystem` | `source_system` | 来源系统 | string | 否 | 是 | 固定值：channel_crm | channel_crm | 同步程序生成 |
| 6 | 同步元数据 | `sourceOpportunityId` | `source_opportunity_id` | 来源商机内部编号 | uuid | 否 | 是 | UUID | 60000000-0000-4000-8000-000000000001 | crm.opportunities.id |
| 7 | 商机标识 | `opportunityNo` | `opportunity_no` | 商机编号 | string | 否 | 是 | SJ-YYYYMMDD-四位流水 | SJ-20261202-0001 | crm.opportunities.opportunity_no |
| 8 | 商机标识 | `opportunityName` | `opportunity_name` | 项目名称 | string | 否 | 是 | 自由文本；当前新建必填 | 示例终端安全改造项目 | crm.opportunities.extra_json.name/opportunityName |
| 9 | 客户信息 | `customerId` | `customer_id` | 客户内部编号 | uuid | 否 | 是 | UUID | 10000000-0000-4000-8000-000000000001 | crm.opportunities.customer_id |
| 10 | 客户信息 | `customerName` | `customer_name` | 客户名称 | string | 否 | 是 | 1～120 字符 | 示例科技有限公司 | 关联 crm.customers.customer_name |
| 11 | 客户信息 | `creditCode` | `credit_code` | 统一社会信用代码 | string | 是 | 否 | 18 位数字或大写字母 | 91310000MA1EXAMPLE | 关联 crm.customers.credit_code |
| 12 | 客户信息 | `customerIndustry` | `customer_industry` | 客户所属行业 | string | 是 | 否 | 当前 UI：金融、制造、政府/央企、医疗、教育、互联网、零售、能源、交通、其他 | 互联网 | 关联 crm.customers.extra_json.industry |
| 13 | 联系人快照 | `contactName` | `contact_name` | 联系人 | string | 是 | 否 | 最长 50 字符 | 张示例 | 关联客户 extra_json.contact/contactName |
| 14 | 联系人快照 | `contactTitle` | `contact_title` | 联系人职务 | string | 是 | 否 | 最长 80 字符 | 信息部经理 | 关联客户 extra_json.position/contactTitle |
| 15 | 联系人快照 | `contactPhone` | `contact_phone` | 联系电话 | string | 是 | 否 | 手机号或带区号座机 | 13800000000 | 关联客户 extra_json.phone/contactPhone |
| 16 | 联系人快照 | `contactEmail` | `contact_email` | 联系邮箱 | string | 是 | 否 | 邮箱格式，最长 254 字符 | contact@example.com | 关联客户 extra_json.email/contactEmail |
| 17 | 来源追溯 | `registrationId` | `registration_id` | 关联报备内部编号 | uuid | 是 | 否 | UUID | 50000000-0000-4000-8000-000000000001 | crm.opportunities.registration_id |
| 18 | 来源追溯 | `registrationNo` | `registration_no` | 关联报备业务编号 | string | 是 | 否 | BB-提报账号-YYYYMMDD-四位流水 | BB-demo.partner-20261202-0001 | 关联 crm.registrations.registration_no |
| 19 | 来源追溯 | `sourceLeadId` | `source_lead_id` | 来源线索内部编号 | uuid | 是 | 否 | UUID | 70000000-0000-4000-8000-000000000001 | crm.opportunities.source_lead_id |
| 20 | 来源追溯 | `sourceLeadNo` | `source_lead_no` | 来源线索编号 | string | 是 | 否 | XS-YYYYMMDD-四位流水 | XS-20261202-0001 | crm.leads.lead_no；兜底报备 leadNo |
| 21 | 来源追溯 | `sourceLeadName` | `source_lead_name` | 来源线索名称 | string | 是 | 否 | 自由文本 | 示例客户终端改造线索 | crm.leads.lead_name；兜底报备 leadName |
| 22 | 渠道归属 | `partnerId` | `partner_id` | 最终归属渠道编号 | uuid | 是 | 否 | UUID | 30000000-0000-4000-8000-000000000001 | crm.opportunities.partner_id |
| 23 | 渠道归属 | `partnerNo` | `partner_no` | 最终归属渠道业务编号 | string | 是 | 否 | 自由文本 | PARTNER-DEMO-001 | partner_code，缺失时使用 v2_source_id |
| 24 | 渠道归属 | `partnerName` | `partner_name` | 最终归属渠道名称 | string | 是 | 否 | 自由文本 | 示例渠道有限公司 | 关联 channel.partners.partner_name |
| 25 | 渠道归属 | `primaryPartnerId` | `primary_partner_id` | 一级渠道编号 | uuid | 是 | 否 | UUID | 30000000-0000-4000-8000-000000000002 | crm.opportunities.primary_partner_id |
| 26 | 渠道归属 | `primaryPartnerNo` | `primary_partner_no` | 一级渠道业务编号 | string | 是 | 否 | 自由文本 | PARTNER-PRIMARY-DEMO | 关联一级渠道 partner_code/v2_source_id |
| 27 | 渠道归属 | `primaryPartnerName` | `primary_partner_name` | 一级渠道名称 | string | 是 | 否 | 自由文本 | 示例一级渠道有限公司 | 关联一级渠道 partner_name |
| 28 | 负责人归属 | `ownerUserId` | `owner_user_id` | 商机负责人编号 | uuid | 是 | 否 | UUID | 20000000-0000-4000-8000-000000000001 | crm.opportunities.owner_user_id |
| 29 | 负责人归属 | `ownerUsername` | `owner_username` | 商机负责人账号 | string | 是 | 否 | 登录账号 | demo.partner | 关联 iam.users.username |
| 30 | 负责人归属 | `ownerName` | `owner_name` | 商机负责人姓名 | string | 是 | 否 | 自由文本 | 王示例 | 关联 iam.users.display_name |
| 31 | 负责人归属 | `ownerDepartmentName` | `owner_department_name` | 负责人部门名称 | string | 是 | 否 | 自由文本 | 渠道合作部 | 关联负责人账号的 org_unit |
| 32 | 区域 | `regionId` | `region_id` | 所属区域编号 | uuid | 是 | 否 | UUID | 40000000-0000-4000-8000-000000000001 | crm.opportunities.region_id |
| 33 | 区域 | `regionName` | `region_name` | 所属区域名称 | string | 是 | 否 | 自由文本 | 华东区 | 关联 org.regions.region_name |
| 34 | 销售阶段与状态 | `stageCode` | `stage_code` | 标准商机阶段编码 | string | 否 | 是 | customer_contact、demand_discovery、customer_solution、poc_trial、project_approval、tender、won、lost、cancelled | demand_discovery | 由原始阶段标准化 |
| 35 | 销售阶段与状态 | `stageName` | `stage_name` | 标准商机阶段名称 | string | 否 | 是 | 客户建联、需求挖掘、客户方案、POC试用、立项推进、招投标、成单、输单、项目取消 | 需求挖掘 | 由 stageCode 映射 |
| 36 | 销售阶段与状态 | `rawStageCode` | `raw_stage_code` | 原始阶段编码 | string | 是 | 否 | 常见值：registered、budget、design、testing、70、negotiation、won、lost、cancelled；历史值可能不同 | budget | crm.opportunities.stage_code |
| 37 | 销售阶段与状态 | `rawStageName` | `raw_stage_name` | 原始阶段名称 | string | 是 | 否 | 自由文本；可能含历史百分比或中文 | 需求挖掘 | crm.opportunities.raw_stage_name |
| 38 | 销售阶段与状态 | `statusCode` | `status_code` | 商机业务状态编码 | string | 否 | 是 | active、won、lost、cancelled | active | crm.opportunities.status_code |
| 39 | 销售阶段与状态 | `statusName` | `status_name` | 商机业务状态名称 | string | 否 | 是 | 推进中、已赢单、已丢单、已取消 | 推进中 | 由 statusCode 映射 |
| 40 | 销售阶段与状态 | `businessTypeCode` | `business_type_code` | 业务类型编码 | string | 否 | 是 | product、maintenance | product | crm.opportunities.business_type_code |
| 41 | 销售阶段与状态 | `businessTypeName` | `business_type_name` | 业务类型名称 | string | 否 | 是 | 产品、维保 | 产品 | 由 businessTypeCode 映射 |
| 42 | 金额与项目 | `expectedAmount` | `expected_amount` | 预计有效收入 | number | 否 | 是 | 非负数值，两位小数；当前新建要求大于 0 | 280000.00 | crm.opportunities.expected_amount |
| 43 | 金额与项目 | `expectedCloseDate` | `expected_close_date` | 预计签单日期 | date | 是 | 否 | YYYY-MM-DD | 2026-12-31 | crm.opportunities.extra_json.expectedClose/signDate |
| 44 | 金额与项目 | `source` | `source` | 商机来源 | string | 是 | 是 | 渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他 | 渠道推荐 | crm.opportunities.extra_json.source |
| 45 | 金额与项目 | `endpointRange` | `endpoint_range` | 预计端点范围 | string | 是 | 否 | 10~19、20~49、50~99、100~199、200~500、500以上 | 100~199 | crm.opportunities.extra_json.endpoints/endpointRange |
| 46 | 金额与项目 | `projectNotes` | `project_notes` | 项目备注 | string | 是 | 否 | 自由文本，最长 2000 字符 | 客户计划本季度完成选型。 | crm.opportunities.extra_json.projectNotes |
| 47 | 关联产品 | `linkedProductOrderIds` | `linked_product_order_ids` | 关联产品订单编号数组 | array<uuid> | 是 | 否 | UUID 数组；无关联时为 [] | [] | crm.maintenance_opportunity_product_orders |
| 48 | 关联产品 | `linkedProductOrders` | `linked_product_orders` | 关联产品订单摘要数组 | array<object> | 是 | 否 | 对象字段：orderId、orderNo、statusCode、statusName、totalAmount | [] | 维保商机关联订单聚合 |
| 49 | 最新跟进 | `latestFollowupContent` | `latest_followup_content` | 最新跟进内容 | string | 是 | 否 | 自由文本，最长 2000 字符 | 客户确认本期优先建设终端安全能力。 | crm.opportunity_followups.content（最新一条） |
| 50 | 最新跟进 | `latestFollowupAt` | `latest_followup_at` | 最新跟进时间 | timestamp | 是 | 否 | ISO 8601，带时区 | 2026-12-02T14:30:00+08:00 | MAX(crm.opportunity_followups.followup_at) |
| 51 | 最新跟进 | `nextFollowupAt` | `next_followup_at` | 下次跟进时间 | timestamp | 是 | 否 | ISO 8601，带时区 | 2026-12-05T10:00:00+08:00 | crm.opportunity_followups.next_action_at（最新一条） |
| 52 | 版本与时间 | `rowVersion` | `row_version` | 记录版本号 | integer | 否 | 是 | 正整数 | 1 | crm.opportunities.row_version |
| 53 | 版本与时间 | `createdAt` | `created_at` | 商机创建时间 | timestamp | 否 | 是 | ISO 8601，带时区 | 2026-12-02T10:00:00+08:00 | crm.opportunities.created_at |
| 54 | 版本与时间 | `updatedAt` | `updated_at` | 商机更新时间 | timestamp | 否 | 是 | ISO 8601，带时区 | 2026-12-02T14:30:00+08:00 | crm.opportunities.updated_at |

## 值域与固定值

| 字段 | 值类型 | 值 | 说明 |
| --- | --- | --- | --- |
| syncVersion | 固定值 | 1.0 | 首期报文结构版本。 |
| eventType | 固定值 | opportunity.created | 首期只处理新建商机。 |
| sourceSystem | 固定值 | channel_crm | 来源系统固定标识。 |
| stageCode / stageName | 标准阶段 | customer_contact | 客户建联 |
| stageCode / stageName | 标准阶段 | demand_discovery | 需求挖掘 |
| stageCode / stageName | 标准阶段 | customer_solution | 客户方案 |
| stageCode / stageName | 标准阶段 | poc_trial | POC试用 |
| stageCode / stageName | 标准阶段 | project_approval | 立项推进 |
| stageCode / stageName | 标准阶段 | tender | 招投标 |
| stageCode / stageName | 标准阶段 | won | 成单 |
| stageCode / stageName | 标准阶段 | lost | 输单 |
| stageCode / stageName | 标准阶段 | cancelled | 项目取消 |
| statusCode / statusName | 商机状态 | active | 推进中 |
| statusCode / statusName | 商机状态 | won | 已赢单 |
| statusCode / statusName | 商机状态 | lost | 已丢单 |
| statusCode / statusName | 商机状态 | cancelled | 已取消 |
| businessTypeCode / businessTypeName | 业务类型 | product | 产品 |
| businessTypeCode / businessTypeName | 业务类型 | maintenance | 维保 |
| source | 当前界面选项 | 渠道推荐 | 自由文本；历史值可能不同。 |
| source | 当前界面选项 | 市场活动 | 自由文本；历史值可能不同。 |
| source | 当前界面选项 | 老客户续约 | 自由文本；历史值可能不同。 |
| source | 当前界面选项 | 展会获客 | 自由文本；历史值可能不同。 |
| source | 当前界面选项 | 政府关系 | 自由文本；历史值可能不同。 |
| source | 当前界面选项 | 网络询盘 | 自由文本；历史值可能不同。 |
| source | 当前界面选项 | 其他 | 自由文本；历史值可能不同。 |
| endpointRange | 当前界面选项 | 10~19 | 自由文本；历史值可能不同。 |
| endpointRange | 当前界面选项 | 20~49 | 自由文本；历史值可能不同。 |
| endpointRange | 当前界面选项 | 50~99 | 自由文本；历史值可能不同。 |
| endpointRange | 当前界面选项 | 100~199 | 自由文本；历史值可能不同。 |
| endpointRange | 当前界面选项 | 200~500 | 自由文本；历史值可能不同。 |
| endpointRange | 当前界面选项 | 500以上 | 自由文本；历史值可能不同。 |
| rawStageCode | 常见原始值 | registered | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | budget | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | design | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | testing | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | 70 | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | negotiation | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | won | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | lost | 保留原始阶段，接收方以其自身规则映射。 |
| rawStageCode | 常见原始值 | cancelled | 保留原始阶段，接收方以其自身规则映射。 |
| linkedProductOrders[] | 对象字段 | orderId | 维保订单内部编号，UUID。 |
| linkedProductOrders[] | 对象字段 | orderNo | 维保订单业务编号，可能使用兜底值。 |
| linkedProductOrders[] | 对象字段 | statusCode | 订单状态机编码，原样提供。 |
| linkedProductOrders[] | 对象字段 | statusName | 订单状态名称，展示用。 |
| linkedProductOrders[] | 对象字段 | totalAmount | 订单金额，非负数值。 |

## 示例报文

```json
{
  "syncVersion": "1.0",
  "eventId": "90000000-0000-4000-8000-000000000101",
  "eventType": "opportunity.created",
  "eventTime": "2026-12-02T10:00:00+08:00",
  "sourceSystem": "channel_crm",
  "sourceOpportunityId": "60000000-0000-4000-8000-000000000001",
  "opportunityNo": "SJ-20261202-0001",
  "opportunityName": "示例终端安全改造项目",
  "customerId": "10000000-0000-4000-8000-000000000001",
  "customerName": "示例科技有限公司",
  "creditCode": "91310000MA1EXAMPLE",
  "customerIndustry": "互联网",
  "contactName": "张示例",
  "contactTitle": "信息部经理",
  "contactPhone": "13800000000",
  "contactEmail": "contact@example.com",
  "registrationId": "50000000-0000-4000-8000-000000000001",
  "registrationNo": "BB-demo.partner-20261202-0001",
  "sourceLeadId": "70000000-0000-4000-8000-000000000001",
  "sourceLeadNo": "XS-20261202-0001",
  "sourceLeadName": "示例客户终端改造线索",
  "partnerId": "30000000-0000-4000-8000-000000000001",
  "partnerNo": "PARTNER-DEMO-001",
  "partnerName": "示例渠道有限公司",
  "primaryPartnerId": "30000000-0000-4000-8000-000000000002",
  "primaryPartnerNo": "PARTNER-PRIMARY-DEMO",
  "primaryPartnerName": "示例一级渠道有限公司",
  "ownerUserId": "20000000-0000-4000-8000-000000000001",
  "ownerUsername": "demo.partner",
  "ownerName": "王示例",
  "ownerDepartmentName": "渠道合作部",
  "regionId": "40000000-0000-4000-8000-000000000001",
  "regionName": "华东区",
  "stageCode": "demand_discovery",
  "stageName": "需求挖掘",
  "rawStageCode": "budget",
  "rawStageName": "需求挖掘",
  "statusCode": "active",
  "statusName": "推进中",
  "businessTypeCode": "product",
  "businessTypeName": "产品",
  "expectedAmount": 280000,
  "expectedCloseDate": "2026-12-31",
  "source": "渠道推荐",
  "endpointRange": "100~199",
  "projectNotes": "客户计划本季度完成选型。",
  "linkedProductOrderIds": [],
  "linkedProductOrders": [],
  "latestFollowupContent": "客户确认本期优先建设终端安全能力。",
  "latestFollowupAt": "2026-12-02T14:30:00+08:00",
  "nextFollowupAt": "2026-12-05T10:00:00+08:00",
  "rowVersion": 1,
  "createdAt": "2026-12-02T10:00:00+08:00",
  "updatedAt": "2026-12-02T14:30:00+08:00"
}
```

## 同步规则

- 首期只处理新建商机，事件类型固定为 `opportunity.created`；更新、关闭、取消、删除、合并和历史补发另议。
- `event_id` 用于接收方去重；`source_system` + `source_opportunity_id` 用于商机 upsert。
- 可空字段无值时不发送或发送 `null`；数组无值时发送 `[]`；不得用 0、空字符串或默认用户替代真实业务值。
- 阶段同时发送标准阶段码/名称和原始阶段码/名称；接收方以标准阶段码为主，原始值用于追溯。
- 项目名称、最终客户、预计有效收入、销售阶段、商机来源是我方新建商机流程已有或要求填写的数据；预计签单日期、联系人、渠道、线索、关联产品和跟进摘要可能为空。
- `extra_json` 只按白名单读取，不整体透传；本表不包含附件正文、密码、令牌、会话、密钥、内部文件路径和审计安全字段。
- 联系人、电话、邮箱属于敏感数据；传输和存储需约定加密、访问权限和留存期限。
- 本表不包含对方必填而当前 CRM 没有的字段，也不把对方选项编码写回渠道 CRM 主数据。

