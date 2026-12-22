# CRM 业务事件外发 Webhook 接口契约

## 1. 文档定位

本文档面向渠道项目交付平台及其他第三方接收方，约定联软 CRM 向第三方系统推送业务事件的传输协议、签名方式、事件目录、字段口径、幂等要求、重试规则和暂停恢复行为。

本文档描述的是 CRM 主动向第三方发送的单向 Webhook，不包含第三方回调 CRM、反向同步、附件下载或历史事件补发。

## 2. 接入边界

- 第三方接收方由超级管理员在 CRM 管理页 `/admin/webhook-integration`（管理配置 → 业务事件外发）中维护。
- 每个目标独立配置协议、IPv4 地址、端口、路径和 HMAC 密钥。
- 目标只允许内网 IPv4 字面量，不允许域名、回环地址、链路本地地址、组播地址、保留地址、查询参数、URL 片段或重定向。
- 协议支持 `http` 和 `https`。生产联调优先使用 `https`；选择 `http` 时链路为明文，仅允许在受控内网使用。
- 接收方必须提供稳定的完整路径，例如 `/integrations/crm/events`，不能依赖跳转。
- 单次请求超时默认 10 秒，可通过 `WEBHOOK_REQUEST_TIMEOUT_MS` 调整。
- 接收方响应体最多读取 64 KiB，超出后 CRM 停止读取并按已收到的状态码判定结果。

## 3. 请求格式

### 3.1 方法与请求头

```http
POST /integrations/crm/events HTTP/1.1
Content-Type: application/json; charset=utf-8
X-Webhook-Event-Id: 7d891c03-6fa8-4c12-a38e-4fca2c4bcc89
X-Webhook-Event-Type: crm.opportunity.created
X-Webhook-Event-Version: 1
X-Webhook-Timestamp: 1762904000
X-Webhook-Request-Id: 5fcd4c6c-836d-4b0a-a825-7d0a3e984d3a
X-Webhook-Signature: v1=<hex>
```

| 请求头                    | 说明                                                                       |
| ------------------------- | -------------------------------------------------------------------------- |
| `X-Webhook-Event-Id`      | CRM 发件箱事件编号，同一业务事件的重复投递保持不变，接收方据此幂等。       |
| `X-Webhook-Event-Type`    | 事件代码，取值见事件目录。                                                 |
| `X-Webhook-Event-Version` | 事件契约版本，首期为 `1`。                                                 |
| `X-Webhook-Timestamp`     | Unix 秒级时间戳，用于签名和接收方时间窗校验。                              |
| `X-Webhook-Request-Id`    | 本次 HTTP 请求编号；重试会生成新请求编号，同时写入投递尝试记录。           |
| `X-Webhook-Signature`     | 使用目标独立密钥计算的 HMAC-SHA256 签名，格式为 `v1=<64 位小写十六进制>`。 |

### 3.2 事件信封

```json
{
  "eventId": "7d891c03-6fa8-4c12-a38e-4fca2c4bcc89",
  "eventType": "crm.opportunity.created",
  "eventVersion": 1,
  "occurredAt": "2026-11-12T04:33:20.000Z",
  "aggregateType": "opportunity",
  "aggregateId": "b70b4e64-b624-42a9-8cb1-f25ca8d6c17b",
  "businessNo": "XM-20261112-0001",
  "actor": {
    "userId": "b94d95ae-ad51-4644-8d03-1cba26f7cb77",
    "username": "zhangsan",
    "displayName": "张三"
  },
  "data": {
    "opportunity": {},
    "audit": {}
  }
}
```

| 字段            | 类型                 | 说明                                                                       |
| --------------- | -------------------- | -------------------------------------------------------------------------- |
| `eventId`       | string(UUID)         | 事件唯一编号。同一事件的重试不变。                                         |
| `eventType`     | string               | 事件代码。                                                                 |
| `eventVersion`  | integer              | 事件契约版本，首期为 `1`。                                                 |
| `occurredAt`    | string(ISO 8601 UTC) | CRM 事务发件箱写入时间，不等同于第三方接收时间。                           |
| `aggregateType` | string               | 聚合对象类型：`customer`、`registration`、`opportunity` 或 `order`。       |
| `aggregateId`   | string(UUID)         | CRM 聚合对象编号。                                                         |
| `businessNo`    | string               | 面向业务的稳定编号；业务编号缺失时可能回退为对象 UUID。                    |
| `actor`         | object               | 本次业务动作操作人；系统动作使用空用户编号和“系统”显示名。                 |
| `data`          | object               | 事件快照。字段由显式白名单生成，不包含附件、文件 URL、存储路径或字段旧值。 |

