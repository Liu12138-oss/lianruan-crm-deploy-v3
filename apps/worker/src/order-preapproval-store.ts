import crypto from "node:crypto";
import { constants as 文件常量 } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

import type { 应用配置 } from "@lianruan/config";
import { Pool, type PoolClient } from "pg";

import {
  校验订单预审字段映射,
  泛微订单预审客户端,
  订单预审外部错误,
} from "./order-preapproval-eteams.js";
import {
  type 收益核算表PDF数据,
  type 正式报价单明细,
  生成收益核算表PDF,
  生成正式报价单PDF,
  生成订单预审采购内容,
} from "./order-preapproval-pdf.js";
import { 企微订单预审群客户端, 解密订单预审企微应用凭据 } from "./order-preapproval-wecom.js";
import { 计算订单收益表 } from "./quote-profit-calculation.js";

const 订单预审事件代码 = "crm.order.preapproval.requested";
const 最大自动重试次数 = 4;
const 固定群成员登录名 = ["liangwanqi", "liangguangyao", "shoulong", "liulonghai"] as const;
const 群主登录名 = "liangguangyao";

export const 订单预审事件领取查询 = `WITH candidate AS (
           SELECT event.id, request.id AS request_id
           FROM ops.outbox_events event
           JOIN integration.order_preapproval_requests request ON request.id=event.aggregate_id::uuid
           LEFT JOIN integration.order_preapproval_groups group_record ON group_record.request_id=request.id
           WHERE event.event_type=$1
             AND event.created_at >= $2::timestamptz
             AND (
               event.status_code='pending'
               OR (event.status_code='failed' AND event.next_retry_at IS NOT NULL AND event.next_retry_at<=now())
               OR (event.status_code='processing' AND event.next_retry_at IS NOT NULL AND event.next_retry_at<=now())
             )
             AND (
               request.status_code IN ('pending','processing')
               OR (request.status_code='accepted' AND group_record.status_code IN ('pending','processing'))
             )
           ORDER BY event.created_at,event.id
           FOR UPDATE OF event,request SKIP LOCKED
           LIMIT 1
         ), leased AS (
           UPDATE ops.outbox_events event
           SET status_code='processing',next_retry_at=now()+interval '5 minutes',
               payload_json=event.payload_json || jsonb_build_object('leaseToken',gen_random_uuid()::text)
           FROM candidate
           WHERE event.id=candidate.id
           RETURNING event.id::text AS event_id,candidate.request_id AS request_id,
                     event.retry_count,event.payload_json->>'leaseToken' AS lease_token
         )
         UPDATE integration.order_preapproval_requests request
         SET status_code=CASE WHEN request.status_code='pending' THEN 'processing' ELSE request.status_code END,
             started_at=COALESCE(request.started_at,now()),updated_at=now(),row_version=row_version+1
         FROM leased
         WHERE request.id=leased.request_id
         RETURNING leased.event_id,leased.request_id,leased.retry_count,leased.lease_token`;

interface 已领取订单预审事件 {
  eventId: string;
  requestId: string;
  retryCount: number;
  leaseToken: string;
}

interface 订单预审请求详情 {
  requestId: string;
  requestStatus:
    "pending" | "processing" | "accepted" | "failed" | "manual_confirmation_required" | "stopped";
  triggerCode: "region_confirmed" | "superadmin_confirmed_after_price_adjust";
  orderId: string;
  orderNo: string;
  orderStatus: string;
  approvalRound: number;
  orderRevisionNo: number;
  quoteId: string;
  quoteNo: string;
  quoteRowVersion: number;
  priceAdjusted: boolean;
  quoteCreatedAt: string;
  quoteValidDays: string | null;
  quoteEndpoints: string | null;
  quoteProjectName: string | null;
  contractPartner: string;
  endUser: string;
  regionId: string;
  regionValue: string | null;
  regionManagerUserId: string | null;
  templateId: string | null;
  templateStatus: "active" | "disabled" | "invalid" | null;
  templateVersion: string;
  workflowId: string | null;
  formId: string | null;
  fieldMapping: unknown;
  externalRequestId: string | null;
  items: Array<{
    name: string;
    quantity: string;
    unitPrice: string;
    lineAmount: string;
    type?: "软件产品" | "硬件设备" | "服务项";
    quantityLabel?: string;
  }>;
  totalAmount: string;
  workloadSummary: string | null;
  standardPersonDays: string | null;
}

interface 泛微身份 {
  userId: string;
  externalSubject: string;
}

interface 企微群成员 {
  userId: string;
  username: string;
  wecomUserId: string;
}

interface 群记录 {
  id: string;
  statusCode:
    "pending" | "processing" | "created" | "failed" | "manual_confirmation_required" | "stopped";
  chatId: string | null;
}

/**
 * 订单预审使用独立发件箱消费者。它仅改变 integration 事实和受控附件，不回写订单状态。
 */
export class 订单预审任务存储 {
  private readonly 数据库连接池: Pool;

  public constructor(
    private readonly config: 应用配置,
    private readonly 泛微客户端: 泛微订单预审客户端 = new 泛微订单预审客户端(
      config.orderPreapproval,
    ),
    private readonly 创建企微客户端: (凭据: {
      corpId: string;
      secret: string;
    }) => 企微订单预审群客户端 = (凭据) =>
      new 企微订单预审群客户端(凭据, config.orderPreapproval.requestTimeoutMs),
  ) {
    if (!config.database.url) throw new Error("订单预审任务进程启动失败：未配置 DATABASE_URL。");
    this.数据库连接池 = new Pool({ connectionString: config.database.url, max: 3 });
  }

  public async close(): Promise<void> {
    await this.数据库连接池.end();
  }

