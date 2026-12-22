# 内部 CRM 商机新增字段 vs 渠道 CRM 已有字段

> 对照来源：`CRM商机新增字段映射与选项.xlsx`。  
> 整理日期：2026-12-02。  
> 数据方向：渠道 CRM → 内部 CRM，单向发送。  
> 本文只回答“对方要什么、我方有什么”，不代表同步接口已经实现。

## 先看结论

- 对方新增页可填写 **31** 个字段，其中必填 **21** 个；另有隐藏/系统字段 **19** 个，全部字段 **50** 个。
- 新增页 21 个必填字段：我方直接有 **3** 个、部分有 **8** 个、没有 **10** 个。
- 对方全部 50 个字段：我方直接有 **7** 个、部分有 **19** 个、没有 **24** 个。
- “有”表示我方有明确字段和可读取来源；“部分有”表示需关联、计算，或字段语义、值域不一致；“无”表示当前没有可靠来源，不提供。

| 口径 | 有 | 部分有 | 无 | 合计 |
| --- | ---: | ---: | ---: | ---: |
| 新增页必填 | 3 | 8 | 10 | 21 |
| 新增页全部 | 4 | 13 | 14 | 31 |
| 隐藏/系统 | 3 | 6 | 10 | 19 |
| 全部字段 | 7 | 19 | 24 | 50 |
| 全部必填（含隐藏必填） | 3 | 8 | 11 | 22 |

## 新增页必填 21 项：优先看这里

| 对方字段 | 对方值域或来源 | 我方可用性 | 我方对应字段 | 我方值域或示例 | 是否进入同步表 | 处理说明 |
| --- | --- | --- | --- | --- | --- | --- |
| 签约季度 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有独立“签约季度”字段；expectedCloseDate 是预计签单日期，不建议自行派生后冒充已有值。 |
| 项目名称 | 无固定选项 | 有 | opportunityName | 自由文本，当前新建必填，最长 120 字符；示例 示例终端安全改造项目 | 是 | 值存于扩展字段，但当前新建商机流程要求必填。 |
| 代理商全称 | 无固定选项 | 部分有 | partnerName；primaryPartnerName | 最终归属渠道名称、一级渠道名称，自由文本；示例 示例渠道有限公司 | 是 | 渠道名称不保证等于对方“代理商全称”，也不保证是工商登记全称。 |
| 最终客户 | customers 表动态查询 | 有 | customerId；customerName；creditCode | UUID；客户名称；统一社会信用代码；示例 10000000-0000-4000-8000-000000000001 / 示例科技有限公司 / 91310000MA1EXAMPLE | 是 | 可直接提供客户内部编号、名称和信用代码；接收方按自身客户匹配规则处理。 |
| 线索编号 | 无固定选项 | 部分有 | sourceLeadNo | XS-YYYYMMDD-四位流水；示例 XS-20261202-0001；可空 | 是 | 只有线索转商机或报备来源时存在；编号格式与对方不同，人工商机为空。 |
| 销售阶段（成功率） | field_values; field_maps.field_name=stage | 部分有 | stageCode；stageName；rawStageCode；rawStageName | 标准阶段 9 值；原始值常见 registered、budget、design、testing、70、negotiation、won、lost、cancelled；示例 demand_discovery / 需求挖掘 / budget | 是 | 对方使用成功率文本和 field_values ID，值域及阶段口径不同；同步时应同时发送标准阶段码和原始阶段码，由接收方映射。 |
| 生态项目分类 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“生态项目分类”字段。 |
| 项目现状及关键点 | 无固定选项 | 部分有 | projectNotes | 自由文本，最长 2000 字符；示例 客户计划本季度完成选型。 | 是 | 项目备注语义接近，但不保证包含对方要求的“项目现状及关键点”结构；接收方需允许为空或补录。 |
| 信创项目 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“信创项目”字段。 |
| 项目类别 | field_values; field_maps.field_name=kind | 部分有 | businessTypeCode；businessTypeName | product / maintenance；产品 / 维保；示例 product / 产品 | 是 | 对方有产品、扩容、服务、租用、开发五种；我方只有产品和维保，不能完整映射。 |
| 实施方 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“实施方”字段；渠道名称不能替代实施方。 |
| 签约承诺 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“签约承诺”字段。 |
| 商机来源 | field_values; field_maps.field_name=source | 部分有 | source | 当前 UI：渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他；示例 渠道推荐 | 是 | 对方有 27 个商机来源选项；我方 7 个值为自由文本，接收方负责映射。 |
| 关联产品 | products 表动态查询 | 部分有 | linkedProductOrderIds；linkedProductOrders | UUID 数组；维保产品订单摘要数组（orderId/orderNo/statusCode/statusName/totalAmount）；产品商机为空数组 | 是 | 仅维保商机可能有关联；这是维保产品订单摘要，不等同于对方完整产品目录的多对多关系。 |
| 售前 | 无固定选项 | 无 | 无 | 无 | 否 | 当前没有“售前”字段；负责人或部门不能替代售前角色。 |
| 产品解决方案 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“产品解决方案”多选字段；关联产品订单摘要不能替代解决方案。 |
| 行业解决方案 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“行业解决方案”字段。 |
| 平行解决方案 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 否 | 当前没有“平行解决方案”多选字段。 |
| 预计有效收入 | 无固定选项 | 有 | expectedAmount | 非负数值，保留两位小数；示例 280000.00；新建商机当前要求大于 0 | 是 | 可直接提供；接收方仍应按自己的金额精度和币种规则处理。 |
| 预计签单日期 | 无固定选项 | 部分有 | expectedCloseDate | YYYY-MM-DD；示例 2026-12-31；可空 | 是 | 值存于扩展字段，不是正式列；当前新建页面选填，不能保证有值。 |
| 被续签合同号 | 无固定选项 | 无 | 无 | 无 | 否 | 当前没有“被续签合同号”字段；关联报价或订单编号不能等同合同号。 |

