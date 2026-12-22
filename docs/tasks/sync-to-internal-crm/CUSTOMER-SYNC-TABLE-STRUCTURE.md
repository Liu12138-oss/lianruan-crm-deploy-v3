# 渠道 CRM 新建客户同步表结构（建议稿）

> 数据方向：渠道 CRM → 内部 CRM，单向。  
> 建议逻辑表名：`channel_customer_sync`。  
> 事件类型：`customer.created`。  
> 本文件是逻辑字段结构，不是特定数据库的可执行 DDL。

## 结构摘要

| 项目 | 建议 |
| --- | --- |
| 字段总数 | 34 个字段：6 个同步元数据 + 28 个客户数据 |
| 主键 | `event_id` |
| 客户业务唯一键 | `source_system` + `source_customer_id` |
| 接收方写入方式 | 按客户业务唯一键 upsert；按 `event_id` 去重 |
| 时间格式 | ISO 8601，带时区 |

## 字段明细

| 序号 | 分组 | JSON字段名 | 建议列名 | 中文字段名 | 类型 | 长度 | 可空 | 我方必填 | 值域或格式 | 示例值 | 当前来源 | 说明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 同步元数据 | `syncVersion` | `sync_version` | 结构版本 | string | 8 | 否 | 是 | 固定值：1.0 | 1.0 | 同步程序生成 | 用于接收方识别报文结构版本。 |
| 2 | 同步元数据 | `eventId` | `event_id` | 同步事件编号 | uuid |  | 否 | 是 | UUID | 90000000-0000-4000-8000-000000000001 | 同步程序生成 | 全局唯一，建议作为事件主键和幂等键。 |
| 3 | 同步元数据 | `eventType` | `event_type` | 事件类型 | string | 32 | 否 | 是 | 固定值：customer.created | customer.created | 同步程序生成 | 首期只覆盖新建客户。 |
| 4 | 同步元数据 | `eventTime` | `event_time` | 事件发生时间 | timestamp |  | 否 | 是 | ISO 8601，带时区 | 2026-11-30T10:00:00+08:00 | 同步程序生成 | 记录事件生成时间，不是客户创建时间。 |
| 5 | 同步元数据 | `sourceSystem` | `source_system` | 来源系统 | string | 32 | 否 | 是 | 固定值：channel_crm | channel_crm | 同步程序生成 | 用于接收方区分外部系统。 |
| 6 | 同步元数据 | `sourceCustomerId` | `source_customer_id` | 来源客户编号 | uuid |  | 否 | 是 | UUID | 10000000-0000-4000-8000-000000000001 | crm.customers.id | 来源客户主键；建议接收方按 source_system + source_customer_id 做 upsert。 |
| 7 | 客户主档 | `customerNo` | `customer_no` | 客户业务编号 | string | 64 | 是 | 否 | 自由文本；有值才发送 | KH-20261130-0001 | crm.customers.extra_json.customerNo/customerCode/客户编号 | 当前没有正式客户编号列，不能保证存在。 |
| 8 | 客户主档 | `customerName` | `customer_name` | 客户名称 | string | 120 | 否 | 是 | 1～120字符 | 示例科技有限公司 | crm.customers.customer_name | 对方必填项，可直接提供。 |
| 9 | 客户主档 | `creditCode` | `credit_code` | 统一社会信用代码 | string | 18 | 是 | 否 | 18位数字或大写字母 | 91310000MA1EXAMPLE | crm.customers.credit_code | 对方必填项；我方允许为空，接收方需处理缺失。 |
| 10 | 客户主档 | `customerStatusCode` | `customer_status_code` | 客户状态编码 | string | 16 | 否 | 是 | active、disabled、merged | active | crm.customers.status_code | 客户主档状态，不是销售跟进状态；接收方以编码为准。 |
| 11 | 客户主档 | `customerStatusName` | `customer_status_name` | 客户状态名称 | string | 16 | 否 | 是 | 启用、停用、已合并 | 启用 | 由 customerStatusCode 映射 | 派生字段，可展示；发生冲突时以编码为准。 |
| 12 | 客户主档 | `industry` | `industry` | 所属行业 | string | 64 | 是 | 否 | 当前UI：金融、制造、政府/央企、医疗、教育、互联网、零售、能源、交通、其他 | 互联网 | crm.customers.extra_json.industry | 对方必填项；我方为自由文本，选项和粒度与对方不同。 |
| 13 | 客户主档 | `enterpriseScale` | `enterprise_scale` | 人员规模 | string | 32 | 是 | 否 | 0-100人、100-300人、300-500人、500-1000人、1000-2000人、2000-5000人、5000人以上 | 100-300人 | crm.customers.extra_json.enterpriseScale | 对方必填项；我方7档与对方8档不同，历史值可能是 V2 编码。 |
| 14 | 客户主档 | `source` | `source` | 客户来源 | string | 32 | 是 | 否 | 渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他 | 渠道推荐 | crm.customers.extra_json.source | 对方选项与我方不同，接收方负责映射。 |
| 15 | 联系人信息 | `contactName` | `contact_name` | 联系人 | string | 80 | 是 | 否 | 最长80字符 | 张示例 | crm.customers.extra_json.contact/contactName/联系人 | 敏感字段；对方新增表单不显示，但详情使用。 |
| 16 | 联系人信息 | `contactTitle` | `contact_title` | 联系人职务 | string | 80 | 是 | 否 | 最长80字符 | 信息部经理 | crm.customers.extra_json.position/contactTitle | 敏感字段；可能为空。 |
| 17 | 联系人信息 | `contactPhone` | `contact_phone` | 联系电话 | string | 24 | 是 | 否 | 手机号或带区号座机 | 13800000000 | crm.customers.extra_json.phone/contactPhone/mobile | 对方必填项；敏感字段，可能为空。 |
| 18 | 联系人信息 | `contactEmail` | `contact_email` | 联系邮箱 | string | 254 | 是 | 否 | 邮箱格式，最长254字符 | contact@example.com | crm.customers.extra_json.email/contactEmail | 敏感字段；可能为空。 |
| 19 | 地址信息 | `registeredAddress` | `registered_address` | 注册地址 | string | 300 | 是 | 否 | 最长300字符 | 上海市浦东新区示例路100号 | crm.customers.extra_json.address/registeredAddress/注册地址 | 我方语义为注册地址，不是任意联系地址。 |
| 20 | 地址信息 | `cityName` | `city_name` | 城市 | string | 64 | 是 | 否 | 自由文本 | 上海市 | 优先 crm.customers.city_name，其次 extra_json.city | 没有全国标准行政区划编码。 |
| 21 | 工商信息 | `legalPerson` | `legal_person` | 法定代表人 | string | 80 | 是 | 否 | 最长80字符 | 李示例 | crm.customers.extra_json.legalPerson | 对方模板未要求，但属于我方现有客户字段。 |
| 22 | 工商信息 | `companyStatus` | `company_status` | 经营状态 | string | 64 | 是 | 否 | 自由文本 | 在营 | crm.customers.extra_json.companyStatus | 对方模板未要求，无数据库码表约束。 |
| 23 | 归属信息 | `ownerUserId` | `owner_user_id` | 负责人编号 | uuid |  | 是 | 否 | UUID | 20000000-0000-4000-8000-000000000001 | crm.customers.owner_user_id | 负责人内部编号，可空。 |
| 24 | 归属信息 | `ownerUsername` | `owner_username` | 负责人账号 | string | 64 | 是 | 否 | 登录账号 | demo.partner | 关联 iam.users.username | 派生字段；与负责人编号同时提供。 |
| 25 | 归属信息 | `ownerName` | `owner_name` | 负责人姓名 | string | 80 | 是 | 否 | 自由文本 | 王示例 | 关联 iam.users.display_name | 派生字段。 |
| 26 | 归属信息 | `ownerDepartmentId` | `owner_department_id` | 负责人部门编号 | uuid |  | 是 | 否 | UUID | 50000000-0000-4000-8000-000000000001 | 关联账号的 org_unit_id | 渠道账号可能没有内部部门。 |
| 27 | 归属信息 | `ownerDepartmentName` | `owner_department_name` | 负责人部门名称 | string | 120 | 是 | 否 | 自由文本 | 渠道合作部 | 关联 org.org_units.unit_name | 派生字段；可能为空。 |
| 28 | 归属信息 | `owningPartnerId` | `owning_partner_id` | 归属渠道编号 | uuid |  | 是 | 否 | UUID | 30000000-0000-4000-8000-000000000001 | crm.customers.owner_partner_id | 渠道主键，可空。 |
| 29 | 归属信息 | `owningPartnerNo` | `owning_partner_no` | 归属渠道业务编号 | string | 64 | 是 | 否 | 自由文本 | PARTNER-DEMO-001 | partner_code，缺失时用 v2_source_id，再兜底 UUID | 渠道业务编号可能缺失。 |
| 30 | 归属信息 | `owningPartnerName` | `owning_partner_name` | 归属渠道名称 | string | 200 | 是 | 否 | 自由文本 | 示例渠道有限公司 | 关联 channel.partners.partner_name | 渠道商不保证等于对方CRM的代理商。 |
| 31 | 归属信息 | `regionId` | `region_id` | 所属区域编号 | uuid |  | 是 | 否 | UUID | 40000000-0000-4000-8000-000000000001 | crm.customers.region_id；为空时按渠道或负责人区域兜底 | 区域可能由服务端兜底，条件稳定。 |
| 32 | 归属信息 | `regionName` | `region_name` | 所属区域名称 | string | 100 | 是 | 否 | 自由文本 | 华东区 | 关联 org.regions.region_name | 不是国家/省/市/区四级行政区划编码。 |
| 33 | 时间信息 | `createdAt` | `created_at` | 客户创建时间 | timestamp |  | 否 | 是 | ISO 8601，带时区 | 2026-11-30T10:00:00+08:00 | crm.customers.created_at | 渠道 CRM 客户记录创建时间。 |
| 34 | 时间信息 | `updatedAt` | `updated_at` | 客户更新时间 | timestamp |  | 否 | 是 | ISO 8601，带时区 | 2026-11-30T10:05:00+08:00 | crm.customers.updated_at | 本次同步快照对应的客户更新时间。 |