  /**
   * 启动自检：确认报价单目录存在且当前进程可写。
   * 目录不可写时预审请求会在落 PDF 阶段失败，必须在启动阶段暴露，避免消耗业务请求。
   */
  public async 校验文件目录(): Promise<{ 可写: boolean; 目录: string; 错误: string }> {
    const 目录 = this.报价单目录();
    try {
      await fs.mkdir(目录, { recursive: true });
      await fs.access(目录, 文件常量.W_OK);
      return { 可写: true, 目录, 错误: "" };
    } catch (错误) {
      return { 可写: false, 目录, 错误: (错误 as Error).message || "未知错误" };
    }
  }

  public async 处理下一事件(): Promise<boolean> {
    const 事件 = await this.领取事件();
    if (!事件) return false;
    try {
      await this.处理事件(事件);
      await this.完成事件(事件);
    } catch (错误) {
      await this.记录事件失败(事件, 错误);
    }
    return true;
  }

  private async 领取事件(): Promise<已领取订单预审事件 | null> {
    const db = await this.数据库连接池.connect();
    try {
      await db.query("BEGIN");
      const 结果 = await db.query<{
        event_id: string;
        request_id: string;
        retry_count: number;
        lease_token: string;
      }>(订单预审事件领取查询, [订单预审事件代码, this.config.orderPreapproval.eventCutoverAt]);
      await db.query("COMMIT");
      const 行 = 结果.rows[0];
      return 行
        ? {
            eventId: 行.event_id,
            requestId: 行.request_id,
            retryCount: 行.retry_count,
            leaseToken: 行.lease_token,
          }
        : null;
    } catch (错误) {
      await db.query("ROLLBACK");
      throw 错误;
    } finally {
      db.release();
    }
  }