### 3.3 审计信息

除 `actor` 和 `occurredAt` 外，多数事件在 `data.audit` 中提供业务审计字段：

```json
{
  "action": "crm.opportunity.updated",
  "changeReason": "补充预计金额",
  "changedFields": ["amount", "expectedClose"],
  "occurredAt": "2026-11-12T04:33:20.000Z"
}
```

- `changeReason` 可能为空字符串。
- `changedFields` 只提供字段名称，不提供旧值。
- `audit.occurredAt` 是业务快照构建时间，与信封 `occurredAt` 均使用 UTC。

## 4. 事件目录

| 事件代码                           | 触发条件                                                              | 主要载荷                           |
| ---------------------------------- | --------------------------------------------------------------------- | ---------------------------------- |
| `crm.registration.approved`        | 客户报备首次进入 `approved`。同一状态重复提交不重复产生。             | `registration`、`audit`            |
| `crm.customer.created`             | 客户主数据实际新增。命中已有客户更新时不产生。                        | `customer`、`audit`                |
| `crm.customer.updated`             | 客户白名单业务字段实际变化。只更新时间戳或写入无变化扩展字段不产生。  | `customer`、`audit`                |
| `crm.opportunity.created`          | 人工创建商机成功，或报备通过后自动创建商机。                          | `opportunity`、`audit`             |
| `crm.opportunity.updated`          | 商机除阶段、终态和跟进以外的白名单字段实际变化。                      | `opportunity`、`audit`             |
| `crm.opportunity.stage.changed`    | 商机标准阶段编码实际变化。进入赢单或输单时仍保留本事件。              | `opportunity`、`audit`             |
| `crm.opportunity.won`              | 商机业务状态首次变为 `won`。                                          | `opportunity`、`audit`             |
| `crm.opportunity.lost`             | 商机业务状态首次变为 `lost`。                                         | `opportunity`、`audit`             |
| `crm.opportunity.followup.created` | 商机跟进记录实际插入成功。                                            | `opportunity`、`followup`、`audit` |
| `crm.order.confirmed`              | 订单首次进入 `confirmed`。后续再次确认不重复产生。                    | `order`、`audit`                   |
| `crm.order.status.changed`         | 订单已确认后的履约状态变化；`toStatus=confirmed` 由订单确认事件表达。 | `order`、`audit`                   |

同一业务事务可能产生多个事件。例如报备审批通过并自动创建商机时，会分别产生报备通过事件和商机创建事件。接收方不得假设同一业务动作只对应一个事件。

## 5. `data` 字段字典

### 5.1 `customer`

| 字段                | 类型                 | 说明                             |
| ------------------- | -------------------- | -------------------------------- |
| `customerId`        | string(UUID)         | 客户内部编号。                   |
| `customerNo`        | string               | 客户业务编号；缺失时为内部编号。 |
| `customerName`      | string               | 客户名称。                       |
| `creditCode`        | string               | 统一社会信用代码。               |
| `contactName`       | string               | 联系人。                         |
| `contactTitle`      | string               | 联系人职务。                     |
| `contactPhone`      | string               | 联系人手机号或联系电话。         |
| `contactEmail`      | string               | 联系邮箱。                       |
| `registeredAddress` | string               | 注册地址。                       |
| `partnerId`         | string(UUID)         | 所属渠道内部编号。               |
| `partnerNo`         | string               | 渠道业务编号。                   |
| `partnerName`       | string               | 渠道名称。                       |
| `ownerUserId`       | string(UUID)         | 负责人账号编号。                 |
| `ownerUsername`     | string               | 负责人登录名。                   |
| `ownerName`         | string               | 负责人姓名。                     |
| `regionId`          | string(UUID)         | 区域编号。                       |
| `regionName`        | string               | 区域名称。                       |
| `statusCode`        | string               | 客户状态。                       |
| `createdAt`         | string(ISO 8601 UTC) | 创建时间。                       |
| `updatedAt`         | string(ISO 8601 UTC) | 快照构建前的最近更新时间。       |