## 对方必填 13 项与我方提供情况

我方直接有 3 项、部分有 3 项、没有 7 项。没有的字段不进入同步表。

| 对方字段 | 对方值域或数据来源 | 我方可用性 | 我方对应字段 | 我方值域或示例 | 是否进入本表 | 处理说明 |
| --- | --- | --- | --- | --- | --- | --- |
| 名称 | 无固定选项 | 有 | customerName | 1～120字符；示例 示例科技有限公司 | 是 | 可直接提供。 |
| 统一社会信用代码 | 无固定选项 | 有 | creditCode | 18位数字或大写字母；示例 91310000MA1EXAMPLE | 是 | 可直接提供；接收方仍需校验18位。 |
| 电话 | 无固定选项 | 有 | contactPhone | 手机号或带区号座机，最长24字符；示例 13800000000 | 是 | 可直接提供；属于敏感字段，传输前需确认授权和脱敏要求。 |
| 所属主行业 | 金融; 能源电力; 政府; 国央企; 军工; 制造业（包含烟草）; 汽车行业（含新能源）; 生物医药; 医卫; 互联网; 交通运输; 运营商; 其他 | 部分有 | industry | 当前UI：金融、制造、政府/央企、医疗、教育、互联网、零售、能源、交通、其他；示例 互联网 | 是 | 选项数量和粒度不同，且我方数据库为自由文本；接收方需映射，无法识别时保留原文。 |
| 地区 | countries/provinces/cities/districts 四级联动 | 部分有 | regionName；cityName | regionName：自由文本，示例 华东区；cityName：自由文本，示例 上海市 | 是 | 我方有区域名称和城市文本，没有国家/省/市/区四级行政区划编码；需接收方映射。 |
| 人员规模 | <100人; 100-500人; 500-2000人; 2000-5000人; 5000-10000人; 10000-50000人; 50000-100000人; 100000人以上 | 部分有 | enterpriseScale | 0-100人、100-300人、300-500人、500-1000人、1000-2000人、2000-5000人、5000人以上 | 是 | 我方7档区间与内部8档不同，历史值还可能是 V2 编码；需接收方映射。 |
| 是否跨区域 | 是; 否 | 无 | 无 | 无 | 否 | 我方不提供；接收方需允许为空、使用默认值或标记待补录。 |
| IT决策权所在地 | 无固定选项 | 无 | 无 | 无 | 否 | 我方不提供；备注文本不能替代结构化字段。 |
| 客户分类 | 201新客户; 201老客户; - | 无 | 无 | 无 | 否 | 我方不提供。 |
| 是否由lcc跟进 | 是; 否 | 无 | 无 | 无 | 否 | 我方不提供。 |
| 客户运营阶段 | 空白开发阶段 （新客户）; 战略突破阶段（达成首次签单--老客户）; 拓展成长阶段（扩容续签并有2种以上产品或方案--忠诚客户）; 深度合作阶段（5次以上签单并有3种以上新产品或方案--粉丝客户）; 衰退流失阶段（不续保或已考虑选择其它供应商） | 无 | 无 | 无 | 否 | 我方不提供。 |
| 年度IT投入 | <1000万; 1000万-5000万; 5000万-1亿; 1亿-5亿; >5亿 | 无 | 无 | 无 | 否 | 我方不提供。 |
| 年度安全预算 | <50万; 50万-200万; 200万-500万; 500万-2000万; >2000万 | 无 | 无 | 无 | 否 | 我方不提供。 |