### 必填缺口分布

- 直接有：项目名称、最终客户、预计有效收入。
- 部分有：代理商全称、线索编号、销售阶段（成功率）、项目现状及关键点、项目类别、商机来源、关联产品、预计签单日期。
- 没有：签约季度、生态项目分类、信创项目、实施方、签约承诺、售前、产品解决方案、行业解决方案、平行解决方案、被续签合同号。
- 另有隐藏必填缺口：[客户]创建人。

## 对方新增页 31 个字段：左右对照

| 序号 | 对方字段 | 对方内部字段名 | 填写要求 | 对方选项或来源 | 我方可用性 | 我方对应字段 | 我方值域或示例 | 差异与接收方处理 | 同步表 |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 负责人 | user | 可选 | users 表动态查询 | 有 | ownerUserId；ownerUsername；ownerName | UUID；登录账号；姓名；示例 20000000-0000-4000-8000-000000000001 / demo.partner / 王示例 | 可直接提供负责人内部编号、账号和姓名；接收方按自己的用户规则匹配。 | 是 |
| 3 | 签约季度 | text_asset_6f2199 | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有独立“签约季度”字段；expectedCloseDate 是预计签单日期，不建议自行派生后冒充已有值。 | 否 |
| 5 | 项目名称 | title | 必填 | 无固定选项 | 有 | opportunityName | 自由文本，当前新建必填，最长 120 字符；示例 示例终端安全改造项目 | 值存于扩展字段，但当前新建商机流程要求必填。 | 是 |
| 8 | 代理商全称 | text_asset_17c3cb | 必填 | 无固定选项 | 部分有 | partnerName；primaryPartnerName | 最终归属渠道名称、一级渠道名称，自由文本；示例 示例渠道有限公司 | 渠道名称不保证等于对方“代理商全称”，也不保证是工商登记全称。 | 是 |
| 9 | 最终客户 | customer | 必填 | customers 表动态查询 | 有 | customerId；customerName；creditCode | UUID；客户名称；统一社会信用代码；示例 10000000-0000-4000-8000-000000000001 / 示例科技有限公司 / 91310000MA1EXAMPLE | 可直接提供客户内部编号、名称和信用代码；接收方按自身客户匹配规则处理。 | 是 |
| 12 | 代理商分类 | text_asset_43c615 | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前只有渠道层级 primary/secondary，没有对方“代理商分类”的静态分类。 | 否 |
| 14 | 竞争对手 | text_asset_49b3d1 | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有结构化竞争对手字段；项目备注中的文本不能替代多选枚举。 | 否 |
| 15 | 研发重点关注 | text_asset_5d7025 | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“研发重点关注”字段。 | 否 |
| 16 | 所属部门 | owned_department | 可选 | departments 表动态查询 | 部分有 | ownerDepartmentId；ownerDepartmentName（由负责人账号所属组织推导） | UUID；部门名称；示例 渠道合作部；可能为空 | 商机表没有独立部门列，只能按负责人账号关联组织；历史账号可能没有部门。 | 是 |
| 18 | 线索编号 | text_asset_dc5e66 | 必填 | 无固定选项 | 部分有 | sourceLeadNo | XS-YYYYMMDD-四位流水；示例 XS-20261202-0001；可空 | 只有线索转商机或报备来源时存在；编号格式与对方不同，人工商机为空。 | 是 |
| 19 | 销售阶段（成功率） | stage | 必填 | field_values; field_maps.field_name=stage | 部分有 | stageCode；stageName；rawStageCode；rawStageName | 标准阶段 9 值；原始值常见 registered、budget、design、testing、70、negotiation、won、lost、cancelled；示例 demand_discovery / 需求挖掘 / budget | 对方使用成功率文本和 field_values ID，值域及阶段口径不同；同步时应同时发送标准阶段码和原始阶段码，由接收方映射。 | 是 |
| 24 | 生态项目分类 | text_asset_e032e8 | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“生态项目分类”字段。 | 否 |
| 26 | 项目现状及关键点 | text_area_asset_0d0919 | 必填 | 无固定选项 | 部分有 | projectNotes | 自由文本，最长 2000 字符；示例 客户计划本季度完成选型。 | 项目备注语义接近，但不保证包含对方要求的“项目现状及关键点”结构；接收方需允许为空或补录。 | 是 |
| 27 | 信创项目 | text_asset_0fba36 | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“信创项目”字段。 | 否 |
| 28 | 项目类别 | kind | 必填 | field_values; field_maps.field_name=kind | 部分有 | businessTypeCode；businessTypeName | product / maintenance；产品 / 维保；示例 product / 产品 | 对方有产品、扩容、服务、租用、开发五种；我方只有产品和维保，不能完整映射。 | 是 |
| 29 | 实施方 | text_asset_cfd87c | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“实施方”字段；渠道名称不能替代实施方。 | 否 |
| 30 | 下次跟进时间 | revisit_remind_at | 可选 | 无固定选项 | 部分有 | nextFollowupAt（最新一条跟进的 nextActionAt） | ISO 8601；示例 2026-12-05T10:00:00+08:00；可空 | 当前页面通常不采集下次跟进时间，不能保证有值；无跟进时为空。 | 是 |
| 31 | 签约承诺 | text_asset_96585a | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“签约承诺”字段。 | 否 |
| 32 | 关联联系人 | contact_assetships | 可选 | contacts 表动态查询 | 部分有 | contactName；contactTitle；contactPhone；contactEmail | 关联客户主联系人快照；示例 张示例 / 信息部经理 / 13800000000 | 商机没有独立的多联系人关联，只能提供客户的一个主要联系人快照；联系人字段属于敏感数据。 | 是 |
| 33 | 商机来源 | source | 必填 | field_values; field_maps.field_name=source | 部分有 | source | 当前 UI：渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他；示例 渠道推荐 | 对方有 27 个商机来源选项；我方 7 个值为自由文本，接收方负责映射。 | 是 |
| 34 | 关联产品 | product_assets | 必填 | products 表动态查询 | 部分有 | linkedProductOrderIds；linkedProductOrders | UUID 数组；维保产品订单摘要数组（orderId/orderNo/statusCode/statusName/totalAmount）；产品商机为空数组 | 仅维保商机可能有关联；这是维保产品订单摘要，不等同于对方完整产品目录的多对多关系。 | 是 |
| 35 | 售前 | text_asset_63688f | 必填 | 无固定选项 | 无 | 无 | 无 | 当前没有“售前”字段；负责人或部门不能替代售前角色。 | 否 |
| 36 | 备注 | note | 可选 | 无固定选项 | 部分有 | projectNotes | 自由文本，最长 2000 字符；示例 客户要求月底前完成 POC。 | 项目备注不能等同于通用商机备注；历史 notes 来源语义仍需确认。 | 是 |
| 37 | 产品解决方案 | text_asset_cd11ac | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“产品解决方案”多选字段；关联产品订单摘要不能替代解决方案。 | 否 |
| 39 | 行业解决方案 | text_asset_1d6ce3 | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“行业解决方案”字段。 | 否 |
| 40 | 对应分销区域总代 | text_asset_80e98a | 可选 | 无固定选项 | 部分有 | primaryPartnerName（一级渠道名称） | 自由文本；示例 示例一级渠道有限公司；可空 | 只有一级渠道名称，不保证等于“分销区域总代”，也没有独立总代编码。 | 是 |
| 41 | 平行解决方案 | text_asset_bfbf65 | 必填 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“平行解决方案”多选字段。 | 否 |
| 42 | 预计有效收入 | expect_amount | 必填 | 无固定选项 | 有 | expectedAmount | 非负数值，保留两位小数；示例 280000.00；新建商机当前要求大于 0 | 可直接提供；接收方仍应按自己的金额精度和币种规则处理。 | 是 |
| 43 | 预计签单日期 | expect_sign_date | 必填 | 无固定选项 | 部分有 | expectedCloseDate | YYYY-MM-DD；示例 2026-12-31；可空 | 值存于扩展字段，不是正式列；当前新建页面选填，不能保证有值。 | 是 |
| 48 | 季度重点项目 | text_asset_4aa6cd | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“季度重点项目”字段；签约季度也不能替代。 | 否 |
| 49 | 被续签合同号 | text_asset_498479 | 必填 | 无固定选项 | 无 | 无 | 无 | 当前没有“被续签合同号”字段；关联报价或订单编号不能等同合同号。 | 否 |