客户更新事件 `audit.changedFields` 可能包含：`customerName`、`creditCode`、`contactName`、`contactTitle`、`contactPhone`、`contactEmail`、`registeredAddress`、`partnerId`、`ownerUserId`、`regionId`、`statusCode`。这些名称只标识发生变化，不携带旧值。

### 5.2 `registration`

| 字段                    | 类型                 | 说明                                  |
| ----------------------- | -------------------- | ------------------------------------- |
| `registrationId`        | string(UUID)         | 报备内部编号。                        |
| `registrationNo`        | string               | 报备编号。                            |
| `statusCode`            | string               | 报备当前状态。                        |
| `customer.customerId`   | string(UUID)         | 客户编号。                            |
| `customer.customerName` | string               | 客户名称。                            |
| `partner.partnerId`     | string(UUID)         | 渠道编号。                            |
| `partner.partnerNo`     | string               | 渠道业务编号。                        |
| `partner.partnerName`   | string               | 渠道名称。                            |
| `owner.userId`          | string(UUID)         | 负责人编号。                          |
| `owner.username`        | string               | 负责人登录名。                        |
| `owner.displayName`     | string               | 负责人姓名。                          |
| `region.regionId`       | string(UUID)         | 区域编号。                            |
| `region.regionName`     | string               | 区域名称。                            |
| `submittedAt`           | string(ISO 8601 UTC) | 提交时间。                            |
| `approvedAt`            | string(ISO 8601 UTC) | 审批通过时间。                        |
| `protectionExpiresAt`   | string               | 保护期到期时间；格式沿用 CRM 已存值。 |
| `createdAt`             | string(ISO 8601 UTC) | 创建时间。                            |
| `updatedAt`             | string(ISO 8601 UTC) | 最近更新时间。                        |

### 5.3 `opportunity`

| 字段                          | 类型                 | 说明                                             |
| ----------------------------- | -------------------- | ------------------------------------------------ |
| `opportunityId`               | string(UUID)         | 商机内部编号。                                   |
| `opportunityNo`               | string               | 商机编号。                                       |
| `opportunityName`             | string               | 商机名称。                                       |
| `customer.customerId`         | string(UUID)         | 客户编号。                                       |
| `customer.customerName`       | string               | 客户名称。                                       |
| `customer.contactName`        | string               | 联系人。                                         |
| `customer.contactPhone`       | string               | 联系人手机号或联系电话。                         |
| `registration.registrationId` | string(UUID)         | 关联报备编号；无报备时为空字符串。               |
| `registration.registrationNo` | string               | 关联报备业务编号。                               |
| `partner.partnerId`           | string(UUID)         | 渠道编号。                                       |
| `partner.partnerNo`           | string               | 渠道业务编号。                                   |
| `partner.partnerName`         | string               | 渠道名称。                                       |
| `owner.userId`                | string(UUID)         | 商机负责人编号。                                 |
| `owner.username`              | string               | 负责人登录名。                                   |
| `owner.displayName`           | string               | 负责人姓名。                                     |
| `region.regionId`             | string(UUID)         | 区域编号。                                       |
| `region.regionName`           | string               | 区域名称。                                       |
| `regionManager.userId`        | string(UUID)         | 区管账号编号；无权威直属负责人关系时为空字符串。 |
| `regionManager.username`      | string               | 区管登录名。                                     |
| `regionManager.displayName`   | string               | 区管姓名。                                       |
| `businessTypeCode`            | string               | 业务类型。                                       |
| `stageCode`                   | string               | CRM 当前落库阶段编码。                           |
| `stageName`                   | string               | 阶段名称。                                       |
| `statusCode`                  | string               | 商机业务状态，如 `active`、`won`、`lost`。       |
| `expectedAmount`              | number               | 预计商机金额。                                   |
| `expectedCloseDate`           | string               | 预计签约日期；格式沿用 CRM 已存值。              |
| `source`                      | string               | 商机来源。                                       |
| `createdAt`                   | string(ISO 8601 UTC) | 创建时间。                                       |
| `updatedAt`                   | string(ISO 8601 UTC) | 最近更新时间。                                   |