  private async 处理事件(事件: 已领取订单预审事件): Promise<void> {
    const 请求 = await this.读取请求详情(事件.requestId);
    if (请求.requestStatus === "accepted") {
      await this.确保已建群(请求);
      return;
    }
    if (请求.templateStatus !== "active") {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_TEMPLATE_DISABLED",
        "订单预审模板已停用或失效，已停止自动外呼。",
        {},
      );
    }
    if (请求.externalRequestId) {
      await this.回查已有流程并建群(请求);
      return;
    }
    this.校验订单仍可发起(请求);
    const 字段映射 = 校验订单预审字段映射(请求.fieldMapping);
    const 采购内容 = 生成订单预审采购内容(转换为正式报价单明细(请求.items));
    const 发起人 = await this.读取唯一泛微身份(请求.regionManagerUserId);
    if (!请求.regionValue) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_REGION_MAPPING_MISSING",
        "订单所属区域未维护泛微真实选项映射。",
        {},
      );
    }
    const 报价单 = await this.读取或生成报价单(请求);
    const 收益表 = await this.读取或生成收益表(请求);
    await this.记录调用(请求.requestId, "oa_upload_purchase", "started", { hasQuotePdf: true });
    const 采购订单附件 = await this.泛微客户端.上传报价单(
      发起人.externalSubject,
      报价单.fileName,
      报价单.content,
    );
    await this.记录调用(请求.requestId, "oa_upload_purchase", "accepted", { hasQuotePdf: true });
    await this.记录调用(请求.requestId, "oa_upload_profit", "started", { hasProfitPdf: true });
    const 收益表附件 = await this.泛微客户端.上传报价单(
      发起人.externalSubject,
      收益表.fileName,
      收益表.content,
    );
    await this.记录调用(请求.requestId, "oa_upload_profit", "accepted", { hasProfitPdf: true });

    await this.记录调用(请求.requestId, "oa_create", "started", {
      templateVersion: 请求.templateVersion,
    });
    const 流程编号 = await this.泛微客户端.创建并流转流程({
      workflowId: 请求.workflowId || "",
      formId: 请求.formId || "",
      发起人泛微编号: 发起人.externalSubject,
      订单编号: 请求.orderNo,
      合同对方: 请求.contractPartner,
      最终用户: 请求.endUser,
      所属区域: 请求.regionValue,
      字段映射,
      采购内容,
      采购订单附件,
      收益表附件,
    });
    await this.记录流程编号(请求.requestId, 流程编号);
    await this.记录调用(请求.requestId, "oa_create", "accepted", { hasExternalRequestId: true });

    await this.回查已有流程并建群({ ...请求, externalRequestId: 流程编号, fieldMapping: 字段映射 });
  }

  private async 回查已有流程并建群(请求: 订单预审请求详情): Promise<void> {
    const 字段映射 = 校验订单预审字段映射(请求.fieldMapping);
    const 发起人 = await this.读取唯一泛微身份(请求.regionManagerUserId);
    if (!请求.regionValue || !请求.externalRequestId) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_VERIFY_DATA_MISSING",
        "订单预审缺少流程回查所需数据。",
        {},
      );
    }
    await this.记录调用(请求.requestId, "oa_verify", "started", { hasExternalRequestId: true });
    await this.泛微客户端.回查流程(发起人.externalSubject, 请求.externalRequestId, {
      订单编号: 请求.orderNo,
      所属区域: 请求.regionValue,
      产品类型: 字段映射.productTypeValue,
      采购内容: 生成订单预审采购内容(转换为正式报价单明细(请求.items)),
    });
    await this.记录调用(请求.requestId, "oa_verify", "accepted", { hasExternalRequestId: true });
    await this.标记泛微已受理(请求);
    await this.确保已建群({ ...请求, requestStatus: "accepted" });
  }

  private 校验订单仍可发起(请求: 订单预审请求详情): void {
    const 期望状态 =
      请求.triggerCode === "region_confirmed" ? "pending_superadmin_confirm" : "confirmed";
    if (请求.orderStatus !== 期望状态) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_ORDER_STATE_CHANGED",
        "订单状态已变化，已停止自动发起预审。",
        {},
      );
    }
    if (!请求.workflowId || !请求.formId || !请求.templateId) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_TEMPLATE_INVALID",
        "订单预审模板快照不完整。",
        {},
      );
    }
    for (const 值 of [请求.orderNo, 请求.contractPartner, 请求.endUser, 请求.regionId]) {
      if (!值.trim())
        throw new 订单预审外部错误(
          "ORDER_PREAPPROVAL_SOURCE_DATA_MISSING",
          "订单预审缺少必要业务数据。",
          {},
        );
    }
  }

  private async 读取请求详情(requestId: string): Promise<订单预审请求详情> {
    const 结果 = await this.数据库连接池.query<{
      request_id: string;
      request_status: 订单预审请求详情["requestStatus"];
      trigger_code: 订单预审请求详情["triggerCode"];
      order_id: string;
      order_no: string;
      order_status: string;
      approval_round: number;
      order_revision_no: number;
      quote_id: string | null;
      quote_no: string | null;
      quote_row_version: number | null;
      price_adjusted: boolean;
      quote_created_at: string | null;
      quote_valid_days: string | null;
      quote_endpoints: string | null;
      quote_project_name: string | null;
      contract_partner: string | null;
      end_user: string | null;
      region_id: string | null;
      region_value: string | null;
      region_manager_user_id: string | null;
      template_id: string | null;
      template_status: 订单预审请求详情["templateStatus"];
      template_version: string;
      workflow_id: string | null;
      form_id: string | null;
      field_mapping: unknown;
      external_request_id: string | null;
      items: unknown;
      total_amount: string;
      workload_summary: string | null;
      standard_person_days: string | null;
    }>(
      `SELECT request.id::text AS request_id,request.status_code AS request_status,request.trigger_code,
              order_record.id::text AS order_id,COALESCE(order_record.order_no,order_record.id::text) AS order_no,
              order_record.status_code AS order_status,request.approval_round,
              COALESCE(order_record.revision_no,0) AS order_revision_no,quote.id::text AS quote_id,
              COALESCE(quote.quote_no,quote.id::text) AS quote_no,quote.row_version::int AS quote_row_version,
              COALESCE(quote.extra_json ? 'priceAdjustment',false) AS price_adjusted,
              to_char(quote.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS quote_created_at,
              COALESCE(quote.extra_json->>'validDays',quote.extra_json->>'validityDays') AS quote_valid_days,
              COALESCE(quote.extra_json->'workloadSnapshot'->>'endpoints',quote.extra_json->>'endpoints') AS quote_endpoints,
              COALESCE(quote.extra_json->>'projectName',quote.extra_json->>'project') AS quote_project_name,
              partner.partner_name AS contract_partner,customer.customer_name AS end_user,
              region.id::text AS region_id,region_mapping.external_value AS region_value,
              request.region_manager_user_id::text,request.template_id::text,template.status_code AS template_status,request.template_version,
              request.template_snapshot_json->>'workflowId' AS workflow_id,
              request.template_snapshot_json->>'formId' AS form_id,
              request.template_snapshot_json->'fieldMapping' AS field_mapping,
              request.external_request_id,
              COALESCE(items.items,'[]'::jsonb) AS items,COALESCE(order_record.total_amount,quote.total_amount)::text AS total_amount,
              quote.extra_json->'workloadSnapshot'->>'workloadSummary' AS workload_summary,
              quote.extra_json->'workloadSnapshot'->>'workloadDays' AS standard_person_days
       FROM integration.order_preapproval_requests request
       JOIN crm.orders order_record ON order_record.id=request.order_id
       LEFT JOIN integration.order_preapproval_templates template ON template.id=request.template_id
       LEFT JOIN crm.quotes quote ON quote.id=order_record.quote_id
       LEFT JOIN channel.partners partner ON partner.id=order_record.partner_id
       LEFT JOIN crm.customers customer ON customer.id=order_record.customer_id
       LEFT JOIN org.regions region ON region.id=partner.region_id
       LEFT JOIN integration.order_preapproval_region_mappings region_mapping
         ON region_mapping.template_id=request.template_id AND region_mapping.region_id=region.id
        AND region_mapping.status_code='active'
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object(
           'name',quote_item.item_name,'quantity',quote_item.quantity::text,
           'unitPrice',quote_item.unit_price::text,'lineAmount',quote_item.line_amount::text,
           'type',CASE
             WHEN quote_item.product_ref_type='hardware'
               OR quote_item.item_name ~ '(硬件|设备|服务器|网关|探针)' THEN '硬件设备'
             WHEN COALESCE(category.product_type_code,'')='service'
               OR quote_item.item_name ~ '(质保|维护|服务|实施|培训|部署|安装|售后)' THEN '服务项'
             ELSE '软件产品'
           END,
           'quantityLabel',CASE
             WHEN quote_item.item_name ~ '(质保|年)' THEN quote_item.quantity::text || ' 年'
             WHEN quote_item.product_ref_type='hardware'
               OR quote_item.item_name ~ '(硬件|设备|服务器|网关|探针)' THEN quote_item.quantity::text || ' 台'
             ELSE quote_item.quantity::text || ' 点'
           END
         ) ORDER BY quote_item.sort_order,quote_item.id) AS items
         FROM crm.quote_items quote_item
         LEFT JOIN catalog.product_features feature
           ON quote_item.product_ref_type='feature' AND feature.id=quote_item.product_ref_id
         LEFT JOIN catalog.product_modules module ON module.id=feature.module_id
         LEFT JOIN catalog.product_categories category ON category.id=module.category_id
         WHERE quote_item.quote_id=quote.id
       ) items ON true
       WHERE request.id=$1::uuid`,
      [requestId],
    );
    const 行 = 结果.rows[0];
    if (!行)
      throw new 订单预审外部错误("ORDER_PREAPPROVAL_REQUEST_NOT_FOUND", "订单预审请求不存在。", {});
    if (!行.region_id)
      throw new 订单预审外部错误("ORDER_PREAPPROVAL_REGION_MISSING", "订单未关联有效区域。", {});
    return {
      requestId: 行.request_id,
      requestStatus: 行.request_status,
      triggerCode: 行.trigger_code,
      orderId: 行.order_id,
      orderNo: 行.order_no,
      orderStatus: 行.order_status,
      approvalRound: 行.approval_round,
      orderRevisionNo: 行.order_revision_no,
      quoteId: 行.quote_id || "",
      quoteNo: 行.quote_no || "",
      quoteRowVersion: 行.quote_row_version || 0,
      priceAdjusted: Boolean(行.price_adjusted),
      quoteCreatedAt: 行.quote_created_at || "",
      quoteValidDays: 行.quote_valid_days,
      quoteEndpoints: 行.quote_endpoints,
      quoteProjectName: 行.quote_project_name,
      contractPartner: 行.contract_partner || "",
      endUser: 行.end_user || "",
      regionId: 行.region_id,
      regionValue: 行.region_value,
      regionManagerUserId: 行.region_manager_user_id,
      templateId: 行.template_id,
      templateStatus: 行.template_status,
      templateVersion: 行.template_version,
      workflowId: 行.workflow_id,
      formId: 行.form_id,
      fieldMapping: 行.field_mapping,
      externalRequestId: 行.external_request_id,
      items: 解析订单明细(行.items),
      totalAmount: 行.total_amount,
      workloadSummary: 行.workload_summary,
      standardPersonDays: 行.standard_person_days,
    };
  }

  private async 读取唯一泛微身份(userId: string | null): Promise<泛微身份> {
    if (!userId)
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_INITIATOR_MISSING",
        "订单预审未固化所属区域区管。",
        {},
      );
    const 结果 = await this.数据库连接池.query<{ external_subject: string }>(
      `SELECT identity.external_subject
       FROM iam.external_identities identity
       JOIN iam.users user_record ON user_record.id=identity.user_id
       WHERE identity.user_id=$1::uuid AND identity.provider_code='eteams'
         AND identity.status_code='active' AND user_record.status_code='active'`,
      [userId],
    );
    if (结果.rows.length !== 1 || !结果.rows[0]?.external_subject) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_INITIATOR_MAPPING_INVALID",
        "所属区管缺少唯一有效的泛微 userid 映射。",
        {},
      );
    }
    return { userId, externalSubject: 结果.rows[0].external_subject };
  }

  private async 读取或生成报价单(
    请求: 订单预审请求详情,
  ): Promise<{ fileName: string; content: Buffer }> {
    // 文件键升级为正式报价单版本，避免复用历史简化版 PDF。
    const fileKey = `order-preapproval-formal-quote-pdf:${请求.requestId}`;
    const 已有 = await this.数据库连接池.query<{ original_name: string; storage_path: string }>(
      "SELECT original_name,storage_path FROM ops.files WHERE file_key=$1",
      [fileKey],
    );
    const 已有文件 = 已有.rows[0];
    if (已有文件) {
      const 路径 = this.校验报价单存储路径(已有文件.storage_path);
      return { fileName: 已有文件.original_name, content: await fs.readFile(路径) };
    }
    const fileName = `渠道产品订单预审报价单-${规范文件片段(请求.orderNo)}.pdf`;
    const 明细 = 转换为正式报价单明细(请求.items);
    const content = 生成正式报价单PDF({
      订单编号: 请求.orderNo,
      报价编号: 请求.quoteNo,
      合同对方: 请求.contractPartner,
      最终用户: 请求.endUser,
      所属区域: 请求.regionValue || "",
      明细,
      合计金额: 请求.totalAmount,
      生成时间: 请求.quoteCreatedAt || new Date().toISOString(),
      ...(请求.workloadSummary ? { 工作量说明: 请求.workloadSummary } : {}),
      ...(请求.standardPersonDays ? { 标准人天: 请求.standardPersonDays } : {}),
      ...(请求.quoteProjectName ? { 项目名称: 请求.quoteProjectName } : {}),
      ...(请求.quoteValidDays ? { 有效期: 请求.quoteValidDays } : {}),
      ...(请求.quoteEndpoints ? { 端点数量: 请求.quoteEndpoints } : {}),
    });
    const 目录 = this.报价单目录();
    const 存储路径 = path.join(目录, 请求.requestId, fileName);
    await 写入订单预审文件(存储路径, content, 目录);
    const 实际内容 = await fs.readFile(存储路径);
    const sha256 = crypto.createHash("sha256").update(实际内容).digest("hex");
    await this.数据库连接池.query(
      `INSERT INTO ops.files(file_key,original_name,mime_type,file_size,sha256,storage_path,owner_user_id)
       VALUES($1,$2,'application/pdf',$3,$4,$5,$6::uuid) ON CONFLICT(file_key) DO NOTHING`,
      [fileKey, fileName, 实际内容.length, sha256, 存储路径, 请求.regionManagerUserId],
    );
    return { fileName, content: 实际内容 };
  }

  private async 读取或生成收益表(
    请求: 订单预审请求详情,
  ): Promise<{ fileName: string; content: Buffer }> {
    const fileKey = `order-preapproval-profit-sheet-pdf:${请求.requestId}:${请求.quoteRowVersion}:v2`;
    const 已有 = await this.数据库连接池.query<{ original_name: string; storage_path: string }>(
      "SELECT original_name,storage_path FROM ops.files WHERE file_key=$1",
      [fileKey],
    );
    if (已有.rows[0]) {
      const 路径 = this.校验报价单存储路径(已有.rows[0].storage_path);
      return { fileName: 已有.rows[0].original_name, content: await fs.readFile(路径) };
    }
    const 已冻结收益 = await this.数据库连接池.query<{
      status_code: string;
      calculation_snapshot_json: Record<string, unknown>;
    }>(
      `SELECT status_code,calculation_snapshot_json
       FROM crm.quote_profit_calculations
       WHERE order_id=$1::uuid
         AND approval_round=$2
         AND order_revision_no=$3
         AND status_code IN ('frozen','incomplete','not_applicable')
       ORDER BY CASE WHEN status_code='frozen' THEN 0 ELSE 1 END,calculation_version DESC
       LIMIT 1`,
      [请求.orderId, 请求.approvalRound, 请求.orderRevisionNo],
    );
    const 收益 =
      (已冻结收益.rows[0]?.calculation_snapshot_json as
        Awaited<ReturnType<typeof 计算订单收益表>> | undefined) ||
      (await 计算订单收益表(
        this.数据库连接池,
        请求.quoteId || 请求.quoteNo,
        请求.totalAmount,
        { warrantyYears: 3, procurementMaintenanceYears: 0 },
        new Date().toISOString(),
      ));
    const 收益状态 =
      收益.statusCode === "complete"
        ? 请求.priceAdjusted
          ? "调价预审估算"
          : "订单预审估算"
        : 收益.statusCode === "not_applicable"
          ? "不适用"
          : "核算不完整";
    const 数据: 收益核算表PDF数据 = {
      订单编号: 请求.orderNo,
      报价编号: 请求.quoteNo,
      合同对方: 请求.contractPartner,
      最终用户: 请求.endUser,
      所属区域: 请求.regionValue || "",
      收益状态,
      公式版本: 收益.formulaVersion,
      质保年限: 收益.warrantyYears,
      采购维保年限: 收益.procurementMaintenanceYears,
      生成时间: new Date().toISOString(),
      产品合同额: 收益.details.productContractAmount,
      服务合同额: 收益.details.serviceContractAmount,
      硬件内部成本: 收益.details.hardwareInternalCost,
      硬件年度质保成本: 收益.details.hardwareAnnualWarrantyCost,
      硬件年度维保成本: 收益.details.hardwareAnnualMaintenanceCost,
      产品税费: 收益.details.productTaxAmount,
      服务税费: 收益.details.serviceTaxAmount,
      质保成本: 收益.details.warrantyCost,
      采购维保成本: 收益.details.procurementMaintenanceCost,
      合同有效收入: 收益.details.effectiveContractIncome,
      项目收益: 收益.details.projectProfit,
      硬件明细: 收益.hardwareLines.map((行) => ({
        型号: 行.productId,
        数量: String(行.quantity),
        内部成本合计: 行.internalCostAmount,
        年度成本合计:
          行.annualWarrantyCostAmount === null && 行.annualMaintenanceCostAmount === null
            ? null
            : String(
                (
                  Number(行.annualWarrantyCostAmount || 0) +
                  Number(行.annualMaintenanceCostAmount || 0)
                ).toFixed(6),
              ),
      })),
      缺失说明: 收益.missingRules.map((规则) => 规则.message),
    };
    const fileName = `渠道产品订单预审收益表-${规范文件片段(请求.orderNo)}.pdf`;
    const content = 生成收益核算表PDF(数据);
    const 目录 = this.报价单目录();
    const 存储路径 = path.join(目录, 请求.requestId, fileName);
    await 写入订单预审文件(存储路径, content, 目录);
    const 实际内容 = await fs.readFile(存储路径);
    const sha256 = crypto.createHash("sha256").update(实际内容).digest("hex");
    await this.数据库连接池.query(
      `INSERT INTO ops.files(file_key,original_name,mime_type,file_size,sha256,storage_path,owner_user_id)
       VALUES($1,$2,'application/pdf',$3,$4,$5,$6::uuid) ON CONFLICT(file_key) DO NOTHING`,
      [fileKey, fileName, 实际内容.length, sha256, 存储路径, 请求.regionManagerUserId],
    );
    return { fileName, content: 实际内容 };
  }

  private async 记录流程编号(requestId: string, externalRequestId: string): Promise<void> {
    await this.数据库连接池.query(
      `UPDATE integration.order_preapproval_requests
       SET external_request_id=$2,status_code='processing',updated_at=now(),row_version=row_version+1
       WHERE id=$1::uuid AND external_request_id IS NULL`,
      [requestId, externalRequestId],
    );
  }

  private async 标记泛微已受理(请求: 订单预审请求详情): Promise<void> {
    const db = await this.数据库连接池.connect();
    try {
      await db.query("BEGIN");
      const 更新 = await db.query<{ id: string }>(
        `UPDATE integration.order_preapproval_requests
         SET status_code='accepted',accepted_at=now(),failure_code=NULL,failure_summary=NULL,
             updated_at=now(),row_version=row_version+1
         WHERE id=$1::uuid AND status_code='processing' AND external_request_id IS NOT NULL
         RETURNING id::text AS id`,
        [请求.requestId],
      );
      if (!更新.rows[0]) throw new Error("订单预审请求状态冲突，无法确认泛微已受理。");
      await db.query(
        `INSERT INTO integration.order_preapproval_groups(request_id,owner_user_id,member_user_ids_json,status_code)
         VALUES($1::uuid,NULL,'[]'::jsonb,'pending') ON CONFLICT(request_id) DO NOTHING`,
        [请求.requestId],
      );
      await this.写入审计(db, 请求, "oa.accepted", "success", "泛微 OA 已受理订单预审流程。");
      await db.query("COMMIT");
    } catch (错误) {
      await db.query("ROLLBACK");
      throw 错误;
    } finally {
      db.release();
    }
  }

  private async 确保已建群(请求: 订单预审请求详情): Promise<void> {
    const 群 = await this.读取群记录(请求.requestId);
    if (
      !群 ||
      群.statusCode === "created" ||
      群.statusCode === "failed" ||
      群.statusCode === "manual_confirmation_required"
    )
      return;
    try {
      const 成员 = await this.读取企微群成员(请求.regionManagerUserId);
      const 凭据 = await this.读取企微应用凭据();
      const 客户端 = this.创建企微客户端(凭据);
      // 企微群编号仅允许字母和数字且最长 32 位，使用请求编号摘要保持幂等。
      const 群编号 = `op${crypto
        .createHash("sha256")
        .update(请求.requestId)
        .digest("hex")
        .slice(0, 30)}`;
      const 群名称 = `订单预审-${请求.orderNo}`.slice(0, 64);
      await this.标记群处理中(请求.requestId, 成员);
      await this.记录调用(请求.requestId, "wecom_group_create", "started", {
        memberCount: 成员.length,
      });
      const chatId = await 客户端.创建群({
        群编号,
        群名称,
        群主企微编号: 成员.find((成员项) => 成员项.username === 群主登录名)?.wecomUserId || "",
        成员企微编号: [...new Set(成员.map((成员项) => 成员项.wecomUserId))],
      });
      await this.标记群已创建(请求.requestId, chatId, 成员);
      await this.记录调用(请求.requestId, "wecom_group_create", "accepted", {
        memberCount: 成员.length,
      });
      try {
        await this.记录调用(请求.requestId, "wecom_group_notice", "started", {});
        await 客户端.发送群通知(chatId);
        await this.记录调用(请求.requestId, "wecom_group_notice", "accepted", {});
      } catch (错误) {
        await this.记录调用(请求.requestId, "wecom_group_notice", "failed", {}, 错误);
      }
    } catch (错误) {
      await this.标记群失败(请求.requestId, 错误);
      const 外部错误 = 错误 instanceof 订单预审外部错误 ? 错误 : undefined;
      await this.记录调用(
        请求.requestId,
        "wecom_group_create",
        外部错误?.manualConfirmationRequired ? "manual_confirmation_required" : "failed",
        {},
        错误,
      );
      if (错误 instanceof 订单预审外部错误 && 错误.retryable) throw 错误;
    }
  }

  private async 读取群记录(requestId: string): Promise<群记录 | null> {
    const 结果 = await this.数据库连接池.query<{
      id: string;
      status_code: 群记录["statusCode"];
      chat_id: string | null;
    }>(
      "SELECT id::text,status_code,chat_id FROM integration.order_preapproval_groups WHERE request_id=$1::uuid",
      [requestId],
    );
    const 行 = 结果.rows[0];
    return 行 ? { id: 行.id, statusCode: 行.status_code, chatId: 行.chat_id } : null;
  }

  private async 读取企微应用凭据(): Promise<{ corpId: string; secret: string }> {
    const 结果 = await this.数据库连接池.query<{
      cipher_text: string;
      nonce: string;
      auth_tag: string;
      enabled: boolean;
    }>(
      "SELECT cipher_text,nonce,auth_tag,enabled FROM message.channel_accounts WHERE channel_code='wecom_app' LIMIT 1",
    );
    const 行 = 结果.rows[0];
    if (!行 || !行.enabled)
      throw new 订单预审外部错误("WECOM_CHANNEL_UNAVAILABLE", "消息平台企微自建应用未启用。", {});
    return 解密订单预审企微应用凭据(
      { cipherText: 行.cipher_text, nonce: 行.nonce, authTag: 行.auth_tag },
      this.config.message.channelConfigEncryptionKey,
    );
  }

  private async 读取企微群成员(区域区管用户编号: string | null): Promise<企微群成员[]> {
    if (!区域区管用户编号)
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_INITIATOR_MISSING",
        "订单预审未固化所属区域区管。",
        {},
      );
    const 结果 = await this.数据库连接池.query<{
      user_id: string;
      username: string;
      identities: string[];
    }>(
      `SELECT user_record.id::text AS user_id,user_record.username::text AS username,
              COALESCE(array_remove(array_agg(identity.external_subject),NULL), ARRAY[]::text[]) AS identities
       FROM iam.users user_record
       LEFT JOIN iam.external_identities identity ON identity.user_id=user_record.id
         AND identity.provider_code='wecom' AND identity.status_code='active'
       WHERE user_record.status_code='active'
         AND (user_record.id=$1::uuid OR user_record.username=ANY($2::citext[]))
       GROUP BY user_record.id,user_record.username`,
      [区域区管用户编号, [...固定群成员登录名]],
    );
    const 期望账号 = new Set([区域区管用户编号, ...固定群成员登录名]);
    const 成员 = 结果.rows.map((行) => {
      if (行.identities.length !== 1 || !行.identities[0]) {
        throw new 订单预审外部错误(
          "WECOM_MEMBER_MAPPING_INVALID",
          `企微群成员“${行.username}”缺少唯一有效的企业微信 UserId 映射。`,
          {},
        );
      }
      return { userId: 行.user_id, username: 行.username, wecomUserId: 行.identities[0] };
    });
    const 已找到区管 = 成员.some((成员项) => 成员项.userId === 区域区管用户编号);
    const 已找到固定成员 = 固定群成员登录名.every((登录名) =>
      成员.some((成员项) => 成员项.username === 登录名),
    );
    if (
      !已找到区管 ||
      !已找到固定成员 ||
      !成员.some((成员项) => 成员项.username === 群主登录名) ||
      !期望账号.size
    ) {
      throw new 订单预审外部错误(
        "WECOM_MEMBER_MISSING",
        "订单预审企微群缺少区管或固定成员账号。",
        {},
      );
    }
    return 成员;
  }

  private async 标记群处理中(requestId: string, 成员: 企微群成员[]): Promise<void> {
    await this.数据库连接池.query(
      `UPDATE integration.order_preapproval_groups
       SET status_code='processing',owner_user_id=$2::uuid,member_user_ids_json=$3::jsonb,
           failure_code=NULL,failure_summary=NULL,updated_at=now(),row_version=row_version+1
       WHERE request_id=$1::uuid AND status_code IN ('pending','processing')`,
      [
        requestId,
        成员.find((成员项) => 成员项.username === 群主登录名)?.userId || null,
        JSON.stringify(成员.map((成员项) => 成员项.userId)),
      ],
    );
  }

  private async 标记群已创建(requestId: string, chatId: string, 成员: 企微群成员[]): Promise<void> {
    await this.数据库连接池.query(
      `UPDATE integration.order_preapproval_groups
       SET status_code='created',chat_id=$2,owner_user_id=$3::uuid,member_user_ids_json=$4::jsonb,
           completed_at=now(),failure_code=NULL,failure_summary=NULL,updated_at=now(),row_version=row_version+1
       WHERE request_id=$1::uuid AND status_code='processing'`,
      [
        requestId,
        chatId,
        成员.find((成员项) => 成员项.username === 群主登录名)?.userId || null,
        JSON.stringify(成员.map((成员项) => 成员项.userId)),
      ],
    );
  }

  private async 标记群失败(requestId: string, 错误: unknown): Promise<void> {
    const 外部错误 = 错误 instanceof 订单预审外部错误 ? 错误 : undefined;
    const 状态 = 外部错误?.retryable
      ? "pending"
      : 外部错误?.manualConfirmationRequired
        ? "manual_confirmation_required"
        : "failed";
    await this.数据库连接池.query(
      `UPDATE integration.order_preapproval_groups
       SET status_code=$2,failure_code=$3,failure_summary=$4,updated_at=now(),row_version=row_version+1
       WHERE request_id=$1::uuid AND status_code IN ('pending','processing')`,
      [requestId, 状态, 外部错误?.code || "WECOM_GROUP_UNEXPECTED_ERROR", 脱敏错误摘要(错误)],
    );
  }

  private async 记录调用(
    requestId: string,
    operationCode:
      | "oa_upload_purchase"
      | "oa_upload_quote"
      | "oa_upload_profit"
      | "oa_create"
      | "oa_verify"
      | "wecom_group_create"
      | "wecom_group_notice",
    outcomeCode: "started" | "accepted" | "failed" | "manual_confirmation_required" | "stopped",
    requestSummary: Record<string, unknown>,
    错误?: unknown,
    db?: PoolClient,
  ): Promise<void> {
    const 外部错误 = 错误 instanceof 订单预审外部错误 ? 错误 : undefined;
    await (db || this.数据库连接池).query(
      `INSERT INTO integration.order_preapproval_invocations(
         request_id,operation_code,outcome_code,http_status,request_summary_json,response_summary_json,error_code,error_summary
       ) VALUES($1::uuid,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)`,
      [
        requestId,
        operationCode,
        outcomeCode,
        外部错误?.httpStatus || null,
        JSON.stringify(requestSummary),
        JSON.stringify(外部错误?.responseSummary || {}),
        外部错误?.code || null,
        错误 ? 脱敏错误摘要(错误) : null,
      ],
    );
  }

  private async 完成事件(事件: 已领取订单预审事件): Promise<void> {
    await this.数据库连接池.query(
      `UPDATE ops.outbox_events
       SET status_code='sent',next_retry_at=NULL
       WHERE id=$1::uuid AND status_code='processing' AND payload_json->>'leaseToken'=$2`,
      [事件.eventId, 事件.leaseToken],
    );
  }

  private async 记录事件失败(事件: 已领取订单预审事件, 错误: unknown): Promise<void> {
    const 外部错误 = 错误 instanceof 订单预审外部错误 ? 错误 : undefined;
    const 请求摘要 = await this.读取请求详情(事件.requestId);
    const 可自动重试 = Boolean(外部错误?.retryable) && 事件.retryCount + 1 < 最大自动重试次数;
    const 需人工确认 = Boolean(外部错误?.manualConfirmationRequired);
    const 应标记模板无效 =
      外部错误?.code === "ORDER_PREAPPROVAL_TEMPLATE_INVALID" ||
      外部错误?.code === "ETEAMS_VERIFY_FIELD_MISMATCH";
    const 应停止请求 =
      应标记模板无效 ||
      外部错误?.code === "ORDER_PREAPPROVAL_TEMPLATE_DISABLED" ||
      外部错误?.code === "ORDER_PREAPPROVAL_ORDER_STATE_CHANGED";
    const 请求状态 = 可自动重试
      ? null
      : 需人工确认
        ? "manual_confirmation_required"
        : 应停止请求
          ? "stopped"
          : "failed";
    const db = await this.数据库连接池.connect();
    try {
      await db.query("BEGIN");
      await db.query(
        `UPDATE ops.outbox_events
         SET status_code=$2,retry_count=retry_count+1,
             next_retry_at=CASE WHEN $3::boolean THEN now()+make_interval(secs=>$4) ELSE NULL END,
             payload_json=payload_json || jsonb_build_object('lastError',$5::text,'lastFailedAt',now(),
               'manualActionRequired',$6::boolean)
         WHERE id=$1::uuid AND status_code='processing' AND payload_json->>'leaseToken'=$7`,
        [
          事件.eventId,
          可自动重试 ? "failed" : "sent",
          可自动重试,
          Math.min(300, 2 ** Math.min(事件.retryCount + 1, 8)),
          脱敏错误摘要(错误),
          !可自动重试,
          事件.leaseToken,
        ],
      );
      if (请求状态) {
        await db.query(
          `UPDATE integration.order_preapproval_requests
           SET status_code=$2,failure_code=$3,failure_summary=$4,
               stopped_at=CASE WHEN $2='stopped' THEN now() ELSE stopped_at END,
               updated_at=now(),row_version=row_version+1
           WHERE id=$1::uuid AND status_code<>'accepted'`,
          [
            事件.requestId,
            请求状态,
            外部错误?.code || "ORDER_PREAPPROVAL_UNEXPECTED_ERROR",
            脱敏错误摘要(错误),
          ],
        );
        if (应标记模板无效) {
          await db.query(
            "UPDATE integration.order_preapproval_templates SET status_code='invalid',updated_at=now(),row_version=row_version+1 WHERE id=(SELECT template_id FROM integration.order_preapproval_requests WHERE id=$1::uuid)",
            [事件.requestId],
          );
        }
      } else if (可自动重试) {
        await db.query(
          "UPDATE integration.order_preapproval_requests SET status_code='pending',failure_code=$2,failure_summary=$3,updated_at=now(),row_version=row_version+1 WHERE id=$1::uuid AND status_code='processing'",
          [
            事件.requestId,
            外部错误?.code || "ORDER_PREAPPROVAL_RETRYABLE_ERROR",
            脱敏错误摘要(错误),
          ],
        );
      }
      const 是已受理后的群异常 = 请求摘要.requestStatus === "accepted";
      const 操作代码 = 是已受理后的群异常 ? "wecom_group_create" : "oa_create";
      const 审计动作 = 是已受理后的群异常 ? "wecom_group.failed" : "oa.failed";
      await this.记录调用(
        事件.requestId,
        操作代码,
        需人工确认 ? "manual_confirmation_required" : 请求状态 === "stopped" ? "stopped" : "failed",
        {},
        错误,
        db,
      );
      await this.写入审计(
        db,
        请求摘要,
        审计动作,
        请求状态 === "stopped" ? "stopped" : "failed",
        脱敏错误摘要(错误),
      );
      await db.query("COMMIT");
    } catch (记录错误) {
      await db.query("ROLLBACK");
      throw 记录错误;
    } finally {
      db.release();
    }
  }

  private async 写入审计(
    db: PoolClient,
    请求: 订单预审请求详情,
    动作: string,
    结果: string,
    说明: string,
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit.audit_logs(
         created_at,request_id,actor_user_id,actor_username,actor_name,actor_role,module_code,action_code,
         target_type,target_id,result_code,message,after_json,extra_json
       ) VALUES(now(),$1,NULL,'system','订单预审任务','system','order_preapproval',$2,
                'order_preapproval_request',$3,$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `order-preapproval-worker:${请求.requestId}`,
        动作,
        请求.requestId,
        结果,
        说明,
        JSON.stringify({
          orderId: 请求.orderId,
          triggerCode: 请求.triggerCode,
          templateVersion: 请求.templateVersion,
        }),
        JSON.stringify({ externalRequestAccepted: Boolean(请求.externalRequestId) }),
      ],
    );
  }

  private 报价单目录(): string {
    return path.resolve(this.config.orderPreapproval.fileDir);
  }

  private 校验报价单存储路径(存储路径: string): string {
    const 根目录 = this.报价单目录();
    const 绝对路径 = path.resolve(存储路径);
    if (绝对路径 !== 根目录 && !绝对路径.startsWith(`${根目录}${path.sep}`)) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_FILE_PATH_INVALID",
        "订单预审报价单存储路径不合法。",
        {},
      );
    }
    return 绝对路径;
  }
}