## 对方隐藏/系统 19 个字段：左右对照

| 序号 | 对方字段 | 对方内部字段名 | 填写要求 | 对方选项或来源 | 我方可用性 | 我方对应字段 | 我方值域或示例 | 差异与接收方处理 | 同步表 |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 最新跟进记录 | lastest_revisit_log.content | 可选 | 无固定选项 | 部分有 | latestFollowupContent（取最新一条商机跟进的 content） | 自由文本，最长 2000 字符；示例 客户确认本期优先建设终端安全能力。；无跟进时为空 | 只提供最新一条跟进内容，不提供全部跟进历史；无跟进时为空。 | 是 |
| 4 | 商机编号 | text_asset_3d89d6 | 可选 | 无固定选项 | 有 | opportunityNo | SJ-YYYYMMDD-四位流水；示例 SJ-20261202-0001 | 可直接提供，但格式由渠道 CRM 生成，不与对方商机编号规则一致。 | 是 |
| 6 | 最新跟进时间 | revisit_at | 可选 | 无固定选项 | 部分有 | latestFollowupAt | ISO 8601；示例 2026-12-02T14:30:00+08:00；没有跟进时为空 | 由最新跟进时间派生，不是商机表独立列；无跟进时为空。 | 是 |
| 7 | 协作人 | assist_users | 可选 | 无固定选项 | 无 | 无 | 无 | 当前没有商机协作人字段；负责人不能替代协作人。 | 否 |
| 10 | 实际跟进时间 | real_revisit_at | 可选 | 无固定选项 | 部分有 | legacy.realRevisitAt（仅历史迁移） | 历史原始时间；示例 2025-01-01 09:00:00；可空 | 仅历史迁移数据可能有值，当前新流程不维护，不能作为新商机必有字段。 | 否 |
| 11 | 创建人 | creator | 可选 | 无固定选项 | 无 | 无 | 无 | 商机表没有稳定创建人字段；createdAt 不能替代创建人，审计日志也不作为本次交换字段。 | 否 |
| 13 | 前负责人 | before_user | 可选 | 无固定选项 | 无 | 无 | 无 | 当前没有前负责人字段；历史迁移数据也未形成稳定契约。 | 否 |
| 17 | 项目级别 | text_asset_d2ab72 | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有“项目级别”字段。 | 否 |
| 20 | 前所属部门 | before_owned_department | 可选 | 无固定选项 | 无 | 无 | 无 | 当前没有前所属部门字段。 | 否 |
| 21 | 未跟进天数 | real_revisit_at_in_word | 可选 | 无固定选项 | 部分有 | 按 latestFollowupAt；无跟进时按 createdAt 计算 | 非负整数天；示例 3 | 没有独立落库字段。可按最新跟进时间或创建时间派生，但计算基准必须由接收方确认。 | 否 |
| 22 | 创建时间 | created_at | 可选 | 无固定选项 | 有 | createdAt | ISO 8601；示例 2026-12-02T10:00:00+08:00 | 可直接提供渠道 CRM 商机记录创建时间。 | 是 |
| 23 | 季度重点项目（废除） | text_asset_6ee8f0 | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 该字段在对方模板中已标记废除，我方可选值更少；当前不提供。 | 否 |
| 25 | 更新于 | updated_at | 可选 | 无固定选项 | 有 | updatedAt | ISO 8601；示例 2026-12-02T14:30:00+08:00 | 可直接提供商机记录最后更新时间。 | 是 |
| 38 | 商机获取日期 | get_time | 可选 | 无固定选项 | 无 | 无 | 无 | 当前没有“商机获取日期”字段；createdAt 是记录创建时间，不应用来冒充获取日期。 | 否 |
| 44 | 签单可能性 | sign_possibility | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有独立“签单可能性”字段；销售阶段不能硬推对方百分比编码。 | 否 |
| 45 | 所属主行业 | text_asset_77ce53 | 可选 | custom_fields.options 静态枚举 | 部分有 | customer.industry | 当前 UI：金融、制造、政府/央企、医疗、教育、互联网、零售、能源、交通、其他；示例 互联网；可空 | 商机级没有行业字段，只能取关联客户主档；选项粒度和对方不同，且为自由文本。 | 是 |
| 46 | 所属子行业 | text_asset_f7e1a6 | 可选 | custom_fields.options 静态枚举 | 无 | 无 | 无 | 当前没有商机级或客户级“所属子行业”字段。 | 否 |
| 47 | 所属区域 | text_asset_d3422d | 可选 | custom_fields.options 静态枚举 | 部分有 | regionId；regionName | UUID；区域名称；示例 华东区；可空 | 我方是组织区域名称，不是对方静态选项；接收方需映射。 | 是 |
| 50 | [客户]创建人 | customer.creator | 必填 | 无固定选项 | 无 | 无 | 无 | 客户表没有创建人字段，审计日志不作为稳定交换字段；该字段在对方模板中为必填，是明确缺口。 | 否 |