区管取负责人任职的直接负责人中具备有效 `region_manager` 角色且与商机同区域的账号；没有满足条件的权威直属关系时返回空字符串，不按区域猜测人员。

### 5.4 `followup`

| 字段                | 类型                 | 说明                               |
| ------------------- | -------------------- | ---------------------------------- |
| `followupId`        | string(UUID)         | 跟进记录编号。                     |
| `followupAt`        | string(ISO 8601 UTC) | 跟进时间。                         |
| `method`            | string               | 沟通方式。                         |
| `content`           | string               | 沟通内容。                         |
| `nextStep`          | string               | 下一步计划。                       |
| `nextFollowupAt`    | string(ISO 8601 UTC) | 下次跟进时间；未设置时为空字符串。 |
| `actor.userId`      | string(UUID)         | 跟进操作人编号。                   |
| `actor.username`    | string               | 操作人登录名。                     |
| `actor.displayName` | string               | 操作人姓名。                       |

跟进附件不进入载荷。

### 5.5 `order`

| 字段                        | 类型                 | 说明                                             |
| --------------------------- | -------------------- | ------------------------------------------------ |
| `orderId`                   | string(UUID)         | 订单内部编号。                                   |
| `orderNo`                   | string               | 订单编号；正式编号缺失时回退前置编号或内部编号。 |
| `statusCode`                | string               | 订单当前状态。                                   |
| `totalAmount`               | number               | 订单金额。                                       |
| `shipmentAmount`            | number/null          | 出货金额；未填写时为 `null`。                    |
| `customer.customerId`       | string(UUID)         | 客户编号。                                       |
| `customer.customerName`     | string               | 客户名称。                                       |
| `customer.contactName`      | string               | 联系人。                                         |
| `customer.contactPhone`     | string               | 联系人手机号或联系电话。                         |
| `opportunity.opportunityId` | string(UUID)         | 关联商机编号；无关联时为空字符串。               |
| `opportunity.opportunityNo` | string               | 关联商机业务编号。                               |
| `partner.partnerId`         | string(UUID)         | 渠道编号。                                       |
| `partner.partnerNo`         | string               | 渠道业务编号。                                   |
| `partner.partnerName`       | string               | 渠道名称。                                       |
| `owner.userId`              | string(UUID)         | 订单负责人编号。                                 |
| `owner.username`            | string               | 负责人登录名。                                   |
| `owner.displayName`         | string               | 负责人姓名。                                     |
| `region.regionId`           | string(UUID)         | 区域编号。                                       |
| `region.regionName`         | string               | 区域名称。                                       |
| `regionManager.userId`      | string(UUID)         | 正式确认时固化的区管账号编号。                   |
| `regionManager.username`    | string               | 正式确认时固化的区管登录名。                     |
| `regionManager.displayName` | string               | 区管姓名。                                       |
| `confirmedAt`               | string(ISO 8601 UTC) | 正式确认时间；未确认时为空字符串。               |
| `createdAt`                 | string(ISO 8601 UTC) | 创建时间。                                       |
| `updatedAt`                 | string(ISO 8601 UTC) | 最近更新时间。                                   |

订单载荷不包含合同附件、附件 URL、文件路径、报价明细或订单内部扩展字段。

## 6. HMAC-SHA256 验签

### 6.1 签名原文

签名原文由三部分组成，中间使用 `\n` 分隔，最后拼接原始 HTTP 请求体字节：

```text
{timestamp}\n{requestId}\n{rawBody}
```

- `timestamp` 取 `X-Webhook-Timestamp` 请求头的原始文本。
- `requestId` 取 `X-Webhook-Request-Id` 请求头的原始文本。
- `rawBody` 是 HTTP 请求体原始字节，不得先解析 JSON 再重新序列化。
- 使用每个目标独立的 HMAC 密钥计算 SHA-256，输出小写十六进制。
- 请求头 `X-Webhook-Signature` 的值格式为 `v1=<hex>`。

### 6.2 Node.js 验签示例