function 解析订单明细(原始: unknown): 订单预审请求详情["items"] {
  if (!Array.isArray(原始) || !原始.length) {
    throw new 订单预审外部错误(
      "ORDER_PREAPPROVAL_QUOTE_ITEMS_MISSING",
      "订单关联报价缺少采购明细。",
      {},
    );
  }
  return 原始.map((项目) => {
    if (!是记录(项目))
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_QUOTE_ITEMS_INVALID",
        "订单采购明细格式无效。",
        {},
      );
    const name = 取文本(项目.name);
    const quantity = 取文本(项目.quantity);
    const unitPrice = 取文本(项目.unitPrice);
    const lineAmount = 取文本(项目.lineAmount);
    if (!name || !quantity || !unitPrice || !lineAmount) {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_QUOTE_ITEMS_INVALID",
        "订单采购明细缺少必要字段。",
        {},
      );
    }
    const type = 取文本(项目.type);
    const quantityLabel = 取文本(项目.quantityLabel);
    return {
      name,
      quantity,
      unitPrice,
      lineAmount,
      ...(type === "软件产品" || type === "硬件设备" || type === "服务项" ? { type } : {}),
      ...(quantityLabel ? { quantityLabel } : {}),
    };
  });
}

function 转换为正式报价单明细(明细: 订单预审请求详情["items"]): 正式报价单明细[] {
  return 明细.map((项目) => ({
    名称: 项目.name,
    数量: 项目.quantity,
    单价: 项目.unitPrice,
    金额: 项目.lineAmount,
    ...(项目.type ? { 类型: 项目.type } : {}),
    ...(项目.quantityLabel ? { 数量标签: 项目.quantityLabel } : {}),
  }));
}