## 值域与固定值

| 字段 | 类型 | 值 | 说明 |
| --- | --- | --- | --- |
| syncVersion | 固定值 | 1.0 | 当前结构版本。 |
| eventType | 固定值 | customer.created | 新建客户事件。 |
| sourceSystem | 固定值 | channel_crm | 渠道 CRM 来源标识。 |
| customerStatusCode | 编码 | active | 启用。 |
| customerStatusCode | 编码 | disabled | 停用。 |
| customerStatusCode | 编码 | merged | 已合并。 |
| customerStatusName | 名称 | 启用 | 对应 active。 |
| customerStatusName | 名称 | 停用 | 对应 disabled。 |
| customerStatusName | 名称 | 已合并 | 对应 merged。 |
| industry | 界面选项 | 金融 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 制造 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 政府/央企 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 医疗 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 教育 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 互联网 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 零售 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 能源 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 交通 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| industry | 界面选项 | 其他 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 0-100人 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 100-300人 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 300-500人 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 500-1000人 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 1000-2000人 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 2000-5000人 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| enterpriseScale | 界面选项 | 5000人以上 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 渠道推荐 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 市场活动 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 老客户续约 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 展会获客 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 政府关系 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 网络询盘 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| source | 界面选项 | 其他 | 当前渠道 CRM 的界面或扩展值，接收方负责映射。 |
| creditCode | 格式 | 18位数字或大写字母 | 对方必填，但我方允许为空。 |
| timestamp | 格式 | ISO 8601，带时区 | 例如 2026-11-30T10:00:00+08:00。 |