```js
import crypto from "node:crypto";

export function 校验CrmWebhook({ secret, headers, rawBody }) {
  const timestamp = headers["x-webhook-timestamp"];
  const requestId = headers["x-webhook-request-id"];
  const signature = headers["x-webhook-signature"];
  if (!timestamp || !requestId || !signature) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > 300) return false;

  const expected = `v1=${crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}\n${requestId}\n`)
    .update(rawBody)
    .digest("hex")}`;

  const actualBuffer = Buffer.from(signature, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
}
```

接收方建议使用 5 分钟时间窗，并至少保留近期 `X-Webhook-Request-Id` 用于重放检测。CRM 每次重试会生成新的请求编号，但 `eventId` 不变，因此业务幂等必须以 `eventId` 为准。

## 7. 成功、失败和重试

- 接收方返回任意 `2xx` 时，CRM 将本次投递标记为成功。
- `408`、`425`、`429` 和 `5xx` 视为可重试失败。
- 其他 `4xx`、网络连接失败、超时、TLS 证书失败和响应读取失败均进入失败处理；网络连接、超时和 TLS 失败按可重试处理，明确不可重试的协议错误不继续重试。
- 首期默认最多 6 次完整投递尝试。重试等待依次为 30 秒、120 秒、10 分钟、1 小时、6 小时；达到最大次数后标记最终失败。
- 同一事件向多个启用目标广播时，每个目标独立成功、独立重试、独立暂停，一个目标失败不影响其他目标。
- 至少一次语义意味着接收方可能收到重复事件；必须按 `eventId` 幂等，并可按 `occurredAt` 处理审计时序。
- 不保证跨事件的严格顺序。
- 接收方应尽快返回 `2xx`；如需长时间处理，可先落库再异步消费。

## 8. 启用、暂停与不补发

- 全局外发、事件类型和目标均默认关闭。
- 只有事件发生时全局外发已启用、事件类型已勾选且至少存在一个启用目标，CRM 才建立该事件的外发投递事实。
- 启用前、取消勾选期间、目标停用或暂停期间未建立投递事实的历史事件不补发。
- 目标连续出现 5 次最终失败后自动暂停，需要超级管理员在管理页手动恢复。
- 暂停目标会暂停其尚未完成的投递事实；恢复后继续原有投递事实，不重新创建事件快照。
- 全局关闭会暂停所有未完成投递；重新启用后只继续已建立的未完成投递，不补发关闭期间的新历史事件。
- 取消事件类型勾选只停止后续新投递事实，已建立的投递事实仍按原目标状态继续完成。

## 9. 密钥管理

- 每个目标使用独立 HMAC 密钥，长度 8 至 512 个字符。
- CRM 仅在新增目标或显式轮换时接收明文密钥，服务端使用 AES-256-GCM 加密后落库。
- 管理接口、页面、日志和审计不回显目标密钥明文。
- 轮换时先与接收方约定新密钥，再在 CRM 管理页更新；更新后新请求立即使用新密钥。
- 部署加密密钥通过 `WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY` 提供，必须是 32 字节 Base64 值，可使用 `openssl rand -base64 32` 生成。
- 部署加密密钥丢失或被更换后，既有目标密钥密文将无法解密，必须重新录入目标密钥。
- 不得通过关闭验签、忽略证书错误或放宽时间窗规避联调问题。

## 10. 管理接口

管理接口统一前缀为 `/api/integrations/webhooks`，仅允许超级管理员登录态访问；所有写请求必须携带同源 `Origin`、完成二次确认，并拒绝未知字段。

| 方法   | 路径                               | 说明                                                     |
| ------ | ---------------------------------- | -------------------------------------------------------- |
| `GET`  | `/overview`                        | 查询全局设置、事件勾选、目标、统计和运行就绪信息。       |
| `PUT`  | `/state`                           | 更新全局开关，请求体包含 `enabled`、`confirm`。          |
| `PUT`  | `/events`                          | 更新事件勾选，请求体包含 `events[]`、`confirm`。         |
| `POST` | `/targets`                         | 新增目标，新增后默认停用。                               |
| `PUT`  | `/targets/:targetId`               | 编辑目标或轮换密钥，必须携带 `rowVersion`。              |
| `PUT`  | `/targets/:targetId/status`        | 启用、停用、暂停或恢复目标。                             |
| `POST` | `/targets/:targetId/test`          | 排队发起一次试发，不携带真实业务数据。                   |
| `GET`  | `/targets/:targetId/tests/:testId` | 查询试发结果。                                           |
| `GET`  | `/deliveries`                      | 查询投递事实，支持事件、目标、事件类型、状态和时间筛选。 |
| `GET`  | `/deliveries/:deliveryId`          | 查询投递详情和每次尝试摘要。                             |

目标新增请求示例：

```json
{
  "targetName": "渠道项目交付平台",
  "protocol": "http",
  "ip": "10.10.3.191",
  "port": 8080,
  "path": "/api/integrations/crm/events",
  "secret": "<与接收方约定的 HMAC 密钥>",
  "confirm": true
}
```

目标新增后状态为 `disabled`。应先发起试发并确认签名、响应和时间窗均正确，再启用目标，最后在完成业务验收后启用全局外发和所需事件类型。

## 11. 部署配置

关键环境变量：

```dotenv
WEBHOOK_WORKER_ENABLED=true
WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY=<32 字节 Base64 密钥>
WEBHOOK_POLL_INTERVAL_MS=5000
WEBHOOK_CLAIM_BATCH_SIZE=50
WEBHOOK_REQUEST_TIMEOUT_MS=10000
WEBHOOK_MAX_ATTEMPTS=6
WEBHOOK_FAILURE_PAUSE_THRESHOLD=5
WEBHOOK_ALLOWED_CIDRS=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16
WEBHOOK_MAX_CONCURRENCY_PER_TARGET=3
```

- `WEBHOOK_WORKER_ENABLED=true` 仅表示允许 Webhook Worker 进程启动，不等于数据库全局外发开关已开启。
- Worker 通过 Compose `webhook` profile 启动，独立于既有 `worker`、`worker-message-*` 和订单预审任务。
- 数据库全局外发开关默认关闭，必须由超级管理员在管理页显式开启。
- `WEBHOOK_ALLOWED_CIDRS` 决定可维护的目标地址范围；修改后需要重启 API 与 Webhook Worker 以加载新配置。
- 管理页地址为 PC 管理端 `/admin/webhook-integration`，菜单名称为“管理配置 → 业务事件外发”。

## 12. 可观测与排查

- 管理页可查看待完成、最终失败、契约错误数量，以及目标最近成功/失败时间、HTTP 状态和脱敏错误摘要。
- 投递详情可查看每次尝试的请求编号、结果、HTTP 状态、耗时和脱敏响应摘要。
- 服务日志使用事件字段 `event`、`eventId`、`targetId`、`deliveryId`、`requestId` 和状态码定位问题。
- 日志不输出 HMAC 密钥、签名、完整请求体或联系电话。
- 接收方排查时优先核对原始请求体签名、时间戳、请求编号、目标密钥版本和响应状态码，不要仅凭 JSON 重新序列化后的内容验签。

## 13. 验收建议

1. 管理员新增目标并完成一次试发，接收方验证 HMAC、时间戳和请求编号。
2. 启用目标，但保持全局开关和事件类型关闭，确认不会产生业务外发。
3. 勾选 `crm.opportunity.created` 等必要事件，开启全局开关，创建一条测试商机。
4. 接收方按 `eventId` 幂等落库，确认订单金额、联系人手机号、区管和区域字段。
5. 模拟接收方超时和 `5xx`，确认按 30 秒、120 秒、10 分钟、1 小时、6 小时退避，并在连续 5 次最终失败后自动暂停。
6. 手动恢复目标后，确认只继续未完成投递，不补发历史事件。
7. 扫描管理页、接口响应、日志和审计，确认没有密钥明文、签名或完整请求体。

## 14. 明确不支持

- 合同附件、报备附件、商机跟进附件和文件直传。
- 按字段勾选、按单条业务对象临时推送、手工拼装任意载荷。
- 第三方回调、业务回执、反向同步和 MCP 入站接口。
- 历史事件补发、按目标订阅不同事件、按区域筛选目标。
- 任意域名、重定向、忽略 HTTPS 证书校验和代理访问。