function 规范文件片段(值: string): string {
  return 值.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 100) || "order";
}

/** 报价单落盘失败时给出可运维定位的错误编码，避免与业务校验错误混淆。 */
async function 写入订单预审文件(存储路径: string, 内容: Buffer, 目录: string): Promise<void> {
  try {
    await fs.mkdir(path.dirname(存储路径), { recursive: true });
    await fs.writeFile(存储路径, 内容, { flag: "wx" }).catch((错误: unknown) => {
      if ((错误 as NodeJS.ErrnoException).code !== "EEXIST") throw 错误;
    });
  } catch (错误) {
    const 错误码 = (错误 as NodeJS.ErrnoException).code;
    if (错误码 === "EACCES" || 错误码 === "EPERM" || 错误码 === "EROFS") {
      throw new 订单预审外部错误(
        "ORDER_PREAPPROVAL_FILE_DIR_UNWRITABLE",
        `订单预审报价单目录不可写：${目录}。请检查目录属主与权限（容器运行用户 1000:1000）。`,
        { retryable: true },
      );
    }
    throw new 订单预审外部错误(
      "ORDER_PREAPPROVAL_FILE_WRITE_FAILED",
      `订单预审报价单文件写入失败：${错误码 || "未知错误"}。`,
      {},
    );
  }
}

function 脱敏错误摘要(错误: unknown): string {
  return (错误 instanceof Error ? 错误.message : "订单预审任务失败，原因未知。")
    .replace(/https?:\/\/[^\s]+/g, "[地址已隐藏]")
    .slice(0, 500);
}

function 是记录(值: unknown): 值 is Record<string, unknown> {
  return Boolean(值) && typeof 值 === "object" && !Array.isArray(值);
}

function 取文本(值: unknown): string {
  return typeof 值 === "string" || typeof 值 === "number" ? String(值) : "";
}