## 最重要的值域差异

| 主题 | 对方 | 我方 | 处理边界 |
| --- | --- | --- | --- |
| 销售阶段 | 8 个成功率文本/field_values ID，其中 `80%已签合同或中标` 停用 | 9 个标准阶段码，同时保留原始阶段码 | 双方都保留编码和原文；接收方负责映射，不按中文名硬匹配。 |
| 项目类别 | 产品、扩容、服务、租用、开发 | product、maintenance；即产品、维保 | 只能部分覆盖，不能伪造扩容/服务/租用/开发。 |
| 商机来源 | 27 个选项，其中 3 个停用 | 7 个当前 UI 文本值 | 接收方映射；历史值可能是自由文本。 |
| 线索编号 | 对方自定义单行文本 | `XS-YYYYMMDD-四位流水`，仅线索商机有值 | 提供原文，不保证格式一致。 |
| 关联产品 | 产品目录多对多 | 仅维保商机的产品订单摘要 | 不能把订单摘要当作完整产品目录关系。 |
| 关联联系人 | 联系人资产多对多 | 客户主联系人快照 | 只能提供一个人，不是独立多联系人关系。 |
| 代理商 | 代理商全称/分类/区域总代 | 最终渠道、一级渠道名称 | 渠道名称不保证等于对方代理商主数据。 |
| 签约季度 | 独立下拉字段，必填 | 无独立字段 | 不用预计签单日期临时派生后冒充已有值。 |