## 示例报文

```json
{
  "syncVersion": "1.0",
  "eventId": "90000000-0000-4000-8000-000000000001",
  "eventType": "customer.created",
  "eventTime": "2026-11-30T10:00:00+08:00",
  "sourceSystem": "channel_crm",
  "sourceCustomerId": "10000000-0000-4000-8000-000000000001",
  "customerNo": "KH-20261130-0001",
  "customerName": "示例科技有限公司",
  "creditCode": "91310000MA1EXAMPLE",
  "customerStatusCode": "active",
  "customerStatusName": "启用",
  "industry": "互联网",
  "enterpriseScale": "100-300人",
  "source": "渠道推荐",
  "contactName": "张示例",
  "contactTitle": "信息部经理",
  "contactPhone": "13800000000",
  "contactEmail": "contact@example.com",
  "registeredAddress": "上海市浦东新区示例路100号",
  "cityName": "上海市",
  "legalPerson": "李示例",
  "companyStatus": "在营",
  "ownerUserId": "20000000-0000-4000-8000-000000000001",
  "ownerUsername": "demo.partner",
  "ownerName": "王示例",
  "ownerDepartmentId": "50000000-0000-4000-8000-000000000001",
  "ownerDepartmentName": "渠道合作部",
  "owningPartnerId": "30000000-0000-4000-8000-000000000001",
  "owningPartnerNo": "PARTNER-DEMO-001",
  "owningPartnerName": "示例渠道有限公司",
  "regionId": "40000000-0000-4000-8000-000000000001",
  "regionName": "华东区",
  "createdAt": "2026-11-30T10:00:00+08:00",
  "updatedAt": "2026-11-30T10:05:00+08:00"
}
```

## 同步规则

- 首期只处理新建客户，事件类型固定为 `customer.created`；更新、合并、归档、删除等事件另议。
- `event_id` 用于接收方去重；`source_system` + `source_customer_id` 用于客户 upsert。
- 可空字段没有值时不发送或发送 `null`；接收方不得用 0、空字符串或默认用户替代真实业务值。
- 统一社会信用代码、电话、所属主行业、地区、人员规模在对方侧为必填，但我方可能为空或只能提供近似值。
- 本表不包含对方必填而当前 CRM 没有的 7 个字段，也不整体透传 `extra_json`。
- 本表不包含附件正文、密码、令牌、会话、密钥、内部文件路径和审计安全字段。
- 联系人、电话、邮箱、地址属于敏感数据；传输和存储需约定加密、访问权限和留存期限。