## 我方全部商机字段（59 个）

| 我方字段 | 中文名 | 值域或格式 | 示例 | 稳定性 |
| --- | --- | --- | --- | --- |
| opportunityId | 商机内部编号 | UUID | 60000000-0000-4000-8000-000000000001 | 稳定 |
| opportunityNo | 商机编号 | SJ-YYYYMMDD-四位流水 | SJ-20261130-0001 | 稳定 |
| v2SourceId | V2历史来源编号 | 原始编号 | V2-OPP-200001 | 条件稳定 |
| opportunityName | 商机名称 | 自由文本；当前UI必填 | 示例终端安全项目 | 部分稳定 |
| customerId | 客户内部编号 | UUID | 10000000-0000-4000-8000-000000000001 | 稳定 |
| customerName | 客户名称 | 自由文本 | 示例科技有限公司 | 派生 |
| creditCode | 统一社会信用代码 | 18位数字或大写字母 | 91310000MA1EXAMPLE | 派生 |
| contactName | 联系人 | 自由文本 | 张示例 | 派生 |
| contactTitle | 联系人职务 | 自由文本 | 信息部经理 | 派生 |
| contactPhone | 联系电话 | 手机号或座机 | 13800000000 | 派生 |
| contactEmail | 联系邮箱 | 邮箱 | contact@example.com | 派生 |
| registeredAddress | 注册地址 | 自由文本 | 上海市浦东新区示例路100号 | 派生 |
| registrationId | 关联报备编号 | UUID | 50000000-0000-4000-8000-000000000001 | 条件稳定 |
| registrationNo | 关联报备业务编号 | BB-提报账号-YYYYMMDD-四位流水 | BB-demo.partner-20261130-0001 | 条件稳定 |
| sourceLeadId | 来源线索编号 | UUID | 70000000-0000-4000-8000-000000000001 | 条件稳定 |
| sourceLeadNo | 来源线索业务编号 | XS-YYYYMMDD-四位流水 | XS-20261101-0001 | 条件稳定 |
| sourceLeadName | 来源线索名称 | 自由文本 | 示例客户终端改造线索 | 条件稳定 |
| sourceLeadTypeCode | 来源线索类型编码 | ordinary_sales、tender、security_ransomware、security_data_leak、security_other | ordinary_sales | 条件稳定 |
| sourceLeadTypeName | 来源线索类型名称 | 普通销售线索、招投标线索、勒索事件、泄密事件、其他安全事件 | 普通销售线索 | 派生 |
| partnerId | 最终归属渠道编号 | UUID | 30000000-0000-4000-8000-000000000001 | 条件稳定 |
| partnerNo | 最终归属渠道业务编号 | 自由文本 | PARTNER-DEMO-001 | 条件稳定 |
| partnerName | 最终归属渠道名称 | 自由文本 | 示例渠道有限公司 | 派生 |
| primaryPartnerId | 一级渠道编号 | UUID | 30000000-0000-4000-8000-000000000002 | 条件稳定 |
| primaryPartnerNo | 一级渠道业务编号 | 自由文本 | PARTNER-PRIMARY-DEMO | 条件稳定 |
| primaryPartnerName | 一级渠道名称 | 自由文本 | 示例一级渠道有限公司 | 派生 |
| secondaryPartnerId | 二级渠道编号 | UUID | 30000000-0000-4000-8000-000000000001 | 条件稳定 |
| secondaryPartnerNo | 二级渠道业务编号 | 自由文本 | PARTNER-DEMO-001 | 条件稳定 |
| secondaryPartnerName | 二级渠道名称 | 自由文本 | 示例渠道有限公司 | 派生 |
| ownerUserId | 商机负责人编号 | UUID | 20000000-0000-4000-8000-000000000001 | 条件稳定 |
| ownerUsername | 商机负责人账号 | 登录账号 | demo.partner | 派生 |
| ownerName | 商机负责人姓名 | 自由文本 | 王示例 | 派生 |
| assignedRegionManagerUserId | 区管销售编号 | UUID | 20000000-0000-4000-8000-000000000002 | 条件稳定 |
| assignedRegionManagerName | 区管销售姓名 | 自由文本 | 赵示例 | 派生 |
| regionId | 所属区域编号 | UUID | 40000000-0000-4000-8000-000000000001 | 条件稳定 |
| regionName | 所属区域名称 | 自由文本 | 华东区 | 派生 |
| stageCode | 标准商机阶段编码 | customer_contact、demand_discovery、customer_solution、poc_trial、project_approval、tender、won、lost、cancelled | demand_discovery | 派生 |
| stageName | 标准商机阶段名称 | 客户建联、需求挖掘、客户方案、POC试用、立项推进、招投标、成单、输单、项目取消 | 需求挖掘 | 派生 |
| rawStageCode | 原始阶段编码 | 当前数据库常见值：registered、budget、design、testing、70、negotiation、won、lost、cancelled；历史数据可能含百分比或中文 | budget | 条件稳定 |
| rawStageName | 原始阶段名称 | 自由文本 | 需求挖掘 | 部分稳定 |
| statusCode | 商机业务状态编码 | active、won、lost、cancelled | active | 稳定 |
| statusName | 商机业务状态名称 | 推进中、已赢单、已丢单、已取消 | 推进中 | 派生 |
| businessTypeCode | 业务类型编码 | product、maintenance | maintenance | 稳定 |
| businessTypeName | 业务类型名称 | 产品、维保 | 维保 | 派生 |
| expectedAmount | 预计金额 | 非负数值，两位小数 | 280000.00 | 稳定 |
| expectedCloseDate | 预计签约日期 | YYYY-MM-DD | 2026-12-31 | 部分稳定 |
| source | 商机来源 | 当前UI：渠道推荐、市场活动、老客户续约、展会获客、政府关系、网络询盘、其他 | 渠道推荐 | 部分稳定 |
| endpointRange | 预计端点范围 | 当前UI：10~19、20~49、50~99、100~199、200~500、500以上 | 100~199 | 部分稳定 |
| projectNotes | 项目备注 | 自由文本 | 客户计划本季度完成选型。 | 部分稳定 |
| latestQuoteId | 最新报价内部编号 | UUID | 80000000-0000-4000-8000-000000000001 | 条件稳定 |
| latestQuoteNo | 最新报价编号 | BJ-提报账号-YYYYMMDD-四位流水 | BJ-demo.partner-20261120-0001 | 条件稳定 |
| linkedProductOrderIds | 关联产品订单编号数组 | UUID数组 | ["90000000-0000-4000-8000-000000000001"] | 条件稳定 |
| linkedProductOrders | 关联产品订单摘要数组 | 对象结构见维保关联订单子字段 | 见JSON示例 | 条件稳定 |
| followupCount | 跟进次数 | 非负整数 | 2 | 派生 |
| latestFollowupAt | 最近跟进时间 | ISO 8601 | 2026-11-30T14:30:00+08:00 | 派生 |
| stageHistory | 商机阶段历史 | 对象结构见阶段历史子字段 | 见JSON示例 | 条件稳定 |
| rowVersion | 记录版本号 | 正整数 | 5 | 稳定 |
| archivedAt | 商机归档时间 | ISO 8601 | null | 待确认 |
| createdAt | 商机创建时间 | ISO 8601 | 2026-11-30T11:10:00+08:00 | 稳定 |
| updatedAt | 商机更新时间 | ISO 8601 | 2026-11-30T14:30:00+08:00 | 稳定 |

## 我方商机跟进字段（13 个）

| 我方字段 | 中文名 | 值域或格式 | 示例 | 稳定性 |
| --- | --- | --- | --- | --- |
| followupId | 跟进记录编号 | UUID | a0000000-0000-4000-8000-000000000001 | 稳定 |
| opportunityId | 关联商机编号 | UUID | 60000000-0000-4000-8000-000000000001 | 稳定 |
| followupAt | 跟进时间 | ISO 8601 | 2026-11-30T14:30:00+08:00 | 稳定 |
| actorUserId | 跟进人编号 | UUID | 20000000-0000-4000-8000-000000000001 | 条件稳定 |
| actorUsername | 跟进人账号 | 登录账号 | demo.partner | 派生 |
| actorName | 跟进人姓名 | 自由文本 | 王示例 | 派生 |
| method | 跟进方式 | 当前UI：电话沟通、现场拜访、线上会议、微信沟通、客户反馈 | 电话沟通 | 部分稳定 |
| stageCode | 跟进时标准阶段编码 | 同商机标准阶段编码 | demand_discovery | 派生 |
| stageName | 跟进时标准阶段名称 | 同商机标准阶段名称 | 需求挖掘 | 派生 |
| rawStageCode | 跟进时原始阶段编码 | 数据库原始阶段值 | budget | 部分稳定 |
| content | 本次沟通内容 | 最长2000字符 | 客户确认本期优先建设终端安全能力。 | 稳定 |
| nextStep | 下一步计划 | 最长500字符 | 下周提供方案初稿。 | 部分稳定 |
| nextActionAt | 下次跟进时间 | ISO 8601 | null | 部分稳定 |

## 对方下拉选项统计

| 对方字段 | 选项数 | 停用 | 新增页可用 |
| --- | ---: | ---: | ---: |
| 项目类别 | 5 | 0 | 5 |
| 商机来源 | 27 | 3 | 24 |
| 销售阶段（成功率） | 8 | 1 | 7 |
| 签约季度 | 4 | 0 | 4 |
| 代理商分类 | 3 | 0 | 3 |
| 竞争对手 | 11 | 0 | 11 |
| 研发重点关注 | 2 | 0 | 2 |
| 生态项目分类 | 8 | 0 | 8 |
| 信创项目 | 2 | 0 | 2 |
| 实施方 | 3 | 0 | 3 |
| 签约承诺 | 2 | 0 | 2 |
| 产品解决方案 | 83 | 0 | 83 |
| 行业解决方案 | 88 | 0 | 88 |
| 平行解决方案 | 70 | 0 | 70 |
| 签单可能性 | 8 | 0 | 0 |
| 季度重点项目 | 5 | 0 | 5 |
| 合计 | 329 | 4 | 317 |

## 使用边界

- 接收方负责字段映射、默认值、补录、缺字段降级和冲突处理；渠道 CRM 首期不新增对方必填字段、不做反向同步。
- 本材料不代表现有 Webhook 或 OpenAPI 已能发送全部字段；正式同步需要单独设计载荷、触发、重试和鉴权。
- 商机模板中 `[客户]创建人` 是隐藏必填字段，但当前客户主档没有稳定创建人字段，必须由接收方处理空值或补录。
- 联系人、电话、邮箱属于敏感数据，传输和存储需另行确认授权、加密、访问权限和留存期限。
- 所有示例均为虚构；未修改业务代码、数据库或部署配置。

