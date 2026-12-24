import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  应用错误,
  type 正式报价单数据,
  type 正式报价单明细,
  清理日志字段,
  生成正式报价单PDF,
} from "@lianruan/shared";
import { Pool, type PoolClient } from "pg";

import {
  是账号审批目标,
  读取账号审批阶段,
  账号审批步骤名称,
  type 账号审批阶段,
} from "./account-approval.js";
import { 渠道活跃度满分, 计算渠道活跃度份数 } from "./channel-activity.js";
import { 写入商机内部Crm同步记录, 确保客户内部Crm同步记录 } from "./internal-crm-sync-store.js";
import {
  商机阶段名称,
  商机阶段落库编码,
  有效商机条件,
  校验商机阶段推进,
  规范商机阶段,
} from "./opportunity-stage.js";
import {
  应用报价价格调整,
  type 报价调价信息,
  type 报价调价参考项,
  type 报价调价操作人,
  校验报价调价权限,
  解析报价价格调整,
  读取已存报价调价请求,
} from "./quote-price-adjustment.js";
import {
  type 报价类型代码,
  报价类型名称,
  构建报价公开记录,
  移除标准报价价格字段,
  解析报价类型,
} from "./quote-visibility.js";
import { 选择启用同名区域 } from "./region-resolution.js";
import {
  type 区域经营总览,
  type 区域经营总览快照渠道,
  构建区域经营总览,
  确定总览范围,
  解析统计月份,
  读取PostgreSQL区域经营总览,
} from "./regional-overview.js";
import {
  是标准维保服务,
  type 标准维保计费基数,
  标准维保默认月数,
  解析标准维保费率配置,
  计算标准维保金额,
} from "./standard-maintenance-pricing.js";
import {
  写入商机Webhook事件,
  写入商机跟进Webhook事件,
  写入客户Webhook事件,
  写入报备Webhook事件,
  写入订单Webhook事件,
  比较客户Webhook变更字段,
  读取客户Webhook数据,
  追加报备Webhook快照,
} from "./webhook-events.js";

export type 阶段9模块 =
  | "registrations"
  | "opportunities"
  | "quotes"
  | "orders"
  | "partners"
  | "products"
  | "users"
  | "audit"
  | "openapi"
  | "workload"
  | "importExport"
  | "approvals"
  | "notifications";

export interface 当前业务用户 {
  requestId?: string;
  userId?: string;
  externalUserId?: string;
  username: string;
  displayName: string;
  roleCode?: string;
  roleName: string;
  dataScopeCode?: string;
  regionId?: string;
  regionName?: string;
  partnerIds?: string[];
  partnerExternalIds?: string[];
  partnerName?: string;
}

export interface 业务用户上下文 {
  userId: string;
  externalUserId: string;
  username: string;
  displayName: string;
  roleCode: string;
  roleName: string;
  dataScopeCode: string;
  regionId: string;
  regionName: string;
  partnerIds: string[];
  partnerExternalIds: string[];
  partnerName: string;
  scopeBindings: 资源数据范围绑定[];
}

interface 资源数据范围绑定 {
  resourceCode: string;
  scopeType: "all" | "org_subtree" | "region" | "partner" | "self";
  scopeRefId: string | null;
}

interface 业务归属结果 {
  partnerId: string | null;
  partnerName: string;
  ownerUserId: string | null;
  ownerUserName: string;
  regionId: string | null;
  regionName: string;
}

interface 商机归属结果 extends 业务归属结果 {
  primaryPartnerId: string | null;
  primaryPartnerName: string;
  secondaryPartnerId: string | null;
  secondaryPartnerName: string;
}

export interface 阶段9查询参数 {
  keyword?: string | undefined;
  /** 审计模块分类（仅 audit 模块使用）：客户/线索/商机/渠道/订单/后台管理操作。 */
  module?: string | undefined;
  status?: string | undefined;
  /** 审批类型筛选（仅 approvals 模块使用）：registration/partner/order 等。 */
  type?: string | undefined;
  level?: string | undefined;
  region?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  userId?: string | undefined;
  partnerId?: string | undefined;
  operatorId?: string | undefined;
  productType?: "feature" | "hardware" | "package" | undefined;
  /** 仅开放接口商机查询使用：更新时间包含边界。 */
  updatedAfter?: string | undefined;
  /** 仅开放接口商机查询使用：更新时间不包含边界。 */
  updatedBefore?: string | undefined;
  /** 仅开放接口商机查询使用：返回稳定的商机联动对象，不改变 V3 既有响应。 */
  返回商机联动?: boolean | undefined;
  page: number;
  pageSize: number;
}

type 业务类型代码 = "product" | "maintenance";

export interface 开放商机联动 {
  商机编号: string;
  商机名称: string;
  客户: {
    客户编号: string;
    客户名称: string;
    联系人: string;
    联系人职务: string;
    联系电话: string;
    联系邮箱: string;
    注册地址: string;
  };
  渠道: { 渠道编号: string; 渠道名称: string };
  负责人: { 负责人编号: string; 负责人姓名: string };
  区域: { 区域编号: string; 区域名称: string };
  业务类型编码: 业务类型代码;
  业务类型名称: string;
  标准阶段编码: string;
  标准阶段名称: string;
  业务状态: string;
  业务状态名称: string;
  金额: number;
  预计签约时间: string;
  报备编号: string;
  最新报价编号: string;
  关联产品订单: Array<{ 产品订单编号: string; 订单状态: string; 金额: number }>;
  跟进次数: number;
  最近跟进时间: string;
  创建时间: string;
  更新时间: string;
}

export interface 阶段9记录 {
  id: string;
  编号: string;
  类型: string;
  标题: string;
  客户名称: string;
  渠道名称: string;
  负责人: string;
  区域: string;
  状态: string;
  状态名称: string;
  金额: number;
  创建时间: string;
  更新时间: string;
  原始数据: Record<string, unknown>;
  /** 仅开放接口商机列表和详情返回，供外部系统稳定读取核心联动字段。 */
  商机联动?: 开放商机联动;
}

export interface 阶段9列表结果 {
  数据: 阶段9记录[];
  分页: {
    页码: number;
    每页: number;
    总数: number;
  };
}

export type 业务删除目标类型 = "customer" | "opportunity" | "order" | "partner";

export interface 业务删除结果 {
  /** direct 表示超管立即归档；physical 表示超管物理删除；approval 表示区管已提交删除申请。 */
  操作模式: "direct" | "physical" | "approval";
  提示: string;
  审批编号?: string;
  数据?: 阶段9记录;
}

/**
 * 渠道经营摘要统一口径。
 * 列表、核心档案和经营报表必须共用这里的结果，避免各页面分别查询后出现数字不一致。
 */
export interface 渠道经营摘要 {
  客户数: number;
  商机数: number;
  报价单数: number;
  订单数: number;
  商机金额: number;
  订单金额: number;
  当年成交订单数: number;
  当年成交金额: number;
  当年客单价: number;
  去年成交订单数: number;
  活跃度份数: number;
  去年活跃度份数: number;
  活跃度满分: number;
  客户转商机率: number;
  商机转报价率: number;
  报价转订单率: number;
  全链路转化率: number;
}

/** 客户报备查重冲突明细：用于操作审计页展示本周冲突记录。 */
export interface 客户查重冲突明细 {
  id: string;
  发生时间: string;
  客户名称: string;
  统一社会信用代码: string;
  冲突客户名称: string;
  冲突字段: string[];
  提交人: string;
  提交账号: string;
  渠道名称: string;
  区域: string;
  联系人: string;
  联系电话: string;
  所属行业: string;
  企业规模: string;
  客户来源: string;
  注册地址: string;
  项目名称: string;
  预计端点范围: string;
  保护期天数: number | null;
  项目备注: string;
}

/** 本周客户报备查重汇总：冲突按发生次数即时记录，这里仅做周窗口聚合。 */
export interface 客户查重周报 {
  周期开始: string;
  统计截止: string;
  冲突次数: number;
  涉及客户数: number;
  提交人数: number;
  明细: 客户查重冲突明细[];
}

export interface 阶段9概览 {
  统计: Array<{
    标题: string;
    数量: number;
    说明: string;
  }>;
  待办: 阶段9记录[];
  最近业务: 阶段9记录[];
  迁移状态: {
    批次编号: string;
    正式落表: string;
    校验结论: string;
  };
}

export interface 报价试算结果 {
  endpoints: number;
  productIds: string[];
  hardwareIds: string[];
  hardwareItems: Array<{ productId: string; quantity: number }>;
  items: Array<{
    id: string;
    名称: string;
    类型: string;
    产品引用类型?: "feature" | "hardware" | "package";
    itemTypeCode?: "software" | "hardware" | "service" | "unknown";
    /** 产品分类编码；维保报价只认 CAT-MAINTENANCE，不能用名称或普通服务推断。 */
    categoryCode?: string;
    /** 产品目录中的产品类型，用于区分软件、硬件和普通服务。 */
    productTypeCode?: string;
    数量: number;
    单价: number;
    publicUnitPrice?: number;
    小计: number;
    /** 逐项取价过程：标准价 / 区域覆盖 / 渠道比例 / 最终单价，供页面展示价格命中。 */
    定价明细?: 产品定价明细;
    extraJson?: Record<string, unknown>;
  }>;
  total: number;
  workloadDays: number;
  workloadSummary: string;
  /** 本次试算使用的价格上下文（区域与渠道分销层级）。 */
  定价上下文?: {
    区域: string;
    渠道层级: string;
    渠道层级名称: string;
    /** 等级价系数（百分比）：一级为 100（基准），二级为 110（一级上浮 10%）。 */
    等级价系数: number | null;
  };
  /** 标准价 / 区域覆盖价 / 一级渠道商价 / 二级渠道商价四档参考合计，与老 UI「渠道商价格参考」口径一致。 */
  渠道价格参考?: {
    标准价: number;
    区域覆盖价: number;
    一级: number;
    二级: number;
  };
  /** 内部管理角色的报价折扣调整面板数据；标准报价和渠道用户不返回。 */
  价格调整?: 报价调价信息;
  /** 快速报价公开视图标记；正式报价试算不返回该字段。 */
  quickQuote?: boolean;
  /** 当前账号是否有权查看价格；标准报价为 false。 */
  priceVisible?: boolean;
  /** 快速报价当前价格口径说明。 */
  priceBasis?: string;
}

export interface 正式报价单文件 {
  文件名: string;
  内容: Buffer;
}

export interface 报价一级渠道商 {
  id: string;
  name: string;
  region: string;
  contact: string;
  phone: string;
}

export interface 区管销售候选 {
  userId: string;
  username: string;
  displayName: string;
  regionId: string;
  regionName: string;
}

export interface 商机渠道候选 {
  partnerUuid: string;
  partnerId: string;
  partnerName: string;
  partnerLevelCode: string;
  regionId: string;
  regionName: string;
  parentPartnerUuid: string;
  parentPartnerId: string;
  parentPartnerName: string;
}

export interface 商机归属候选 {
  regionId: string;
  regionName: string;
  regionManagers: 区管销售候选[];
  primaryPartners: 商机渠道候选[];
  secondaryPartners: 商机渠道候选[];
  unclassifiedPartners?: 商机渠道候选[];
}

export interface 商机归属候选查询 {
  registrationId?: string | undefined;
  partnerId?: string | undefined;
  regionId?: string | undefined;
  primaryPartnerId?: string | undefined;
  includeUnclassifiedPartners?: boolean | undefined;
}

export interface 订单合同附件 {
  id: string;
  文件名: string;
  MIME类型: string;
  大小: number;
  下载地址: string;
  上传时间: string;
}

export interface 订单合同附件文件 extends 订单合同附件 {
  存储名: string;
  内容: Buffer;
}

/** 转订单时由路由层完成文件内容校验和落盘，服务层只接收可追溯的元数据。 */
interface 订单合同附件输入 {
  文件名: string;
  MIME类型: string;
  大小: number;
  存储名: string;
  sha256: string;
}

export interface 开放接口总览 {
  baseUrl: string;
  tokenEndpoint: string;
  tokenTtlSeconds: number;
  coreResources: string[];
  docs: Array<{
    id: string;
    title: string;
    description: string;
    fileName: string;
    available: boolean;
  }>;
}

export interface 开放接口客户端 {
  id: string;
  name: string;
  appKey: string;
  boundUserId: string;
  status: string;
  ipWhitelist: string[];
  allowedResources: string[];
  expiresAt: string;
  remark: string;
  secretResetRequired: boolean;
  boundUser?: { id: string; username: string; name: string; role: string } | undefined;
}

export interface 开放接口密钥结果 {
  id: string;
  appKey: string;
  appSecret: string;
}

export interface 开放接口日志 {
  id: string;
  requestId: string;
  time: string;
  clientName: string;
  resultCode: number;
  method: string;
  path: string;
  ip: string;
  resultMessage: string;
}

export interface 开放接口令牌 {
  accessToken: string;
  tokenType: "Bearer";
  expiresInSeconds: number;
  allowedResources: string[];
}

export interface 开放接口身份 {
  clientId: string;
  clientName: string;
  appKey: string;
  allowedResources: string[];
  boundUserId: string;
  boundUserName: string;
}

export interface 工作量映射项 {
  featureId: string;
  featureName: string;
  itemType: "feature" | "hardware";
  moduleName: string;
  categoryName: string;
  productCode: string;
  deliveryTags: string[];
  active: boolean;
}

export interface 交付工作量规则项 {
  id: string;
  item: string;
  productTypeLabel: string;
  deliveryTag: string;
  condition: string;
  ruleType: string;
  minPoints: number | null;
  maxPoints: number | null;
  personDays: number;
  comboPersonDays: number | null;
  remark: string;
  active: boolean;
}

export interface 业务数据服务 {
  读取概览(用户?: 当前业务用户 | null): Promise<阶段9概览>;
  /** 按当前账号正式辖区读取渠道区域经营总揽；超管为全国，区管仅本人区域。 */
  读取区域经营总览(用户?: 当前业务用户 | null, 月份?: string): Promise<区域经营总览>;
  /** 解析当前登录账号的真实角色、区域与渠道绑定，供路由层做服务端权限校验。 */
  读取当前用户上下文(用户: 当前业务用户 | null): Promise<业务用户上下文 | null>;
  查询列表(
    模块: 阶段9模块,
    查询: 阶段9查询参数,
    用户?: 当前业务用户 | null,
  ): Promise<阶段9列表结果>;
  /** 操作审计检索本身也要留痕；仅记录用户明确发起的检索，不记录分页翻页。 */
  记录审计检索?(用户: 当前业务用户 | null, 查询: 阶段9查询参数, 结果总数: number): Promise<void>;
  查询到期提醒(用户: 当前业务用户 | null): Promise<到期提醒项[]>;
  /**
   * 把当前账号的站内通知标记为已读。传入 通知编号 时只标记该条，否则标记该账号全部未读。
   * 站内通知当前数据源为 ops.notifications（历史通知表），与 message.notifications 的灰度并行关系见统一消息提醒平台落地文档。
   */
  标记通知已读(用户: 当前业务用户 | null, 通知编号?: string): Promise<{ 更新数: number }>;
  查询详情(
    模块: 阶段9模块,
    id: string,
    用户?: 当前业务用户 | null,
    返回商机联动?: boolean,
  ): Promise<阶段9记录>;
  /** 按渠道主档读取统一经营摘要；渠道编号支持 UUID、V2 来源编号和渠道业务编码。 */
  查询渠道经营摘要(渠道编号: string, 用户?: 当前业务用户 | null): Promise<渠道经营摘要>;
  生成正式报价单(id: string, 用户?: 当前业务用户 | null): Promise<正式报价单文件>;
  创建报备(输入: Record<string, unknown>, 用户: 当前业务用户 | null): Promise<阶段9记录>;
  查询客户查重周报(用户: 当前业务用户 | null): Promise<客户查重周报>;
  更新报备(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  更新报备状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  /** 删除客户、商机或订单：区管提交审批，超管直接软删除。 */
  删除业务记录(
    类型: 业务删除目标类型,
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<业务删除结果>;
  审核移动端报备状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户,
  ): Promise<阶段9记录>;
  执行移动端幂等<T>(参数: 移动端幂等参数, 操作: () => Promise<T>): Promise<T>;
  创建商机(输入: Record<string, unknown>, 用户: 当前业务用户 | null): Promise<阶段9记录>;
  更新商机(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  试算报价(
    输入: Record<string, unknown>,
    用户?: 当前业务用户 | null,
    选项?: { 应用价格调整?: boolean },
  ): Promise<报价试算结果>;
  创建报价(输入: Record<string, unknown>, 用户: 当前业务用户 | null): Promise<阶段9记录>;
  /** 商机归属候选：按区域返回区管销售，内部管理员额外返回一级和二级渠道候选。 */
  查询商机归属候选(查询: 商机归属候选查询, 用户: 当前业务用户 | null): Promise<商机归属候选>;
  查询报价一级渠道商(id: string, 用户: 当前业务用户 | null): Promise<报价一级渠道商[]>;
  更新报价(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  更新报价状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  创建订单(输入: Record<string, unknown>, 用户: 当前业务用户 | null): Promise<阶段9记录>;
  查询订单合同附件(订单编号: string, 用户: 当前业务用户 | null): Promise<订单合同附件[]>;
  读取订单合同附件(
    订单编号: string,
    附件编号: string,
    用户: 当前业务用户 | null,
  ): Promise<订单合同附件文件>;
  更新订单质保(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  申请订单修订(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  更新订单修订申请(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  更新订单状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  重新提交订单(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  更新渠道商状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  更新待审批状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录>;
  读取开放接口总览(baseUrl: string): Promise<开放接口总览>;
  查询开放接口客户端(): Promise<开放接口客户端[]>;
  创建开放接口客户端(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<开放接口密钥结果>;
  更新开放接口客户端(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<开放接口客户端>;
  重置开放接口密钥(id: string, 用户: 当前业务用户 | null): Promise<开放接口密钥结果>;
  删除开放接口客户端(id: string, 用户: 当前业务用户 | null): Promise<void>;
  查询开放接口日志(limit: number): Promise<开放接口日志[]>;
  签发开放接口令牌(
    输入: Record<string, unknown>,
    ip: string,
    requestId?: string,
  ): Promise<开放接口令牌>;
  读取开放接口身份(token: string): Promise<开放接口身份>;
  记录开放接口调用(输入: {
    clientId?: string;
    requestId?: string;
    resourceCode: string;
    actionCode: string;
    resultCode: string;
    statusCode: number;
    durationMs: number;
    method: string;
    path: string;
    ip: string;
    message: string;
    extra?: Record<string, unknown>;
  }): Promise<void>;
  查询工作量映射(keyword?: string): Promise<工作量映射项[]>;
  保存工作量映射(
    productId: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<工作量映射项>;
  查询交付工作量规则(): Promise<交付工作量规则项[]>;
  保存交付工作量规则(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<交付工作量规则项>;
}

export interface 移动端幂等参数 {
  作用域: string;
  幂等键: string;
  请求哈希: string;
}

export interface 到期提醒项 {
  type: "registration" | "opportunity";
  targetId: string;
  targetName: string;
  customer: string;
  dueDate: string;
  daysLeft: number;
}

const 状态中文: Record<string, string> = {
  active: "启用",
  disabled: "停用",
  draft: "草稿",
  pending: "待审核",
  approved: "已通过",
  rejected: "已驳回",
  cancelled: "已取消",
  converted: "已转订单",
  submitted: "已提交",
  won: "已赢单",
  lost: "已丢单",
  pending_primary_confirm: "待一级确认",
  primary_confirmed: "一级已确认",
  primary_rejected: "一级已驳回",
  pending_superadmin_confirm: "待超管确认",
  returned_to_region: "已退回区管修改",
  returned_to_primary: "已退回一级渠道商修改",
  returned_to_secondary: "已退回二级渠道商修改",
  revision_requested: "待回退修改审核",
  confirmed: "已确认",
  processing: "处理中",
  shipped: "已发货",
  completed: "已完成",
  replaced: "已替换",
  unread: "未读",
  read: "已读",
  queued: "排队中",
  running: "执行中",
  succeeded: "已成功",
  failed: "已失败",
};

/** 报价单状态对外口径：报价审核通过统一说「已通过」，避免与订单的「已确认」混淆。 */
const 报价状态中文: Record<string, string> = { ...状态中文, approved: "已通过" };

function 校验超级管理员(用户: 当前业务用户 | null): void {
  if (!用户 || 用户.roleCode !== "superadmin") {
    throw new 应用错误("V3_PERMISSION_DENIED", "只有超级管理员可以处理该审核事项。", 403);
  }
}

function 校验超级管理员上下文(用户: 业务用户上下文 | null): void {
  if (!用户 || 用户.roleCode !== "superadmin") {
    throw new 应用错误("V3_PERMISSION_DENIED", "只有超级管理员可以处理该审核事项。", 403);
  }
}

function 校验移动端审核管理员(用户: 当前业务用户): void {
  if (用户.roleCode !== "admin" && 用户.roleCode !== "superadmin") {
    throw new 应用错误("V3_PERMISSION_DENIED", "只有管理角色可以处理移动端审核。", 403);
  }
}

function 规范渠道审核状态(value: string): "active" | "pending" | "rejected" | "disabled" {
  if (value === "active") return "active";
  if (value === "pending") return "pending";
  if (value === "rejected") return "rejected";
  if (value === "disabled") return "disabled";
  throw new 应用错误("V3_PARTNER_STATUS_INVALID", "渠道商审核状态不正确。", 400);
}

export function 创建业务数据服务(参数: {
  databaseUrl?: string;
  customerDuplicateBlockEnabled?: boolean;
}): 业务数据服务 {
  if (参数.databaseUrl) {
    return new PostgreSQL业务数据服务(参数.databaseUrl, 参数.customerDuplicateBlockEnabled ?? true);
  }
  return new 内存业务数据服务();
}

class 内存业务数据服务 implements 业务数据服务 {
  private readonly 数据: Record<string, Record<string, unknown>[]>;
  private readonly 记录: Map<阶段9模块, 阶段9记录[]>;
  private readonly 订单附件 = new Map<string, 订单合同附件[]>();
  private readonly 移动端幂等记录 = new Map<
    string,
    {
      请求哈希: string;
      状态: "处理中" | "成功";
      响应: unknown;
    }
  >();

  public constructor() {
    this.数据 = 读取阶段8导出数据();
    this.记录 = new Map([
      ["registrations", this.取原始集合("registrations").map((项) => 转报备记录(项))],
      ["opportunities", this.取原始集合("opportunities").map((项) => 转商机记录(项))],
      ["quotes", this.取原始集合("quotes").map((项) => 转报价记录(项))],
      ["orders", this.取原始集合("orders").map((项) => 转订单记录(项))],
      ["partners", this.取原始集合("partners").map((项) => 转渠道记录(项))],
      ["products", this.读取内存产品记录()],
      ["users", this.取原始集合("users").map((项) => 转账号记录(项))],
      ["audit", this.取原始集合("audit_logs").map((项) => 转审计记录(项))],
      ["openapi", this.取原始集合("openApiClients").map((项) => 转开放接口记录(项))],
      ["workload", this.读取内存工作量记录()],
      ["importExport", []],
      ["approvals", this.取原始集合("pendingApprovals").map((项) => 转审核记录(项))],
      ["notifications", this.取原始集合("notifications").map((项) => 转通知记录(项))],
    ]);
  }

  public async 读取概览(_用户?: 当前业务用户 | null): Promise<阶段9概览> {
    const 待办 = this.取记录集合("registrations")
      .filter((项) => 项.状态 === "pending")
      .slice(0, 8);
    const 最近业务 = [
      ...this.取记录集合("registrations"),
      ...this.取记录集合("opportunities"),
      ...this.取记录集合("quotes"),
      ...this.取记录集合("orders"),
    ]
      .sort((左, 右) => 右.创建时间.localeCompare(左.创建时间))
      .slice(0, 8);
    return {
      统计: [
        this.统计项("渠道商", "partners", "阶段8正式源库渠道体系"),
        this.统计项("客户报备", "registrations", "迁移客户保护记录"),
        this.统计项("商机", "opportunities", "迁移销售机会记录"),
        this.统计项("报价单", "quotes", "报价与工作量快照"),
        this.统计项("订单", "orders", "报价转订单结果"),
        this.统计项("产品", "products", "软件、硬件、套餐"),
      ],
      待办,
      最近业务,
      迁移状态: {
        批次编号: "S8-RUN-20260727-001",
        正式落表: "本地样本模式",
        校验结论: "用于阶段9本地验证，生产以PostgreSQL正式表为准",
      },
    };
  }

  public async 读取区域经营总览(用户?: 当前业务用户 | null, 月份?: string): Promise<区域经营总览> {
    const 上下文 = await this.读取当前用户上下文(用户 || null);
    const 月份信息 = 解析统计月份(月份);
    const 范围 = 确定总览范围(上下文);
    const 文本值 = (...候选: unknown[]) =>
      候选.map((值) => String(值 ?? "").trim()).find(Boolean) || "";
    const 渠道记录 = this.取记录集合("partners").filter((记录) => {
      const 原始 = 记录.原始数据 || {};
      const 状态 = 文本值(记录.状态, 原始.status, 原始.statusCode).toLowerCase();
      if (状态 === "archived" || 原始.deletedAt) return false;
      if (范围.类型 === "national") return true;
      const 区域 = 文本值(记录.区域, 原始.region, 原始.regionName);
      return 区域 === 上下文?.regionName;
    });
    const 匹配渠道 = (记录: 阶段9记录): boolean => {
      const 原始 = 记录.原始数据 || {};
      const 渠道标识 = new Set(
        [文本值(原始.partnerUuid, 原始.partnerId), 文本值(原始.partnerName, 记录.渠道名称)].filter(
          Boolean,
        ),
      );
      return 渠道记录.some((渠道) => {
        const 渠道原始 = 渠道.原始数据 || {};
        const 候选 = [
          渠道.id,
          渠道.编号,
          文本值(渠道原始.partnerUuid, 渠道原始.partnerId),
          渠道.标题,
        ];
        return 候选.some((值) => 渠道标识.has(值));
      });
    };
    const 快照: 区域经营总览快照渠道[] = 渠道记录.map((记录) => {
      const 原始 = 记录.原始数据 || {};
      const 合作步骤 =
        原始.cooperationSteps && typeof 原始.cooperationSteps === "object"
          ? (原始.cooperationSteps as Record<string, unknown>)
          : {};
      const 相关报备 = this.取记录集合("registrations").filter(
        (报备) => 匹配渠道(报备) && ["pending", "approved", "converted"].includes(报备.状态),
      );
      const 相关订单 = this.取记录集合("orders").filter(
        (订单) =>
          匹配渠道(订单) && ["confirmed", "processing", "shipped", "completed"].includes(订单.状态),
      );
      const 相关商机 = this.取记录集合("opportunities").filter(
        (商机) => 匹配渠道(商机) && 商机.状态 === "active",
      );
      const 本月订单金额 = 相关订单
        .filter((订单) => {
          const 时间 = new Date(订单.更新时间 || 订单.创建时间);
          return (
            !Number.isNaN(时间.getTime()) &&
            new Date(时间.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 7) ===
              月份信息.月份
          );
        })
        .reduce((合计, 订单) => 合计 + Number(订单.金额 || 0), 0);
      return {
        partnerId: 记录.id,
        partnerName: 记录.标题,
        statusCode: 文本值(记录.状态, 原始.status, 原始.statusCode, "active"),
        extraStatus: 文本值(原始.status, 原始.statusCode),
        cityName: 文本值(原始.city, 原始.cityName),
        serviceArea: Array.isArray(原始.serviceAreas)
          ? 文本值(原始.serviceAreas[0])
          : 文本值(原始.serviceAreas, 原始.serviceArea),
        regionName: 文本值(记录.区域, 原始.region, 原始.regionName),
        bigRegionName: 文本值(原始.bigRegion, 原始.big_region),
        firstVisit: 合作步骤.firstVisit === true,
        training: 合作步骤.training === true,
        customerOpen: 合作步骤.customerOpen === true,
        certification: Array.isArray(原始.certifications) && 原始.certifications.length > 0,
        registration: 相关报备.length > 0,
        firstOrder: 相关订单.length > 0,
        opportunityAmount: 相关商机.reduce((合计, 商机) => 合计 + Number(商机.金额 || 0), 0),
        confirmedOrderAmount: 本月订单金额,
        pendingApprovals: 0,
      };
    });
    return 构建区域经营总览(范围, 快照, 月份信息.月份);
  }

  public async 读取当前用户上下文(用户: 当前业务用户 | null): Promise<业务用户上下文 | null> {
    if (!用户?.username && !用户?.userId && !用户?.externalUserId) return null;
    const roleCode = 用户.roleCode || "staff";
    return {
      userId: 用户.userId || 用户.externalUserId || 用户.username,
      externalUserId: 用户.externalUserId || "",
      username: 用户.username,
      displayName: 用户.displayName || 用户.username,
      roleCode,
      roleName: 用户.roleName || 转角色显示名称(roleCode),
      dataScopeCode: 用户.dataScopeCode || 推断数据范围(roleCode),
      regionId: 用户.regionId || "",
      regionName: 用户.regionName || "",
      partnerIds: 用户.partnerIds || [],
      partnerExternalIds: 用户.partnerExternalIds || [],
      partnerName: 用户.partnerName || "",
      scopeBindings: [],
    };
  }

  public async 查询列表(
    模块: 阶段9模块,
    查询: 阶段9查询参数,
    _用户?: 当前业务用户 | null,
  ): Promise<阶段9列表结果> {
    return 分页列表(this.取记录集合(模块), 查询);
  }

  public async 查询到期提醒(_用户: 当前业务用户 | null): Promise<到期提醒项[]> {
    return [];
  }

  public async 标记通知已读(
    _用户: 当前业务用户 | null,
    通知编号?: string,
  ): Promise<{ 更新数: number }> {
    const 集合 = this.取记录集合("notifications");
    const 命中 = 集合.filter(
      (项) => 项.状态 === "unread" && (!通知编号 || 项.id === 通知编号 || 项.编号 === 通知编号),
    );
    for (const 项 of 命中) {
      项.状态 = "read";
      项.状态名称 = "已读";
    }
    return { 更新数: 命中.length };
  }

  public async 查询详情(
    模块: 阶段9模块,
    id: string,
    _用户?: 当前业务用户 | null,
    _返回商机联动 = false,
  ): Promise<阶段9记录> {
    const 记录 = this.取记录集合(模块).find((项) => 项.id === id || 项.编号 === id);
    if (!记录) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
    return 记录;
  }

  public async 查询渠道经营摘要(
    渠道编号: string,
    _用户?: 当前业务用户 | null,
  ): Promise<渠道经营摘要> {
    const 渠道 = this.取记录集合("partners").find(
      (项) => 项.id === 渠道编号 || 项.编号 === 渠道编号,
    );
    if (!渠道) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到渠道商。", 404);
    const 属于渠道 = (模块: 阶段9模块) =>
      this.取记录集合(模块).filter((项) => {
        const 原始 = 项.原始数据 || {};
        return [原始.partnerUuid, 原始.partnerId, 原始.assignedPartnerId].includes(渠道.id);
      });
    const 客户键 = new Set(
      属于渠道("registrations")
        .filter((项) => ["pending", "approved", "converted"].includes(项.状态))
        .map((项) => {
          const 原始 = 项.原始数据 || {};
          return (
            [原始.customerUuid, 原始.customerId, 原始.customer, 项.客户名称, 项.id]
              .map((值) => String(值 ?? "").trim())
              .find(Boolean) || ""
          );
        })
        .filter(Boolean),
    );
    const 客户数 = 客户键.size;
    const 商机列表 = 属于渠道("opportunities").filter((项) => {
      const 原始 = (项.原始数据 || {}) as Record<string, unknown>;
      const 状态 = String(项.状态 || "").toLowerCase();
      const 阶段 = String(原始.stageCode || 原始.stage_code || 原始.stage || "").toLowerCase();
      const 审批状态 = String(
        原始.approvalStatus || 原始.approval_status_code || "approved",
      ).toLowerCase();
      const 阶段文本 = [
        状态,
        阶段,
        原始.rawStageName,
        原始.raw_stage_name,
        原始.stageName,
        项.状态名称,
      ]
        .map((值) =>
          String(值 || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean)
        .join(" ");
      return (
        审批状态 === "approved" &&
        !["pending", "lost", "cancelled", "rejected", "archived"].includes(状态) &&
        !["lost", "cancelled", "archived"].includes(阶段) &&
        !/(输单|丢单|取消|归档|lost|cancel|archived)/i.test(阶段文本)
      );
    });
    const 报价单数 = 属于渠道("quotes").filter(
      (项) => !["draft", "cancelled", "rejected", "replaced", "archived"].includes(项.状态),
    ).length;
    const 订单列表 = 属于渠道("orders").filter(
      (项) =>
        !["cancelled", "rejected", "primary_rejected", "replaced", "archived"].includes(项.状态),
    );
    const 成交状态 = new Set(["completed", "confirmed", "primary_confirmed"]);
    const 当前年份 = new Date().getFullYear();
    const 订单年份 = (项: 阶段9记录): number => {
      const 时间 = new Date(项.创建时间 || "").getTime();
      return Number.isNaN(时间) ? 0 : new Date(时间).getFullYear();
    };
    const 成交订单 = 订单列表.filter((项) => 成交状态.has(项.状态));
    const 当年成交订单数 = 成交订单.filter((项) => 订单年份(项) === 当前年份).length;
    const 去年成交订单数 = 成交订单.filter((项) => 订单年份(项) === 当前年份 - 1).length;
    return 构建渠道经营摘要({
      客户数,
      商机数: 商机列表.length,
      报价单数,
      订单数: 订单列表.length,
      商机金额: 商机列表.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
      订单金额: 订单列表.reduce((合计, 项) => 合计 + Number(项.金额 || 0), 0),
      当年成交订单数,
      去年成交订单数,
    });
  }

  public async 生成正式报价单(id: string, 用户?: 当前业务用户 | null): Promise<正式报价单文件> {
    const 记录 = await this.查询详情("quotes", id, 用户);
    const 上下文 = await this.读取当前用户上下文(用户 || null);
    const 报价单 = 构建正式报价单数据(记录, { 隐藏明细价格: 是否渠道业务角色(上下文) });
    return {
      文件名: `报价单-${安全文件名(报价单.报价编号)}.pdf`,
      内容: 生成正式报价单PDF(报价单),
    };
  }

  public async 创建报备(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 渠道 = this.读取渠道(输入);
    校验报备表单字段(输入);
    const 客户名称 = 校验客户名称(
      读取文本(输入, ["customer", "customerName", "客户名称"], "阶段9测试客户"),
    );
    const now = new Date().toISOString();
    const 原始数据 = {
      id: "REG-V3-" + Date.now(),
      customer: 客户名称,
      creditCode: 读取文本(输入, ["creditCode", "统一社会信用代码"], ""),
      contact: 读取文本(输入, ["contact", "联系人"], ""),
      phone: 读取文本(输入, ["phone", "联系电话"], ""),
      assignedStaffName: 用户?.displayName || "阶段9测试账号",
      partnerId: 渠道.id,
      partnerName: 渠道.name,
      region: 渠道.region,
      status: "pending",
      createdByName: 用户?.displayName || "阶段9测试账号",
      createdAt: now,
      updatedAt: now,
    };
    const 记录 = 转报备记录(原始数据);
    this.取记录集合("registrations").unshift(记录);
    this.取记录集合("approvals").unshift(
      转审核记录({
        id: `APP-${记录.id}`,
        type: "registration",
        targetType: "registration",
        targetId: 记录.id,
        targetName: 客户名称,
        customerName: 客户名称,
        targetPartnerName: 渠道.name,
        region: 渠道.region,
        contact: 读取文本(输入, ["contact", "联系人"], ""),
        phone: 读取文本(输入, ["phone", "联系电话"], ""),
        industry: 读取文本(输入, ["industry", "行业"], ""),
        status: "pending",
        createdBy: 用户?.displayName || "阶段9测试账号",
        createdAt: now,
        updatedAt: now,
      }),
    );
    return 记录;
  }

  public async 查询客户查重周报(_用户: 当前业务用户 | null): Promise<客户查重周报> {
    return {
      周期开始: new Date().toISOString(),
      统计截止: new Date().toISOString(),
      冲突次数: 0,
      涉及客户数: 0,
      提交人数: 0,
      明细: [],
    };
  }

  public async 更新报备状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("registrations", id);
    const 状态 = 读取文本(输入, ["status", "状态"], "approved");
    const 审核原因 = 校验审批驳回原因(
      规范报备状态(状态),
      读取文本(输入, ["reason", "remark", "审核意见"], ""),
    );
    记录.状态 = 规范报备状态(状态);
    记录.状态名称 = 状态中文[记录.状态] || 记录.状态;
    记录.更新时间 = new Date().toISOString();
    记录.原始数据 = {
      ...记录.原始数据,
      status: 记录.状态,
      updatedAt: 记录.更新时间,
      updatedByName: 用户?.displayName || "阶段9测试账号",
      reviewRemark: 审核原因,
    };
    const 审批记录 = this.取记录集合("approvals").find(
      (项) => 读取记录文本(项, ["targetId"]) === 记录.id || 项.id === `APP-${记录.id}`,
    );
    if (审批记录) {
      审批记录.状态 = 记录.状态;
      审批记录.状态名称 = 状态中文[记录.状态] || 记录.状态;
      审批记录.更新时间 = 记录.更新时间;
      审批记录.原始数据 = {
        ...审批记录.原始数据,
        status: 记录.状态,
        updatedAt: 记录.更新时间,
        updatedByName: 用户?.displayName || "阶段9测试账号",
      };
    }
    return 记录;
  }

  public async 审核移动端报备状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户,
  ): Promise<阶段9记录> {
    校验移动端审核管理员(用户);
    return this.更新报备状态(id, 输入, 用户);
  }

  public async 执行移动端幂等<T>(参数: 移动端幂等参数, 操作: () => Promise<T>): Promise<T> {
    const 编号 = `${参数.作用域}:${参数.幂等键}`;
    const 已有记录 = this.移动端幂等记录.get(编号);
    if (已有记录) {
      if (已有记录.请求哈希 !== 参数.请求哈希) {
        throw new 应用错误("V3_MOBILE_IDEMPOTENCY_CONFLICT", "幂等键已用于不同的请求内容。", 409);
      }
      if (已有记录.状态 === "处理中") {
        throw new 应用错误("V3_MOBILE_IDEMPOTENCY_PROCESSING", "请求正在处理中，请稍后重试。", 409);
      }
      return 已有记录.响应 as T;
    }
    this.移动端幂等记录.set(编号, { 请求哈希: 参数.请求哈希, 状态: "处理中", 响应: null });
    try {
      const 响应 = await 操作();
      this.移动端幂等记录.set(编号, { 请求哈希: 参数.请求哈希, 状态: "成功", 响应 });
      return 响应;
    } catch (error) {
      this.移动端幂等记录.delete(编号);
      throw error;
    }
  }

  public async 更新报备(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("registrations", id);
    校验报备表单字段(输入);
    const now = new Date().toISOString();
    const 渠道编号 = 读取文本(输入, ["partnerId", "assignedPartnerId", "渠道编号"], "");
    const 负责人编号 = 读取文本(
      输入,
      ["ownerUserId", "assignedStaffId", "assignedStaffUserId", "跟进员工编号"],
      "",
    );
    if (
      (渠道编号 || 负责人编号) &&
      !["superadmin", "region_manager"].includes(用户?.roleCode || "")
    ) {
      throw new 应用错误(
        "V3_REGISTRATION_ASSIGNMENT_FORBIDDEN",
        "仅区域管理员和超级管理员可以指派客户渠道及销售负责人。",
        403,
      );
    }
    const 渠道记录 = 渠道编号
      ? this.取记录集合("partners").find(
          (项) =>
            项.id === 渠道编号 ||
            读取文本(项.原始数据, ["partnerId", "partnerCode"], "") === 渠道编号,
        )
      : null;
    if (渠道编号 && !渠道记录) {
      throw new 应用错误("V3_BUSINESS_PARTNER_NOT_FOUND", "所选渠道商不存在。", 400);
    }
    const 渠道名称 = 渠道记录
      ? 读取文本(
          渠道记录.原始数据,
          ["partnerName", "partner_name", "name"],
          渠道记录.标题 || 渠道记录.客户名称 || 记录.渠道名称,
        )
      : 读取文本(输入, ["partnerName", "assignedPartnerName"], 记录.渠道名称);
    const 负责人 = 读取文本(输入, ["assignedStaffName", "ownerName"], 负责人编号 || 记录.负责人);
    记录.渠道名称 = 渠道名称;
    记录.负责人 = 负责人;
    记录.更新时间 = now;
    记录.原始数据 = {
      ...记录.原始数据,
      ...输入,
      ...(渠道编号 ? { partnerId: 渠道编号, assignedPartnerId: 渠道编号 } : {}),
      ...(负责人编号
        ? {
            ownerUserId: 负责人编号,
            assignedStaffId: 负责人编号,
            assignedStaffUserId: 负责人编号,
          }
        : {}),
      partnerName: 渠道名称,
      assignedPartnerName: 渠道名称,
      assignedStaffName: 负责人,
      updatedAt: now,
      updatedByName: 用户?.displayName || "阶段9测试账号",
    };
    return 记录;
  }

  public async 更新渠道商状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    校验超级管理员(用户);
    const 记录 = await this.查询详情("partners", id);
    const 状态 = 规范渠道审核状态(读取文本(输入, ["status"], "active"));
    const now = new Date().toISOString();
    记录.状态 = 状态;
    记录.状态名称 = 状态中文[状态] || 状态;
    记录.更新时间 = now;
    记录.原始数据 = {
      ...记录.原始数据,
      status: 状态,
      reviewRemark: 读取文本(输入, ["remark", "reason"], ""),
      reviewedByName: 用户?.displayName || "",
      reviewedAt: now,
      updatedAt: now,
    };
    const 审批记录 = this.取记录集合("approvals").find((项) => {
      const 原始 = 项.原始数据 || {};
      const 目标编号 = 读取文本(原始, ["targetId", "targetPartnerId", "partnerId"]);
      return (
        读取文本(原始, ["targetType", "type"]) === "partner" &&
        (目标编号 === 记录.id || 目标编号 === 读取文本(记录.原始数据, ["id"]))
      );
    });
    if (审批记录 && 审批记录.状态 === "pending" && ["active", "rejected"].includes(状态)) {
      审批记录.状态 = 状态 === "active" ? "approved" : "rejected";
      审批记录.状态名称 = 状态中文[审批记录.状态] || 审批记录.状态;
      审批记录.更新时间 = now;
      审批记录.原始数据 = {
        ...审批记录.原始数据,
        status: 审批记录.状态,
        reviewRemark: 读取文本(输入, ["remark", "reason"], ""),
        reviewedByName: 用户?.displayName || "",
        reviewedAt: now,
      };
    }
    return 记录;
  }

  public async 删除业务记录(
    _类型: 业务删除目标类型,
    _id: string,
    _输入: Record<string, unknown>,
    _用户: 当前业务用户 | null,
  ): Promise<业务删除结果> {
    throw new 应用错误(
      "V3_DELETE_REQUIRES_DATABASE",
      "业务删除审批需要数据库支持，当前内存模式不支持该操作。",
      501,
    );
  }

  public async 更新待审批状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    校验超级管理员(用户);
    const 记录 = await this.查询详情("approvals", id);
    if (记录.状态 !== "pending") {
      throw new 应用错误(
        "V3_APPROVAL_ALREADY_PROCESSED",
        "该审批事项已处理，请刷新列表后重试。",
        409,
      );
    }
    const 状态 = 读取文本(输入, ["action"], "approve") === "reject" ? "rejected" : "approved";
    const 原因 = 校验审批驳回原因(状态, 读取文本(输入, ["remark", "reason"], ""));
    const now = new Date().toISOString();
    const 目标类型 = 读取文本(记录.原始数据, ["targetType", "type"]);
    const 目标编号 = 读取文本(记录.原始数据, ["targetId", "targetPartnerId"]);
    // 客户报备的正式状态在 crm.registrations，不能在通用审批表里单独落状态。
    // 否则审批列表已处理、客户列表仍待审核，形成幽灵待办。
    if (目标类型 === "registration" && 目标编号) {
      return this.更新报备状态(目标编号, { status: 状态, reason: 原因 }, 用户);
    }
    记录.状态 = 状态;
    记录.状态名称 = 状态中文[状态] || 状态;
    记录.更新时间 = now;
    记录.原始数据 = {
      ...记录.原始数据,
      status: 状态,
      reviewRemark: 原因,
      reviewedByName: 用户?.displayName || "",
      reviewedAt: now,
      updatedAt: now,
    };
    if (目标类型 === "partner") {
      const 渠道商 = this.取记录集合("partners").find((项) => 项.id === 目标编号);
      if (渠道商) {
        渠道商.状态 = 状态 === "approved" ? "active" : "rejected";
        渠道商.状态名称 = 状态中文[渠道商.状态] || 渠道商.状态;
        渠道商.更新时间 = now;
        渠道商.原始数据 = {
          ...渠道商.原始数据,
          status: 渠道商.状态,
          reviewRemark: 原因,
          reviewedByName: 用户?.displayName || "",
          reviewedAt: now,
          updatedAt: now,
        };
      }
    }
    return 记录;
  }

  public async 创建商机(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 报备编号 = 读取文本(输入, ["registrationId", "regId", "报备编号"], "");
    const 报备 = 报备编号
      ? this.取记录集合("registrations").find((项) => 项.id === 报备编号)
      : null;
    if (报备 && 报备.状态 !== "approved") {
      throw new 应用错误(
        "V3_STAGE9_REGISTRATION_NOT_APPROVED",
        "报备未通过审核，不能创建商机。",
        409,
      );
    }
    const 渠道 = this.读取渠道(输入, 报备?.原始数据);
    const 客户名称 =
      读取文本(输入, ["customer", "customerName", "客户名称"], "") ||
      报备?.客户名称 ||
      "阶段9测试客户";
    const 业务类型 = 读取业务类型(输入);
    const 关联订单标识 = 读取关联产品订单标识(输入);
    const 关联产品订单 =
      业务类型 === "maintenance"
        ? 校验内存维保产品订单关联(this.取记录集合("orders"), 客户名称, 关联订单标识, "opportunity")
        : [];
    const now = new Date().toISOString();
    const 原始数据 = {
      id: 生成内存商机编号(this.取记录集合("opportunities")),
      name: 读取文本(输入, ["name", "opportunityName", "商机名称"], 客户名称 + "商机"),
      customer: 客户名称,
      businessTypeCode: 业务类型,
      businessTypeName: 业务类型中文(业务类型),
      linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
      linkedProductOrders: 关联产品订单,
      regId: 报备?.id || 报备编号,
      amount: 读取数字(输入, ["amount", "预计金额"], 0),
      stage: 读取文本(输入, ["stage", "阶段"], "registered"),
      assignedStaffName: 用户?.displayName || "阶段9测试账号",
      partnerId: 渠道.id,
      partnerName: 渠道.name,
      region: 渠道.region,
      createdByName: 用户?.displayName || "阶段9测试账号",
      createdAt: now,
      updatedAt: now,
      followups: [],
    };
    const 记录 = 转商机记录(原始数据);
    this.取记录集合("opportunities").unshift(记录);
    return 记录;
  }

  public async 更新商机(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("opportunities", id);
    const now = new Date().toISOString();
    const 变更原因 = 读取文本(输入, ["changeReason", "reason", "变更原因"], "");
    if (!变更原因)
      throw new 应用错误(
        "V3_STAGE9_OPPORTUNITY_CHANGE_REASON_REQUIRED",
        "编辑商机必须填写变更原因。",
        400,
      );
    if (变更原因.length > 500)
      throw new 应用错误(
        "V3_STAGE9_OPPORTUNITY_CHANGE_REASON_INVALID",
        "变更原因不能超过500个字符。",
        400,
      );
    const 原阶段 = 读取文本(记录.原始数据, ["stage", "stageCode"], 记录.状态);
    const 阶段推进 = 校验商机阶段推进(原阶段, 读取文本(输入, ["stage", "阶段"], 原阶段));
    const 阶段 = 商机阶段落库编码(阶段推进.目标阶段);
    const 原业务类型 = 记录业务类型(记录);
    const 业务类型 = 读取业务类型(输入, undefined, 原业务类型);
    const 已有订单标识 = 读取关联产品订单标识(记录.原始数据);
    const 输入订单标识 = 读取关联产品订单标识(输入);
    const 关联订单标识 =
      业务类型 === "maintenance" ? (输入订单标识.length ? 输入订单标识 : 已有订单标识) : [];
    const 关联产品订单 =
      业务类型 === "maintenance"
        ? 校验内存维保产品订单关联(
            this.取记录集合("orders"),
            记录.客户名称,
            关联订单标识,
            "opportunity",
          )
        : [];
    const 跟进 = 读取文本(输入, ["followup", "content", "跟进内容"], "");
    const 跟进方式 = 读取文本(输入, ["followupMethod", "跟进方式", "沟通方式"], "");
    const 下一步计划 = 读取文本(输入, ["nextStep", "下一步计划"], "");
    const 跟进附件 = 读取商机跟进附件(输入);
    记录.状态 = 规范商机状态(阶段);
    记录.状态名称 = 状态中文[记录.状态] || 阶段;
    记录.更新时间 = now;
    const 历史 = Array.isArray(记录.原始数据.followups) ? 记录.原始数据.followups : [];
    const 是否有变更 = 原阶段 !== 阶段 || Boolean(跟进);
    记录.原始数据 = {
      ...记录.原始数据,
      stage: 阶段,
      businessTypeCode: 业务类型,
      businessTypeName: 业务类型中文(业务类型),
      linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
      linkedProductOrders: 关联产品订单,
      ...(是否有变更
        ? {
            changeHistory: [
              ...(Array.isArray(记录.原始数据.changeHistory) ? 记录.原始数据.changeHistory : []),
              {
                actorName: 用户?.displayName || "阶段9测试账号",
                changedAt: now,
                reason: 变更原因,
                changes: { stage: { before: 原阶段, after: 阶段 } },
              },
            ],
          }
        : {}),
      updatedAt: now,
      updatedByName: 用户?.displayName || "阶段9测试账号",
      ...(跟进
        ? {
            followup: 跟进,
            followupMethod: 跟进方式,
            nextStep: 下一步计划,
          }
        : {}),
      followups: 跟进
        ? [
            ...历史,
            {
              content: 跟进,
              method: 跟进方式,
              stage: 阶段,
              nextStep: 下一步计划,
              attachments: 跟进附件,
              actorName: 用户?.displayName || "阶段9测试账号",
              createdAt: now,
            },
          ]
        : 历史,
    };
    return 记录;
  }

  public async 试算报价(
    输入: Record<string, unknown>,
    _用户: 当前业务用户 | null = null,
    _选项: { 应用价格调整?: boolean } = {},
  ): Promise<报价试算结果> {
    return this.内存试算报价(输入);
  }

  public async 创建报价(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 商机编号 = 读取文本(输入, ["opportunityId", "oppId", "商机编号"], "");
    const 商机 = 商机编号
      ? this.取记录集合("opportunities").find((项) => 项.id === 商机编号)
      : null;
    const 试算 = await this.内存试算报价(输入);
    const 业务类型 = 商机 ? 记录业务类型(商机) : "product";
    if (业务类型 === "maintenance") {
      校验维保报价明细(试算.items);
    } else {
      校验产品报价明细(试算.items);
    }
    const now = new Date().toISOString();
    const 原始数据 = {
      id: "QT-V3-" + Date.now(),
      customer: 读取文本(
        输入,
        ["customer", "customerName", "客户名称"],
        商机?.客户名称 || "阶段9测试客户",
      ),
      oppId: 商机?.id || 商机编号,
      businessTypeCode: 业务类型,
      businessTypeName: 业务类型中文(业务类型),
      linkedProductOrderIds:
        业务类型 === "maintenance" ? 读取关联产品订单标识(商机?.原始数据 || {}) : [],
      linkedProductOrders:
        业务类型 === "maintenance" ? 商机?.原始数据.linkedProductOrders || [] : [],
      total: 试算.total,
      products: 试算.productIds,
      hardwareIds: 试算.hardwareIds,
      quoteMode: 读取文本(输入, ["quoteMode", "报价模式"], "custom"),
      status: "draft",
      partnerId: 读取文本(输入, ["partnerId"], String(商机?.原始数据.partnerId || "")),
      partnerName: 读取文本(输入, ["partnerName"], 商机?.渠道名称 || ""),
      region: 读取文本(输入, ["region"], 商机?.区域 || ""),
      assignedStaffName: 用户?.displayName || "阶段9测试账号",
      createdByName: 用户?.displayName || "阶段9测试账号",
      createdAt: now,
      updatedAt: now,
      items: 试算.items.map((项) => ({
        name: 项.名称,
        itemId: 项.id,
        productRefType: 项.产品引用类型 || "manual",
        itemTypeCode: 项.itemTypeCode || "unknown",
        categoryCode: 项.categoryCode || "",
        quantity: String(项.数量),
        unitPrice: String(项.单价),
        lineAmount: String(项.小计),
        type: 项.类型.includes("硬件")
          ? "硬件设备"
          : 项.类型.includes("服务")
            ? "服务项"
            : "软件产品",
        quantityLabel: `${项.数量}${项.类型.includes("硬件") ? " 台" : " 点"}`,
      })),
      workloadSummary: 试算.workloadSummary,
      workloadSnapshot: 试算,
    };
    const 记录 = 转报价记录(原始数据);
    this.取记录集合("quotes").unshift(记录);
    return 记录;
  }

  public async 查询报价一级渠道商(
    _id: string,
    _用户: 当前业务用户 | null,
  ): Promise<报价一级渠道商[]> {
    return [];
  }

  public async 查询商机归属候选(
    查询: 商机归属候选查询,
    _用户: 当前业务用户 | null,
  ): Promise<商机归属候选> {
    return {
      regionId: 查询.regionId || "",
      regionName: "",
      regionManagers: [],
      primaryPartners: [],
      secondaryPartners: [],
    };
  }

  public async 更新报价(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("quotes", id);
    const 试算 = await this.内存试算报价(输入);
    const 业务类型 = 记录业务类型(记录);
    if (业务类型 === "maintenance") {
      校验维保报价明细(试算.items);
    } else {
      校验产品报价明细(试算.items);
    }
    记录.金额 = 试算.total || 记录.金额;
    记录.更新时间 = new Date().toISOString();
    记录.原始数据 = {
      ...记录.原始数据,
      total: 记录.金额,
      businessTypeCode: 业务类型,
      businessTypeName: 业务类型中文(业务类型),
      items: 试算.items.map((项) => ({
        name: 项.名称,
        itemId: 项.id,
        productRefType: 项.产品引用类型 || "manual",
        itemTypeCode: 项.itemTypeCode || "unknown",
        categoryCode: 项.categoryCode || "",
        quantity: String(项.数量),
        unitPrice: String(项.单价),
        lineAmount: String(项.小计),
        type: 项.类型,
        quantityLabel: `${项.数量}${项.产品引用类型 === "hardware" ? " 台" : " 点"}`,
      })),
      updatedAt: 记录.更新时间,
      updatedByName: 用户?.displayName || "阶段9测试账号",
      workloadSnapshot: 试算,
    };
    return 记录;
  }

  public async 更新报价状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("quotes", id);
    const 状态 = 规范报价状态(读取文本(输入, ["status", "状态"], "approved"));
    记录.状态 = 状态;
    记录.状态名称 = 状态中文[状态] || 状态;
    记录.更新时间 = new Date().toISOString();
    记录.原始数据 = {
      ...记录.原始数据,
      status: 状态,
      updatedAt: 记录.更新时间,
      updatedByName: 用户?.displayName || "阶段9测试账号",
    };
    return 记录;
  }

  public async 创建订单(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 报价编号 = 读取文本(输入, ["quoteId", "报价编号"], "");
    const 已有订单 = this.取记录集合("orders").find((项) => 项.原始数据.quoteId === 报价编号);
    if (已有订单)
      throw new 应用错误(
        "V3_QUOTE_ALREADY_CONVERTED",
        `该报价已转为订单${已有订单.编号 ? `（订单号 ${已有订单.编号}）` : ""}，不能重复转单，请到订单中心查看。`,
        409,
      );
    const 报价 = 报价编号 ? this.取记录集合("quotes").find((项) => 项.id === 报价编号) : null;
    if (!报价) throw new 应用错误("V3_STAGE9_QUOTE_NOT_FOUND", "报价单不存在，不能创建订单。", 404);
    const 业务类型 = 记录业务类型(报价);
    const 已有订单标识 = 读取关联产品订单标识(报价.原始数据);
    const 输入订单标识 = 读取关联产品订单标识(输入);
    const 关联订单标识 =
      业务类型 === "maintenance" ? (输入订单标识.length ? 输入订单标识 : 已有订单标识) : [];
    const 关联产品订单 =
      业务类型 === "maintenance"
        ? 校验内存维保产品订单关联(this.取记录集合("orders"), 报价.客户名称, 关联订单标识, "order")
        : [];
    const now = new Date().toISOString();
    const 一级渠道编号 = 读取文本(
      输入,
      ["parentPartnerId", "assignedPartnerId", "primaryPartnerId"],
      "",
    );
    const 初始状态 = 一级渠道编号 ? "pending_primary_confirm" : "primary_confirmed";
    const 原始数据 = {
      id: "ORD-V3-" + Date.now(),
      quoteId: 报价.id,
      customer: 报价.客户名称,
      businessTypeCode: 业务类型,
      businessTypeName: 业务类型中文(业务类型),
      linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
      linkedProductOrders: 关联产品订单,
      total: 报价.金额,
      status: 初始状态,
      partnerId: 报价.原始数据.partnerId,
      partnerName: 报价.渠道名称,
      parentPartnerId: 一级渠道编号,
      region: 报价.区域,
      assignedStaffName: 用户?.displayName || "阶段9测试账号",
      createdByName: 用户?.displayName || "阶段9测试账号",
      createdAt: now,
      updatedAt: now,
      statusHistory: [],
    };
    报价.状态 = "converted";
    报价.状态名称 = 状态中文.converted || "已转订单";
    const 订单 = 转订单记录(原始数据);
    this.取记录集合("orders").unshift(订单);
    return 订单;
  }

  public async 查询订单合同附件(
    订单编号: string,
    用户: 当前业务用户 | null,
  ): Promise<订单合同附件[]> {
    const 订单 = await this.查询详情("orders", 订单编号, 用户);
    return this.订单附件.get(订单.id) || [];
  }

  public async 读取订单合同附件(
    订单编号: string,
    附件编号: string,
    用户: 当前业务用户 | null,
  ): Promise<订单合同附件文件> {
    const 附件 = (await this.查询订单合同附件(订单编号, 用户)).find((项) => 项.id === 附件编号);
    if (!附件) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_NOT_FOUND", "订单合同附件不存在。", 404);
    }
    throw new 应用错误(
      "V3_ORDER_ATTACHMENT_STORAGE_UNAVAILABLE",
      "内存模式不提供合同附件下载，请使用 PostgreSQL 数据服务。",
      501,
    );
  }

  public async 更新订单质保(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    if (!用户 || !["superadmin", "admin", "region_manager"].includes(用户.roleCode || "")) {
      throw new 应用错误(
        "V3_ORDER_WARRANTY_PERMISSION_DENIED",
        "只有区管或超级管理员可以维护订单质保。",
        403,
      );
    }
    const 记录 = await this.查询详情("orders", id);
    const 质保起始日 = 读取文本(输入, ["warrantyStartDate", "质保起始日"], "");
    const 质保到期日 = 读取文本(输入, ["warrantyEndDate", "质保到期日"], "");
    const 维保起始日 = 读取文本(输入, ["maintenanceStartDate", "维保起始日"], "");
    const 维保到期日 = 读取文本(输入, ["maintenanceEndDate", "维保到期日"], "");
    校验订单质保日期(质保起始日, 质保到期日, 维保起始日, 维保到期日);
    记录.更新时间 = new Date().toISOString();
    记录.原始数据 = {
      ...记录.原始数据,
      warrantyStartDate: 质保起始日,
      warrantyEndDate: 质保到期日,
      maintenanceStartDate: 维保起始日,
      maintenanceEndDate: 维保到期日,
      warrantyManualOverride: true,
      warrantyUpdatedByName: 用户.displayName || 用户.username,
      warrantyUpdatedAt: 记录.更新时间,
      updatedAt: 记录.更新时间,
    };
    return 记录;
  }

  public async 申请订单修订(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 订单 = await this.查询详情("orders", id, 用户);
    const 原因 = 读取文本(输入, ["reason", "修改原因", "remark"], "");
    if (!原因)
      throw new 应用错误("V3_ORDER_REVISION_REASON_REQUIRED", "订单修订必须填写修改原因。", 400);
    if (原因.length > 500)
      throw new 应用错误(
        "V3_ORDER_REVISION_REASON_INVALID",
        "订单修订原因不能超过500个字符。",
        400,
      );
    if (["processing", "shipped", "completed", "cancelled", "replaced"].includes(订单.状态)) {
      throw new 应用错误(
        "V3_ORDER_REVISION_STATUS_FORBIDDEN",
        "订单进入履约或终态后不能申请回退修改。",
        409,
      );
    }
    const 金额 = 读取订单调整金额(输入);
    const 输入明细 = 读取订单修订明细(输入);
    if (金额 === null && !输入明细.length) {
      throw new 应用错误(
        "V3_ORDER_REVISION_CHANGE_REQUIRED",
        "请至少填写新的订单金额或模块明细。",
        400,
      );
    }
    if (金额 !== null && 输入明细.length) {
      const 明细金额 = 输入明细.reduce((合计, 项目) => 合计 + 项目.lineAmount, 0);
      if (Math.abs(金额 - 明细金额) > 0.01) {
        throw new 应用错误(
          "V3_ORDER_REVISION_AMOUNT_MISMATCH",
          "订单金额必须与模块明细合计一致。",
          400,
        );
      }
    }
    const now = new Date().toISOString();
    const 原始数据 = {
      ...订单.原始数据,
      orderRevisionRequest: {
        reason: 原因,
        newAmount: 金额,
        items: 输入明细,
        requestedByName: 用户?.displayName || "阶段9测试账号",
        createdAt: now,
      },
      updatedAt: now,
    };
    const 请求 = {
      id: "REV-V3-" + Date.now(),
      status: "pending",
      orderId: 订单.id,
      reason: 原因,
      newAmount: 金额,
      items: 输入明细,
    };
    订单.原始数据 = { ...原始数据, revisionRequest: 请求 };
    return 订单;
  }

  public async 更新订单修订申请(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    校验超级管理员(用户);
    const action = 读取文本(输入, ["action", "status"], "reject");
    if (action === "reject") {
      const 原因 = 读取文本(输入, ["reason", "remark"], "");
      if (!原因)
        throw new 应用错误(
          "V3_ORDER_REVISION_REVIEW_REASON_REQUIRED",
          "驳回订单修订必须填写原因。",
          400,
        );
    }
    throw new 应用错误(
      "V3_ORDER_REVISION_NOT_SUPPORTED",
      "内存模式不支持订单修订审批，请使用 PostgreSQL 数据库。",
      501,
    );
  }

  public async 更新订单状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("orders", id);
    const 请求状态 = 规范订单状态(读取文本(输入, ["status", "状态"], "confirmed"));
    if (!订单状态流转可执行(记录.状态, 请求状态)) {
      throw new 应用错误(
        "V3_ORDER_TRANSITION_INVALID",
        "当前订单状态不允许流转到目标状态，请刷新后重试。",
        409,
      );
    }
    const 状态 = 推导订单下一状态(记录.状态, 请求状态);
    记录.状态 = 状态;
    记录.状态名称 = 状态中文[状态] || 状态;
    记录.更新时间 = new Date().toISOString();
    记录.原始数据 = {
      ...记录.原始数据,
      status: 状态,
      updatedAt: 记录.更新时间,
      lastOperatorName: 用户?.displayName || "阶段9测试账号",
    };
    return 记录;
  }

  public async 重新提交订单(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 记录 = await this.查询详情("orders", id);
    const 目标状态 = 退回修改状态对应审批状态(记录.状态);
    const 原因 = 读取文本(输入, ["reason", "remark", "修改原因"], "");
    if (!目标状态)
      throw new 应用错误(
        "V3_ORDER_RESUBMIT_STATUS_INVALID",
        "当前订单不在退回修改状态，不能重新提交。",
        409,
      );
    if (!原因)
      throw new 应用错误(
        "V3_ORDER_RESUBMIT_REASON_REQUIRED",
        "重新提交订单必须填写修改原因。",
        400,
      );
    const 新金额 = 读取订单调整金额(输入);
    const 明细 = 读取订单修订明细(输入);
    if (新金额 === null && !明细.length)
      throw new 应用错误(
        "V3_ORDER_RESUBMIT_CHANGE_REQUIRED",
        "请至少修改订单金额或模块明细后再提交。",
        400,
      );
    记录.状态 = 目标状态;
    记录.状态名称 = 状态中文[目标状态] || 目标状态;
    记录.更新时间 = new Date().toISOString();
    记录.金额 = 新金额 ?? 记录.金额;
    记录.原始数据 = {
      ...记录.原始数据,
      status: 目标状态,
      total: 记录.金额,
      reviewRemark: 原因,
      resubmission: {
        reason: 原因,
        items: 明细,
        operatorName: 用户?.displayName || "阶段9测试账号",
      },
      updatedAt: 记录.更新时间,
    };
    return 记录;
  }

  public async 读取开放接口总览(baseUrl: string): Promise<开放接口总览> {
    return 构建开放接口总览(baseUrl);
  }

  public async 查询开放接口客户端(): Promise<开放接口客户端[]> {
    return this.取记录集合("openapi").map((记录) => ({
      id: 记录.id,
      name: 记录.标题,
      appKey: 读取记录文本(记录, ["appKey"]) || 记录.编号,
      boundUserId: 读取记录文本(记录, ["boundUserId"]),
      status: 记录.状态,
      ipWhitelist: 读取记录数组(记录.原始数据, ["ipWhitelist"]),
      allowedResources: 读取记录数组(记录.原始数据, ["allowedResources"], ["*"]),
      expiresAt: 读取记录文本(记录, ["expiresAt"]),
      remark: 读取记录文本(记录, ["remark"]),
      secretResetRequired: true,
    }));
  }

  public async 创建开放接口客户端(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<开放接口密钥结果> {
    const now = new Date().toISOString();
    const id = "OAC-V3-" + Date.now();
    const appKey = "oak_" + crypto.randomBytes(16).toString("hex");
    const appSecret = "osk_" + crypto.randomBytes(24).toString("base64url");
    this.取记录集合("openapi").unshift(
      转开放接口记录({
        id,
        name: 读取文本(输入, ["name", "clientName"], "OpenAPI Client"),
        appKey,
        boundUserId: 读取文本(输入, ["boundUserId"], ""),
        status: 读取文本(输入, ["status"], "active"),
        ipWhitelist: 读取文本数组(输入, ["ipWhitelist"]),
        allowedResources: 读取文本数组(输入, ["allowedResources", "resources"]).length
          ? 读取文本数组(输入, ["allowedResources", "resources"])
          : ["*"],
        expiresAt: 读取文本(输入, ["expiresAt"], ""),
        remark: 读取文本(输入, ["remark"], ""),
        createdByName: 用户?.displayName || "阶段9测试账号",
        createdAt: now,
        updatedAt: now,
      }),
    );
    return { id, appKey, appSecret };
  }

  public async 更新开放接口客户端(id: string): Promise<开放接口客户端> {
    const 客户端 = (await this.查询开放接口客户端()).find((项) => 项.id === id);
    if (!客户端) throw new 应用错误("V3_OPEN_API_CLIENT_NOT_FOUND", "OpenAPI Client不存在。", 404);
    return 客户端;
  }

  public async 重置开放接口密钥(id: string): Promise<开放接口密钥结果> {
    const 客户端 = (await this.查询开放接口客户端()).find((项) => 项.id === id);
    if (!客户端) throw new 应用错误("V3_OPEN_API_CLIENT_NOT_FOUND", "OpenAPI Client不存在。", 404);
    return {
      id,
      appKey: 客户端.appKey,
      appSecret: "osk_" + crypto.randomBytes(24).toString("base64url"),
    };
  }

  public async 删除开放接口客户端(id: string): Promise<void> {
    const 集合 = this.取记录集合("openapi");
    const 下标 = 集合.findIndex((记录) => 记录.id === id || 记录.编号 === id);
    if (下标 < 0) throw new 应用错误("V3_OPEN_API_CLIENT_NOT_FOUND", "OpenAPI Client不存在。", 404);
    集合.splice(下标, 1);
  }

  public async 查询开放接口日志(): Promise<开放接口日志[]> {
    return [];
  }

  public async 签发开放接口令牌(
    _输入?: Record<string, unknown>,
    _ip?: string,
    _requestId?: string,
  ): Promise<开放接口令牌> {
    throw new 应用错误(
      "V3_OPEN_API_POSTGRES_REQUIRED",
      "开放接口令牌必须使用PostgreSQL正式表签发。",
      500,
    );
  }

  public async 读取开放接口身份(): Promise<开放接口身份> {
    throw new 应用错误(
      "V3_OPEN_API_POSTGRES_REQUIRED",
      "开放接口身份必须使用PostgreSQL正式表校验。",
      500,
    );
  }

  public async 记录开放接口调用(): Promise<void> {
    return;
  }

  public async 查询工作量映射(keyword = ""): Promise<工作量映射项[]> {
    const 产品 = this.读取内存产品记录();
    const 查询词 = keyword.trim().toLowerCase();
    return 产品
      .filter(
        (项) => !查询词 || `${项.标题} ${项.编号} ${项.负责人}`.toLowerCase().includes(查询词),
      )
      .map((项) => ({
        featureId: 项.id,
        featureName: 项.标题,
        itemType: 是否内存硬件产品(项) ? "hardware" : "feature",
        moduleName: 项.负责人,
        categoryName: 项.类型,
        productCode: 读取记录文本(项, ["productCode", "hardwareCode", "featureCode"]),
        deliveryTags: 读取记录数组(项.原始数据, ["deliveryTags"]),
        active: 项.状态 !== "disabled",
      }));
  }

  public async 保存工作量映射(
    productId: string,
    输入: Record<string, unknown> = {},
  ): Promise<工作量映射项> {
    const 产品 = this.读取内存产品记录().find((项) => 项.id === productId);
    if (!产品) throw new 应用错误("V3_WORKLOAD_MAPPING_NOT_FOUND", "工作量映射产品不存在。", 404);
    const 删除模式 = 读取布尔(输入, ["deleteMode", "删除模式"], false);
    const 标签 = 删除模式 ? [] : 读取文本数组(输入, ["deliveryTags", "产品类型"]);
    const 启用 = !删除模式 && 读取布尔(输入, ["active"], true);
    产品.原始数据 = { ...产品.原始数据, deliveryTags: 标签, active: 启用 };
    产品.状态 = 启用 ? "active" : "disabled";
    return {
      featureId: 产品.id,
      featureName: 产品.标题,
      itemType: 是否内存硬件产品(产品) ? "hardware" : "feature",
      moduleName: 产品.负责人,
      categoryName: 产品.类型,
      productCode: 读取记录文本(产品, ["productCode", "hardwareCode", "featureCode"]),
      deliveryTags: 标签,
      active: 启用,
    };
  }

  public async 查询交付工作量规则(): Promise<交付工作量规则项[]> {
    return this.取原始集合("implementationDeliveryWorkloadRules").map((项) =>
      转内存交付工作量规则(项),
    );
  }

  public async 保存交付工作量规则(
    id: string,
    输入: Record<string, unknown> = {},
  ): Promise<交付工作量规则项> {
    const 集合 = this.取原始集合("implementationDeliveryWorkloadRules");
    const 当前 = 集合.find((项) => String(项.id || "") === id);
    if (id && !当前)
      throw new 应用错误("V3_WORKLOAD_RULE_NOT_FOUND", "交付工作量规则不存在。", 404);
    const 删除模式 = 读取布尔(输入, ["deleteMode", "删除模式"], false);
    const 名称 = 读取文本(输入, ["ruleName", "item", "名称"], String(当前?.item || ""));
    if (!名称)
      throw new 应用错误("V3_WORKLOAD_RULE_NAME_REQUIRED", "交付工作量规则名称不能为空。", 400);
    const 人天 = 读取数字(输入, ["personDays", "workloadDays"], Number(当前?.personDays || 0));
    if (!Number.isFinite(人天) || 人天 < 0)
      throw new 应用错误("V3_WORKLOAD_RULE_INVALID", "交付工作量规则人天无效。", 400);
    const 记录 = {
      ...(当前 || { id: crypto.randomUUID() }),
      ...输入,
      item: 名称,
      ruleName: 名称,
      ruleType: "delivery",
      personDays: 人天,
      active: 删除模式 ? false : 读取布尔(输入, ["active"], true),
    };
    if (当前) Object.assign(当前, 记录);
    else 集合.push(记录);
    return 转内存交付工作量规则(记录);
  }

  private 统计项(标题: string, 模块: 阶段9模块, 说明: string) {
    return { 标题, 数量: this.取记录集合(模块).length, 说明 };
  }

  private 取记录集合(模块: 阶段9模块): 阶段9记录[] {
    return this.记录.get(模块) || [];
  }

  private 取原始集合(名称: string): Record<string, unknown>[] {
    return this.数据[名称] || [];
  }

  private 读取渠道(...来源集合: Array<Record<string, unknown> | undefined>): {
    id: string;
    name: string;
    region: string;
  } {
    const 默认渠道 = this.取记录集合("partners")[0];
    for (const 来源 of 来源集合) {
      if (!来源) continue;
      const partnerId = 读取文本(来源, ["partnerId", "渠道编号"], "");
      const partnerName = 读取文本(来源, ["partnerName", "渠道名称"], "");
      const 匹配 = this.取记录集合("partners").find(
        (项) => 项.id === partnerId || 项.标题 === partnerName,
      );
      if (匹配) return { id: 匹配.id, name: 匹配.标题, region: 匹配.区域 };
    }
    return {
      id: 默认渠道?.id || "",
      name: 默认渠道?.标题 || "",
      region: 默认渠道?.区域 || "",
    };
  }

  private 读取内存产品记录(): 阶段9记录[] {
    return [
      ...this.取原始集合("features").map((项) => 转产品记录(项, "功能模块")),
      ...this.取原始集合("hardwareProducts").map((项) => 转产品记录(项, "硬件产品")),
      ...this.取原始集合("packages").map((项) => 转产品记录(项, "产品套餐")),
    ];
  }

  private 读取内存工作量记录(): 阶段9记录[] {
    return [
      ...this.取原始集合("implementationWorkloadRules").map((项) => 转工作量记录(项, "实施工作量")),
      ...this.取原始集合("implementationDeliveryWorkloadRules").map((项) =>
        转工作量记录(项, "交付工作量"),
      ),
      ...this.取原始集合("implementationWorkloadMappings").map((项) =>
        转工作量记录(项, "功能映射"),
      ),
    ];
  }

  private 内存试算报价(输入: Record<string, unknown>): 报价试算结果 {
    const endpoints = 读取报价端点数量(输入);
    const productIds = 读取文本数组(输入, ["productIds", "products", "featureIds", "产品编号"]);
    const 硬件输入 = 规范硬件数量输入(输入);
    const hardwareIds = 硬件输入.hardwareIds;
    const hardwareItems = 硬件输入.hardwareItems;
    const 产品源 = [
      ...this.取原始集合("features"),
      ...this.取原始集合("packages"),
      ...this.取原始集合("hardwareProducts"),
    ];
    const 已选编号 = [...productIds, ...hardwareItems.map((项) => 项.productId)];
    const items = 已选编号
      .map((id) =>
        产品源.find((项) => String(项.id || "") === id || String(项.productCode || "") === id),
      )
      .filter((项): 项 is Record<string, unknown> => Boolean(项))
      .map((项) => {
        const 单价 = 读取产品单价(项, endpoints);
        const 硬件数量 = hardwareItems.find(
          (硬件) =>
            String(项.id || "") === 硬件.productId ||
            String(项.productCode || "") === 硬件.productId,
        )?.quantity;
        const 数量 = 硬件数量 ?? (String(项.unit || "").includes("端点") ? endpoints : 1);
        const 产品引用类型 = (项.featureIds ? "package" : 项.model ? "hardware" : "feature") as
          "feature" | "hardware" | "package";
        return {
          id: String(项.id || ""),
          名称: String(项.name || "未命名产品"),
          类型: 项.featureIds ? "产品套餐" : 项.model ? "硬件产品" : "功能模块",
          产品引用类型,
          itemTypeCode: (产品引用类型 === "hardware"
            ? "hardware"
            : 产品引用类型 === "feature"
              ? "software"
              : "unknown") as "software" | "hardware" | "service" | "unknown",
          categoryCode: String(项.categoryCode || 项.category_code || ""),
          productTypeCode: String(项.productTypeCode || 项.product_type_code || ""),
          数量,
          单价,
          publicUnitPrice: Number(项.priceFixed ?? 项.listPrice ?? 单价) || 0,
          小计: 单价 * 数量,
          extraJson: {
            ...(产品引用类型 === "hardware"
              ? { hardwareQuantityVersion: "hardware-items-v1" }
              : {}),
            pricingBasis: {
              catalogUnitPrice: Number(项.priceFixed ?? 项.listPrice ?? 单价) || 0,
              quantity: 数量,
              source: "memory",
            },
          },
        };
      });
    const total = Math.round(items.reduce((合计, 项) => 合计 + 项.小计, 0) * 100) / 100;
    const workloadDays = Math.max(2.5, Math.round((endpoints / 100) * 2.5 * 10) / 10);
    return {
      endpoints,
      productIds,
      hardwareIds,
      hardwareItems,
      items,
      total,
      workloadDays,
      workloadSummary: `${endpoints}点，建议 ${workloadDays} 人天`,
    };
  }
}

class PostgreSQL业务数据服务 implements 业务数据服务 {
  private readonly pool: Pool;
  private readonly 客户重复拦截: boolean;

  public constructor(databaseUrl: string, customerDuplicateBlockEnabled = true) {
    this.pool = new Pool({ connectionString: databaseUrl, max: 10 });
    this.客户重复拦截 = customerDuplicateBlockEnabled;
  }

  public async 读取当前用户上下文(用户: 当前业务用户 | null): Promise<业务用户上下文 | null> {
    return this.解析当前用户上下文(用户);
  }

  private async 解析当前用户上下文(用户: 当前业务用户 | null): Promise<业务用户上下文 | null> {
    if (!用户?.username && !用户?.userId && !用户?.externalUserId) return null;
    const 能力结果 = await this.pool.query<{
      has_data_scope_bindings: boolean;
      has_partner_member_archived_at: boolean;
    }>(
      `
      SELECT
        to_regclass('iam.data_scope_bindings') IS NOT NULL AS has_data_scope_bindings,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'channel'
            AND table_name = 'partner_members'
            AND column_name = 'archived_at'
        ) AS has_partner_member_archived_at
      `,
    );
    const 能力 = 能力结果.rows[0] || {
      has_data_scope_bindings: false,
      has_partner_member_archived_at: false,
    };
    const 数据范围查询 = 能力.has_data_scope_bindings
      ? `
            SELECT jsonb_agg(
              jsonb_build_object(
                'resourceCode', d.resource_code,
                'scopeType', d.scope_type,
                'scopeRefId', d.scope_ref_id::text
              )
              ORDER BY d.resource_code, d.scope_type, d.scope_ref_id
            )
            FROM iam.data_scope_bindings d
            WHERE d.status_code = 'active'
              AND d.role_id IN (SELECT ur_scope.role_id FROM iam.user_roles ur_scope WHERE ur_scope.user_id = u.id)
        `
      : "SELECT '[]'::jsonb";
    const 成员归档条件 = 能力.has_partner_member_archived_at ? "AND pm.archived_at IS NULL" : "";
    const 伙伴编号 = Array.isArray(用户.partnerIds) ? 用户.partnerIds.filter(Boolean) : [];
    const 伙伴外部编号 = Array.isArray(用户.partnerExternalIds)
      ? 用户.partnerExternalIds.filter(Boolean)
      : [];
    const result = await this.pool.query<{
      user_id: string;
      external_user_id: string | null;
      username: string;
      display_name: string;
      role_code: string | null;
      role_name: string | null;
      data_scope_code: string | null;
      region_id: string | null;
      region_name: string | null;
      partner_ids: string[] | null;
      partner_external_ids: string[] | null;
      partner_names: string[] | null;
      extra_partner_id: string | null;
      extra_partner_name: string | null;
      extra_region_name: string | null;
      scope_bindings: 资源数据范围绑定[] | null;
    }>(
      `
      SELECT
        u.id::text AS user_id,
        u.v2_source_id AS external_user_id,
        u.username::text AS username,
        u.display_name::text AS display_name,
        COALESCE(
          (
            array_agg(r.role_code ORDER BY
              CASE r.role_code
                WHEN 'superadmin' THEN 1
                WHEN 'admin' THEN 2
                WHEN 'region_manager' THEN 3
                WHEN 'partner_admin' THEN 4
                ELSE 5
              END
            ) FILTER (WHERE r.role_code IS NOT NULL)
          )[1],
          $4,
          'staff'
        ) AS role_code,
        COALESCE(
          (
            array_agg(r.role_name ORDER BY
              CASE r.role_code
                WHEN 'superadmin' THEN 1
                WHEN 'admin' THEN 2
                WHEN 'region_manager' THEN 3
                WHEN 'partner_admin' THEN 4
                ELSE 5
              END
            ) FILTER (WHERE r.role_name IS NOT NULL)
          )[1],
          $5,
          '渠道用户'
        ) AS role_name,
        COALESCE(sp.data_scope_code, $6) AS data_scope_code,
        u.region_id::text AS region_id,
        reg.region_name,
        COALESCE(
          array_agg(DISTINCT p.id::text) FILTER (WHERE p.id IS NOT NULL AND pm.status_code = 'active'),
          ARRAY[]::text[]
        ) || CASE WHEN p_extra.id IS NULL THEN ARRAY[]::text[] ELSE ARRAY[p_extra.id::text] END AS partner_ids,
        COALESCE(
          array_agg(DISTINCT COALESCE(p.v2_source_id, p.partner_code, p.id::text))
            FILTER (WHERE p.id IS NOT NULL AND pm.status_code = 'active'),
          ARRAY[]::text[]
        ) || CASE
          WHEN p_extra.id IS NULL THEN ARRAY[]::text[]
          ELSE ARRAY[COALESCE(p_extra.v2_source_id, p_extra.partner_code, p_extra.id::text)]
        END AS partner_external_ids,
        COALESCE(
          array_agg(DISTINCT p.partner_name)
            FILTER (WHERE p.partner_name IS NOT NULL AND pm.status_code = 'active'),
          ARRAY[]::text[]
        ) || CASE WHEN p_extra.partner_name IS NULL THEN ARRAY[]::text[] ELSE ARRAY[p_extra.partner_name] END AS partner_names,
        u.extra_json->>'partnerId' AS extra_partner_id,
        u.extra_json->>'partnerName' AS extra_partner_name,
        u.extra_json->>'region' AS extra_region_name,
        COALESCE(
          (
            ${数据范围查询}
          ),
          '[]'::jsonb
        ) AS scope_bindings
      FROM iam.users u
      LEFT JOIN iam.user_roles ur ON ur.user_id = u.id
      LEFT JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
      LEFT JOIN org.staff_profiles sp ON sp.user_id = u.id
      LEFT JOIN org.regions reg ON reg.id = u.region_id
      LEFT JOIN channel.partner_members pm ON pm.user_id = u.id ${成员归档条件}
      LEFT JOIN channel.partners p ON p.id = pm.partner_id AND p.status_code = 'active'
      LEFT JOIN channel.partners p_extra ON p_extra.status_code = 'active'
        AND NULLIF(u.extra_json->>'partnerId', '') IS NOT NULL
        AND (
          p_extra.id::text = u.extra_json->>'partnerId'
          OR p_extra.v2_source_id = u.extra_json->>'partnerId'
          OR p_extra.partner_code = u.extra_json->>'partnerId'
        )
      WHERE u.status_code = 'active'
        AND (
          ($1 <> '' AND u.id::text = $1)
          OR ($2 <> '' AND (u.v2_source_id = $2 OR u.extra_json->>'id' = $2 OR u.extra_json->>'userId' = $2))
          OR ($3 <> '' AND lower(u.username::text) = lower($3))
        )
      GROUP BY
        u.id, u.v2_source_id, u.username, u.display_name, sp.data_scope_code,
        reg.region_name, p_extra.id, p_extra.v2_source_id, p_extra.partner_code, p_extra.partner_name
      LIMIT 1
      `,
      [
        用户.userId || "",
        用户.externalUserId || "",
        用户.username || "",
        用户.roleCode || "",
        用户.roleName || "",
        用户.dataScopeCode || "",
      ],
    );
    const row = result.rows[0];
    if (!row) return null;
    const roleCode = row.role_code || 用户.roleCode || "staff";
    const dataScopeCode =
      row.data_scope_code || 用户.dataScopeCode || 推断数据范围(roleCode) || "self";
    return {
      userId: row.user_id,
      externalUserId: row.external_user_id || 用户.externalUserId || "",
      username: row.username,
      displayName: row.display_name || 用户.displayName || row.username,
      roleCode,
      roleName: row.role_name || 用户.roleName || 转角色显示名称(roleCode),
      dataScopeCode,
      regionId: row.region_id || 用户.regionId || "",
      regionName: row.region_name || row.extra_region_name || 用户.regionName || "",
      partnerIds: 去重文本([...(row.partner_ids || []), ...伙伴编号]),
      partnerExternalIds: 去重文本([
        ...(row.partner_external_ids || []),
        row.extra_partner_id || "",
        ...伙伴外部编号,
      ]),
      partnerName: row.partner_names?.[0] || row.extra_partner_name || 用户.partnerName || "",
      scopeBindings: Array.isArray(row.scope_bindings) ? row.scope_bindings : [],
    };
  }

  public async 删除业务记录(
    类型: 业务删除目标类型,
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<业务删除结果> {
    const 上下文 = await this.解析当前用户上下文(用户);
    if (!上下文) {
      throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再删除业务数据。", 401);
    }
    const 是超管 = 是业务删除超管(上下文);
    if (!是超管 && !是业务删除区管(上下文)) {
      throw new 应用错误(
        "V3_DELETE_PERMISSION_DENIED",
        "仅区域管理员和超级管理员可以删除客户、商机、订单或渠道商。",
        403,
      );
    }
    const 删除原因 = 读取文本(输入, ["reason", "deleteReason", "删除原因"], "").trim();
    if (!删除原因) {
      throw new 应用错误("V3_DELETE_REASON_REQUIRED", "删除业务数据必须填写删除原因。", 400);
    }
    if (删除原因.length > 500) {
      throw new 应用错误("V3_DELETE_REASON_INVALID", "删除原因不能超过500个字符。", 400);
    }
    const 物理删除 = 输入["物理删除"] === true || 输入["physicalDelete"] === true;
    if (物理删除) {
      if (类型 !== "customer") {
        throw new 应用错误("V3_PHYSICAL_DELETE_TYPE_UNSUPPORTED", "当前仅支持物理删除客户。", 400);
      }
      if (!是超管) {
        throw new 应用错误("V3_PHYSICAL_DELETE_FORBIDDEN", "只有超级管理员可以物理删除客户。", 403);
      }
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 目标 = await 锁定业务删除目标(client, 类型, id);
      if (!目标 || 目标.deletedAt) {
        throw new 应用错误("V3_DELETE_TARGET_NOT_FOUND", "业务记录不存在或已归档。", 404);
      }
      if (!是超管) await 校验业务删除区域(上下文, 目标);
      await 校验业务删除目标状态(类型, 目标);
      if (物理删除) {
        await 校验客户物理删除依赖(client, 目标);
      } else {
        await 校验业务删除依赖(client, 类型, 目标);
      }

      const 已有申请 = await client.query<{ id: string }>(
        `
        SELECT id::text AS id
        FROM ops.approvals
        WHERE approval_type_code = 'business_deletion'
          AND target_type = $1
          AND target_id = $2::uuid
          AND status_code = 'pending'
        LIMIT 1
        `,
        [类型, 目标.id],
      );
      if (已有申请.rows[0]) {
        throw new 应用错误(
          "V3_DELETE_APPROVAL_PENDING",
          "该记录已有待处理的删除申请，请等待超级管理员审批。",
          409,
        );
      }

      if (是超管) {
        if (物理删除) {
          await 取消客户关联待审事项(client, 目标.客户编号, 删除原因);
          const 删除统计 = await 物理删除客户(client, 目标);
          await 取消其他待处理删除审批(client, 类型, 目标.id, null, 上下文, 删除原因);
          await 写入审计日志(client, {
            用户,
            模块: 业务删除审计模块(类型),
            动作: "delete.physical",
            对象类型: 类型,
            对象编号: 目标.id,
            对象名称: 目标.名称,
            结果: "success",
            说明: `超级管理员物理删除客户「${目标.名称}」，同时删除 ${删除统计.商机数} 个商机、${删除统计.报价数} 份报价和 ${删除统计.报备数} 条报备；${删除统计.订单数} 个订单保留并解除客户/报价关联。`,
            变更前: 构建业务删除快照(目标),
            变更后: {
              deleted: true,
              physical: true,
              deleteReason: 删除原因,
              deletedAt: new Date().toISOString(),
              deletedOpportunities: 删除统计.商机数,
              deletedQuotes: 删除统计.报价数,
              deletedRegistrations: 删除统计.报备数,
              detachedOrders: 删除统计.订单数,
            },
          });
          await client.query("COMMIT");
          return {
            操作模式: "physical",
            提示: `客户已物理删除，同时删除 ${删除统计.商机数} 个商机、${删除统计.报价数} 份报价；${删除统计.订单数} 个订单保留并解除客户/报价关联。`,
          };
        }
        await 应用业务软删除(client, 类型, 目标, 上下文.userId, 删除原因, null);
        await 取消其他待处理删除审批(client, 类型, 目标.id, null, 上下文, 删除原因);
        await 写入审计日志(client, {
          用户,
          模块: 业务删除审计模块(类型),
          动作: "delete.direct",
          对象类型: 类型,
          对象编号: 目标.id,
          对象名称: 目标.名称,
          结果: "success",
          说明: `超级管理员直接删除${业务删除类型名称(类型)}「${目标.名称}」，记录已软删除并保留审计。`,
          变更前: 构建业务删除快照(目标),
          变更后: {
            deleted: true,
            deleteReason: 删除原因,
            deletedAt: new Date().toISOString(),
          },
        });
        await client.query("COMMIT");
        return {
          操作模式: "direct",
          提示: `${业务删除类型名称(类型)}已归档，可从审批留痕和操作审计中追溯。`,
        };
      }

      const 审批编号 = await 创建业务删除审批(client, 类型, 目标, 上下文, 删除原因);
      await 写入业务删除待审批通知(client, 类型, 目标, 审批编号, 删除原因);
      await 写入审计日志(client, {
        用户,
        模块: 业务删除审计模块(类型),
        动作: "delete.requested",
        对象类型: 类型,
        对象编号: 目标.id,
        对象名称: 目标.名称,
        结果: "success",
        说明: `区域管理员提交删除${业务删除类型名称(类型)}「${目标.名称}」申请，等待超级管理员审批。`,
        变更前: 构建业务删除快照(目标),
        变更后: {
          approvalId: 审批编号,
          deleteReason: 删除原因,
          status: "pending",
        },
        附加: { approvalId: 审批编号, deleteReason: 删除原因 },
      });
      await client.query("COMMIT");
      return {
        操作模式: "approval",
        审批编号,
        提示: "删除申请已提交，超级管理员审批通过后才会归档。",
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private 构建数据范围条件(模块: 阶段9模块, 用户: 业务用户上下文 | null, 参数: unknown[]): string {
    if (!用户) return 模块 === "notifications" ? "false" : "true";
    const 绑定条件 = 构建资源绑定范围条件(模块, 用户, 参数);
    if (绑定条件 !== null) return 绑定条件;
    if (模块 === "partners") return 构建渠道商数据范围条件(用户, 参数);
    if (模块 === "users") return 构建账号数据范围条件(用户, 参数);
    if (模块 === "approvals") return 构建审核数据范围条件(用户, 参数);
    if (模块 === "notifications") {
      参数.push(用户.userId);
      return `n.recipient_user_id = $${参数.length}::uuid`;
    }
    const alias = 数据范围表别名(模块);
    if (!alias) return "true";
    if (用户.roleCode === "superadmin" || 用户.dataScopeCode === "all") return "true";

    if (用户.roleCode === "partner_admin" || 用户.dataScopeCode === "partner") {
      if (!用户.partnerIds.length) return "false";
      参数.push(用户.partnerIds);
      const 本渠道参数 = 参数.length;
      if (模块 !== "orders") return `${alias}.partner_id = ANY($${本渠道参数}::uuid[])`;
      参数.push(用户.partnerIds);
      const 一级渠道参数 = 参数.length;
      return `(
        ${alias}.partner_id = ANY($${本渠道参数}::uuid[])
        OR (
          -- 一级渠道商对直属二级渠道订单承担持续管理责任：一级确认后，
          -- 订单仍需在区管、超管和履约环节保持可见，不能在一级确认后立即消失。
          ${alias}.status_code IN (
            'pending_primary_confirm', 'primary_confirmed', 'primary_rejected',
            'pending_superadmin_confirm', 'returned_to_primary', 'returned_to_secondary',
            'returned_to_region', 'revision_requested', 'confirmed', 'rejected',
            'cancelled', 'replaced', 'processing', 'shipped', 'completed'
          )
          AND (
            ${alias}.extra_json->>'parentPartnerUuid' = ANY($${一级渠道参数}::text[])
            OR (
              NULLIF(${alias}.extra_json->>'parentPartnerUuid', '') IS NULL
              AND EXISTS (
                SELECT 1
                FROM channel.partner_relations primary_relation
                WHERE primary_relation.child_partner_id = ${alias}.partner_id
                  AND primary_relation.parent_partner_id = ANY($${一级渠道参数}::uuid[])
                  AND primary_relation.relation_code = 'primary_secondary'
                  AND primary_relation.ended_at IS NULL
              )
            )
          )
        )
      )`;
    }

    if (用户.roleCode === "staff" || 用户.dataScopeCode === "self") {
      参数.push(用户.userId);
      return `${alias}.owner_user_id = $${参数.length}::uuid`;
    }

    if (用户.roleCode === "region_manager" || 用户.dataScopeCode === "region") {
      if (用户.regionId) {
        if (模块 === "quotes" || 模块 === "orders") {
          return 构建渠道区域关联条件(模块, 用户, 参数);
        }
        参数.push(用户.regionId);
        return `${alias}.region_id = $${参数.length}::uuid`;
      }
      if (用户.regionName) {
        if (模块 === "quotes" || 模块 === "orders") {
          return 构建渠道区域关联条件(模块, 用户, 参数);
        }
        参数.push("%" + 用户.regionName + "%");
        return `${alias}.extra_json->>'region' ILIKE $${参数.length}`;
      }
      return "false";
    }

    if (用户.roleCode === "admin") return "true";
    return "false";
  }

  public async 读取概览(用户?: 当前业务用户 | null): Promise<阶段9概览> {
    const 统计模块 = [
      ["渠道商", "partners", "正式渠道主档"],
      ["客户报备", "registrations", "正式客户报备"],
      ["商机", "opportunities", "正式商机"],
      ["报价单", "quotes", "正式报价"],
      ["订单", "orders", "正式订单"],
      ["产品", "products", "正式产品功能"],
    ] as const;
    const [统计结果, 待办结果, ...最近结果] = await Promise.all([
      Promise.all(
        统计模块.map(([标题, 模块, 说明]) =>
          this.查询列表(模块, { page: 1, pageSize: 1 }, 用户).then((结果) => ({
            标题,
            数量: 结果.分页.总数,
            说明,
          })),
        ),
      ),
      this.查询列表("registrations", { status: "pending", page: 1, pageSize: 8 }, 用户),
      ...(["registrations", "opportunities", "quotes", "orders"] as const).map((模块) =>
        this.查询列表(模块, { page: 1, pageSize: 8 }, 用户),
      ),
    ]);
    const 最近业务 = 最近结果
      .flatMap((结果) => 结果.数据)
      .sort((左, 右) => 右.创建时间.localeCompare(左.创建时间))
      .slice(0, 8);
    const 迁移状态 = await this.查询迁移状态();
    return { 统计: 统计结果, 待办: 待办结果.数据, 最近业务, 迁移状态 };
  }

  public async 查询列表(
    模块: 阶段9模块,
    查询: 阶段9查询参数,
    用户?: 当前业务用户 | null,
  ): Promise<阶段9列表结果> {
    const 上下文 = await this.解析当前用户上下文(用户 || null);
    if (模块 === "opportunities" && 查询.返回商机联动 === true && !上下文) {
      throw new 应用错误("V3_OPEN_API_USER_REQUIRED", "开放接口绑定用户不可用。", 403);
    }
    const 条件: string[] = ["true"];
    const 参数: unknown[] = [];
    if (查询.keyword) {
      const 业务编号关键词 = 识别业务编号(查询.keyword);
      参数.push(业务编号关键词 ? 查询.keyword : "%" + 查询.keyword + "%");
      const 关键词条件 = 业务编号关键词
        ? [
            // 业务编号必须精确匹配，避免订单号 68 把 680、681 或正文中提及该编号的无关审计带出来。
            `"编号" = $${参数.length}`,
            `"原始数据"->>'targetName' = $${参数.length}`,
          ]
        : [
            `"编号" ILIKE $${参数.length} OR "标题" ILIKE $${参数.length} OR "客户名称" ILIKE $${参数.length} OR "渠道名称" ILIKE $${参数.length}${模块 === "orders" ? ` OR "原始数据"->>'preRegionOrderNo' ILIKE $${参数.length}` : ""}${模块 === "audit" ? ` OR "原始数据"->>'targetName' ILIKE $${参数.length}` : ""}${模块 === "approvals" ? ` OR COALESCE("原始数据"->>'approvalHistory', '') ILIKE $${参数.length}` : ""}`,
          ];
      if (模块 === "audit") {
        // 审计记录保存的是目标主键，历史业务还可能保存 V2 来源号。
        // 业务编号精确检索只允许命中目标对象本身，不能再匹配整段 JSON 正文。
        // 只有识别为正式业务编号时才反查业务表；普通关键词直接在审计快照内检索，
        // 避免每次审计搜索都对客户、商机、报价和订单全表执行多段 ILIKE。
        const 审计目标编号 = 业务编号关键词
          ? await 解析审计业务目标编号(this.pool, 查询.keyword)
          : [];
        if (审计目标编号.length > 0) {
          参数.push(审计目标编号);
          关键词条件.push(
            `("原始数据"->>'targetId' = ANY($${参数.length}::text[]) OR "原始数据"->>'businessTargetId' = ANY($${参数.length}::text[]))`,
          );
        }
        if (!业务编号关键词) {
          // 名称、动作编码等普通关键词仍允许检索变更前后值。
          关键词条件.push(
            `("原始数据")::text ILIKE $${参数.length - (审计目标编号.length > 0 ? 1 : 0)}`,
          );
        }
      }
      条件.push(`(${关键词条件.join(" OR ")})`);
    }
    if (查询.status) {
      参数.push(查询.status);
      条件.push(`"状态" = $${参数.length}`);
    }
    if (模块 === "approvals" && 查询.type) {
      参数.push(查询.type);
      条件.push(`"原始数据"->>'targetType' = $${参数.length}`);
    }
    if (查询.level) {
      参数.push(查询.level.toLowerCase());
      // 渠道主档的正式分销层级保存为 partnerLevel，历史迁移数据才使用 level/级别/等级。
      // 这里仅对渠道模块优先读取正式字段，避免区域、等级和关键词组合筛选漏掉真实渠道。
      const 等级字段 =
        模块 === "partners"
          ? `COALESCE(
              NULLIF(NULLIF(LOWER("原始数据"->>'partnerLevel'), ''), 'none'),
              NULLIF(LOWER("原始数据"->>'level'), ''),
              NULLIF(LOWER("原始数据"->>'级别'), ''),
              NULLIF(LOWER("原始数据"->>'等级'), ''),
              ''
            )`
          : `COALESCE("原始数据"->>'level', "原始数据"->>'级别', "原始数据"->>'等级', '')`;
      条件.push(`LOWER(${等级字段}) = $${参数.length}`);
    }
    if (查询.region) {
      参数.push("%" + 查询.region + "%");
      条件.push(`("区域" ILIKE $${参数.length} OR "原始数据"->>'region' ILIKE $${参数.length})`);
    }
    if (查询.from) {
      参数.push(查询.from);
      条件.push(`substring(("更新时间")::text FROM 1 FOR 10) >= $${参数.length}`);
    }
    if (查询.to) {
      参数.push(查询.to);
      条件.push(`substring(("更新时间")::text FROM 1 FOR 10) <= $${参数.length}`);
    }
    if (模块 === "opportunities" && 查询.updatedAfter) {
      参数.push(查询.updatedAfter);
      条件.push(`"更新时间" >= $${参数.length}::timestamptz`);
    }
    if (模块 === "opportunities" && 查询.updatedBefore) {
      参数.push(查询.updatedBefore);
      条件.push(`"更新时间" < $${参数.length}::timestamptz`);
    }
    if (查询.partnerId) {
      参数.push(查询.partnerId);
      条件.push(
        `("原始数据"->>'partnerUuid' = $${参数.length} OR "原始数据"->>'partnerId' = $${参数.length} OR "原始数据"->>'assignedPartnerId' = $${参数.length})`,
      );
    }
    const 兼容用户过滤 = 读取兼容用户过滤值(模块, 查询, 上下文);
    if (兼容用户过滤) {
      参数.push(兼容用户过滤);
      条件.push(
        `("原始数据"->>'ownerUserUuid' = $${参数.length} OR "原始数据"->>'assignedStaffId' = $${参数.length} OR "原始数据"->>'assignedStaffUserId' = $${参数.length})`,
      );
    }
    if (模块 === "products" && 查询.productType) {
      参数.push(产品类型名称(查询.productType));
      条件.push(`"类型" = $${参数.length}`);
    }
    if (模块 === "audit" && 查询.module) {
      const 分类条件 = 构建审计分类条件(查询.module, 参数);
      if (分类条件) 条件.push(分类条件);
    }
    const where = 条件.join(" AND ");
    const baseSql = this.模块查询SQL(
      模块,
      this.构建数据范围条件(模块, 上下文, 参数),
      查询.返回商机联动 === true,
    );
    const 列表 = await this.查询通用列表(`SELECT * FROM (${baseSql}) s WHERE ${where}`, 参数, 查询);
    if (模块 === "quotes") {
      return {
        ...列表,
        数据: 列表.数据.map((记录) => 转换报价公开记录(记录, 上下文)),
      };
    }
    if (模块 === "orders") {
      return {
        ...列表,
        数据: 列表.数据.map((记录) => 转换订单公开记录(记录, 上下文)),
      };
    }
    if (模块 !== "partners" || 列表.数据.length === 0) return 列表;

    // 渠道账号查看直属上下级时只开放基础关系；经营摘要仅对自身渠道返回，
    // 防止“列表能看到上下级”顺带扩大上下级经营数据的可见范围。
    const 渠道账号 =
      上下文?.roleCode === "partner_admin" ||
      上下文?.roleCode === "staff" ||
      上下文?.dataScopeCode === "partner" ||
      上下文?.dataScopeCode === "self";
    const 自身渠道编号 = new Set(上下文?.partnerIds || []);
    const 可统计渠道 = 渠道账号 ? 列表.数据.filter((记录) => 自身渠道编号.has(记录.id)) : 列表.数据;
    const 带摘要渠道 = await this.附加渠道经营摘要(可统计渠道);
    const 摘要映射 = new Map(带摘要渠道.map((记录) => [记录.id, 记录.原始数据?.经营摘要]));
    return {
      ...列表,
      数据: 列表.数据.map((记录) => {
        const 是自身渠道 = 自身渠道编号.has(记录.id);
        const 原始数据 = {
          ...(记录.原始数据 || {}),
          isSelf: 是自身渠道,
        } as Record<string, unknown>;
        const 经营摘要 = 摘要映射.get(记录.id);
        if (经营摘要) 原始数据.经营摘要 = 经营摘要;
        else delete 原始数据.经营摘要;
        return { ...记录, 原始数据 };
      }),
    };
  }

  public async 读取区域经营总览(用户?: 当前业务用户 | null, 月份?: string): Promise<区域经营总览> {
    const 上下文 = await this.读取当前用户上下文(用户 || null);
    if (!上下文) {
      throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再查看经营总揽。", 401);
    }
    return 读取PostgreSQL区域经营总览(this.pool, 上下文, 月份);
  }

  public async 记录审计检索(
    用户: 当前业务用户 | null,
    查询: 阶段9查询参数,
    结果总数: number,
  ): Promise<void> {
    const 检索条件 = {
      keyword: 查询.keyword || "",
      module: 查询.module || "",
      from: 查询.from || "",
      to: 查询.to || "",
    };
    await 写入审计日志(this.pool, {
      用户,
      模块: "audit",
      动作: "audit.searched",
      对象类型: "audit_log",
      对象编号: 用户?.requestId || `audit-search-${Date.now()}`,
      对象名称: "操作审计检索",
      结果: "success",
      说明: `检索操作审计：${[检索条件.keyword && `关键词=${检索条件.keyword}`, 检索条件.module && `分类=${检索条件.module}`, 检索条件.from && `起始=${检索条件.from}`, 检索条件.to && `结束=${检索条件.to}`].filter(Boolean).join("；") || "全部记录"}`,
      变更后: { ...检索条件, resultCount: 结果总数 },
    });
  }

  /** 为当前页渠道一次性附加经营摘要，避免前端按渠道逐个发起四类业务统计请求。 */
  private async 附加渠道经营摘要(渠道列表: 阶段9记录[]): Promise<阶段9记录[]> {
    const 摘要映射 = await this.批量读取渠道经营摘要(渠道列表.map((项) => 项.id));
    return 渠道列表.map((项) => ({
      ...项,
      原始数据: {
        ...项.原始数据,
        经营摘要:
          摘要映射.get(项.id) ||
          构建渠道经营摘要({
            客户数: 0,
            商机数: 0,
            报价单数: 0,
            订单数: 0,
            商机金额: 0,
            订单金额: 0,
          }),
      },
    }));
  }

  /**
   * 从正式业务表批量汇总渠道经营数据。
   * 有效口径：客户报备只计待审、已通过和已转商机；商机排除未审批通过、输单、取消、驳回和归档记录。
   */
  private async 批量读取渠道经营摘要(渠道UUID列表: string[]): Promise<Map<string, 渠道经营摘要>> {
    const 编号列表 = [...new Set(渠道UUID列表.filter(Boolean))];
    if (编号列表.length === 0) return new Map();
    const result = await this.pool.query<{
      渠道编号: string;
      客户数: string;
      商机数: string;
      报价单数: string;
      订单数: string;
      商机金额: string;
      订单金额: string;
      当年成交订单数: string;
      当年成交金额: string;
      去年成交订单数: string;
    }>(
      `
      WITH 目标渠道 AS (
        SELECT unnest($1::uuid[]) AS partner_id
      ),
      客户统计 AS (
        SELECT r.partner_id, COUNT(DISTINCT r.customer_id)::text AS 客户数
        FROM crm.registrations r
        WHERE r.partner_id = ANY($1::uuid[])
          AND r.status_code IN ('pending', 'approved', 'converted')
          AND r.deleted_at IS NULL
        GROUP BY r.partner_id
      ),
      商机统计 AS (
        SELECT o.partner_id,
               COUNT(*)::text AS 商机数,
               COALESCE(SUM(o.expected_amount), 0)::text AS 商机金额
        FROM crm.opportunities o
        WHERE o.partner_id = ANY($1::uuid[])
          AND o.deleted_at IS NULL
          AND ${有效商机条件("o")}
        GROUP BY o.partner_id
      ),
      报价统计 AS (
        SELECT q.partner_id, COUNT(*)::text AS 报价单数
        FROM crm.quotes q
        WHERE q.partner_id = ANY($1::uuid[])
          AND q.status_code NOT IN ('draft', 'cancelled', 'rejected', 'replaced', 'archived')
        GROUP BY q.partner_id
      ),
      订单统计 AS (
        SELECT o.partner_id,
               COUNT(*)::text AS 订单数,
               COALESCE(SUM(o.total_amount), 0)::text AS 订单金额
        FROM crm.orders o
        WHERE o.partner_id = ANY($1::uuid[])
          AND o.deleted_at IS NULL
          AND o.status_code NOT IN (
            'cancelled', 'rejected', 'primary_rejected', 'replaced', 'archived'
          )
        GROUP BY o.partner_id
      ),
      成交订单统计 AS (
        SELECT o.partner_id,
               COUNT(*) FILTER (
                 WHERE EXTRACT(YEAR FROM o.created_at AT TIME ZONE 'Asia/Shanghai')
                   = EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Shanghai')
               )::text AS 当年成交订单数,
               COALESCE(SUM(o.total_amount) FILTER (
                 WHERE EXTRACT(YEAR FROM o.created_at AT TIME ZONE 'Asia/Shanghai')
                   = EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Shanghai')
               ), 0)::text AS 当年成交金额,
               COUNT(*) FILTER (
                 WHERE EXTRACT(YEAR FROM o.created_at AT TIME ZONE 'Asia/Shanghai')
                   = EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Shanghai') - 1
               )::text AS 去年成交订单数
        FROM crm.orders o
        WHERE o.partner_id = ANY($1::uuid[])
          AND o.deleted_at IS NULL
          AND o.status_code IN ('completed', 'confirmed', 'primary_confirmed')
        GROUP BY o.partner_id
      )
      SELECT
        c.partner_id::text AS 渠道编号,
        COALESCE(k.客户数, '0') AS 客户数,
        COALESCE(s.商机数, '0') AS 商机数,
        COALESCE(b.报价单数, '0') AS 报价单数,
        COALESCE(d.订单数, '0') AS 订单数,
        COALESCE(s.商机金额, '0') AS 商机金额,
        COALESCE(d.订单金额, '0') AS 订单金额,
        COALESCE(j.当年成交订单数, '0') AS 当年成交订单数,
        COALESCE(j.当年成交金额, '0') AS 当年成交金额,
        COALESCE(j.去年成交订单数, '0') AS 去年成交订单数
      FROM 目标渠道 c
      LEFT JOIN 客户统计 k ON k.partner_id = c.partner_id
      LEFT JOIN 商机统计 s ON s.partner_id = c.partner_id
      LEFT JOIN 报价统计 b ON b.partner_id = c.partner_id
      LEFT JOIN 订单统计 d ON d.partner_id = c.partner_id
      LEFT JOIN 成交订单统计 j ON j.partner_id = c.partner_id
      `,
      [编号列表],
    );
    return new Map(
      result.rows.map((row) => [
        row.渠道编号,
        构建渠道经营摘要({
          客户数: Number(row.客户数 || 0),
          商机数: Number(row.商机数 || 0),
          报价单数: Number(row.报价单数 || 0),
          订单数: Number(row.订单数 || 0),
          商机金额: Number(row.商机金额 || 0),
          订单金额: Number(row.订单金额 || 0),
          当年成交订单数: Number(row.当年成交订单数 || 0),
          当年成交金额: Number(row.当年成交金额 || 0),
          去年成交订单数: Number(row.去年成交订单数 || 0),
        }),
      ]),
    );
  }

  public async 标记通知已读(
    用户: 当前业务用户 | null,
    通知编号?: string,
  ): Promise<{ 更新数: number }> {
    const 上下文 = await this.解析当前用户上下文(用户);
    if (!上下文?.userId) return { 更新数: 0 };
    // 只写当前列表使用的同一个数据源，避免浏览器侧「双写已读」造成新旧表状态不一致。
    const 参数: unknown[] = [上下文.userId];
    let 范围 = "recipient_user_id = $1::uuid AND status_code = 'unread'";
    if (通知编号) {
      参数.push(通知编号);
      范围 += " AND (id::text = $2 OR v2_source_id = $2)";
    }
    const result = await this.pool.query(
      `UPDATE ops.notifications
          SET status_code = 'read',
              read_at = COALESCE(read_at, now())
        WHERE ${范围}`,
      参数,
    );
    return { 更新数: result.rowCount || 0 };
  }

  public async 查询到期提醒(用户: 当前业务用户 | null): Promise<到期提醒项[]> {
    const 上下文 = await this.解析当前用户上下文(用户);
    const 报备参数: unknown[] = [];
    const 商机参数: unknown[] = [];
    const 报备范围 = this.构建数据范围条件("registrations", 上下文, 报备参数);
    const 商机范围 = this.构建数据范围条件("opportunities", 上下文, 商机参数);
    const [报备结果, 商机结果] = await Promise.all([
      this.pool.query<{
        id: string;
        编号: string;
        标题: string;
        客户名称: string;
        到期日: string;
        剩余天数: number;
      }>(
        `
        SELECT "id", "编号", "标题", "客户名称",
          substring("原始数据"->>'expireAt' FROM 1 FOR 10) AS "到期日",
          (substring("原始数据"->>'expireAt' FROM 1 FOR 10)::date - CURRENT_DATE)::integer AS "剩余天数"
        FROM (${报备查询SQL(报备范围)}) s
        WHERE "状态" = 'approved'
          AND COALESCE("原始数据"->>'expireAt', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          AND substring("原始数据"->>'expireAt' FROM 1 FOR 10)::date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
        ORDER BY "到期日", "标题"
        `,
        报备参数,
      ),
      this.pool.query<{
        id: string;
        编号: string;
        标题: string;
        客户名称: string;
        到期日: string;
        剩余天数: number;
      }>(
        `
        SELECT "id", "编号", "标题", "客户名称",
          substring("原始数据"->>'expectedClose' FROM 1 FOR 10) AS "到期日",
          (substring("原始数据"->>'expectedClose' FROM 1 FOR 10)::date - CURRENT_DATE)::integer AS "剩余天数"
        FROM (${商机查询SQL(商机范围)}) s
        WHERE "状态" = 'active'
          AND COALESCE("原始数据"->>'expectedClose', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
          AND substring("原始数据"->>'expectedClose' FROM 1 FOR 10)::date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
        ORDER BY "到期日", "标题"
        `,
        商机参数,
      ),
    ]);
    return [
      ...报备结果.rows.map((row) => ({
        type: "registration" as const,
        targetId: row.编号 || row.id,
        targetName: row.标题,
        customer: row.客户名称,
        dueDate: row.到期日,
        daysLeft: Number(row.剩余天数),
      })),
      ...商机结果.rows.map((row) => ({
        type: "opportunity" as const,
        targetId: row.编号 || row.id,
        targetName: row.标题,
        customer: row.客户名称,
        dueDate: row.到期日,
        daysLeft: Number(row.剩余天数),
      })),
    ].sort(
      (left, right) =>
        left.daysLeft - right.daysLeft || left.targetName.localeCompare(right.targetName, "zh-CN"),
    );
  }

  public async 查询详情(
    模块: 阶段9模块,
    id: string,
    用户?: 当前业务用户 | null,
    返回商机联动 = false,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户 || null);
    if (返回商机联动 && !上下文) {
      throw new 应用错误("V3_OPEN_API_USER_REQUIRED", "开放接口绑定用户不可用。", 403);
    }
    const 审批编号条件 =
      模块 === "approvals"
        ? ` OR "原始数据"->>'approvalId' = $1 OR "原始数据"->>'targetNo' = $1`
        : "";
    const 商机历史编号条件 =
      模块 === "opportunities" && 返回商机联动 ? ` OR "历史来源编号" = $1` : "";
    const where = `"id" = $1 OR "编号" = $1${商机历史编号条件}${审批编号条件}${模块 === "orders" ? ` OR "原始数据"->>'preRegionOrderNo' = $1` : ""}`;
    const 参数: unknown[] = [id];
    const baseSql = this.模块查询SQL(模块, this.构建数据范围条件(模块, 上下文, 参数), 返回商机联动);
    const 列表 = await this.查询通用列表(`SELECT * FROM (${baseSql}) s WHERE ${where}`, 参数, {
      page: 1,
      pageSize: 1,
    });
    const 记录 = 列表.数据[0];
    if (!记录) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
    if (模块 === "quotes") return 转换报价公开记录(记录, 上下文);
    if (模块 === "orders") return 转换订单公开记录(记录, 上下文);
    return 记录;
  }

  /**
   * 订单状态写操作已经完成权限校验后，用订单编号回读最新结果。
   * 一级渠道管理员在本节点完成确认或退回后会失去该订单的常规查看范围，
   * 若继续套用列表数据范围，会出现“数据库已更新但接口返回 404”的假失败。
   * 这里只跳过数据范围过滤，仍使用当前用户上下文做角色脱敏，不向渠道用户泄露利润字段。
   */
  private async 查询订单操作结果(订单编号: string, 用户: 当前业务用户 | null): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户 || null);
    const 参数: unknown[] = [订单编号];
    const baseSql = this.模块查询SQL("orders", "true");
    const 列表 = await this.查询通用列表(
      `SELECT * FROM (${baseSql}) s WHERE "id" = $1 OR "编号" = $1 OR "原始数据"->>'preRegionOrderNo' = $1`,
      参数,
      { page: 1, pageSize: 1 },
    );
    const 记录 = 列表.数据[0];
    if (!记录) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
    return 转换订单公开记录(记录, 上下文);
  }

  public async 查询渠道经营摘要(
    渠道编号: string,
    用户?: 当前业务用户 | null,
  ): Promise<渠道经营摘要> {
    // 先走统一的渠道详情数据范围校验，再用同一个聚合口径计算，防止越权读取其他区域渠道数据。
    const 渠道 = await this.查询详情("partners", 渠道编号, 用户);
    const 摘要映射 = await this.批量读取渠道经营摘要([渠道.id]);
    return (
      摘要映射.get(渠道.id) ||
      构建渠道经营摘要({
        客户数: 0,
        商机数: 0,
        报价单数: 0,
        订单数: 0,
        商机金额: 0,
        订单金额: 0,
      })
    );
  }

  public async 生成正式报价单(id: string, 用户?: 当前业务用户 | null): Promise<正式报价单文件> {
    const 记录 = await this.查询详情("quotes", id, 用户);
    const 上下文 = await this.读取当前用户上下文(用户 || null);
    const 报价单 = 构建正式报价单数据(记录, { 隐藏明细价格: 是否渠道业务角色(上下文) });
    return {
      文件名: `报价单-${安全文件名(报价单.报价编号)}.pdf`,
      内容: 生成正式报价单PDF(报价单),
    };
  }

  public async 创建报备(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // 同一时刻只允许一个报备进入查重与建客户阶段，避免并发绕过名称/信用代码检查。
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('crm.customer.registration.duplicate.guard'))",
      );
      校验报备表单字段(输入);
      const 客户名称 = 校验客户名称(
        读取文本(输入, ["customer", "customerName", "客户名称"], "阶段9测试客户"),
      );
      const 信用代码 = 归一化统一社会信用代码(
        读取文本(输入, ["creditCode", "统一社会信用代码"], ""),
      );
      const 同时报备商机 = 读取布尔(输入, ["hasOpportunity", "同时报备商机"], false);
      校验报备商机输入(输入, 同时报备商机);
      const 冲突客户 = await 查询客户报备冲突(client, 客户名称, 信用代码);
      if (冲突客户) {
        if (this.客户重复拦截) {
          throw 构建客户重复报备错误(输入, 用户, 上下文, 客户名称, 信用代码, 冲突客户);
        }
        await 记录客户重复报备放行审计(client, 输入, 用户, 上下文, 客户名称, 信用代码, 冲突客户);
      }
      const 客户写入 = await 创建报备客户(client, 客户名称, 输入, 用户);
      const customerId = 客户写入.customerId;
      let 归属 = await 解析业务归属(client, 输入, 上下文);
      await 校验渠道可新增业务(client, [归属.partnerId]);
      const 区管销售编号 = 读取区管销售编号(输入);
      const 区管销售 = 同时报备商机
        ? await 校验区管销售账号(client, 区管销售编号, 归属.regionId)
        : null;
      if (!归属.regionId && 区管销售?.regionId) {
        归属 = { ...归属, regionId: 区管销售.regionId, regionName: 区管销售.regionName };
      }
      const 初始状态 = 规范报备初始状态(读取文本(输入, ["status", "状态"], "pending"), 上下文);
      const now = new Date().toISOString();
      const protectDays = 读取报备保护天数(输入);
      const expireAt = 初始状态 === "approved" ? 计算报备保护到期日(now, protectDays) : "";
      const 提报账号 = 读取提报账号(
        await 查询业务负责人账号(client, 归属.ownerUserId),
        上下文?.username,
        用户?.username,
      );
      const 报备编号 = await 生成业务编号(client, "registration", 提报账号);
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO crm.registrations (
          registration_no, customer_id, partner_id, owner_user_id, region_id,
          status_code, submitted_at, approved_at, created_at, updated_at, extra_json
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, now(), CASE WHEN $6 = 'approved' THEN now() ELSE NULL END, now(), now(), $7::jsonb
        )
        RETURNING id
        `,
        [
          报备编号,
          customerId,
          归属.partnerId,
          归属.ownerUserId,
          归属.regionId,
          初始状态,
          JSON.stringify({
            ...输入,
            customer: 客户名称,
            customerName: 客户名称,
            partnerId: 归属.partnerId || "",
            assignedPartnerId: 归属.partnerId || "",
            partnerName: 归属.partnerName,
            assignedPartnerName: 归属.partnerName,
            assignedRegionManagerUserId: 区管销售?.userId || "",
            assignedRegionManagerName: 区管销售?.displayName || "",
            ownerUserId: 归属.ownerUserId || "",
            assignedStaffId: 归属.ownerUserId || "",
            assignedStaffName: 归属.ownerUserName,
            region: 归属.regionName || 读取文本(输入, ["region", "区域"], ""),
            submittedByUsername: 提报账号,
            status: 初始状态,
            createdByName: 用户?.displayName || "阶段9测试账号",
            approvedBy:
              初始状态 === "approved"
                ? 读取文本(输入, ["approvedBy"], 用户?.displayName || "阶段9测试账号")
                : 读取文本(输入, ["approvedBy"], ""),
            approvedAt:
              初始状态 === "approved"
                ? 读取文本(输入, ["approvedAt"], now)
                : 读取文本(输入, ["approvedAt"], ""),
            protectDays,
            expireAt,
            createdAt: now,
            updatedAt: now,
          }),
        ],
      );
      const id = 读取返回编号(result.rows[0]);
      if (初始状态 === "approved") {
        await 写入报备Webhook事件(client, {
          registrationId: id,
          user: 用户,
          changeReason: "客户报备创建并直接通过",
        });
      }
      if (初始状态 === "approved") {
        await 自动创建报备商机(client, {
          报备编号: id,
          客户编号: customerId,
          客户名称,
          渠道编号: 归属.partnerId,
          负责人编号: 归属.ownerUserId,
          区域编号: 归属.regionId,
          报备数据: 输入,
          用户,
        });
      }
      await 写入报备审批待办(client, {
        报备编号: id,
        状态: 初始状态,
        申请人编号: 归属.ownerUserId,
        渠道编号: 归属.partnerId,
        客户名称,
        输入,
        用户,
      });
      await 写入审计日志(client, {
        用户,
        模块: "registration",
        动作: "create",
        对象类型: "registration",
        对象编号: id,
        对象名称: 报备编号,
        结果: "success",
        说明: `新建客户报备「${报备编号}」，客户：${客户名称}，初始状态「${状态中文[初始状态] || 初始状态}」。`,
        变更后: {
          registrationNo: 报备编号,
          customerName: 客户名称,
          partnerName: 归属.partnerName,
          region: 归属.regionName,
          status: 初始状态,
        },
      });
      await client.query("COMMIT");
      return this.查询详情("registrations", id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      await 尝试写入客户重复报备审计(this.pool, error, 用户, 上下文);
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新订单质保(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    const 当前角色 = 上下文?.roleCode || 用户?.roleCode || "";
    if (!["superadmin", "admin", "region_manager"].includes(当前角色)) {
      throw new 应用错误(
        "V3_ORDER_WARRANTY_PERMISSION_DENIED",
        "只有区管或超级管理员可以维护订单质保。",
        403,
      );
    }
    const 质保起始日 = 归一化可选日期(
      读取文本(输入, ["warrantyStartDate", "warrantyStart", "质保起始日"], ""),
      "质保起始日",
    );
    const 质保到期日 = 归一化可选日期(
      读取文本(输入, ["warrantyEndDate", "warrantyEnd", "质保到期日"], ""),
      "质保到期日",
    );
    const 维保起始日 = 归一化可选日期(
      读取文本(输入, ["maintenanceStartDate", "maintenanceStart", "维保起始日"], ""),
      "维保起始日",
    );
    const 维保到期日 = 归一化可选日期(
      读取文本(输入, ["maintenanceEndDate", "maintenanceEnd", "维保到期日"], ""),
      "维保到期日",
    );
    校验订单质保日期(质保起始日, 质保到期日, 维保起始日, 维保到期日);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        id: string;
        order_no: string | null;
        status_code: string;
        warranty_start_date: string | null;
        warranty_end_date: string | null;
        maintenance_start_date: string | null;
        maintenance_end_date: string | null;
        warranty_manual_override: boolean;
      }>(
        `
        SELECT id::text AS id, order_no, status_code,
          warranty_start_date::text AS warranty_start_date,
          warranty_end_date::text AS warranty_end_date,
          maintenance_start_date::text AS maintenance_start_date,
          maintenance_end_date::text AS maintenance_end_date,
          warranty_manual_override
        FROM crm.orders
        WHERE (id::text = $1 OR order_no = $1 OR pre_region_order_no = $1)
          AND deleted_at IS NULL
        LIMIT 1
        FOR UPDATE
        `,
        [id],
      );
      const 订单 = 当前.rows[0];
      if (!订单) throw new 应用错误("V3_STAGE9_NOT_FOUND", "订单不存在。", 404);
      if (当前角色 !== "superadmin") {
        await 校验订单所属区域区管(client, 订单.id, 上下文);
      }
      if (订单.status_code === "cancelled") {
        throw new 应用错误("V3_ORDER_WARRANTY_CANCELLED", "已取消订单不参与质保维护。", 409);
      }
      const 操作人编号 = await 查询操作人编号(client, 用户);
      await client.query(
        `
        UPDATE crm.orders
        SET warranty_start_date = $2::date,
            warranty_end_date = $3::date,
            maintenance_start_date = $4::date,
            maintenance_end_date = $5::date,
            warranty_manual_override = true,
            warranty_updated_by_user_id = $6::uuid,
            warranty_updated_at = now(),
            updated_at = now(),
            row_version = row_version + 1,
            extra_json = extra_json || $7::jsonb
        WHERE id = $1::uuid
        `,
        [
          订单.id,
          质保起始日 || null,
          质保到期日 || null,
          维保起始日 || null,
          维保到期日 || null,
          操作人编号,
          JSON.stringify({
            warrantyStartDate: 质保起始日,
            warrantyEndDate: 质保到期日,
            maintenanceStartDate: 维保起始日,
            maintenanceEndDate: 维保到期日,
            warrantyManualOverride: true,
            warrantyUpdatedByName: 上下文?.displayName || 用户?.displayName || "系统",
            warrantyUpdatedAt: new Date().toISOString(),
          }),
        ],
      );
      await 写入审计日志(client, {
        用户,
        操作者编号: 操作人编号 || undefined,
        模块: "orders",
        动作: "update_warranty",
        对象类型: "order",
        对象编号: 订单.id,
        对象名称: 订单.order_no || 订单.id,
        结果: "success",
        说明: `手工维护订单「${订单.order_no || 订单.id}」的质保与维保日期。`,
        变更前: {
          warrantyStartDate: 订单.warranty_start_date,
          warrantyEndDate: 订单.warranty_end_date,
          maintenanceStartDate: 订单.maintenance_start_date,
          maintenanceEndDate: 订单.maintenance_end_date,
          warrantyManualOverride: 订单.warranty_manual_override,
        },
        变更后: {
          warrantyStartDate: 质保起始日,
          warrantyEndDate: 质保到期日,
          maintenanceStartDate: 维保起始日,
          maintenanceEndDate: 维保到期日,
          warrantyManualOverride: true,
        },
      });
      await client.query("COMMIT");
      return this.查询详情("orders", 订单.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 查询客户查重周报(用户: 当前业务用户 | null): Promise<客户查重周报> {
    const 上下文 = await this.解析当前用户上下文(用户);
    if (!上下文 || 上下文.roleCode !== "superadmin") {
      throw new 应用错误(
        "V3_AUDIT_CUSTOMER_DUPLICATE_FORBIDDEN",
        "只有超级管理员可以查看客户查重冲突汇总。",
        403,
      );
    }
    const 汇总 = await this.pool.query<{
      周期开始: Date;
      统计截止: Date;
      冲突次数: string;
      涉及客户数: string;
      提交人数: string;
    }>(
      `
      SELECT
        date_trunc('week', now()) AS "周期开始",
        now() AS "统计截止",
        count(*)::text AS "冲突次数",
        count(DISTINCT COALESCE(after_json->>'customerName', target_name, ''))::text AS "涉及客户数",
        count(DISTINCT COALESCE(actor_user_id::text, actor_username, ''))::text AS "提交人数"
      FROM audit.audit_logs
      WHERE module_code = 'registration'
        AND action_code = 'customer_duplicate_conflict'
        AND created_at >= date_trunc('week', now())
      `,
    );
    const 明细 = await this.pool.query<{
      id: string;
      发生时间: Date;
      客户名称: string | null;
      统一社会信用代码: string | null;
      冲突客户名称: string | null;
      冲突字段: string[] | null;
      提交人: string | null;
      提交账号: string | null;
      渠道名称: string | null;
      区域: string | null;
      联系人: string | null;
      联系电话: string | null;
      所属行业: string | null;
      企业规模: string | null;
      客户来源: string | null;
      注册地址: string | null;
      项目名称: string | null;
      预计端点范围: string | null;
      保护期天数: number | string | null;
      项目备注: string | null;
    }>(
      `
      SELECT
        id::text AS "id",
        created_at AS "发生时间",
        COALESCE(after_json->>'customerName', target_name, '') AS "客户名称",
        COALESCE(after_json->>'creditCode', '') AS "统一社会信用代码",
        COALESCE(before_json->>'conflictCustomerName', target_name, '') AS "冲突客户名称",
        ARRAY(
          SELECT jsonb_array_elements_text(COALESCE(before_json->'conflictFields', '[]'::jsonb))
        ) AS "冲突字段",
        COALESCE(actor_name, actor_username, '') AS "提交人",
        COALESCE(actor_username, '') AS "提交账号",
        COALESCE(after_json->>'partnerName', '') AS "渠道名称",
        COALESCE(after_json->>'region', '') AS "区域",
        COALESCE(after_json->>'contact', '') AS "联系人",
        COALESCE(after_json->>'phone', '') AS "联系电话",
        COALESCE(after_json->>'industry', '') AS "所属行业",
        COALESCE(after_json->>'enterpriseScale', '') AS "企业规模",
        COALESCE(after_json->>'source', '') AS "客户来源",
        COALESCE(after_json->>'address', '') AS "注册地址",
        COALESCE(after_json->>'projectName', '') AS "项目名称",
        COALESCE(after_json->>'endpointRange', '') AS "预计端点范围",
        NULLIF(after_json->>'protectDays', '')::integer AS "保护期天数",
        COALESCE(after_json->>'projectNotes', '') AS "项目备注"
      FROM audit.audit_logs
      WHERE module_code = 'registration'
        AND action_code = 'customer_duplicate_conflict'
        AND created_at >= date_trunc('week', now())
      ORDER BY created_at DESC, id DESC
      LIMIT 500
      `,
    );
    const 统计 = 汇总.rows[0];
    return {
      周期开始: 统计?.周期开始?.toISOString() || new Date().toISOString(),
      统计截止: 统计?.统计截止?.toISOString() || new Date().toISOString(),
      冲突次数: Number(统计?.冲突次数 || 0),
      涉及客户数: Number(统计?.涉及客户数 || 0),
      提交人数: Number(统计?.提交人数 || 0),
      明细: 明细.rows.map((row) => ({
        id: row.id,
        发生时间: row.发生时间.toISOString(),
        客户名称: row.客户名称 || "",
        统一社会信用代码: row.统一社会信用代码 || "",
        冲突客户名称: row.冲突客户名称 || "",
        冲突字段: row.冲突字段 || [],
        提交人: row.提交人 || "",
        提交账号: row.提交账号 || "",
        渠道名称: row.渠道名称 || "",
        区域: row.区域 || "",
        联系人: row.联系人 || "",
        联系电话: row.联系电话 || "",
        所属行业: row.所属行业 || "",
        企业规模: row.企业规模 || "",
        客户来源: row.客户来源 || "",
        注册地址: row.注册地址 || "",
        项目名称: row.项目名称 || "",
        预计端点范围: row.预计端点范围 || "",
        保护期天数: row.保护期天数 === null ? null : Number(row.保护期天数),
        项目备注: row.项目备注 || "",
      })),
    };
  }

  public async 更新报备状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    await this.查询详情("registrations", id, 用户);
    const 上下文 = await this.解析当前用户上下文(用户);
    const 状态 = 规范报备状态(读取文本(输入, ["status", "状态"], "approved"));
    const 审核原因 = 校验审批驳回原因(状态, 读取文本(输入, ["reason", "remark", "审核意见"], ""));
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        status_code: string;
        customer_id: string;
        customer_name: string;
        registration_no: string | null;
        partner_id: string | null;
        owner_user_id: string | null;
        approved_at: Date | null;
        extra_json: Record<string, unknown>;
      }>(
        `
        SELECT r.status_code, r.customer_id::text AS customer_id, c.customer_name,
          r.registration_no, r.partner_id::text AS partner_id,
          r.owner_user_id::text AS owner_user_id, r.approved_at, r.extra_json
        FROM crm.registrations r
        JOIN crm.customers c ON c.id = r.customer_id
        WHERE r.id::text = $1 OR r.v2_source_id = $1 OR r.registration_no = $1
        LIMIT 1
        FOR UPDATE OF r
        `,
        [id],
      );
      const 当前报备 = 当前.rows[0];
      if (!当前报备) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      const 允许流转: Record<string, string[]> = {
        draft: ["pending"],
        pending: ["approved", "rejected"],
        rejected: ["pending"],
        approved: ["converted"],
        converted: [],
        cancelled: [],
      };
      if (!(允许流转[当前报备.status_code] || []).includes(状态)) {
        throw new 应用错误(
          "V3_REGISTRATION_STATUS_INVALID",
          "当前客户报备状态不能执行该操作，请刷新后重试。",
          409,
        );
      }
      // 静态账号会话可能只存在于可信登录配置中，此时上下文为空，但角色仍由服务端会话给出。
      const 当前角色 = 上下文?.roleCode || 用户?.roleCode || "";
      const 是内部审核角色 = ["superadmin", "admin", "region_manager"].includes(当前角色);
      if (["approved", "rejected"].includes(状态) && !是内部审核角色) {
        throw new 应用错误(
          "V3_REGISTRATION_REVIEW_FORBIDDEN",
          "只有内部管理员或区域管理员可以审核客户报备。",
          403,
        );
      }
      if (状态 === "pending" && 当前报备.status_code === "rejected") {
        const 是渠道角色 = ["partner_admin", "staff"].includes(当前角色);
        const 是本人提交 =
          Boolean(上下文?.userId) &&
          (当前报备.owner_user_id === 上下文?.userId ||
            读取文本(当前报备.extra_json, ["submittedByUserId"]) === 上下文?.userId);
        const 是本渠道 =
          Boolean(当前报备.partner_id) &&
          Boolean(上下文?.partnerIds.includes(当前报备.partner_id || ""));
        if (!是内部审核角色 && !(是渠道角色 && (是本人提交 || 是本渠道))) {
          throw new 应用错误(
            "V3_REGISTRATION_RESUBMIT_FORBIDDEN",
            "只有原报备渠道或提交人可以重新提交。",
            403,
          );
        }
      }
      const 审核时间 = new Date().toISOString();
      const 审核人名 = 上下文?.displayName || 用户?.displayName || 用户?.username || "系统";
      const 审核人编号 = 上下文?.userId || 用户?.userId || "";
      const 确认区管编号 =
        当前角色 === "region_manager"
          ? 审核人编号
          : 读取文本(当前报备.extra_json, ["assignedRegionManagerUserId", "区管销售"], "");
      const result = await client.query<{
        id: string;
        registration_no: string | null;
        customer_id: string;
        partner_id: string | null;
        owner_user_id: string | null;
      }>(
        `
        UPDATE crm.registrations
        SET
          status_code = $2,
          approved_at = CASE WHEN $2 = 'approved' THEN COALESCE(approved_at, now()) ELSE approved_at END,
          updated_at = now(),
          row_version = row_version + 1,
          extra_json = extra_json || $3::jsonb
        WHERE id::text = $1 OR v2_source_id = $1 OR registration_no = $1
        RETURNING id::text AS id, registration_no, customer_id::text AS customer_id,
          partner_id::text AS partner_id, owner_user_id::text AS owner_user_id
        `,
        [
          id,
          状态,
          JSON.stringify({
            status: 状态,
            reviewRemark: 审核原因,
            updatedByName: 审核人名,
            reviewedByName: 审核人名,
            reviewedById: 审核人编号,
            reviewedAt: 审核时间,
            ...(状态 === "approved"
              ? {
                  approvedBy: 审核人名,
                  approvedById: 审核人编号,
                  approvedAt: 审核时间,
                  protectDays: 读取报备保护天数(当前报备.extra_json),
                  expireAt: 计算报备保护到期日(
                    当前报备.approved_at?.toISOString() || new Date().toISOString(),
                    读取报备保护天数(当前报备.extra_json),
                  ),
                }
              : {}),
          }),
        ],
      );
      const 报备 = result.rows[0];
      if (!报备) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      let 自动商机编号: string | null = null;
      if (状态 === "approved" && 状态 !== 当前报备.status_code) {
        自动商机编号 = await 自动创建报备商机(client, {
          报备编号: 报备.id,
          客户编号: 报备.customer_id,
          渠道编号: 报备.partner_id,
          负责人编号: 报备.owner_user_id,
          用户,
        });
        await 确保客户内部Crm同步记录(client, {
          customerId: 报备.customer_id,
          sourceNo: 报备.registration_no,
          sourceName: 当前报备.customer_name,
          regionManagerUserId: 确认区管编号 || null,
        });
        if (自动商机编号) {
          const 自动商机区管编号 =
            读取文本(当前报备.extra_json, ["assignedRegionManagerUserId", "区管销售"], "") ||
            确认区管编号;
          const 自动商机记录 = await client.query<{ opportunity_no: string | null }>(
            `
            UPDATE crm.opportunities
            SET approval_status_code = 'approved',
                approval_submitted_at = COALESCE(approval_submitted_at, now()),
                approval_completed_at = now(),
                approval_approved_by_user_id = $2::uuid,
                updated_at = now(),
                row_version = row_version + 1
            WHERE id = $1::uuid
            RETURNING opportunity_no
            `,
            [自动商机编号, 自动商机区管编号 || null],
          );
          await 写入商机内部Crm同步记录(client, {
            opportunityId: 自动商机编号,
            customerId: 报备.customer_id,
            sourceNo: 自动商机记录.rows[0]?.opportunity_no || null,
            sourceName:
              读取文本(当前报备.extra_json, ["projectName", "opportunityName", "项目名称"], "") ||
              当前报备.customer_name + "商机",
            regionManagerUserId: 自动商机区管编号 || null,
          });
        }
      }
      await 同步报备审批状态(client, {
        报备编号: 报备.id,
        状态,
        原因: 审核原因,
        用户,
      });
      if (状态 !== 当前报备.status_code) {
        const 报备编号文本 = 报备.registration_no || 报备.id;
        await 写入审计日志(client, {
          用户,
          模块: "registration",
          动作: "change_status",
          对象类型: "registration",
          对象编号: 报备.id,
          对象名称: 报备编号文本,
          结果: "success",
          说明: `变更状态客户报备「${报备编号文本}」：状态由「${状态中文[当前报备.status_code] || 当前报备.status_code}」变更为「${状态中文[状态] || 状态}」${审核原因 ? `，原因：${审核原因}` : ""}。`,
          变更前: { status: 当前报备.status_code },
          变更后: { status: 状态, reason: 审核原因 },
        });
      }
      if (状态 !== 当前报备.status_code && (状态 === "approved" || 状态 === "rejected")) {
        await 写入报备发件箱事件(
          client,
          报备.id,
          `crm.registration.${状态}`,
          {
            fromStatus: 当前报备.status_code,
            toStatus: 状态,
            ownerUserId: 报备.owner_user_id || "",
            partnerId: 报备.partner_id || "",
          },
          用户,
          审核原因,
        );
      }
      await client.query("COMMIT");
      return this.查询详情("registrations", 报备.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 审核移动端报备状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户,
  ): Promise<阶段9记录> {
    校验移动端审核管理员(用户);
    return this.更新报备状态(id, 输入, 用户);
  }

  public async 执行移动端幂等<T>(参数: 移动端幂等参数, 操作: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 新记录 = await client.query<{ id: string }>(
        `
        INSERT INTO ops.idempotency_keys (
          scope_code, idem_key, request_hash, status_code, expires_at
        )
        VALUES ($1, $2, $3, 'processing', now() + interval '24 hours')
        ON CONFLICT (scope_code, idem_key) DO NOTHING
        RETURNING id::text AS id
        `,
        [参数.作用域, 参数.幂等键, 参数.请求哈希],
      );
      if (!新记录.rows[0]) {
        const 已有记录 = await client.query<{
          request_hash: string;
          status_code: "processing" | "succeeded" | "failed";
          response_json: T | null;
          expires_at: Date;
        }>(
          `
          SELECT request_hash, status_code, response_json, expires_at
          FROM ops.idempotency_keys
          WHERE scope_code = $1 AND idem_key = $2
          FOR UPDATE
          `,
          [参数.作用域, 参数.幂等键],
        );
        const 记录 = 已有记录.rows[0];
        if (!记录 || 记录.request_hash !== 参数.请求哈希) {
          throw new 应用错误("V3_MOBILE_IDEMPOTENCY_CONFLICT", "幂等键已用于不同的请求内容。", 409);
        }
        if (记录.status_code === "succeeded" && 记录.response_json !== null) {
          await client.query("COMMIT");
          return 记录.response_json;
        }
        const 可以接管 =
          记录.status_code === "failed" || new Date(记录.expires_at).getTime() <= Date.now();
        if (!可以接管) {
          throw new 应用错误(
            "V3_MOBILE_IDEMPOTENCY_PROCESSING",
            "请求正在处理中，请稍后重试。",
            409,
          );
        }
        await client.query(
          `
          UPDATE ops.idempotency_keys
          SET status_code = 'processing', response_hash = NULL, response_json = NULL,
            expires_at = now() + interval '24 hours'
          WHERE scope_code = $1 AND idem_key = $2
          `,
          [参数.作用域, 参数.幂等键],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    try {
      const 响应 = await 操作();
      await this.pool.query(
        `
        UPDATE ops.idempotency_keys
        SET status_code = 'succeeded', response_hash = $3, response_json = $4::jsonb
        WHERE scope_code = $1 AND idem_key = $2 AND status_code = 'processing'
        `,
        [参数.作用域, 参数.幂等键, 创建响应哈希(响应), JSON.stringify(响应)],
      );
      return 响应;
    } catch (error) {
      await this.pool.query(
        `
        UPDATE ops.idempotency_keys
        SET status_code = 'failed'
        WHERE scope_code = $1 AND idem_key = $2 AND status_code = 'processing'
        `,
        [参数.作用域, 参数.幂等键],
      );
      throw error;
    }
  }

  public async 更新渠道商状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    校验超级管理员上下文(上下文);
    const 状态 = 规范渠道审核状态(读取文本(输入, ["status"], "active"));
    const 原因 = 读取文本(输入, ["remark", "reason"], "");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{ id: string; partner_name: string }>(
        `
        UPDATE channel.partners
        SET status_code = $2, updated_at = now(), row_version = row_version + 1,
          extra_json = extra_json || $3::jsonb
        WHERE id::text = $1 OR v2_source_id = $1 OR partner_code = $1
        RETURNING id::text AS id, partner_name
        `,
        [
          id,
          状态,
          JSON.stringify({
            status: 状态,
            reviewRemark: 原因,
            reviewedByName: 用户?.displayName || "",
            reviewedAt: new Date().toISOString(),
          }),
        ],
      );
      const 渠道商 = result.rows[0];
      if (!渠道商) throw new 应用错误("V3_PARTNER_NOT_FOUND", "渠道商不存在。", 404);
      await 写入审计日志(client, {
        用户,
        模块: "partners",
        动作: "review_partner",
        对象类型: "partner",
        对象编号: 渠道商.id,
        对象名称: 渠道商.partner_name,
        结果: "success",
        说明: 状态 === "active" ? "移动端审核通过渠道商" : "移动端驳回渠道商",
        变更后: { status: 状态, remark: 原因 },
      });
      await client.query("COMMIT");
      return this.查询详情("partners", 渠道商.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新待审批状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    if (!上下文) {
      throw new 应用错误("V3_PERMISSION_DENIED", "请先登录后再处理审批事项。", 403);
    }
    const 审批用户: 当前业务用户 | null = 用户
      ? {
          ...用户,
          displayName: 上下文?.displayName || 用户.displayName || 用户.username,
        }
      : null;
    const 状态 = 读取文本(输入, ["action"], "approve") === "reject" ? "rejected" : "approved";
    const 原因 = 校验审批驳回原因(状态, 读取文本(输入, ["remark", "reason"], ""));
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        id: string;
        status_code: string;
        approval_type_code: string;
        target_type: string;
        target_id: string | null;
        assignee_user_id: string | null;
        applicant_partner_id: string | null;
        v2_source_id: string | null;
        title: string;
        extra_json: Record<string, unknown> | null;
      }>(
        `
        SELECT id::text AS id, status_code, approval_type_code,
          target_type, target_id::text AS target_id, assignee_user_id::text AS assignee_user_id,
          applicant_partner_id::text AS applicant_partner_id, v2_source_id,
          COALESCE(extra_json->>'targetName', target_type) AS title,
          extra_json
        FROM ops.approvals
        WHERE id::text = $1 OR v2_source_id = $1 OR target_id::text = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [id],
      );
      const 审批 = 当前.rows[0];
      if (!审批) throw new 应用错误("V3_APPROVAL_NOT_FOUND", "待审批事项不存在。", 404);
      if (审批.status_code !== "pending") {
        throw new 应用错误(
          "V3_APPROVAL_ALREADY_PROCESSED",
          "该审批事项已处理，请刷新列表后重试。",
          409,
        );
      }
      if (审批.approval_type_code === "lead_claim") {
        if (!审批.target_id) {
          throw new 应用错误("V3_LEAD_CLAIM_TARGET_INVALID", "线索认领审批缺少线索目标。", 409);
        }
        const 是区域审批人 =
          上下文.roleCode === "region_manager" ||
          (上下文.roleCode === "admin" && Boolean(上下文.regionId));
        if (!是区域审批人) {
          throw new 应用错误(
            "V3_LEAD_CLAIM_REGION_REQUIRED",
            "线索认领必须由线索所属区域的区管审批。",
            403,
          );
        }
        const 线索结果 = await client.query<{
          id: string;
          lead_no: string | null;
          lead_name: string;
          customer_name: string;
          region_id: string;
          partner_id: string | null;
          owner_user_id: string | null;
          claim_status_code: string;
          claim_requested_by_user_id: string | null;
          claim_approval_id: string | null;
          partner_name: string | null;
          applicant_name: string | null;
        }>(
          `
          SELECT l.id::text AS id, l.lead_no, l.lead_name, l.customer_name,
            l.region_id::text AS region_id, l.partner_id::text AS partner_id,
            l.owner_user_id::text AS owner_user_id, l.claim_status_code,
            l.claim_requested_by_user_id::text AS claim_requested_by_user_id,
            l.claim_approval_id::text AS claim_approval_id,
            p.partner_name, applicant.display_name AS applicant_name
          FROM crm.leads l
          LEFT JOIN channel.partners p ON p.id = l.partner_id
          LEFT JOIN iam.users applicant ON applicant.id = l.claim_requested_by_user_id
          WHERE l.id = $1::uuid
          FOR UPDATE OF l
          `,
          [审批.target_id],
        );
        const 线索 = 线索结果.rows[0];
        if (!线索) throw new 应用错误("V3_LEAD_NOT_FOUND", "线索不存在或已删除。", 404);
        if (上下文.regionId && 线索.region_id !== 上下文.regionId) {
          throw new 应用错误(
            "V3_LEAD_CLAIM_REGION_FORBIDDEN",
            "只能审批本区域线索的认领申请。",
            403,
          );
        }
        if (线索.claim_status_code !== "pending" || 线索.claim_approval_id !== 审批.id) {
          throw new 应用错误(
            "V3_LEAD_CLAIM_ALREADY_PROCESSED",
            "该线索认领申请已处理，请刷新列表后重试。",
            409,
          );
        }
        if (!线索.claim_requested_by_user_id) {
          throw new 应用错误("V3_LEAD_CLAIM_APPLICANT_MISSING", "认领申请缺少申请人。", 409);
        }
        const 审核时间 = new Date().toISOString();
        const 审核人名 = 审批用户?.displayName || 审批用户?.username || "区管";
        const 审批附加 = (审批.extra_json || {}) as Record<string, unknown>;
        // 区域待认领线索在渠道发起申请时才写入渠道；驳回后要恢复为未分派，其他渠道才可继续申请。
        const 来自区域待认领 = Boolean(审批附加.claimedFromUnassigned);
        if (状态 === "approved") {
          await client.query(
            `
            UPDATE crm.leads
            SET owner_user_id = $2::uuid, claim_status_code = 'approved',
                claimed_at = now(), claim_reject_reason = NULL,
                updated_at = now(), row_version = row_version + 1
            WHERE id = $1::uuid
            `,
            [线索.id, 线索.claim_requested_by_user_id],
          );
        } else {
          await client.query(
            `
            UPDATE crm.leads
            SET claim_status_code = 'rejected', claimed_at = NULL,
                claim_reject_reason = $2,
                partner_id = CASE WHEN $3::boolean THEN NULL ELSE partner_id END,
                updated_at = now(), row_version = row_version + 1
            WHERE id = $1::uuid
            `,
            [线索.id, 原因, 来自区域待认领],
          );
        }
        await client.query(
          `
          UPDATE ops.approvals
          SET status_code = $2, updated_at = now(), extra_json = extra_json || $3::jsonb
          WHERE id = $1::uuid
          `,
          [
            审批.id,
            状态,
            JSON.stringify({
              status: 状态,
              reviewRemark: 原因,
              reviewedByName: 审核人名,
              reviewedAt: 审核时间,
              ownerUserId: 状态 === "approved" ? 线索.claim_requested_by_user_id : "",
              ownerUserName: 状态 === "approved" ? 线索.applicant_name || "" : "",
            }),
          ],
        );
        await client.query(
          `
          INSERT INTO ops.approval_events (
            approval_id, event_code, from_status_code, to_status_code, actor_user_id, reason, extra_json
          )
          VALUES ($1::uuid, $2, 'pending', $3, $4::uuid, $5, $6::jsonb)
          `,
          [
            审批.id,
            状态 === "approved" ? "approve" : "reject",
            状态,
            上下文.userId,
            原因 || (状态 === "approved" ? "区管同意认领" : "区管驳回归属认领"),
            JSON.stringify({ actorName: 审核人名 }),
          ],
        );
        await client.query(
          `
          INSERT INTO crm.lead_events (
            lead_id, event_code, from_status_code, to_status_code, actor_user_id, reason, extra_json
          )
          VALUES ($1::uuid, $2, 'pending_followup', 'pending_followup', $3::uuid, $4, $5::jsonb)
          `,
          [
            线索.id,
            状态 === "approved" ? "lead.claim_approved" : "lead.claim_rejected",
            上下文.userId,
            原因 || (状态 === "approved" ? "区管同意渠道员工认领线索" : "区管驳回渠道员工认领"),
            JSON.stringify({
              approvalId: 审批.id,
              applicantUserId: 线索.claim_requested_by_user_id,
            }),
          ],
        );
        await client.query(
          `
          INSERT INTO audit.audit_logs (
            created_at, request_id, actor_user_id, actor_username, actor_name, actor_role,
            module_code, action_code, target_type, target_id, target_name,
            result_code, message, before_json, after_json, extra_json
          )
          VALUES (
            now(), $1, $2::uuid, $3, $4, $5, 'lead', $6, 'lead', $7, $8,
            'success', $9, $10::jsonb, $11::jsonb, $12::jsonb
          )
          `,
          [
            审批用户?.requestId || `lead.claim.${crypto.randomBytes(8).toString("hex")}`,
            上下文.userId,
            上下文.username || "system",
            审核人名,
            上下文.roleName || "region_manager",
            状态 === "approved" ? "lead.claim.approved" : "lead.claim.rejected",
            线索.id,
            线索.lead_name,
            状态 === "approved"
              ? `区管审批通过渠道员工对线索「${线索.lead_name}」的认领申请。`
              : `区管驳回渠道员工对线索「${线索.lead_name}」的认领申请。`,
            JSON.stringify({ claimStatus: "pending", ownerUserId: 线索.owner_user_id || "" }),
            JSON.stringify({
              claimStatus: 状态 === "approved" ? "approved" : "rejected",
              ownerUserId:
                状态 === "approved" ? 线索.claim_requested_by_user_id : 线索.owner_user_id || "",
              reviewRemark: 原因,
            }),
            JSON.stringify({ source: "lead.claim.approval", approvalId: 审批.id }),
          ],
        );
        await client.query(
          `
          INSERT INTO ops.outbox_events (
            event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
          )
          VALUES ('crm.lead.claim.processed', 'lead', $1::uuid, $2::jsonb, 'pending', now())
          `,
          [
            线索.id,
            JSON.stringify({
              approvalId: 审批.id,
              leadId: 线索.id,
              result: 状态,
              reason: 原因,
              applicantUserId: 线索.claim_requested_by_user_id,
              regionId: 线索.region_id,
              partnerId: 线索.partner_id || "",
            }),
          ],
        );
        await client.query("COMMIT");
        return this.查询详情("approvals", 审批.id, 用户);
      }
      if (
        审批.approval_type_code === "opportunity_creation" &&
        审批.target_type === "opportunity" &&
        审批.target_id
      ) {
        const 是负责区管 =
          上下文.roleCode === "region_manager" &&
          (!审批.assignee_user_id || 上下文.userId === 审批.assignee_user_id);
        const 是内部管理兜底 = ["superadmin", "admin"].includes(上下文.roleCode || "");
        if (!是负责区管 && !是内部管理兜底) {
          throw new 应用错误(
            "V3_OPPORTUNITY_APPROVAL_FORBIDDEN",
            "该商机只能由指定的区域管理员审批。",
            403,
          );
        }
        const 商机结果 = await client.query<{
          id: string;
          opportunity_no: string | null;
          customer_id: string;
          customer_name: string;
          approval_status_code: string;
          extra_json: Record<string, unknown>;
        }>(
          `
          SELECT o.id::text AS id, o.opportunity_no, o.customer_id::text AS customer_id,
            c.customer_name, o.approval_status_code, o.extra_json
          FROM crm.opportunities o
          JOIN crm.customers c ON c.id = o.customer_id
          WHERE o.id = $1::uuid AND o.deleted_at IS NULL
          LIMIT 1
          FOR UPDATE OF o
          `,
          [审批.target_id],
        );
        const 商机 = 商机结果.rows[0];
        if (!商机) {
          throw new 应用错误("V3_OPPORTUNITY_NOT_FOUND", "商机不存在或已删除。", 404);
        }
        if (商机.approval_status_code !== "pending") {
          throw new 应用错误(
            "V3_OPPORTUNITY_APPROVAL_ALREADY_PROCESSED",
            "该商机审批已处理，请刷新列表后重试。",
            409,
          );
        }
        const 审核时间 = new Date().toISOString();
        const 审核人名 = 审批用户?.displayName || 审批用户?.username || "区管";
        const 确认区管编号 =
          (是负责区管 ? 上下文.userId : undefined) || 审批.assignee_user_id || "";
        const 商机名称 =
          读取文本(商机.extra_json || {}, ["name", "opportunityName", "商机名称"], "") ||
          商机.opportunity_no ||
          商机.id;
        if (状态 === "approved") {
          await client.query(
            `
            UPDATE crm.opportunities
            SET approval_status_code = 'approved',
                approval_completed_at = now(),
                approval_approved_by_user_id = $2::uuid,
                approval_rejection_reason = NULL,
                updated_at = now(),
                row_version = row_version + 1
            WHERE id = $1::uuid
            `,
            [商机.id, 确认区管编号 || null],
          );
          await 确保客户内部Crm同步记录(client, {
            customerId: 商机.customer_id,
            sourceName: 商机.customer_name,
            regionManagerUserId: 确认区管编号 || null,
          });
          await 写入商机内部Crm同步记录(client, {
            opportunityId: 商机.id,
            customerId: 商机.customer_id,
            sourceNo: 商机.opportunity_no,
            sourceName: 商机名称,
            regionManagerUserId: 确认区管编号 || null,
          });
        } else {
          await client.query(
            `
            UPDATE crm.opportunities
            SET approval_status_code = 'rejected',
                approval_completed_at = now(),
                approval_approved_by_user_id = NULL,
                approval_rejection_reason = $2,
                updated_at = now(),
                row_version = row_version + 1
            WHERE id = $1::uuid
            `,
            [商机.id, 原因],
          );
        }
        await client.query(
          `
          UPDATE ops.approvals
          SET status_code = $2,
              updated_at = now(),
              extra_json = extra_json || $3::jsonb
          WHERE id = $1::uuid
          `,
          [
            审批.id,
            状态,
            JSON.stringify({
              status: 状态,
              reviewRemark: 原因,
              reviewedByName: 审核人名,
              reviewedAt: 审核时间,
              reviewedByUserId: 上下文.userId,
              approvedByName: 状态 === "approved" ? 审核人名 : "",
            }),
          ],
        );
        await client.query(
          `
          INSERT INTO ops.approval_events (
            approval_id, event_code, from_status_code, to_status_code,
            actor_user_id, reason, extra_json
          )
          VALUES ($1::uuid, $2, 'pending', $3, $4::uuid, $5, $6::jsonb)
          `,
          [
            审批.id,
            状态 === "approved" ? "approve" : "reject",
            状态,
            上下文.userId,
            原因 || (状态 === "approved" ? "区管同意商机创建" : "区管驳回商机创建"),
            JSON.stringify({ actorName: 审核人名 }),
          ],
        );
        await 写入审计日志(client, {
          用户: 审批用户,
          模块: "opportunities",
          动作: 状态 === "approved" ? "approval.approved" : "approval.rejected",
          对象类型: "opportunity",
          对象编号: 商机.id,
          对象名称: 商机名称,
          结果: "success",
          说明:
            状态 === "approved"
              ? `区管审批通过商机「${商机名称}」，进入内部 CRM 同步。`
              : `区管驳回商机「${商机名称}」创建申请。`,
          变更前: { approvalStatus: "pending" },
          变更后: { approvalStatus: 状态, remark: 原因 },
          附加: { approvalId: 审批.id, regionManagerUserId: 确认区管编号 },
        });
        await client.query("COMMIT");
        return this.查询详情("approvals", 审批.id, 用户);
      }
      if (审批.approval_type_code === "business_deletion") {
        if (!是业务删除超管(上下文)) {
          throw new 应用错误(
            "V3_DELETE_APPROVAL_SUPERADMIN_REQUIRED",
            "删除申请只能由超级管理员审批。",
            403,
          );
        }
        const 删除类型 = 解析业务删除目标类型(审批.target_type);
        if (!删除类型 || !审批.target_id) {
          throw new 应用错误("V3_DELETE_TARGET_INVALID", "删除审批缺少有效业务目标。", 409);
        }
        const 目标 = await 锁定业务删除目标(client, 删除类型, 审批.target_id);
        if (!目标 || 目标.deletedAt) {
          throw new 应用错误("V3_DELETE_TARGET_ALREADY_ARCHIVED", "业务记录已归档。", 409);
        }
        const 申请删除原因 = 读取文本(审批.extra_json || {}, ["deleteReason"], "").trim();
        const 归档删除原因 = 申请删除原因 || 原因 || "超级管理员审批删除";
        if (状态 === "approved") {
          await 校验业务删除目标状态(删除类型, 目标);
          await 校验业务删除依赖(client, 删除类型, 目标);
          await 应用业务软删除(client, 删除类型, 目标, 上下文.userId, 归档删除原因, 审批.id);
        }
        await client.query(
          `
          UPDATE ops.approvals
          SET status_code = $2,
              updated_at = now(),
              extra_json = extra_json || $3::jsonb
          WHERE id = $1::uuid
          `,
          [
            审批.id,
            状态,
            JSON.stringify({
              status: 状态,
              reviewRemark: 原因,
              reviewedByName: 审批用户?.displayName || "",
              reviewedAt: new Date().toISOString(),
              ...(状态 === "approved"
                ? {
                    archivedAt: new Date().toISOString(),
                    archivedByName: 审批用户?.displayName || "",
                  }
                : {}),
            }),
          ],
        );
        await client.query(
          `
          INSERT INTO ops.approval_events (
            approval_id, event_code, from_status_code, to_status_code, reason, extra_json
          )
          VALUES ($1::uuid, $2, 'pending', $3, $4, $5::jsonb)
          `,
          [
            审批.id,
            状态 === "approved" ? "approve" : "reject",
            状态,
            原因,
            JSON.stringify({ actorName: 审批用户?.displayName || "" }),
          ],
        );
        await 取消其他待处理删除审批(client, 删除类型, 目标.id, 审批.id, 上下文, 原因);
        await 写入业务删除结果通知(client, 审批.id, 删除类型, 目标, 状态, 原因);
        await 写入审计日志(client, {
          用户: 审批用户,
          模块: 业务删除审计模块(删除类型),
          动作: 状态 === "approved" ? "delete.approved" : "delete.rejected",
          对象类型: 删除类型,
          对象编号: 目标.id,
          对象名称: 目标.名称,
          结果: "success",
          说明:
            状态 === "approved"
              ? `超级管理员审批通过删除${业务删除类型名称(删除类型)}「${目标.名称}」。`
              : `超级管理员驳回删除${业务删除类型名称(删除类型)}「${目标.名称}」申请。`,
          变更前: 构建业务删除快照(目标),
          变更后: {
            status: 状态,
            deleteReason: 归档删除原因,
            reviewRemark: 原因,
            approvalId: 审批.id,
          },
          附加: { approvalId: 审批.id, deleteReason: 归档删除原因, reviewRemark: 原因 },
        });
        await client.query("COMMIT");
        return this.查询详情("approvals", 审批.id, 用户);
      }
      if (审批.target_type === "order_revision") {
        const 修订申请编号 = 审批.v2_source_id?.startsWith("order-revision:")
          ? 审批.v2_source_id.slice("order-revision:".length)
          : "";
        if (!修订申请编号) {
          throw new 应用错误("V3_ORDER_REVISION_NOT_FOUND", "订单修订申请关联信息缺失。", 409);
        }
        await client.query("ROLLBACK");
        return this.更新订单修订申请(
          修订申请编号,
          {
            action: 读取文本(输入, ["action"], "approve"),
            reason: 读取文本(输入, ["remark", "reason"], ""),
          },
          审批用户,
        );
      }
      if (审批.target_type === "registration" && 审批.target_id) {
        // 审批中心与客户跟进页必须走同一状态机：先回滚当前审批事务，
        // 再由报备状态方法同时更新 business 记录与审批记录，避免一真一假。
        await client.query("ROLLBACK");
        return this.更新报备状态(
          审批.target_id,
          {
            status: 状态,
            reason: 原因,
          },
          审批用户,
        );
      }
      const 是账号审批 = 是账号审批目标(审批.target_type);
      const 当前阶段 = 是账号审批 ? 读取账号审批阶段(审批.extra_json) : null;
      let 最终状态 = 状态;
      let 下一阶段: 账号审批阶段 | null = null;

      if (是账号审批 && 当前阶段) {
        if (当前阶段 === "region_review") {
          if (上下文.roleCode !== "region_manager") {
            throw new 应用错误(
              "V3_ACCOUNT_APPROVAL_REGION_REQUIRED",
              "该账号尚待区域管理员初审，超级管理员不能越级处理。",
              409,
            );
          }
          const 渠道UUID =
            审批.applicant_partner_id ||
            String(
              审批.extra_json?.partnerUuid ||
                (审批.extra_json?.原始数据 as Record<string, unknown> | undefined)?.partnerUuid ||
                "",
            );
          if (!渠道UUID) {
            throw new 应用错误(
              "V3_ACCOUNT_APPROVAL_PARTNER_REQUIRED",
              "账号审批缺少所属渠道。",
              409,
            );
          }
          const 渠道区域 = await client.query<{
            region_id: string | null;
            region_name: string | null;
          }>(
            `
            SELECT p.region_id::text AS region_id,
              COALESCE(reg.region_name, p.extra_json->>'region') AS region_name
            FROM channel.partners p
            LEFT JOIN org.regions reg ON reg.id = p.region_id
            WHERE p.id = $1::uuid
            LIMIT 1
            `,
            [渠道UUID],
          );
          const 区域 = 渠道区域.rows[0];
          const 同区域 =
            (Boolean(上下文.regionId) && 区域?.region_id === 上下文.regionId) ||
            (Boolean(上下文.regionName) && 区域?.region_name === 上下文.regionName);
          if (!同区域) {
            throw new 应用错误(
              "V3_ACCOUNT_APPROVAL_REGION_FORBIDDEN",
              "区域管理员只能审批本区域渠道账号。",
              403,
            );
          }
          if (状态 === "approved") {
            最终状态 = "pending";
            下一阶段 = "superadmin_review";
          }
        } else if (上下文.roleCode !== "superadmin") {
          throw new 应用错误(
            "V3_ACCOUNT_APPROVAL_SUPERADMIN_REQUIRED",
            "该账号已进入超管终审，区域管理员不能处理。",
            403,
          );
        }
      } else if (上下文.roleCode !== "superadmin") {
        throw new 应用错误("V3_PERMISSION_DENIED", "只有超级管理员可以处理该审核事项。", 403);
      }

      const 实际阶段 = 下一阶段 || 当前阶段;
      const 步骤名称 =
        是账号审批 && 实际阶段
          ? 账号审批步骤名称(
              实际阶段,
              下一阶段 ? "pending" : 最终状态 === "approved" ? "approved" : "rejected",
            )
          : "";
      await client.query(
        `
        UPDATE ops.approvals
        SET status_code = $2,
            updated_at = now(),
            extra_json = extra_json || $3::jsonb
        WHERE id::text = $1
        `,
        [
          审批.id,
          最终状态,
          JSON.stringify({
            status: 最终状态,
            reviewRemark: 原因,
            reviewedByName: 审批用户?.displayName || "",
            reviewedAt: new Date().toISOString(),
            ...(是账号审批 && 实际阶段
              ? {
                  approvalStage: 实际阶段,
                  approvalStageName: 步骤名称,
                  stepName: 步骤名称,
                  ...(下一阶段
                    ? {
                        regionReviewedByName: 审批用户?.displayName || "",
                        regionReviewedAt: new Date().toISOString(),
                      }
                    : {}),
                }
              : {}),
          }),
        ],
      );
      await client.query(
        `
        INSERT INTO ops.approval_events (
          approval_id, event_code, from_status_code, to_status_code, reason, extra_json
        )
        VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb)
        `,
        [
          审批.id,
          下一阶段 ? "region_approve" : 最终状态 === "approved" ? "approve" : "reject",
          审批.status_code,
          最终状态,
          原因,
          JSON.stringify({
            actorName: 审批用户?.displayName || "",
            ...(是账号审批 && 实际阶段 ? { approvalStage: 实际阶段 } : {}),
          }),
        ],
      );
      if (是账号审批 && 审批.target_id) {
        const 目标状态 = 下一阶段 ? "disabled" : 最终状态 === "approved" ? "active" : "disabled";
        await client.query(
          `
          UPDATE iam.users
          SET status_code = $2,
              updated_at = now(),
              row_version = row_version + 1,
              extra_json = extra_json || $3::jsonb
          WHERE id = $1::uuid
          `,
          [
            审批.target_id,
            目标状态,
            JSON.stringify({
              status: 下一阶段 ? "pending" : 最终状态 === "approved" ? "active" : "rejected",
              reviewRemark: 原因,
              reviewedByName: 审批用户?.displayName || "",
              reviewedAt: new Date().toISOString(),
              approvalStage: 实际阶段,
              // 终审通过或驳回后不能继续展示上一节点的「待超管终审」。
              approvalStageName: 步骤名称,
            }),
          ],
        );
        const 渠道UUID =
          审批.applicant_partner_id ||
          String(
            审批.extra_json?.partnerUuid ||
              (审批.extra_json?.原始数据 as Record<string, unknown> | undefined)?.partnerUuid ||
              "",
          );
        if (渠道UUID) {
          await client.query(
            `
            UPDATE channel.partner_members
            SET status_code = $2,
                ended_at = CASE WHEN $2 = 'disabled' THEN now() ELSE NULL END,
                updated_at = now(),
                row_version = row_version + 1
            WHERE user_id = $1::uuid AND partner_id = $3::uuid
            `,
            [审批.target_id, 目标状态, 渠道UUID],
          );
        }
      }
      if (审批.target_type === "partner" && 审批.target_id) {
        await client.query(
          `
          UPDATE channel.partners
          SET status_code = $2,
              updated_at = now(),
              row_version = row_version + 1,
              extra_json = extra_json || $3::jsonb
          WHERE id = $1::uuid
          `,
          [
            审批.target_id,
            最终状态 === "approved" ? "active" : "rejected",
            JSON.stringify({
              status: 最终状态 === "approved" ? "active" : "rejected",
              reviewRemark: 原因,
              reviewedByName: 审批用户?.displayName || "",
              reviewedAt: new Date().toISOString(),
            }),
          ],
        );
      }
      // 区管初审通过后，同一审批会继续停留在超管终审。
      // 必须补写新的账号审批事件，消息 Worker 才能按新阶段重新解析接收人并提醒超管。
      if (是账号审批 && 下一阶段 && 审批.target_id) {
        await 写入账号审批发件箱事件(client, 审批.id, 审批.target_id);
      }
      await 写入审计日志(client, {
        用户: 审批用户,
        // 审批入口统一归入实际业务域，测试人员才能在客户/订单/渠道分类中检索到审批留痕。
        模块:
          审批.target_type === "registration"
            ? "registration"
            : 审批.target_type === "order" || 审批.target_type === "order_revision"
              ? "order"
              : 审批.target_type === "partner"
                ? "partner"
                : "channel_account",
        动作: 下一阶段
          ? "approval.region_approved"
          : 最终状态 === "approved"
            ? "approval.approved"
            : "approval.rejected",
        对象类型: 审批.target_type,
        对象编号: 审批.id,
        对象名称: 审批.title,
        结果: "success",
        说明: 下一阶段
          ? "账号区管初审通过，进入超管终审"
          : 最终状态 === "approved"
            ? "审核通过待审批事项"
            : "驳回待审批事项",
        变更后: {
          status: 最终状态,
          remark: 原因,
          ...(是账号审批 && 实际阶段 ? { approvalStage: 实际阶段 } : {}),
        },
        附加: {
          approvalId: 审批.id,
          businessTargetId: 审批.target_id || "",
          businessTargetType: 审批.target_type,
        },
      });
      await client.query("COMMIT");
      return this.查询详情("approvals", 审批.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新报备(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    await this.查询详情("registrations", id, 用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        id: string;
        customer_id: string;
        customer_name: string;
        credit_code: string | null;
        partner_id: string | null;
        partner_name: string | null;
        owner_user_id: string | null;
        owner_user_name: string | null;
        region_id: string | null;
        status_code: string;
        approved_at: Date | null;
        extra_json: Record<string, unknown>;
      }>(
        `
        SELECT r.id::text AS id, r.customer_id::text AS customer_id,
          c.customer_name, c.credit_code,
          r.partner_id::text AS partner_id,
          p.partner_name,
          r.owner_user_id::text AS owner_user_id,
          owner_user.display_name AS owner_user_name,
          r.region_id::text AS region_id,
          r.status_code, r.approved_at, r.extra_json
        FROM crm.registrations r
        JOIN crm.customers c ON c.id = r.customer_id
        LEFT JOIN channel.partners p ON p.id = r.partner_id
        LEFT JOIN iam.users owner_user ON owner_user.id = r.owner_user_id
        WHERE r.id::text = $1 OR r.v2_source_id = $1 OR r.registration_no = $1
        LIMIT 1
        FOR UPDATE OF r, c
        `,
        [id],
      );
      const row = 当前.rows[0];
      if (!row) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      const 显式渠道编号 = 读取文本(输入, ["partnerId", "assignedPartnerId", "渠道编号"], "");
      const 显式负责人编号 = 读取文本(
        输入,
        ["ownerUserId", "assignedStaffId", "assignedStaffUserId", "跟进员工编号"],
        "",
      );
      if (
        (显式渠道编号 || 显式负责人编号) &&
        !["superadmin", "region_manager"].includes(上下文?.roleCode || "")
      ) {
        throw new 应用错误(
          "V3_REGISTRATION_ASSIGNMENT_FORBIDDEN",
          "仅区域管理员和超级管理员可以指派客户渠道及销售负责人。",
          403,
        );
      }
      const 请求渠道真实编号 = 显式渠道编号 ? await 必须查询渠道编号(client, 显式渠道编号) : "";
      if (请求渠道真实编号 && 请求渠道真实编号 !== row.partner_id && !显式负责人编号) {
        throw new 应用错误(
          "V3_REGISTRATION_OWNER_REQUIRED",
          "渠道归属已变更，请重新选择新渠道下的销售负责人。",
          400,
        );
      }
      校验报备表单字段(输入);
      const 提交客户名称 = 读取文本(输入, ["customer", "customerName", "客户名称"], "");
      const 客户名称 = 提交客户名称 ? 校验客户名称(提交客户名称) : row.customer_name;
      const 提交信用代码 = 读取文本(输入, ["creditCode", "统一社会信用代码"], "");
      const 信用代码 = 归一化统一社会信用代码(
        提交信用代码 !== "" ? 提交信用代码 : row.credit_code || "",
      );
      if (提交客户名称 || 提交信用代码 !== "" || 输入.customer === "" || 输入.customerName === "") {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext('crm.customer.registration.duplicate.guard'))",
        );
        const 冲突客户 = await 查询客户报备冲突(client, 客户名称, 信用代码, row.customer_id);
        if (冲突客户) {
          if (this.客户重复拦截) {
            throw 构建客户重复报备错误(输入, 用户, 上下文, 客户名称, 信用代码, 冲突客户, row.id);
          }
          await 记录客户重复报备放行审计(
            client,
            输入,
            用户,
            上下文,
            客户名称,
            信用代码,
            冲突客户,
            row.id,
          );
        }
      }
      const customerId =
        提交客户名称 || 提交信用代码 !== ""
          ? (await 更新报备客户(client, row.customer_id, 客户名称, 输入, 用户)).customerId
          : row.customer_id;
      let 归属 = await 解析业务归属(client, 输入, 上下文, {
        partnerId: row.partner_id,
        ownerUserId: row.owner_user_id,
        regionId: row.region_id,
      });
      const 渠道已变更 = Boolean(归属.partnerId && 归属.partnerId !== row.partner_id);
      if (渠道已变更) {
        const 新渠道 = await 查询渠道快照(client, 归属.partnerId || "");
        if (新渠道?.regionId) {
          归属 = {
            ...归属,
            regionId: 新渠道.regionId,
            regionName: 新渠道.regionName || 归属.regionName,
          };
        }
      }
      const 请求状态 = 读取文本(输入, ["status", "状态"], "");
      const 规范后请求状态 = 请求状态 ? 规范报备状态(请求状态) : "";
      let 状态 = row.status_code;
      if (规范后请求状态 && 规范后请求状态 !== row.status_code) {
        const 是渠道角色 = ["partner_admin", "staff"].includes(
          上下文?.roleCode || 用户?.roleCode || "",
        );
        const 本渠道重提 =
          是渠道角色 &&
          Boolean(row.partner_id) &&
          Boolean(上下文?.partnerIds.includes(row.partner_id || ""));
        const 角色代码 = 上下文?.roleCode || 用户?.roleCode || "";
        const 是内部管理员 = ["superadmin", "region_manager"].includes(角色代码);
        const 内部管理员重提 =
          是内部管理员 &&
          ["rejected", "cancelled", "draft"].includes(row.status_code) &&
          (角色代码 === "superadmin" || !上下文?.regionId || row.region_id === 上下文.regionId);
        const 允许重提 =
          (规范后请求状态 === "pending" && row.status_code === "rejected" && 本渠道重提) ||
          (规范后请求状态 === "pending" && 内部管理员重提);
        if (允许重提) {
          状态 = "pending";
        } else {
          throw new 应用错误(
            "V3_REGISTRATION_STATUS_ACTION_REQUIRED",
            "客户报备状态必须在审核操作中变更，不能通过资料编辑绕过审批。",
            409,
          );
        }
      }
      const protectDays = 读取报备保护天数(输入, 读取报备保护天数(row.extra_json));
      const 同时报备商机 = 读取布尔(
        输入,
        ["hasOpportunity", "同时报备商机"],
        读取布尔(row.extra_json, ["hasOpportunity", "同时报备商机"], false),
      );
      const 报备合并数据 = { ...row.extra_json, ...输入 };
      校验报备商机输入(报备合并数据, 同时报备商机);
      const 区管销售 = 同时报备商机
        ? await 校验区管销售账号(client, 读取区管销售编号(报备合并数据), 归属.regionId)
        : null;
      if (!归属.regionId && 区管销售?.regionId) {
        归属 = { ...归属, regionId: 区管销售.regionId, regionName: 区管销售.regionName };
      }
      const 归属变更时间 = new Date().toISOString();
      const 归属变更原因 = 读取文本(
        输入,
        ["changeReason", "reason", "remark", "变更原因"],
        "客户渠道与销售负责人指派",
      );
      const 历史归属记录 = Array.isArray(row.extra_json.assignmentHistory)
        ? (row.extra_json.assignmentHistory as Record<string, unknown>[])
        : [];
      const 归属已变更 =
        渠道已变更 || Boolean(归属.ownerUserId && 归属.ownerUserId !== row.owner_user_id);
      const extra = {
        ...输入,
        ...(客户名称 ? { customer: 客户名称, customerName: 客户名称 } : {}),
        partnerId: 归属.partnerId || "",
        assignedPartnerId: 归属.partnerId || "",
        partnerName: 归属.partnerName,
        assignedPartnerName: 归属.partnerName,
        assignedRegionManagerUserId: 区管销售?.userId || "",
        assignedRegionManagerName: 区管销售?.displayName || "",
        ownerUserId: 归属.ownerUserId || "",
        assignedStaffId: 归属.ownerUserId || "",
        assignedStaffName: 归属.ownerUserName,
        region: 归属.regionName || 读取文本(输入, ["region", "区域"], ""),
        status: 状态,
        protectDays,
        ...(归属已变更
          ? {
              assignmentHistory: [
                ...历史归属记录,
                {
                  changedAt: 归属变更时间,
                  changedById: 上下文?.userId || 用户?.userId || "",
                  changedByName: 用户?.displayName || "",
                  changeReason: 归属变更原因,
                  fromPartnerId: row.partner_id || "",
                  fromPartnerName: row.partner_name || "",
                  toPartnerId: 归属.partnerId || "",
                  toPartnerName: 归属.partnerName || "",
                  fromOwnerUserId: row.owner_user_id || "",
                  fromOwnerUserName: row.owner_user_name || "",
                  toOwnerUserId: 归属.ownerUserId || "",
                  toOwnerUserName: 归属.ownerUserName || "",
                },
              ],
            }
          : {}),
        ...(状态 === "approved"
          ? {
              expireAt: 计算报备保护到期日(
                row.approved_at?.toISOString() || new Date().toISOString(),
                protectDays,
              ),
            }
          : {}),
        updatedByName: 用户?.displayName || "阶段9测试账号",
      };
      const result = await client.query<{ id: string }>(
        `
        UPDATE crm.registrations
        SET customer_id = $2::uuid,
            partner_id = $3::uuid,
            owner_user_id = $4::uuid,
            region_id = $5::uuid,
            status_code = $6,
            updated_at = now(),
            row_version = row_version + 1,
            extra_json = extra_json || $7::jsonb
        WHERE id::text = $1 OR v2_source_id = $1 OR registration_no = $1
        RETURNING id::text AS id
        `,
        [
          id,
          customerId,
          归属.partnerId,
          归属.ownerUserId,
          归属.regionId,
          状态,
          JSON.stringify(extra),
        ],
      );
      const 报备编号 = result.rows[0]?.id;
      if (!报备编号) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      if (状态 !== row.status_code) {
        await 同步报备审批状态(client, {
          报备编号,
          状态,
          原因: 读取文本(输入, ["notes", "reason", "remark"], "驳回后修改重提"),
          用户,
        });
      }
      if (状态 === "approved" && 同时报备商机) {
        await 自动创建报备商机(client, {
          报备编号,
          客户编号: customerId,
          客户名称,
          渠道编号: 归属.partnerId,
          负责人编号: 归属.ownerUserId,
          区域编号: 归属.regionId,
          报备数据: { ...row.extra_json, ...输入 },
          用户,
        });
      }
      if (状态 !== row.status_code && (状态 === "approved" || 状态 === "rejected")) {
        await 写入报备发件箱事件(
          client,
          报备编号,
          `crm.registration.${状态}`,
          {
            fromStatus: row.status_code,
            toStatus: 状态,
            ownerUserId: 归属.ownerUserId || row.owner_user_id || "",
            partnerId: 归属.partnerId || row.partner_id || "",
          },
          用户,
          读取文本(输入, ["notes", "reason", "remark"], ""),
        );
      }
      if (渠道已变更) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "registrations",
          动作: "registration.channel_changed",
          对象类型: "registration",
          对象编号: 报备编号,
          对象名称: 客户名称,
          结果: "success",
          说明: `客户渠道归属已变更：${归属变更原因}`,
          变更前: {
            partnerId: row.partner_id || "",
            partnerName: row.partner_name || "",
          },
          变更后: {
            partnerId: 归属.partnerId || "",
            partnerName: 归属.partnerName || "",
            changeReason: 归属变更原因,
          },
        });
      }
      if (归属.ownerUserId && 归属.ownerUserId !== row.owner_user_id) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "registrations",
          动作: "registration.owner_transferred",
          对象类型: "registration",
          对象编号: 报备编号,
          对象名称: 客户名称,
          结果: "success",
          说明: `客户销售负责人已变更：${归属变更原因}`,
          变更前: {
            ownerUserId: row.owner_user_id || "",
            ownerUserName: row.owner_user_name || "",
          },
          变更后: {
            ownerUserId: 归属.ownerUserId,
            ownerUserName: 归属.ownerUserName,
            changeReason: 归属变更原因,
          },
        });
        await 通知负责人转移(client, {
          目标类型: "registration",
          目标编号: 报备编号,
          目标名称: 客户名称,
          新负责人编号: 归属.ownerUserId,
          操作人: 用户,
        });
      }
      await client.query("COMMIT");
      return this.查询详情("registrations", 报备编号, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      await 尝试写入客户重复报备审计(this.pool, error, 用户, 上下文);
      throw error;
    } finally {
      client.release();
    }
  }

  public async 创建商机(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const registrationId = 读取文本(输入, ["registrationId", "regId", "报备编号"], "");
      if (registrationId) await this.查询详情("registrations", registrationId, 用户);
      const reg = registrationId
        ? await client.query<{
            id: string;
            registration_no: string | null;
            customer_id: string;
            partner_id: string | null;
            owner_user_id: string | null;
            region_id: string | null;
            status_code: string;
            customer_name: string | null;
            extra_json: Record<string, unknown>;
          }>(
            `
            SELECT r.id, r.registration_no, r.customer_id, r.partner_id, r.owner_user_id, r.region_id, r.status_code,
              c.customer_name, r.extra_json
            FROM crm.registrations r
            LEFT JOIN crm.customers c ON c.id = r.customer_id
            WHERE (r.id::text = $1 OR r.v2_source_id = $1 OR r.registration_no = $1)
              AND r.deleted_at IS NULL
              AND c.deleted_at IS NULL
            LIMIT 1
            `,
            [registrationId],
          )
        : { rows: [] };
      const 报备 = reg.rows[0];
      if (报备 && 报备.status_code !== "approved") {
        throw new 应用错误(
          "V3_STAGE9_REGISTRATION_NOT_APPROVED",
          "报备未通过审核，不能创建商机。",
          409,
        );
      }
      const 客户名称 =
        读取文本(输入, ["customer", "customerName", "客户名称"], "") ||
        报备?.customer_name ||
        "阶段9测试客户";
      const customerId =
        报备?.customer_id || (await 查询或创建客户(client, 客户名称, 输入, 用户)).customerId;
      let 归属 = await 解析商机归属(client, 输入, 上下文, {
        partnerId: 报备?.partner_id || null,
        ownerUserId: 报备?.owner_user_id || null,
        regionId: 报备?.region_id || null,
      });
      await 校验渠道可新增业务(client, [
        归属.partnerId,
        归属.primaryPartnerId,
        归属.secondaryPartnerId,
      ]);
      const 区管销售编号 = 读取区管销售编号(输入);
      const 区管销售 = await 校验区管销售账号(client, 区管销售编号, 归属.regionId);
      const 是渠道提交 = 是否渠道业务角色(上下文);
      const 商机审批状态 = 是渠道提交 ? "pending" : "approved";
      const 提交人编号 = 上下文?.userId || 用户?.userId || null;
      if (!归属.regionId && 区管销售.regionId) {
        归属 = { ...归属, regionId: 区管销售.regionId, regionName: 区管销售.regionName };
      }
      const 业务类型 = 读取业务类型(输入);
      const 来源线索 = await 解析来源线索(client, {
        ...(报备?.extra_json || {}),
        ...输入,
      });
      const 关联订单标识 = 读取关联产品订单标识(输入);
      const 关联产品订单 =
        业务类型 === "maintenance"
          ? await 校验维保产品订单关联(client, customerId, 关联订单标识, "opportunity")
          : [];
      const 阶段 = 读取文本(输入, ["stage", "阶段"], "registered");
      const 商机编号 = await 生成业务编号(client, "opportunity");
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO crm.opportunities (
          opportunity_no, customer_id, registration_id, source_lead_id, partner_id, owner_user_id,
          region_id, assigned_region_manager_user_id, primary_partner_id, stage_code, raw_stage_name,
          status_code, expected_amount, business_type_code, created_at, updated_at, extra_json,
          approval_status_code, approval_submitted_at, approval_submitted_by_user_id,
          approval_completed_at, approval_approved_by_user_id
        )
        VALUES (
          $1, $2, $3, $4::uuid, $5, $6, $7, $8, $9, $10, $10, 'active', $11, $12, now(), now(), $13::jsonb,
          $14, now(), $15::uuid,
          CASE WHEN $14 = 'approved' THEN now() ELSE NULL END,
          CASE WHEN $14 = 'approved' THEN $16::uuid ELSE NULL END
        )
        RETURNING id
        `,
        [
          商机编号,
          customerId,
          报备?.id || null,
          来源线索?.id || null,
          归属.partnerId,
          归属.ownerUserId,
          归属.regionId,
          区管销售?.userId || null,
          归属.primaryPartnerId,
          阶段,
          读取数字(输入, ["amount", "预计金额"], 0),
          业务类型,
          JSON.stringify({
            ...输入,
            customer: 客户名称,
            customerName: 客户名称,
            businessTypeCode: 业务类型,
            businessTypeName: 业务类型中文(业务类型),
            linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
            linkedProductOrders: 关联产品订单,
            partnerId: 归属.partnerId || "",
            assignedPartnerId: 归属.partnerId || "",
            partnerName: 归属.partnerName,
            assignedPartnerName: 归属.partnerName,
            primaryPartnerId: 归属.primaryPartnerId || "",
            primaryPartnerName: 归属.primaryPartnerName,
            secondaryPartnerId: 归属.secondaryPartnerId || "",
            secondaryPartnerName: 归属.secondaryPartnerName,
            ownerUserId: 归属.ownerUserId || "",
            assignedStaffId: 归属.ownerUserId || "",
            assignedStaffName: 归属.ownerUserName,
            assignedRegionManagerUserId: 区管销售?.userId || "",
            assignedRegionManagerName: 区管销售?.displayName || "",
            region: 归属.regionName || 读取文本(输入, ["region", "区域"], ""),
            leadId: 来源线索?.id || 读取文本(输入, ["leadId", "sourceLeadId"], ""),
            leadNo: 来源线索?.leadNo || 读取文本(输入, ["leadNo"], ""),
            leadName: 来源线索?.leadName || 读取文本(输入, ["leadName"], ""),
            sourceLeadId: 来源线索?.id || "",
            sourceLeadNo: 来源线索?.leadNo || "",
            sourceLeadName: 来源线索?.leadName || "",
            createdByName: 用户?.displayName || "阶段9测试账号",
            stage: 阶段,
          }),
          商机审批状态,
          提交人编号,
          区管销售.userId,
        ],
      );
      const id = 读取返回编号(result.rows[0]);
      if (关联产品订单.length) {
        for (const 订单 of 关联产品订单) {
          await client.query(
            `
            INSERT INTO crm.maintenance_opportunity_product_orders (
              opportunity_id, product_order_id, created_by_user_id
            )
            VALUES ($1::uuid, $2::uuid, $3::uuid)
            ON CONFLICT DO NOTHING
            `,
            [id, 订单.id, 用户?.userId || null],
          );
        }
      }
      await 写入商机Webhook事件(client, {
        eventType: "crm.opportunity.created",
        opportunityId: id,
        user: 用户,
        changeReason: 报备?.id ? "报备关联创建商机" : "人工创建商机",
      });
      if (是渠道提交) {
        const 审批结果 = await client.query<{ id: string }>(
          `
          INSERT INTO ops.approvals (
            approval_type_code, target_type, target_id, applicant_user_id,
            applicant_partner_id, assignee_user_id, status_code, extra_json
          )
          VALUES ('opportunity_creation', 'opportunity', $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'pending', $5::jsonb)
          RETURNING id::text AS id
          `,
          [
            id,
            提交人编号,
            上下文?.partnerIds[0] || 归属.partnerId || null,
            区管销售.userId,
            JSON.stringify({
              targetName: 读取文本(输入, ["opportunityName", "name", "商机名称"], 商机编号),
              targetNo: 商机编号,
              customerName: 客户名称,
              partnerName: 归属.partnerName || "",
              region: 归属.regionName || "",
              regionId: 归属.regionId || "",
              applicantName: 用户?.displayName || "",
              assigneeName: 区管销售.displayName,
              stepName: "待区管审批",
            }),
          ],
        );
        const 审批编号 = 审批结果.rows[0]?.id;
        if (审批编号) {
          await client.query(
            "UPDATE crm.opportunities SET approval_id = $2::uuid WHERE id = $1::uuid",
            [id, 审批编号],
          );
          await client.query(
            `
            INSERT INTO ops.approval_events (
              approval_id, event_code, to_status_code, actor_user_id, reason, extra_json
            )
            VALUES ($1::uuid, 'submit', 'pending', $2::uuid, '提交商机区管审批', $3::jsonb)
            `,
            [
              审批编号,
              提交人编号,
              JSON.stringify({ targetName: 客户名称, stepName: "待区管审批" }),
            ],
          );
        }
      } else {
        await 确保客户内部Crm同步记录(client, {
          customerId,
          sourceNo: 报备?.registration_no || null,
          sourceName: 客户名称,
          regionManagerUserId: 区管销售.userId,
        });
        await 写入商机内部Crm同步记录(client, {
          opportunityId: id,
          customerId,
          sourceNo: 商机编号,
          sourceName: 读取文本(输入, ["opportunityName", "name", "商机名称"], 商机编号),
          regionManagerUserId: 区管销售.userId,
        });
      }
      if (报备?.id) {
        await client.query(
          `
          UPDATE crm.registrations
          SET updated_at = now(), row_version = row_version + 1,
              extra_json = extra_json || $2::jsonb
          WHERE id = $1
          `,
          [
            报备.id,
            JSON.stringify({
              convertedOpportunityId: id,
              convertedAt: new Date().toISOString(),
              updatedByName: 用户?.displayName || "阶段9测试账号",
            }),
          ],
        );
        await client.query(
          `
          INSERT INTO crm.registration_events (
            registration_id, event_code, from_status_code, to_status_code, actor_user_id, reason, extra_json
          )
          VALUES ($1::uuid, 'opportunity_created', 'approved', 'approved', $2::uuid, '已关联商机', $3::jsonb)
          `,
          [
            报备.id,
            用户?.userId || null,
            JSON.stringify({
              opportunityId: id,
              opportunityName: 读取文本(输入, ["name", "商机名称"], ""),
            }),
          ],
        );
      }
      await 写入审计日志(client, {
        用户,
        模块: "opportunities",
        动作: "create",
        对象类型: "opportunity",
        对象编号: id,
        对象名称: 读取文本(输入, ["name", "商机名称"], 商机编号),
        结果: "success",
        说明: `新建商机「${读取文本(输入, ["name", "商机名称"], 商机编号)}」，客户：${客户名称}，初始阶段「${阶段}」。`,
        变更后: {
          opportunityNo: 商机编号,
          name: 读取文本(输入, ["name", "商机名称"], ""),
          customerName: 客户名称,
          partnerName: 归属.partnerName,
          primaryPartnerId: 归属.primaryPartnerId || "",
          primaryPartnerName: 归属.primaryPartnerName,
          secondaryPartnerId: 归属.secondaryPartnerId || "",
          secondaryPartnerName: 归属.secondaryPartnerName,
          regionManagerUserId: 区管销售?.userId || "",
          regionManagerName: 区管销售?.displayName || "",
          region: 归属.regionName,
          sourceLeadId: 来源线索?.id || "",
          sourceLeadNo: 来源线索?.leadNo || "",
          sourceLeadName: 来源线索?.leadName || "",
          stage: 阶段,
          amount: 读取数字(输入, ["amount", "预计金额"], 0),
          businessTypeCode: 业务类型,
          linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
        },
      });
      await client.query("COMMIT");
      return this.查询详情("opportunities", id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新商机(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    await this.查询详情("opportunities", id, 用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        id: string;
        stage_code: string;
        raw_stage_name: string | null;
        status_code: string;
        partner_id: string | null;
        owner_user_id: string | null;
        region_id: string | null;
        assigned_region_manager_user_id: string | null;
        assigned_region_manager_name: string | null;
        primary_partner_id: string | null;
        partner_level_code: string | null;
        partner_name: string | null;
        primary_partner_name: string | null;
        owner_user_name: string | null;
        region_name: string | null;
        has_order: boolean;
        customer_id: string;
        customer_name: string;
        expected_amount: string | number | null;
        business_type_code: string | null;
        extra_json: Record<string, unknown>;
      }>(
        `
        SELECT o.id::text AS id, o.stage_code, o.raw_stage_name, o.status_code,
          o.partner_id::text AS partner_id,
          o.owner_user_id::text AS owner_user_id, o.region_id::text AS region_id,
          o.assigned_region_manager_user_id::text AS assigned_region_manager_user_id,
          assigned_manager.display_name AS assigned_region_manager_name,
          o.primary_partner_id::text AS primary_partner_id,
          COALESCE(NULLIF(NULLIF(p.partner_level_code, 'none'), ''), p.extra_json->>'partnerLevel', '') AS partner_level_code,
          p.partner_name AS partner_name,
          primary_partner.partner_name AS primary_partner_name,
          COALESCE(owner_user.display_name, '') AS owner_user_name,
          COALESCE(reg.region_name, '') AS region_name,
          EXISTS (
            SELECT 1
            FROM crm.orders order_row
            LEFT JOIN crm.quotes order_quote ON order_quote.id = order_row.quote_id
            WHERE order_row.deleted_at IS NULL
              AND (
                order_quote.opportunity_id = o.id
                OR (
                  COALESCE(order_row.extra_json->>'opportunityUuid', '') <> ''
                  AND pg_input_is_valid(order_row.extra_json->>'opportunityUuid', 'uuid')
                  AND (order_row.extra_json->>'opportunityUuid')::uuid = o.id
                )
              )
          ) AS has_order,
          o.customer_id::text AS customer_id, c.customer_name, o.expected_amount,
          o.business_type_code, o.extra_json
        FROM crm.opportunities o
        JOIN crm.customers c ON c.id = o.customer_id
        LEFT JOIN channel.partners p ON p.id = o.partner_id
        LEFT JOIN channel.partners primary_partner ON primary_partner.id = o.primary_partner_id
        LEFT JOIN iam.users owner_user ON owner_user.id = o.owner_user_id
        LEFT JOIN org.regions reg ON reg.id = o.region_id
        LEFT JOIN iam.users assigned_manager ON assigned_manager.id = o.assigned_region_manager_user_id
        WHERE o.id::text = $1 OR o.v2_source_id = $1 OR o.opportunity_no = $1
        LIMIT 1
        `,
        [id],
      );
      const row = 当前.rows[0];
      if (!row) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      if (
        上下文?.roleCode === "region_manager" &&
        上下文.regionId &&
        row.region_id !== 上下文.regionId
      ) {
        throw new 应用错误("V3_OPPORTUNITY_REGION_SCOPE_FORBIDDEN", "只能维护本区域的商机。", 403);
      }
      const 是渠道账号 = 是否渠道业务角色(上下文);
      if (是渠道账号 && 上下文) {
        await 校验渠道商机维护范围(client, 上下文, row.partner_id);
        await 校验渠道商机受控字段(client, 输入, row);
      }
      const 当前关联结果 = await client.query<{ product_order_id: string }>(
        `
        SELECT product_order_id::text
        FROM crm.maintenance_opportunity_product_orders
        WHERE opportunity_id = $1::uuid
        ORDER BY created_at, product_order_id
        `,
        [row.id],
      );
      const 当前关联订单标识 = 当前关联结果.rows.map((项) => 项.product_order_id);
      let 归属 = await 解析商机归属(client, 输入, 上下文, {
        partnerId: row.partner_id,
        ownerUserId: row.owner_user_id,
        regionId: row.region_id,
        primaryPartnerId: row.primary_partner_id,
        deriveExistingPrimary: false,
      });
      if (是渠道账号) {
        // 渠道账号只能维护区管销售，渠道归属、负责人和区域必须保持原值，避免编辑资料时被静默改写。
        const 当前渠道 = row.partner_id ? await 查询渠道层级快照(client, row.partner_id) : null;
        归属 = {
          ...归属,
          partnerId: row.partner_id,
          partnerName: row.partner_name || 当前渠道?.name || "",
          ownerUserId: row.owner_user_id,
          ownerUserName: row.owner_user_name || "",
          primaryPartnerId: row.primary_partner_id,
          primaryPartnerName: row.primary_partner_name || "",
          secondaryPartnerId: row.partner_level_code === "secondary" ? row.partner_id : null,
          secondaryPartnerName:
            row.partner_level_code === "secondary" ? row.partner_name || 当前渠道?.name || "" : "",
          regionId: 归属.regionId || 当前渠道?.regionId || null,
          regionName: 归属.regionName || 当前渠道?.regionName || row.region_name || "",
        };
      }
      const 请求区管销售编号 = 读取区管销售编号(输入);
      let 区管销售: {
        userId: string;
        username: string;
        displayName: string;
        regionId: string;
        regionName: string;
      } | null = null;
      if (是渠道账号) {
        const 当前区管编号 = row.assigned_region_manager_user_id || "";
        const 当前区管快照 = 当前区管编号
          ? {
              userId: 当前区管编号,
              username: "",
              displayName: row.assigned_region_manager_name || "",
              regionId: 归属.regionId || "",
              regionName: 归属.regionName || "",
            }
          : null;
        if (!请求区管销售编号 || 请求区管销售编号 === 当前区管编号) {
          区管销售 = 当前区管快照;
        } else {
          if (row.has_order) {
            throw new 应用错误(
              "V3_OPPORTUNITY_REGION_MANAGER_LOCKED_BY_ORDER",
              "该商机已创建订单，区管销售只能在订单创建前由渠道维护，请联系区管或超级管理员处理。",
              403,
            );
          }
          if (!归属.regionId) {
            throw new 应用错误(
              "V3_OPPORTUNITY_REGION_MANAGER_REGION_REQUIRED",
              "商机缺少所属区域，无法维护区管销售，请先补充商机区域。",
              400,
            );
          }
          区管销售 = await 校验区管销售账号(client, 请求区管销售编号, 归属.regionId);
        }
      } else {
        区管销售 = 请求区管销售编号
          ? await 校验区管销售账号(client, 请求区管销售编号, 归属.regionId)
          : row.assigned_region_manager_user_id
            ? await 校验区管销售账号(client, row.assigned_region_manager_user_id, 归属.regionId)
            : null;
        if (!归属.regionId && 区管销售?.regionId) {
          归属 = { ...归属, regionId: 区管销售.regionId, regionName: 区管销售.regionName };
        }
        if (区管销售 && 归属.regionId && !请求区管销售编号 && row.assigned_region_manager_user_id) {
          // 区域调整后原区管不在新区域时，必须重新选择，不能把旧负责人带到新区域。
          const 原区管仍有效 = await 校验区管销售账号(
            client,
            row.assigned_region_manager_user_id,
            归属.regionId,
          ).catch(() => null);
          if (!原区管仍有效) {
            throw new 应用错误(
              "V3_OPPORTUNITY_REGION_MANAGER_RECONFIRM_REQUIRED",
              "商机区域已变更，请重新选择新区域的区管销售。",
              400,
            );
          }
        }
      }
      const 变更原因 = 读取文本(输入, ["changeReason", "reason", "变更原因"], "");
      if (!变更原因) {
        throw new 应用错误(
          "V3_STAGE9_OPPORTUNITY_CHANGE_REASON_REQUIRED",
          "编辑商机必须填写变更原因。",
          400,
        );
      }
      if (变更原因.length > 500) {
        throw new 应用错误(
          "V3_STAGE9_OPPORTUNITY_CHANGE_REASON_INVALID",
          "变更原因不能超过500个字符。",
          400,
        );
      }
      const 阶段推进 = 校验商机阶段推进(
        row.stage_code,
        读取文本(输入, ["stage", "阶段"], row.stage_code),
      );
      const 阶段 = 商机阶段落库编码(阶段推进.目标阶段);
      const 状态 = 规范商机状态(阶段);
      const 跟进字段 = ["followup", "content", "跟进内容"];
      const 提交了跟进字段 = 跟进字段.some((字段) =>
        Object.prototype.hasOwnProperty.call(输入, 字段),
      );
      const content = 读取文本(输入, 跟进字段, "").trim();
      if (提交了跟进字段 && !content) {
        throw new 应用错误("V3_OPPORTUNITY_FOLLOWUP_CONTENT_REQUIRED", "请填写本次沟通内容。", 400);
      }
      if (content.length > 2000) {
        throw new 应用错误(
          "V3_OPPORTUNITY_FOLLOWUP_CONTENT_TOO_LONG",
          "本次沟通内容不能超过 2000 个字符。",
          400,
        );
      }
      const 跟进方式 = 读取文本(输入, ["followupMethod", "跟进方式", "沟通方式"], "");
      const 下一步计划 = 读取文本(输入, ["nextStep", "下一步计划"], "");
      const 跟进附件 = 读取商机跟进附件(输入);
      const 客户名称 = 读取文本(输入, ["customer", "customerName", "客户名称"], "");
      const customerId = 客户名称
        ? (await 查询或创建客户(client, 客户名称, 输入, 用户)).customerId
        : row.customer_id;
      const 业务类型 = 读取业务类型(
        输入,
        undefined,
        规范业务类型(row.business_type_code, "product"),
      );
      const 输入关联订单标识 = 读取关联产品订单标识(输入);
      const 关联订单标识 =
        业务类型 === "maintenance"
          ? 输入关联订单标识.length
            ? 输入关联订单标识
            : 当前关联订单标识
          : [];
      const 关联产品订单 =
        业务类型 === "maintenance"
          ? await 校验维保产品订单关联(client, customerId, 关联订单标识, "opportunity")
          : [];
      const 扩展输入 = { ...输入 };
      delete 扩展输入.changeReason;
      delete 扩展输入.reason;
      delete 扩展输入["变更原因"];
      const 变更前 = {
        name: 读取文本(row.extra_json, ["name"], ""),
        customer: row.customer_name,
        amount: Number(row.expected_amount || 0),
        expectedClose: 读取文本(row.extra_json, ["expectedClose"], ""),
        stage: row.stage_code,
        partnerId: row.partner_id || "",
        primaryPartnerId:
          row.primary_partner_id ||
          (row.partner_level_code === "primary" ? row.partner_id || "" : ""),
        secondaryPartnerId: row.partner_level_code === "secondary" ? row.partner_id || "" : "",
        regionManagerUserId: row.assigned_region_manager_user_id || "",
        ownerUserId: row.owner_user_id || "",
        regionId: row.region_id || "",
        businessTypeCode: 规范业务类型(row.business_type_code, "product"),
        linkedProductOrderIds: 当前关联订单标识,
      };
      const 变更后 = {
        name: 读取文本(输入, ["name", "商机名称"], 变更前.name),
        customer: 客户名称 || 变更前.customer,
        amount:
          输入.amount !== undefined || 输入["预计金额"] !== undefined
            ? 读取数字(输入, ["amount", "预计金额"], 变更前.amount)
            : 变更前.amount,
        expectedClose:
          输入.expectedClose !== undefined
            ? 读取文本(输入, ["expectedClose"], "")
            : 变更前.expectedClose,
        stage: 阶段,
        partnerId: 归属.partnerId || "",
        primaryPartnerId: 归属.primaryPartnerId || "",
        secondaryPartnerId: 归属.secondaryPartnerId || "",
        regionManagerUserId: 区管销售?.userId || "",
        ownerUserId: 归属.ownerUserId || "",
        regionId: 归属.regionId || "",
        businessTypeCode: 业务类型,
        linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
      };
      const 变更字段 = Object.keys(变更后).filter(
        (字段) =>
          String(变更前[字段 as keyof typeof 变更前]) !==
          String(变更后[字段 as keyof typeof 变更后]),
      );
      if (content) 变更字段.push("followup");
      const 普通变更字段 = 变更字段.filter((字段) => 字段 !== "stage" && 字段 !== "followup");
      await client.query(
        `
        UPDATE crm.opportunities
        SET
          customer_id = $2::uuid,
          partner_id = $3::uuid,
          owner_user_id = $4::uuid,
          region_id = $5::uuid,
          assigned_region_manager_user_id = $6::uuid,
          primary_partner_id = $7::uuid,
          stage_code = $8,
          raw_stage_name = $9,
          status_code = $10,
          expected_amount = $11,
          business_type_code = $12,
          updated_at = now(),
          row_version = row_version + 1,
          extra_json = extra_json || $13::jsonb
        WHERE id::text = $1 OR v2_source_id = $1 OR opportunity_no = $1
        `,
        [
          id,
          customerId,
          归属.partnerId,
          归属.ownerUserId,
          归属.regionId,
          区管销售?.userId || null,
          归属.primaryPartnerId,
          阶段,
          阶段,
          状态,
          变更后.amount,
          业务类型,
          JSON.stringify({
            ...扩展输入,
            businessTypeCode: 业务类型,
            businessTypeName: 业务类型中文(业务类型),
            linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
            linkedProductOrders: 关联产品订单,
            ...(客户名称 ? { customer: 客户名称, customerName: 客户名称 } : {}),
            partnerId: 归属.partnerId || "",
            assignedPartnerId: 归属.partnerId || "",
            partnerName: 归属.partnerName,
            assignedPartnerName: 归属.partnerName,
            primaryPartnerId: 归属.primaryPartnerId || "",
            primaryPartnerName: 归属.primaryPartnerName,
            secondaryPartnerId: 归属.secondaryPartnerId || "",
            secondaryPartnerName: 归属.secondaryPartnerName,
            assignedRegionManagerUserId: 区管销售?.userId || "",
            assignedRegionManagerName: 区管销售?.displayName || "",
            ownerUserId: 归属.ownerUserId || "",
            assignedStaffId: 归属.ownerUserId || "",
            assignedStaffName: 归属.ownerUserName,
            region: 归属.regionName || 读取文本(输入, ["region", "区域"], ""),
            stage: 阶段,
            ...(content
              ? {
                  followup: content,
                  followupMethod: 跟进方式,
                  nextStep: 下一步计划,
                }
              : {}),
            updatedByName: 用户?.displayName || "阶段9测试账号",
          }),
        ],
      );
      if (变更字段.length > 0) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "opportunities",
          动作: "opportunity.updated",
          对象类型: "opportunity",
          对象编号: row.id,
          对象名称: 变更后.name || 变更前.name || row.id,
          结果: "success",
          说明: `商机编辑：${变更原因}`,
          变更前,
          变更后: {
            ...变更后,
            changedFields: 变更字段,
            changeReason: 变更原因,
            followup: content || undefined,
            followupAttachmentNames: 跟进附件.map((项) => 项.文件名),
          },
        });
      }
      if (变更前.regionManagerUserId !== 变更后.regionManagerUserId) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "opportunities",
          动作: "opportunity.region_manager_changed",
          对象类型: "opportunity",
          对象编号: row.id,
          对象名称: 变更后.name || 变更前.name || row.id,
          结果: "success",
          说明: `商机区管销售已变更：${变更原因}`,
          变更前: {
            assignedRegionManagerUserId: 变更前.regionManagerUserId,
            assignedRegionManagerName: row.assigned_region_manager_name || "",
          },
          变更后: {
            assignedRegionManagerUserId: 变更后.regionManagerUserId,
            assignedRegionManagerName: 区管销售?.displayName || "",
            changeReason: 变更原因,
          },
        });
      }
      if (
        变更前.primaryPartnerId !== 变更后.primaryPartnerId ||
        变更前.secondaryPartnerId !== 变更后.secondaryPartnerId
      ) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "opportunities",
          动作: "opportunity.channel_changed",
          对象类型: "opportunity",
          对象编号: row.id,
          对象名称: 变更后.name || 变更前.name || row.id,
          结果: "success",
          说明: `商机渠道归属已变更：${变更原因}`,
          变更前: {
            primaryPartnerId: 变更前.primaryPartnerId,
            secondaryPartnerId: 变更前.secondaryPartnerId,
            partnerId: row.partner_id || "",
          },
          变更后: {
            primaryPartnerId: 变更后.primaryPartnerId,
            secondaryPartnerId: 变更后.secondaryPartnerId,
            primaryPartnerName: 归属.primaryPartnerName,
            secondaryPartnerName: 归属.secondaryPartnerName,
            partnerId: 归属.partnerId || "",
            partnerName: 归属.partnerName,
            changeReason: 变更原因,
          },
        });
      }
      if (变更前.ownerUserId !== 变更后.ownerUserId) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "opportunities",
          动作: "opportunity.owner_changed",
          对象类型: "opportunity",
          对象编号: row.id,
          对象名称: 变更后.name || 变更前.name || row.id,
          结果: "success",
          说明: `商机跟进员工已变更：${变更原因}`,
          变更前: {
            ownerUserId: 变更前.ownerUserId,
          },
          变更后: {
            ownerUserId: 变更后.ownerUserId,
            ownerUserName: 归属.ownerUserName,
            changeReason: 变更原因,
          },
        });
      }
      await client.query(
        `DELETE FROM crm.maintenance_opportunity_product_orders WHERE opportunity_id = $1::uuid`,
        [row.id],
      );
      if (关联产品订单.length) {
        for (const 订单 of 关联产品订单) {
          await client.query(
            `
            INSERT INTO crm.maintenance_opportunity_product_orders (
              opportunity_id, product_order_id, created_by_user_id
            )
            VALUES ($1::uuid, $2::uuid, $3::uuid)
            ON CONFLICT DO NOTHING
            `,
            [row.id, 订单.id, await 查询操作人编号(client, 用户)],
          );
        }
      }
      if (归属.ownerUserId && 归属.ownerUserId !== row.owner_user_id) {
        await 写入审计日志(client, {
          用户,
          操作者编号: 上下文?.userId || 用户?.userId,
          模块: "opportunities",
          动作: "opportunity.owner_transferred",
          对象类型: "opportunity",
          对象编号: row.id,
          对象名称: 变更后.name || 变更前.name || row.id,
          结果: "success",
          说明: "商机负责人已转移。",
          变更前: { ownerUserId: row.owner_user_id || "" },
          变更后: { ownerUserId: 归属.ownerUserId, ownerUserName: 归属.ownerUserName },
        });
        await 通知负责人转移(client, {
          目标类型: "opportunity",
          目标编号: row.id,
          目标名称: 变更后.name || 变更前.name || row.id,
          新负责人编号: 归属.ownerUserId,
          操作人: 用户,
        });
      }
      if (变更前.stage !== 变更后.stage) {
        // 阶段历史是商机阶段推进的正式留痕，供商机详情与审计核对「谁在什么时候推进到哪个阶段」。
        await client.query(
          `
          INSERT INTO crm.opportunity_stage_history (
            opportunity_id, from_stage_code, to_stage_code, raw_stage_name, actor_user_id
          )
          VALUES ($1::uuid, $2, $3, $4, $5::uuid)
          `,
          [
            row.id,
            变更前.stage || null,
            变更后.stage,
            变更后.stage,
            await 查询操作人编号(client, 用户),
          ],
        );
      }
      if (content) {
        const 操作人编号 = await 查询操作人编号(client, 用户);
        const 跟进结果 = await client.query<{ id: string }>(
          `
          INSERT INTO crm.opportunity_followups (
            opportunity_id, actor_user_id, followup_at, content, next_action_at, extra_json
          )
          VALUES (
            $1::uuid, $2::uuid, now(), $3, NULL, $4::jsonb
          )
          RETURNING id::text AS id
          `,
          [
            row.id,
            操作人编号,
            content,
            JSON.stringify({
              method: 跟进方式,
              stage: 阶段,
              nextStep: 下一步计划,
              attachments: 跟进附件,
              actorName: 用户?.displayName || "阶段9测试账号",
            }),
          ],
        );
        const 跟进编号 = 跟进结果.rows[0]?.id;
        if (跟进编号) {
          await 写入商机跟进Webhook事件(client, {
            opportunityId: row.id,
            followupId: 跟进编号,
            user: 用户,
            changeReason: 变更原因,
          });
        }
      }
      if (普通变更字段.length) {
        await 写入商机Webhook事件(client, {
          eventType: "crm.opportunity.updated",
          opportunityId: row.id,
          user: 用户,
          changeReason: 变更原因,
          changedFields: 普通变更字段,
        });
      }
      if (变更前.stage !== 变更后.stage) {
        await 写入商机Webhook事件(client, {
          eventType: "crm.opportunity.stage.changed",
          opportunityId: row.id,
          user: 用户,
          changeReason: 变更原因,
          changedFields: ["stage"],
        });
      }
      if (row.status_code !== 状态 && 状态 === "won") {
        await 写入商机Webhook事件(client, {
          eventType: "crm.opportunity.won",
          opportunityId: row.id,
          user: 用户,
          changeReason: 变更原因,
        });
      }
      if (row.status_code !== 状态 && 状态 === "lost") {
        await 写入商机Webhook事件(client, {
          eventType: "crm.opportunity.lost",
          opportunityId: row.id,
          user: 用户,
          changeReason: 变更原因,
        });
      }
      await client.query("COMMIT");
      return this.查询详情("opportunities", id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 试算报价(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null = null,
    选项: { 应用价格调整?: boolean } = {},
  ): Promise<报价试算结果> {
    const endpoints = 读取报价端点数量(输入);
    const productIds = 读取文本数组(输入, ["productIds", "products", "产品编号"]);
    const 硬件输入 = 规范硬件数量输入(输入);
    const hardwareIds = 硬件输入.hardwareIds;
    const hardwareItems = 硬件输入.hardwareItems;
    const ids = [...productIds, ...hardwareItems.map((项) => 项.productId)];
    const rows =
      ids.length > 0
        ? await this.pool.query<{
            id: string;
            v2_source_id: string | null;
            legacy_id: string | null;
            business_code: string | null;
            名称: string;
            类型: string;
            产品引用类型: "feature" | "hardware" | "package";
            单价: string | number;
            unit_name: string | null;
            category_code: string | null;
            product_type_code: string | null;
            module_code: string | null;
          }>(
            `
            SELECT f.id::text, f.v2_source_id, f.extra_json->>'id' AS legacy_id,
              f.feature_code AS business_code,
              f.feature_name AS "名称", '功能模块' AS "类型", 'feature'::text AS "产品引用类型",
              f.list_price AS "单价", f.unit_name,
              c.category_code, c.product_type_code, m.module_code
            FROM catalog.product_features f
            LEFT JOIN catalog.product_modules m ON m.id = f.module_id
            LEFT JOIN catalog.product_categories c ON c.id = m.category_id
            WHERE (f.id::text = ANY($1) OR f.v2_source_id = ANY($1) OR f.feature_code = ANY($1))
              AND f.status_code <> 'archived'
              AND COALESCE(m.status_code, '') <> 'archived'
              AND COALESCE(c.status_code, '') <> 'archived'
            UNION ALL
            SELECT h.id::text, h.v2_source_id, NULL::text AS legacy_id,
              h.hardware_code AS business_code,
              h.hardware_name AS "名称", '硬件产品' AS "类型", 'hardware'::text AS "产品引用类型",
              h.list_price AS "单价", h.unit_name, NULL::text AS category_code,
              'hardware'::text AS product_type_code, NULL::text AS module_code
            FROM catalog.hardware_products h
            WHERE (h.id::text = ANY($1) OR h.v2_source_id = ANY($1) OR h.hardware_code = ANY($1))
              AND h.status_code <> 'archived'
            UNION ALL
            SELECT p.id::text, p.v2_source_id, NULL::text AS legacy_id,
              p.package_code AS business_code,
              p.package_name AS "名称", '产品套餐' AS "类型", 'package'::text AS "产品引用类型",
              p.list_price AS "单价", NULL::text AS unit_name, NULL::text AS category_code,
              NULL::text AS product_type_code, NULL::text AS module_code
            FROM catalog.product_packages p
            WHERE (p.id::text = ANY($1) OR p.v2_source_id = ANY($1) OR p.package_code = ANY($1))
              AND p.status_code <> 'archived'
            `,
            [ids],
          )
        : { rows: [] };
    const 硬件数量 = new Map<string, number>();
    for (const 行 of rows.rows) {
      if (行.产品引用类型 !== "hardware") continue;
      const 输入项 = hardwareItems.find((项) =>
        [行.id, 行.v2_source_id, 行.business_code].filter(Boolean).includes(项.productId),
      );
      if (!输入项) continue;
      if (硬件数量.has(行.id))
        throw new 应用错误("V3_QUOTE_HARDWARE_DUPLICATED", "同一硬件型号不能重复提交。", 400);
      硬件数量.set(行.id, 输入项.quantity);
    }
    const 逐项数量 = 读取逐项数量输入(输入);
    const items: 报价试算结果["items"] = rows.rows.map((项) => {
      const 单价 = Number(项.单价) || 0;
      const 是标准维保 = 是标准维保服务({
        v2SourceId: 项.v2_source_id,
        业务编码: 项.business_code,
        额外标识: 项.legacy_id,
      });
      const 数量 =
        硬件数量.get(项.id) ??
        取逐项数量(项, 逐项数量) ??
        (是标准维保
          ? 标准维保默认月数
          : String(项.unit_name || "").includes("端点")
            ? endpoints
            : 1);
      const itemTypeCode = (
        项.产品引用类型 === "hardware"
          ? "hardware"
          : 项.category_code === "CAT-MAINTENANCE" || 项.product_type_code === "service"
            ? "service"
            : 项.product_type_code === "software"
              ? "software"
              : "unknown"
      ) as "software" | "hardware" | "service" | "unknown";
      return {
        id: 项.id,
        名称: 项.名称,
        类型: 项.类型,
        产品引用类型: 项.产品引用类型,
        itemTypeCode,
        categoryCode: 项.category_code || "",
        productTypeCode: 项.product_type_code || "",
        数量,
        单价,
        publicUnitPrice: 单价,
        小计: 单价 * 数量,
        extraJson: {
          ...(项.产品引用类型 === "hardware"
            ? { hardwareQuantityVersion: "hardware-items-v1" }
            : {}),
          categoryCode: 项.category_code || "",
          productTypeCode: 项.product_type_code || "",
          pricingBasis: {
            catalogId: 项.id,
            catalogCode: 项.business_code || 项.v2_source_id || 项.id,
            catalogUnitPrice: 单价,
            quantity: 数量,
          },
        },
      };
    });
    // 套餐按固定套餐价计入报价，但明细必须展开为实际包含的功能和硬件，避免试算只显示套餐名称。
    const 套餐编号 = rows.rows.filter((项) => 项.产品引用类型 === "package").map((项) => 项.id);
    if (套餐编号.length) {
      const 套餐明细 = await this.pool.query<{
        package_id: string;
        product_ref_type: string;
        product_name: string | null;
        quantity: string | number;
        status_code: string | null;
      }>(
        `
        SELECT pi.package_id::text AS package_id, pi.product_ref_type,
          COALESCE(f.feature_name, h.hardware_name, '未知组成项') AS product_name,
          pi.quantity,
          COALESCE(f.status_code, h.status_code) AS status_code
        FROM catalog.package_items pi
        LEFT JOIN catalog.product_features f
          ON pi.product_ref_type = 'feature' AND f.id = pi.product_ref_id
        LEFT JOIN catalog.hardware_products h
          ON pi.product_ref_type = 'hardware' AND h.id = pi.product_ref_id
        WHERE pi.package_id = ANY($1::uuid[])
        ORDER BY pi.package_id, pi.sort_order, pi.id
        `,
        [套餐编号],
      );
      const 明细映射 = new Map<
        string,
        Array<{ 类型: "feature" | "hardware"; 名称: string; 数量: number; 状态: string }>
      >();
      for (const 明细 of 套餐明细.rows) {
        if (明细.product_ref_type !== "feature" && 明细.product_ref_type !== "hardware") continue;
        const 列表 = 明细映射.get(明细.package_id) || [];
        列表.push({
          类型: 明细.product_ref_type,
          名称: 明细.product_name || "未知组成项",
          数量: Number(明细.quantity) || 1,
          状态: 明细.status_code || "",
        });
        明细映射.set(明细.package_id, 列表);
      }
      for (const 项目 of items) {
        if (项目.产品引用类型 !== "package") continue;
        项目.extraJson = {
          ...(项目.extraJson || {}),
          packageItems: 明细映射.get(项目.id) || [],
        };
      }
    }
    const 定价上下文 = await this.解析试算定价上下文(输入, 用户);
    const 行映射 = new Map(rows.rows.map((项) => [项.id, 项]));
    const 标准维保项目 = items.find((项目) => {
      const 行 = 行映射.get(项目.id);
      return Boolean(
        行 &&
        是标准维保服务({
          v2SourceId: 行.v2_source_id,
          业务编码: 行.business_code,
          额外标识: 行.legacy_id,
        }),
      );
    });
    const 渠道价格参考 = { 标准价: 0, 区域覆盖价: 0, 一级: 0, 二级: 0 };
    const 调价参考: 报价调价参考项[] = [];
    const 分层金额 = new Map<
      string,
      { 标准: number; 区域: number; 当前: number; 一级: number; 二级: number }
    >();
    let 标准维保产品配置: 产品定价配置行 | null = null;
    for (const 项目 of items) {
      if (!项目.产品引用类型) {
        调价参考.push({
          standardUnitPrice: 项目.单价,
          primaryUnitPrice: 项目.单价,
          secondaryUnitPrice: 项目.单价,
        });
        continue;
      }
      const 产品配置 = await 读取产品定价配置(this.pool, 项目.产品引用类型, 项目.id);
      if (!产品配置) {
        调价参考.push({
          standardUnitPrice: 项目.单价,
          primaryUnitPrice: 项目.单价,
          secondaryUnitPrice: 项目.单价,
        });
        continue;
      }
      const 定价明细 = 计算产品定价明细(产品配置, 项目.数量, 定价上下文);
      const 一级定价 = 计算产品定价明细(产品配置, 项目.数量, {
        region: 定价上下文.region ?? "",
        partnerLevel: "primary",
      });
      const 二级定价 = 计算产品定价明细(产品配置, 项目.数量, {
        region: 定价上下文.region ?? "",
        partnerLevel: "secondary",
      });
      if (项目 === 标准维保项目) {
        标准维保产品配置 = 产品配置;
        调价参考.push({
          standardUnitPrice: 定价明细.标准单价,
          primaryUnitPrice: 一级定价.最终单价,
          secondaryUnitPrice: 二级定价.最终单价,
        });
        continue;
      }
      项目.定价明细 = 定价明细;
      项目.extraJson = {
        ...(项目.extraJson || {}),
        pricingBreakdown: 定价明细,
      };
      if (定价明细.最终单价 > 0) {
        项目.单价 = 定价明细.最终单价;
        项目.publicUnitPrice = 定价明细.最终单价;
        项目.小计 = Math.round(定价明细.最终单价 * 项目.数量 * 100) / 100;
      }
      渠道价格参考.标准价 += 定价明细.标准单价 * 项目.数量;
      渠道价格参考.区域覆盖价 += (定价明细.区域覆盖单价 ?? 定价明细.标准单价) * 项目.数量;
      渠道价格参考.一级 += 一级定价.最终单价 * 项目.数量;
      渠道价格参考.二级 += 二级定价.最终单价 * 项目.数量;
      const 行 = 行映射.get(项目.id);
      if (行?.module_code) {
        分层金额.set(项目.id, {
          标准: 定价明细.标准单价 * 项目.数量,
          区域: (定价明细.区域覆盖单价 ?? 定价明细.标准单价) * 项目.数量,
          当前: 定价明细.最终单价 * 项目.数量,
          一级: 一级定价.最终单价 * 项目.数量,
          二级: 二级定价.最终单价 * 项目.数量,
        });
      }
      调价参考.push({
        standardUnitPrice: 定价明细.标准单价,
        primaryUnitPrice: 一级定价.最终单价,
        secondaryUnitPrice: 二级定价.最终单价,
      });
    }
    if (标准维保项目 && 标准维保产品配置) {
      const 计费基数: 标准维保计费基数[] = [];
      for (const 项目 of items) {
        if (项目 === 标准维保项目) continue;
        const 行 = 行映射.get(项目.id);
        const 金额 = 分层金额.get(项目.id);
        if (!行?.module_code || !金额) continue;
        计费基数.push({
          模块编码: 行.module_code,
          功能标识: [行.id, 行.v2_source_id, 行.business_code, 行.legacy_id],
          标准金额: 金额.标准,
          区域金额: 金额.区域,
          当前金额: 金额.当前,
          一级金额: 金额.一级,
          二级金额: 金额.二级,
        });
      }
      const 维保金额 = 计算标准维保金额(
        计费基数,
        解析标准维保费率配置(标准维保产品配置.extra_json),
        标准维保项目.数量,
      );
      标准维保项目.数量 = 维保金额.月数;
      标准维保项目.单价 = 维保金额.当前单价;
      标准维保项目.publicUnitPrice = 维保金额.当前单价;
      标准维保项目.小计 = 维保金额.当前;
      标准维保项目.定价明细 = {
        标准单价: 维保金额.标准单价,
        区域覆盖单价: 维保金额.区域单价,
        渠道比例: null,
        最终单价: 维保金额.当前单价,
        命中说明: [`标准维保服务按其他软件模块金额计提，${维保金额.月数} 个月`],
        规则版本: `STD-MAINTENANCE-${crypto
          .createHash("sha256")
          .update(JSON.stringify({ 计费基数, 月数: 维保金额.月数 }), "utf8")
          .digest("hex")
          .slice(0, 12)
          .toUpperCase()}`,
        规则生效时间: "",
      };
      标准维保项目.extraJson = {
        ...(标准维保项目.extraJson || {}),
        pricingBreakdown: 标准维保项目.定价明细,
        standardMaintenanceMonths: 维保金额.月数,
      };
      渠道价格参考.标准价 += 维保金额.标准;
      渠道价格参考.区域覆盖价 += 维保金额.区域;
      渠道价格参考.一级 += 维保金额.一级;
      渠道价格参考.二级 += 维保金额.二级;
      const 维保参考序号 = items.indexOf(标准维保项目);
      if (维保参考序号 >= 0) {
        调价参考[维保参考序号] = {
          standardUnitPrice: 维保金额.标准单价,
          primaryUnitPrice: 维保金额.一级单价,
          secondaryUnitPrice: 维保金额.二级单价,
        };
      }
    }
    let total = Math.round(items.reduce((合计, 项) => 合计 + 项.小计, 0) * 100) / 100;
    const 报价类型 = 解析报价类型(
      读取文本(输入, ["quoteTypeCode", "quoteType", "报价类型"], "channel_distribution"),
    );
    const 调价请求 = 解析报价价格调整(输入);
    let 价格调整: 报价调价信息 | undefined;
    if (报价类型 === "standard") {
      if (调价请求) {
        throw new 应用错误(
          "V3_QUOTE_PRICE_ADJUST_STANDARD_FORBIDDEN",
          "标准产品报价不参与折扣调整，订单价格由区管在审批环节补充。",
          400,
        );
      }
    } else if (用户) {
      const 当前用户 = await this.解析当前用户上下文(用户);
      const 操作人: 报价调价操作人 | null = 当前用户
        ? {
            username: 当前用户.username,
            displayName: 当前用户.displayName,
            roleCode: 当前用户.roleCode,
            regionName: 当前用户.regionName,
          }
        : null;
      if (调价请求) 校验报价调价权限(操作人, String(定价上下文.region ?? ""));
      const 报价编号 = 读取文本(输入, ["quoteId", "报价编号"], "");
      let 历史保留金额 = 0;
      if (操作人 && !是否渠道业务角色(当前用户) && 报价编号) {
        const 已存金额 = await this.pool.query<{ total_amount: string | number | null }>(
          "SELECT total_amount FROM crm.quotes WHERE id::text = $1 LIMIT 1",
          [报价编号],
        );
        const 金额值 = Number(已存金额.rows[0]?.total_amount);
        if (Number.isFinite(金额值) && 金额值 > 0) 历史保留金额 = 金额值;
      }
      if (操作人 && !是否渠道业务角色(当前用户)) {
        if (调价请求 && 选项.应用价格调整 !== false) {
          const 调价结果 = 应用报价价格调整(
            items,
            调价参考,
            调价请求,
            操作人,
            String(定价上下文.region ?? ""),
            { 历史保留金额 },
          );
          total = 调价结果.总额;
          价格调整 = 调价结果.信息;
        } else {
          价格调整 = 应用报价价格调整(
            items,
            调价参考,
            null,
            操作人,
            String(定价上下文.region ?? ""),
          ).信息;
        }
      } else if (操作人) {
        // 渠道端编辑已调价报价时，重新试算必须沿用内部已保存的折扣，不能把规则价直接展示给渠道。
        const 渠道编号 = 当前用户?.partnerIds.filter(Boolean) || [];
        if (!调价请求 && 选项.应用价格调整 !== false && 报价编号 && 渠道编号.length) {
          const 已存 = await this.pool.query<{
            total_amount: string | number | null;
            extra_json: Record<string, unknown> | null;
          }>(
            `SELECT total_amount, extra_json FROM crm.quotes
              WHERE id::text = $1 AND partner_id = ANY($2::uuid[])
              LIMIT 1`,
            [报价编号, 渠道编号],
          );
          const 已存调价 = (已存.rows[0]?.extra_json?.priceAdjustment || {}) as Record<
            string,
            unknown
          >;
          const 保留请求 = 已存调价.已调整 === true ? 读取已存报价调价请求(已存调价) : null;
          if (保留请求) {
            const 保留结果 = 应用报价价格调整(
              items,
              调价参考,
              保留请求,
              null,
              String(定价上下文.region ?? ""),
              {
                跳过权限校验: true,
                历史保留金额: Number(已存.rows[0]?.total_amount) || 0,
              },
            );
            total = 保留结果.总额;
            价格调整 = {
              ...保留结果.信息,
              操作人: String(已存调价.操作人 || ""),
              操作人角色: String(已存调价.操作人角色 || ""),
            };
          }
        }
      }
    }
    const 工作量 = await this.计算数据库工作量(ids, endpoints);
    const 渠道层级 = String(定价上下文.partnerLevel ?? "");
    return {
      endpoints,
      productIds,
      hardwareIds,
      hardwareItems,
      items,
      total,
      workloadDays: 工作量.workloadDays,
      workloadSummary: 工作量.workloadSummary,
      定价上下文: {
        区域: String(定价上下文.region ?? ""),
        渠道层级,
        渠道层级名称:
          渠道层级 === "primary"
            ? "一级渠道商"
            : 渠道层级 === "secondary"
              ? "二级渠道商"
              : "无分销等级",
        等级价系数: 渠道层级 === "primary" ? 100 : 渠道层级 === "secondary" ? 110 : null,
      },
      渠道价格参考: {
        标准价: Math.round(渠道价格参考.标准价 * 100) / 100,
        区域覆盖价: Math.round(渠道价格参考.区域覆盖价 * 100) / 100,
        一级: Math.round(渠道价格参考.一级 * 100) / 100,
        二级: Math.round(渠道价格参考.二级 * 100) / 100,
      },
      ...(价格调整 ? { 价格调整 } : {}),
    };
  }

  /** 试算预览与创建/更新报价保持同一取价口径：区域覆盖价 → 渠道等级价 → 阶梯价 → 固定价。 */
  private async 解析试算定价上下文(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null = null,
  ): Promise<订单重提定价上下文> {
    const 上下文: 订单重提定价上下文 = {
      region: 读取文本(输入, ["region", "区域"], ""),
    };
    const 商机编号 = 读取文本(输入, ["opportunityId", "oppId", "商机编号"], "");
    if (商机编号) {
      const result = await this.pool.query<{
        partner_level_code: string | null;
        partner_extra_json: Record<string, unknown> | null;
        region_name: string | null;
      }>(
        `
        SELECT p.partner_level_code, p.extra_json AS partner_extra_json,
          COALESCE(reg.region_name, p.extra_json->>'region', '') AS region_name
        FROM crm.opportunities o
        LEFT JOIN channel.partners p ON p.id = o.partner_id
        LEFT JOIN org.regions reg ON reg.id = p.region_id
        WHERE o.id::text = $1 OR o.v2_source_id = $1 OR o.opportunity_no = $1
        LIMIT 1
        `,
        [商机编号],
      );
      const 行 = result.rows[0];
      if (!行) return 上下文;
      const 渠道扩展 = 行.partner_extra_json || {};
      上下文.partnerLevel =
        行.partner_level_code && 行.partner_level_code !== "none"
          ? 行.partner_level_code
          : 读取文本(渠道扩展, ["partnerLevel", "level"], "");
      上下文.region = 上下文.region || 行.region_name || "";
      return 上下文;
    }

    // 快速报价不关联商机，必须由服务端按当前登录账号解析区域和渠道层级。
    // 渠道用户提交的 region 一律不可信，避免通过改请求参数读取其他区域价格。
    const 用户定价 = await this.解析用户试算定价上下文(用户);
    if (!用户定价) return 上下文;
    if (用户定价.是渠道用户) {
      上下文.region = 用户定价.region;
      上下文.partnerLevel = 用户定价.partnerLevel;
      上下文.partnerId = 用户定价.partnerId;
      return 上下文;
    }
    上下文.region = 上下文.region || 用户定价.region;
    return 上下文;
  }

  /** 解析当前账号的渠道归属；内部管理员只取所属区域，不注入渠道层级。 */
  private async 解析用户试算定价上下文(用户: 当前业务用户 | null): Promise<{
    是渠道用户: boolean;
    partnerId: string | null;
    partnerLevel: string;
    region: string;
  } | null> {
    if (!用户) return null;
    const 当前用户 = await this.解析当前用户上下文(用户);
    if (!当前用户) return null;
    const 是渠道用户 =
      ["partner_admin", "staff"].includes(当前用户.roleCode) ||
      当前用户.dataScopeCode === "partner";
    if (!是渠道用户) {
      return {
        是渠道用户: false,
        partnerId: null,
        partnerLevel: "",
        region: 当前用户.regionName || "",
      };
    }

    const 伙伴编号 = 当前用户.partnerIds.filter(Boolean);
    const 伙伴外部编号 = 当前用户.partnerExternalIds.filter(Boolean);
    if (!伙伴编号.length && !伙伴外部编号.length) {
      return {
        是渠道用户: true,
        partnerId: null,
        partnerLevel: "",
        region: 当前用户.regionName || "",
      };
    }

    const result = await this.pool.query<{
      id: string;
      partner_level_code: string | null;
      partner_extra_json: Record<string, unknown> | null;
      region_name: string | null;
    }>(
      `
      SELECT p.id::text AS id, p.partner_level_code, p.extra_json AS partner_extra_json,
        COALESCE(reg.region_name, p.extra_json->>'region', '') AS region_name
      FROM channel.partners p
      LEFT JOIN org.regions reg ON reg.id = p.region_id
      WHERE p.status_code = 'active'
        AND (
          (cardinality($1::uuid[]) > 0 AND p.id = ANY($1::uuid[]))
          OR (
            cardinality($2::text[]) > 0
            AND (p.v2_source_id = ANY($2::text[]) OR p.partner_code = ANY($2::text[]))
          )
        )
      ORDER BY
        CASE WHEN p.partner_level_code IN ('primary', 'secondary') THEN 0 ELSE 1 END,
        p.created_at,
        p.id
      LIMIT 1
      `,
      [伙伴编号, 伙伴外部编号],
    );
    const 行 = result.rows[0];
    const 渠道扩展 = 行?.partner_extra_json || {};
    const 渠道层级 =
      行?.partner_level_code && 行.partner_level_code !== "none"
        ? 行.partner_level_code
        : 读取文本(渠道扩展, ["partnerLevel", "level"], "");
    return {
      是渠道用户: true,
      partnerId: 行?.id || null,
      partnerLevel: 渠道层级,
      region: 行?.region_name || 当前用户.regionName || "",
    };
  }

  public async 创建报价(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 当前用户上下文 = await this.解析当前用户上下文(用户);
    const 调价操作人: 报价调价操作人 | null = 当前用户上下文
      ? {
          username: 当前用户上下文.username,
          displayName: 当前用户上下文.displayName,
          roleCode: 当前用户上下文.roleCode,
          regionName: 当前用户上下文.regionName,
        }
      : null;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const opportunityId = 读取文本(输入, ["opportunityId", "oppId", "商机编号"], "");
      const opp = await client.query<{
        id: string;
        customer_id: string | null;
        partner_id: string | null;
        owner_user_id: string | null;
        owner_username: string | null;
        status_code: string;
        stage_code: string;
        opportunity_region_id: string | null;
        opportunity_no: string | null;
        customer_name: string | null;
        business_type_code: string | null;
        approval_status_code: string;
      }>(
        `
        SELECT o.id, o.customer_id, o.partner_id, o.owner_user_id, u.username::text AS owner_username,
          o.status_code, o.stage_code, o.region_id::text AS opportunity_region_id,
          o.opportunity_no, c.customer_name, o.business_type_code, o.approval_status_code
        FROM crm.opportunities o
        LEFT JOIN iam.users u ON u.id = o.owner_user_id
        LEFT JOIN crm.customers c ON c.id = o.customer_id
        WHERE (o.id::text = $1 OR o.v2_source_id = $1 OR o.opportunity_no = $1)
          AND o.deleted_at IS NULL
          AND (c.id IS NULL OR c.deleted_at IS NULL)
        LIMIT 1
        `,
        [opportunityId],
      );
      const 商机 = opp.rows[0];
      if (商机 && (商机.status_code === "cancelled" || 商机.stage_code === "cancelled")) {
        throw new 应用错误(
          "V3_STAGE9_CANCELLED_OPPORTUNITY_QUOTE_FORBIDDEN",
          "已取消的商机不能创建报价单。",
          409,
        );
      }
      if (商机 && 商机.approval_status_code !== "approved") {
        throw new 应用错误(
          "V3_OPPORTUNITY_APPROVAL_REQUIRED",
          "商机尚未通过区管审批，不能创建报价单。",
          409,
        );
      }
      const 报价渠道编号 = [商机?.partner_id];
      if (!商机 && 是否渠道业务角色(当前用户上下文)) {
        报价渠道编号.push(...(当前用户上下文?.partnerIds || []));
      }
      await 校验渠道可新增业务(client, 报价渠道编号);
      const 试算 = await this.试算报价(输入, 用户, { 应用价格调整: false });
      const 报价类型 = 解析报价类型(
        读取文本(输入, ["quoteTypeCode", "quoteType", "报价类型"], "channel_distribution"),
      );
      const 调价请求 = 解析报价价格调整(输入);
      if (报价类型 === "standard" && 调价请求) {
        throw new 应用错误(
          "V3_QUOTE_PRICE_ADJUST_STANDARD_FORBIDDEN",
          "标准产品报价不参与折扣调整，订单价格由区管在审批环节补充。",
          400,
        );
      }
      const 标准原价 = 计算报价标准原价(试算.items, 试算.total);
      const 业务类型 = 商机 ? 规范业务类型(商机.business_type_code, "product") : "product";
      if (业务类型 === "maintenance") {
        校验维保报价明细(试算.items);
      } else {
        校验产品报价明细(试算.items);
      }
      const 关联订单结果 = 商机
        ? await client.query<{
            id: string;
            order_no: string | null;
            v2_source_id: string | null;
            status_code: string;
          }>(
            `
            SELECT po.id::text AS id, po.order_no, po.v2_source_id, po.status_code
            FROM crm.maintenance_opportunity_product_orders relation
            JOIN crm.orders po ON po.id = relation.product_order_id
            WHERE relation.opportunity_id = $1::uuid
              AND po.deleted_at IS NULL
            ORDER BY relation.created_at, po.id
            `,
            [商机.id],
          )
        : { rows: [] };
      const 关联产品订单 =
        业务类型 === "maintenance"
          ? 关联订单结果.rows.map((项) => ({
              id: 项.id,
              orderNo: 项.order_no || 项.v2_source_id || 项.id,
            }))
          : [];
      let 报价区域编号 = 商机?.opportunity_region_id || null;
      let 调价参考: 报价调价参考项[] = [];
      if (报价类型 === "channel_distribution" && 商机?.partner_id && 试算.items.length) {
        const 渠道结果 = await client.query<{
          partner_level_code: string | null;
          extra_json: Record<string, unknown> | null;
          region_id: string | null;
          region_name: string | null;
        }>(
          `SELECT p.partner_level_code, p.extra_json, p.region_id::text AS region_id,
             COALESCE(reg.region_name, p.extra_json->>'region', '') AS region_name
           FROM channel.partners p
           LEFT JOIN org.regions reg ON reg.id = p.region_id
           WHERE p.id = $1::uuid LIMIT 1`,
          [商机.partner_id],
        );
        const 渠道 = 渠道结果.rows[0];
        const 渠道扩展 = 渠道?.extra_json || {};
        if (
          商机.opportunity_region_id &&
          渠道?.region_id &&
          商机.opportunity_region_id !== 渠道.region_id
        ) {
          throw new 应用错误(
            "V3_QUOTE_REGION_CONFLICT",
            "商机区域与渠道商正式区域不一致，请先处理区域归属后再创建报价。",
            409,
          );
        }
        if (!报价区域编号 && 渠道?.region_id) 报价区域编号 = 渠道.region_id;
        const 定价上下文: 订单重提定价上下文 = {
          partnerLevel:
            渠道?.partner_level_code && 渠道.partner_level_code !== "none"
              ? 渠道.partner_level_code
              : 读取文本(渠道扩展, ["partnerLevel", "level"], ""),
          region: 读取文本(输入, ["region", "区域"], "") || 渠道?.region_name || "",
        };
        const 渠道定价结果 = await 应用渠道定价到报价明细(client, 试算.items, 定价上下文);
        试算.total = 渠道定价结果.总额;
        调价参考 = 渠道定价结果.参考;
      } else if (报价类型 === "channel_distribution" && 调价请求 && 试算.items.length) {
        调价参考 = await 计算报价调价参考(client, 试算.items, {
          partnerLevel: 试算.定价上下文?.渠道层级 || "",
          region: 试算.定价上下文?.区域 || 读取文本(输入, ["region", "区域"], ""),
        });
      }
      if (
        报价类型 === "channel_distribution" &&
        调价操作人 &&
        !是否渠道业务角色(当前用户上下文) &&
        !调价请求 &&
        试算.items.length
      ) {
        if (!调价参考.length) {
          调价参考 = await 计算报价调价参考(client, 试算.items, {
            partnerLevel: 试算.定价上下文?.渠道层级 || "",
            region: 试算.定价上下文?.区域 || 读取文本(输入, ["region", "区域"], ""),
          });
        }
        试算.价格调整 = 应用报价价格调整(
          试算.items,
          调价参考,
          null,
          调价操作人,
          试算.定价上下文?.区域 || "",
        ).信息;
      }
      if (调价请求) {
        const 报价区域 = 试算.定价上下文?.区域 || 读取文本(输入, ["region", "区域"], "");
        校验报价调价权限(调价操作人, 报价区域);
        const 调价结果 = 应用报价价格调整(试算.items, 调价参考, 调价请求, 调价操作人, 报价区域, {
          要求原因: true,
        });
        试算.total = 调价结果.总额;
        试算.价格调整 = 调价结果.信息;
      }
      if (报价类型 === "channel_distribution") 校验报价金额一致(试算.total, 试算.items);
      const 价格快照 = 构建报价价格快照(试算, 报价类型 === "standard");
      const 提报账号 = 读取提报账号(当前用户上下文?.username, 用户?.username, 商机?.owner_username);
      const 报价编号 = await 生成业务编号(client, "quote", 提报账号);
      const 折扣金额 = 试算.价格调整?.已调整 ? 试算.价格调整.优惠金额 : 0;
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO crm.quotes (
          quote_no, opportunity_id, customer_id, partner_id, owner_user_id, region_id, status_code,
          total_amount, discount_amount, business_type_code, quote_type_code, created_at, updated_at,
          extra_json
        )
        VALUES ($1, $2, $3, $4, $5, $6::uuid, 'draft', $7, $8, $9, $10, now(), now(), $11::jsonb)
        RETURNING id
        `,
        [
          报价编号,
          商机?.id || null,
          商机?.customer_id || null,
          商机?.partner_id || null,
          商机?.owner_user_id || null,
          报价区域编号,
          报价类型 === "standard" ? 0 : 试算.total,
          报价类型 === "standard" ? 0 : 折扣金额,
          业务类型,
          报价类型,
          JSON.stringify({
            ...输入,
            businessTypeCode: 业务类型,
            businessTypeName: 业务类型中文(业务类型),
            linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
            linkedProductOrders: 关联产品订单,
            total: 报价类型 === "standard" ? 0 : 试算.total,
            originalAmount: 标准原价,
            standardAmount: 标准原价,
            quoteTypeCode: 报价类型,
            quoteTypeName: 报价类型名称(报价类型),
            priceVisible: 报价类型 !== "standard",
            workloadSnapshot: 试算,
            workloadSummary: 试算.workloadSummary,
            pricingSnapshot: 价格快照,
            pricingVersion: String(价格快照.pricingVersion || ""),
            pricingCapturedAt: String(价格快照.capturedAt || ""),
            pricingRuleFingerprint: String(价格快照.ruleFingerprint || ""),
            priceAdjustment: 试算.价格调整 ?? null,
            submittedByUsername: 提报账号,
            createdByName: 用户?.displayName || "阶段9测试账号",
          }),
        ],
      );
      const id = 读取返回编号(result.rows[0]);
      for (const item of 试算.items) {
        await client.query(
          `
          INSERT INTO crm.quote_items (
            quote_id, product_ref_type, product_ref_id, item_name, quantity, unit_price, line_amount,
            discount_rate, item_type_code, extra_json
          )
          VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10::jsonb)
          `,
          [
            id,
            item.产品引用类型 || "manual",
            item.id || null,
            item.名称,
            item.数量,
            item.单价,
            item.小计,
            Number(
              (item.extraJson?.priceAdjustment as Record<string, unknown> | undefined)
                ?.discountRate,
            ) || 1,
            item.itemTypeCode || "unknown",
            JSON.stringify(item.extraJson || {}),
          ],
        );
      }
      await 写入审计日志(client, {
        用户,
        模块: "quotes",
        动作: "create",
        对象类型: "quote",
        对象编号: id,
        对象名称: 报价编号,
        结果: "success",
        说明: `新建${报价类型名称(报价类型)}「${报价编号}」，客户：${
          读取文本(输入, ["customer", "customerName", "客户名称"], "") ||
          商机?.customer_name ||
          "未填写"
        }，来源商机：${商机?.opportunity_no || "未关联"}。`,
        变更后: {
          quoteNo: 报价编号,
          opportunityId: 商机?.id || "",
          total: 报价类型 === "standard" ? 0 : 试算.total,
          originalAmount: 标准原价,
          quoteTypeCode: 报价类型,
          endpoints: 试算.endpoints,
          itemCount: 试算.items.length,
          businessTypeCode: 业务类型,
          linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
          ...(试算.价格调整?.已调整
            ? {
                priceAdjustment: {
                  mode: 试算.价格调整.模式,
                  rate: 试算.价格调整.调整系数,
                  ruleAmount: 试算.价格调整.规则金额,
                  finalAmount: 试算.价格调整.调整后金额,
                  reason: 试算.价格调整.原因,
                },
              }
            : {}),
        },
      });
      if (试算.价格调整?.已调整) {
        await 写入审计日志(client, {
          用户,
          模块: "quotes",
          动作: "quote.price.adjust",
          对象类型: "quote",
          对象编号: id,
          对象名称: 报价编号,
          结果: "success",
          说明: `调整报价「${报价编号}」折扣：规则价 ¥ ${试算.价格调整.规则金额.toFixed(2)}，调整后 ¥ ${试算.价格调整.调整后金额.toFixed(2)}，系数 ${试算.价格调整.调整系数}%，原因：${试算.价格调整.原因}。`,
          变更前: { amount: 试算.价格调整.规则金额, rate: 100 },
          变更后: {
            amount: 试算.价格调整.调整后金额,
            rate: 试算.价格调整.调整系数,
            mode: 试算.价格调整.模式,
            reason: 试算.价格调整.原因,
            region: 试算.定价上下文?.区域 || "",
            operatorRole: 调价操作人?.roleCode || "",
          },
        });
      }
      await client.query("COMMIT");
      return this.查询详情("quotes", id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 查询报价一级渠道商(
    id: string,
    用户: 当前业务用户 | null,
  ): Promise<报价一级渠道商[]> {
    const 报价 = await this.查询详情("quotes", id, 用户);
    const result = await this.pool.query<{
      id: string;
      name: string;
      region: string | null;
      contact: string | null;
      phone: string | null;
    }>(
      `
      SELECT
        parent.id::text AS id,
        parent.partner_name AS name,
        COALESCE(reg.region_name, parent.extra_json->>'region', '') AS region,
        COALESCE(parent.contact_name, parent.extra_json->>'contact', '') AS contact,
        COALESCE(parent.contact_phone, parent.extra_json->>'phone', '') AS phone
      FROM crm.quotes q
      JOIN channel.partner_relations rel
        ON rel.child_partner_id = q.partner_id
       AND rel.relation_code = 'primary_secondary'
       AND rel.ended_at IS NULL
      JOIN channel.partners parent
        ON parent.id = rel.parent_partner_id
       AND parent.status_code = 'active'
      LEFT JOIN org.regions reg ON reg.id = parent.region_id
      WHERE q.id::text = $1
      ORDER BY rel.started_at DESC, parent.partner_name
      `,
      [报价.id],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      region: row.region || "",
      contact: row.contact || "",
      phone: row.phone || "",
    }));
  }

  public async 查询商机归属候选(
    查询: 商机归属候选查询,
    用户: 当前业务用户 | null,
  ): Promise<商机归属候选> {
    const 上下文 = await this.解析当前用户上下文(用户);
    if (!上下文) {
      throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再读取商机归属候选。", 401);
    }

    const 请求区域编号 = String(查询.regionId || "").trim();
    const 上下文区域编号 = await 规整启用区域编号(this.pool, 上下文.regionId);
    const 是渠道用户 =
      ["partner_admin", "staff"].includes(上下文.roleCode) || 上下文.dataScopeCode === "partner";
    const 管理员全区域 = ["superadmin", "admin"].includes(上下文.roleCode);
    let 区域编号 = "";
    let 区域名称 = "";
    let 报备渠道编号 = "";
    let 候选渠道编号 = "";
    if (查询.registrationId) {
      const 报备结果 = await this.pool.query<{
        region_id: string | null;
        region_name: string | null;
        partner_id: string | null;
      }>(
        `
        SELECT COALESCE(r.region_id, p.region_id)::text AS region_id,
          COALESCE(reg.region_name, p.extra_json->>'region', '') AS region_name,
          r.partner_id::text AS partner_id
        FROM crm.registrations r
        JOIN crm.customers c ON c.id = r.customer_id
        LEFT JOIN channel.partners p ON p.id = r.partner_id
        LEFT JOIN org.regions reg ON reg.id = COALESCE(r.region_id, p.region_id)
        WHERE (r.id::text = $1 OR r.v2_source_id = $1 OR r.registration_no = $1)
          AND r.deleted_at IS NULL
          AND c.deleted_at IS NULL
        LIMIT 1
        `,
        [查询.registrationId],
      );
      区域编号 = 报备结果.rows[0]?.region_id || "";
      区域名称 = 报备结果.rows[0]?.region_name || "";
      报备渠道编号 = 报备结果.rows[0]?.partner_id || "";
      候选渠道编号 = 报备渠道编号;
    }
    // 渠道账号即使没有个人区域字段，也必须以其所属渠道商的正式区域为准；
    // 不能信任前端传入的 regionId，否则可以读到其他区域的区管姓名。
    const 渠道候选编号 = 查询.partnerId || (是渠道用户 ? 上下文.partnerIds[0] || "" : "");
    if (!区域编号 && 渠道候选编号) {
      const 渠道结果 = await this.pool.query<{
        partner_uuid: string;
        region_id: string | null;
        region_name: string | null;
      }>(
        `
        SELECT p.id::text AS partner_uuid, p.region_id::text AS region_id,
          COALESCE(reg.region_name, p.extra_json->>'region', '') AS region_name
        FROM channel.partners p
        LEFT JOIN org.regions reg ON reg.id = p.region_id
        WHERE p.status_code = 'active'
          AND p.cooperation_status_code = 'active'
          AND (p.id::text = $1 OR p.v2_source_id = $1 OR p.partner_code = $1)
        LIMIT 1
        `,
        [渠道候选编号],
      );
      区域编号 = 渠道结果.rows[0]?.region_id || "";
      区域名称 = 渠道结果.rows[0]?.region_name || "";
      候选渠道编号 = 渠道结果.rows[0]?.partner_uuid || "";
    }
    if (
      是渠道用户 &&
      候选渠道编号 &&
      上下文.partnerIds.length &&
      !上下文.partnerIds.includes(候选渠道编号)
    ) {
      throw new 应用错误(
        "V3_OPPORTUNITY_PARTNER_SCOPE_FORBIDDEN",
        "只能读取本渠道的商机归属候选。",
        403,
      );
    }
    // 超级管理员和平台管理员默认拥有全区域视角，不能被账号自身区域静默收窄。
    if (!区域编号 && 上下文区域编号 && !管理员全区域) {
      区域编号 = 上下文区域编号;
      区域名称 = 上下文.regionName || "";
    }
    // 只有内部管理员可以使用显式区域查询；渠道账号只能使用由所属渠道商推导出的区域。
    if (!区域编号 && !是渠道用户 && 请求区域编号) {
      区域编号 = 请求区域编号;
    }
    const 规范请求区域编号 = (await 规整启用区域编号(this.pool, 请求区域编号)) || "";
    if (是渠道用户 && 规范请求区域编号 && 区域编号 && 规范请求区域编号 !== 区域编号) {
      throw new 应用错误(
        "V3_OPPORTUNITY_REGION_SCOPE_FORBIDDEN",
        "只能读取本区域渠道所属区域的商机归属候选。",
        403,
      );
    }
    // 历史报备、渠道可能仍指向停用的同名重复区域，查询候选前统一回退到唯一启用区域。
    if (区域编号) {
      区域编号 = (await 规整启用区域编号(this.pool, 区域编号)) || "";
    }
    if (!区域编号 && !管理员全区域) {
      return {
        regionId: "",
        regionName: 区域名称,
        regionManagers: [],
        primaryPartners: [],
        secondaryPartners: [],
      };
    }

    if (!["superadmin", "admin"].includes(上下文.roleCode)) {
      if (上下文区域编号 && 上下文区域编号 !== 区域编号) {
        throw new 应用错误(
          "V3_OPPORTUNITY_REGION_SCOPE_FORBIDDEN",
          "只能读取本区域的商机归属候选。",
          403,
        );
      }
    }

    if (!区域名称 && 区域编号) {
      const 区域结果 = await this.pool.query<{ region_name: string | null }>(
        "SELECT region_name FROM org.regions WHERE id = $1::uuid LIMIT 1",
        [区域编号],
      );
      区域名称 = 区域结果.rows[0]?.region_name || "";
    }

    const 区管结果 = await this.pool.query<{
      user_id: string;
      username: string;
      display_name: string | null;
      region_id: string | null;
      region_name: string | null;
    }>(
      `
      SELECT user_id, username, display_name, region_id, region_name
      FROM (
        SELECT DISTINCT ON (u.id)
          u.id::text AS user_id,
          u.username::text AS username,
          u.display_name,
          u.region_id::text AS region_id,
          reg.region_name,
          COALESCE(NULLIF(u.display_name, ''), u.username::text) AS display_order
        FROM iam.users u
        JOIN iam.user_roles ur ON ur.user_id = u.id
        JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
        LEFT JOIN org.regions reg ON reg.id = u.region_id
        WHERE u.status_code = 'active'
          AND r.role_code = 'region_manager'
          AND ($1::uuid IS NULL OR u.region_id = $1::uuid)
          AND NOT EXISTS (
            SELECT 1
            FROM iam.user_roles super_role
            JOIN iam.roles superadmin_role ON superadmin_role.id = super_role.role_id
            WHERE super_role.user_id = u.id
              AND superadmin_role.status_code = 'active'
              AND superadmin_role.role_code = 'superadmin'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM channel.partner_members member
            WHERE member.user_id = u.id
              AND member.status_code = 'active'
              AND member.ended_at IS NULL
          )
        ORDER BY u.id, display_order, u.username::text
      ) candidates
      ORDER BY display_order, username
      `,
      [区域编号 || null],
    );

    const 区管销售 = 区管结果.rows.map((行) => ({
      userId: 行.user_id,
      username: 行.username,
      displayName: 行.display_name || 行.username,
      regionId: 行.region_id || "",
      regionName: 行.region_name || 区域名称,
    }));
    if (是渠道用户) {
      return {
        regionId: 区域编号,
        regionName: 区域名称,
        regionManagers: 区管销售,
        primaryPartners: [],
        secondaryPartners: [],
      };
    }

    const 渠道结果 = await this.pool.query<{
      partner_uuid: string;
      partner_id: string;
      partner_name: string;
      partner_level_code: string;
      region_id: string | null;
      region_name: string | null;
      parent_partner_uuid: string | null;
      parent_partner_id: string | null;
      parent_partner_name: string | null;
    }>(
      `
      SELECT p.id::text AS partner_uuid,
        COALESCE(p.v2_source_id, p.partner_code, p.id::text) AS partner_id,
        p.partner_name,
        p.partner_level_code,
        p.region_id::text AS region_id,
        COALESCE(reg.region_name, p.extra_json->>'region', '') AS region_name,
        parent_rel.parent_partner_uuid,
        parent_rel.parent_partner_id,
        parent_rel.parent_partner_name
      FROM channel.partners p
      LEFT JOIN org.regions reg ON reg.id = p.region_id
      LEFT JOIN LATERAL (
        SELECT parent.id::text AS parent_partner_uuid,
          COALESCE(parent.v2_source_id, parent.partner_code, parent.id::text) AS parent_partner_id,
          parent.partner_name AS parent_partner_name
        FROM channel.partner_relations rel
        JOIN channel.partners parent ON parent.id = rel.parent_partner_id
        WHERE rel.child_partner_id = p.id
          AND rel.relation_code = 'primary_secondary'
          AND rel.ended_at IS NULL
          AND parent.status_code = 'active'
          AND parent.cooperation_status_code = 'active'
        ORDER BY rel.started_at DESC, parent.id
        LIMIT 1
      ) parent_rel ON true
      WHERE p.status_code = 'active'
        AND p.cooperation_status_code = 'active'
        AND ($1::uuid IS NULL OR p.region_id = $1::uuid)
        AND (
          p.partner_level_code IN ('primary', 'secondary')
          OR ($2::boolean AND COALESCE(NULLIF(p.partner_level_code, ''), 'none') = 'none')
        )
      ORDER BY p.partner_level_code, p.partner_name, p.id
      `,
      [区域编号 || null, Boolean(查询.includeUnclassifiedPartners)],
    );
    const 渠道候选 = 渠道结果.rows.map((行) => ({
      partnerUuid: 行.partner_uuid,
      partnerId: 行.partner_id,
      partnerName: 行.partner_name,
      partnerLevelCode: 行.partner_level_code,
      regionId: 行.region_id || "",
      regionName: 行.region_name || 区域名称,
      parentPartnerUuid: 行.parent_partner_uuid || "",
      parentPartnerId: 行.parent_partner_id || "",
      parentPartnerName: 行.parent_partner_name || "",
    }));
    const 指定一级 = String(查询.primaryPartnerId || "").trim();
    return {
      regionId: 区域编号,
      regionName: 区域名称,
      regionManagers: 区管销售,
      primaryPartners: 渠道候选.filter((项) => 项.partnerLevelCode === "primary"),
      secondaryPartners: 渠道候选.filter(
        (项) =>
          Boolean(项.partnerLevelCode === "secondary" && 项.parentPartnerUuid) &&
          (!指定一级 || 项.parentPartnerUuid === 指定一级 || 项.parentPartnerId === 指定一级),
      ),
      unclassifiedPartners: 渠道候选.filter(
        (项) => !["primary", "secondary"].includes(项.partnerLevelCode),
      ),
    };
  }

  public async 更新报价(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 当前用户上下文 = await this.解析当前用户上下文(用户);
    const 调价操作人: 报价调价操作人 | null = 当前用户上下文
      ? {
          username: 当前用户上下文.username,
          displayName: 当前用户上下文.displayName,
          roleCode: 当前用户上下文.roleCode,
          regionName: 当前用户上下文.regionName,
        }
      : null;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 目标报价 = await client.query<{ id: string }>(
        `SELECT id::text AS id FROM crm.quotes
          WHERE id::text = $1 OR v2_source_id = $1 OR quote_no = $1
          LIMIT 1`,
        [id],
      );
      const 目标报价编号 = 目标报价.rows[0]?.id;
      if (!目标报价编号) throw new 应用错误("V3_QUOTE_NOT_FOUND", "报价单不存在。", 404);
      // 同一草稿的并发保存只允许一个事务进入。即使客户端没有携带版本号，
      // 第二个并发请求也会立即收到 409，避免后写覆盖先写。
      const 并发锁 = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked",
        [`crm.quote:${目标报价编号}`],
      );
      if (!并发锁.rows[0]?.locked) {
        throw new 应用错误(
          "V3_QUOTE_VERSION_CONFLICT",
          "该报价正在被其他窗口修改，请刷新后重新保存。",
          409,
        );
      }
      const 报价结果 = await client.query<{
        id: string;
        quote_no: string | null;
        partner_id: string | null;
        partner_level_code: string | null;
        region_name: string | null;
        status_code: string | null;
        total_amount: string | number | null;
        business_type_code: string | null;
        quote_type_code: string | null;
        row_version: number;
        extra_json: Record<string, unknown> | null;
      }>(
        `SELECT q.id::text AS id,
                q.quote_no,
                q.partner_id::text AS partner_id,
                q.status_code,
                q.total_amount,
                q.business_type_code,
                q.quote_type_code,
                q.row_version,
                q.extra_json,
                COALESCE(NULLIF(NULLIF(p.partner_level_code, 'none'), ''), p.extra_json->>'partnerLevel', p.extra_json->>'level', '') AS partner_level_code,
                COALESCE(q.extra_json->>'region', reg.region_name, p.extra_json->>'region', '') AS region_name
           FROM crm.quotes q
           LEFT JOIN channel.partners p ON p.id = q.partner_id
           LEFT JOIN org.regions reg ON reg.id = p.region_id
          WHERE q.id::text = $1 OR q.v2_source_id = $1 OR q.quote_no = $1
          FOR UPDATE OF q`,
        [id],
      );
      const 报价 = 报价结果.rows[0];
      if (!报价) throw new 应用错误("V3_QUOTE_NOT_FOUND", "报价单不存在。", 404);
      const 客户端版本 = 读取可空整数(输入, ["rowVersion", "版本号"]);
      if (客户端版本 === null) {
        throw new 应用错误(
          "V3_QUOTE_VERSION_REQUIRED",
          "修改报价必须携带当前版本号，请刷新后重新编辑。",
          428,
        );
      }
      if (客户端版本 !== Number(报价.row_version)) {
        throw new 应用错误(
          "V3_QUOTE_VERSION_CONFLICT",
          "报价数据已在其他窗口更新，请刷新后重新编辑。",
          409,
        );
      }
      if (!["draft", "rejected"].includes(规范报价状态(报价.status_code || "draft"))) {
        throw new 应用错误(
          "V3_QUOTE_EDIT_STATUS_FORBIDDEN",
          "只有草稿或已驳回报价可以修改；已提交、已确认或已转订单报价请先撤回或退回。",
          409,
        );
      }
      const 报价编号 = 报价.id;
      const 报价类型 = 解析报价类型(报价.quote_type_code);
      const 调价请求 = 解析报价价格调整(输入);
      if (报价类型 === "standard" && 调价请求) {
        throw new 应用错误(
          "V3_QUOTE_PRICE_ADJUST_STANDARD_FORBIDDEN",
          "标准产品报价不参与折扣调整，订单价格由区管在审批环节补充。",
          400,
        );
      }
      if (
        Object.prototype.hasOwnProperty.call(输入, "quoteTypeCode") ||
        Object.prototype.hasOwnProperty.call(输入, "报价类型")
      ) {
        const 请求类型 = 解析报价类型(
          读取文本(输入, ["quoteTypeCode", "quoteType", "报价类型"], 报价类型),
        );
        if (请求类型 !== 报价类型) {
          throw new 应用错误(
            "V3_QUOTE_TYPE_IMMUTABLE",
            "报价类型创建后不能切换，请新建对应类型的报价单。",
            409,
          );
        }
      }
      const 已有明细 = await client.query<{
        id: string;
        product_ref_type: string;
        product_ref_id: string | null;
        item_name: string;
        quantity: string | number;
        unit_price: string | number;
        line_amount: string | number;
        sort_order: number;
        item_type_code: string;
        category_code: string | null;
        extra_json: Record<string, unknown> | null;
      }>(
        `SELECT qi.id::text AS id, qi.product_ref_type, qi.product_ref_id::text AS product_ref_id,
                qi.item_name, qi.quantity, qi.unit_price, qi.line_amount, qi.sort_order,
                qi.item_type_code,
                COALESCE(
                  NULLIF(qi.extra_json->>'categoryCode', ''),
                  category.category_code,
                  ''
                ) AS category_code,
                qi.extra_json
           FROM crm.quote_items qi
           LEFT JOIN catalog.product_features feature ON feature.id = qi.product_ref_id
           LEFT JOIN catalog.product_modules product_module ON product_module.id = feature.module_id
           LEFT JOIN catalog.product_categories category ON category.id = product_module.category_id
          WHERE qi.quote_id = $1::uuid
          ORDER BY qi.sort_order, qi.id`,
        [报价编号],
      );
      const 业务类型 = 规范业务类型(报价.business_type_code, "product");
      const 保留原明细 =
        读取布尔(输入, ["preserveExistingItems", "保留原明细"], false) && 已有明细.rows.length > 0;
      if (保留原明细) {
        if (业务类型 === "maintenance") {
          校验维保报价明细(已有明细.rows);
        } else {
          校验产品报价明细(已有明细.rows);
        }
        await client.query(
          `UPDATE crm.quotes
           SET updated_at = now(), row_version = row_version + 1,
               extra_json = extra_json || $2::jsonb
           WHERE id = $1::uuid`,
          [
            报价编号,
            JSON.stringify({
              endpoints: 读取数字(
                输入,
                ["endpoints", "端点数"],
                Number(报价.extra_json?.endpoints) || 100,
              ),
              validDays: 读取数字(
                输入,
                ["validDays", "有效期"],
                Number(报价.extra_json?.validDays) || 30,
              ),
              quoteMode: 读取文本(
                输入,
                ["quoteMode", "报价模式"],
                读取文本(报价.extra_json || {}, ["quoteMode"], ""),
              ),
              packageId: 读取文本(
                输入,
                ["packageId"],
                读取文本(报价.extra_json || {}, ["packageId"], ""),
              ),
              businessTypeCode: 业务类型,
              quoteTypeCode: 报价类型,
              quoteTypeName: 报价类型名称(报价类型),
              updatedByName: 用户?.displayName || "阶段9测试账号",
              preserveExistingItemsAt: new Date().toISOString(),
            }),
          ],
        );
        await client.query("COMMIT");
        return this.查询详情("quotes", id);
      }
      const 试算 = await this.试算报价(输入, 用户, { 应用价格调整: false });
      const 标准原价 = 计算报价标准原价(试算.items, 试算.total);
      if (业务类型 === "maintenance") {
        校验维保报价明细(试算.items);
      } else {
        校验产品报价明细(试算.items);
      }
      // 历史报价的旧产品编码可能无法被当前目录识别；空结果绝不能覆盖已有明细和成交金额。
      if (试算.items.length === 0 && 已有明细.rows.length > 0) {
        throw new 应用错误(
          "V3_QUOTE_ITEMS_EMPTY",
          "未识别到可保存的报价模块，已阻止覆盖原报价明细。请重新选择模块，或直接保留原明细后保存。",
          400,
        );
      }
      let 调价参考: 报价调价参考项[] = [];
      if (报价类型 === "channel_distribution" && 报价.partner_id && 试算.items.length) {
        const 渠道定价结果 = await 应用渠道定价到报价明细(client, 试算.items, {
          partnerLevel: 报价.partner_level_code || "",
          region: 读取文本(输入, ["region", "区域"], "") || 报价.region_name || "",
        });
        试算.total = 渠道定价结果.总额;
        调价参考 = 渠道定价结果.参考;
      } else if (报价类型 === "channel_distribution" && 调价请求 && 试算.items.length) {
        调价参考 = await 计算报价调价参考(client, 试算.items, {
          partnerLevel: 试算.定价上下文?.渠道层级 || 报价.partner_level_code || "",
          region: 读取文本(输入, ["region", "区域"], "") || 报价.region_name || "",
        });
      }
      if (
        报价类型 === "channel_distribution" &&
        调价操作人 &&
        !是否渠道业务角色(当前用户上下文) &&
        !调价请求 &&
        试算.items.length
      ) {
        if (!调价参考.length) {
          调价参考 = await 计算报价调价参考(client, 试算.items, {
            partnerLevel: 试算.定价上下文?.渠道层级 || 报价.partner_level_code || "",
            region: 读取文本(输入, ["region", "区域"], "") || 报价.region_name || "",
          });
        }
        试算.价格调整 = 应用报价价格调整(
          试算.items,
          调价参考,
          null,
          调价操作人,
          报价.region_name || 试算.定价上下文?.区域 || "",
        ).信息;
      }
      const 已有调价 = (报价.extra_json?.priceAdjustment || {}) as Record<string, unknown>;
      const 原已调整 = 已有调价.已调整 === true;
      const 历史保留金额 = Number(报价.total_amount) || 0;
      const 渠道保留原调价 =
        !调价请求 && 原已调整 && 是否渠道业务角色(当前用户上下文) && 调价参考.length > 0
          ? 读取已存报价调价请求(已有调价)
          : null;
      if (渠道保留原调价) {
        const 保留结果 = 应用报价价格调整(
          试算.items,
          调价参考,
          渠道保留原调价,
          null,
          报价.region_name || 试算.定价上下文?.区域 || "",
          { 跳过权限校验: true, 历史保留金额 },
        );
        试算.total = 保留结果.总额;
        试算.价格调整 = {
          ...保留结果.信息,
          操作人: String(已有调价.操作人 || ""),
          操作人角色: String(已有调价.操作人角色 || ""),
        };
      }
      if (调价请求) {
        const 报价区域 = 报价.region_name || 试算.定价上下文?.区域 || "";
        校验报价调价权限(调价操作人, 报价区域);
        const 调价结果 = 应用报价价格调整(试算.items, 调价参考, 调价请求, 调价操作人, 报价区域, {
          要求原因: true,
          历史保留金额,
        });
        试算.total = 调价结果.总额;
        试算.价格调整 = 调价结果.信息;
      }
      if (报价类型 === "channel_distribution") 校验报价金额一致(试算.total, 试算.items);
      const 保存金额 = 报价类型 === "standard" ? 0 : 试算.total;
      const 折扣金额 = 试算.价格调整?.已调整 ? 试算.价格调整.优惠金额 : 0;
      const 价格快照 = 构建报价价格快照(试算, 报价类型 === "standard");
      await client.query(
        `UPDATE crm.quotes
         SET total_amount = $2, discount_amount = $3, updated_at = now(), row_version = row_version + 1,
             extra_json = extra_json || $4::jsonb
         WHERE id = $1::uuid`,
        [
          报价编号,
          保存金额,
          报价类型 === "standard" ? 0 : 折扣金额,
          JSON.stringify({
            endpoints: 试算.endpoints,
            validDays: 读取数字(
              输入,
              ["validDays", "有效期"],
              Number(报价.extra_json?.validDays) || 30,
            ),
            quoteMode: 读取文本(
              输入,
              ["quoteMode", "报价模式"],
              读取文本(报价.extra_json || {}, ["quoteMode"], ""),
            ),
            packageId: 读取文本(
              输入,
              ["packageId"],
              读取文本(报价.extra_json || {}, ["packageId"], ""),
            ),
            productIds: 试算.productIds,
            total: 保存金额,
            originalAmount: 标准原价,
            standardAmount: 标准原价,
            quoteTypeCode: 报价类型,
            quoteTypeName: 报价类型名称(报价类型),
            priceVisible: 报价类型 !== "standard",
            businessTypeCode: 业务类型,
            businessTypeName: 业务类型中文(业务类型),
            hardwareIds: 试算.hardwareIds,
            hardwareItems: 试算.hardwareItems,
            workloadSnapshot: 试算,
            workloadSummary: 试算.workloadSummary,
            pricingSnapshot: 价格快照,
            pricingVersion: String(价格快照.pricingVersion || ""),
            pricingCapturedAt: String(价格快照.capturedAt || ""),
            pricingRuleFingerprint: String(价格快照.ruleFingerprint || ""),
            priceAdjustment: 试算.价格调整 ?? null,
            updatedByName: 用户?.displayName || "阶段9测试账号",
          }),
        ],
      );
      await client.query("DELETE FROM crm.quote_items WHERE quote_id = $1::uuid", [报价编号]);
      for (const [索引, 项目] of 试算.items.entries()) {
        await client.query(
          `INSERT INTO crm.quote_items (
             quote_id, product_ref_type, product_ref_id, item_name, quantity, unit_price, line_amount,
             sort_order, discount_rate, item_type_code, extra_json
           )
           VALUES ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
          [
            报价编号,
            项目.产品引用类型 || "manual",
            项目.id || null,
            项目.名称,
            项目.数量,
            项目.单价,
            项目.小计,
            索引,
            Number(
              (项目.extraJson?.priceAdjustment as Record<string, unknown> | undefined)
                ?.discountRate,
            ) || 1,
            项目.itemTypeCode || "unknown",
            JSON.stringify(项目.extraJson || {}),
          ],
        );
      }
      if (调价请求 && 试算.价格调整?.已调整) {
        const 报价名称 = 报价.quote_no || 报价.id;
        await 写入审计日志(client, {
          用户,
          模块: "quotes",
          动作: "quote.price.adjust",
          对象类型: "quote",
          对象编号: 报价.id,
          对象名称: 报价名称,
          结果: "success",
          说明: `调整报价「${报价名称}」折扣：规则价 ¥ ${试算.价格调整.规则金额.toFixed(2)}，调整后 ¥ ${试算.价格调整.调整后金额.toFixed(2)}，系数 ${试算.价格调整.调整系数}%，原因：${试算.价格调整.原因}。`,
          变更前: {
            amount: Number(已有调价.调整后金额 ?? 报价.total_amount ?? 0),
            rate: Number(已有调价.调整系数 ?? 100),
          },
          变更后: {
            amount: 试算.价格调整.调整后金额,
            rate: 试算.价格调整.调整系数,
            mode: 试算.价格调整.模式,
            reason: 试算.价格调整.原因,
            region: 报价.region_name || "",
            operatorRole: 调价操作人?.roleCode || "",
          },
        });
      } else if (原已调整 && !渠道保留原调价) {
        const 报价名称 = 报价.quote_no || 报价.id;
        const 恢复后金额 =
          试算.价格调整?.规则金额 ?? Math.max(0, 试算.total - Number(试算.价格调整?.维保金额 || 0));
        await 写入审计日志(client, {
          用户,
          模块: "quotes",
          动作: "quote.price.restore",
          对象类型: "quote",
          对象编号: 报价.id,
          对象名称: 报价名称,
          结果: "success",
          说明: `恢复报价「${报价名称}」为规则价：原调整后 ¥ ${Number(已有调价.调整后金额 || 0).toFixed(2)}，恢复后 ¥ ${恢复后金额.toFixed(2)}。`,
          变更前: {
            amount: Number(已有调价.调整后金额 || 0),
            rate: Number(已有调价.调整系数 || 100),
            mode: String(已有调价.模式 || ""),
            reason: String(已有调价.原因 || ""),
          },
          变更后: {
            amount: 恢复后金额,
            rate: 100,
            mode: "none",
            region: 报价.region_name || "",
            operatorRole: 调价操作人?.roleCode || "",
          },
        });
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return this.查询详情("quotes", id, 用户);
  }

  public async 更新报价状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    const 状态 = 规范报价状态(读取文本(输入, ["status", "状态"], "approved"));
    const 原因 = 读取文本(输入, ["reason", "remark", "审核意见"], "");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前结果 = await client.query<{
        id: string;
        quote_no: string | null;
        status_code: string | null;
        total_amount: string | number | null;
        partner_id: string | null;
        owner_user_id: string | null;
        extra_json: Record<string, unknown> | null;
      }>(
        `
        SELECT id::text AS id, quote_no, status_code, total_amount,
          partner_id::text AS partner_id, owner_user_id::text AS owner_user_id, extra_json
        FROM crm.quotes
        WHERE id::text = $1 OR v2_source_id = $1 OR quote_no = $1
        LIMIT 1
        FOR UPDATE
        `,
        [id],
      );
      const 报价 = 当前结果.rows[0];
      if (!报价) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      const 允许流转: Record<string, string[]> = {
        draft: ["submitted"],
        submitted: ["approved", "rejected", "draft"],
        rejected: ["submitted"],
        approved: ["converted"],
        converted: [],
        cancelled: [],
        expired: [],
      };
      const 当前状态 = 规范报价状态(报价.status_code || "draft");
      if (!(允许流转[当前状态] || []).includes(状态)) {
        throw new 应用错误(
          "V3_QUOTE_STATUS_INVALID",
          "当前报价状态不能执行该操作，请刷新后重试。",
          409,
        );
      }
      const 是内部角色 = ["superadmin", "admin", "region_manager"].includes(上下文?.roleCode || "");
      const 是渠道角色 = ["partner_admin", "staff"].includes(上下文?.roleCode || "");
      const 是本人或本渠道 =
        Boolean(上下文?.userId) &&
        (报价.owner_user_id === 上下文?.userId ||
          (Boolean(报价.partner_id) &&
            Boolean(上下文?.partnerIds.includes(报价.partner_id || ""))));
      if (["approved", "rejected"].includes(状态) && !是内部角色) {
        throw new 应用错误("V3_QUOTE_REVIEW_FORBIDDEN", "只有内部管理员可以确认或驳回报价。", 403);
      }
      if (状态 === "draft" && !(是渠道角色 && 是本人或本渠道)) {
        throw new 应用错误(
          "V3_QUOTE_WITHDRAW_FORBIDDEN",
          "只有报价提交人或所属渠道可以撤回。",
          403,
        );
      }
      if (状态 === "submitted" && 当前状态 === "rejected" && !是本人或本渠道 && !是内部角色) {
        throw new 应用错误("V3_QUOTE_RESUBMIT_FORBIDDEN", "只有报价所属渠道可以重新提交。", 403);
      }
      if (状态 === "rejected" && !原因.trim()) {
        throw new 应用错误("V3_QUOTE_REJECT_REASON_REQUIRED", "驳回报价必须填写原因。", 400);
      }
      const 更新结果 = await client.query(
        `
        UPDATE crm.quotes
        SET status_code = $2, updated_at = now(), row_version = row_version + 1, extra_json = extra_json || $3::jsonb
        WHERE id = $1::uuid
          AND status_code = $4
        `,
        [
          报价.id,
          状态,
          JSON.stringify({
            status: 状态,
            ...(原因 ? { reviewRemark: 原因 } : {}),
            updatedByName: 用户?.displayName || "阶段9测试账号",
          }),
          当前状态,
        ],
      );
      if (更新结果.rowCount !== 1) {
        throw new 应用错误("V3_QUOTE_STATUS_CONFLICT", "报价状态已变化，请刷新后重试。", 409);
      }
      if (当前状态 !== 状态) {
        await client.query(
          `
          INSERT INTO crm.quote_status_history (
            quote_id, from_status_code, to_status_code, actor_user_id, reason
          )
          VALUES ($1::uuid, $2, $3, $4::uuid, $5)
          `,
          [报价.id, 当前状态, 状态, await 查询操作人编号(client, 用户), 原因 || null],
        );
        const 报价编号文本 = 报价.quote_no || 报价.id;
        await 写入审计日志(client, {
          用户,
          模块: "quotes",
          动作: "change_status",
          对象类型: "quote",
          对象编号: 报价.id,
          对象名称: 报价编号文本,
          结果: "success",
          说明: `变更报价单「${报价编号文本}」：状态由「${报价状态中文[当前状态] || 当前状态}」变更为「${报价状态中文[状态] || 状态}」${原因 ? `，原因：${原因}` : ""}。`,
          变更前: { status: 当前状态 },
          变更后: { status: 状态, ...(原因 ? { reason: 原因 } : {}) },
        });
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return this.查询详情("quotes", id, 用户);
  }

  public async 创建订单(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 当前用户上下文 = await this.解析当前用户上下文(用户);
    const quoteId = 读取文本(输入, ["quoteId", "报价编号"], "");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const quote = await client.query<{
        id: string;
        quote_no: string | null;
        status_code: string | null;
        v2_source_id: string | null;
        customer_id: string | null;
        customer_name: string | null;
        partner_id: string | null;
        partner_external_id: string | null;
        partner_name: string | null;
        partner_level_code: string | null;
        owner_user_id: string | null;
        owner_user_name: string | null;
        owner_username: string | null;
        region_id: string | null;
        region_name: string | null;
        total_amount: string | number;
        item_total: string | number;
        business_type_code: string | null;
        quote_type_code: string | null;
        extra_json: Record<string, unknown> | null;
        parent_partner_id: string | null;
        parent_partner_external_id: string | null;
        parent_partner_name: string | null;
        assigned_region_manager_user_id: string | null;
        assigned_region_manager_name: string | null;
        related_opportunity_id: string | null;
        related_opportunity_approval_status: string | null;
      }>(
        `
        SELECT
          q.id::text AS id,
          q.quote_no,
          q.status_code,
          q.v2_source_id,
          q.customer_id::text AS customer_id,
          c.customer_name,
          q.partner_id::text AS partner_id,
          COALESCE(p.v2_source_id, p.partner_code, p.id::text) AS partner_external_id,
          p.partner_name,
        COALESCE(NULLIF(NULLIF(p.partner_level_code, 'none'), ''), p.extra_json->>'partnerLevel', p.extra_json->>'level', '') AS partner_level_code,
          q.owner_user_id::text AS owner_user_id,
          u.display_name AS owner_user_name,
          u.username::text AS owner_username,
          p.region_id::text AS region_id,
          COALESCE(q.extra_json->>'region', reg.region_name, p.extra_json->>'region', '') AS region_name,
          q.total_amount,
          q.business_type_code,
          q.quote_type_code,
          COALESCE((
            SELECT SUM(qi.line_amount)
            FROM crm.quote_items qi
            WHERE qi.quote_id = q.id
          ), 0)::text AS item_total,
          q.extra_json,
          parent_rel.parent_partner_id,
          parent_rel.parent_partner_external_id,
          parent_rel.parent_partner_name,
          related_opportunity.assigned_region_manager_user_id::text AS assigned_region_manager_user_id,
          assigned_region_manager.display_name AS assigned_region_manager_name,
          related_opportunity.id::text AS related_opportunity_id,
          related_opportunity.approval_status_code AS related_opportunity_approval_status
        FROM crm.quotes q
        LEFT JOIN crm.customers c ON c.id = q.customer_id
        LEFT JOIN channel.partners p ON p.id = q.partner_id
        LEFT JOIN org.regions reg ON reg.id = p.region_id
        LEFT JOIN iam.users u ON u.id = q.owner_user_id
        LEFT JOIN crm.opportunities related_opportunity ON related_opportunity.id = q.opportunity_id
        LEFT JOIN iam.users assigned_region_manager
          ON assigned_region_manager.id = related_opportunity.assigned_region_manager_user_id
        LEFT JOIN LATERAL (
          SELECT
            parent.id::text AS parent_partner_id,
            COALESCE(parent.v2_source_id, parent.partner_code, parent.id::text) AS parent_partner_external_id,
            parent.partner_name AS parent_partner_name
          FROM channel.partner_relations rel
          JOIN channel.partners parent ON parent.id = rel.parent_partner_id
          WHERE rel.child_partner_id = q.partner_id
            AND rel.relation_code = 'primary_secondary'
            AND rel.ended_at IS NULL
            AND parent.status_code = 'active'
          ORDER BY rel.started_at DESC
          LIMIT 1
        ) parent_rel ON true
        WHERE (q.id::text = $1 OR q.v2_source_id = $1 OR q.quote_no = $1)
          AND (c.id IS NULL OR c.deleted_at IS NULL)
          AND (related_opportunity.id IS NULL OR related_opportunity.deleted_at IS NULL)
        LIMIT 1
        FOR UPDATE OF q
        `,
        [quoteId],
      );
      const 报价 = quote.rows[0];
      if (!报价)
        throw new 应用错误("V3_STAGE9_QUOTE_NOT_FOUND", "报价单不存在，不能创建订单。", 404);
      await 校验渠道可新增业务(client, [报价.partner_id, 报价.parent_partner_id]);
      if (报价.related_opportunity_id && 报价.related_opportunity_approval_status !== "approved") {
        throw new 应用错误(
          "V3_OPPORTUNITY_APPROVAL_REQUIRED",
          "关联商机尚未通过区管审批，不能创建订单。",
          409,
        );
      }
      // 先锁定报价再查重。两个并发请求会按同一报价行串行化，后到请求能看到前一笔订单。
      const existing = await client.query<{ id: string; order_no: string | null }>(
        `
        SELECT o.id::text AS id, o.order_no
        FROM crm.orders o
        WHERE o.quote_id = $1::uuid AND o.deleted_at IS NULL
        ORDER BY o.created_at DESC
        LIMIT 1
        `,
        [报价.id],
      );
      const 已有 = existing.rows[0];
      if (已有) {
        throw new 应用错误(
          "V3_QUOTE_ALREADY_CONVERTED",
          `该报价已转为订单${已有.order_no ? `（订单号 ${已有.order_no}）` : ""}，不能重复转单，请到订单中心查看。`,
          409,
        );
      }
      const 报价状态 = 规范报价状态(报价.status_code || "draft");
      const 可直接转单状态 = new Set(["draft", "submitted", "approved", "rejected"]);
      if (!可直接转单状态.has(报价状态)) {
        throw new 应用错误(
          "V3_QUOTE_STATUS_INVALID",
          "当前报价状态不能转为订单，请刷新后重试。",
          409,
        );
      }
      const 业务类型 = 规范业务类型(报价.business_type_code, "product");
      const 报价明细 = await client.query<{
        item_name: string;
        item_type_code: string | null;
        category_code: string | null;
      }>(
        `
        SELECT qi.item_name, qi.item_type_code,
          COALESCE(
            NULLIF(qi.extra_json->>'categoryCode', ''),
            category.category_code,
            ''
          ) AS category_code
        FROM crm.quote_items qi
        LEFT JOIN catalog.product_features feature ON feature.id = qi.product_ref_id
        LEFT JOIN catalog.product_modules product_module ON product_module.id = feature.module_id
        LEFT JOIN catalog.product_categories category ON category.id = product_module.category_id
        WHERE qi.quote_id = $1::uuid
        ORDER BY qi.sort_order, qi.id
        `,
        [报价.id],
      );
      if (业务类型 === "maintenance") {
        校验维保报价明细(报价明细.rows);
      } else {
        校验产品报价明细(报价明细.rows);
      }
      const 报价关联订单标识 = 读取关联产品订单标识(报价.extra_json || {});
      const 输入关联订单标识 = 读取关联产品订单标识(输入);
      const 关联订单标识 =
        业务类型 === "maintenance"
          ? 输入关联订单标识.length
            ? 输入关联订单标识
            : 报价关联订单标识
          : [];
      const 关联产品订单 =
        业务类型 === "maintenance"
          ? await 校验维保产品订单关联(client, 报价.customer_id, 关联订单标识, "order")
          : [];
      const 报价类型 = 解析报价类型(报价.quote_type_code);
      const 区管销售 = await 校验区管销售账号(
        client,
        报价.assigned_region_manager_user_id || "",
        报价.region_id,
      ).catch((error) => {
        if (
          error instanceof 应用错误 &&
          [
            "V3_OPPORTUNITY_REGION_MANAGER_REQUIRED",
            "V3_OPPORTUNITY_REGION_MANAGER_REGION_REQUIRED",
            "V3_OPPORTUNITY_REGION_MANAGER_INVALID",
          ].includes(error.code)
        ) {
          throw new 应用错误(
            "V3_ORDER_REGION_MANAGER_MISSING",
            "商机未指定有效区管销售，请先在商机档案中补录区管销售后再转订单。",
            409,
          );
        }
        throw error;
      });
      const 报价金额 = Number(报价.total_amount) || 0;
      const 报价明细金额 = Number(报价.item_total) || 0;
      if (报价类型 !== "standard" && Math.abs(报价金额 - 报价明细金额) > 0.01) {
        throw new 应用错误(
          "V3_QUOTE_AMOUNT_MISMATCH",
          `报价总额 ${报价金额.toFixed(2)} 与模块明细合计 ${报价明细金额.toFixed(2)} 不一致，请先修正报价单。`,
          409,
        );
      }
      const 严格履约 = 读取布尔(输入, ["严格履约", "strictFulfillment"], false);
      const 渠道层级 = String(报价.partner_level_code || "").trim();
      const 收货信息 = 读取订单收货信息(输入, 严格履约);
      const 合同附件 = 读取订单合同附件输入(输入);
      const 出货金额 = 读取可空数字(输入, ["shipmentAmount", "出货金额"], null);
      if (严格履约 && 渠道层级 === "primary" && 出货金额 === null) {
        throw new 应用错误(
          "V3_ORDER_SHIPMENT_AMOUNT_REQUIRED",
          "一级渠道商转订单必须填写出货金额。",
          400,
        );
      }
      if (严格履约 && 渠道层级 === "primary" && !合同附件.length) {
        throw new 应用错误(
          "V3_ORDER_CONTRACT_ATTACHMENT_REQUIRED",
          "一级渠道商转订单必须上传合同附件。",
          400,
        );
      }
      const 一级渠道 = await 解析订单一级渠道(client, {
        子渠道编号: 报价.partner_id,
        子渠道层级: 报价.partner_level_code || "",
        默认一级渠道编号: 报价.parent_partner_id,
        默认一级渠道外部编号: 报价.parent_partner_external_id,
        默认一级渠道名称: 报价.parent_partner_name,
        输入,
      });
      const 初始状态 = 一级渠道 ? "pending_primary_confirm" : "primary_confirmed";
      const now = new Date().toISOString();
      const 提报账号 = 读取提报账号(当前用户上下文?.username, 用户?.username, 报价.owner_username);
      const 订单编号 = await 生成业务编号(client, "order", 提报账号);
      const 金额 = 报价类型 === "standard" ? 0 : 报价金额;
      const 原价 = 计算报价原价快照(报价.extra_json || {}, 报价类型, 报价明细金额 || 报价金额);
      const 定价状态 = 报价类型 === "standard" ? "pending_region_price" : "priced";
      const 操作人 = 用户?.displayName || "阶段9测试账号";
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO crm.orders (
          order_no, quote_id, customer_id, partner_id, owner_user_id, status_code,
          total_amount, business_type_code, quote_type_code, original_amount, shipment_amount,
          recipient_name, recipient_phone, delivery_address, pricing_status_code,
          assigned_region_manager_user_id, created_at, updated_at, extra_json
        )
        VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, $8, $9, $10, $11,
          $12, $13, $14, $15, $16::uuid, now(), now(), $17::jsonb)
        RETURNING id
        `,
        [
          订单编号,
          报价.id,
          报价.customer_id,
          报价.partner_id,
          报价.owner_user_id,
          初始状态,
          金额,
          业务类型,
          报价类型,
          原价,
          出货金额,
          收货信息.收货人 || null,
          收货信息.联系电话 || null,
          收货信息.详细地址 || null,
          定价状态,
          区管销售.userId,
          JSON.stringify({
            ...输入,
            id: 订单编号,
            businessTypeCode: 业务类型,
            businessTypeName: 业务类型中文(业务类型),
            quoteTypeCode: 报价类型,
            quoteTypeName: 报价类型名称(报价类型),
            originalAmount: 原价,
            shipmentAmount: 出货金额,
            recipientName: 收货信息.收货人,
            recipientPhone: 收货信息.联系电话,
            deliveryAddress: 收货信息.详细地址,
            deliveryAddr: 收货信息.详细地址,
            contacts: 收货信息.收货人,
            pricingStatus: 定价状态,
            pricingStatusName: 定价状态 === "priced" ? "已定价" : "待区管定价",
            pricingSnapshot: 是对象(报价.extra_json?.pricingSnapshot)
              ? 报价.extra_json.pricingSnapshot
              : null,
            pricingVersion: 读取对象文本(报价.extra_json || {}, "pricingVersion"),
            pricingCapturedAt: 读取对象文本(报价.extra_json || {}, "pricingCapturedAt"),
            pricingRuleFingerprint: 读取对象文本(报价.extra_json || {}, "pricingRuleFingerprint"),
            linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
            linkedProductOrders: 关联产品订单,
            quoteId: 报价.quote_no || 报价.v2_source_id || quoteId || 报价.id,
            quoteUuid: 报价.id,
            customer: 报价.customer_name || 读取文本(输入, ["customer", "customerName"], ""),
            customerName: 报价.customer_name || 读取文本(输入, ["customer", "customerName"], ""),
            partnerId: 报价.partner_external_id || 读取文本(输入, ["partnerId"], ""),
            partnerName: 报价.partner_name || 读取文本(输入, ["partnerName"], ""),
            partnerLevel: 报价.partner_level_code || "",
            parentPartnerId: 一级渠道?.externalId || "",
            parentPartnerUuid: 一级渠道?.id || "",
            parentPartnerName: 一级渠道?.name || "",
            // 订单归属始终是创建报价的实际渠道商；一级渠道仅用于审批链路。
            assignedPartnerId: 报价.partner_external_id || "",
            assignedPartnerName: 报价.partner_name || "",
            ownerUserId: 报价.owner_user_id || "",
            assignedStaffId: 报价.owner_user_id || 读取文本(输入, ["assignedStaffId"], ""),
            assignedStaffName: 报价.owner_user_name || 读取文本(输入, ["assignedStaffName"], ""),
            region: 报价.region_name || 读取文本(输入, ["region", "区域"], ""),
            total: 金额,
            amount: 金额,
            status: 初始状态,
            submittedByUsername: 提报账号,
            submittedByUserId: 当前用户上下文?.userId || 报价.owner_user_id || "",
            submittedPartnerId: 报价.partner_id || "",
            submittedPartnerLevel: 报价.partner_level_code || "",
            submittedByRegion: 报价.region_name || "",
            assignedRegionManagerUserId: 区管销售.userId,
            assignedRegionManagerName: 区管销售.displayName,
            createdByName: 操作人,
            createdAt: now,
            updatedAt: now,
          }),
        ],
      );
      const id = 读取返回编号(result.rows[0]);
      if (关联产品订单.length) {
        for (const 订单 of 关联产品订单) {
          await client.query(
            `
            INSERT INTO crm.maintenance_order_product_orders (
              maintenance_order_id, product_order_id, created_by_user_id
            )
            VALUES ($1::uuid, $2::uuid, $3::uuid)
            ON CONFLICT DO NOTHING
            `,
            [id, 订单.id, await 查询操作人编号(client, 用户)],
          );
        }
      }
      await client.query(
        `
        INSERT INTO crm.order_items (order_id, quote_item_id, item_name, quantity, unit_price, line_amount)
        SELECT $1::uuid, qi.id, qi.item_name, qi.quantity, qi.unit_price, qi.line_amount
        FROM crm.quote_items qi
        WHERE qi.quote_id = $2::uuid
        ON CONFLICT DO NOTHING
        `,
        [id, 报价.id],
      );
      if (合同附件.length) {
        await 写入订单合同附件(client, id, 合同附件, 当前用户上下文?.userId || null);
      }
      await client.query(
        "UPDATE crm.quotes SET status_code = 'converted', updated_at = now() WHERE id = $1",
        [报价.id],
      );
      await 写入订单状态历史(client, {
        订单编号: id,
        原状态: "",
        新状态: 初始状态,
        原因:
          初始状态 === "pending_primary_confirm"
            ? "报价转订单，提交一级确认"
            : "报价转订单，提交区管确认",
        用户,
      });
      await 写入订单审批待办(client, {
        订单编号: id,
        步骤: 初始状态 === "pending_primary_confirm" ? "primary_confirm" : "region_confirm",
        原因: 初始状态 === "pending_primary_confirm" ? "等待一级分销商确认" : "等待区管确认",
        用户,
      });
      await 写入订单发件箱事件(client, id, "crm.order.approval.pending", {
        status: 初始状态,
        step: 初始状态 === "pending_primary_confirm" ? "primary_confirm" : "region_confirm",
      });
      await 写入审计日志(client, {
        用户,
        模块: "orders",
        动作: "create_from_quote",
        对象类型: "order",
        对象编号: id,
        对象名称: 订单编号,
        结果: "success",
        说明: `由报价「${报价.quote_no || 报价.id}」创建订单，提交${初始状态 === "pending_primary_confirm" ? "一级渠道商确认" : "区管确认"}。`,
        变更后: {
          status: 初始状态,
          quoteId: 报价.id,
          customerName: 报价.customer_name || "",
          businessTypeCode: 业务类型,
          quoteTypeCode: 报价类型,
          originalAmount: 原价,
          shipmentAmount: 出货金额,
          attachmentCount: 合同附件.length,
          recipientName: 收货信息.收货人,
          assignedRegionManagerUserId: 区管销售.userId,
          assignedRegionManagerName: 区管销售.displayName,
          linkedProductOrderIds: 关联产品订单.map((项) => 项.id),
        },
      });
      await client.query("COMMIT");
      return this.查询详情("orders", id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string })?.code === "23505") {
        throw new 应用错误(
          "V3_QUOTE_ALREADY_CONVERTED",
          "该报价已转为订单，不能重复转单，请到订单中心查看。",
          409,
        );
      }
      throw error;
    } finally {
      client.release();
    }
  }

  public async 查询订单合同附件(
    订单编号: string,
    用户: 当前业务用户 | null,
  ): Promise<订单合同附件[]> {
    const 订单 = await this.查询详情("orders", 订单编号, 用户);
    const result = await this.pool.query<{
      id: string;
      file_name: string;
      mime_type: string;
      size_bytes: string | number;
      created_at: Date;
    }>(
      `
      SELECT id::text AS id, file_name, mime_type, size_bytes, created_at
      FROM crm.order_contract_attachments
      WHERE order_id = $1::uuid AND status_code = 'active'
      ORDER BY created_at, id
      `,
      [订单.id],
    );
    return result.rows.map((行) => ({
      id: 行.id,
      文件名: 行.file_name,
      MIME类型: 行.mime_type,
      大小: Number(行.size_bytes) || 0,
      下载地址: `/api/orders/${encodeURIComponent(订单.id)}/contract-attachments/${encodeURIComponent(行.id)}/download`,
      上传时间: 行.created_at.toISOString(),
    }));
  }

  public async 读取订单合同附件(
    订单编号: string,
    附件编号: string,
    用户: 当前业务用户 | null,
  ): Promise<订单合同附件文件> {
    const 订单 = await this.查询详情("orders", 订单编号, 用户);
    const result = await this.pool.query<{
      id: string;
      file_name: string;
      storage_name: string;
      mime_type: string;
      size_bytes: string | number;
      created_at: Date;
    }>(
      `
      SELECT id::text AS id, file_name, storage_name, mime_type, size_bytes, created_at
      FROM crm.order_contract_attachments
      WHERE order_id = $1::uuid
        AND id::text = $2
        AND status_code = 'active'
      LIMIT 1
      `,
      [订单.id, 附件编号],
    );
    const 附件 = result.rows[0];
    if (!附件) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_NOT_FOUND", "订单合同附件不存在。", 404);
    }
    if (!/^[0-9a-f-]{36}\.(pdf|docx?|xlsx?|png|jpe?g)$/i.test(附件.storage_name)) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_STORAGE_INVALID", "订单合同附件存储信息异常。", 500);
    }
    const 内容 = await fs.promises.readFile(path.join(订单合同附件目录(), 附件.storage_name));
    return {
      id: 附件.id,
      文件名: 附件.file_name,
      存储名: 附件.storage_name,
      MIME类型: 附件.mime_type,
      大小: Number(附件.size_bytes) || 内容.length,
      下载地址: `/api/orders/${encodeURIComponent(订单.id)}/contract-attachments/${encodeURIComponent(附件.id)}/download`,
      上传时间: 附件.created_at.toISOString(),
      内容,
    };
  }

  public async 申请订单修订(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    if (!上下文?.userId) throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再申请订单修订。", 401);
    if (!["partner_admin", "staff"].includes(上下文.roleCode)) {
      throw new 应用错误(
        "V3_ORDER_REVISION_PARTNER_REQUIRED",
        "只有渠道商企业管理员或员工可以申请订单回退修改。",
        403,
      );
    }
    const 原因 = 读取文本(输入, ["reason", "修改原因", "remark"], "");
    if (!原因)
      throw new 应用错误("V3_ORDER_REVISION_REASON_REQUIRED", "订单修订必须填写修改原因。", 400);
    const 输入明细 = 读取订单修订明细(输入);
    if (!输入明细.length)
      throw new 应用错误("V3_ORDER_REVISION_CHANGE_REQUIRED", "请至少保留一项报价模块明细。", 400);
    const 提交金额 = 读取订单调整金额(输入);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前结果 = await client.query<{
        id: string;
        status_code: string;
        customer_id: string | null;
        partner_id: string | null;
        owner_user_id: string | null;
        order_no: string | null;
        quote_id: string | null;
        total_amount: string | number;
      }>(
        `
        SELECT id::text AS id, status_code, customer_id::text AS customer_id,
          partner_id::text AS partner_id, owner_user_id::text AS owner_user_id,
          order_no, quote_id::text AS quote_id, total_amount
        FROM crm.orders
        WHERE id::text = $1 OR order_no = $1 OR pre_region_order_no = $1
        LIMIT 1 FOR UPDATE
        `,
        [id],
      );
      const 当前 = 当前结果.rows[0];
      if (!当前) throw new 应用错误("V3_STAGE9_NOT_FOUND", "订单不存在。", 404);
      if (
        ["processing", "shipped", "completed", "cancelled", "replaced"].includes(当前.status_code)
      ) {
        throw new 应用错误(
          "V3_ORDER_REVISION_STATUS_FORBIDDEN",
          "订单进入履约或终态后不能申请回退修改。",
          409,
        );
      }
      if (
        当前.owner_user_id !== 上下文.userId &&
        !上下文.partnerIds.includes(当前.partner_id || "")
      ) {
        throw new 应用错误(
          "V3_ORDER_REVISION_SCOPE_FORBIDDEN",
          "只能申请本人或本渠道商的订单修订。",
          403,
        );
      }
      const 明细 = 输入明细.length
        ? await 规范订单修订明细(
            client,
            输入明细,
            当前.quote_id,
            await 查询订单重提定价上下文(client, 当前.id),
          )
        : [];
      const 金额 = 计算订单修订金额(明细);
      if (提交金额 !== null && Math.abs(提交金额 - 金额) > 0.01) {
        throw new 应用错误(
          "V3_ORDER_REVISION_AMOUNT_MISMATCH",
          "订单金额必须与服务端计算的模块明细合计一致。",
          400,
        );
      }
      const 已有 = await client.query<{ id: string }>(
        `SELECT id::text AS id FROM crm.order_revision_requests WHERE order_id = $1::uuid AND status_code = 'pending' LIMIT 1`,
        [当前.id],
      );
      if (已有.rows[0])
        throw new 应用错误("V3_ORDER_REVISION_PENDING", "该订单已有待处理的修订申请。", 409);
      const 请求结果 = await client.query<{ id: string }>(
        `
        INSERT INTO crm.order_revision_requests (
          order_id, requested_by_user_id, requested_partner_id, reason, change_snapshot_json
        )
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb)
        RETURNING id::text AS id
        `,
        [
          当前.id,
          上下文.userId,
          当前.partner_id,
          原因,
          JSON.stringify({
            newAmount: 金额,
            items: 明细,
            sourceStatus: 当前.status_code,
            priceSource: "server_quote_rule",
          }),
        ],
      );
      const 请求编号 = 请求结果.rows[0]?.id;
      if (!请求编号)
        throw new 应用错误("V3_ORDER_REVISION_WRITE_FAILED", "订单修订申请写入失败。", 500);
      await client.query(
        `UPDATE crm.orders SET status_code = 'revision_requested', updated_at = now(), row_version = row_version + 1, extra_json = extra_json || $2::jsonb WHERE id = $1::uuid`,
        [
          当前.id,
          JSON.stringify({
            status: "revision_requested",
            revisionRequestId: 请求编号,
            revisionReason: 原因,
          }),
        ],
      );
      await 暂停订单审批待办(client, 当前.id, 用户);
      await client.query(
        `
        INSERT INTO ops.approvals (
          v2_source_id, approval_type_code, target_type, target_id, applicant_user_id,
          applicant_partner_id, status_code, created_at, updated_at, extra_json
        )
        VALUES ($1, 'order_revision', 'order_revision', $2::uuid, $3::uuid, $4::uuid, 'pending', now(), now(), $5::jsonb)
        `,
        [
          `order-revision:${请求编号}`,
          当前.id,
          上下文.userId,
          当前.partner_id,
          JSON.stringify({
            status: "pending",
            type: "order_revision",
            requestId: 请求编号,
            targetNo: 当前.order_no || 当前.id,
            reason: 原因,
            newAmount: 金额,
            items: 明细,
          }),
        ],
      );
      await client.query(
        `INSERT INTO ops.approval_events (approval_id, event_code, to_status_code, reason, extra_json)
         SELECT id, 'submit', 'pending', $2, $3::jsonb FROM ops.approvals WHERE v2_source_id = $1`,
        [
          `order-revision:${请求编号}`,
          原因,
          JSON.stringify({ actorName: 用户?.displayName || "", requestId: 请求编号 }),
        ],
      );
      await 写入审计日志(client, {
        用户,
        模块: "orders",
        动作: "request_revision",
        对象类型: "order",
        对象编号: 当前.id,
        对象名称: 当前.order_no || 当前.id,
        结果: "success",
        说明: "已提交订单回退修改申请，等待超级管理员审核。",
        变更后: { requestId: 请求编号, reason: 原因, newAmount: 金额, items: 明细 },
      });
      await 写入订单发件箱事件(client, 当前.id, "crm.order.revision.requested", {
        revisionRequestId: 请求编号,
        reason: 原因,
      });
      await client.query("COMMIT");
      return this.查询详情("orders", 当前.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新订单修订申请(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 上下文 = await this.解析当前用户上下文(用户);
    校验超级管理员上下文(上下文);
    if (!上下文) throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再审核订单修订。", 401);
    const action = 读取文本(输入, ["action", "status"], "reject");
    if (!["approve", "reject"].includes(action)) {
      throw new 应用错误("V3_ORDER_REVISION_ACTION_INVALID", "订单修订审核动作不正确。", 400);
    }
    const 审核原因 = 读取文本(输入, ["reason", "remark", "审核意见"], "");
    if (action === "reject" && !审核原因) {
      throw new 应用错误(
        "V3_ORDER_REVISION_REVIEW_REASON_REQUIRED",
        "驳回订单修订必须填写原因。",
        400,
      );
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 请求结果 = await client.query<{
        id: string;
        order_id: string;
        status_code: string;
        order_status_code: string;
        reason: string;
        change_snapshot_json: Record<string, unknown>;
        order_no: string | null;
        customer_id: string | null;
        partner_id: string | null;
        owner_user_id: string | null;
        total_amount: string | number;
        quote_id: string | null;
        revision_no: number;
      }>(
        `
        SELECT rr.id::text AS id, rr.order_id::text AS order_id, rr.status_code,
          o.status_code AS order_status_code, rr.reason,
          rr.change_snapshot_json, o.order_no, o.customer_id::text AS customer_id,
          o.partner_id::text AS partner_id, o.owner_user_id::text AS owner_user_id,
          o.total_amount, o.quote_id::text AS quote_id, o.revision_no
        FROM crm.order_revision_requests rr
        JOIN crm.orders o ON o.id = rr.order_id
        WHERE rr.id::text = $1
        LIMIT 1 FOR UPDATE OF rr, o
        `,
        [id],
      );
      const 请求 = 请求结果.rows[0];
      if (!请求) throw new 应用错误("V3_ORDER_REVISION_NOT_FOUND", "订单修订申请不存在。", 404);
      if (请求.status_code !== "pending")
        throw new 应用错误("V3_ORDER_REVISION_ALREADY_REVIEWED", "订单修订申请已处理。", 409);
      const 审批 = action === "approve";
      if (!审批) {
        const 原状态 = 读取文本(请求.change_snapshot_json, ["sourceStatus"], "confirmed");
        await client.query(
          `UPDATE crm.order_revision_requests SET status_code = 'rejected', reviewed_by_user_id = $2::uuid, reviewed_at = now(), review_reason = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1::uuid`,
          [请求.id, 上下文.userId, 审核原因],
        );
        await client.query(
          `UPDATE crm.orders SET status_code = $2, updated_at = now(), row_version = row_version + 1, extra_json = extra_json || $3::jsonb WHERE id = $1::uuid AND status_code = 'revision_requested'`,
          [
            请求.order_id,
            原状态,
            JSON.stringify({ status: 原状态, revisionReviewReason: 审核原因 }),
          ],
        );
        await client.query(
          `UPDATE ops.approvals SET status_code = 'rejected', updated_at = now(), extra_json = extra_json || $2::jsonb WHERE v2_source_id = $1`,
          [
            `order-revision:${请求.id}`,
            JSON.stringify({ status: "rejected", reviewRemark: 审核原因 }),
          ],
        );
        await client.query(
          `INSERT INTO ops.approval_events (approval_id, event_code, from_status_code, to_status_code, reason, extra_json)
           SELECT id, 'reject', 'pending', 'rejected', $2, $3::jsonb FROM ops.approvals WHERE v2_source_id = $1`,
          [
            `order-revision:${请求.id}`,
            审核原因,
            JSON.stringify({ actorName: 用户?.displayName || "" }),
          ],
        );
        await 写入订单状态历史(client, {
          订单编号: 请求.order_id,
          原状态: "revision_requested",
          新状态: 原状态,
          原因: 审核原因,
          用户,
        });
        const 原审批步骤 = 订单状态审批步骤(原状态);
        if (原审批步骤) {
          await 写入订单审批待办(client, {
            订单编号: 请求.order_id,
            步骤: 原审批步骤,
            原因: "订单回退修改申请已驳回，恢复原审批节点",
            用户,
          });
        }
        await 写入审计日志(client, {
          用户,
          模块: "orders",
          动作: "review_revision",
          对象类型: "order",
          对象编号: 请求.order_id,
          对象名称: 请求.order_no || 请求.order_id,
          结果: "rejected",
          说明: "超级管理员驳回订单修订申请。",
          变更后: { requestId: 请求.id, reason: 审核原因 },
        });
        await client.query("COMMIT");
        return this.查询详情("orders", 请求.order_id, 用户);
      }
      if (
        ["processing", "shipped", "completed", "cancelled", "replaced"].includes(
          请求.order_status_code,
        )
      ) {
        throw new 应用错误(
          "V3_ORDER_REVISION_STATUS_FORBIDDEN",
          "原订单已进入履约或终态，不能生成修订版本。",
          409,
        );
      }
      const 快照 = 请求.change_snapshot_json || {};
      if (!请求.quote_id)
        throw new 应用错误(
          "V3_ORDER_REVISION_QUOTE_REQUIRED",
          "订单缺少关联报价，不能修改报价单。",
          409,
        );
      const 明细 = 读取订单修订明细(快照);
      const 规范明细 = 明细.length
        ? await 规范订单修订明细(
            client,
            明细,
            请求.quote_id,
            await 查询订单重提定价上下文(client, 请求.order_id),
          )
        : null;
      const 金额 = 计算订单修订金额(规范明细 || []);
      await 同步订单关联报价(client, {
        订单编号: 请求.order_id,
        报价编号: 请求.quote_id,
        明细: 规范明细,
        金额,
        原因: 请求.reason,
        用户,
        快照前编号: `order-revision-before:${请求.id}`,
        快照后编号: `order-revision-after:${请求.id}`,
      });
      const 渠道层级 = await client.query<{ partner_level_code: string | null }>(
        `SELECT partner_level_code FROM channel.partners WHERE id = $1::uuid`,
        [请求.partner_id],
      );
      const 初始状态 =
        渠道层级.rows[0]?.partner_level_code === "secondary"
          ? "pending_primary_confirm"
          : "primary_confirmed";
      await client.query(
        `UPDATE crm.orders SET status_code = $2, total_amount = $3, revision_no = revision_no + 1, updated_at = now(), row_version = row_version + 1, extra_json = extra_json || $4::jsonb WHERE id = $1::uuid`,
        [
          请求.order_id,
          初始状态,
          金额,
          JSON.stringify({
            status: 初始状态,
            total: 金额,
            amount: 金额,
            revisionRequestId: 请求.id,
            revisionNo: 请求.revision_no + 1,
            reviewRemark: 审核原因 || "超级管理员批准订单修订。",
          }),
        ],
      );
      await client.query(
        `UPDATE crm.order_revision_requests SET status_code = 'applied', reviewed_by_user_id = $2::uuid, reviewed_at = now(), review_reason = $3, result_order_id = $4::uuid, updated_at = now(), row_version = row_version + 1 WHERE id = $1::uuid`,
        [请求.id, 上下文.userId, 审核原因 || "超级管理员批准订单修订。", 请求.order_id],
      );
      await client.query(
        `UPDATE ops.approvals SET status_code = 'approved', updated_at = now(), extra_json = extra_json || $2::jsonb WHERE v2_source_id = $1`,
        [
          `order-revision:${请求.id}`,
          JSON.stringify({ status: "approved", resultOrderId: 请求.order_id }),
        ],
      );
      await client.query(
        `INSERT INTO ops.approval_events (approval_id, event_code, from_status_code, to_status_code, reason, extra_json)
         SELECT id, 'approve', 'pending', 'approved', $2, $3::jsonb FROM ops.approvals WHERE v2_source_id = $1`,
        [
          `order-revision:${请求.id}`,
          审核原因 || "超级管理员批准订单修订。",
          JSON.stringify({ actorName: 用户?.displayName || "", resultOrderId: 请求.order_id }),
        ],
      );
      await 写入订单状态历史(client, {
        订单编号: 请求.order_id,
        原状态: 请求.order_status_code,
        新状态: 初始状态,
        原因: `订单修订已批准，按原编号重新进入审批链：${请求.reason}`,
        用户,
      });
      await 写入订单审批待办(client, {
        订单编号: 请求.order_id,
        步骤: 初始状态 === "pending_primary_confirm" ? "primary_confirm" : "region_confirm",
        原因: "订单修订已批准，原订单重新进入审批链",
        用户,
      });
      await 写入订单发件箱事件(client, 请求.order_id, "crm.order.approval.pending", {
        status: 初始状态,
        step: 初始状态 === "pending_primary_confirm" ? "primary_confirm" : "region_confirm",
        revisionRequestId: 请求.id,
      });
      await 写入审计日志(client, {
        用户,
        模块: "orders",
        动作: "apply_revision",
        对象类型: "order",
        对象编号: 请求.order_id,
        对象名称: 请求.order_no || 请求.order_id,
        结果: "success",
        说明: "订单修订申请已批准，原报价单和原订单按同一编号更新。",
        变更后: { revisionRequestId: 请求.id, quoteId: 请求.quote_id, amount: 金额 },
      });
      await client.query("COMMIT");
      return this.查询详情("orders", 请求.order_id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新订单状态(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 当前用户上下文 = await this.解析当前用户上下文(用户);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        id: string;
        status_code: string;
        total_amount: string | number;
        row_version: number;
        extra_json: Record<string, unknown> | null;
        order_no: string;
        pre_region_order_no: string | null;
        region_confirmed_by_user_id: string | null;
        region_confirmed_at: Date | null;
        v2_source_id: string | null;
        legacy_v2_status: string | null;
        is_legacy_v2_initial: boolean;
        quote_type_code: string | null;
        pricing_status_code: string | null;
        owner_user_id: string | null;
        creator_user_id: string | null;
        partner_id: string | null;
        customer_name: string | null;
        assigned_region_manager_user_id: string | null;
        assigned_region_manager_name: string | null;
      }>(
        `
        SELECT
          o.id::text AS id,
          o.status_code,
          o.total_amount,
          o.row_version::int AS row_version,
          o.extra_json,
          o.order_no,
          o.pre_region_order_no,
          o.region_confirmed_by_user_id::text AS region_confirmed_by_user_id,
          o.region_confirmed_at,
          o.quote_type_code,
          o.pricing_status_code,
          o.owner_user_id::text AS owner_user_id,
          COALESCE(NULLIF(o.extra_json->>'submittedByUserId', ''), o.owner_user_id::text) AS creator_user_id,
          o.partner_id::text AS partner_id,
          c.customer_name,
          o.assigned_region_manager_user_id::text AS assigned_region_manager_user_id,
          assigned_manager.display_name AS assigned_region_manager_name,
          o.v2_source_id,
          COALESCE(
            NULLIF(migration.v2_data(v2_raw.redacted_json)->>'status', ''),
            NULLIF(o.extra_json->>'status', '')
          ) AS legacy_v2_status,
          o.v2_source_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
              FROM crm.order_status_history h
              WHERE h.order_id = o.id
                AND COALESCE(h.reason, '') <> '升级补齐订单审批状态机初始记录'
            ) AS is_legacy_v2_initial
        FROM crm.orders o
        LEFT JOIN crm.customers c ON c.id = o.customer_id
        LEFT JOIN iam.users assigned_manager
          ON assigned_manager.id = o.assigned_region_manager_user_id
        LEFT JOIN LATERAL (
          SELECT r.redacted_json
          FROM migration.v2_raw_records r
          WHERE r.entity_name = 'orders'
            AND r.source_id = o.v2_source_id
          ORDER BY r.source_updated_at DESC NULLS LAST, r.created_at DESC
          LIMIT 1
        ) v2_raw ON true
        WHERE o.id::text = $1 OR o.v2_source_id = $1 OR o.order_no = $1 OR o.pre_region_order_no = $1
        LIMIT 1
        FOR UPDATE OF o
        `,
        [id],
      );
      const 订单 = 当前.rows[0];
      if (!订单) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到业务记录。", 404);
      const 客户端订单版本 = 读取可空整数(输入, ["rowVersion", "版本号"]);
      if (客户端订单版本 !== null && 客户端订单版本 !== Number(订单.row_version)) {
        throw new 应用错误(
          "V3_ORDER_VERSION_CONFLICT",
          "订单已被其他操作更新，请刷新后重新确认金额和状态。",
          409,
        );
      }
      if (["replaced"].includes(订单.status_code)) {
        throw new 应用错误(
          "V3_ORDER_REPLACED_READ_ONLY",
          "已替换订单仅可查看，不能继续流转。",
          409,
        );
      }
      if (订单.status_code === "revision_requested") {
        throw new 应用错误("V3_ORDER_REVISION_PENDING", "订单已有待处理的回退修改申请。", 409);
      }
      const 请求状态 = 规范订单状态(读取文本(输入, ["status", "状态"], "confirmed"));
      const 请求动作 = 读取文本(输入, ["action"], "");
      const 报价类型 = 解析报价类型(订单.quote_type_code);
      // 一级确认必须由一级渠道商完成，管理端在待一级确认阶段只能等待。
      if (请求动作 === "primary_confirm") {
        if (订单.status_code !== "pending_primary_confirm") {
          throw new 应用错误(
            "V3_ORDER_PRIMARY_STATUS_INVALID",
            "当前订单不在待一级确认阶段。",
            409,
          );
        }
        if (当前用户上下文?.roleCode !== "partner_admin") {
          throw new 应用错误(
            "V3_ORDER_PRIMARY_PARTNER_REQUIRED",
            "仅订单指定的一级渠道商管理员可以执行一级确认。",
            403,
          );
        }
        await 校验订单所属一级渠道(client, 订单.id, 当前用户上下文);
      }
      // 区管确认与调价必须先校验订单所属区域，避免跨区域权限旁路。
      if (请求动作 === "region_confirm" || 请求动作 === "price_adjust") {
        // 先做身份与区域校验，再判断状态，避免未授权请求通过状态码探测订单。
        await 校验订单所属区域区管(client, 订单.id, 当前用户上下文);
        if (订单.status_code !== "primary_confirmed") {
          throw new 应用错误("V3_ORDER_REGION_STATUS_INVALID", "当前订单不在待区管确认阶段。", 409);
        }
        if (
          请求动作 === "region_confirm" &&
          报价类型 === "standard" &&
          订单.pricing_status_code !== "priced"
        ) {
          throw new 应用错误(
            "V3_ORDER_REGION_PRICE_REQUIRED",
            "标准产品报价订单必须先由区管补充大于 0 的订单价格，不能直接提交超管确认。",
            409,
          );
        }
      }
      if (请求动作 === "superadmin_confirm") {
        if (订单.status_code !== "pending_superadmin_confirm") {
          throw new 应用错误(
            "V3_ORDER_SUPERADMIN_STATUS_INVALID",
            "当前订单不在待超管确认阶段。",
            409,
          );
        }
        if (报价类型 === "standard" && 订单.pricing_status_code !== "priced") {
          throw new 应用错误(
            "V3_ORDER_REGION_PRICE_REQUIRED",
            "标准产品报价订单必须由区管补充订单价格后才能提交超管确认。",
            409,
          );
        }
        校验超级管理员上下文(当前用户上下文);
      }
      const 原因 = 读取文本(输入, ["reason", "remark", "adjustmentReason", "审核意见"], "");
      if (请求状态 === "cancelled") {
        if (!原因.trim()) {
          throw new 应用错误("V3_ORDER_CANCEL_REASON_REQUIRED", "取消订单必须填写原因。", 400);
        }
        if (原因.length > 500) {
          throw new 应用错误("V3_ORDER_CANCEL_REASON_INVALID", "取消原因不能超过500个字符。", 400);
        }
        await 校验订单取消权限(client, {
          订单编号: 订单.id,
          订单状态: 订单.status_code,
          负责人编号: 订单.creator_user_id,
          渠道编号: 订单.partner_id,
          用户: 当前用户上下文,
        });
      }
      const 是审批驳回 = ["primary_rejected", "rejected"].includes(请求状态);
      const 退回目标 = 读取文本(输入, ["returnTarget", "退回目标"], "");
      const 是审批退回 = [
        "returned_to_region",
        "returned_to_primary",
        "returned_to_secondary",
      ].includes(请求状态);
      if (是审批驳回 && !原因) {
        throw new 应用错误("V3_ORDER_REJECT_REASON_REQUIRED", "驳回订单必须填写驳回原因。", 400);
      }
      if (是审批驳回 && 原因.length > 500) {
        throw new 应用错误("V3_ORDER_REJECT_REASON_INVALID", "驳回原因不能超过500个字符。", 400);
      }
      if (
        订单.status_code === "pending_primary_confirm" &&
        [
          "primary_confirmed",
          "confirmed",
          "processing",
          "pending_superadmin_confirm",
          "primary_rejected",
          "returned_to_secondary",
        ].includes(请求状态)
      ) {
        await 校验订单所属一级渠道(client, 订单.id, 当前用户上下文);
      }
      // 区管的所有订单写操作都必须限制在订单所属区域；仅校验确认、调价和驳回，
      // 会让跨区区管通过普通状态流转（例如 processing）绕过数据范围。
      if (当前用户上下文?.roleCode === "region_manager") {
        await 校验订单所属区域区管(client, 订单.id, 当前用户上下文);
      }
      if (是审批驳回) {
        if (订单.status_code === "primary_confirmed" && 请求状态 === "rejected") {
          await 校验订单所属区域区管(client, 订单.id, 当前用户上下文);
        } else if (订单.status_code === "pending_superadmin_confirm" && 请求状态 === "rejected") {
          校验超级管理员上下文(当前用户上下文);
        } else if (!(
          订单.status_code === "pending_primary_confirm" && 请求状态 === "primary_rejected"
        )) {
          throw new 应用错误(
            "V3_ORDER_REJECT_STATUS_INVALID",
            "当前订单不在可驳回的审批节点。",
            409,
          );
        }
      }
      if (是审批退回 && !原因) {
        throw new 应用错误("V3_ORDER_REJECT_REASON_REQUIRED", "退回订单必须填写原因。", 400);
      }
      if (是审批退回 && 原因.length > 500) {
        throw new 应用错误("V3_ORDER_REJECT_REASON_INVALID", "退回原因不能超过500个字符。", 400);
      }
      if (是审批退回) {
        if (订单.status_code === "primary_confirmed") {
          await 校验订单所属区域区管(client, 订单.id, 当前用户上下文);
          if (!["returned_to_primary", "returned_to_secondary"].includes(请求状态)) {
            throw new 应用错误(
              "V3_ORDER_RETURN_TARGET_INVALID",
              "区管只能退回一级或二级渠道商。",
              400,
            );
          }
        } else if (
          订单.status_code === "pending_primary_confirm" &&
          请求状态 === "returned_to_secondary"
        ) {
          await 校验订单所属一级渠道(client, 订单.id, 当前用户上下文);
        } else if (订单.status_code === "pending_superadmin_confirm") {
          校验超级管理员上下文(当前用户上下文);
          if (
            !["returned_to_region", "returned_to_primary", "returned_to_secondary"].includes(
              请求状态,
            )
          ) {
            throw new 应用错误("V3_ORDER_RETURN_TARGET_INVALID", "超管退回目标不正确。", 400);
          }
        } else {
          throw new 应用错误(
            "V3_ORDER_RETURN_STATUS_INVALID",
            "当前订单不在可退回的审批节点。",
            409,
          );
        }
        if (退回目标 && 退回目标 !== 请求状态.replace("returned_to_", "")) {
          throw new 应用错误("V3_ORDER_RETURN_TARGET_INVALID", "退回目标与订单状态不一致。", 400);
        }
      }
      const 调价金额 = 读取订单调整金额(输入);
      const 是否调价 = 调价金额 !== null || 请求动作 === "price_adjust";
      if (是否调价) {
        await 校验订单所属区域区管(client, 订单.id, 当前用户上下文);
      }
      if (请求动作 === "price_adjust" && 报价类型 === "standard" && (调价金额 ?? 0) <= 0) {
        throw new 应用错误(
          "V3_ORDER_REGION_PRICE_REQUIRED",
          "标准产品报价订单必须先补充大于 0 的最终订单价格。",
          400,
        );
      }
      if (
        报价类型 === "standard" &&
        请求动作 === "region_confirm" &&
        订单.pricing_status_code !== "priced"
      ) {
        throw new 应用错误(
          "V3_ORDER_REGION_PRICE_REQUIRED",
          "标准产品报价订单必须由区管补充订单价格后才能继续确认。",
          409,
        );
      }
      const V2历史初始状态 = 规范V2历史订单状态(订单.legacy_v2_status || "");
      const 按V2历史流程 = Boolean(
        订单.v2_source_id && 订单.is_legacy_v2_initial && V2历史初始状态,
      );
      if (
        !按V2历史流程 &&
        请求状态 !== "cancelled" &&
        !订单状态流转可执行(订单.status_code, 请求状态)
      ) {
        throw new 应用错误(
          "V3_ORDER_TRANSITION_INVALID",
          "当前订单状态不允许流转到目标状态，请刷新后重试。",
          409,
        );
      }
      const 状态 = 按V2历史流程
        ? 推导V2历史订单下一状态(V2历史初始状态, 请求状态)
        : 请求状态 === "cancelled"
          ? "cancelled"
          : 是否调价
            ? "pending_superadmin_confirm"
            : 推导订单下一状态(订单.status_code, 请求状态);
      if (
        报价类型 === "standard" &&
        ["pending_superadmin_confirm", "confirmed"].includes(状态) &&
        订单.pricing_status_code !== "priced" &&
        !(是否调价 && (调价金额 ?? 0) > 0)
      ) {
        throw new 应用错误(
          "V3_ORDER_REGION_PRICE_REQUIRED",
          "标准产品报价订单尚未补价，不能提交超管确认。",
          409,
        );
      }
      if (状态 === 订单.status_code) {
        throw new 应用错误(
          "V3_ORDER_STATUS_UNCHANGED",
          "订单状态已变化或当前状态无需重复提交，请刷新后重试。",
          409,
        );
      }
      if (
        !按V2历史流程 &&
        订单.status_code === "primary_confirmed" &&
        状态 === "pending_superadmin_confirm"
      ) {
        await 校验订单所属区域区管(client, 订单.id, 当前用户上下文);
      }
      if (!是否调价 && 订单.status_code === "pending_superadmin_confirm" && 状态 === "confirmed") {
        校验超级管理员上下文(当前用户上下文);
      }
      const 操作人 = 用户?.displayName || 读取文本(输入, ["operatorName"], "阶段9测试账号");
      const 旧金额 = Number(订单.total_amount) || 0;
      const extra = 订单.extra_json || {};
      const 调价记录 = 是否调价
        ? [
            ...(Array.isArray(extra.priceAdjustments) ? extra.priceAdjustments : []),
            {
              oldAmount: 旧金额,
              newAmount: 调价金额 ?? 旧金额,
              reason: 原因,
              operatorName: 操作人,
              timestamp: new Date().toISOString(),
              adjustedAt: new Date().toISOString(),
              approvalNode: 状态,
              orderNo: 订单.order_no,
              fromRowVersion: Number(订单.row_version),
              toRowVersion: Number(订单.row_version) + 1,
            },
          ]
        : undefined;
      const 需要生成正式编号 =
        !按V2历史流程 &&
        !订单.region_confirmed_at &&
        !是审批退回 &&
        (是否调价 ||
          (订单.status_code === "primary_confirmed" && 状态 === "pending_superadmin_confirm"));
      const 正式编号结果 = 需要生成正式编号
        ? await 生成区管正式订单编号(client, 订单.id, 当前用户上下文)
        : null;
      const 更新结果 = await client.query(
        `
        UPDATE crm.orders
        SET status_code = $2,
            total_amount = COALESCE($4::numeric, total_amount),
            pricing_status_code = CASE
              WHEN $4::numeric IS NOT NULL AND quote_type_code = 'standard' THEN 'priced'
              ELSE pricing_status_code
            END,
            order_no = COALESCE($5, order_no),
            pre_region_order_no = COALESCE($6, pre_region_order_no),
            region_confirmed_by_user_id = COALESCE($7::uuid, region_confirmed_by_user_id),
            region_confirmed_at = CASE WHEN $5 IS NULL THEN region_confirmed_at ELSE now() END,
            region_confirmed_email_prefix = COALESCE($8, region_confirmed_email_prefix),
            region_confirmed_username = COALESCE($9, region_confirmed_username),
            agreement_no_snapshot = COALESCE($10, agreement_no_snapshot),
            country_calling_code_snapshot = COALESCE($11, country_calling_code_snapshot),
            contract_sequence = COALESCE($12::integer, contract_sequence),
            contract_year = COALESCE($13::integer, contract_year),
            updated_at = now(),
            row_version = row_version + 1,
            extra_json = extra_json || $3::jsonb
        WHERE id = $1::uuid
          AND status_code = $14
          AND ($15::integer IS NULL OR row_version = $15::integer)
        `,
        [
          订单.id,
          状态,
          JSON.stringify({
            status: 状态,
            amount: 调价金额 ?? undefined,
            total: 调价金额 ?? undefined,
            pricingStatus: 调价金额 !== null && 报价类型 === "standard" ? "priced" : undefined,
            pricingStatusName: 调价金额 !== null && 报价类型 === "standard" ? "已定价" : undefined,
            priceAdjustments: 调价记录,
            reviewRemark: 原因,
            returnTarget: 是审批退回 ? 请求状态.replace("returned_to_", "") : undefined,
            lastOperatorName: 操作人,
            updatedByName: 操作人,
            id: 正式编号结果?.订单编号,
            formalOrderNo: 正式编号结果?.订单编号,
            preRegionOrderNo: 正式编号结果?.前置订单编号,
            agreementNo: 正式编号结果?.协议编号,
            countryCallingCode: 正式编号结果?.国家电话区号,
            contractSequence: 正式编号结果?.合同流水号,
            contractYear: 正式编号结果?.合同年份,
            regionConfirmedByUsername: 正式编号结果?.区管账号,
            regionConfirmedEmailPrefix: 正式编号结果?.邮箱前缀,
            numberNotice: 正式编号结果?.邮箱缺失提示 || undefined,
          }),
          调价金额,
          正式编号结果?.订单编号 || null,
          正式编号结果?.前置订单编号 || null,
          正式编号结果?.区管用户编号 || null,
          正式编号结果?.邮箱前缀 || null,
          正式编号结果?.区管账号 || null,
          正式编号结果?.协议编号 || null,
          正式编号结果?.国家电话区号 || null,
          正式编号结果?.合同流水号 || null,
          正式编号结果?.合同年份 || null,
          订单.status_code,
          客户端订单版本,
        ],
      );
      if (更新结果.rowCount !== 1) {
        throw new 应用错误("V3_ORDER_STATUS_CONFLICT", "订单状态已变化，请刷新后重试。", 409);
      }
      if (状态 === "confirmed" && 订单.status_code !== "confirmed") {
        await 应用订单质保自动日期(client, 订单.id);
      }
      await 写入订单状态历史(client, {
        订单编号: 订单.id,
        原状态: 按V2历史流程 ? V2历史初始状态 : 订单.status_code,
        新状态: 状态,
        原因:
          原因 ||
          (按V2历史流程
            ? "V2历史订单按原流程流转"
            : 是否调价
              ? "区管调价后提交超管确认"
              : "订单状态流转"),
        用户,
      });
      await 同步订单关联商机阶段(client, {
        订单编号: 订单.id,
        订单新状态: 状态,
        用户,
        原因:
          原因 ||
          (按V2历史流程
            ? "V2历史订单按原流程流转"
            : 是否调价
              ? "区管调价后提交超管确认"
              : "订单状态流转"),
      });
      if (按V2历史流程) {
        await 关闭V2历史订单审批待办(client, 订单.id, 用户);
      } else {
        await 同步订单审批链路(client, {
          订单编号: 订单.id,
          原状态: 订单.status_code,
          新状态: 状态,
          是否调价,
          原因,
          用户,
        });
        await 写入订单预审自动发起事件(client, {
          订单编号: 订单.id,
          订单编号文本: 正式编号结果?.订单编号 || 订单.order_no,
          原状态: 订单.status_code,
          新状态: 状态,
          是否当前调价: 是否调价,
          是否存在调价记录: Array.isArray(订单.extra_json?.priceAdjustments),
          审批轮次: Math.max(1, Number(订单.extra_json?.approvalRound || 0)),
          区管用户编号: 正式编号结果?.区管用户编号 || 订单.region_confirmed_by_user_id,
          用户,
        });
      }
      if (状态 === "cancelled") {
        await 关闭订单全部审批待办(client, 订单.id, 原因, 用户);
        await 写入订单取消通知(client, {
          订单编号: 订单.id,
          订单编号文本: 正式编号结果?.订单编号 || 订单.order_no || 订单.id,
          订单客户名称: 订单.customer_name || "",
          取消原因: 原因,
          接收用户编号: 订单.owner_user_id,
          操作人: 操作人,
        });
      }
      await 写入订单发件箱事件(
        client,
        订单.id,
        "crm.order.status.changed",
        {
          fromStatus: 订单.status_code,
          toStatus: 状态,
          priceAdjusted: 是否调价,
        },
        用户,
        原因,
      );
      const 订单编号文本 = 正式编号结果?.订单编号 || 订单.order_no || 订单.id;
      await 写入审计日志(client, {
        用户,
        模块: "orders",
        动作: 订单流转审计动作(状态, 是否调价),
        对象类型: "order",
        对象编号: 订单.id,
        对象名称: 订单编号文本,
        结果: "success",
        说明: `订单「${订单编号文本}」状态由「${状态中文[订单.status_code] || 订单.status_code}」变更为「${状态中文[状态] || 状态}」${是否调价 ? "（区管调价）" : ""}${原因 ? `，原因：${原因}` : ""}。`,
        变更前: {
          status: 订单.status_code,
          totalAmount: 旧金额,
          assignedRegionManagerUserId: 订单.assigned_region_manager_user_id || "",
        },
        变更后: {
          status: 状态,
          totalAmount: 调价金额 ?? 旧金额,
          priceAdjusted: 是否调价,
          priceAdjustments: 调价记录,
          assignedRegionManagerUserId: 订单.assigned_region_manager_user_id || "",
          assignedRegionManagerName: 订单.assigned_region_manager_name || "",
          formalNumberRegionManagerUserId: 正式编号结果?.区管用户编号 || "",
          formalNumberRegionManagerName: 正式编号结果?.区管账号 || "",
          fallbackBySuperadmin:
            当前用户上下文?.roleCode === "superadmin" && 订单.status_code === "primary_confirmed",
        },
      });
      await client.query("COMMIT");
      return this.查询订单操作结果(订单.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 重新提交订单(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<阶段9记录> {
    const 当前用户上下文 = await this.解析当前用户上下文(用户);
    const 原因 = 读取文本(输入, ["reason", "remark", "修改原因"], "");
    if (!原因)
      throw new 应用错误(
        "V3_ORDER_RESUBMIT_REASON_REQUIRED",
        "重新提交订单必须填写修改原因。",
        400,
      );
    if (原因.length > 500) {
      throw new 应用错误(
        "V3_ORDER_RESUBMIT_REASON_INVALID",
        "重新提交原因不能超过500个字符。",
        400,
      );
    }
    const 输入明细 = 读取订单修订明细(输入);
    if (!输入明细.length)
      throw new 应用错误("V3_ORDER_RESUBMIT_CHANGE_REQUIRED", "请至少保留一项报价模块明细。", 400);
    const 提交金额 = 读取订单调整金额(输入);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 结果 = await client.query<{
        id: string;
        status_code: string;
        partner_id: string | null;
        owner_user_id: string | null;
        quote_id: string | null;
        total_amount: string | number;
        order_no: string | null;
        extra_json: Record<string, unknown> | null;
      }>(
        `
        SELECT id::text AS id, status_code, partner_id::text AS partner_id,
          owner_user_id::text AS owner_user_id, quote_id::text AS quote_id,
          total_amount, order_no, extra_json
        FROM crm.orders
        WHERE id::text = $1 OR order_no = $1 OR pre_region_order_no = $1
        LIMIT 1
        FOR UPDATE
        `,
        [id],
      );
      const 订单 = 结果.rows[0];
      if (!订单) throw new 应用错误("V3_STAGE9_NOT_FOUND", "订单不存在。", 404);
      const 新状态 = 退回修改状态对应审批状态(订单.status_code);
      if (!新状态) {
        throw new 应用错误(
          "V3_ORDER_RESUBMIT_STATUS_INVALID",
          "当前订单不在退回修改状态，不能重新提交。",
          409,
        );
      }
      await 校验订单重提权限(client, 订单.id, 当前用户上下文);
      if (输入明细.length && !订单.quote_id) {
        throw new 应用错误(
          "V3_ORDER_RESUBMIT_QUOTE_REQUIRED",
          "订单缺少关联报价，不能修改模块明细。",
          409,
        );
      }
      const 定价上下文 = await 查询订单重提定价上下文(client, 订单.id);
      const 当前明细结果 = await client.query<订单修订明细项>(
        `SELECT oi.item_name AS "itemName", qi.product_ref_type AS "productRefType", qi.product_ref_id::text AS "productRefId",
           oi.quantity, oi.unit_price AS "unitPrice", oi.line_amount AS "lineAmount"
         FROM crm.order_items oi
         LEFT JOIN crm.quote_items qi ON qi.id = oi.quote_item_id
         WHERE oi.order_id = $1::uuid ORDER BY oi.id`,
        [订单.id],
      );
      const 当前明细 = 当前明细结果.rows.map((项目) => ({
        itemName: 项目.itemName,
        quantity: Number(项目.quantity),
        unitPrice: Number(项目.unitPrice),
        lineAmount: Number(项目.lineAmount),
        ...(项目.productRefType ? { productRefType: 项目.productRefType } : {}),
        ...(项目.productRefId ? { productRefId: 项目.productRefId } : {}),
      }));
      const 明细 = 输入明细.length
        ? await 规范订单修订明细(client, 输入明细, 订单.quote_id, 定价上下文)
        : [];
      const 新金额 = 计算订单修订金额(明细);
      if (提交金额 !== null && Math.abs(提交金额 - 新金额) > 0.01) {
        throw new 应用错误(
          "V3_ORDER_RESUBMIT_AMOUNT_MISMATCH",
          "订单金额必须与服务端计算的模块明细合计一致。",
          400,
        );
      }
      if (
        Math.abs(新金额 - (Number(订单.total_amount) || 0)) <= 0.01 &&
        (!明细.length || 订单修订明细相同(明细, 当前明细))
      ) {
        throw new 应用错误(
          "V3_ORDER_RESUBMIT_NO_EFFECTIVE_CHANGE",
          "请实际修改模块、数量、单价或订单金额后再提交。",
          400,
        );
      }
      const 最大预审轮次结果 = await client.query<{ max_approval_round: number | null }>(
        `SELECT MAX(approval_round)::integer AS max_approval_round
         FROM integration.order_preapproval_requests
         WHERE order_id = $1::uuid`,
        [订单.id],
      );
      const 最大历史预审轮次 = Number(最大预审轮次结果.rows[0]?.max_approval_round || 0);
      const 轮次 = Math.max(Number(订单.extra_json?.approvalRound || 0), 最大历史预审轮次) + 1;
      const 修改记录 = {
        reason: 原因,
        amount: 新金额,
        items: 明细,
        operatorName: 用户?.displayName || "阶段9测试账号",
        submittedAt: new Date().toISOString(),
        fromStatus: 订单.status_code,
        toStatus: 新状态,
      };
      if (订单.quote_id) {
        await 同步订单关联报价(client, {
          订单编号: 订单.id,
          报价编号: 订单.quote_id,
          明细: 明细.length ? 明细 : null,
          金额: 新金额,
          原因,
          用户,
          快照前编号: `order-resubmit-before:${crypto.randomBytes(8).toString("hex")}`,
          快照后编号: `order-resubmit-after:${crypto.randomBytes(8).toString("hex")}`,
        });
      }
      await client.query(
        `
        UPDATE crm.orders
        SET status_code = $2, total_amount = $3, updated_at = now(), row_version = row_version + 1,
            extra_json = extra_json || $4::jsonb
        WHERE id = $1::uuid
        `,
        [
          订单.id,
          新状态,
          新金额,
          JSON.stringify({
            status: 新状态,
            total: 新金额,
            amount: 新金额,
            approvalRound: 轮次,
            returnTarget: undefined,
            resubmission: 修改记录,
            submittedByUserId: 定价上下文.submittedByUserId || 订单.owner_user_id || "",
            submittedPartnerId: 定价上下文.partnerId || 订单.partner_id || "",
            submittedPartnerLevel: 定价上下文.partnerLevel || "",
            submittedByRegion: 定价上下文.region || "",
            reviewRemark: 原因,
            lastOperatorName: 用户?.displayName || "阶段9测试账号",
          }),
        ],
      );
      await 写入订单状态历史(client, {
        订单编号: 订单.id,
        原状态: 订单.status_code,
        新状态,
        原因: `退回修改后重新提交：${原因}`,
        用户,
      });
      const 步骤 = 订单状态审批步骤(新状态);
      if (!步骤)
        throw new 应用错误("V3_ORDER_RESUBMIT_STEP_INVALID", "无法确定重新提交后的审批节点。", 500);
      if (新状态 === "primary_confirmed") {
        await 写入订单审批待办(client, {
          订单编号: 订单.id,
          步骤: "primary_confirm",
          原因: `退回修改后重新提交：${原因}`,
          用户,
        });
        await 同步订单审批状态(client, {
          订单编号: 订单.id,
          步骤: "primary_confirm",
          状态: "approved",
          原因: `退回修改后一级渠道商重新提交：${原因}`,
          用户,
        });
      }
      await 写入订单审批待办(client, {
        订单编号: 订单.id,
        步骤,
        原因: `退回修改后重新提交：${原因}`,
        用户,
      });
      await 写入订单发件箱事件(client, 订单.id, "crm.order.approval.pending", {
        status: 新状态,
        step: 步骤,
        resubmitted: true,
      });
      await 写入订单发件箱事件(
        client,
        订单.id,
        "crm.order.status.changed",
        {
          fromStatus: 订单.status_code,
          toStatus: 新状态,
          resubmitted: true,
        },
        用户,
        原因,
      );
      await 写入审计日志(client, {
        用户,
        模块: "orders",
        动作: "resubmit_after_return",
        对象类型: "order",
        对象编号: 订单.id,
        对象名称: 订单.order_no || 订单.id,
        结果: "success",
        说明: "订单已按退回目标修改并重新提交审批。",
        变更后: 修改记录,
      });
      await client.query("COMMIT");
      return this.查询订单操作结果(订单.id, 用户);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 读取开放接口总览(baseUrl: string): Promise<开放接口总览> {
    return 构建开放接口总览(baseUrl);
  }

  public async 查询开放接口客户端(): Promise<开放接口客户端[]> {
    const result = await this.pool.query<SQL开放接口客户端>(
      `
      SELECT
        c.id::text AS id,
        c.client_name AS name,
        c.client_code AS app_key,
        c.status_code,
        c.allowed_ip_json,
        c.extra_json,
        u.id::text AS bound_user_id,
        u.username AS bound_username,
        u.display_name AS bound_display_name,
        COALESCE(sp.extra_json->>'role', u.extra_json->>'role', '') AS bound_role,
        COALESCE(array_agg(p.resource_code ORDER BY p.resource_code) FILTER (WHERE p.resource_code IS NOT NULL), ARRAY[]::text[]) AS resources,
        EXISTS (
          SELECT 1
          FROM integration.open_api_client_secrets s
          WHERE s.client_id = c.id AND s.status_code = 'active'
        ) AS has_active_secret
      FROM integration.open_api_clients c
      LEFT JOIN iam.users u
        ON u.id::text = COALESCE(c.extra_json->>'boundUserId', '')
        OR u.v2_source_id = COALESCE(c.extra_json->>'boundUserId', '')
        OR u.username::text = COALESCE(c.extra_json->>'boundUserId', '')
      LEFT JOIN org.staff_profiles sp ON sp.user_id = u.id
      LEFT JOIN integration.open_api_permissions p ON p.client_id = c.id
      GROUP BY c.id, c.client_name, c.client_code, c.status_code, c.allowed_ip_json, c.extra_json,
        u.id, u.username, u.display_name, sp.extra_json
      ORDER BY c.created_at DESC
      `,
    );
    return result.rows.map(转换开放接口客户端);
  }

  public async 创建开放接口客户端(
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<开放接口密钥结果> {
    const 名称 = 读取文本(输入, ["name", "clientName"], "");
    if (!名称) throw new 应用错误("V3_OPEN_API_CLIENT_NAME_REQUIRED", "请填写 Client 名称。", 400);
    const boundUserId = 读取文本(输入, ["boundUserId"], "");
    if (!boundUserId)
      throw new 应用错误("V3_OPEN_API_BOUND_USER_REQUIRED", "请选择绑定 CRM 用户。", 400);
    const appKey = "oak_" + crypto.randomBytes(16).toString("hex");
    const appSecret = "osk_" + crypto.randomBytes(32).toString("base64url");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const userId = await 查询账号编号(client, boundUserId);
      if (!userId)
        throw new 应用错误("V3_OPEN_API_BOUND_USER_NOT_FOUND", "绑定 CRM 用户不存在。", 404);
      const result = await client.query<{ id: string }>(
        `
        INSERT INTO integration.open_api_clients (
          client_code, client_name, status_code, allowed_ip_json, created_by_user_id, extra_json
        )
        VALUES ($1, $2, $3, $4::jsonb, $5::uuid, $6::jsonb)
        RETURNING id::text AS id
        `,
        [
          appKey,
          名称,
          规范开放接口状态(读取文本(输入, ["status"], "active")),
          JSON.stringify(读取文本数组(输入, ["ipWhitelist"])),
          (await 查询账号编号(client, 用户?.username || "")) || userId,
          JSON.stringify({
            boundUserId: userId,
            allowedResources: 读取开放接口资源(输入),
            expiresAt: 读取文本(输入, ["expiresAt"], ""),
            remark: 读取文本(输入, ["remark"], ""),
            secretResetRequired: false,
            createdByName: 用户?.displayName || "阶段9测试账号",
          }),
        ],
      );
      const id = 读取返回编号(result.rows[0]);
      await 写入开放接口密钥(client, id, appSecret, 读取文本(输入, ["expiresAt"], ""));
      await 重写开放接口权限(client, id, 读取开放接口资源(输入));
      await 写入审计日志(client, {
        用户,
        模块: "openapi",
        动作: "create_client",
        对象类型: "open_api_client",
        对象编号: id,
        对象名称: 名称,
        结果: "success",
        说明: "新增 OpenAPI Client",
        变更后: { name: 名称, appKey, boundUserId: userId },
      });
      await client.query("COMMIT");
      return { id, appKey, appSecret };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 更新开放接口客户端(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<开放接口客户端> {
    const 名称 = 读取文本(输入, ["name", "clientName"], "");
    if (!名称) throw new 应用错误("V3_OPEN_API_CLIENT_NAME_REQUIRED", "请填写 Client 名称。", 400);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const userId = await 查询账号编号(client, 读取文本(输入, ["boundUserId"], ""));
      if (!userId)
        throw new 应用错误("V3_OPEN_API_BOUND_USER_NOT_FOUND", "绑定 CRM 用户不存在。", 404);
      const resources = 读取开放接口资源(输入);
      const result = await client.query<{ id: string }>(
        `
        UPDATE integration.open_api_clients
        SET
          client_name = $2,
          status_code = $3,
          allowed_ip_json = $4::jsonb,
          updated_at = now(),
          extra_json = extra_json || $5::jsonb
        WHERE id::text = $1 OR client_code = $1 OR v2_source_id = $1
        RETURNING id::text AS id
        `,
        [
          id,
          名称,
          规范开放接口状态(读取文本(输入, ["status"], "active")),
          JSON.stringify(读取文本数组(输入, ["ipWhitelist"])),
          JSON.stringify({
            boundUserId: userId,
            allowedResources: resources,
            expiresAt: 读取文本(输入, ["expiresAt"], ""),
            remark: 读取文本(输入, ["remark"], ""),
            updatedByName: 用户?.displayName || "阶段9测试账号",
          }),
        ],
      );
      const updatedId = 读取返回编号(result.rows[0]);
      await 重写开放接口权限(client, updatedId, resources);
      await 写入审计日志(client, {
        用户,
        模块: "openapi",
        动作: "update_client",
        对象类型: "open_api_client",
        对象编号: updatedId,
        对象名称: 名称,
        结果: "success",
        说明: "编辑 OpenAPI Client",
        变更后: 输入,
      });
      await client.query("COMMIT");
      const 列表 = await this.查询开放接口客户端();
      return 列表.find((项) => 项.id === updatedId) as 开放接口客户端;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 重置开放接口密钥(id: string, 用户: 当前业务用户 | null): Promise<开放接口密钥结果> {
    const appSecret = "osk_" + crypto.randomBytes(32).toString("base64url");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{
        id: string;
        app_key: string;
        name: string;
        expires_at: string;
      }>(
        `
        SELECT
          id::text AS id,
          client_code AS app_key,
          client_name AS name,
          COALESCE(extra_json->>'expiresAt', '') AS expires_at
        FROM integration.open_api_clients
        WHERE id::text = $1 OR client_code = $1 OR v2_source_id = $1
        LIMIT 1
        `,
        [id],
      );
      const row = 当前.rows[0];
      if (!row) throw new 应用错误("V3_OPEN_API_CLIENT_NOT_FOUND", "OpenAPI Client不存在。", 404);
      await client.query(
        `
        UPDATE integration.open_api_client_secrets
        SET status_code = 'expired'
        WHERE client_id = $1::uuid AND status_code = 'active'
        `,
        [row.id],
      );
      await 写入开放接口密钥(client, row.id, appSecret, row.expires_at || "");
      await client.query(
        `
        UPDATE integration.open_api_clients
        SET updated_at = now(), extra_json = extra_json || $2::jsonb
        WHERE id = $1::uuid
        `,
        [
          row.id,
          JSON.stringify({ secretResetRequired: false, updatedByName: 用户?.displayName || "" }),
        ],
      );
      await 写入审计日志(client, {
        用户,
        模块: "openapi",
        动作: "reset_secret",
        对象类型: "open_api_client",
        对象编号: row.id,
        对象名称: row.name,
        结果: "success",
        说明: "重置 OpenAPI Client 密钥",
      });
      await client.query("COMMIT");
      return { id: row.id, appKey: row.app_key, appSecret };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 删除开放接口客户端(id: string, 用户: 当前业务用户 | null): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const 当前 = await client.query<{ id: string; app_key: string; name: string }>(
        `
        SELECT id::text AS id, client_code AS app_key, client_name AS name
        FROM integration.open_api_clients
        WHERE id::text = $1 OR client_code = $1 OR v2_source_id = $1
        LIMIT 1
        `,
        [id],
      );
      const row = 当前.rows[0];
      if (!row) throw new 应用错误("V3_OPEN_API_CLIENT_NOT_FOUND", "OpenAPI Client不存在。", 404);
      await 写入审计日志(client, {
        用户,
        模块: "openapi",
        动作: "delete_client",
        对象类型: "open_api_client",
        对象编号: row.id,
        对象名称: row.name,
        结果: "success",
        说明: "删除 OpenAPI Client",
        变更前: { name: row.name, appKey: row.app_key },
      });
      await client.query("DELETE FROM integration.open_api_clients WHERE id = $1::uuid", [row.id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 查询开放接口日志(limit: number): Promise<开放接口日志[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const result = await this.pool.query<{
      id: string;
      request_id: string | null;
      time: Date;
      client_name: string | null;
      result_code: string;
      method: string | null;
      path: string | null;
      ip: string | null;
      message: string | null;
      status_code: number | null;
    }>(
      `
      SELECT
        l.id::text AS id,
        l.request_id,
        l.requested_at AS time,
        c.client_name,
        l.result_code,
        l.extra_json->>'method' AS method,
        l.extra_json->>'path' AS path,
        l.extra_json->>'ip' AS ip,
        l.extra_json->>'message' AS message,
        l.status_code
      FROM integration.open_api_access_logs l
      LEFT JOIN integration.open_api_clients c ON c.id = l.client_id
      ORDER BY l.requested_at DESC
      LIMIT $1
      `,
      [safeLimit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      requestId: row.request_id || "",
      time: 格式化时间(row.time),
      clientName: row.client_name || "-",
      resultCode: row.status_code || (row.result_code === "success" ? 0 : 1),
      method: row.method || "GET",
      path: row.path || "-",
      ip: row.ip || "",
      resultMessage: row.message || row.result_code,
    }));
  }

  public async 签发开放接口令牌(
    输入: Record<string, unknown>,
    ip: string,
    requestId?: string,
  ): Promise<开放接口令牌> {
    const appKey = 读取文本(输入, ["appKey", "clientId"], "");
    const appSecret = 读取文本(输入, ["appSecret", "clientSecret"], "");
    const startedAt = performance.now();
    let clientId = "";
    let 失败阶段 = "request";
    const 认证诊断 = {
      appKey,
      appKeyPresent: Boolean(appKey),
      appSecretPresent: Boolean(appSecret),
      appSecretLength: appSecret.length,
      appSecretFingerprint: 创建开放接口日志指纹(appSecret, "openapi-app-secret"),
    };
    try {
      if (!appKey || !appSecret)
        throw new 应用错误("V3_OPEN_API_BAD_TOKEN_REQUEST", "请填写 AppKey 和 AppSecret。", 400);
      失败阶段 = "client_lookup";
      const result = await this.pool.query<SQL开放接口密钥校验>(
        `
        SELECT
          c.id::text AS client_id,
          c.client_name,
          c.client_code,
          c.status_code,
          c.allowed_ip_json,
          c.extra_json,
          s.secret_hash,
          s.expires_at,
          u.id::text AS bound_user_id,
          u.display_name AS bound_user_name,
          COALESCE(array_agg(p.resource_code ORDER BY p.resource_code) FILTER (WHERE p.resource_code IS NOT NULL), ARRAY[]::text[]) AS resources
        FROM integration.open_api_clients c
        JOIN integration.open_api_client_secrets s ON s.client_id = c.id AND s.status_code = 'active'
        LEFT JOIN integration.open_api_permissions p ON p.client_id = c.id
        LEFT JOIN iam.users u
          ON u.id::text = COALESCE(c.extra_json->>'boundUserId', '')
          OR u.v2_source_id = COALESCE(c.extra_json->>'boundUserId', '')
          OR u.username::text = COALESCE(c.extra_json->>'boundUserId', '')
        WHERE c.client_code = $1
        GROUP BY c.id, c.client_name, c.client_code, c.status_code, c.allowed_ip_json, c.extra_json, s.secret_hash, s.expires_at, s.created_at, u.id, u.display_name
        ORDER BY s.created_at DESC
        LIMIT 1
        `,
        [appKey],
      );
      const row = result.rows[0];
      if (!row) throw new 应用错误("V3_OPEN_API_TOKEN_DENIED", "AppKey 或 AppSecret 不正确。", 401);
      clientId = row.client_id;
      失败阶段 = "client_status";
      if (row.status_code !== "active")
        throw new 应用错误("V3_OPEN_API_CLIENT_DISABLED", "OpenAPI Client 已停用。", 403);
      if (row.expires_at && row.expires_at.getTime() <= Date.now())
        throw new 应用错误("V3_OPEN_API_CLIENT_EXPIRED", "OpenAPI Client 已过期。", 403);
      失败阶段 = "ip_whitelist";
      const ipWhitelist = 解析JSON数组(row.allowed_ip_json);
      if (ipWhitelist.length && !ipWhitelist.includes("*") && !ipWhitelist.includes(ip)) {
        throw new 应用错误("V3_OPEN_API_IP_DENIED", "当前访问 IP 不在白名单内。", 403);
      }
      失败阶段 = "secret_verify";
      if (!校验开放接口密钥(appSecret, row.secret_hash)) {
        throw new 应用错误("V3_OPEN_API_TOKEN_DENIED", "AppKey 或 AppSecret 不正确。", 401);
      }
      失败阶段 = "issue_token";
      const ttl = 2 * 60 * 60;
      const allowedResources = (
        row.resources.length ? row.resources : 解析JSON数组(row.extra_json?.allowedResources)
      ).filter(Boolean);
      const accessToken = 签发开放接口访问令牌({
        clientId: row.client_id,
        clientName: row.client_name,
        appKey: row.client_code,
        allowedResources,
        boundUserId: row.bound_user_id || "",
        boundUserName: row.bound_user_name || "",
        ttl,
      });
      await this.记录开放接口调用({
        clientId,
        ...(requestId ? { requestId } : {}),
        resourceCode: "auth",
        actionCode: "token",
        resultCode: "success",
        statusCode: 200,
        durationMs: Math.round(performance.now() - startedAt),
        method: "POST",
        path: "/api/open/v1/auth/token",
        ip,
        message: "签发 OpenAPI 访问令牌",
        extra: {
          ...认证诊断,
          clientId: row.client_id,
          clientName: row.client_name,
          clientCode: row.client_code,
          allowedResourceCount: allowedResources.length,
          accessTokenFingerprint: 创建开放接口日志指纹(accessToken, "openapi-access-token"),
          accessTokenLength: accessToken.length,
          expiresInSeconds: ttl,
        },
      });
      return { accessToken, tokenType: "Bearer", expiresInSeconds: ttl, allowedResources };
    } catch (error) {
      await this.记录开放接口调用({
        clientId,
        ...(requestId ? { requestId } : {}),
        resourceCode: "auth",
        actionCode: "token",
        resultCode: "failed",
        statusCode: error instanceof 应用错误 ? error.statusCode : 500,
        durationMs: Math.round(performance.now() - startedAt),
        method: "POST",
        path: "/api/open/v1/auth/token",
        ip,
        message: error instanceof Error ? error.message : "签发令牌失败",
        extra: {
          ...认证诊断,
          failedStep: 失败阶段,
          errorCode: error instanceof 应用错误 ? error.code : "V3_OPEN_API_TOKEN_INTERNAL_ERROR",
          errorMessage: error instanceof Error ? error.message : "签发令牌失败",
        },
      });
      throw error;
    }
  }

  public async 读取开放接口身份(token: string): Promise<开放接口身份> {
    const payload = 解析开放接口访问令牌(token);
    const result = await this.pool.query<{ status_code: string; name: string }>(
      `
      SELECT status_code, client_name AS name
      FROM integration.open_api_clients
      WHERE id::text = $1 AND client_code = $2
      LIMIT 1
      `,
      [payload.clientId, payload.appKey],
    );
    const row = result.rows[0];
    if (!row || row.status_code !== "active") {
      throw new 应用错误("V3_OPEN_API_TOKEN_INVALID", "OpenAPI 访问令牌无效。", 401);
    }
    return payload;
  }

  public async 记录开放接口调用(输入: {
    clientId?: string;
    requestId?: string;
    resourceCode: string;
    actionCode: string;
    resultCode: string;
    statusCode: number;
    durationMs: number;
    method: string;
    path: string;
    ip: string;
    message: string;
    extra?: Record<string, unknown>;
  }): Promise<void> {
    await this.pool.query(
      `
      INSERT INTO integration.open_api_access_logs (
        client_id, request_id, resource_code, action_code, result_code, status_code,
        duration_ms, extra_json
      )
      VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::jsonb)
      `,
      [
        输入.clientId || null,
        输入.requestId || null,
        输入.resourceCode,
        输入.actionCode,
        输入.resultCode,
        输入.statusCode,
        输入.durationMs,
        JSON.stringify({
          method: 输入.method,
          path: 输入.path,
          ip: 输入.ip,
          message: 输入.message,
          ...(清理日志字段(输入.extra || {}) as Record<string, unknown>),
        }),
      ],
    );
  }

  public async 查询工作量映射(keyword = ""): Promise<工作量映射项[]> {
    const 查询词 = "%" + keyword.trim() + "%";
    const result = await this.pool.query<SQL工作量映射项>(
      `
      WITH product_items AS (
        SELECT
          f.id,
          'feature'::text AS item_type,
          f.feature_name AS item_name,
          COALESCE(f.feature_code, f.v2_source_id, '') AS product_code,
          COALESCE(m.module_name, '') AS module_name,
          COALESCE(c.category_name, '') AS category_name,
          f.status_code
        FROM catalog.product_features f
        LEFT JOIN catalog.product_modules m ON m.id = f.module_id
        LEFT JOIN catalog.product_categories c ON c.id = m.category_id
        UNION ALL
        SELECT
          h.id,
          'hardware'::text,
          h.hardware_name,
          COALESCE(h.hardware_code, h.v2_source_id, ''),
          '硬件产品',
          '硬件产品',
          h.status_code
        FROM catalog.hardware_products h
      ),
      mapping_tags AS (
        SELECT
          p.id,
          p.item_type,
          COALESCE(
            jsonb_agg(DISTINCT tag.value) FILTER (WHERE tag.value IS NOT NULL),
            '[]'::jsonb
          ) AS delivery_tags,
          COALESCE(bool_or(wm.status_code = 'active'), false) AS active
        FROM product_items p
        LEFT JOIN catalog.workload_mappings wm
          ON (
            wm.product_ref_type = p.item_type
            AND wm.product_ref_id = p.id
          )
          OR (
            p.item_type = 'feature'
            AND wm.feature_id = p.id
          )
        LEFT JOIN catalog.workload_classifications wc ON wc.id = wm.classification_id
        LEFT JOIN LATERAL jsonb_array_elements_text(
          CASE
            WHEN jsonb_typeof(wm.delivery_tags) = 'array' THEN wm.delivery_tags
            WHEN wc.classification_code IS NOT NULL THEN jsonb_build_array(wc.classification_code)
            ELSE '[]'::jsonb
          END
        ) AS tag(value) ON true
        GROUP BY p.id, p.item_type
      )
      SELECT
        p.id::text AS feature_id,
        p.item_name AS feature_name,
        p.item_type,
        p.module_name,
        p.category_name,
        p.product_code,
        COALESCE(t.delivery_tags, '[]'::jsonb) AS delivery_tags,
        COALESCE(t.active, false) AS active
      FROM product_items p
      LEFT JOIN mapping_tags t ON t.id = p.id AND t.item_type = p.item_type
      WHERE $1 = '%%'
        OR p.item_name ILIKE $1
        OR p.product_code ILIKE $1
        OR p.module_name ILIKE $1
        OR p.category_name ILIKE $1
      ORDER BY p.item_type, p.item_name
      `,
      [查询词],
    );
    return result.rows.map((row) => ({
      featureId: row.feature_id,
      featureName: row.feature_name,
      itemType: row.item_type,
      moduleName: row.module_name || "",
      categoryName: row.category_name || "",
      productCode: row.product_code || "",
      deliveryTags: 解析JSON数组(row.delivery_tags),
      active: row.active,
    }));
  }

  public async 保存工作量映射(
    productId: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<工作量映射项> {
    const deliveryTags = [
      ...new Set(
        读取文本数组(输入, ["deliveryTags", "产品类型"])
          .map((标签) => 标签.trim())
          .filter(Boolean),
      ),
    ];
    const 删除模式 = 读取布尔(输入, ["deleteMode", "删除模式"], false);
    // 删除映射等价于停用：即使调用方没有显式传 active=false，也必须清空标签并停止参与试算。
    const active = !删除模式 && 读取布尔(输入, ["active"], true);
    if (active && !deliveryTags.length) {
      throw new 应用错误("V3_WORKLOAD_TAG_REQUIRED", "启用工作量映射时必须选择交付标签。", 400);
    }
    if (!active) deliveryTags.length = 0;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const product = await 查询工作量产品(client, productId);
      if (!product)
        throw new 应用错误("V3_WORKLOAD_PRODUCT_NOT_FOUND", "工作量映射产品不存在。", 404);
      await client.query(
        `
        UPDATE catalog.workload_mappings
        SET status_code = 'disabled', delivery_tags = '[]'::jsonb
        WHERE (product_ref_type = $1 AND product_ref_id = $2::uuid)
           OR ($1 = 'feature' AND feature_id = $2::uuid)
        `,
        [product.itemType, product.id],
      );
      for (const tag of deliveryTags) {
        const classificationId = await 查询或创建工作量分类(client, tag);
        const existing = await client.query<{ id: string }>(
          `
          SELECT id::text AS id
          FROM catalog.workload_mappings
          WHERE product_ref_type = $1 AND product_ref_id = $2::uuid AND classification_id = $3::uuid
          LIMIT 1
          `,
          [product.itemType, product.id, classificationId],
        );
        if (existing.rows[0]) {
          await client.query(
            `
            UPDATE catalog.workload_mappings
            SET status_code = $2, delivery_tags = $3::jsonb, extra_json = extra_json || $4::jsonb
            WHERE id::text = $1
            `,
            [
              existing.rows[0].id,
              active ? "active" : "disabled",
              JSON.stringify([tag]),
              JSON.stringify({
                itemType: product.itemType,
                productRefId: product.id,
                deliveryTags,
                updatedByName: 用户?.displayName || "阶段9测试账号",
              }),
            ],
          );
        } else {
          await client.query(
            `
            INSERT INTO catalog.workload_mappings (
              v2_source_id, feature_id, classification_id, status_code,
              product_ref_type, product_ref_id, delivery_tags, extra_json
            )
            VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7::jsonb, $8::jsonb)
            `,
            [
              `V3-WM-${product.itemType}-${product.id}-${tag}`,
              product.itemType === "feature" ? product.id : null,
              classificationId,
              active ? "active" : "disabled",
              product.itemType,
              product.id,
              JSON.stringify([tag]),
              JSON.stringify({
                itemType: product.itemType,
                productRefId: product.id,
                deliveryTags,
                createdByName: 用户?.displayName || "阶段9测试账号",
              }),
            ],
          );
        }
      }
      await 写入审计日志(client, {
        用户,
        模块: "workload",
        动作: 删除模式 ? "delete_mapping" : "update_mapping",
        对象类型: "workload_mapping",
        对象编号: product.id,
        对象名称: product.name,
        结果: "success",
        说明: 删除模式 ? "删除工作量产品映射" : "保存工作量产品映射",
        变更后: { deliveryTags, active },
      });
      await client.query("COMMIT");
      const 映射 = (await this.查询工作量映射()).find(
        (项) => 项.featureId === product.id && 项.itemType === product.itemType,
      );
      if (!映射)
        throw new 应用错误("V3_WORKLOAD_MAPPING_NOT_FOUND", "工作量映射保存后读取失败。", 500);
      return 映射;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  public async 查询交付工作量规则(): Promise<交付工作量规则项[]> {
    const result = await this.pool.query<SQL交付工作量规则项>(
      `
      SELECT
        id::text AS id,
        rule_name,
        workload_days,
        status_code,
        extra_json
      FROM catalog.delivery_workload_rules
      ORDER BY COALESCE((extra_json->>'sortOrder')::integer, 999), rule_name
      `,
    );
    return result.rows.map(转换交付工作量规则);
  }

  public async 保存交付工作量规则(
    id: string,
    输入: Record<string, unknown>,
    用户: 当前业务用户 | null,
  ): Promise<交付工作量规则项> {
    const 当前 = id
      ? await this.pool.query<{
          id: string;
          rule_name: string;
          status_code: string;
          extra_json: Record<string, unknown>;
        }>(
          `
          SELECT id::text AS id, rule_name, status_code, extra_json
          FROM catalog.delivery_workload_rules
          WHERE id::text = $1 OR v2_source_id = $1
          LIMIT 1
          `,
          [id],
        )
      : {
          rows: [] as Array<{
            id: string;
            rule_name: string;
            status_code: string;
            extra_json: Record<string, unknown>;
          }>,
        };
    const row = 当前.rows[0];
    if (id && !row) throw new 应用错误("V3_WORKLOAD_RULE_NOT_FOUND", "交付工作量规则不存在。", 404);
    const extra = row?.extra_json || {};
    const 删除模式 = 读取布尔(输入, ["deleteMode", "删除模式"], false);
    const 规则名称 = 读取文本(
      输入,
      ["ruleName", "item", "名称"],
      读取文本(extra, ["item", "ruleName"], row?.rule_name || ""),
    ).trim();
    if (!规则名称) {
      throw new 应用错误("V3_WORKLOAD_RULE_NAME_REQUIRED", "交付工作量规则名称不能为空。", 400);
    }
    const merged: {
      item: string;
      ruleName: string;
      ruleType: string;
      deliveryTag: string;
      productTypeLabel: string;
      minPoints: number | null;
      maxPoints: number | null;
      personDays: number;
      comboPersonDays: number | null;
      remark: string;
      active: boolean;
      [key: string]: unknown;
    } = {
      ...extra,
      item: 规则名称,
      ruleName: 规则名称,
      ruleType: "delivery",
      deliveryTag: 读取文本(
        输入,
        ["deliveryTag", "productType"],
        读取文本(extra, ["deliveryTag", "productType"], 规则名称),
      ).trim(),
      productTypeLabel: 读取文本(
        输入,
        ["productTypeLabel", "deliveryTag"],
        读取文本(extra, ["productTypeLabel", "deliveryTag"], 规则名称),
      ).trim(),
      minPoints: 读取可空数字(输入, ["minPoints"], 读取可空数字(extra, ["minPoints"], null)),
      maxPoints: 读取可空数字(输入, ["maxPoints"], 读取可空数字(extra, ["maxPoints"], null)),
      personDays: 读取数字(
        输入,
        ["personDays", "workloadDays"],
        读取数字(extra, ["personDays"], 0),
      ),
      comboPersonDays: 读取可空数字(
        输入,
        ["comboPersonDays"],
        读取可空数字(extra, ["comboPersonDays"], null),
      ),
      remark: 读取文本(输入, ["remark"], 读取对象文本(extra, "remark")),
      active: 删除模式 ? false : 读取布尔(输入, ["active"], 读取对象布尔(extra, "active", true)),
    };
    if (
      !Number.isFinite(merged.personDays) ||
      merged.personDays < 0 ||
      (merged.minPoints !== null &&
        (!Number.isInteger(merged.minPoints) || merged.minPoints < 0)) ||
      (merged.maxPoints !== null &&
        (!Number.isInteger(merged.maxPoints) || merged.maxPoints < 0)) ||
      (merged.minPoints !== null &&
        merged.maxPoints !== null &&
        merged.maxPoints < merged.minPoints)
    ) {
      throw new 应用错误(
        "V3_WORKLOAD_RULE_INVALID",
        "交付工作量规则的点数区间必须为非负整数，最大点数不得小于最小点数，人天必须为非负数字。",
        400,
      );
    }
    if (merged.minPoints !== null && merged.maxPoints !== null) {
      merged.condition = `${merged.minPoints}-${merged.maxPoints} 点`;
    }
    if (!删除模式 && merged.active && merged.minPoints !== null && merged.maxPoints !== null) {
      const 现有规则 = await this.查询交付工作量规则();
      const 原区间生效 =
        Boolean(row) &&
        row?.status_code === "active" &&
        读取对象布尔(extra, "active", true) &&
        读取可空数字(extra, ["minPoints"], null) !== null &&
        读取可空数字(extra, ["maxPoints"], null) !== null;
      const 原标签 = 读取对象文本(extra, "deliveryTag") || 读取对象文本(extra, "productType");
      const 原最小点数 = 读取可空数字(extra, ["minPoints"], null);
      const 原最大点数 = 读取可空数字(extra, ["maxPoints"], null);
      const 重叠规则 = 现有规则.find((规则) => {
        if (规则.id === row?.id) return false;
        if (!规则.active || 规则.deliveryTag !== merged.deliveryTag) return false;
        if (规则.minPoints === null || 规则.maxPoints === null) return false;
        const 与新规则重叠 =
          merged.minPoints !== null &&
          merged.maxPoints !== null &&
          merged.minPoints <= 规则.maxPoints &&
          merged.maxPoints >= 规则.minPoints;
        if (!与新规则重叠) return false;
        const 与原规则已经重叠 =
          原区间生效 &&
          原标签 === merged.deliveryTag &&
          原最小点数 !== null &&
          原最大点数 !== null &&
          原最小点数 <= 规则.maxPoints &&
          原最大点数 >= 规则.minPoints;
        return !与原规则已经重叠;
      });
      if (重叠规则) {
        const 标签名称 = merged.productTypeLabel || merged.deliveryTag;
        throw new 应用错误(
          "V3_WORKLOAD_RULE_RANGE_OVERLAP",
          `交付标签“${标签名称}”的 ${merged.minPoints}-${merged.maxPoints} 点区间与现有 ${重叠规则.minPoints}-${重叠规则.maxPoints} 点规则重叠，请调整区间。`,
          400,
        );
      }
    }
    merged.updatedByName = 用户?.displayName || "系统管理员";
    if (row) {
      await this.pool.query(
        `
        UPDATE catalog.delivery_workload_rules
        SET rule_name = $2, workload_days = $3, status_code = $4, extra_json = $5::jsonb
        WHERE id = $1::uuid
        `,
        [
          row.id,
          merged.item,
          merged.personDays,
          merged.active ? "active" : "disabled",
          JSON.stringify(merged),
        ],
      );
    } else {
      const 创建 = await this.pool.query<{ id: string }>(
        `
        INSERT INTO catalog.delivery_workload_rules (
          v2_source_id, rule_name, workload_days, status_code, extra_json
        ) VALUES ($1, $2, $3, $4, $5::jsonb)
        RETURNING id::text AS id
        `,
        [
          `V3-DWR-${crypto.randomUUID()}`,
          merged.item,
          merged.personDays,
          merged.active ? "active" : "disabled",
          JSON.stringify({ ...merged, createdByName: 用户?.displayName || "系统管理员" }),
        ],
      );
      if (!创建.rows[0]?.id)
        throw new 应用错误("V3_WORKLOAD_RULE_CREATE_FAILED", "交付工作量规则创建失败。", 500);
      const 新规则 = (await this.查询交付工作量规则()).find((项) => 项.id === 创建.rows[0]?.id);
      if (!新规则)
        throw new 应用错误("V3_WORKLOAD_RULE_NOT_FOUND", "交付工作量规则创建后读取失败。", 500);
      await 写入审计日志(this.pool, {
        用户,
        模块: "workload",
        动作: "create_delivery_rule",
        对象类型: "delivery_workload_rule",
        对象编号: 新规则.id,
        对象名称: 新规则.item,
        结果: "success",
        说明: "新增交付工作量规则",
        变更后: 新规则,
      });
      return 新规则;
    }
    await 写入审计日志(this.pool, {
      用户,
      模块: "workload",
      动作: 删除模式 ? "delete_delivery_rule" : "update_delivery_rule",
      对象类型: "delivery_workload_rule",
      对象编号: row.id,
      对象名称: row.rule_name,
      结果: "success",
      说明: 删除模式 ? "删除交付工作量规则" : "保存新版交付工作量规则",
      变更后: merged,
    });
    const 规则 = (await this.查询交付工作量规则()).find((项) => 项.id === row.id);
    if (!规则) throw new 应用错误("V3_WORKLOAD_RULE_NOT_FOUND", "交付工作量规则不存在。", 404);
    return 规则;
  }

  private async 统计表(标题: string, 表名: string, 说明: string) {
    const result = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${表名}`,
    );
    return { 标题, 数量: Number(result.rows[0]?.count || 0), 说明 };
  }

  private async 计算数据库工作量(
    productIds: string[],
    endpoints: number,
  ): Promise<{ workloadDays: number; workloadSummary: string }> {
    const tags = await this.查询报价交付标签(productIds);
    if (!tags.length) {
      const fallback = Math.max(2.5, Math.round((endpoints / 100) * 2.5 * 10) / 10);
      return {
        workloadDays: fallback,
        workloadSummary: `${endpoints}点，未命中产品工作量映射，按基础公式建议 ${fallback} 人天`,
      };
    }
    const rules = await this.查询交付工作量规则();
    const 应用项: Array<{ 标签: string; 名称: string; 人天: number }> = [];
    for (const tag of tags) {
      const 候选规则 = rules.filter(
        (rule) => rule.active && rule.deliveryTag === tag && this.规则命中点数(rule, endpoints),
      );
      const 命中规则 =
        候选规则.find((rule) => rule.ruleType === "base") ||
        候选规则.find((rule) => rule.ruleType === "addon") ||
        候选规则[0];
      if (!命中规则) continue;
      const 人天 =
        命中规则.ruleType === "fixed" && tags.length > 1 && 命中规则.comboPersonDays !== null
          ? 命中规则.comboPersonDays
          : 命中规则.personDays;
      应用项.push({ 标签: tag, 名称: 命中规则.productTypeLabel || tag, 人天 });
    }
    if (!应用项.length) {
      const fallback = Math.max(2.5, Math.round((endpoints / 100) * 2.5 * 10) / 10);
      return {
        workloadDays: fallback,
        workloadSummary: `${endpoints}点，工作量规则未命中，按基础公式建议 ${fallback} 人天`,
      };
    }
    const workloadDays = Math.round(应用项.reduce((合计, 项) => 合计 + 项.人天, 0) * 10) / 10;
    const 标签说明 = 应用项.map((项) => `${项.名称}${项.人天}人天`).join("、");
    return {
      workloadDays,
      workloadSummary: `${endpoints}点，${标签说明}，建议 ${workloadDays} 人天`,
    };
  }

  private async 查询报价交付标签(productIds: string[]): Promise<string[]> {
    if (!productIds.length) return [];
    const result = await this.pool.query<{ tag: string }>(
      `
      WITH selected AS (
        SELECT id, 'feature'::text AS item_type
        FROM catalog.product_features
        WHERE id::text = ANY($1) OR v2_source_id = ANY($1) OR feature_code = ANY($1)
        UNION ALL
        SELECT id, 'hardware'::text AS item_type
        FROM catalog.hardware_products
        WHERE id::text = ANY($1) OR v2_source_id = ANY($1) OR hardware_code = ANY($1)
        UNION ALL
        SELECT item.product_ref_id AS id, item.product_ref_type AS item_type
        FROM catalog.package_items item
        JOIN catalog.product_packages pkg ON pkg.id = item.package_id
        WHERE pkg.id::text = ANY($1) OR pkg.v2_source_id = ANY($1) OR pkg.package_code = ANY($1)
      ),
      tags AS (
        SELECT DISTINCT tag.value AS tag
        FROM selected s
        JOIN catalog.workload_mappings wm
          ON wm.status_code = 'active'
         AND (
              (wm.product_ref_type = s.item_type AND wm.product_ref_id = s.id)
              OR (s.item_type = 'feature' AND wm.feature_id = s.id)
            )
        LEFT JOIN catalog.workload_classifications wc ON wc.id = wm.classification_id
        LEFT JOIN LATERAL jsonb_array_elements_text(
          CASE
            WHEN jsonb_typeof(wm.delivery_tags) = 'array' AND jsonb_array_length(wm.delivery_tags) > 0
              THEN wm.delivery_tags
            WHEN wc.classification_code IS NOT NULL THEN jsonb_build_array(wc.classification_code)
            ELSE '[]'::jsonb
          END
        ) AS tag(value) ON true
      )
      SELECT tag
      FROM tags
      WHERE tag <> ''
      ORDER BY tag
      `,
      [productIds],
    );
    return result.rows.map((row) => row.tag).filter(Boolean);
  }

  private 规则命中点数(rule: 交付工作量规则项, endpoints: number): boolean {
    if (rule.ruleType === "fixed") return true;
    const min = rule.minPoints ?? 1;
    const max = rule.maxPoints ?? Number.MAX_SAFE_INTEGER;
    return endpoints >= min && endpoints <= max;
  }

  private async 查询迁移状态() {
    const result = await this.pool.query<{
      批次编号: string | null;
      正式落表: string | null;
      校验结论: string | null;
    }>(
      `
      SELECT
        COALESCE(batch_code, '未发现阶段8批次') AS "批次编号",
        COALESCE(status_code, 'unknown') AS "正式落表",
        COALESCE((
          SELECT CASE WHEN COUNT(*) FILTER (WHERE result_code = 'failed') = 0 THEN '通过' ELSE '存在失败项' END
          FROM migration.validation_results v
          WHERE v.batch_id = b.id AND v.check_code LIKE 'S8_4_%'
        ), '未执行阶段8.4校验') AS "校验结论"
      FROM migration.migration_batches b
      ORDER BY started_at DESC
      LIMIT 1
      `,
    );
    return {
      批次编号: result.rows[0]?.批次编号 || "未发现阶段8批次",
      正式落表: result.rows[0]?.正式落表 || "unknown",
      校验结论: result.rows[0]?.校验结论 || "未执行阶段8.4校验",
    };
  }

  private 模块查询SQL(模块: 阶段9模块, where: string, 返回商机联动 = false): string {
    switch (模块) {
      case "registrations":
        return 报备查询SQL(where);
      case "opportunities":
        return 商机查询SQL(where, 返回商机联动);
      case "quotes":
        return 报价查询SQL(where);
      case "orders":
        return 订单查询SQL(where);
      case "partners":
        return 渠道查询SQL(where);
      case "products":
        return 产品查询SQL(where);
      case "users":
        return 账号查询SQL(where);
      case "audit":
        return 审计查询SQL(where);
      case "openapi":
        return 开放接口查询SQL(where);
      case "workload":
        return 工作量查询SQL(where);
      case "approvals":
        return 审核查询SQL(where);
      case "notifications":
        return 通知查询SQL(where);
      case "importExport":
        return 导入导出查询SQL(where);
    }
  }

  private async 查询通用列表(
    baseSql: string,
    参数: unknown[],
    查询: 阶段9查询参数 = { page: 1, pageSize: 20 },
  ): Promise<阶段9列表结果> {
    const offset = (查询.page - 1) * 查询.pageSize;
    const countSql = `SELECT COUNT(*)::text AS count FROM (${baseSql}) t`;
    // 必须带唯一键兜底排序：V2 迁移数据存在大量同一 created_at 的并列行，
    // 只按「创建时间」排序时 PostgreSQL 不保证跨页稳定，会出现翻页重复与记录遗漏。
    const listSql = `SELECT * FROM (${baseSql}) t ORDER BY "创建时间" DESC NULLS LAST, "id" ASC LIMIT $${参数.length + 1} OFFSET $${参数.length + 2}`;
    const [countResult, listResult] = await Promise.all([
      this.pool.query<{ count: string }>(countSql, 参数),
      this.pool.query<SQL阶段9记录>(listSql, [...参数, 查询.pageSize, offset]),
    ]);
    return {
      数据: listResult.rows.map(转SQL记录),
      分页: { 页码: 查询.page, 每页: 查询.pageSize, 总数: Number(countResult.rows[0]?.count || 0) },
    };
  }
}

interface SQL阶段9记录 {
  id: string;
  编号: string | null;
  类型: string;
  标题: string | null;
  客户名称: string | null;
  渠道名称: string | null;
  负责人: string | null;
  区域: string | null;
  状态: string | null;
  状态名称: string | null;
  金额: string | number | null;
  创建时间: string | Date | null;
  更新时间: string | Date | null;
  原始数据: Record<string, unknown> | null;
  历史来源编号?: string | null;
  开放商机扩展?: SQL开放商机扩展 | null;
}

interface SQL开放商机扩展 {
  customerId?: string | null;
  contact?: string | null;
  contactPosition?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  registeredAddress?: string | null;
  stageCode?: string | null;
  stageName?: string | null;
  followupCount?: string | number | null;
  latestFollowupAt?: string | null;
}

interface SQL开放接口客户端 {
  id: string;
  name: string;
  app_key: string;
  status_code: string;
  allowed_ip_json: unknown;
  extra_json: Record<string, unknown> | null;
  bound_user_id: string | null;
  bound_username: string | null;
  bound_display_name: string | null;
  bound_role: string | null;
  resources: string[];
  has_active_secret: boolean;
}

interface SQL开放接口密钥校验 {
  client_id: string;
  client_name: string;
  client_code: string;
  status_code: string;
  allowed_ip_json: unknown;
  extra_json: Record<string, unknown> | null;
  secret_hash: string;
  expires_at: Date | null;
  bound_user_id: string | null;
  bound_user_name: string | null;
  resources: string[];
}

interface SQL工作量映射项 {
  feature_id: string;
  feature_name: string;
  item_type: "feature" | "hardware";
  module_name: string | null;
  category_name: string | null;
  product_code: string | null;
  delivery_tags: unknown;
  active: boolean;
}

interface SQL交付工作量规则项 {
  id: string;
  rule_name: string;
  workload_days: string | number;
  status_code: string;
  extra_json: Record<string, unknown> | null;
}

interface 数据库执行器 {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

function 构建开放接口总览(baseUrl: string): 开放接口总览 {
  const cleanBase = baseUrl.replace(/\/$/, "");
  return {
    baseUrl: `${cleanBase}/open/v1`,
    tokenEndpoint: `${cleanBase}/open/v1/auth/token`,
    tokenTtlSeconds: 2 * 60 * 60,
    coreResources: ["users", "partners", "registrations", "opportunities", "quotes", "orders"],
    docs: [
      {
        id: "openapi-quickstart",
        title: "OpenAPI 对接说明",
        description: "AppKey、AppSecret、Token 和核心资源调用说明。",
        fileName: "OpenAPI对接说明.md",
        available: true,
      },
      {
        id: "workload-openapi",
        title: "工作量接口说明",
        description: "产品映射、交付规则和报价工作量预览接口说明。",
        fileName: "工作量接口说明.md",
        available: true,
      },
    ],
  };
}

function 转换开放接口客户端(row: SQL开放接口客户端): 开放接口客户端 {
  const extra = row.extra_json || {};
  const boundUserId = row.bound_user_id || 读取对象文本(extra, "boundUserId");
  const allowedResources = row.resources.length
    ? row.resources
    : 解析JSON数组(extra.allowedResources, ["*"]);
  const 客户端: 开放接口客户端 = {
    id: row.id,
    name: row.name,
    appKey: row.app_key,
    boundUserId,
    status: row.status_code,
    ipWhitelist: 解析JSON数组(row.allowed_ip_json),
    allowedResources,
    expiresAt: 读取对象文本(extra, "expiresAt"),
    remark: 读取对象文本(extra, "remark"),
    secretResetRequired:
      读取对象布尔(extra, "secretResetRequired", false) || !row.has_active_secret,
  };
  if (row.bound_user_id || row.bound_username || row.bound_display_name) {
    客户端.boundUser = {
      id: row.bound_user_id || boundUserId,
      username: row.bound_username || "",
      name: row.bound_display_name || "",
      role: row.bound_role || "",
    };
  }
  return 客户端;
}

function 转换交付工作量规则(row: SQL交付工作量规则项): 交付工作量规则项 {
  const extra = row.extra_json || {};
  const minPoints = 读取可空数字(extra, ["minPoints"], null);
  const maxPoints = 读取可空数字(extra, ["maxPoints"], null);
  return {
    id: row.id,
    item: 读取对象文本(extra, "item") || row.rule_name,
    productTypeLabel: 读取对象文本(extra, "productTypeLabel") || row.rule_name,
    deliveryTag:
      读取对象文本(extra, "deliveryTag") || 读取对象文本(extra, "productType") || row.rule_name,
    condition:
      读取对象文本(extra, "condition") ||
      (读取对象文本(extra, "ruleType") === "fixed"
        ? "独立项目"
        : `${minPoints ?? 1}-${maxPoints ?? 5000}点`),
    ruleType: 读取对象文本(extra, "ruleType") || "base",
    minPoints,
    maxPoints,
    personDays: 读取数字(extra, ["personDays", "workloadDays"], Number(row.workload_days) || 0),
    comboPersonDays: 读取可空数字(extra, ["comboPersonDays"], null),
    remark: 读取对象文本(extra, "remark"),
    active: row.status_code === "active" && 读取对象布尔(extra, "active", true),
  };
}

function 转内存交付工作量规则(原始数据: Record<string, unknown>): 交付工作量规则项 {
  return {
    id: 读取文本(原始数据, ["id"], ""),
    item: 读取文本(原始数据, ["item", "name"], "工作量规则"),
    productTypeLabel: 读取文本(原始数据, ["productTypeLabel", "item"], "工作量规则"),
    deliveryTag: 读取文本(原始数据, ["deliveryTag", "productType"], ""),
    condition: 读取文本(原始数据, ["condition"], ""),
    ruleType: 读取文本(原始数据, ["ruleType"], "base"),
    minPoints: 读取可空数字(原始数据, ["minPoints"], null),
    maxPoints: 读取可空数字(原始数据, ["maxPoints"], null),
    personDays: 读取数字(原始数据, ["personDays", "workloadDays"], 0),
    comboPersonDays: 读取可空数字(原始数据, ["comboPersonDays"], null),
    remark: 读取文本(原始数据, ["remark"], ""),
    active: 读取布尔(原始数据, ["active"], true),
  };
}

function 规范开放接口状态(value: string): string {
  return value === "disabled" ? "disabled" : "active";
}

function 读取开放接口资源(输入: Record<string, unknown>): string[] {
  const resources = 读取文本数组(输入, ["allowedResources", "resources"]);
  if (!resources.length) return [];
  // “全部资源”必须以 * 权限落库，不能折叠为空数组；空数组在运行时表示无任何资源权限。
  if (resources.includes("*")) return ["*"];
  return Array.from(new Set(resources));
}

async function 写入开放接口密钥(
  client: PoolClient,
  clientId: string,
  appSecret: string,
  expiresAt: string,
): Promise<void> {
  await client.query(
    `
    INSERT INTO integration.open_api_client_secrets (
      client_id, secret_hash, algorithm, status_code, expires_at
    )
    VALUES ($1::uuid, $2, 'scrypt', 'active', $3::timestamptz)
    `,
    [clientId, 创建开放接口密钥散列(appSecret), expiresAt || null],
  );
}

async function 重写开放接口权限(
  client: PoolClient,
  clientId: string,
  resources: string[],
): Promise<void> {
  await client.query("DELETE FROM integration.open_api_permissions WHERE client_id = $1::uuid", [
    clientId,
  ]);
  for (const resource of resources) {
    await client.query(
      `
      INSERT INTO integration.open_api_permissions (client_id, resource_code, action_code)
      VALUES ($1::uuid, $2, 'read')
      ON CONFLICT DO NOTHING
      `,
      [clientId, resource],
    );
  }
}

function 创建开放接口密钥散列(secret: string, salt = crypto.randomBytes(16)): string {
  const n = 16384;
  const r = 8;
  const p = 1;
  const key = crypto.scryptSync(secret, salt, 64, { N: n, r, p, maxmem: 64 * 1024 * 1024 });
  return [
    "scrypt",
    "v1",
    String(n),
    String(r),
    String(p),
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

function 校验开放接口密钥(secret: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt" || parts[1] !== "v1") return false;
  const [, , nText, rText, pText, salt, expected] = parts;
  if (!nText || !rText || !pText || !salt || !expected) return false;
  const derived = crypto.scryptSync(
    secret,
    Buffer.from(salt, "base64url"),
    Buffer.from(expected, "base64url").length,
    {
      N: Number(nText),
      r: Number(rText),
      p: Number(pText),
      maxmem: 64 * 1024 * 1024,
    },
  );
  return 安全比较文本(derived.toString("base64url"), expected);
}

function 创建开放接口日志指纹(value: string, purpose: string): string {
  if (!value) return "";
  return crypto
    .createHmac("sha256", 开放接口令牌密钥())
    .update("log-fingerprint:")
    .update(purpose)
    .update(":")
    .update(value)
    .digest("hex")
    .slice(0, 16);
}

function 签发开放接口访问令牌(输入: 开放接口身份 & { ttl: number }): string {
  const payload = {
    clientId: 输入.clientId,
    clientName: 输入.clientName,
    appKey: 输入.appKey,
    allowedResources: 输入.allowedResources,
    boundUserId: 输入.boundUserId,
    boundUserName: 输入.boundUserName,
    expiresAt: Math.floor(Date.now() / 1000) + 输入.ttl,
    nonce: crypto.randomBytes(16).toString("base64url"),
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return (
    body + "." + crypto.createHmac("sha256", 开放接口令牌密钥()).update(body).digest("base64url")
  );
}

function 解析开放接口访问令牌(token: string): 开放接口身份 {
  const [body, signature] = token.split(".");
  if (!body || !signature)
    throw new 应用错误("V3_OPEN_API_TOKEN_INVALID", "OpenAPI 访问令牌无效。", 401);
  const expected = crypto.createHmac("sha256", 开放接口令牌密钥()).update(body).digest("base64url");
  if (!安全比较文本(signature, expected)) {
    throw new 应用错误("V3_OPEN_API_TOKEN_INVALID", "OpenAPI 访问令牌无效。", 401);
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as 开放接口身份 & {
    expiresAt: number;
  };
  if (!payload.clientId || !payload.appKey || payload.expiresAt <= Math.floor(Date.now() / 1000)) {
    throw new 应用错误("V3_OPEN_API_TOKEN_INVALID", "OpenAPI 访问令牌无效。", 401);
  }
  return {
    clientId: payload.clientId,
    clientName: payload.clientName,
    appKey: payload.appKey,
    allowedResources: payload.allowedResources,
    boundUserId: payload.boundUserId,
    boundUserName: payload.boundUserName,
  };
}

function 开放接口令牌密钥(): string {
  return process.env.SESSION_SECRET || "local-dev-session-secret-change-me";
}

async function 查询工作量产品(
  client: PoolClient,
  productId: string,
): Promise<{ id: string; itemType: "feature" | "hardware"; name: string } | null> {
  const result = await client.query<{
    id: string;
    item_type: "feature" | "hardware";
    name: string;
  }>(
    `
    SELECT id::text, 'feature'::text AS item_type, feature_name AS name
    FROM catalog.product_features
    WHERE id::text = $1 OR v2_source_id = $1 OR feature_code = $1
    UNION ALL
    SELECT id::text, 'hardware'::text AS item_type, hardware_name AS name
    FROM catalog.hardware_products
    WHERE id::text = $1 OR v2_source_id = $1 OR hardware_code = $1
    LIMIT 1
    `,
    [productId],
  );
  const row = result.rows[0];
  return row ? { id: row.id, itemType: row.item_type, name: row.name } : null;
}

async function 规范订单修订明细(
  client: PoolClient,
  明细: 订单修订明细项[],
  报价编号: string | null,
  定价上下文: 订单重提定价上下文 = {},
): Promise<订单修订明细项[]> {
  if (!报价编号) {
    throw new 应用错误(
      "V3_ORDER_REVISION_QUOTE_REQUIRED",
      "订单缺少关联报价，不能修改模块明细。",
      409,
    );
  }
  const 原报价明细 = await client.query<{
    product_ref_type: "feature" | "hardware" | "package" | "manual";
    product_ref_id: string | null;
    item_name: string;
    quantity: string | number;
    unit_price: string | number;
    line_amount: string | number;
  }>(
    `SELECT item_name, product_ref_type, product_ref_id::text AS product_ref_id,
       quantity, unit_price, line_amount
     FROM crm.quote_items WHERE quote_id = $1::uuid ORDER BY sort_order, id`,
    [报价编号],
  );
  const 已有名称 = new Map(原报价明细.rows.map((项目) => [项目.item_name.trim(), 项目]));
  const 已有产品 = new Map(
    原报价明细.rows
      .filter((项目) => 项目.product_ref_id)
      .map((项目) => [`${项目.product_ref_type}:${项目.product_ref_id}`, 项目]),
  );
  const 已选产品 = new Set<string>();
  const 规范明细: 订单修订明细项[] = [];
  for (const 项目 of 明细) {
    let 类型 = 项目.productRefType;
    let 编号 = 项目.productRefId;
    let 名称 = 项目.itemName;
    if (
      类型 &&
      类型 !== "feature" &&
      类型 !== "hardware" &&
      类型 !== "package" &&
      类型 !== "manual"
    ) {
      throw new 应用错误("V3_ORDER_REVISION_PRODUCT_INVALID", "订单模块的产品类型不正确。", 400);
    }
    if (类型 && 类型 !== "manual" && 编号) {
      const 产品 = await 查询修订产品(client, 类型, 编号);
      if (!产品)
        throw new 应用错误(
          "V3_ORDER_REVISION_PRODUCT_NOT_FOUND",
          "所选产品不存在或已下架，请重新选择。",
          400,
        );
      类型 = 产品.type;
      编号 = 产品.id;
      名称 = 产品.name;
    } else if (!类型 || !编号 || 类型 === "manual") {
      const 历史项目 = 已有名称.get(名称.trim());
      if (!历史项目) {
        throw new 应用错误(
          "V3_ORDER_REVISION_PRODUCT_REQUIRED",
          "新增模块必须从产品目录选择，不能手工输入模块名称。",
          400,
        );
      }
      类型 = 历史项目.product_ref_type;
      编号 = 历史项目.product_ref_id || undefined;
      名称 = 历史项目.item_name;
      if ((!编号 || 类型 === "manual") && 类型 === "manual") {
        const 目录产品 = await 查询修订产品按名称(client, 名称);
        if (目录产品) {
          类型 = 目录产品.type;
          编号 = 目录产品.id;
          名称 = 目录产品.name;
        }
      }
    }
    const 产品键 = `${类型}:${编号 || 名称}`;
    if (已选产品.has(产品键)) {
      throw new 应用错误("V3_ORDER_REVISION_PRODUCT_DUPLICATED", "同一产品不能重复添加。", 400);
    }
    已选产品.add(产品键);
    const 历史项目 = 已有产品.get(产品键) || 已有名称.get(名称.trim());
    const 单价 =
      编号 && 类型 !== "manual"
        ? await 查询修订产品单价(client, 类型, 编号, 项目.quantity, 定价上下文)
        : 历史项目
          ? Number(历史项目.unit_price)
          : 0;
    if (!Number.isFinite(单价) || 单价 <= 0) {
      throw new 应用错误(
        "V3_ORDER_REVISION_PRODUCT_PRICE_UNAVAILABLE",
        "所选产品暂无有效报价，请联系管理员维护产品价格。",
        400,
      );
    }
    const 数量 = Number(项目.quantity);
    const 小计 = Math.round(数量 * 单价 * 100) / 100;
    规范明细.push({
      itemName: 名称,
      quantity: 数量,
      unitPrice: 单价,
      lineAmount: 小计,
      productRefType: 类型,
      ...(编号 ? { productRefId: 编号 } : {}),
    });
  }
  return 规范明细;
}

function 计算订单修订金额(明细: 订单修订明细项[]): number {
  return Math.round(明细.reduce((合计, 项目) => 合计 + 项目.lineAmount, 0) * 100) / 100;
}

async function 应用渠道定价到报价明细(
  client: PoolClient,
  明细: 报价试算结果["items"],
  定价上下文: 订单重提定价上下文,
): Promise<{ 总额: number; 参考: 报价调价参考项[] }> {
  const 参考: 报价调价参考项[] = [];
  for (const 项目 of 明细) {
    if (!项目.产品引用类型) {
      参考.push({
        standardUnitPrice: 项目.单价,
        primaryUnitPrice: 项目.单价,
        secondaryUnitPrice: 项目.单价,
      });
      continue;
    }
    const 产品配置 = await 读取产品定价配置(client, 项目.产品引用类型, 项目.id);
    if (!产品配置) {
      项目.单价 = await 查询修订产品单价(client, 项目.产品引用类型, 项目.id, 项目.数量, 定价上下文);
      项目.小计 = Math.round(项目.单价 * 项目.数量 * 100) / 100;
      参考.push({
        standardUnitPrice: 项目.单价,
        primaryUnitPrice: 项目.单价,
        secondaryUnitPrice: 项目.单价,
      });
      continue;
    }
    const 定价明细 = 计算产品定价明细(产品配置, 项目.数量, 定价上下文);
    const 一级定价 = 计算产品定价明细(产品配置, 项目.数量, {
      region: 定价上下文.region ?? "",
      partnerLevel: "primary",
    });
    const 二级定价 = 计算产品定价明细(产品配置, 项目.数量, {
      region: 定价上下文.region ?? "",
      partnerLevel: "secondary",
    });
    项目.定价明细 = 定价明细;
    项目.extraJson = {
      ...(项目.extraJson || {}),
      pricingBreakdown: 定价明细,
    };
    项目.单价 = 定价明细.最终单价;
    项目.publicUnitPrice = 定价明细.最终单价;
    项目.小计 = Math.round(定价明细.最终单价 * 项目.数量 * 100) / 100;
    参考.push({
      standardUnitPrice: 定价明细.标准单价,
      primaryUnitPrice: 一级定价.最终单价,
      secondaryUnitPrice: 二级定价.最终单价,
    });
  }
  return { 总额: 计算报价明细金额(明细), 参考 };
}

/** 只计算调价所需的四档参考，不改变现有明细金额；用于尚未重新套用渠道价的报价。 */
async function 计算报价调价参考(
  client: Pick<PoolClient, "query">,
  明细: 报价试算结果["items"],
  定价上下文: 订单重提定价上下文,
): Promise<报价调价参考项[]> {
  const 参考: 报价调价参考项[] = [];
  for (const 项目 of 明细) {
    if (!项目.产品引用类型) {
      参考.push({
        standardUnitPrice: 项目.单价,
        primaryUnitPrice: 项目.单价,
        secondaryUnitPrice: 项目.单价,
      });
      continue;
    }
    const 产品配置 = await 读取产品定价配置(client, 项目.产品引用类型, 项目.id);
    if (!产品配置) {
      参考.push({
        standardUnitPrice: 项目.单价,
        primaryUnitPrice: 项目.单价,
        secondaryUnitPrice: 项目.单价,
      });
      continue;
    }
    const 标准定价 = 计算产品定价明细(产品配置, 项目.数量, 定价上下文);
    const 一级定价 = 计算产品定价明细(产品配置, 项目.数量, {
      region: 定价上下文.region ?? "",
      partnerLevel: "primary",
    });
    const 二级定价 = 计算产品定价明细(产品配置, 项目.数量, {
      region: 定价上下文.region ?? "",
      partnerLevel: "secondary",
    });
    参考.push({
      standardUnitPrice: 标准定价.标准单价,
      primaryUnitPrice: 一级定价.最终单价,
      secondaryUnitPrice: 二级定价.最终单价,
    });
  }
  return 参考;
}

function 计算报价明细金额(明细: 报价试算结果["items"]): number {
  return Math.round(明细.reduce((合计, 项目) => 合计 + 项目.小计, 0) * 100) / 100;
}

function 校验报价金额一致(报价金额: number, 明细: 报价试算结果["items"]): void {
  const 明细金额 = 计算报价明细金额(明细);
  if (Math.abs(报价金额 - 明细金额) > 0.01) {
    throw new 应用错误(
      "V3_QUOTE_AMOUNT_MISMATCH",
      `报价总额 ${报价金额.toFixed(2)} 与模块明细合计 ${明细金额.toFixed(2)} 不一致。`,
      409,
    );
  }
}

/** 产品定价明细：原型「软件模块」表要求逐项展示 标准价 / 区域覆盖 / 渠道比例 / 最终单价。 */
export interface 产品定价明细 {
  /** 忽略区域覆盖与渠道等级的标准价（命中标准阶梯或固定价）。 */
  标准单价: number;
  /** 命中的区域覆盖价；未命中区域覆盖时为 null。 */
  区域覆盖单价: number | null;
  /** 命中的渠道等级比例（百分比）；无渠道等级时为 null。 */
  渠道比例: number | null;
  /** 实际采用的最终单价，与 查询修订产品单价 完全一致。 */
  最终单价: number;
  /** 命中的价格规则，用于「价格规则命中」说明。 */
  命中说明: string[];
  /** 命中的产品价格规则内容指纹，价格配置变化时随报价快照一起变化。 */
  规则版本: string;
  /** 区域覆盖规则自身配置的生效日期；标准价未单独配置生效日期时为空。 */
  规则生效时间: string;
}

interface 产品定价配置行 {
  list_price: string | number;
  extra_json: Record<string, unknown> | null;
}

/** 一次读取产品行，供「最终价 + 三层级参考价」复用，避免重复查询。 */
async function 读取产品定价配置(
  client: Pick<PoolClient, "query">,
  类型: "feature" | "hardware" | "package",
  编号: string,
): Promise<产品定价配置行 | null> {
  const 表 =
    类型 === "feature"
      ? "catalog.product_features"
      : 类型 === "hardware"
        ? "catalog.hardware_products"
        : "catalog.product_packages";
  const 编号列 =
    类型 === "feature" ? "feature_code" : 类型 === "hardware" ? "hardware_code" : "package_code";
  const result = await client.query<产品定价配置行>(
    `SELECT list_price, extra_json FROM ${表}
     WHERE (id::text = $1 OR v2_source_id = $1 OR ${编号列} = $1)
       AND status_code = 'active' AND published = true
     LIMIT 1`,
    [编号],
  );
  return result.rows[0] || null;
}

type 阶梯命中结果 = {
  价格: number;
  档位: Record<string, unknown>;
  越界: "above" | "below" | null;
};

/**
 * 阶梯档位命中：区间命中优先；数量超出最高档沿用最高档、低于最低档沿用最低档。
 * 老 UI 也是这种兜底口径（`find(...) || tiers[0] / tiers[last]`），
 * 否则超出档位后单价会被算成 0，页面出现「没有价格」。
 */
function 命中阶梯(阶梯: unknown, 数量: number): 阶梯命中结果 | null {
  if (!Array.isArray(阶梯)) return null;
  const 有效档位 = 阶梯.filter(
    (项): 项 is Record<string, unknown> => Boolean(项) && typeof 项 === "object",
  );
  if (!有效档位.length) return null;
  const 命中 = 有效档位.find((记录) => {
    const 最小值 = Number(记录.min ?? 0);
    const 最大值 = Number(记录.max ?? Number.MAX_SAFE_INTEGER);
    return 数量 >= 最小值 && 数量 <= 最大值;
  });
  if (命中) return { 价格: Number(命中.price) || 0, 档位: 命中, 越界: null };
  const 按上界排序 = [...有效档位].sort(
    (左, 右) =>
      Number(左.max ?? Number.MAX_SAFE_INTEGER) - Number(右.max ?? Number.MAX_SAFE_INTEGER),
  );
  const 最低档 = 按上界排序[0] as Record<string, unknown>;
  const 最高档 = 按上界排序[按上界排序.length - 1] as Record<string, unknown>;
  const 越界 = 数量 > Number(最高档.max ?? Number.MAX_SAFE_INTEGER) ? "above" : "below";
  const 兜底档 = 越界 === "above" ? 最高档 : 最低档;
  return { 价格: Number(兜底档.price) || 0, 档位: 兜底档, 越界 };
}

/**
 * 档位组是否含正价：整组档位全为 0（或空）视为「渠道专用价未配置」，
 * 此时按老 UI buildChannelPrice 口径回退到「标准阶梯 × 渠道比例」，
 * 避免专用价为 0 的产品在报价单里整单算成 0 元。
 */
function 档位含正价(阶梯: unknown): boolean {
  if (!Array.isArray(阶梯)) return false;
  return 阶梯.some((项) => Number((项 as Record<string, unknown> | null)?.price ?? 0) > 0);
}

/** 阶梯兜底说明：超出最高档 / 低于最低档时明确提示，避免用户看到「无价」。 */
function 阶梯越界说明(命中: 阶梯命中结果 | null, 名称: string, 数量: number): string | null {
  if (!命中 || !命中.越界) return null;
  const 区间 = `${Number(命中.档位.min ?? 0)}-${Number(命中.档位.max ?? 0)}`;
  return 命中.越界 === "above"
    ? `数量 ${数量} 超出${名称}最高档（${区间}），按最高档 ¥ ${命中.价格} 计价`
    : `数量 ${数量} 低于${名称}最低档（${区间}），按最低档 ¥ ${命中.价格} 计价`;
}

/** 价格规则按业务日期判断，日期型生效日当天 00:00 起生效，日期型失效日当天全天仍有效。 */
function 价格规则当前有效(记录: Record<string, unknown>, 当前时间 = new Date()): boolean {
  if (记录.enabled === false || 记录.disabled === true) return false;
  const 生效值 = 记录.effectiveAt ?? 记录.effectiveFrom ?? 记录.effective_from;
  const 失效值 = 记录.effectiveTo ?? 记录.effective_to ?? 记录.expiresAt;
  for (const [值, 类型] of [
    [生效值, "开始"],
    [失效值, "结束"],
  ] as const) {
    if (值 === undefined || 值 === null || 值 === "") continue;
    const 文本值 = String(值).trim();
    const 日 = new Date(文本值);
    if (Number.isNaN(日.getTime())) return false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(文本值)) {
      const 今天 = new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .format(当前时间)
        .replace(/\//g, "-");
      if (类型 === "开始" ? 今天 < 文本值 : 今天 > 文本值) return false;
    } else if (类型 === "开始" ? 当前时间 < 日 : 当前时间 > 日) {
      return false;
    }
  }
  return true;
}

/**
 * 按「区域覆盖价优先于标准阶梯价，再应用渠道比例」的单一口径计算产品定价明细。
 * 与 查询修订产品单价 保持同一套规则，仅多返回命中过程，便于页面展示。
 */
function 计算产品定价明细(
  产品: 产品定价配置行,
  数量: number,
  定价上下文: 订单重提定价上下文 = {},
): 产品定价明细 {
  const 扩展 = 产品.extra_json || {};
  const 区域 = String(定价上下文.region ?? "").trim();
  const 区域覆盖 = Array.isArray(扩展.regionPriceOverrides)
    ? (扩展.regionPriceOverrides.find((项) => {
        if (!项 || typeof 项 !== "object" || !区域) return false;
        const 记录 = 项 as Record<string, unknown>;
        if (!价格规则当前有效(记录)) return false;
        return 记录.region === 区域 || (Array.isArray(记录.regions) && 记录.regions.includes(区域));
      }) as Record<string, unknown> | undefined)
    : undefined;
  const 配置 = 区域覆盖 || {};
  const 固定价原始 = 配置.priceFixed ?? 扩展.priceFixed ?? 产品.list_price;
  const 固定价 = Number(固定价原始) || 0;
  const 基础阶梯 =
    Array.isArray(配置.tiers) && 配置.tiers.length
      ? 配置.tiers
      : Array.isArray(扩展.tiers)
        ? 扩展.tiers
        : [];
  const 等级 =
    定价上下文.partnerLevel === "secondary"
      ? "secondary"
      : 定价上下文.partnerLevel === "primary"
        ? "primary"
        : "";
  const 等级价格原始 =
    等级 === "primary"
      ? (配置.priceForPrimary ?? 扩展.priceForPrimary)
      : 等级 === "secondary"
        ? (配置.priceForSecondary ?? 扩展.priceForSecondary)
        : undefined;
  const 比例原始 =
    等级 === "primary"
      ? (配置.priceRatioPrimary ?? 扩展.priceRatioPrimary ?? 100)
      : 等级 === "secondary"
        ? (配置.priceRatioSecondary ?? 扩展.priceRatioSecondary ?? 110)
        : null;
  const 比例数值 =
    比例原始 === null || 比例原始 === undefined || 比例原始 === "" ? null : Number(比例原始);
  const 按比例阶梯 =
    Array.isArray(基础阶梯) && 比例数值 !== null && Number.isFinite(比例数值)
      ? 基础阶梯.map((项) => {
          const 记录 = 项 as Record<string, unknown>;
          return { ...记录, price: (Number(记录.price || 0) * 比例数值) / 100 };
        })
      : [];
  // 等级专用价有效性：整组档位全 0（或标量 0）视为未配置，回退到按比例折算阶梯，
  // 与老 UI buildChannelPrice 的折算口径一致，避免专用价缺失时单价算成 0。
  const 等级专用价有效 =
    等级价格原始 !== undefined &&
    等级价格原始 !== null &&
    (Array.isArray(等级价格原始)
      ? 档位含正价(等级价格原始)
      : Number.isFinite(Number(等级价格原始)) && Number(等级价格原始) > 0);
  const 等级专用价无效 = 等级价格原始 !== undefined && 等级价格原始 !== null && !等级专用价有效;
  const 等级价格 = 等级专用价有效
    ? 等级价格原始
    : 按比例阶梯.length
      ? 按比例阶梯
      : 等级 && 比例数值 !== null && Number.isFinite(比例数值)
        ? (固定价 * 比例数值) / 100
        : 等级专用价无效
          ? 等级价格原始
          : undefined;
  const 等级阶梯命中 = Array.isArray(等级价格) ? 命中阶梯(等级价格, 数量) : null;
  const 基础阶梯命中 = 命中阶梯(基础阶梯, 数量);
  const 标准阶梯命中 = 命中阶梯(扩展.tiers, 数量);
  const 区域阶梯命中 = 区域覆盖 ? 命中阶梯(配置.tiers, 数量) : null;
  const 最终单价 = (() => {
    if (Array.isArray(等级价格)) return 等级阶梯命中?.价格 ?? 0;
    if (等级价格 !== undefined && 等级价格 !== null && Number.isFinite(Number(等级价格))) {
      return Number(等级价格) || 0;
    }
    return 基础阶梯命中?.价格 ?? 固定价;
  })();
  const 标准固定价 = Number(扩展.priceFixed ?? 产品.list_price) || 0;
  const 标准单价 = 标准阶梯命中?.价格 ?? 标准固定价;
  const 区域覆盖单价 = 区域覆盖
    ? (区域阶梯命中?.价格 ??
      (配置.priceFixed !== undefined && 配置.priceFixed !== null
        ? Number(配置.priceFixed) || 0
        : 标准单价))
    : null;
  const 命中说明: string[] = [];
  for (const 说明 of [
    阶梯越界说明(等级阶梯命中, "渠道等级价", 数量),
    阶梯越界说明(区域阶梯命中, "区域覆盖阶梯", 数量),
    阶梯越界说明(标准阶梯命中, "标准阶梯价", 数量),
  ]) {
    if (说明) 命中说明.push(说明);
  }
  if (区域覆盖) {
    命中说明.push(
      `${区域}区域覆盖优先${区域覆盖单价 !== null ? `，区域单价 ¥ ${区域覆盖单价}` : ""}`,
    );
  } else {
    命中说明.push(区域 ? `${区域}无区域覆盖，按标准阶梯价` : "未取得归属区域，按标准阶梯价");
  }
  if (标准单价 !== 最终单价 || 区域覆盖) {
    命中说明.push(`标准价 ¥ ${标准单价}`);
  }
  if (等级 && 比例数值 !== null && Number.isFinite(比例数值)) {
    命中说明.push(
      `${等级 === "primary" ? "一级" : "二级"}渠道比例 ${比例数值}%${
        等级专用价有效 ? "（命中等级专用价）" : "（等级专用价未配置，按比例折算阶梯）"
      }`,
    );
  } else if (等级专用价无效) {
    命中说明.push("渠道等级专用价未配置有效价格");
  } else {
    命中说明.push("渠道无分销等级，不套用渠道比例");
  }
  const 规则指纹 = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        listPrice: 产品.list_price,
        extraJson: 产品.extra_json || {},
        region: 区域,
        partnerLevel: 等级,
      }),
      "utf8",
    )
    .digest("hex");
  return {
    标准单价,
    区域覆盖单价,
    渠道比例: 等级 && 比例数值 !== null && Number.isFinite(比例数值) ? 比例数值 : null,
    最终单价,
    命中说明,
    规则版本: `PRICE-${规则指纹.slice(0, 12).toUpperCase()}`,
    规则生效时间: 区域覆盖
      ? 读取对象文本(区域覆盖, "effectiveAt") ||
        读取对象文本(区域覆盖, "effectiveFrom") ||
        读取对象文本(区域覆盖, "effectiveFromDate")
      : "",
  };
}

async function 解析产品定价明细(
  client: Pick<PoolClient, "query">,
  类型: "feature" | "hardware" | "package" | "manual",
  编号: string,
  数量: number,
  定价上下文: 订单重提定价上下文 = {},
): Promise<产品定价明细 | null> {
  if (类型 === "manual" || !编号) return null;
  const 产品 = await 读取产品定价配置(client, 类型, 编号);
  if (!产品) return null;
  return 计算产品定价明细(产品, 数量, 定价上下文);
}

async function 查询修订产品单价(
  client: Pick<PoolClient, "query">,
  类型: "feature" | "hardware" | "package" | "manual",
  编号: string,
  数量: number,
  定价上下文: 订单重提定价上下文 = {},
): Promise<number> {
  const 明细 = await 解析产品定价明细(client, 类型, 编号, 数量, 定价上下文);
  return 明细 ? 明细.最终单价 : 0;
}

async function 查询修订产品按名称(
  client: PoolClient,
  名称: string,
): Promise<{ id: string; type: "feature" | "hardware" | "package"; name: string } | null> {
  const result = await client.query<{
    id: string;
    type: "feature" | "hardware" | "package";
    name: string;
  }>(
    `
    SELECT id::text AS id, 'feature'::text AS type, feature_name AS name
    FROM catalog.product_features
    WHERE lower(trim(feature_name)) = lower(trim($1)) AND status_code = 'active' AND published = true
    UNION ALL
    SELECT id::text AS id, 'hardware'::text AS type, hardware_name AS name
    FROM catalog.hardware_products
    WHERE lower(trim(hardware_name)) = lower(trim($1)) AND status_code = 'active' AND published = true
    UNION ALL
    SELECT id::text AS id, 'package'::text AS type, package_name AS name
    FROM catalog.product_packages
    WHERE lower(trim(package_name)) = lower(trim($1)) AND status_code = 'active' AND published = true
    LIMIT 1
    `,
    [名称],
  );
  return result.rows[0] || null;
}

async function 查询修订产品(
  client: PoolClient,
  类型: "feature" | "hardware" | "package",
  编号: string,
): Promise<{ id: string; type: "feature" | "hardware" | "package"; name: string } | null> {
  const 条件 = `id::text = $1 OR v2_source_id = $1 OR ${类型 === "feature" ? "feature_code" : 类型 === "hardware" ? "hardware_code" : "package_code"} = $1`;
  const 表 =
    类型 === "feature"
      ? "catalog.product_features"
      : 类型 === "hardware"
        ? "catalog.hardware_products"
        : "catalog.product_packages";
  const 名称列 =
    类型 === "feature" ? "feature_name" : 类型 === "hardware" ? "hardware_name" : "package_name";
  const result = await client.query<{ id: string; name: string }>(
    `SELECT id::text AS id, ${名称列} AS name FROM ${表}
     WHERE (${条件}) AND status_code = 'active' AND published = true LIMIT 1`,
    [编号],
  );
  const row = result.rows[0];
  return row ? { id: row.id, type: 类型, name: row.name } : null;
}

async function 同步订单关联报价(
  client: PoolClient,
  参数: {
    订单编号: string;
    报价编号: string;
    明细: 订单修订明细项[] | null;
    金额: number;
    原因: string;
    用户: 当前业务用户 | null;
    快照前编号: string;
    快照后编号: string;
  },
): Promise<void> {
  const 报价结果 = await client.query<{
    id: string;
    quote_no: string | null;
    total_amount: string | number;
    status_code: string;
    extra_json: Record<string, unknown> | null;
  }>(
    `SELECT id::text AS id, quote_no, total_amount, status_code, extra_json
     FROM crm.quotes WHERE id::text = $1 OR quote_no = $1 OR v2_source_id = $1
     LIMIT 1 FOR UPDATE`,
    [参数.报价编号],
  );
  const 报价 = 报价结果.rows[0];
  if (!报价) throw new 应用错误("V3_ORDER_REVISION_QUOTE_NOT_FOUND", "关联报价单不存在。", 404);
  const 旧明细结果 = await client.query<{
    id: string;
    product_ref_type: "feature" | "hardware" | "package" | "manual";
    product_ref_id: string | null;
    item_name: string;
    quantity: string | number;
    unit_price: string | number;
    discount_rate: string | number;
    line_amount: string | number;
    sort_order: number;
  }>(
    `SELECT id::text AS id, product_ref_type, product_ref_id::text AS product_ref_id, item_name,
       quantity, unit_price, discount_rate, line_amount, sort_order
     FROM crm.quote_items WHERE quote_id = $1::uuid ORDER BY sort_order, id`,
    [报价.id],
  );
  const 旧明细 = 旧明细结果.rows.map((项目) => ({
    productRefType: 项目.product_ref_type,
    ...(项目.product_ref_id ? { productRefId: 项目.product_ref_id } : {}),
    itemName: 项目.item_name,
    quantity: Number(项目.quantity),
    unitPrice: Number(项目.unit_price),
    lineAmount: Number(项目.line_amount),
  }));
  const 新明细 = 参数.明细 || 旧明细;
  const 明细金额 = 新明细.reduce((合计, 项目) => 合计 + 项目.lineAmount, 0);
  if (Math.abs(参数.金额 - 明细金额) > 0.01) {
    throw new 应用错误(
      "V3_ORDER_REVISION_AMOUNT_MISMATCH",
      "报价单金额必须与模块明细合计一致。",
      400,
    );
  }
  await client.query(
    `INSERT INTO crm.quote_snapshots (quote_id, snapshot_code, snapshot_json)
     VALUES ($1::uuid, $2, $3::jsonb)
     ON CONFLICT (quote_id, snapshot_code) DO UPDATE SET snapshot_json = EXCLUDED.snapshot_json`,
    [报价.id, 参数.快照前编号, JSON.stringify({ quote: 报价, items: 旧明细, reason: 参数.原因 })],
  );
  await client.query(
    `INSERT INTO crm.quote_status_history (quote_id, from_status_code, to_status_code, actor_user_id, reason)
     VALUES ($1::uuid, $2, $2, $3::uuid, $4)`,
    [
      报价.id,
      报价.status_code,
      await 查询操作人编号(client, 参数.用户),
      `订单回退修改同步报价单：${参数.原因}`,
    ],
  );
  await client.query(`DELETE FROM crm.quote_items WHERE quote_id = $1::uuid`, [报价.id]);
  for (const [索引, 项目] of 新明细.entries()) {
    await client.query(
      `INSERT INTO crm.quote_items (
         quote_id, product_ref_type, product_ref_id, item_name, quantity, unit_price, line_amount, sort_order,
         item_type_code, extra_json
       )
       VALUES (
         $1::uuid, $2, $3::uuid, $4, $5, $6, $7, $8,
         CASE
           WHEN $2='hardware' THEN 'hardware'
           WHEN $2='feature' THEN COALESCE((
             SELECT CASE
               WHEN c.category_code='CAT-MAINTENANCE' OR c.product_type_code='service' THEN 'service'
               WHEN c.product_type_code='software' THEN 'software'
               ELSE 'unknown'
             END
             FROM catalog.product_features f
             LEFT JOIN catalog.product_modules m ON m.id=f.module_id
             LEFT JOIN catalog.product_categories c ON c.id=m.category_id
             WHERE f.id=$3::uuid
           ),'unknown')
           ELSE 'unknown'
         END,
         CASE WHEN $2='hardware' THEN jsonb_build_object('hardwareQuantityVersion','hardware-items-v1') ELSE '{}'::jsonb END
       )`,
      [
        报价.id,
        项目.productRefType || "manual",
        项目.productRefId || null,
        项目.itemName,
        项目.quantity,
        项目.unitPrice,
        项目.lineAmount,
        索引,
      ],
    );
  }
  await client.query(
    `UPDATE crm.quotes SET total_amount = $2, updated_at = now(), row_version = row_version + 1,
       extra_json = extra_json || $3::jsonb WHERE id = $1::uuid`,
    [
      报价.id,
      参数.金额,
      JSON.stringify({
        total: 参数.金额,
        revisionReason: 参数.原因,
        updatedByName: 参数.用户?.displayName || "系统",
      }),
    ],
  );
  await client.query(`DELETE FROM crm.order_items WHERE order_id = $1::uuid`, [参数.订单编号]);
  await client.query(
    `INSERT INTO crm.order_items (order_id, quote_item_id, item_name, quantity, unit_price, line_amount)
     SELECT $1::uuid, qi.id, qi.item_name, qi.quantity, qi.unit_price, qi.line_amount
     FROM crm.quote_items qi WHERE qi.quote_id = $2::uuid`,
    [参数.订单编号, 报价.id],
  );
  await client.query(
    `INSERT INTO crm.quote_snapshots (quote_id, snapshot_code, snapshot_json)
     VALUES ($1::uuid, $2, $3::jsonb)
     ON CONFLICT (quote_id, snapshot_code) DO UPDATE SET snapshot_json = EXCLUDED.snapshot_json`,
    [
      报价.id,
      参数.快照后编号,
      JSON.stringify({
        quoteId: 报价.id,
        quoteNo: 报价.quote_no,
        total: 参数.金额,
        items: 新明细,
        reason: 参数.原因,
      }),
    ],
  );
}

async function 查询或创建工作量分类(client: PoolClient, tag: string): Promise<string> {
  const result = await client.query<{ id: string }>(
    `
    INSERT INTO catalog.workload_classifications (
      classification_code, classification_name, status_code
    )
    VALUES ($1, $2, 'active')
    ON CONFLICT (classification_code) DO UPDATE
    SET classification_name = EXCLUDED.classification_name, status_code = 'active'
    RETURNING id::text AS id
    `,
    [tag, 工作量标签名称(tag)],
  );
  return 读取返回编号(result.rows[0]);
}

function 工作量标签名称(tag: string): string {
  const 映射: Record<string, string> = {
    EPP_BASE: "EPP（仅DLP基础）",
    SENSITIVE_DATA: "敏感数据梳理",
    UNIDES: "UniDES",
    UNIAV: "UniAV",
    NXG_NO_DLP: "NXG（不含DLP）",
    NXG_WITH_DLP: "NXG（含DLP）",
  };
  return 映射[tag] || tag;
}

interface 业务删除目标快照 {
  id: string;
  业务编号: string;
  名称: string;
  客户名称: string;
  渠道编号: string;
  渠道名称: string;
  区域编号: string;
  区域名称: string;
  状态: string;
  状态名称: string;
  客户编号: string;
  deletedAt: string;
}

function 解析业务删除目标类型(value: string): 业务删除目标类型 | null {
  return value === "customer" || value === "opportunity" || value === "order" || value === "partner"
    ? value
    : null;
}

function 是业务删除超管(用户: 业务用户上下文): boolean {
  return 用户.roleCode === "superadmin";
}

function 是业务删除区管(用户: 业务用户上下文): boolean {
  return 用户.roleCode === "region_manager" || 用户.dataScopeCode === "region";
}

function 业务删除类型名称(类型: 业务删除目标类型): string {
  return { customer: "客户", opportunity: "商机", order: "订单", partner: "渠道商" }[类型];
}

function 业务删除审计模块(类型: 业务删除目标类型): string {
  return {
    customer: "registration",
    opportunity: "opportunity",
    order: "order",
    partner: "partner",
  }[类型];
}

function 构建业务删除快照(目标: 业务删除目标快照): Record<string, unknown> {
  return {
    业务编号: 目标.业务编号,
    名称: 目标.名称,
    客户名称: 目标.客户名称,
    渠道名称: 目标.渠道名称,
    区域: 目标.区域名称,
    状态: 目标.状态,
    状态名称: 目标.状态名称,
  };
}

async function 锁定业务删除目标(
  client: PoolClient,
  类型: 业务删除目标类型,
  id: string,
): Promise<业务删除目标快照 | null> {
  if (类型 === "customer") {
    const result = await client.query<{
      id: string;
      业务编号: string | null;
      名称: string;
      客户名称: string;
      渠道编号: string | null;
      渠道名称: string | null;
      区域编号: string | null;
      区域名称: string | null;
      状态: string;
      状态名称: string;
      客户编号: string;
      删除时间: Date | null;
    }>(
      `
      SELECT
        r.id::text AS "id",
        COALESCE(r.registration_no, r.v2_source_id, r.id::text) AS "业务编号",
        c.customer_name AS "名称",
        c.customer_name AS "客户名称",
        r.partner_id::text AS "渠道编号",
        p.partner_name AS "渠道名称",
        r.region_id::text AS "区域编号",
        COALESCE(reg.region_name, r.extra_json->>'region', '') AS "区域名称",
        r.status_code AS "状态",
        CASE r.status_code
          WHEN 'pending' THEN '待审核'
          WHEN 'approved' THEN '已通过'
          WHEN 'rejected' THEN '已驳回'
          WHEN 'converted' THEN '已转商机'
          WHEN 'cancelled' THEN '已取消'
          ELSE '草稿'
        END AS "状态名称",
        c.id::text AS "客户编号",
        COALESCE(r.deleted_at, c.deleted_at) AS "删除时间"
      FROM crm.registrations r
      JOIN crm.customers c ON c.id = r.customer_id
      LEFT JOIN channel.partners p ON p.id = r.partner_id
      LEFT JOIN org.regions reg ON reg.id = r.region_id
      WHERE r.id::text = $1 OR r.registration_no = $1 OR r.v2_source_id = $1
      LIMIT 1
      FOR UPDATE OF r, c
      `,
      [id],
    );
    return 转换业务删除目标(result.rows[0]);
  }
  if (类型 === "opportunity") {
    const result = await client.query<{
      id: string;
      业务编号: string | null;
      名称: string;
      客户名称: string;
      渠道编号: string | null;
      渠道名称: string | null;
      区域编号: string | null;
      区域名称: string | null;
      状态: string;
      状态名称: string;
      客户编号: string;
      删除时间: Date | null;
    }>(
      `
      SELECT
        o.id::text AS "id",
        COALESCE(o.opportunity_no, o.v2_source_id, o.id::text) AS "业务编号",
        COALESCE(o.extra_json->>'name', c.customer_name || '商机') AS "名称",
        c.customer_name AS "客户名称",
        o.partner_id::text AS "渠道编号",
        p.partner_name AS "渠道名称",
        o.region_id::text AS "区域编号",
        COALESCE(reg.region_name, o.extra_json->>'region', '') AS "区域名称",
        o.status_code AS "状态",
        CASE o.status_code
          WHEN 'won' THEN '已赢单'
          WHEN 'lost' THEN '已丢单'
          WHEN 'cancelled' THEN '已取消'
          ELSE COALESCE(o.raw_stage_name, o.stage_code, '推进中')
        END AS "状态名称",
        c.id::text AS "客户编号",
        o.deleted_at AS "删除时间"
      FROM crm.opportunities o
      JOIN crm.customers c ON c.id = o.customer_id
      LEFT JOIN channel.partners p ON p.id = o.partner_id
      LEFT JOIN org.regions reg ON reg.id = o.region_id
      WHERE o.id::text = $1 OR o.opportunity_no = $1 OR o.v2_source_id = $1
      LIMIT 1
      FOR UPDATE OF o
      `,
      [id],
    );
    return 转换业务删除目标(result.rows[0]);
  }
  if (类型 === "partner") {
    const result = await client.query<{
      id: string;
      业务编号: string | null;
      名称: string;
      客户名称: string;
      渠道编号: string | null;
      渠道名称: string | null;
      区域编号: string | null;
      区域名称: string | null;
      状态: string;
      状态名称: string;
      客户编号: string;
      删除时间: Date | null;
    }>(
      `
      SELECT
        p.id::text AS "id",
        COALESCE(p.partner_code, p.v2_source_id, p.id::text) AS "业务编号",
        p.partner_name AS "名称",
        ''::text AS "客户名称",
        p.id::text AS "渠道编号",
        p.partner_name AS "渠道名称",
        p.region_id::text AS "区域编号",
        COALESCE(reg.region_name, p.extra_json->>'region', '') AS "区域名称",
        p.status_code AS "状态",
        CASE p.status_code
          WHEN 'pending' THEN '待审批'
          WHEN 'active' THEN '启用'
          WHEN 'rejected' THEN '已驳回'
          WHEN 'disabled' THEN '停用'
          ELSE '归档'
        END AS "状态名称",
        p.id::text AS "客户编号",
        p.deleted_at AS "删除时间"
      FROM channel.partners p
      LEFT JOIN org.regions reg ON reg.id = p.region_id
      WHERE p.id::text = $1 OR p.partner_code = $1 OR p.v2_source_id = $1 OR p.extra_json->>'id' = $1
      LIMIT 1
      FOR UPDATE OF p
      `,
      [id],
    );
    return 转换业务删除目标(result.rows[0]);
  }
  const result = await client.query<{
    id: string;
    业务编号: string | null;
    名称: string;
    客户名称: string;
    渠道编号: string | null;
    渠道名称: string | null;
    区域编号: string | null;
    区域名称: string | null;
    状态: string;
    状态名称: string;
    客户编号: string;
    删除时间: Date | null;
  }>(
    `
    SELECT
      o.id::text AS "id",
      COALESCE(o.order_no, o.v2_source_id, o.id::text) AS "业务编号",
      COALESCE(c.customer_name, o.extra_json->>'customer', o.order_no, o.id::text) AS "名称",
      c.customer_name AS "客户名称",
      o.partner_id::text AS "渠道编号",
      p.partner_name AS "渠道名称",
      COALESCE(p.region_id::text, o.extra_json->>'regionId', '') AS "区域编号",
      COALESCE(reg.region_name, p.extra_json->>'region', o.extra_json->>'region', '') AS "区域名称",
      o.status_code AS "状态",
      CASE o.status_code
        WHEN 'draft' THEN '草稿'
        WHEN 'pending_primary_confirm' THEN '待一级确认'
        WHEN 'primary_confirmed' THEN '一级已确认'
        WHEN 'primary_rejected' THEN '一级已驳回'
        WHEN 'pending_superadmin_confirm' THEN '待超管确认'
        WHEN 'returned_to_region' THEN '已退回区管修改'
        WHEN 'returned_to_primary' THEN '已退回一级渠道商修改'
        WHEN 'returned_to_secondary' THEN '已退回二级渠道商修改'
        WHEN 'confirmed' THEN '已确认'
        WHEN 'processing' THEN '处理中'
        WHEN 'shipped' THEN '已发货'
        WHEN 'completed' THEN '已完成'
        WHEN 'rejected' THEN '已驳回'
        WHEN 'cancelled' THEN '已取消'
        WHEN 'replaced' THEN '已替换'
        ELSE o.status_code
      END AS "状态名称",
      c.id::text AS "客户编号",
      o.deleted_at AS "删除时间"
    FROM crm.orders o
    JOIN crm.customers c ON c.id = o.customer_id
    LEFT JOIN channel.partners p ON p.id = o.partner_id
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    WHERE o.id::text = $1 OR o.order_no = $1 OR o.pre_region_order_no = $1 OR o.v2_source_id = $1
    LIMIT 1
    FOR UPDATE OF o
    `,
    [id],
  );
  return 转换业务删除目标(result.rows[0]);
}

function 转换业务删除目标(
  row:
    | {
        id: string;
        业务编号: string | null;
        名称: string;
        客户名称: string;
        渠道编号: string | null;
        渠道名称: string | null;
        区域编号: string | null;
        区域名称: string | null;
        状态: string;
        状态名称: string;
        客户编号: string;
        删除时间: Date | null;
      }
    | undefined,
): 业务删除目标快照 | null {
  if (!row) return null;
  return {
    id: row.id,
    业务编号: row.业务编号 || row.id,
    名称: row.名称 || row.业务编号 || row.id,
    客户名称: row.客户名称 || "",
    渠道编号: row.渠道编号 || "",
    渠道名称: row.渠道名称 || "",
    区域编号: row.区域编号 || "",
    区域名称: row.区域名称 || "",
    状态: row.状态,
    状态名称: row.状态名称 || row.状态,
    客户编号: row.客户编号,
    deletedAt: row.删除时间 ? row.删除时间.toISOString() : "",
  };
}

async function 校验业务删除区域(用户: 业务用户上下文, 目标: 业务删除目标快照): Promise<void> {
  const 全部范围 = 用户.scopeBindings.some((绑定) => 绑定.scopeType === "all");
  const 区域范围 = new Set<string>();
  if (用户.regionId) 区域范围.add(用户.regionId);
  for (const 绑定 of 用户.scopeBindings) {
    if (绑定.scopeType === "region" && 绑定.scopeRefId) 区域范围.add(绑定.scopeRefId);
  }
  if (全部范围 || (目标.区域编号 && 区域范围.has(目标.区域编号))) return;
  if (用户.regionName && 目标.区域名称 && 目标.区域名称.includes(用户.regionName)) return;
  throw new 应用错误(
    "V3_DELETE_REGION_FORBIDDEN",
    "区域管理员只能删除本区域的客户、商机、订单或渠道商。",
    403,
  );
}

async function 校验业务删除目标状态(类型: 业务删除目标类型, 目标: 业务删除目标快照): Promise<void> {
  if (类型 === "partner") {
    if (目标.状态 === "pending") {
      throw new 应用错误(
        "V3_PARTNER_DELETE_STATUS_FORBIDDEN",
        "待审批的渠道商不能删除，请先在审核中心完成渠道商审核。",
        409,
      );
    }
    if (目标.状态 === "archived") {
      throw new 应用错误("V3_PARTNER_DELETE_ALREADY_ARCHIVED", "渠道商已归档。", 409);
    }
    return;
  }
  if (类型 !== "order") return;
  if (["draft", "rejected", "primary_rejected"].includes(目标.状态)) return;
  throw new 应用错误(
    "V3_ORDER_DELETE_STATUS_FORBIDDEN",
    "只有草稿、已驳回或一级已驳回的未生效订单可以删除；审批中、已确认、执行中和已完成订单请使用取消订单或业务回退。",
    409,
  );
}

async function 校验业务删除依赖(
  client: PoolClient,
  类型: 业务删除目标类型,
  目标: 业务删除目标快照,
): Promise<void> {
  if (类型 === "order") return;
  const 条件: string[] = [];
  if (类型 === "partner") {
    const [下级关系, 客户报备, 商机, 报价, 订单] = await Promise.all([
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count
        FROM channel.partner_relations relation
        JOIN channel.partners child ON child.id = relation.child_partner_id
        WHERE relation.parent_partner_id = $1::uuid
          AND relation.relation_code = 'primary_secondary'
          AND relation.ended_at IS NULL
          AND child.status_code <> 'archived'
          AND child.deleted_at IS NULL
        `,
        [目标.id],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.registrations
        WHERE partner_id = $1::uuid AND deleted_at IS NULL
          AND status_code IN ('pending', 'approved', 'converted')
        `,
        [目标.id],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.opportunities
        WHERE partner_id = $1::uuid AND deleted_at IS NULL
          AND status_code NOT IN ('won', 'lost', 'cancelled')
        `,
        [目标.id],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.quotes
        WHERE partner_id = $1::uuid
          AND status_code IN ('draft', 'submitted', 'approved')
        `,
        [目标.id],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.orders
        WHERE partner_id = $1::uuid AND deleted_at IS NULL
          AND status_code NOT IN ('completed', 'cancelled', 'rejected', 'primary_rejected', 'replaced')
        `,
        [目标.id],
      ),
    ]);
    const 下级数 = Number(下级关系.rows[0]?.count || 0);
    const 报备数 = Number(客户报备.rows[0]?.count || 0);
    const 商机数 = Number(商机.rows[0]?.count || 0);
    const 报价数 = Number(报价.rows[0]?.count || 0);
    const 订单数 = Number(订单.rows[0]?.count || 0);
    if (下级数) 条件.push(`${下级数} 家未解除的二级渠道商`);
    if (报备数) 条件.push(`${报备数} 条有效客户报备`);
    if (商机数) 条件.push(`${商机数} 个进行中商机`);
    if (报价数) 条件.push(`${报价数} 份未结束报价`);
    if (订单数) 条件.push(`${订单数} 个未完成订单`);
  } else if (类型 === "customer") {
    const [商机, 报价, 订单] = await Promise.all([
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.opportunities
        WHERE customer_id = $1::uuid AND deleted_at IS NULL
          AND status_code NOT IN ('won', 'lost', 'cancelled')
        `,
        [目标.客户编号],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.quotes
        WHERE customer_id = $1::uuid
          AND status_code IN ('draft', 'submitted', 'approved')
        `,
        [目标.客户编号],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.orders
        WHERE customer_id = $1::uuid AND deleted_at IS NULL
          AND status_code NOT IN ('completed', 'cancelled', 'rejected', 'primary_rejected', 'replaced')
        `,
        [目标.客户编号],
      ),
    ]);
    const 商机数 = Number(商机.rows[0]?.count || 0);
    const 报价数 = Number(报价.rows[0]?.count || 0);
    const 订单数 = Number(订单.rows[0]?.count || 0);
    if (商机数) 条件.push(`${商机数} 个进行中商机`);
    if (报价数) 条件.push(`${报价数} 份未结束报价`);
    if (订单数) 条件.push(`${订单数} 个未完成订单`);
  } else {
    const [报价, 订单] = await Promise.all([
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.quotes
        WHERE opportunity_id = $1::uuid
          AND status_code IN ('draft', 'submitted', 'approved')
        `,
        [目标.id],
      ),
      client.query<{ count: string }>(
        `
        SELECT COUNT(*)::text AS count FROM crm.orders o
        LEFT JOIN crm.quotes q ON q.id = o.quote_id
        WHERE o.deleted_at IS NULL
          AND (
            q.opportunity_id = $1::uuid
            OR (
              COALESCE(o.extra_json->>'opportunityUuid', '') <> ''
              AND pg_input_is_valid(o.extra_json->>'opportunityUuid', 'uuid')
              AND (o.extra_json->>'opportunityUuid')::uuid = $1::uuid
            )
          )
          AND o.status_code NOT IN ('completed', 'cancelled', 'rejected', 'primary_rejected', 'replaced')
        `,
        [目标.id],
      ),
    ]);
    const 报价数 = Number(报价.rows[0]?.count || 0);
    const 订单数 = Number(订单.rows[0]?.count || 0);
    if (报价数) 条件.push(`${报价数} 份未结束报价`);
    if (订单数) 条件.push(`${订单数} 个未完成订单`);
  }
  if (条件.length) {
    throw new 应用错误(
      "V3_DELETE_DEPENDENCY_ACTIVE",
      `${业务删除类型名称(类型)}仍关联${条件.join("、")}，请先处理后再删除。`,
      409,
    );
  }
}

async function 创建业务删除审批(
  client: PoolClient,
  类型: 业务删除目标类型,
  目标: 业务删除目标快照,
  用户: 业务用户上下文,
  删除原因: string,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `
    INSERT INTO ops.approvals (
      approval_type_code, target_type, target_id, applicant_user_id,
      applicant_partner_id, status_code, created_at, updated_at, extra_json
    )
    VALUES ('business_deletion', $1, $2::uuid, $3::uuid, NULLIF($4, '')::uuid, 'pending', now(), now(), $5::jsonb)
    RETURNING id::text AS id
    `,
    [
      类型,
      目标.id,
      用户.userId,
      类型 === "partner" ? "" : 目标.渠道编号,
      JSON.stringify({
        status: "pending",
        type: "business_deletion",
        approvalTypeCode: "business_deletion",
        targetType: 类型,
        targetId: 目标.id,
        targetNo: 目标.业务编号,
        targetName: 目标.名称,
        customerName: 目标.客户名称,
        targetPartnerName: 目标.渠道名称,
        regionId: 目标.区域编号,
        region: 目标.区域名称,
        originalStatus: 目标.状态,
        originalStatusName: 目标.状态名称,
        deleteReason: 删除原因,
        createdBy: 用户.displayName || 用户.username,
        applicantName: 用户.displayName || 用户.username,
      }),
    ],
  );
  const approvalId = result.rows[0]?.id;
  if (!approvalId) {
    throw new 应用错误("V3_DELETE_APPROVAL_WRITE_FAILED", "删除审批写入失败。", 500);
  }
  await client.query(
    `
    INSERT INTO ops.approval_events (approval_id, event_code, to_status_code, reason, extra_json)
    VALUES ($1::uuid, 'submit', 'pending', $2, $3::jsonb)
    `,
    [approvalId, 删除原因, JSON.stringify({ actorName: 用户.displayName || 用户.username })],
  );
  return approvalId;
}

async function 应用业务软删除(
  client: PoolClient,
  类型: 业务删除目标类型,
  目标: 业务删除目标快照,
  操作人编号: string,
  删除原因: string,
  审批编号: string | null,
): Promise<void> {
  if (类型 === "partner") {
    const 归档原因 = JSON.stringify({
      deletedAt: new Date().toISOString(),
      deleteReason: 删除原因,
      status: "archived",
    });
    await client.query(
      `
      UPDATE channel.partners
      SET status_code = 'archived',
          deleted_at = now(),
          deleted_by_user_id = $2::uuid,
          delete_reason = $3,
          delete_approval_id = $4::uuid,
          updated_at = now(),
          row_version = row_version + 1,
          extra_json = extra_json || $5::jsonb
      WHERE id = $1::uuid AND deleted_at IS NULL
      `,
      [目标.id, 操作人编号, 删除原因, 审批编号, 归档原因],
    );
    await client.query(
      `
      UPDATE channel.partner_members
      SET status_code = 'disabled',
          ended_at = COALESCE(ended_at, now()),
          archived_at = COALESCE(archived_at, now()),
          archive_reason = COALESCE(NULLIF(archive_reason, ''), $2),
          updated_at = now(),
          row_version = row_version + 1
      WHERE partner_id = $1::uuid AND archived_at IS NULL
      `,
      [目标.id, `渠道商已归档：${删除原因}`],
    );
    await client.query(
      `
      UPDATE channel.partner_relations
      SET ended_at = now()
      WHERE (parent_partner_id = $1::uuid OR child_partner_id = $1::uuid)
        AND ended_at IS NULL
      `,
      [目标.id],
    );
    await client.query(
      `
      UPDATE channel.partner_profiles
      SET status_code = 'disabled'
      WHERE partner_id = $1::uuid AND status_code = 'active'
      `,
      [目标.id],
    );
    const 待审账号审批 = await client.query<{ id: string }>(
      `
      UPDATE ops.approvals
      SET status_code = 'cancelled', updated_at = now(),
          extra_json = extra_json || $3::jsonb
      WHERE applicant_partner_id = $1::uuid
        AND status_code = 'pending'
        AND approval_type_code <> 'business_deletion'
        AND ($2::uuid IS NULL OR id <> $2::uuid)
      RETURNING id::text AS id
      `,
      [
        目标.id,
        审批编号,
        JSON.stringify({
          status: "cancelled",
          reviewRemark: "渠道商已归档，待处理账号审批自动关闭。",
          reviewedAt: new Date().toISOString(),
        }),
      ],
    );
    for (const 审批 of 待审账号审批.rows) {
      await client.query(
        `
        INSERT INTO ops.approval_events (
          approval_id, event_code, from_status_code, to_status_code, reason, extra_json
        )
        VALUES ($1::uuid, 'cancel', 'pending', 'cancelled', $2, $3::jsonb)
        `,
        [审批.id, "渠道商已归档，待处理账号审批自动关闭。", JSON.stringify({ actorName: "系统" })],
      );
    }
    return;
  }
  if (类型 === "customer") {
    await client.query(
      `
      UPDATE crm.customers
      SET deleted_at = now(), deleted_by_user_id = $2::uuid, delete_reason = $3,
          delete_approval_id = $4::uuid, updated_at = now(),
          extra_json = extra_json || $5::jsonb
      WHERE id = $1::uuid AND deleted_at IS NULL
      `,
      [
        目标.客户编号,
        操作人编号,
        删除原因,
        审批编号,
        JSON.stringify({ deletedAt: new Date().toISOString(), deleteReason: 删除原因 }),
      ],
    );
    const 报备结果 = await client.query<{ id: string }>(
      `
      UPDATE crm.registrations
      SET deleted_at = now(), deleted_by_user_id = $2::uuid, delete_reason = $3,
          delete_approval_id = $4::uuid, updated_at = now(),
          extra_json = extra_json || $5::jsonb
      WHERE customer_id = $1::uuid AND deleted_at IS NULL
      RETURNING id::text AS id
      `,
      [
        目标.客户编号,
        操作人编号,
        删除原因,
        审批编号,
        JSON.stringify({ deletedAt: new Date().toISOString(), deleteReason: 删除原因 }),
      ],
    );
    const 报备编号列表 = 报备结果.rows.map((row) => row.id);
    if (报备编号列表.length) {
      const 待审报备 = await client.query<{ id: string }>(
        `
        UPDATE ops.approvals
        SET status_code = 'cancelled', updated_at = now(),
            extra_json = extra_json || $2::jsonb
        WHERE target_type = 'registration'
          AND target_id = ANY($1::uuid[])
          AND status_code = 'pending'
        RETURNING id::text AS id
        `,
        [
          报备编号列表,
          JSON.stringify({
            status: "cancelled",
            reviewRemark: "客户已归档，待处理报备审批自动关闭。",
            reviewedAt: new Date().toISOString(),
          }),
        ],
      );
      for (const 审批 of 待审报备.rows) {
        await client.query(
          `
          INSERT INTO ops.approval_events (
            approval_id, event_code, from_status_code, to_status_code, reason, extra_json
          )
          VALUES ($1::uuid, 'cancel', 'pending', 'cancelled', $2, $3::jsonb)
          `,
          [审批.id, "客户已归档，待处理报备审批自动关闭。", JSON.stringify({ actorName: "系统" })],
        );
      }
    }
    return;
  }
  const 表名 = 类型 === "opportunity" ? "crm.opportunities" : "crm.orders";
  await client.query(
    `
    UPDATE ${表名}
    SET deleted_at = now(), deleted_by_user_id = $2::uuid, delete_reason = $3,
        delete_approval_id = $4::uuid, updated_at = now(),
        extra_json = extra_json || $5::jsonb
    WHERE id = $1::uuid AND deleted_at IS NULL
    `,
    [
      目标.id,
      操作人编号,
      删除原因,
      审批编号,
      JSON.stringify({ deletedAt: new Date().toISOString(), deleteReason: 删除原因 }),
    ],
  );
}

async function 校验客户物理删除依赖(
  client: PoolClient,
  目标: 业务删除目标快照,
): Promise<{ 商机数: number; 报价数: number; 订单数: number; 合并数: number }> {
  const [商机, 报价, 订单, 合并客户, 迁移修复] = await Promise.all([
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.opportunities WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.quotes WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.orders WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.customers WHERE merged_to_customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM migration.region_price_adjust_profit_repairs
       WHERE quote_id IN (SELECT id FROM crm.quotes WHERE customer_id=$1::uuid)`,
      [目标.客户编号],
    ),
  ]);
  const 商机数 = Number(商机.rows[0]?.count || 0);
  const 报价数 = Number(报价.rows[0]?.count || 0);
  const 订单数 = Number(订单.rows[0]?.count || 0);
  const 合并数 = Number(合并客户.rows[0]?.count || 0);
  const 迁移修复数 = Number(迁移修复.rows[0]?.count || 0);
  if (合并数) {
    throw new 应用错误(
      "V3_CUSTOMER_PHYSICAL_DELETE_DEPENDENCY",
      `客户下存在${合并数} 个已合并客户，不能物理删除。`,
      409,
    );
  }
  if (迁移修复数) {
    throw new 应用错误(
      "V3_CUSTOMER_PHYSICAL_DELETE_MIGRATION",
      "客户报价存在迁移修复记录，不能自动物理删除；请先处理迁移修复记录。",
      409,
    );
  }
  return { 商机数, 报价数, 订单数, 合并数 };
}

async function 物理删除客户(
  client: PoolClient,
  目标: 业务删除目标快照,
): Promise<{ 商机数: number; 报价数: number; 报备数: number; 订单数: number }> {
  const [商机, 报价, 报备, 订单] = await Promise.all([
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.opportunities WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.quotes WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.registrations WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
    client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM crm.orders WHERE customer_id=$1::uuid",
      [目标.客户编号],
    ),
  ]);
  await client.query(
    `UPDATE crm.orders o
     SET customer_id=NULL,
         quote_id=NULL,
         extra_json=o.extra_json || jsonb_build_object(
           'detachedCustomerId',o.customer_id::text,
           'detachedCustomerName',c.customer_name,
           'customerName',COALESCE(o.extra_json->>'customerName',c.customer_name),
           'customer',COALESCE(o.extra_json->>'customer',c.customer_name),
           'detachedQuoteId',o.quote_id::text,
           'detachedAt',now()
         ),
         updated_at=now(),
         row_version=row_version+1
     FROM crm.customers c
     WHERE o.customer_id=$1::uuid AND c.id=o.customer_id`,
    [目标.客户编号],
  );
  await client.query("DELETE FROM crm.quotes WHERE customer_id=$1::uuid", [目标.客户编号]);
  await client.query("DELETE FROM crm.opportunities WHERE customer_id=$1::uuid", [目标.客户编号]);
  await client.query("DELETE FROM crm.registrations WHERE customer_id=$1::uuid", [目标.客户编号]);
  await client.query("DELETE FROM crm.customer_aliases WHERE customer_id=$1::uuid", [
    目标.客户编号,
  ]);
  const 结果 = await client.query("DELETE FROM crm.customers WHERE id=$1::uuid", [目标.客户编号]);
  if (结果.rowCount !== 1) {
    throw new 应用错误(
      "V3_CUSTOMER_PHYSICAL_DELETE_FAILED",
      "客户物理删除失败，请刷新后重试。",
      409,
    );
  }
  return {
    商机数: Number(商机.rows[0]?.count || 0),
    报价数: Number(报价.rows[0]?.count || 0),
    报备数: Number(报备.rows[0]?.count || 0),
    订单数: Number(订单.rows[0]?.count || 0),
  };
}

async function 取消客户关联待审事项(
  client: PoolClient,
  客户编号: string,
  原因: string,
): Promise<void> {
  await client.query(
    `UPDATE ops.approvals
     SET status_code='cancelled',updated_at=now(),
         extra_json=extra_json || $2::jsonb
     WHERE status_code='pending'
       AND (
         (target_type='registration' AND target_id IN (
           SELECT id FROM crm.registrations WHERE customer_id=$1::uuid
         ))
         OR (target_type='opportunity' AND target_id IN (
           SELECT id FROM crm.opportunities WHERE customer_id=$1::uuid
         ))
         OR (target_type='quote' AND target_id IN (
           SELECT id FROM crm.quotes WHERE customer_id=$1::uuid
         ))
       )`,
    [
      客户编号,
      JSON.stringify({
        status: "cancelled",
        reviewRemark: `客户已物理删除：${原因}`,
        reviewedAt: new Date().toISOString(),
      }),
    ],
  );
}

async function 取消其他待处理删除审批(
  client: PoolClient,
  类型: 业务删除目标类型,
  目标编号: string,
  当前审批编号: string | null,
  用户: 业务用户上下文,
  原因: string,
): Promise<void> {
  const result = await client.query<{ id: string }>(
    `
    UPDATE ops.approvals
    SET status_code = 'cancelled', updated_at = now(),
        extra_json = extra_json || $4::jsonb
    WHERE approval_type_code = 'business_deletion'
      AND target_type = $1
      AND target_id = $2::uuid
      AND status_code = 'pending'
      AND ($3::uuid IS NULL OR id <> $3::uuid)
    RETURNING id::text AS id
    `,
    [
      类型,
      目标编号,
      当前审批编号,
      JSON.stringify({
        status: "cancelled",
        reviewRemark: 原因,
        reviewedByName: 用户.displayName || 用户.username,
        reviewedAt: new Date().toISOString(),
      }),
    ],
  );
  for (const 审批 of result.rows) {
    await client.query(
      `
      INSERT INTO ops.approval_events (
        approval_id, event_code, from_status_code, to_status_code, reason, extra_json
      )
      VALUES ($1::uuid, 'cancel', 'pending', 'cancelled', $2, $3::jsonb)
      `,
      [审批.id, 原因, JSON.stringify({ actorName: 用户.displayName || 用户.username })],
    );
  }
}

async function 写入业务删除待审批通知(
  client: PoolClient,
  类型: 业务删除目标类型,
  目标: 业务删除目标快照,
  审批编号: string,
  删除原因: string,
): Promise<void> {
  const 类型名称 = 业务删除类型名称(类型);
  await client.query(
    `
    INSERT INTO ops.notifications (recipient_user_id, title, content, status_code, extra_json)
    SELECT DISTINCT 用户.id, $1, $2, 'unread', $3::jsonb
    FROM iam.users 用户
    JOIN iam.user_roles 用户角色 ON 用户角色.user_id = 用户.id
    JOIN iam.roles 角色 ON 角色.id = 用户角色.role_id
      AND 角色.status_code = 'active' AND 角色.role_code = 'superadmin'
    WHERE 用户.status_code = 'active'
    `,
    [
      `待审批：删除${类型名称}`,
      `区域管理员申请删除${类型名称}「${目标.名称}」，原因：${删除原因}。请进入审核中心处理。`,
      JSON.stringify({
        approvalId: 审批编号,
        targetType: 类型,
        targetId: 目标.id,
        targetNo: 目标.业务编号,
        deleteReason: 删除原因,
      }),
    ],
  );
}

async function 写入业务删除结果通知(
  client: PoolClient,
  审批编号: string,
  类型: 业务删除目标类型,
  目标: 业务删除目标快照,
  状态: "approved" | "rejected",
  原因: string,
): Promise<void> {
  const 结果 = await client.query<{ applicant_user_id: string | null }>(
    `SELECT applicant_user_id::text AS applicant_user_id FROM ops.approvals WHERE id = $1::uuid`,
    [审批编号],
  );
  const 申请人 = 结果.rows[0]?.applicant_user_id;
  if (!申请人) return;
  const 类型名称 = 业务删除类型名称(类型);
  await client.query(
    `
    INSERT INTO ops.notifications (recipient_user_id, title, content, status_code, extra_json)
    VALUES ($1::uuid, $2, $3, 'unread', $4::jsonb)
    `,
    [
      申请人,
      状态 === "approved" ? `删除审批已通过：${类型名称}` : `删除审批已驳回：${类型名称}`,
      状态 === "approved"
        ? `${类型名称}「${目标.名称}」已归档。审批意见：${原因 || "审核通过"}。`
        : `删除${类型名称}「${目标.名称}」的申请已驳回。驳回原因：${原因}。`,
      JSON.stringify({ approvalId: 审批编号, targetType: 类型, targetId: 目标.id, status: 状态 }),
    ],
  );
}

async function 写入审计日志(
  db: 数据库执行器,
  输入: {
    用户: 当前业务用户 | null;
    模块: string;
    动作: string;
    对象类型: string;
    对象编号: string;
    对象名称: string;
    结果: string;
    说明: string;
    操作者编号?: string | undefined;
    变更前?: unknown;
    变更后?: unknown;
    附加?: Record<string, unknown>;
  },
): Promise<void> {
  await db.query(
    `
    INSERT INTO audit.audit_logs (
      created_at, request_id, actor_user_id, actor_username, actor_name, actor_role,
      module_code, action_code, target_type, target_id, target_name,
      result_code, message, before_json, after_json, extra_json
    )
    VALUES (now(), $1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15::jsonb)
    `,
    [
      输入.用户?.requestId || "stage9.13-" + crypto.randomBytes(8).toString("hex"),
      输入.操作者编号 || null,
      输入.用户?.username || "system",
      输入.用户?.displayName || "系统",
      输入.用户?.roleName || "system",
      输入.模块,
      输入.动作,
      输入.对象类型,
      输入.对象编号,
      输入.对象名称,
      输入.结果,
      输入.说明,
      JSON.stringify(输入.变更前 || {}),
      JSON.stringify(输入.变更后 || {}),
      JSON.stringify({ source: "stage9.13", ...(输入.附加 || {}) }),
    ],
  );
}

function 解析JSON数组(value: unknown, fallback: string[] = []): string[] {
  if (Array.isArray(value)) return value.map((项) => String(项)).filter(Boolean);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) return parsed.map((项) => String(项)).filter(Boolean);
    } catch {
      return value
        .split(",")
        .map((项) => 项.trim())
        .filter(Boolean);
    }
  }
  return fallback;
}

function 读取记录数组(
  来源: Record<string, unknown>,
  keys: string[],
  fallback: string[] = [],
): string[] {
  for (const key of keys) {
    const value = 来源[key];
    const list = 解析JSON数组(value);
    if (list.length) return list;
  }
  return fallback;
}

function 读取对象文本(来源: Record<string, unknown>, key: string): string {
  const value = 来源[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function 读取对象布尔(来源: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = 来源[key];
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true";
  return fallback;
}

function 构建正式报价单数据(
  记录: 阶段9记录,
  选项: { 隐藏明细价格?: boolean } = {},
): 正式报价单数据 {
  const 原始 = 记录.原始数据 || {};
  const 隐藏价格 = 解析报价类型(原始.quoteTypeCode) === "standard" || 原始.priceVisible === false;
  const 工作量快照 = 是对象(原始.workloadSnapshot) ? 原始.workloadSnapshot : {};
  const 原始明细 = Array.isArray(原始.items)
    ? 原始.items
    : Array.isArray(工作量快照.items)
      ? 工作量快照.items
      : [];
  const 明细: 正式报价单明细[] = 原始明细.flatMap((项目) => {
    if (!是对象(项目)) return [];
    const 名称 = 读取对象文本(项目, "name") || 读取对象文本(项目, "itemName");
    if (!名称) return [];
    const 数量 = 读取对象文本(项目, "quantity") || 读取对象文本(项目, "qty") || "1";
    const 单价 = 读取对象文本(项目, "unitPrice") || 读取对象文本(项目, "price") || "0";
    const 金额 =
      读取对象文本(项目, "lineAmount") ||
      读取对象文本(项目, "subtotal") ||
      读取对象文本(项目, "amount") ||
      "0";
    const 类型 = 读取对象文本(项目, "type");
    const productRefType = 读取对象文本(项目, "productRefType");
    const 数量标签 = 读取对象文本(项目, "quantityLabel") || 读取对象文本(项目, "qtyLabel");
    return [
      {
        名称,
        数量,
        单价,
        金额,
        ...(类型 === "软件产品" || 类型 === "硬件设备" || 类型 === "服务项" ? { 类型 } : {}),
        ...(productRefType === "hardware" ? { 类型: "硬件设备" as const } : {}),
        ...(数量标签 ? { 数量标签 } : {}),
      },
    ];
  });
  const 端点数量 =
    读取对象文本(原始, "endpoints") ||
    读取对象文本(工作量快照, "endpoints") ||
    String(
      Math.max(
        ...明细.filter((项) => 项.类型 === "软件产品").map((项) => Number(项.数量) || 0),
        0,
      ) || "",
    );
  const 报价单: 正式报价单数据 = {
    报价编号: 记录.编号,
    合同对方: 记录.渠道名称,
    最终用户: 记录.客户名称,
    所属区域: 记录.区域,
    明细,
    合计金额: 隐藏价格 ? "—" : String(记录.金额),
    生成时间: 记录.创建时间,
    ...(端点数量 ? { 端点数量 } : {}),
    ...(读取对象文本(原始, "projectName") || 读取对象文本(原始, "project")
      ? { 项目名称: 读取对象文本(原始, "projectName") || 读取对象文本(原始, "project") }
      : {}),
    ...(读取对象文本(原始, "validDays") ? { 有效期: 读取对象文本(原始, "validDays") } : {}),
    报价状态: 记录.状态名称,
    ...(隐藏价格 ? { 隐藏价格: true } : {}),
    ...(选项.隐藏明细价格 ? { 隐藏明细价格: true } : {}),
    ...(读取对象文本(原始, "workloadSummary") || 读取对象文本(工作量快照, "workloadSummary")
      ? {
          工作量说明:
            读取对象文本(原始, "workloadSummary") || 读取对象文本(工作量快照, "workloadSummary"),
        }
      : {}),
    ...(读取对象文本(原始, "standardPersonDays") || 读取对象文本(工作量快照, "workloadDays")
      ? {
          标准人天:
            读取对象文本(原始, "standardPersonDays") || 读取对象文本(工作量快照, "workloadDays"),
        }
      : {}),
  };
  return 报价单;
}

function 安全文件名(值: string): string {
  return (值 || "quote").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) || "quote";
}

function 是对象(值: unknown): 值 is Record<string, unknown> {
  return Boolean(值) && typeof 值 === "object" && !Array.isArray(值);
}

function 读取可空数字(
  来源: Record<string, unknown>,
  keys: string[],
  fallback: number | null,
): number | null {
  for (const key of keys) {
    const value = 来源[key];
    if (value === null || value === "") return null;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return fallback;
}

function 安全比较文本(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function 创建响应哈希(响应: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(响应), "utf8").digest("hex");
}

function 去重文本(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function 构建渠道商数据范围条件(用户: 业务用户上下文, 参数: unknown[]): string {
  if (是否全量数据范围(用户)) return "true";
  if (
    用户.roleCode === "partner_admin" ||
    用户.roleCode === "staff" ||
    用户.dataScopeCode === "partner" ||
    用户.dataScopeCode === "self"
  ) {
    if (!用户.partnerIds.length) return "false";
    参数.push(用户.partnerIds);
    const 本渠道参数 = 参数.length;
    return `(
      p.id = ANY($${本渠道参数}::uuid[])
      OR EXISTS (
        SELECT 1
        FROM channel.partner_relations scope_relation
        WHERE scope_relation.relation_code = 'primary_secondary'
          AND scope_relation.ended_at IS NULL
          AND (
            (
              scope_relation.parent_partner_id = ANY($${本渠道参数}::uuid[])
              AND scope_relation.child_partner_id = p.id
            )
            OR (
              scope_relation.child_partner_id = ANY($${本渠道参数}::uuid[])
              AND scope_relation.parent_partner_id = p.id
            )
          )
      )
    )`;
  }
  if (用户.roleCode === "region_manager" || 用户.dataScopeCode === "region") {
    if (用户.regionId) {
      参数.push(用户.regionId);
      const 区域编号参数 = 参数.length;
      if (用户.regionName) {
        参数.push(用户.regionName);
        return `(p.region_id = $${区域编号参数}::uuid OR p.extra_json->>'region' = $${参数.length})`;
      }
      return `p.region_id = $${区域编号参数}::uuid`;
    }
    if (用户.regionName) {
      参数.push("%" + 用户.regionName + "%");
      return `p.extra_json->>'region' ILIKE $${参数.length}`;
    }
    return "false";
  }
  if (用户.roleCode === "admin") return "true";
  return "false";
}

function 构建账号数据范围条件(用户: 业务用户上下文, 参数: unknown[]): string {
  if (是否全量数据范围(用户)) return "true";
  if (用户.roleCode === "partner_admin" || 用户.dataScopeCode === "partner") {
    if (!用户.partnerIds.length) return "false";
    参数.push(用户.partnerIds);
    return `EXISTS (
      SELECT 1
      FROM channel.partner_members pm_scope
      WHERE pm_scope.user_id = u.id
        AND pm_scope.partner_id = ANY($${参数.length}::uuid[])
        AND pm_scope.status_code = 'active'
        AND pm_scope.archived_at IS NULL
    )`;
  }
  if (用户.roleCode === "staff" || 用户.dataScopeCode === "self") {
    参数.push(用户.userId);
    return `u.id = $${参数.length}::uuid`;
  }
  if (用户.roleCode === "region_manager" || 用户.dataScopeCode === "region") {
    if (用户.regionId) {
      参数.push(用户.regionId);
      return `u.region_id = $${参数.length}::uuid`;
    }
    if (用户.regionName) {
      参数.push("%" + 用户.regionName + "%");
      return `u.extra_json->>'region' ILIKE $${参数.length}`;
    }
    return "false";
  }
  if (用户.roleCode === "admin") return "true";
  return "false";
}

function 是否全量数据范围(用户: 业务用户上下文): boolean {
  return 用户.roleCode === "superadmin" || 用户.dataScopeCode === "all";
}

function 读取兼容用户过滤值(
  模块: 阶段9模块,
  查询: 阶段9查询参数,
  用户: 业务用户上下文 | null,
): string {
  if (!支持负责人兼容过滤(模块)) return "";
  if (!用户) return 查询.userId || 查询.operatorId || "";
  if (用户.roleCode === "staff" || 用户.dataScopeCode === "self") {
    return 查询.userId || 查询.operatorId || "";
  }
  return "";
}

function 支持负责人兼容过滤(模块: 阶段9模块): boolean {
  return ["registrations", "opportunities", "quotes", "orders"].includes(模块);
}

function 推断数据范围(roleCode: string): string {
  if (roleCode === "superadmin" || roleCode === "admin") return "all";
  if (roleCode === "region_manager") return "region";
  if (roleCode === "partner_admin") return "partner";
  return "self";
}

function 转角色显示名称(roleCode: string): string {
  const 映射: Record<string, string> = {
    superadmin: "超级管理员",
    admin: "管理员",
    region_manager: "区域管理员",
    partner_admin: "渠道管理员",
    staff: "渠道用户",
  };
  return 映射[roleCode] || "渠道用户";
}

function 数据范围表别名(模块: 阶段9模块): string {
  if (模块 === "registrations") return "r";
  if (模块 === "opportunities") return "o";
  if (模块 === "quotes") return "q";
  if (模块 === "orders") return "o";
  return "";
}

function 构建资源绑定范围条件(
  模块: 阶段9模块,
  用户: 业务用户上下文,
  参数: unknown[],
): string | null {
  const resourceCode = 资源绑定代码(模块);
  const alias = 数据范围表别名(模块);
  if (!resourceCode || !alias) return null;
  const bindings = 用户.scopeBindings.filter((binding) => binding.resourceCode === resourceCode);
  if (!bindings.length) return null;
  if (bindings.some((binding) => binding.scopeType === "all")) return "true";

  const conditions = bindings.flatMap((binding) =>
    构建单项绑定条件(模块, alias, binding, 用户, 参数),
  );
  return conditions.length ? `(${conditions.join(" OR ")})` : "false";
}

function 构建单项绑定条件(
  模块: 阶段9模块,
  alias: string,
  binding: 资源数据范围绑定,
  用户: 业务用户上下文,
  参数: unknown[],
): string[] {
  if (binding.scopeType === "self") {
    参数.push(用户.userId);
    return [`${alias}.owner_user_id = $${参数.length}::uuid`];
  }
  if (binding.scopeType === "partner") {
    if (!binding.scopeRefId) return [];
    参数.push([binding.scopeRefId]);
    return [`${alias}.partner_id = ANY($${参数.length}::uuid[])`];
  }
  if (binding.scopeType === "region") {
    if (!binding.scopeRefId) return [];
    if (模块 === "quotes" || 模块 === "orders") {
      参数.push([binding.scopeRefId]);
      return [
        `EXISTS (
          SELECT 1 FROM channel.partners p_scope
          WHERE p_scope.id = ${alias}.partner_id
            AND p_scope.region_id = ANY($${参数.length}::uuid[])
        )`,
      ];
    }
    参数.push([binding.scopeRefId]);
    return [`${alias}.region_id = ANY($${参数.length}::uuid[])`];
  }
  if (binding.scopeType === "org_subtree") {
    if (!binding.scopeRefId) return [];
    参数.push([binding.scopeRefId]);
    return [
      `${alias}.owner_user_id IN (
        SELECT assignment.user_id
        FROM org.staff_assignments assignment
        WHERE assignment.org_unit_id = ANY($${参数.length}::uuid[])
          AND (assignment.expired_at IS NULL OR assignment.expired_at > now())
      )`,
    ];
  }
  return [];
}

function 资源绑定代码(模块: 阶段9模块): string {
  if (模块 === "registrations") return "registration";
  if (模块 === "opportunities") return "opportunity";
  if (模块 === "quotes") return "quote";
  if (模块 === "orders") return "order";
  return "";
}

function 构建渠道区域关联条件(模块: 阶段9模块, 用户: 业务用户上下文, 参数: unknown[]): string {
  const alias = 模块 === "quotes" ? "q" : "o";
  if (用户.regionId) {
    参数.push(用户.regionId);
    return `EXISTS (
      SELECT 1
      FROM channel.partners p_scope
      WHERE p_scope.id = ${alias}.partner_id
        AND p_scope.region_id = $${参数.length}::uuid
    )`;
  }
  if (用户.regionName) {
    参数.push("%" + 用户.regionName + "%");
    return `EXISTS (
      SELECT 1
      FROM channel.partners p_scope
      LEFT JOIN org.regions reg_scope ON reg_scope.id = p_scope.region_id
      WHERE p_scope.id = ${alias}.partner_id
        AND (
          reg_scope.region_name ILIKE $${参数.length}
          OR p_scope.extra_json->>'region' ILIKE $${参数.length}
          OR ${alias}.extra_json->>'region' ILIKE $${参数.length}
        )
    )`;
  }
  return "false";
}

function 构建审核数据范围条件(用户: 业务用户上下文, 参数: unknown[]): string {
  if (用户.roleCode === "superadmin" || 用户.roleCode === "admin" || 用户.dataScopeCode === "all") {
    return "true";
  }

  if (用户.roleCode === "region_manager" || 用户.dataScopeCode === "region") {
    // 区管只看到本区域审批；订单待办进一步按指定区管定向。
    // 一级确认前由渠道处理，超管确认由超管处理；存量订单未指定区管时沿用同区域兜底。
    参数.push(用户.userId);
    const 指定区管参数 = 参数.length;
    const 构建订单阶段条件 = (区域条件: string) => `(
      "原始数据"->>'targetType' NOT IN ('order', 'order_revision')
      OR COALESCE("原始数据"->>'orderStatus', '') NOT IN (
        'pending_primary_confirm', 'primary_confirmed', 'region_pending', 'pending_superadmin_confirm'
      )
      OR (
        COALESCE("原始数据"->>'orderStatus', '') IN ('primary_confirmed', 'region_pending')
        AND (
          "原始数据"->>'assigneeUserId' = $${指定区管参数}
          OR (
            COALESCE("原始数据"->>'assigneeUserId', '') = ''
            AND ${区域条件}
          )
        )
      )
    )`;
    const 定向商机审批条件 = `(
      COALESCE("原始数据"->>'approvalTypeCode', '') <> 'opportunity_creation'
      OR COALESCE("原始数据"->>'assigneeUserId', '') IN ('', $${指定区管参数})
    )`;
    if (用户.regionId) {
      参数.push(用户.regionId);
      const 区域条件 = `"原始数据"->>'regionId' = $${参数.length}`;
      return `${区域条件} AND ${构建订单阶段条件(区域条件)} AND ${定向商机审批条件}`;
    }
    if (用户.regionName) {
      参数.push("%" + 用户.regionName + "%");
      const 区域条件 = `("区域" ILIKE $${参数.length} OR "原始数据"->>'region' ILIKE $${参数.length})`;
      return `${区域条件} AND ${构建订单阶段条件(区域条件)} AND ${定向商机审批条件}`;
    }
    return "false";
  }

  if (用户.roleCode === "partner_admin" || 用户.dataScopeCode === "partner") {
    const 条件: string[] = [];
    if (用户.partnerIds.length) {
      参数.push(用户.partnerIds);
      条件.push(`"原始数据"->>'partnerUuid' = ANY($${参数.length}::text[])`);
    }
    if (用户.partnerExternalIds.length) {
      参数.push(用户.partnerExternalIds);
      条件.push(
        `("原始数据"->>'partnerId' = ANY($${参数.length}::text[]) OR "原始数据"->>'assignedPartnerId' = ANY($${参数.length}::text[]))`,
      );
    }
    return 条件.length ? `(${条件.join(" OR ")})` : "false";
  }

  if (用户.roleCode === "staff" || 用户.dataScopeCode === "self") {
    参数.push(用户.userId);
    const 用户编号参数 = 参数.length;
    参数.push([用户.externalUserId, 用户.username].filter(Boolean));
    const 外部编号参数 = 参数.length;
    return `(
      "原始数据"->>'ownerUserUuid' = $${用户编号参数}
      OR "原始数据"->>'assignedStaffId' = ANY($${外部编号参数}::text[])
      OR "原始数据"->>'assignedStaffUserId' = ANY($${外部编号参数}::text[])
    )`;
  }

  return "false";
}

function 是否内存硬件产品(项: 阶段9记录): boolean {
  return /硬件|hardware/i.test(`${项.类型} ${项.负责人} ${项.标题}`);
}

function 报备查询SQL(where: string): string {
  return `
    SELECT
      r.id::text AS "id",
      COALESCE(r.registration_no, r.v2_source_id, r.id::text) AS "编号",
      '客户报备' AS "类型",
      COALESCE(c.customer_name, r.extra_json->>'customer') AS "标题",
      COALESCE(c.customer_name, r.extra_json->>'customer') AS "客户名称",
      COALESCE(p.partner_name, r.extra_json->>'partnerName') AS "渠道名称",
      COALESCE(u.display_name, r.extra_json->>'assignedStaffName', r.extra_json->>'createdByName') AS "负责人",
      COALESCE(reg.region_name, r.extra_json->>'region') AS "区域",
      r.status_code AS "状态",
      CASE r.status_code
        WHEN 'pending' THEN '待审核'
        WHEN 'approved' THEN '已通过'
        WHEN 'rejected' THEN '已驳回'
        WHEN 'converted' THEN '已转商机'
        WHEN 'cancelled' THEN '已取消'
        ELSE '草稿'
      END AS "状态名称",
      0::numeric AS "金额",
      r.created_at AS "创建时间",
      r.updated_at AS "更新时间",
      COALESCE(NULLIF(r.extra_json->>'approvedBy', ''), NULLIF(r.extra_json->>'reviewedByName', ''), '') AS "审批人",
      COALESCE(NULLIF(r.extra_json->>'approvedAt', ''), NULLIF(r.extra_json->>'reviewedAt', ''), '') AS "审批时间",
      r.extra_json || jsonb_build_object(
        'creditCode', COALESCE(NULLIF(c.credit_code, ''), r.extra_json->>'creditCode', r.extra_json->>'统一社会信用代码', ''),
        'partnerUuid', COALESCE(r.partner_id::text, ''),
        'partnerId', COALESCE(p.v2_source_id, p.partner_code, r.partner_id::text, r.extra_json->>'partnerId', ''),
        'assignedPartnerId', COALESCE(p.v2_source_id, p.partner_code, r.partner_id::text, r.extra_json->>'assignedPartnerId', ''),
        'partnerName', COALESCE(p.partner_name, r.extra_json->>'partnerName', ''),
        'assignedPartnerName', COALESCE(p.partner_name, r.extra_json->>'assignedPartnerName', ''),
        'ownerUserUuid', COALESCE(r.owner_user_id::text, ''),
        'assignedStaffId', COALESCE(u.v2_source_id, u.username::text, r.owner_user_id::text, r.extra_json->>'assignedStaffId', ''),
        'assignedStaffUserId', COALESCE(u.v2_source_id, u.username::text, r.owner_user_id::text, r.extra_json->>'assignedStaffUserId', ''),
        'assignedStaffName', COALESCE(u.display_name, r.extra_json->>'assignedStaffName', ''),
        'regionId', COALESCE(r.region_id::text, ''),
        'region', COALESCE(reg.region_name, r.extra_json->>'region', ''),
        'approvedBy', COALESCE(NULLIF(r.extra_json->>'approvedBy', ''), NULLIF(r.extra_json->>'reviewedByName', ''), ''),
        'approvedAt', COALESCE(NULLIF(r.extra_json->>'approvedAt', ''), NULLIF(r.extra_json->>'reviewedAt', ''), ''),
        'reviewedByName', COALESCE(NULLIF(r.extra_json->>'reviewedByName', ''), NULLIF(r.extra_json->>'approvedBy', ''), ''),
        'reviewedAt', COALESCE(NULLIF(r.extra_json->>'reviewedAt', ''), NULLIF(r.extra_json->>'approvedAt', ''), ''),
        'customerUuid', COALESCE(r.customer_id::text, ''),
        'internalCrmSync', jsonb_build_object(
          'statusCode', COALESCE(internal_sync.status_code, 'not_synced'),
          'statusName', CASE COALESCE(internal_sync.status_code, 'not_synced')
            WHEN 'pending' THEN '排队中'
            WHEN 'processing' THEN '同步中'
            WHEN 'succeeded' THEN '已送达'
            WHEN 'failed' THEN '同步失败'
            WHEN 'manual' THEN '待人工处理'
            ELSE '未同步'
          END,
          'externalId', COALESCE(internal_sync.external_id, ''),
          'externalNo', COALESCE(internal_sync.external_no, ''),
          'externalState', COALESCE(internal_sync.external_state, ''),
          'lastError', COALESCE(internal_sync.last_error, ''),
          'lastAttemptAt', internal_sync.last_attempt_at,
          'succeededAt', internal_sync.succeeded_at,
          'nextRetryAt', internal_sync.next_retry_at,
          'attemptCount', COALESCE(internal_sync.attempt_count, 0),
          'defaults', COALESCE(internal_sync.defaults_json, '{}'::jsonb)
        ),
        -- 当前状态只保留最后结论；驳回后重新提交时，历史意见必须从审批事件表完整带回。
        'approvalHistory', COALESCE(report_approval_history.events, '[]'::jsonb)
      ) AS "原始数据"
    FROM crm.registrations r
    JOIN crm.customers c ON c.id = r.customer_id
    LEFT JOIN channel.partners p ON p.id = r.partner_id
    LEFT JOIN iam.users u ON u.id = r.owner_user_id
    LEFT JOIN org.regions reg ON reg.id = r.region_id
    LEFT JOIN integration.internal_crm_sync_records internal_sync
      ON internal_sync.entity_type = 'customer'
     AND internal_sync.source_id = r.customer_id
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'eventCode', e.event_code,
            'fromStatus', COALESCE(e.from_status_code, ''),
            'toStatus', COALESCE(e.to_status_code, ''),
            'reason', COALESCE(e.reason, ''),
            'actorName', COALESCE(actor.display_name, e.extra_json->>'actorName', '系统'),
            'approvalStage', COALESCE(e.extra_json->>'approvalStage', ''),
            'createdAt', e.event_at
          )
          ORDER BY e.event_at ASC, e.id ASC
        ),
        '[]'::jsonb
      ) AS events
      FROM ops.approvals approval
      JOIN ops.approval_events e ON e.approval_id = approval.id
      LEFT JOIN iam.users actor ON actor.id = e.actor_user_id
      WHERE approval.target_type = 'registration'
        AND approval.target_id = r.id
    ) report_approval_history ON true
    WHERE ${where}
      AND r.deleted_at IS NULL
      AND c.deleted_at IS NULL
  `;
}

function 商机查询SQL(where: string, 返回商机联动 = false): string {
  return `
    SELECT
      o.id::text AS "id",
      COALESCE(o.opportunity_no, o.v2_source_id, o.id::text) AS "编号",
      '商机' AS "类型",
      COALESCE(o.extra_json->>'name', c.customer_name || '商机') AS "标题",
      COALESCE(c.customer_name, o.extra_json->>'customer') AS "客户名称",
      COALESCE(p.partner_name, o.extra_json->>'partnerName') AS "渠道名称",
      COALESCE(u.display_name, o.extra_json->>'assignedStaffName', o.extra_json->>'createdByName') AS "负责人",
      COALESCE(reg.region_name, o.extra_json->>'region') AS "区域",
      o.status_code AS "状态",
      CASE o.status_code
        WHEN 'won' THEN '已赢单'
        WHEN 'lost' THEN '已丢单'
        WHEN 'cancelled' THEN '已取消'
        ELSE COALESCE(o.raw_stage_name, o.stage_code, '推进中')
      END AS "状态名称",
      COALESCE(o.expected_amount, 0) AS "金额",
      o.created_at AS "创建时间",
      o.updated_at AS "更新时间",
       ''::text AS "审批人",
      ''::text AS "审批时间",
      ${返回商机联动 ? `o.v2_source_id AS "历史来源编号",` : ""}
      ${
        返回商机联动
          ? `jsonb_build_object(
        'customerId', COALESCE(c.id::text, ''),
        'contact', COALESCE(NULLIF(c.extra_json->>'contact', ''), NULLIF(c.extra_json->>'联系人', ''), ''),
        'contactPosition', COALESCE(NULLIF(c.extra_json->>'position', ''), NULLIF(c.extra_json->>'职务', ''), NULLIF(c.extra_json->>'contactTitle', ''), ''),
        'contactPhone', COALESCE(NULLIF(c.extra_json->>'phone', ''), NULLIF(c.extra_json->>'联系电话', ''), ''),
        'contactEmail', COALESCE(NULLIF(c.extra_json->>'email', ''), NULLIF(c.extra_json->>'邮箱', ''), NULLIF(c.extra_json->>'联系邮箱', ''), ''),
        'registeredAddress', COALESCE(NULLIF(c.extra_json->>'address', ''), NULLIF(c.extra_json->>'注册地址', ''), ''),
        'stageCode', COALESCE(o.stage_code, ''),
        'stageName', COALESCE(o.raw_stage_name, ''),
        'followupCount', COALESCE(followup_history.total_count, 0),
        'latestFollowupAt', COALESCE(to_char(
          followup_history.latest_followup_at AT TIME ZONE 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
        ), '')
      ) AS "开放商机扩展",`
          : ""
      }
      o.extra_json || jsonb_build_object(
        'stage', COALESCE(o.stage_code, ''),
        'stageCode', COALESCE(o.stage_code, ''),
        'stageName', COALESCE(o.raw_stage_name, ''),
        'rawStageName', COALESCE(o.raw_stage_name, ''),
        'status', COALESCE(o.status_code, ''),
        'partnerUuid', COALESCE(o.partner_id::text, ''),
        'partnerId', COALESCE(p.v2_source_id, p.partner_code, o.partner_id::text, o.extra_json->>'partnerId', ''),
        'assignedPartnerId', COALESCE(p.v2_source_id, p.partner_code, o.partner_id::text, o.extra_json->>'assignedPartnerId', ''),
        'partnerName', COALESCE(p.partner_name, o.extra_json->>'partnerName', ''),
        'assignedPartnerName', COALESCE(p.partner_name, o.extra_json->>'assignedPartnerName', ''),
        'primaryPartnerId', COALESCE(o.primary_partner_id::text, ''),
        'primaryPartnerName', COALESCE(primary_partner.partner_name, ''),
        'secondaryPartnerId', CASE
          WHEN COALESCE(p.partner_level_code, '') = 'secondary' THEN COALESCE(o.partner_id::text, '')
          ELSE ''
        END,
        'secondaryPartnerName', CASE
          WHEN COALESCE(p.partner_level_code, '') = 'secondary' THEN COALESCE(p.partner_name, '')
          ELSE ''
        END,
        'assignedRegionManagerUserId', COALESCE(o.assigned_region_manager_user_id::text, ''),
        'assignedRegionManagerName', COALESCE(assigned_manager.display_name, ''),
        'ownerUserUuid', COALESCE(o.owner_user_id::text, ''),
        'assignedStaffId', COALESCE(u.v2_source_id, u.username::text, o.owner_user_id::text, o.extra_json->>'assignedStaffId', ''),
        'assignedStaffUserId', COALESCE(u.v2_source_id, u.username::text, o.owner_user_id::text, o.extra_json->>'assignedStaffUserId', ''),
        'assignedStaffName', COALESCE(u.display_name, o.extra_json->>'assignedStaffName', ''),
        'customerUuid', COALESCE(o.customer_id::text, ''),
        'businessTypeCode', COALESCE(o.business_type_code, 'product'),
        'businessTypeName', CASE WHEN o.business_type_code = 'maintenance' THEN '维保' ELSE '产品' END,
        'regionId', COALESCE(o.region_id::text, ''),
        'region', COALESCE(reg.region_name, o.extra_json->>'region', ''),
        'registrationUuid', COALESCE(report.id::text, ''),
        'registrationNo', COALESCE(report.registration_no, report.v2_source_id, report.id::text, ''),
        'sourceLeadId', COALESCE(source_lead.id::text, NULLIF(report.extra_json->>'leadId', ''), ''),
        'sourceLeadNo', COALESCE(source_lead.lead_no, NULLIF(report.extra_json->>'leadNo', ''), ''),
        'sourceLeadName', COALESCE(source_lead.lead_name, NULLIF(report.extra_json->>'leadName', ''), ''),
        'sourceLeadTypeCode', COALESCE(source_lead.lead_type_code, NULLIF(report.extra_json->>'leadTypeCode', ''), ''),
        'sourceLeadTypeName', CASE source_lead.lead_type_code
          WHEN 'ordinary_sales' THEN '普通销售线索'
          WHEN 'tender' THEN '招投标线索'
          WHEN 'security_ransomware' THEN '勒索事件'
          WHEN 'security_data_leak' THEN '泄密事件'
          WHEN 'security_other' THEN '其他安全事件'
          ELSE COALESCE(source_lead.lead_type_code, '')
        END,
        'quoteUuid', COALESCE(linked_quote.id::text, ''),
        'quoteNo', COALESCE(linked_quote.quote_no, linked_quote.v2_source_id, linked_quote.id::text, ''),
        'linkedProductOrderIds', COALESCE(linked_product_orders.order_ids, '[]'::jsonb),
        'linkedProductOrders', COALESCE(linked_product_orders.orders, '[]'::jsonb),
        'followups', COALESCE(followup_history.followups, '[]'::jsonb),
        'followupCount', jsonb_array_length(COALESCE(followup_history.followups, '[]'::jsonb)),
        'approvalStatus', COALESCE(o.approval_status_code, 'approved'),
        'approvalStatusName', CASE COALESCE(o.approval_status_code, 'approved')
          WHEN 'pending' THEN '待区管审批'
          WHEN 'approved' THEN '已通过'
          WHEN 'rejected' THEN '已驳回'
          WHEN 'cancelled' THEN '已取消'
          ELSE '已通过'
        END,
        'approvalId', COALESCE(o.approval_id::text, ''),
        'approvalSubmittedAt', o.approval_submitted_at,
        'approvalCompletedAt', o.approval_completed_at,
        'approvalApprovedByUserId', COALESCE(o.approval_approved_by_user_id::text, ''),
        'approvalRejectionReason', COALESCE(o.approval_rejection_reason, ''),
        'internalCrmSync', jsonb_build_object(
          'statusCode', COALESCE(internal_sync.status_code, 'not_synced'),
          'statusName', CASE COALESCE(internal_sync.status_code, 'not_synced')
            WHEN 'pending' THEN '排队中'
            WHEN 'processing' THEN '同步中'
            WHEN 'succeeded' THEN '已送达'
            WHEN 'failed' THEN '同步失败'
            WHEN 'manual' THEN '待人工处理'
            ELSE '未同步'
          END,
          'externalId', COALESCE(internal_sync.external_id, ''),
          'externalNo', COALESCE(internal_sync.external_no, ''),
          'externalState', COALESCE(internal_sync.external_state, ''),
          'lastError', COALESCE(internal_sync.last_error, ''),
          'lastAttemptAt', internal_sync.last_attempt_at,
          'succeededAt', internal_sync.succeeded_at,
          'nextRetryAt', internal_sync.next_retry_at,
          'attemptCount', COALESCE(internal_sync.attempt_count, 0),
          'defaults', COALESCE(internal_sync.defaults_json, '{}'::jsonb)
        )
      ) AS "原始数据"
    FROM crm.opportunities o
    LEFT JOIN crm.customers c ON c.id = o.customer_id
    LEFT JOIN channel.partners p ON p.id = o.partner_id
    LEFT JOIN channel.partners primary_partner ON primary_partner.id = o.primary_partner_id
    LEFT JOIN iam.users u ON u.id = o.owner_user_id
    LEFT JOIN iam.users assigned_manager ON assigned_manager.id = o.assigned_region_manager_user_id
    LEFT JOIN org.regions reg ON reg.id = o.region_id
    LEFT JOIN integration.internal_crm_sync_records internal_sync
      ON internal_sync.entity_type = 'opportunity'
     AND internal_sync.source_id = o.id
    LEFT JOIN crm.registrations report ON report.id = o.registration_id
    LEFT JOIN crm.leads source_lead ON source_lead.id = o.source_lead_id
    LEFT JOIN LATERAL (
      SELECT q.id, q.v2_source_id, q.quote_no
      FROM crm.quotes q
      WHERE q.opportunity_id = o.id
      ORDER BY q.created_at DESC, q.id DESC
      LIMIT 1
    ) linked_quote ON true
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(product_order.id::text ORDER BY relation.created_at, product_order.id) AS order_ids,
        jsonb_agg(
          jsonb_build_object(
            'id', product_order.id::text,
            'orderNo', COALESCE(product_order.order_no, product_order.v2_source_id, product_order.id::text),
            'statusCode', product_order.status_code,
            'total', product_order.total_amount
          ) ORDER BY relation.created_at, product_order.id
        ) AS orders
      FROM crm.maintenance_opportunity_product_orders relation
      JOIN crm.orders product_order ON product_order.id = relation.product_order_id
      WHERE relation.opportunity_id = o.id
    ) linked_product_orders ON true
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id', history.id,
            'content', history.content,
            'method', COALESCE(history.extra_json->>'method', ''),
            'stage', COALESCE(NULLIF(history.extra_json->>'stage', ''), history.stage_from_history, ''),
            'nextStep', COALESCE(history.extra_json->>'nextStep', ''),
            'attachments', COALESCE(history.extra_json->'attachments', '[]'::jsonb),
            'nextFollowAt', COALESCE(to_char(history.next_action_at, 'YYYY-MM-DD"T"HH24:MI:SS'), ''),
            'actorName', COALESCE(history.actor_name, history.extra_json->>'actorName', ''),
            'createdAt', COALESCE(to_char(history.followup_at, 'YYYY-MM-DD"T"HH24:MI:SS'), '')
          ) ORDER BY history.followup_at DESC, history.id DESC
        ) AS followups,
        COALESCE(MAX(history.total_count), 0) AS total_count,
        MAX(history.followup_at) AS latest_followup_at
      FROM (
        SELECT f.id::text AS id, f.followup_at, f.next_action_at, f.content, f.extra_json,
          COUNT(*) OVER ()::int AS total_count,
          COALESCE(actor.display_name, f.extra_json->>'actorName', '') AS actor_name,
          COALESCE(
            (
              SELECT COALESCE(NULLIF(stage_history.raw_stage_name, ''), stage_history.to_stage_code)
              FROM crm.opportunity_stage_history stage_history
              WHERE stage_history.opportunity_id = f.opportunity_id
                AND stage_history.changed_at <= f.followup_at
              ORDER BY stage_history.changed_at DESC, stage_history.id DESC
              LIMIT 1
            ),
            ''
          ) AS stage_from_history
        FROM crm.opportunity_followups f
        LEFT JOIN iam.users actor ON actor.id = f.actor_user_id
        WHERE f.opportunity_id = o.id
        ORDER BY f.followup_at DESC, f.id DESC
        LIMIT 100
      ) history
    ) followup_history ON true
    WHERE ${where}
      AND o.deleted_at IS NULL
  `;
}

function 报价查询SQL(where: string): string {
  return `
    SELECT
      q.id::text AS "id",
      COALESCE(q.quote_no, q.v2_source_id, q.id::text) AS "编号",
      '报价单' AS "类型",
      COALESCE(q.extra_json->>'customer', c.customer_name, q.quote_no, q.id::text) AS "标题",
      COALESCE(c.customer_name, q.extra_json->>'customer') AS "客户名称",
      COALESCE(p.partner_name, q.extra_json->>'partnerName') AS "渠道名称",
      COALESCE(u.display_name, q.extra_json->>'assignedStaffName', q.extra_json->>'createdByName') AS "负责人",
      COALESCE(reg.region_name, q.extra_json->>'region', p.extra_json->>'region', '') AS "区域",
      q.status_code AS "状态",
      CASE q.status_code
        WHEN 'draft' THEN '草稿'
        WHEN 'submitted' THEN '已提交'
        WHEN 'approved' THEN '已通过'
        WHEN 'rejected' THEN '已驳回'
        WHEN 'converted' THEN '已转订单'
        ELSE '已取消'
      END AS "状态名称",
      q.total_amount AS "金额",
      q.created_at AS "创建时间",
      q.updated_at AS "更新时间",
      ''::text AS "审批人",
      ''::text AS "审批时间",
      q.extra_json || jsonb_build_object(
        'partnerUuid', COALESCE(q.partner_id::text, ''),
        'partnerId', COALESCE(p.v2_source_id, p.partner_code, q.partner_id::text, q.extra_json->>'partnerId', ''),
        'assignedPartnerId', COALESCE(p.v2_source_id, p.partner_code, q.partner_id::text, q.extra_json->>'assignedPartnerId', ''),
        'partnerName', COALESCE(p.partner_name, q.extra_json->>'partnerName', ''),
        'assignedPartnerName', COALESCE(p.partner_name, q.extra_json->>'assignedPartnerName', ''),
        'partnerLevel', COALESCE(
          NULLIF(NULLIF(p.partner_level_code, 'none'), ''),
          NULLIF(q.extra_json->>'partnerLevel', ''),
          NULLIF(p.extra_json->>'partnerLevel', ''),
          NULLIF(p.extra_json->>'level', ''),
          ''
        ),
        'submittedPartnerLevel', COALESCE(
          NULLIF(q.extra_json->>'submittedPartnerLevel', ''),
          NULLIF(NULLIF(p.partner_level_code, 'none'), ''),
          NULLIF(q.extra_json->>'partnerLevel', ''),
          ''
        ),
        'ownerUserUuid', COALESCE(q.owner_user_id::text, ''),
        'assignedStaffId', COALESCE(u.v2_source_id, u.username::text, q.owner_user_id::text, q.extra_json->>'assignedStaffId', ''),
        'assignedStaffUserId', COALESCE(u.v2_source_id, u.username::text, q.owner_user_id::text, q.extra_json->>'assignedStaffUserId', ''),
        'assignedStaffName', COALESCE(u.display_name, q.extra_json->>'assignedStaffName', ''),
        'customerUuid', COALESCE(q.customer_id::text, ''),
        'businessTypeCode', COALESCE(q.business_type_code, 'product'),
        'businessTypeName', CASE WHEN q.business_type_code = 'maintenance' THEN '维保' ELSE '产品' END,
        'quoteTypeCode', COALESCE(q.quote_type_code, 'channel_distribution'),
        'quoteTypeName', CASE WHEN q.quote_type_code = 'standard' THEN '标准产品报价' ELSE '渠道分销产品报价' END,
        'regionId', COALESCE(q.region_id::text, p.region_id::text, ''),
        'region', COALESCE(reg.region_name, q.extra_json->>'region', p.extra_json->>'region', ''),
        'opportunityUuid', COALESCE(related_opportunity.id::text, ''),
        'opportunityNo', COALESCE(related_opportunity.opportunity_no, related_opportunity.v2_source_id, related_opportunity.id::text, ''),
        'registrationUuid', COALESCE(report.id::text, ''),
        'registrationNo', COALESCE(report.registration_no, report.v2_source_id, report.id::text, ''),
        'quoteNo', COALESCE(q.quote_no, q.v2_source_id, q.id::text, ''),
        'rowVersion', q.row_version,
        'linkedProductOrderIds', COALESCE(linked_product_orders.order_ids, '[]'::jsonb),
        'linkedProductOrders', COALESCE(linked_product_orders.orders, '[]'::jsonb),
        'items', COALESCE(quote_items.items, '[]'::jsonb),
        'hardwareItems', COALESCE(quote_hardware.items, '[]'::jsonb),
        'workloadSummary', COALESCE(q.extra_json->'workloadSnapshot'->>'workloadSummary', q.extra_json->>'workloadSummary', ''),
        'standardPersonDays', COALESCE(q.extra_json->'workloadSnapshot'->>'workloadDays', q.extra_json->>'standardPersonDays', '')
      ) AS "原始数据"
    FROM crm.quotes q
    LEFT JOIN crm.customers c ON c.id = q.customer_id
    LEFT JOIN channel.partners p ON p.id = q.partner_id
    LEFT JOIN iam.users u ON u.id = q.owner_user_id
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    LEFT JOIN crm.opportunities related_opportunity ON related_opportunity.id = q.opportunity_id
    LEFT JOIN crm.registrations report ON report.id = related_opportunity.registration_id
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(product_order.id::text ORDER BY relation.created_at, product_order.id) AS order_ids,
        jsonb_agg(
          jsonb_build_object(
            'id', product_order.id::text,
            'orderNo', COALESCE(product_order.order_no, product_order.v2_source_id, product_order.id::text),
            'statusCode', product_order.status_code,
            'total', product_order.total_amount
          ) ORDER BY relation.created_at, product_order.id
        ) AS orders
      FROM crm.maintenance_opportunity_product_orders relation
      JOIN crm.orders product_order ON product_order.id = relation.product_order_id
      WHERE relation.opportunity_id = q.opportunity_id
    ) linked_product_orders ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', qi.id::text,
          'itemId', qi.id::text,
          'name', qi.item_name,
          'productRefId', COALESCE(qi.product_ref_id::text, ''),
          'productRefType', COALESCE(qi.product_ref_type, ''),
          'productCode', COALESCE(feature.feature_code, hardware.hardware_code, hardware.v2_source_id, ''),
          'quantity', qi.quantity::text,
          'unitPrice', qi.unit_price::text,
          'lineAmount', qi.line_amount::text,
          'categoryCode', COALESCE(feature.category_code, ''),
          'itemTypeCode', CASE
            WHEN qi.product_ref_type = 'hardware' OR hardware.id IS NOT NULL THEN 'hardware'
            WHEN feature.category_code = 'CAT-MAINTENANCE'
              OR COALESCE(feature.product_type_code, '') = 'service' THEN 'service'
            WHEN COALESCE(feature.product_type_code, '') = 'software' THEN 'software'
            ELSE 'unknown'
          END,
          'type', CASE
            WHEN qi.product_ref_type = 'hardware'
              OR hardware.id IS NOT NULL
              OR qi.item_name ~ '(硬件|设备|服务器|网关|探针)' THEN '硬件设备'
            WHEN feature.category_code = 'CAT-MAINTENANCE'
              OR COALESCE(feature.product_type_code, '') = 'service'
              OR qi.item_name ~ '(质保|维保|维护|实施|培训|部署|安装|售后)' THEN '服务项'
            ELSE '软件产品'
          END,
          'quantityLabel', CASE
            WHEN hardware.unit_name = '年'
              OR (hardware.id IS NULL AND qi.item_name ~ '(质保|年)') THEN qi.quantity::text || ' 年'
            WHEN hardware.id IS NOT NULL
              OR qi.product_ref_type = 'hardware'
              OR qi.item_name ~ '(硬件|设备|服务器|网关|探针)' THEN qi.quantity::text || ' 台'
            ELSE qi.quantity::text || ' 点'
          END
        ) ORDER BY qi.sort_order, qi.id
      ) AS items
      FROM crm.quote_items qi
      LEFT JOIN LATERAL (
        SELECT f.id, f.feature_code, f.feature_name, f.unit_name, m.category_id,
               c.category_code, c.product_type_code
        FROM catalog.product_features f
        LEFT JOIN catalog.product_modules m ON m.id = f.module_id
        LEFT JOIN catalog.product_categories c ON c.id = m.category_id
        WHERE f.id = qi.product_ref_id
          OR (qi.product_ref_type <> 'hardware' AND f.feature_name = qi.item_name)
        ORDER BY CASE WHEN f.id = qi.product_ref_id THEN 0 ELSE 1 END, f.id
        LIMIT 1
      ) feature ON true
      LEFT JOIN LATERAL (
        SELECT h.id, h.hardware_name, h.hardware_code, h.v2_source_id, h.unit_name
        FROM catalog.hardware_products h
        WHERE h.id = qi.product_ref_id
          OR (
            qi.product_ref_type <> 'feature'
            AND (h.hardware_name = qi.item_name OR h.hardware_code = qi.item_name OR h.v2_source_id = qi.item_name)
          )
        ORDER BY CASE WHEN h.id = qi.product_ref_id THEN 0 ELSE 1 END, h.id
        LIMIT 1
      ) hardware ON true
      WHERE qi.quote_id = q.id
    ) quote_items ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'productId', h.id::text,
          'productCode', COALESCE(h.hardware_code, h.v2_source_id, h.id::text),
          'quantity', qi.quantity::integer
        ) ORDER BY qi.sort_order, qi.id
      ) AS items
      FROM crm.quote_items qi
      JOIN catalog.hardware_products h ON h.id = qi.product_ref_id
      WHERE qi.quote_id = q.id AND qi.product_ref_type = 'hardware'
    ) quote_hardware ON true
    WHERE ${where}
  `;
}

function 订单查询SQL(where: string): string {
  return `
    SELECT
      o.id::text AS "id",
      COALESCE(o.order_no, o.v2_source_id, o.id::text) AS "编号",
      '订单' AS "类型",
      COALESCE(c.customer_name, o.extra_json->>'customer', o.order_no, o.id::text) AS "标题",
      COALESCE(c.customer_name, o.extra_json->>'customer') AS "客户名称",
      COALESCE(p.partner_name, legacy.display_partner_name, o.extra_json->>'partnerName') AS "渠道名称",
      COALESCE(u.display_name, o.extra_json->>'assignedStaffName', o.extra_json->>'createdByName') AS "负责人",
      COALESCE(reg.region_name, o.extra_json->>'region', p.extra_json->>'region', '') AS "区域",
      legacy.display_status AS "状态",
      CASE legacy.display_status
        WHEN 'pending' THEN '待确认'
        WHEN 'pending_primary_confirm' THEN '待一级确认'
        WHEN 'primary_confirmed' THEN '一级已确认'
        WHEN 'primary_rejected' THEN '一级已驳回'
        WHEN 'pending_superadmin_confirm' THEN '待超管确认'
        WHEN 'returned_to_region' THEN '已退回区管修改'
        WHEN 'returned_to_primary' THEN '已退回一级渠道商修改'
        WHEN 'returned_to_secondary' THEN '已退回二级渠道商修改'
        WHEN 'confirmed' THEN '已确认'
        WHEN 'processing' THEN '处理中'
        WHEN 'shipped' THEN '已发货'
        WHEN 'completed' THEN '已完成'
        WHEN 'rejected' THEN '已驳回'
        WHEN 'cancelled' THEN '已取消'
        WHEN 'replaced' THEN '已替换'
        ELSE '草稿'
      END AS "状态名称",
      o.total_amount AS "金额",
      o.row_version::int AS "rowVersion",
      o.created_at AS "创建时间",
      o.updated_at AS "更新时间",
      ''::text AS "审批人",
      ''::text AS "审批时间",
      o.extra_json || jsonb_build_object(
        'partnerUuid', COALESCE(o.partner_id::text, ''),
        'partnerId', COALESCE(p.v2_source_id, p.partner_code, o.partner_id::text, o.extra_json->>'partnerId', ''),
        'assignedPartnerId', COALESCE(p.v2_source_id, p.partner_code, o.partner_id::text, o.extra_json->>'assignedPartnerId', ''),
        'partnerName', COALESCE(p.partner_name, legacy.display_partner_name, o.extra_json->>'partnerName', ''),
        'assignedPartnerName', COALESCE(p.partner_name, legacy.display_partner_name, o.extra_json->>'partnerName', o.extra_json->>'assignedPartnerName', ''),
        'formalOrderNo', o.order_no,
        'preRegionOrderNo', COALESCE(o.pre_region_order_no, o.extra_json->>'preRegionOrderNo', ''),
        'agreementNo', COALESCE(o.agreement_no_snapshot, o.extra_json->>'agreementNo', ''),
        'countryCallingCode', COALESCE(o.country_calling_code_snapshot, o.extra_json->>'countryCallingCode', ''),
        'contractSequence', o.contract_sequence,
        'contractYear', o.contract_year,
        'regionConfirmedByUsername', COALESCE(o.region_confirmed_username, o.extra_json->>'regionConfirmedByUsername', ''),
        'regionConfirmedByName', COALESCE(region_confirmer.display_name, ''),
        'regionConfirmedEmailPrefix', COALESCE(o.region_confirmed_email_prefix, o.extra_json->>'regionConfirmedEmailPrefix', ''),
        'legacyV2Order', legacy.is_v2_order,
        'legacyV2InitialStatus', legacy.source_status,
        'legacyV2PartnerName', legacy.display_partner_name,
        'partnerLevel', COALESCE(NULLIF(NULLIF(p.partner_level_code, 'none'), ''), o.extra_json->>'submittedPartnerLevel', o.extra_json->>'partnerLevel', p.extra_json->>'partnerLevel', p.extra_json->>'level', ''),
        'parentPartnerId', COALESCE(o.extra_json->>'parentPartnerId', parent_rel.parent_partner_external_id, ''),
        'parentPartnerUuid', COALESCE(o.extra_json->>'parentPartnerUuid', parent_rel.parent_partner_id, ''),
        'parentPartnerName', COALESCE(o.extra_json->>'parentPartnerName', parent_rel.parent_partner_name, '')
      ) || jsonb_build_object(
        'ownerUserUuid', COALESCE(o.owner_user_id::text, ''),
        'assignedStaffId', COALESCE(u.v2_source_id, u.username::text, o.owner_user_id::text, o.extra_json->>'assignedStaffId', ''),
        'assignedStaffUserId', COALESCE(u.v2_source_id, u.username::text, o.owner_user_id::text, o.extra_json->>'assignedStaffUserId', ''),
        'assignedStaffName', COALESCE(u.display_name, o.extra_json->>'assignedStaffName', ''),
        'customerUuid', COALESCE(o.customer_id::text, ''),
        'businessTypeCode', COALESCE(o.business_type_code, 'product'),
        'businessTypeName', CASE WHEN o.business_type_code = 'maintenance' THEN '维保' ELSE '产品' END,
        'quoteTypeCode', COALESCE(o.quote_type_code, related_quote.quote_type_code, 'channel_distribution'),
        'quoteTypeName', CASE
          WHEN COALESCE(o.quote_type_code, related_quote.quote_type_code, 'channel_distribution') = 'standard'
          THEN '标准产品报价' ELSE '渠道分销产品报价' END,
        'total', o.total_amount,
        'amount', o.total_amount,
        'rowVersion', o.row_version,
        'originalAmount', COALESCE(o.original_amount, 0),
        'shipmentAmount', o.shipment_amount,
        -- 老版报价转订单把收货人、电话合并写在 contacts（姓名 手机号），
        -- 地址写在 deliveryAddr；这里做只读兼容，避免历史订单升级后丢失收货信息。
        'recipientName', COALESCE(
          NULLIF(btrim(o.recipient_name), ''),
          NULLIF(btrim(regexp_replace(COALESCE(o.extra_json->>'contacts', ''), '[[:space:]]*[0-9+()-]{6,}[[:space:]]*$', '')), ''),
          ''
        ),
        'recipientPhone', COALESCE(
          NULLIF(btrim(o.recipient_phone), ''),
          NULLIF(btrim(substring(COALESCE(o.extra_json->>'contacts', '') from '([0-9+()-]{6,})[[:space:]]*$')), ''),
          ''
        ),
        'deliveryAddress', COALESCE(
          NULLIF(btrim(o.delivery_address), ''),
          NULLIF(btrim(o.extra_json->>'deliveryAddress'), ''),
          NULLIF(btrim(o.extra_json->>'deliveryAddr'), ''),
          ''
        ),
        'deliveryAddr', COALESCE(
          NULLIF(btrim(o.delivery_address), ''),
          NULLIF(btrim(o.extra_json->>'deliveryAddress'), ''),
          NULLIF(btrim(o.extra_json->>'deliveryAddr'), ''),
          ''
        ),
        'pricingStatus', o.pricing_status_code,
        'pricingStatusName', CASE WHEN o.pricing_status_code = 'priced' THEN '已定价' ELSE '待区管定价' END,
        'assignedRegionManagerUserId', COALESCE(o.assigned_region_manager_user_id::text, ''),
        'assignedRegionManagerName', COALESCE(order_assigned_manager.display_name, ''),
        'regionId', COALESCE(p.region_id::text, ''),
        'region', COALESCE(reg.region_name, o.extra_json->>'region', p.extra_json->>'region', ''),
        'quoteUuid', COALESCE(related_quote.id::text, ''),
        'quoteNo', COALESCE(related_quote.quote_no, related_quote.v2_source_id, related_quote.id::text, ''),
        'opportunityUuid', COALESCE(related_opportunity.id::text, ''),
        'opportunityNo', COALESCE(related_opportunity.opportunity_no, related_opportunity.v2_source_id, related_opportunity.id::text, ''),
        'registrationUuid', COALESCE(report.id::text, ''),
        'registrationNo', COALESCE(report.registration_no, report.v2_source_id, report.id::text, ''),
        'revisionNo', o.revision_no,
        'replacesOrderId', COALESCE(o.replaces_order_id::text, ''),
        'supersededByOrderId', COALESCE(o.superseded_by_order_id::text, ''),
        'revisionRequestId', COALESCE(revision_request.id, ''),
        'revisionRequestStatus', COALESCE(revision_request.status_code, ''),
        'revisionRequestReason', COALESCE(revision_request.reason, ''),
        'revisionResultOrderId', COALESCE(revision_request.result_order_id, ''),
        'warrantyStartDate', COALESCE(o.warranty_start_date::text, ''),
        'warrantyEndDate', COALESCE(o.warranty_end_date::text, ''),
        'maintenanceStartDate', COALESCE(o.maintenance_start_date::text, ''),
        'maintenanceEndDate', COALESCE(o.maintenance_end_date::text, ''),
        'linkedProductOrderIds', COALESCE(linked_product_orders.order_ids, '[]'::jsonb),
        'linkedProductOrders', COALESCE(linked_product_orders.orders, '[]'::jsonb),
        'warrantyManualOverride', o.warranty_manual_override,
        'warrantyUpdatedAt', COALESCE(o.warranty_updated_at::text, ''),
        'items', COALESCE(order_items.items, '[]'::jsonb),
        'contractAttachments', COALESCE(order_attachments.attachments, '[]'::jsonb),
        'statusHistory', COALESCE(order_history.status_history, '[]'::jsonb)
      ) AS "原始数据"
    FROM crm.orders o
    LEFT JOIN crm.customers c ON c.id = o.customer_id
    LEFT JOIN channel.partners p ON p.id = o.partner_id
    LEFT JOIN iam.users u ON u.id = o.owner_user_id
    LEFT JOIN iam.users order_assigned_manager
      ON order_assigned_manager.id = o.assigned_region_manager_user_id
    LEFT JOIN iam.users region_confirmer ON region_confirmer.id = o.region_confirmed_by_user_id
      OR (
        o.region_confirmed_by_user_id IS NULL
        AND o.region_confirmed_username IS NOT NULL
        AND region_confirmer.username::text = o.region_confirmed_username
      )
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    LEFT JOIN crm.quotes related_quote ON related_quote.id = o.quote_id
    LEFT JOIN crm.opportunities related_opportunity ON related_opportunity.id = related_quote.opportunity_id
    LEFT JOIN crm.registrations report ON report.id = related_opportunity.registration_id
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(product_order.id::text ORDER BY relation.created_at, product_order.id) AS order_ids,
        jsonb_agg(
          jsonb_build_object(
            'id', product_order.id::text,
            'orderNo', COALESCE(product_order.order_no, product_order.v2_source_id, product_order.id::text),
            'statusCode', product_order.status_code,
            'total', product_order.total_amount
          ) ORDER BY relation.created_at, product_order.id
        ) AS orders
      FROM crm.maintenance_order_product_orders relation
      JOIN crm.orders product_order ON product_order.id = relation.product_order_id
      WHERE relation.maintenance_order_id = o.id
    ) linked_product_orders ON true
    LEFT JOIN LATERAL (
      SELECT rr.id::text AS id, rr.status_code, rr.reason, rr.result_order_id::text AS result_order_id
      FROM crm.order_revision_requests rr
      WHERE rr.order_id = o.id
      ORDER BY rr.created_at DESC, rr.id DESC
      LIMIT 1
    ) revision_request ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'itemName', oi.item_name,
          'productRefType', qi.product_ref_type,
          'productRefId', COALESCE(qi.product_ref_id::text, ''),
          'categoryCode', COALESCE(产品分类.category_code, ''),
          'categoryName', COALESCE(产品分类.category_name, ''),
          'categoryNames', COALESCE(产品分类.category_names, '[]'::jsonb),
          'moduleName', COALESCE(产品分类.module_name, ''),
          'productTypeCode', COALESCE(产品分类.product_type_code, ''),
          'quantity', oi.quantity,
          'unitPrice', oi.unit_price,
          'lineAmount', oi.line_amount
        ) ORDER BY oi.id
      ) AS items
      FROM crm.order_items oi
      LEFT JOIN crm.quote_items qi ON qi.id = oi.quote_item_id
      LEFT JOIN LATERAL (
        SELECT
          MIN(分类.category_code) AS category_code,
          MIN(分类.category_name) AS category_name,
          COALESCE(
            jsonb_agg(DISTINCT 分类.category_name)
              FILTER (WHERE COALESCE(分类.category_name, '') <> ''),
            '[]'::jsonb
          ) AS category_names,
          MIN(分类.module_name) AS module_name,
          MIN(分类.product_type_code) AS product_type_code
        FROM (
          SELECT c.category_code, c.category_name, m.module_name, c.product_type_code
          FROM catalog.product_features f
          LEFT JOIN catalog.product_modules m ON m.id = f.module_id
          LEFT JOIN catalog.product_categories c ON c.id = m.category_id
          WHERE qi.product_ref_type = 'feature' AND f.id = qi.product_ref_id
          UNION ALL
          SELECT 'CAT-HW', '硬件产品', '', 'hardware'
          WHERE qi.product_ref_type = 'hardware'
          UNION ALL
          SELECT c.category_code, c.category_name, m.module_name, c.product_type_code
          FROM catalog.package_items pi
          JOIN catalog.product_features f
            ON pi.product_ref_type = 'feature' AND f.id = pi.product_ref_id
          LEFT JOIN catalog.product_modules m ON m.id = f.module_id
          LEFT JOIN catalog.product_categories c ON c.id = m.category_id
          WHERE qi.product_ref_type = 'package' AND pi.package_id = qi.product_ref_id
          UNION ALL
          SELECT 'CAT-HW', '硬件产品', '', 'hardware'
          FROM catalog.package_items pi
          WHERE qi.product_ref_type = 'package'
            AND pi.package_id = qi.product_ref_id
            AND pi.product_ref_type = 'hardware'
        ) 分类
      ) 产品分类 ON true
      WHERE oi.order_id = o.id
    ) order_items ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', attachment.id::text,
          '文件名', attachment.file_name,
          'fileName', attachment.file_name,
          'MIME类型', attachment.mime_type,
          'mimeType', attachment.mime_type,
          '大小', attachment.size_bytes,
          'size', attachment.size_bytes,
          '下载地址', '/api/orders/' || o.id::text || '/contract-attachments/' || attachment.id::text || '/download',
          'downloadUrl', '/api/orders/' || o.id::text || '/contract-attachments/' || attachment.id::text || '/download',
          '上传时间', attachment.created_at
        ) ORDER BY attachment.created_at, attachment.id
      ) AS attachments
      FROM crm.order_contract_attachments attachment
      WHERE attachment.order_id = o.id
        AND attachment.status_code = 'active'
    ) order_attachments ON true
    LEFT JOIN LATERAL (
      SELECT r.redacted_json
      FROM migration.v2_raw_records r
      WHERE r.entity_name = 'orders'
        AND r.source_id = o.v2_source_id
      ORDER BY r.source_updated_at DESC NULLS LAST, r.created_at DESC
      LIMIT 1
    ) v2_raw ON true
    LEFT JOIN LATERAL (
      SELECT
        o.v2_source_id IS NOT NULL AS is_v2_order,
        COALESCE(
          NULLIF(migration.v2_data(v2_raw.redacted_json)->>'status', ''),
          NULLIF(o.extra_json->>'status', '')
        ) AS source_status,
        COALESCE(
          NULLIF(migration.v2_data(v2_raw.redacted_json)->>'assignedPartnerName', ''),
          NULLIF(o.extra_json->>'assignedPartnerName', '')
        ) AS display_partner_name,
        CASE
          WHEN o.v2_source_id IS NOT NULL
            AND COALESCE(
              NULLIF(migration.v2_data(v2_raw.redacted_json)->>'status', ''),
              NULLIF(o.extra_json->>'status', '')
            ) IN ('draft', 'pending', 'confirmed', 'rejected', 'cancelled', 'processing', 'shipped', 'completed')
            AND NOT EXISTS (
              SELECT 1
              FROM crm.order_status_history h
              WHERE h.order_id = o.id
                AND COALESCE(h.reason, '') <> '升级补齐订单审批状态机初始记录'
            )
          THEN COALESCE(
            NULLIF(migration.v2_data(v2_raw.redacted_json)->>'status', ''),
            NULLIF(o.extra_json->>'status', ''),
            o.status_code
          )
          ELSE o.status_code
        END AS display_status
    ) legacy ON true
    LEFT JOIN LATERAL (
      SELECT
        parent.id::text AS parent_partner_id,
        COALESCE(parent.v2_source_id, parent.partner_code, parent.id::text) AS parent_partner_external_id,
        parent.partner_name AS parent_partner_name
      FROM channel.partner_relations rel
      JOIN channel.partners parent ON parent.id = rel.parent_partner_id
      WHERE rel.child_partner_id = o.partner_id
        AND rel.relation_code = 'primary_secondary'
        AND rel.ended_at IS NULL
        AND parent.status_code = 'active'
      ORDER BY rel.started_at DESC
      LIMIT 1
    ) parent_rel ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'from', CASE
            WHEN legacy.is_v2_order
              AND h.from_status_code IN ('pending_primary_confirm', 'primary_confirmed', 'pending_superadmin_confirm')
              AND legacy.source_status IN ('draft', 'pending', 'confirmed', 'rejected', 'cancelled', 'processing', 'shipped', 'completed')
            THEN legacy.source_status
            ELSE h.from_status_code
          END,
          'to', h.to_status_code,
          'operatorName', COALESCE(actor.display_name, ''),
          'timestamp', h.changed_at,
          'remark', COALESCE(h.reason, '')
        )
        ORDER BY h.changed_at
      ) AS status_history
      FROM crm.order_status_history h
      LEFT JOIN iam.users actor ON actor.id = h.actor_user_id
      WHERE h.order_id = o.id
        AND (NOT legacy.is_v2_order OR COALESCE(h.reason, '') <> '升级补齐订单审批状态机初始记录')
    ) order_history ON true
    WHERE ${where}
      AND o.deleted_at IS NULL
  `;
}

function 渠道查询SQL(where: string): string {
  return `
    SELECT
      p.id::text AS "id",
      COALESCE(p.partner_code, p.v2_source_id, p.id::text) AS "编号",
      '渠道商' AS "类型",
      p.partner_name AS "标题",
      '' AS "客户名称",
      p.partner_name AS "渠道名称",
      COALESCE(p.contact_name, '') AS "负责人",
      COALESCE(r.region_name, p.extra_json->>'region') AS "区域",
      p.status_code AS "状态",
      CASE p.status_code
        WHEN 'pending' THEN '待审批'
        WHEN 'active' THEN '启用'
        WHEN 'rejected' THEN '已驳回'
        WHEN 'disabled' THEN '停用'
        ELSE '归档'
      END AS "状态名称",
      0::numeric AS "金额",
      p.created_at AS "创建时间",
      p.updated_at AS "更新时间",
      COALESCE(p.extra_json, '{}'::jsonb) || jsonb_build_object(
        'id', COALESCE(p.partner_code, p.v2_source_id, p.id::text),
        'uuid', p.id::text,
        'name', p.partner_name,
        'partnerName', p.partner_name,
        'cooperationLevel', CASE LOWER(BTRIM(COALESCE(
          NULLIF(p.extra_json->>'cooperationLevel', ''),
          NULLIF(p.extra_json->>'level', ''),
          'none'
        )))
          WHEN 'lep' THEN 'lep'
          WHEN '核心渠道' THEN 'lep'
          WHEN 'diamond' THEN 'diamond'
          WHEN '钻石' THEN 'diamond'
          WHEN 'gold' THEN 'gold'
          WHEN '金牌' THEN 'gold'
          WHEN 'silver' THEN 'silver'
          WHEN '银牌' THEN 'silver'
          WHEN 'bronze' THEN 'bronze'
          WHEN '铜牌' THEN 'bronze'
          WHEN 'industry' THEN 'industry'
          WHEN '行业总代' THEN 'industry'
          WHEN '总代' THEN 'industry'
          ELSE 'none'
        END,
        'level', p.partner_level_code,
        'partnerLevel', p.partner_level_code,
        'region', COALESCE(r.region_name, p.extra_json->>'region', ''),
        'city', COALESCE(NULLIF(p.city_name, ''), p.extra_json->>'city', ''),
        'contact', COALESCE(NULLIF(p.contact_name, ''), p.extra_json->>'contact', ''),
        'phone', COALESCE(NULLIF(p.contact_phone, ''), p.extra_json->>'phone', ''),
        'email', COALESCE(p.contact_email::text, p.extra_json->>'email', ''),
        'agreementNo', COALESCE(p.agreement_no, p.extra_json->>'agreementNo', ''),
        'techServiceType', COALESCE(
          NULLIF(档案.extra_json->>'techServiceType', ''),
          NULLIF(p.extra_json->>'techServiceType', ''),
          'none'
        ),
        'countryCallingCode', COALESCE(NULLIF(p.country_calling_code, '86'), NULLIF(p.extra_json->>'countryCallingCode', '86'), ''),
        'cooperationStatus', p.cooperation_status_code,
        'cooperationStatusName', CASE p.cooperation_status_code WHEN 'deprecated' THEN '弃用' ELSE '合作中' END,
        'cooperationStartDate', COALESCE(to_char(p.cooperation_start_date, 'YYYY-MM-DD'), ''),
        'cooperationEndDate', COALESCE(to_char(p.cooperation_end_date, 'YYYY-MM-DD'), ''),
        'cooperationLevelExpired', (
          p.cooperation_end_date IS NULL
          OR p.cooperation_end_date < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date
        ),
        'cooperationLevelValidity', CASE
          WHEN p.cooperation_end_date IS NULL
            OR p.cooperation_end_date < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date
          THEN 'expired'
          ELSE 'valid'
        END,
        'parentPartnerIds', COALESCE(上级关系.ids, '[]'::jsonb),
        'parentPartnerNames', COALESCE(上级关系.names, '[]'::jsonb),
        'childPartnerIds', COALESCE(下级关系.ids, '[]'::jsonb),
        'childPartnerNames', COALESCE(下级关系.names, '[]'::jsonb),
        'status', CASE p.status_code WHEN 'disabled' THEN 'inactive' ELSE p.status_code END,
        'cooperationStage', CASE
          WHEN (合作环节.first_visit::int + 合作环节.training::int + 合作环节.customer_open::int
            + 合作环节.certification::int + 合作环节.registration::int + 合作环节.first_order::int) = 0 THEN ''
          WHEN 合作环节.first_visit AND 合作环节.training AND 合作环节.customer_open
            AND 合作环节.certification AND 合作环节.registration AND 合作环节.first_order THEN '运营中'
          WHEN 合作环节.first_order THEN '首单合作成功'
          WHEN 合作环节.registration THEN '商机报备情况'
          WHEN 合作环节.certification THEN '技术认证情况'
          WHEN 合作环节.customer_open THEN '客户开放（协同拜访）'
          WHEN 合作环节.training THEN '统一培训'
          WHEN 合作环节.first_visit THEN '初次拜访'
          ELSE ''
        END,
        'cooperationSteps', jsonb_build_object(
          'firstVisit', 合作环节.first_visit,
          'training', 合作环节.training,
          'customerOpen', 合作环节.customer_open,
          'certification', 合作环节.certification,
          'registration', 合作环节.registration,
          'firstOrder', 合作环节.first_order
        ),
        'staff', COALESCE(
          成员.staff,
          CASE
            WHEN jsonb_typeof(p.extra_json->'staff') = 'array' THEN p.extra_json->'staff'
            ELSE '[]'::jsonb
          END
        )
      ) AS "原始数据"
    FROM channel.partners p
    LEFT JOIN org.regions r ON r.id = p.region_id
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(
          COALESCE(parent.v2_source_id, parent.partner_code, parent.id::text)
          ORDER BY parent.partner_name, parent.id
        ) AS ids,
        jsonb_agg(parent.partner_name ORDER BY parent.partner_name, parent.id) AS names
      FROM channel.partner_relations relation
      JOIN channel.partners parent ON parent.id = relation.parent_partner_id
      WHERE relation.child_partner_id = p.id
        AND relation.relation_code = 'primary_secondary'
        AND relation.ended_at IS NULL
        AND parent.status_code <> 'archived'
    ) 上级关系 ON true
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(
          COALESCE(child.v2_source_id, child.partner_code, child.id::text)
          ORDER BY child.partner_name, child.id
        ) AS ids,
        jsonb_agg(child.partner_name ORDER BY child.partner_name, child.id) AS names
      FROM channel.partner_relations relation
      JOIN channel.partners child ON child.id = relation.child_partner_id
      WHERE relation.parent_partner_id = p.id
        AND relation.relation_code = 'primary_secondary'
        AND relation.ended_at IS NULL
        AND child.status_code <> 'archived'
    ) 下级关系 ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', COALESCE(u.v2_source_id, u.extra_json->>'id', u.username::text, u.id::text),
          'partnerMemberId', pm.id::text,
          'rowVersion', pm.row_version,
          'uuid', u.id::text,
          'userId', COALESCE(u.v2_source_id, u.extra_json->>'userId', u.id::text),
          'username', u.username::text,
          'name', COALESCE(NULLIF(u.display_name, ''), u.extra_json->>'name', u.username::text),
          'role', CASE WHEN pm.member_role_code = 'partner_admin' THEN '企业管理员'
            ELSE COALESCE(member_role.role_name,
              CASE WHEN COALESCE(u.extra_json->>'staffRole',u.extra_json->>'title','') LIKE '%技术%'
                THEN '技术' ELSE '销售' END) END,
          'staffRole', CASE WHEN pm.member_role_code = 'partner_admin' THEN '企业管理员'
            ELSE COALESCE(member_role.role_name,
              CASE WHEN COALESCE(u.extra_json->>'staffRole',u.extra_json->>'title','') LIKE '%技术%'
                THEN '技术' ELSE '销售' END) END,
          'businessRoleType', CASE WHEN pm.member_role_code = 'partner_admin' THEN 'partner_admin'
            ELSE COALESCE(member_role.business_role_type,
              CASE WHEN COALESCE(u.extra_json->>'staffRole',u.extra_json->>'title','') LIKE '%技术%'
                THEN 'technical' ELSE 'sales' END) END,
          'businessRoleCode', CASE WHEN pm.member_role_code = 'partner_admin' THEN 'partner_admin'
            ELSE COALESCE(member_role.role_code,
              CASE WHEN COALESCE(u.extra_json->>'staffRole',u.extra_json->>'title','') LIKE '%技术%'
                THEN 'channel_technical' ELSE 'channel_sales' END) END,
          'accountRole', pm.member_role_code,
          'phone', COALESCE(NULLIF(u.phone, ''), u.extra_json->>'phone', u.extra_json->>'mobile', ''),
          'email', COALESCE(u.email::text, u.extra_json->>'email', ''),
          'status', CASE
            WHEN u.extra_json->>'status' = 'pending' THEN 'pending'
            WHEN u.extra_json->>'status' = 'rejected' THEN 'rejected'
            WHEN pm.status_code = 'active' AND u.status_code = 'active' THEN 'active'
            ELSE 'inactive'
          END,
          'createdAt', COALESCE(u.extra_json->>'createdAt', u.created_at::text),
          'createdByRole', COALESCE(u.extra_json->>'createdByRole', ''),
          'approvedBy', COALESCE(u.extra_json->>'approvedBy', ''),
          'reviewRemark', COALESCE(u.extra_json->>'reviewRemark', ''),
          'reviewedByName', COALESCE(u.extra_json->>'reviewedByName', ''),
          'reviewedAt', COALESCE(u.extra_json->>'reviewedAt', ''),
          'approvalStage', COALESCE(u.extra_json->>'approvalStage', ''),
          'approvalStageName', COALESCE(u.extra_json->>'approvalStageName', ''),
          'certifications', COALESCE(member_cert.certifications,'[]'::jsonb)
        )
        ORDER BY pm.member_role_code, u.display_name, u.username::text
      ) AS staff
      FROM channel.partner_members pm
      JOIN iam.users u ON u.id = pm.user_id
      LEFT JOIN LATERAL (
        SELECT b.role_code,b.role_name,
          CASE WHEN b.role_code='channel_technical' OR b.category IN ('pre_sales','post_sales','tech_engineer')
            THEN 'technical' ELSE 'sales' END AS business_role_type
        FROM org.member_business_roles m
        JOIN org.business_roles b ON b.id=m.business_role_id
        WHERE m.partner_member_id=pm.id AND m.expired_at IS NULL AND b.domain_code='channel'
        ORDER BY m.is_primary_display DESC,m.effective_at DESC
        LIMIT 1
      ) member_role ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
          'id',c.id::text,'certificationTemplateId',c.certification_template_id::text,
          'templateName',t.template_name,'category',t.category,'certificateNo',COALESCE(c.certificate_no,''),
          'issuedOn',c.issued_on,'expiresOn',c.expires_on,'statusCode',c.status_code,'rowVersion',c.row_version
        ) ORDER BY CASE c.status_code WHEN 'active' THEN 0 ELSE 1 END,c.expires_on NULLS LAST) AS certifications
        FROM org.member_certifications c
        JOIN org.certification_templates t ON t.id=c.certification_template_id
        WHERE c.user_id=u.id
      ) member_cert ON true
      WHERE pm.partner_id = p.id AND pm.archived_at IS NULL
    ) 成员 ON true
    LEFT JOIN LATERAL (
      SELECT extra_json
      FROM channel.partner_profiles
      WHERE partner_id = p.id AND status_code = 'active'
      ORDER BY id
      LIMIT 1
    ) 档案 ON true
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(
          档案.extra_json->'cooperationSteps'->>'firstVisit',
          p.extra_json->'cooperationSteps'->>'firstVisit',
          'false'
        ) = 'true' AS first_visit,
        COALESCE(
          档案.extra_json->'cooperationSteps'->>'training',
          p.extra_json->'cooperationSteps'->>'training',
          'false'
        ) = 'true' AS training,
        COALESCE(
          档案.extra_json->'cooperationSteps'->>'customerOpen',
          p.extra_json->'cooperationSteps'->>'customerOpen',
          'false'
        ) = 'true' AS customer_open,
        EXISTS(
          SELECT 1 FROM org.member_certifications cert
          WHERE cert.partner_id = p.id AND cert.status_code = 'active'
        ) AS certification,
        EXISTS(
          SELECT 1 FROM crm.registrations reg
          WHERE reg.partner_id = p.id AND reg.status_code IN ('pending','approved','converted')
        ) AS registration,
        EXISTS(
          SELECT 1 FROM crm.orders ord
          WHERE ord.partner_id = p.id
            AND ord.status_code IN ('confirmed','primary_confirmed','processing','shipped','completed')
        ) AS first_order
    ) 合作环节 ON true
    WHERE ${where}
      AND p.deleted_at IS NULL
  `;
}

function 产品查询SQL(where: string): string {
  return `
    SELECT * FROM (
      SELECT
        f.id::text AS "id",
        COALESCE(f.feature_code, f.v2_source_id, f.id::text) AS "编号",
        '功能模块' AS "类型",
        f.feature_name AS "标题",
        '' AS "客户名称",
        '' AS "渠道名称",
        COALESCE(m.module_name, '') AS "负责人",
        '' AS "区域",
        f.status_code AS "状态",
        CASE WHEN f.published THEN '已发布' ELSE '未发布' END AS "状态名称",
        f.list_price AS "金额",
        now() AS "创建时间",
        now() AS "更新时间",
        f.extra_json || jsonb_build_object(
          'categoryCode', COALESCE(c.category_code, ''),
          'categoryName', COALESCE(c.category_name, ''),
          'productTypeCode', COALESCE(c.product_type_code, ''),
          'itemTypeCode', CASE
            WHEN c.category_code = 'CAT-MAINTENANCE' OR c.product_type_code = 'service' THEN 'service'
            WHEN c.product_type_code = 'software' THEN 'software'
            ELSE 'unknown'
          END,
          'moduleName', COALESCE(m.module_name, '')
        ) AS "原始数据"
      FROM catalog.product_features f
      LEFT JOIN catalog.product_modules m ON m.id = f.module_id
      LEFT JOIN catalog.product_categories c ON c.id = m.category_id
      WHERE f.status_code <> 'archived'
        AND COALESCE(m.status_code, '') <> 'archived'
        AND COALESCE(c.status_code, '') <> 'archived'
      UNION ALL
      SELECT
        h.id::text, COALESCE(h.hardware_code, h.v2_source_id, h.id::text), '硬件产品',
        h.hardware_name, '', '', COALESCE(h.unit_name, ''), '', h.status_code,
        CASE WHEN h.published THEN '已发布' ELSE '未发布' END, h.list_price, now(), now(),
        h.extra_json || jsonb_build_object('itemTypeCode', 'hardware', 'productTypeCode', 'hardware')
      FROM catalog.hardware_products h
      WHERE h.status_code <> 'archived'
      UNION ALL
      SELECT
        p.id::text, COALESCE(p.package_code, p.v2_source_id, p.id::text), '产品套餐',
        p.package_name, '', '', '', '', p.status_code,
        CASE WHEN p.published THEN '已发布' ELSE '未发布' END, p.list_price, now(), now(),
        p.extra_json || jsonb_build_object('itemTypeCode', 'package', 'productTypeCode', 'package')
      FROM catalog.product_packages p
      WHERE p.status_code <> 'archived'
    ) x
    WHERE ${where}
  `;
}

function 产品类型名称(type: "feature" | "hardware" | "package"): string {
  if (type === "feature") return "功能模块";
  if (type === "hardware") return "硬件产品";
  return "产品套餐";
}

function 账号查询SQL(where: string): string {
  return `
    SELECT
      u.id::text AS "id",
      COALESCE(u.v2_source_id, u.id::text) AS "编号",
      '账号' AS "类型",
      u.display_name AS "标题",
      '' AS "客户名称",
      '' AS "渠道名称",
      u.username AS "负责人",
      COALESCE(r.region_name, u.extra_json->>'region') AS "区域",
      u.status_code AS "状态",
      CASE u.status_code WHEN 'active' THEN '启用' WHEN 'locked' THEN '锁定' ELSE '停用' END AS "状态名称",
      0::numeric AS "金额",
      u.created_at AS "创建时间",
      u.updated_at AS "更新时间",
      jsonb_set(
        COALESCE(u.extra_json, '{}'::jsonb),
        '{phone}',
        to_jsonb(COALESCE(u.phone, ''))
      ) || jsonb_build_object(
        'email', COALESCE(u.email::text, ''),
        -- 账号管理页按渠道绑定关系区分「总部 / 区域 / 渠道账号」；
        -- 这里必须返回渠道主档业务标识，不能只依赖历史 extra_json 快照。
        'partnerId', COALESCE(partner_binding.partner_id, ''),
        'partnerName', COALESCE(partner_binding.partner_name, '')
      ) AS "原始数据"
    FROM iam.users u
    LEFT JOIN org.regions r ON r.id = u.region_id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(p.v2_source_id, p.partner_code, p.id::text) AS partner_id,
        p.partner_name
      FROM channel.partner_members pm
      JOIN channel.partners p ON p.id = pm.partner_id
      WHERE pm.user_id = u.id
        AND pm.archived_at IS NULL
        AND pm.status_code = 'active'
      ORDER BY
        CASE pm.member_role_code WHEN 'partner_admin' THEN 0 ELSE 1 END,
        pm.started_at DESC NULLS LAST,
        pm.updated_at DESC
      LIMIT 1
    ) partner_binding ON true
    WHERE ${where}
  `;
}

/**
 * 操作审计分类口径。
 *
 * 审计日志按 module_code 归集，历史数据中同一业务域存在单复数两套编码
 * （如 opportunity / opportunities、order / orders），因此每个分类都
 * 同时匹配已知编码；「后台管理操作」反向归集其余全部记录，
 * 保证新增模块不会从审计分类里漏掉。
 */
const 审计分类模块代码: Record<string, string[]> = {
  客户操作: ["registration", "registrations", "customer", "customers", "customer_followup"],
  线索操作: ["lead", "leads", "lead_source", "lead_sources", "lead_pool", "lead_followup"],
  商机操作: [
    "opportunity",
    "opportunities",
    "quote",
    "quotes",
    "quote_profit",
    "opportunity_report",
  ],
  渠道操作: [
    "partner",
    "partners",
    "channel",
    "channel_member",
    "channel_account",
    "partner_member",
    "partner_profile",
    "channel_profile",
  ],
  订单操作: ["order", "orders", "order_preapproval", "order_preapproval_request"],
};

export const 审计分类列表 = [
  "客户操作",
  "线索操作",
  "商机操作",
  "渠道操作",
  "订单操作",
  "后台管理操作",
] as const;

export type 审计分类 = (typeof 审计分类列表)[number];

export function 读取审计分类模块代码(分类: string): string[] {
  return 审计分类模块代码[分类] || [];
}

function 构建审计分类条件(分类: string, 参数: unknown[]): string {
  // 「后台管理操作」= 除上述业务域以外的全部审计记录（含未识别模块）。
  const 模块代码 =
    分类 === "后台管理操作" ? Object.values(审计分类模块代码).flat() : 读取审计分类模块代码(分类);
  if (!模块代码.length) return "";
  参数.push(模块代码);
  const 命中 = `LOWER(COALESCE("原始数据"->>'moduleCode', '')) = ANY($${参数.length}::text[])`;
  if (分类 === "后台管理操作") return `NOT (${命中})`;
  return 命中;
}

function 审计查询SQL(where: string): string {
  return `
    SELECT
      a.id::text AS "id",
      COALESCE(a.v2_source_id, a.request_id, a.id::text) AS "编号",
      '审计日志' AS "类型",
      COALESCE(NULLIF(a.action_code, ''), a.message, a.module_code || '/' || a.action_code) AS "标题",
      '' AS "客户名称",
      '' AS "渠道名称",
      COALESCE(a.actor_name, a.actor_username, '') AS "负责人",
      '' AS "区域",
      a.result_code AS "状态",
      a.result_code AS "状态名称",
      0::numeric AS "金额",
      a.created_at AS "创建时间",
      a.created_at AS "更新时间",
      COALESCE(a.extra_json, '{}'::jsonb)
        || jsonb_strip_nulls(
             jsonb_build_object(
               'beforeJson', a.before_json,
               'afterJson', a.after_json,
               'moduleCode', a.module_code,
               'actionCode', a.action_code,
               'targetType', a.target_type,
               'targetId', a.target_id,
               'targetName', a.target_name,
               'actorUsername', a.actor_username,
               'actorName', a.actor_name,
               'message', a.message,
               'approvalId', linked_approval.id::text,
               'businessTargetId', linked_approval.target_id::text,
               'businessTargetType', linked_approval.target_type,
               'requestId', a.request_id,
               'actorRole', a.actor_role,
               'ip', host(a.ip)
             )
           ) AS "原始数据"
    FROM audit.audit_logs a
    LEFT JOIN LATERAL (
      SELECT approval.id, approval.target_id, approval.target_type
      FROM ops.approvals approval
      WHERE (a.action_code LIKE 'approval.%' OR a.target_type IN ('approval', 'approvals'))
        AND (
          approval.v2_source_id = a.target_id
          OR approval.id = CASE
            WHEN pg_input_is_valid(a.target_id, 'uuid') THEN a.target_id::uuid
            ELSE NULL
          END
        )
      LIMIT 1
    ) linked_approval ON true
    WHERE ${where}
  `;
}

/** 识别正式业务编号，避免把短数字或普通名称当成模糊关键词。 */
function 识别业务编号(值: string): boolean {
  const 关键词 = 值.trim();
  // 只认当前正式编号：客户报备 BB、报价 BJ、订单 LS 均为“前缀-提报账号-日期-四位流水”，
  // 商机 SJ 为“前缀-日期-四位流水”。不得用宽泛的“字母开头加数字”规则，
  // 否则诸如 ORDER-FLOW-1794049640445-客户名称 的普通关键词会被误判为编号并导致列表为空。
  return (
    /^(?:BB|BJ|LS)-.+-[0-9]{8}-[0-9]{4}$/.test(关键词) || /^SJ-[0-9]{8}-[0-9]{4}$/.test(关键词)
  );
}

/** 解析业务编号对应的正式主键和历史来源号，供新 UI 审计检索追溯目标记录。 */
async function 解析审计业务目标编号(pool: Pool, 关键词: string): Promise<string[]> {
  const 模式 = 识别业务编号(关键词) ? 关键词.trim() : `%${关键词}%`;
  const result = await pool.query<{ id: string }>(
    `
    SELECT id::text AS id
      FROM crm.registrations
     WHERE COALESCE(registration_no, '') ILIKE $1
        OR COALESCE(v2_source_id, '') ILIKE $1
    UNION
    SELECT v2_source_id AS id
      FROM crm.registrations
     WHERE v2_source_id IS NOT NULL
       AND (COALESCE(registration_no, '') ILIKE $1 OR v2_source_id ILIKE $1)
    UNION
    SELECT id::text AS id
      FROM crm.opportunities
     WHERE COALESCE(opportunity_no, '') ILIKE $1
        OR COALESCE(v2_source_id, '') ILIKE $1
    UNION
    SELECT v2_source_id AS id
      FROM crm.opportunities
     WHERE v2_source_id IS NOT NULL
       AND (COALESCE(opportunity_no, '') ILIKE $1 OR v2_source_id ILIKE $1)
    UNION
    SELECT id::text AS id
      FROM crm.quotes
     WHERE COALESCE(quote_no, '') ILIKE $1
        OR COALESCE(v2_source_id, '') ILIKE $1
    UNION
    SELECT v2_source_id AS id
      FROM crm.quotes
     WHERE v2_source_id IS NOT NULL
       AND (COALESCE(quote_no, '') ILIKE $1 OR v2_source_id ILIKE $1)
    UNION
    SELECT id::text AS id
      FROM crm.orders
     WHERE COALESCE(order_no, '') ILIKE $1
        OR COALESCE(pre_region_order_no, '') ILIKE $1
        OR COALESCE(v2_source_id, '') ILIKE $1
    UNION
    SELECT v2_source_id AS id
      FROM crm.orders
     WHERE v2_source_id IS NOT NULL
       AND (
         COALESCE(order_no, '') ILIKE $1
         OR COALESCE(pre_region_order_no, '') ILIKE $1
         OR v2_source_id ILIKE $1
       )
    `,
    [模式],
  );
  const 业务目标编号 = [...new Set(result.rows.map((行) => 行.id).filter(Boolean))];
  if (!业务目标编号.length) return 业务目标编号;
  // 历史审批审计的 target_id 多数保存审批记录主键，而不是订单/商机主键。
  // 先按业务编号解析出业务目标，再反查审批主键，才能让历史审批链继续可追溯。
  const 审批结果 = await pool.query<{ id: string }>(
    `SELECT id::text AS id
       FROM ops.approvals
      WHERE target_id::text = ANY($1::text[])
      UNION
      SELECT v2_source_id AS id
       FROM ops.approvals
      WHERE v2_source_id IS NOT NULL
        AND target_id::text = ANY($1::text[])`,
    [业务目标编号],
  );
  return [...new Set([...业务目标编号, ...审批结果.rows.map((行) => 行.id).filter(Boolean)])];
}

function 开放接口查询SQL(where: string): string {
  return `
    SELECT
      c.id::text AS "id",
      COALESCE(c.client_code, c.v2_source_id, c.id::text) AS "编号",
      '开放接口' AS "类型",
      c.client_name AS "标题",
      '' AS "客户名称",
      '' AS "渠道名称",
      '' AS "负责人",
      '' AS "区域",
      c.status_code AS "状态",
      CASE c.status_code WHEN 'active' THEN '启用' ELSE '停用' END AS "状态名称",
      0::numeric AS "金额",
      c.created_at AS "创建时间",
      c.updated_at AS "更新时间",
      c.extra_json AS "原始数据"
    FROM integration.open_api_clients c
    WHERE ${where}
  `;
}

function 工作量查询SQL(where: string): string {
  return `
    SELECT * FROM (
      SELECT
        r.id::text AS "id",
        COALESCE(r.v2_source_id, r.id::text) AS "编号",
        '实施工作量' AS "类型",
        COALESCE(c.classification_name, r.v2_source_id) AS "标题",
        '' AS "客户名称",
        '' AS "渠道名称",
        COALESCE(c.classification_name, '') AS "负责人",
        '' AS "区域",
        'active' AS "状态",
        '启用' AS "状态名称",
        r.workload_days AS "金额",
        r.effective_from AS "创建时间",
        COALESCE(r.effective_to, r.effective_from) AS "更新时间",
        jsonb_build_object(
          'v2SourceId', r.v2_source_id,
          'classificationName', c.classification_name,
          'minQuantity', r.min_quantity,
          'maxQuantity', r.max_quantity,
          'workloadDays', r.workload_days
        ) AS "原始数据"
      FROM catalog.workload_rules r
      LEFT JOIN catalog.workload_classifications c ON c.id = r.classification_id
      UNION ALL
      SELECT
        d.id::text, COALESCE(d.v2_source_id, d.id::text), '交付工作量', d.rule_name,
        '', '', '', '', d.status_code,
        CASE d.status_code WHEN 'active' THEN '启用' ELSE '停用' END,
        d.workload_days, now(), now(), d.extra_json
      FROM catalog.delivery_workload_rules d
    ) x
    WHERE ${where}
  `;
}

function 审核查询SQL(where: string): string {
  return `
    SELECT * FROM (
      SELECT
        COALESCE(a.target_id::text, a.id::text) AS "id",
        COALESCE(r.registration_no, o.order_no, oo.opportunity_no, a.v2_source_id, a.id::text) AS "编号",
        CASE
          WHEN a.approval_type_code = 'business_deletion' AND a.target_type = 'customer' THEN '客户删除'
          WHEN a.approval_type_code = 'business_deletion' AND a.target_type = 'opportunity' THEN '商机删除'
          WHEN a.approval_type_code = 'business_deletion' AND a.target_type = 'order' THEN '订单删除'
          WHEN a.approval_type_code = 'business_deletion' AND a.target_type = 'partner' THEN '渠道商删除'
          WHEN a.approval_type_code = 'lead_claim' THEN '线索认领'
          WHEN a.approval_type_code = 'opportunity_creation' THEN '商机报备'
          WHEN a.target_type = 'registration' THEN '客户报备'
          WHEN a.target_type = 'partner' THEN '渠道商审核'
          WHEN a.target_type = 'order' THEN '订单审批'
          WHEN a.target_type = 'order_revision' THEN '订单回退修改'
          ELSE '审核任务'
        END AS "类型",
        CASE
          WHEN a.target_type = 'opportunity'
          THEN COALESCE(oo.extra_json->>'name', oo.opportunity_no, a.extra_json->>'targetName', '商机')
          ELSE COALESCE(c.customer_name, oc.customer_name, ocust.customer_name, target_partner.partner_name, a.extra_json->>'targetName', a.target_type)
        END AS "标题",
        COALESCE(c.customer_name, oc.customer_name, ocust.customer_name, a.extra_json->>'customerName', '') AS "客户名称",
        COALESCE(target_partner.partner_name, p.partner_name, op.partner_name, oop.partner_name, a.extra_json->>'targetPartnerName') AS "渠道名称",
        COALESCE(u.display_name, a.extra_json->>'createdBy') AS "负责人",
        COALESCE(target_region.region_name, reg.region_name, oreg.region_name, preg.region_name, ooreg.region_name, a.extra_json->>'region', '') AS "区域",
        a.status_code AS "状态",
        CASE a.status_code
          WHEN 'approved' THEN '已通过'
          WHEN 'active' THEN '已通过'
          WHEN 'rejected' THEN '已驳回'
          WHEN 'cancelled' THEN '已取消'
          ELSE '待审核'
        END AS "状态名称",
        CASE
          WHEN a.approval_type_code = 'business_deletion' THEN 0::numeric
          WHEN a.target_type = 'order_revision'
          THEN COALESCE(NULLIF(a.extra_json->>'newAmount', '')::numeric, o.total_amount, 0::numeric)
          WHEN a.target_type = 'opportunity'
          THEN COALESCE(oo.expected_amount, 0::numeric)
          ELSE COALESCE(o.total_amount, 0::numeric)
        END AS "金额",
        a.created_at AS "创建时间",
        a.updated_at AS "更新时间",
        a.extra_json || jsonb_build_object(
          'approvalId', a.id::text,
          'approvalTypeCode', a.approval_type_code,
          'targetType', a.target_type,
          'targetId', COALESCE(a.target_id::text, ''),
          -- 审批业务编号优先取订单/报备当前正式编号，历史迁移字段只做兜底。
          'targetNo', COALESCE(
            r.registration_no,
            o.order_no,
            oo.opportunity_no,
            target_partner.partner_code,
            a.extra_json->>'targetNo',
            a.target_id::text,
            ''
          ),
          'step', COALESCE(a.extra_json->>'step', ''),
          'stepName', COALESCE(a.extra_json->>'stepName', ''),
          'assigneeUserId', COALESCE(a.assignee_user_id::text, ''),
          'assigneeName', COALESCE(assignee.display_name, ''),
          'industry', COALESCE(r.extra_json->>'industry', a.extra_json->>'industry', ''),
          'contact', COALESCE(r.extra_json->>'contact', a.extra_json->>'contact', ''),
          'phone', COALESCE(r.extra_json->>'phone', a.extra_json->>'phone', ''),
          'orderStatus', COALESCE(o.status_code, a.extra_json->>'orderStatus', ''),
          'deleteReason', COALESCE(a.extra_json->>'deleteReason', ''),
          'originalStatus', COALESCE(a.extra_json->>'originalStatus', ''),
          'originalStatusName', COALESCE(a.extra_json->>'originalStatusName', ''),
          'applicantName', COALESCE(a.extra_json->>'applicantName', ''),
          'amount', CASE
            WHEN a.approval_type_code = 'business_deletion' THEN 0::numeric
            WHEN a.target_type = 'order_revision'
            THEN COALESCE(NULLIF(a.extra_json->>'newAmount', '')::numeric, o.total_amount, 0::numeric)
            WHEN a.target_type = 'opportunity'
            THEN COALESCE(oo.expected_amount, 0::numeric)
            ELSE COALESCE(o.total_amount, 0::numeric)
          END,
          'total', CASE
            WHEN a.approval_type_code = 'business_deletion' THEN 0::numeric
            WHEN a.target_type = 'order_revision'
            THEN COALESCE(NULLIF(a.extra_json->>'newAmount', '')::numeric, o.total_amount, 0::numeric)
            WHEN a.target_type = 'opportunity'
            THEN COALESCE(oo.expected_amount, 0::numeric)
            ELSE COALESCE(o.total_amount, 0::numeric)
          END,
          'partnerUuid', COALESCE(target_partner.id::text, r.partner_id::text, o.partner_id::text, oo.partner_id::text, a.applicant_partner_id::text, ''),
          'partnerId', COALESCE(target_partner.v2_source_id, target_partner.partner_code, p.v2_source_id, p.partner_code, op.v2_source_id, op.partner_code, oop.v2_source_id, oop.partner_code, r.partner_id::text, o.partner_id::text, oo.partner_id::text, a.applicant_partner_id::text, ''),
          'assignedPartnerId', COALESCE(target_partner.v2_source_id, target_partner.partner_code, p.v2_source_id, p.partner_code, op.v2_source_id, op.partner_code, oop.v2_source_id, oop.partner_code, r.partner_id::text, o.partner_id::text, oo.partner_id::text, a.applicant_partner_id::text, ''),
          'ownerUserUuid', COALESCE(r.owner_user_id::text, o.owner_user_id::text, oo.owner_user_id::text, a.applicant_user_id::text, ''),
          'assignedStaffId', COALESCE(u.v2_source_id, u.username::text, r.owner_user_id::text, o.owner_user_id::text, oo.owner_user_id::text, a.applicant_user_id::text, ''),
          'assignedStaffUserId', COALESCE(u.v2_source_id, u.username::text, r.owner_user_id::text, o.owner_user_id::text, oo.owner_user_id::text, a.applicant_user_id::text, ''),
          'regionId', COALESCE(target_partner.region_id::text, r.region_id::text, op.region_id::text, p.region_id::text, oo.region_id::text, a.extra_json->>'regionId', ''),
          'region', COALESCE(target_region.region_name, reg.region_name, oreg.region_name, preg.region_name, ooreg.region_name, a.extra_json->>'region', ''),
          -- 审批主记录会按目标对象复用并覆盖当前说明，历史驳回意见必须从事件表补齐。
          'approvalHistory', COALESCE(approval_history.events, '[]'::jsonb)
        ) AS "原始数据"
      FROM ops.approvals a
      LEFT JOIN crm.registrations r ON a.target_type IN ('registration', 'customer') AND r.id = a.target_id
      LEFT JOIN crm.customers c ON c.id = r.customer_id
      LEFT JOIN crm.orders o ON a.target_type IN ('order', 'order_revision') AND o.id = a.target_id
      LEFT JOIN crm.customers oc ON oc.id = o.customer_id
      LEFT JOIN crm.opportunities oo ON a.target_type = 'opportunity' AND oo.id = a.target_id
      LEFT JOIN crm.customers ocust ON ocust.id = oo.customer_id
      LEFT JOIN iam.users u ON u.id = a.applicant_user_id
      LEFT JOIN iam.users assignee ON assignee.id = a.assignee_user_id
      LEFT JOIN channel.partners p ON p.id = COALESCE(r.partner_id, a.applicant_partner_id)
      LEFT JOIN channel.partners op ON op.id = o.partner_id
      LEFT JOIN channel.partners oop ON oop.id = oo.partner_id
      LEFT JOIN channel.partners target_partner ON a.target_type = 'partner' AND target_partner.id = a.target_id
      LEFT JOIN org.regions reg ON reg.id = r.region_id
      LEFT JOIN org.regions oreg ON oreg.id = op.region_id
      LEFT JOIN org.regions ooreg ON ooreg.id = oo.region_id
      LEFT JOIN org.regions preg ON preg.id = p.region_id
      LEFT JOIN org.regions target_region ON target_region.id = target_partner.region_id
      LEFT JOIN LATERAL (
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'eventCode', e.event_code,
              'fromStatus', COALESCE(e.from_status_code, ''),
              'toStatus', COALESCE(e.to_status_code, ''),
              'reason', COALESCE(e.reason, ''),
              'actorName', COALESCE(actor.display_name, e.extra_json->>'actorName', '系统'),
              'approvalStage', COALESCE(e.extra_json->>'approvalStage', ''),
              'createdAt', e.event_at
            )
            ORDER BY e.event_at ASC, e.id ASC
          ),
          '[]'::jsonb
        ) AS events
        FROM ops.approval_events e
        LEFT JOIN iam.users actor ON actor.id = e.actor_user_id
        WHERE e.approval_id = a.id
      ) approval_history ON true
      WHERE NOT (
        a.approval_type_code <> 'business_deletion'
        AND a.status_code = 'pending'
        AND (
          (a.target_type = 'registration' AND (r.id IS NULL OR r.status_code <> 'pending'))
          OR (
            a.target_type = 'opportunity'
            AND a.approval_type_code = 'opportunity_creation'
            AND (oo.id IS NULL OR oo.approval_status_code <> 'pending')
          )
          OR (
            a.target_type IN ('order', 'order_revision')
            AND (
              o.id IS NULL
              OR o.status_code NOT IN (
                'pending_primary_confirm', 'primary_confirmed', 'pending_superadmin_confirm',
                'returned_to_primary', 'returned_to_secondary', 'returned_to_region',
                'revision_requested'
              )
            )
          )
          OR (a.target_type = 'partner' AND (target_partner.id IS NULL OR target_partner.status_code <> 'pending'))
          OR (
            a.target_type IN ('user', 'staff', 'account')
            AND NOT EXISTS (
              SELECT 1 FROM iam.users target_user
              WHERE target_user.id = a.target_id
                AND (
                  target_user.status_code = 'pending'
                  -- V2 兼容账号待审批期间必须禁用登录，真实审批态保存在扩展字段中。
                  OR target_user.extra_json->>'status' = 'pending'
                )
            )
          )
        )
      )
      UNION ALL
      SELECT
        r.id::text AS "id",
        COALESCE(r.registration_no, r.v2_source_id, r.id::text) AS "编号",
        '客户报备' AS "类型",
        COALESCE(c.customer_name, r.extra_json->>'customer') AS "标题",
        COALESCE(c.customer_name, r.extra_json->>'customer') AS "客户名称",
        COALESCE(p.partner_name, r.extra_json->>'partnerName') AS "渠道名称",
        COALESCE(u.display_name, r.extra_json->>'assignedStaffName', r.extra_json->>'createdByName') AS "负责人",
        COALESCE(reg.region_name, r.extra_json->>'region') AS "区域",
        r.status_code AS "状态",
        CASE r.status_code
          WHEN 'pending' THEN '待审核'
          WHEN 'approved' THEN '已通过'
          WHEN 'rejected' THEN '已驳回'
          WHEN 'converted' THEN '已转商机'
          ELSE '待审核'
        END AS "状态名称",
        0::numeric AS "金额",
        r.created_at AS "创建时间",
        r.updated_at AS "更新时间",
        r.extra_json || jsonb_build_object(
          'targetType', 'registration',
          'targetId', r.id::text,
          'industry', COALESCE(r.extra_json->>'industry', ''),
          'contact', COALESCE(r.extra_json->>'contact', ''),
          'phone', COALESCE(r.extra_json->>'phone', ''),
          'partnerUuid', COALESCE(r.partner_id::text, ''),
          'partnerId', COALESCE(p.v2_source_id, p.partner_code, r.partner_id::text, r.extra_json->>'partnerId', ''),
          'assignedPartnerId', COALESCE(p.v2_source_id, p.partner_code, r.partner_id::text, r.extra_json->>'assignedPartnerId', ''),
          'ownerUserUuid', COALESCE(r.owner_user_id::text, ''),
          'assignedStaffId', COALESCE(u.v2_source_id, u.username::text, r.owner_user_id::text, r.extra_json->>'assignedStaffId', ''),
          'assignedStaffUserId', COALESCE(u.v2_source_id, u.username::text, r.owner_user_id::text, r.extra_json->>'assignedStaffUserId', ''),
          'regionId', COALESCE(r.region_id::text, ''),
          'region', COALESCE(reg.region_name, r.extra_json->>'region', '')
        ) AS "原始数据"
      FROM crm.registrations r
      JOIN crm.customers c ON c.id = r.customer_id
      LEFT JOIN channel.partners p ON p.id = r.partner_id
      LEFT JOIN iam.users u ON u.id = r.owner_user_id
      LEFT JOIN org.regions reg ON reg.id = r.region_id
      WHERE r.status_code = 'pending'
        AND r.deleted_at IS NULL
        AND c.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM ops.approvals a
          WHERE a.target_type = 'registration' AND a.target_id = r.id
        )
    ) x
    WHERE ${where}
  `;
}

function 通知查询SQL(where: string): string {
  return `
    SELECT
      n.id::text AS "id",
      COALESCE(n.v2_source_id, n.id::text) AS "编号",
      '通知' AS "类型",
      n.title AS "标题",
      '' AS "客户名称",
      '' AS "渠道名称",
      COALESCE(u.display_name, '') AS "负责人",
      '' AS "区域",
      n.status_code AS "状态",
      CASE n.status_code WHEN 'unread' THEN '未读' WHEN 'read' THEN '已读' ELSE '归档' END AS "状态名称",
      0::numeric AS "金额",
      n.created_at AS "创建时间",
      COALESCE(n.read_at, n.created_at) AS "更新时间",
      n.extra_json AS "原始数据"
    FROM ops.notifications n
    LEFT JOIN iam.users u ON u.id = n.recipient_user_id
    WHERE ${where}
  `;
}

function 导入导出查询SQL(where: string): string {
  return `
    SELECT
      t.id::text AS "id",
      t.id::text AS "编号",
      '导入导出' AS "类型",
      t.business_type_code || '/' || t.task_type_code AS "标题",
      '' AS "客户名称",
      '' AS "渠道名称",
      COALESCE(u.display_name, '') AS "负责人",
      '' AS "区域",
      t.status_code AS "状态",
      CASE t.status_code
        WHEN 'queued' THEN '排队中'
        WHEN 'running' THEN '执行中'
        WHEN 'succeeded' THEN '已成功'
        WHEN 'failed' THEN '已失败'
        ELSE '已取消'
      END AS "状态名称",
      t.progress_percent AS "金额",
      t.created_at AS "创建时间",
      COALESCE(t.finished_at, t.started_at, t.created_at) AS "更新时间",
      t.extra_json AS "原始数据"
    FROM ops.import_export_tasks t
    LEFT JOIN iam.users u ON u.id = t.requested_by_user_id
    WHERE ${where}
  `;
}

async function 写入报备审批待办(
  client: PoolClient,
  参数: {
    报备编号: string;
    状态: string;
    申请人编号: string | null;
    渠道编号: string | null;
    客户名称: string;
    输入: Record<string, unknown>;
    用户: 当前业务用户 | null;
  },
): Promise<void> {
  const 快照 = await client.query<{
    registration_no: string | null;
    partner_name: string | null;
    region_name: string | null;
  }>(
    `
    SELECT r.registration_no, p.partner_name, reg.region_name
    FROM crm.registrations r
    LEFT JOIN channel.partners p ON p.id = r.partner_id
    LEFT JOIN org.regions reg ON reg.id = r.region_id
    WHERE r.id::text = $1
    LIMIT 1
    `,
    [参数.报备编号],
  );
  const row = 快照.rows[0];
  const result = await client.query<{ id: string }>(
    `
    INSERT INTO ops.approvals (
      v2_source_id, approval_type_code, target_type, target_id, applicant_user_id,
      applicant_partner_id, status_code, created_at, updated_at, extra_json
    )
    VALUES ($1, 'registration', 'registration', $2::uuid, $3::uuid, $4::uuid, $5, now(), now(), $6::jsonb)
    ON CONFLICT (v2_source_id) DO UPDATE
    SET status_code = EXCLUDED.status_code,
        updated_at = now(),
        extra_json = ops.approvals.extra_json || EXCLUDED.extra_json
    RETURNING id::text AS id
    `,
    [
      `registration:${参数.报备编号}`,
      参数.报备编号,
      参数.申请人编号,
      参数.渠道编号,
      参数.状态,
      JSON.stringify({
        status: 参数.状态,
        targetName: 参数.客户名称,
        customerName: 参数.客户名称,
        targetNo: row?.registration_no || "",
        targetPartnerName:
          row?.partner_name || 读取文本(参数.输入, ["partnerName", "渠道名称"], ""),
        region: row?.region_name || 读取文本(参数.输入, ["region", "区域", "city"], ""),
        industry: 读取文本(参数.输入, ["industry", "行业"], ""),
        contact: 读取文本(参数.输入, ["contact", "联系人"], ""),
        phone: 读取文本(参数.输入, ["phone", "联系电话"], ""),
        createdBy: 参数.用户?.displayName || "阶段9测试账号",
        approvedBy:
          参数.状态 === "approved"
            ? 读取文本(参数.输入, ["approvedBy"], 参数.用户?.displayName || "阶段9测试账号")
            : "",
        approvedAt:
          参数.状态 === "approved"
            ? 读取文本(参数.输入, ["approvedAt"], new Date().toISOString())
            : "",
      }),
    ],
  );
  const approvalId = 读取返回编号(result.rows[0]);
  await client.query(
    `
    INSERT INTO ops.approval_events (approval_id, event_code, to_status_code, reason, extra_json)
    VALUES ($1::uuid, $2, $3, $4, $5::jsonb)
    `,
    [
      approvalId,
      参数.状态 === "approved" ? "approve" : "submit",
      参数.状态,
      参数.状态 === "approved" ? "管理员提交报备自动通过" : "客户报备提交审核",
      JSON.stringify({ actorName: 参数.用户?.displayName || "阶段9测试账号" }),
    ],
  );
  if (参数.状态 === "pending") {
    await 写入报备发件箱事件(client, 参数.报备编号, "crm.registration.approval.pending", {
      fromStatus: "pending",
      toStatus: "pending",
      ownerUserId: 参数.申请人编号 || "",
      partnerId: 参数.渠道编号 || "",
    });
  }
}

async function 同步报备审批状态(
  client: PoolClient,
  参数: {
    报备编号: string;
    状态: string;
    原因: string;
    用户: 当前业务用户 | null;
  },
): Promise<void> {
  const 审核时间 = new Date().toISOString();
  const 审核人名 = 参数.用户?.displayName || 参数.用户?.username || "系统";
  const 当前 = await client.query<{ id: string; status_code: string }>(
    `
    SELECT id::text AS id, status_code
    FROM ops.approvals
    WHERE target_type = 'registration' AND target_id::text = $1
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [参数.报备编号],
  );
  const approval = 当前.rows[0];
  if (!approval) return;
  await client.query(
    `
    UPDATE ops.approvals
    SET status_code = $2, updated_at = now(), extra_json = extra_json || $3::jsonb
    WHERE id::text = $1
    `,
    [
      approval.id,
      参数.状态,
      JSON.stringify({
        status: 参数.状态,
        reviewRemark: 参数.原因,
        updatedByName: 审核人名,
        reviewedByName: 审核人名,
        reviewedAt: 审核时间,
        ...(参数.状态 === "approved" ? { approvedBy: 审核人名, approvedAt: 审核时间 } : {}),
      }),
    ],
  );
  await client.query(
    `
    INSERT INTO ops.approval_events (
      approval_id, event_code, from_status_code, to_status_code, reason, extra_json
    )
    VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb)
    `,
    [
      approval.id,
      参数.状态 === "approved" ? "approve" : 参数.状态 === "rejected" ? "reject" : "update",
      approval.status_code,
      参数.状态,
      参数.原因,
      JSON.stringify({ actorName: 参数.用户?.displayName || "阶段9测试账号" }),
    ],
  );
}

type 订单审批步骤 = "primary_confirm" | "region_confirm" | "superadmin_confirm";

async function 解析订单一级渠道(
  client: PoolClient,
  参数: {
    子渠道编号: string | null;
    子渠道层级: string;
    默认一级渠道编号: string | null;
    默认一级渠道外部编号: string | null;
    默认一级渠道名称: string | null;
    输入: Record<string, unknown>;
  },
): Promise<{ id: string; externalId: string; name: string } | null> {
  if (参数.子渠道层级 !== "secondary") return null;
  if (!参数.子渠道编号) {
    throw new 应用错误("V3_ORDER_SECONDARY_PARTNER_REQUIRED", "二级渠道订单缺少渠道商信息。", 400);
  }
  const 指定一级 = 读取文本(
    参数.输入,
    ["parentPartnerId", "primaryPartnerId", "assignedParentPartnerId", "assignedPartnerId"],
    "",
  );
  if (指定一级) {
    const 指定一级编号 = await 查询渠道编号(client, 指定一级);
    if (!指定一级编号) {
      throw new 应用错误("V3_ORDER_PRIMARY_PARTNER_NOT_FOUND", "选择的一级分销商不存在。", 400);
    }
    const 指定关系 = await 查询一级渠道关系(client, 参数.子渠道编号, 指定一级编号);
    if (!指定关系) {
      throw new 应用错误(
        "V3_ORDER_PRIMARY_PARTNER_SCOPE_FORBIDDEN",
        "选择的一级分销商未绑定当前二级分销商。",
        400,
      );
    }
    return 指定关系;
  }
  if (参数.默认一级渠道编号 && 参数.默认一级渠道外部编号 && 参数.默认一级渠道名称) {
    return {
      id: 参数.默认一级渠道编号,
      externalId: 参数.默认一级渠道外部编号,
      name: 参数.默认一级渠道名称,
    };
  }
  const 默认关系 = await 查询一级渠道关系(client, 参数.子渠道编号);
  if (!默认关系) {
    throw new 应用错误(
      "V3_ORDER_PRIMARY_PARTNER_BINDING_REQUIRED",
      "二级分销商未绑定一级分销商，不能转订单。",
      400,
    );
  }
  return 默认关系;
}

async function 查询一级渠道关系(
  client: PoolClient,
  子渠道编号: string,
  指定一级编号?: string,
): Promise<{ id: string; externalId: string; name: string } | null> {
  const 参数: string[] = [子渠道编号];
  const 指定条件 = 指定一级编号 ? "AND parent.id::text = $2" : "";
  if (指定一级编号) 参数.push(指定一级编号);
  const result = await client.query<{ id: string; external_id: string; name: string }>(
    `
    SELECT
      parent.id::text AS id,
      COALESCE(parent.v2_source_id, parent.partner_code, parent.id::text) AS external_id,
      parent.partner_name AS name
    FROM channel.partner_relations rel
    JOIN channel.partners parent ON parent.id = rel.parent_partner_id
    WHERE rel.child_partner_id = $1::uuid
      AND rel.relation_code = 'primary_secondary'
      AND rel.ended_at IS NULL
      AND parent.status_code = 'active'
      ${指定条件}
    ORDER BY rel.started_at DESC
    LIMIT 1
    `,
    参数,
  );
  const row = result.rows[0];
  return row ? { id: row.id, externalId: row.external_id, name: row.name } : null;
}

async function 写入订单审批待办(
  client: PoolClient,
  参数: { 订单编号: string; 步骤: 订单审批步骤; 原因: string; 用户: 当前业务用户 | null },
): Promise<void> {
  const 快照 = await client.query<{
    id: string;
    order_no: string | null;
    customer_name: string | null;
    partner_name: string | null;
    parent_partner_name: string | null;
    region_name: string | null;
    status_code: string;
    total_amount: string | number;
    owner_user_id: string | null;
    partner_id: string | null;
    assigned_region_manager_user_id: string | null;
    assigned_region_manager_name: string | null;
    extra_json: Record<string, unknown> | null;
  }>(
    `
    SELECT
      o.id::text AS id,
      o.order_no,
      c.customer_name,
      p.partner_name,
      COALESCE(o.extra_json->>'parentPartnerName', o.extra_json->>'assignedPartnerName', '') AS parent_partner_name,
      COALESCE(reg.region_name, o.extra_json->>'region', '') AS region_name,
      o.status_code,
      o.total_amount,
      o.owner_user_id::text AS owner_user_id,
      o.partner_id::text AS partner_id,
      o.assigned_region_manager_user_id::text AS assigned_region_manager_user_id,
      assigned_manager.display_name AS assigned_region_manager_name,
      o.extra_json
    FROM crm.orders o
    LEFT JOIN crm.customers c ON c.id = o.customer_id
    LEFT JOIN channel.partners p ON p.id = o.partner_id
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    LEFT JOIN iam.users assigned_manager ON assigned_manager.id = o.assigned_region_manager_user_id
    WHERE o.id::text = $1
    LIMIT 1
    `,
    [参数.订单编号],
  );
  const row = 快照.rows[0];
  if (!row) return;
  const 责任人编号 =
    参数.步骤 === "region_confirm" ? row.assigned_region_manager_user_id || null : null;
  const result = await client.query<{ id: string }>(
    `
    INSERT INTO ops.approvals (
      v2_source_id, approval_type_code, target_type, target_id, applicant_user_id,
      applicant_partner_id, assignee_user_id, status_code, created_at, updated_at, extra_json
    )
    VALUES ($1, 'order', 'order', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'pending', now(), now(), $6::jsonb)
    ON CONFLICT (v2_source_id) DO UPDATE
    SET status_code = 'pending',
        assignee_user_id = EXCLUDED.assignee_user_id,
        updated_at = now(),
        extra_json = ops.approvals.extra_json || EXCLUDED.extra_json
    RETURNING id::text AS id
    `,
    [
      `order:${参数.步骤}:${row.id}:${Number(row.extra_json?.approvalRound || 0)}`,
      row.id,
      row.owner_user_id,
      row.partner_id,
      责任人编号,
      JSON.stringify({
        status: "pending",
        type: "order",
        step: 参数.步骤,
        stepName: 订单审批步骤名称(参数.步骤),
        targetName: row.customer_name || row.order_no || row.id,
        customerName: row.customer_name || "",
        targetNo: row.order_no || "",
        targetPartnerName: row.partner_name || "",
        parentPartnerName: row.parent_partner_name || "",
        region: row.region_name || "",
        amount: Number(row.total_amount) || 0,
        total: Number(row.total_amount) || 0,
        orderStatus: row.status_code,
        createdBy: 参数.用户?.displayName || "阶段9测试账号",
        reason: 参数.原因,
        assigneeUserId: 责任人编号 || "",
        assigneeName: row.assigned_region_manager_name || "",
      }),
    ],
  );
  const approvalId = 读取返回编号(result.rows[0]);
  await client.query(
    `
    INSERT INTO ops.approval_events (approval_id, event_code, to_status_code, reason, extra_json)
    VALUES ($1::uuid, 'submit', 'pending', $2, $3::jsonb)
    `,
    [
      approvalId,
      参数.原因,
      JSON.stringify({
        actorName: 参数.用户?.displayName || "阶段9测试账号",
        step: 参数.步骤,
      }),
    ],
  );
  if (责任人编号) {
    await 写入审计日志(client, {
      用户: 参数.用户,
      模块: "orders",
      动作: "order.approval.assignee",
      对象类型: "order",
      对象编号: row.id,
      对象名称: row.order_no || row.id,
      结果: "success",
      说明: `订单审批待办已定向到区管销售「${row.assigned_region_manager_name || 责任人编号}」。`,
      变更后: {
        approvalId,
        step: 参数.步骤,
        assigneeUserId: 责任人编号,
        assigneeName: row.assigned_region_manager_name || "",
        reason: 参数.原因,
      },
    });
  }
}

async function 同步订单审批状态(
  client: PoolClient,
  参数: {
    订单编号: string;
    步骤: 订单审批步骤;
    状态: "approved" | "rejected" | "cancelled";
    原因: string;
    用户: 当前业务用户 | null;
  },
): Promise<void> {
  const 当前 = await client.query<{ id: string; status_code: string }>(
    `
    SELECT id::text AS id, status_code
    FROM ops.approvals
    WHERE target_type = 'order'
      AND target_id::text = $1
      AND extra_json->>'step' = $2
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [参数.订单编号, 参数.步骤],
  );
  const approval = 当前.rows[0];
  if (!approval) return;
  await client.query(
    `
    UPDATE ops.approvals
    SET status_code = $2, updated_at = now(), extra_json = extra_json || $3::jsonb
    WHERE id::text = $1
    `,
    [
      approval.id,
      参数.状态,
      JSON.stringify({
        status: 参数.状态,
        reviewRemark: 参数.原因,
        updatedByName: 参数.用户?.displayName || "阶段9测试账号",
      }),
    ],
  );
  await client.query(
    `
    INSERT INTO ops.approval_events (
      approval_id, event_code, from_status_code, to_status_code, reason, extra_json
    )
    VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb)
    `,
    [
      approval.id,
      参数.状态 === "approved" ? "approve" : 参数.状态 === "rejected" ? "reject" : "cancel",
      approval.status_code,
      参数.状态,
      参数.原因,
      JSON.stringify({
        actorName: 参数.用户?.displayName || "阶段9测试账号",
        step: 参数.步骤,
      }),
    ],
  );
}

async function 暂停订单审批待办(
  client: PoolClient,
  订单编号: string,
  用户: 当前业务用户 | null,
): Promise<void> {
  const 原因 = "订单已提交回退修改申请，暂停原审批待办";
  const result = await client.query<{ id: string; status_code: string; step: string }>(
    `
    UPDATE ops.approvals
    SET status_code = 'cancelled',
        updated_at = now(),
        extra_json = extra_json || $2::jsonb
    WHERE target_type = 'order'
      AND target_id::text = $1
      AND status_code = 'pending'
    RETURNING id::text AS id, status_code, COALESCE(extra_json->>'step', '') AS step
    `,
    [
      订单编号,
      JSON.stringify({
        status: "cancelled",
        reviewRemark: 原因,
        updatedByName: 用户?.displayName || "阶段9测试账号",
      }),
    ],
  );
  for (const 审批 of result.rows) {
    await client.query(
      `
      INSERT INTO ops.approval_events (
        approval_id, event_code, from_status_code, to_status_code, reason, extra_json
      )
      VALUES ($1::uuid, 'cancel', 'pending', 'cancelled', $2, $3::jsonb)
      `,
      [
        审批.id,
        原因,
        JSON.stringify({
          actorName: 用户?.displayName || "阶段9测试账号",
          step: 审批.step,
          source: "order-revision-request",
        }),
      ],
    );
  }
}

async function 关闭V2历史订单审批待办(
  client: PoolClient,
  订单编号: string,
  用户: 当前业务用户 | null,
): Promise<void> {
  const 原因 = "V2历史订单按原流程确认，关闭迁移生成的审批待办";
  const result = await client.query<{ id: string }>(
    `
    UPDATE ops.approvals
    SET status_code = 'cancelled',
        updated_at = now(),
        extra_json = extra_json || $2::jsonb
    WHERE target_type = 'order'
      AND target_id::text = $1
      AND status_code = 'pending'
    RETURNING id::text AS id
    `,
    [
      订单编号,
      JSON.stringify({
        status: "cancelled",
        reviewRemark: 原因,
        updatedByName: 用户?.displayName || "阶段9测试账号",
      }),
    ],
  );
  for (const approval of result.rows) {
    await client.query(
      `
      INSERT INTO ops.approval_events (
        approval_id, event_code, from_status_code, to_status_code, reason, extra_json
      )
      VALUES ($1::uuid, 'cancel', $2, 'cancelled', $3, $4::jsonb)
      `,
      [
        approval.id,
        "pending",
        原因,
        JSON.stringify({
          actorName: 用户?.displayName || "阶段9测试账号",
          source: "v2-legacy-order",
        }),
      ],
    );
  }
}

async function 同步订单审批链路(
  client: PoolClient,
  参数: {
    订单编号: string;
    原状态: string;
    新状态: string;
    是否调价: boolean;
    原因: string;
    用户: 当前业务用户 | null;
  },
): Promise<void> {
  const 原因 = 参数.原因 || 订单状态默认原因(参数.新状态, 参数.是否调价);
  if (参数.新状态 === "primary_confirmed") {
    await 同步订单审批状态(client, {
      订单编号: 参数.订单编号,
      步骤: "primary_confirm",
      状态: "approved",
      原因,
      用户: 参数.用户,
    });
    await 写入订单审批待办(client, {
      订单编号: 参数.订单编号,
      步骤: "region_confirm",
      原因: "一级已确认，等待区管确认",
      用户: 参数.用户,
    });
    await 写入订单发件箱事件(client, 参数.订单编号, "crm.order.approval.pending", {
      status: "primary_confirmed",
      step: "region_confirm",
    });
    return;
  }
  if (参数.新状态 === "pending_superadmin_confirm") {
    if (参数.原状态 !== "pending_superadmin_confirm") {
      const 步骤 = 订单状态审批步骤(参数.原状态) || "region_confirm";
      await 同步订单审批状态(client, {
        订单编号: 参数.订单编号,
        步骤,
        状态: "approved",
        原因,
        用户: 参数.用户,
      });
    }
    await 写入订单审批待办(client, {
      订单编号: 参数.订单编号,
      步骤: "superadmin_confirm",
      原因: 参数.是否调价 ? "区管调价后等待超管确认" : "区管已确认，等待超管确认",
      用户: 参数.用户,
    });
    await 写入订单发件箱事件(client, 参数.订单编号, "crm.order.approval.pending", {
      status: "pending_superadmin_confirm",
      step: "superadmin_confirm",
    });
    return;
  }
  if (参数.新状态 === "confirmed") {
    await 同步订单审批状态(client, {
      订单编号: 参数.订单编号,
      步骤: "superadmin_confirm",
      状态: "approved",
      原因,
      用户: 参数.用户,
    });
    await 写入订单发件箱事件(
      client,
      参数.订单编号,
      "crm.order.confirmed",
      { status: "confirmed" },
      参数.用户,
      "订单确认审批通过",
    );
    const 收益上下文 = await client.query<{
      quote_id: string;
      quote_row_version: number;
      order_row_version: number;
      approval_round: number;
      revision_no: number;
    }>(
      `SELECT q.id::text AS quote_id,q.row_version::int AS quote_row_version,
              o.row_version::int AS order_row_version,
              COALESCE((SELECT MAX(request.approval_round) FROM integration.order_preapproval_requests request WHERE request.order_id=o.id),1) AS approval_round,
              COALESCE(o.revision_no,0) AS revision_no
       FROM crm.orders o
       JOIN crm.quotes q ON q.id=o.quote_id
       WHERE o.id=$1::uuid`,
      [参数.订单编号],
    );
    const 收益 = 收益上下文.rows[0];
    if (收益?.quote_id) {
      await client.query(
        `INSERT INTO ops.outbox_events(event_type,aggregate_type,aggregate_id,payload_json)
         VALUES ('crm.quote.profit.freeze.requested','quote',$1::uuid,$2::jsonb)`,
        [
          收益.quote_id,
          JSON.stringify({
            orderId: 参数.订单编号,
            quoteId: 收益.quote_id,
            orderRowVersion: 收益.order_row_version,
            quoteRowVersion: 收益.quote_row_version,
            approvalRound: 收益.approval_round,
            orderRevisionNo: 收益.revision_no,
            confirmedAt: new Date().toISOString(),
            eventCode: "profit_freeze_requested",
            formulaVersion: "weidun-v1",
          }),
        ],
      );
    }
    return;
  }
  if (
    [
      "primary_rejected",
      "rejected",
      "cancelled",
      "returned_to_region",
      "returned_to_primary",
      "returned_to_secondary",
    ].includes(参数.新状态)
  ) {
    const 步骤 = 订单状态审批步骤(参数.原状态) || "region_confirm";
    await 同步订单审批状态(client, {
      订单编号: 参数.订单编号,
      步骤,
      状态: 参数.新状态 === "cancelled" ? "cancelled" : "rejected",
      原因,
      用户: 参数.用户,
    });
  }
}

async function 写入订单状态历史(
  client: PoolClient,
  参数: {
    订单编号: string;
    原状态: string;
    新状态: string;
    原因: string;
    用户: 当前业务用户 | null;
  },
): Promise<void> {
  const 操作人编号 = await 查询操作人编号(client, 参数.用户);
  await client.query(
    `
    INSERT INTO crm.order_status_history (
      order_id, from_status_code, to_status_code, actor_user_id, changed_at, reason
    )
    VALUES ($1::uuid, $2, $3, $4::uuid, now(), $5)
    `,
    [参数.订单编号, 参数.原状态 || null, 参数.新状态, 操作人编号, 参数.原因],
  );
}

const 订单成交状态集合 = new Set(["confirmed", "processing", "shipped", "completed"]);
const 订单退回状态集合 = new Set([
  "cancelled",
  "returned_to_region",
  "returned_to_primary",
  "returned_to_secondary",
]);

/** 订单状态联动商机的唯一规则，供运行时同步和单元测试共同使用。 */
export function 计算订单联动商机目标阶段(
  当前商机阶段: string,
  订单新状态: string,
): "won" | "negotiation" | null {
  if (订单成交状态集合.has(订单新状态)) return "won";
  if (订单退回状态集合.has(订单新状态) && 当前商机阶段 === "won") return "negotiation";
  return null;
}

/**
 * 订单状态是成交事实，商机阶段跟随订单同步，避免两套数据各算各的。
 * 成交：商机推进为成单；取消/退回：仅将已成单商机回退为谈判，未成交商机保持原阶段。
 */
async function 同步订单关联商机阶段(
  client: PoolClient,
  参数: {
    订单编号: string;
    订单新状态: string;
    用户: 当前业务用户 | null;
    原因: string;
  },
): Promise<void> {
  const 结果 = await client.query<{
    id: string;
    opportunity_no: string | null;
    stage_code: string;
    raw_stage_name: string | null;
    status_code: string;
  }>(
    `
    SELECT
      o.id::text AS id,
      COALESCE(o.opportunity_no, o.v2_source_id, o.id::text) AS opportunity_no,
      o.stage_code,
      o.raw_stage_name,
      o.status_code
    FROM crm.orders ord
    JOIN crm.quotes q ON q.id = ord.quote_id
    JOIN crm.opportunities o ON o.id = q.opportunity_id
    WHERE ord.id::text = $1
      AND o.deleted_at IS NULL
    LIMIT 1
    `,
    [参数.订单编号],
  );
  const 商机 = 结果.rows[0];
  if (!商机) return;
  const 目标阶段 = 计算订单联动商机目标阶段(商机.stage_code, 参数.订单新状态);
  if (!目标阶段) return;
  if (商机.stage_code === 目标阶段) return;
  const 新阶段名称 = 目标阶段 === "won" ? "成单" : "谈判";
  const 新业务状态 = 目标阶段 === "won" ? "won" : "active";
  const 操作人编号 = await 查询操作人编号(client, 参数.用户);
  await client.query(
    `
    UPDATE crm.opportunities
    SET stage_code = $2::text,
        raw_stage_name = $3::text,
        status_code = $4::text,
        extra_json = extra_json || jsonb_build_object(
          'stage', $2::text,
          'stageCode', $2::text,
          'stageName', $3::text,
          'rawStageName', $3::text,
          'status', $4::text
        ),
        updated_at = now(),
        row_version = row_version + 1
    WHERE id = $1::uuid
    `,
    [商机.id, 目标阶段, 新阶段名称, 新业务状态],
  );
  await client.query(
    `
    INSERT INTO crm.opportunity_stage_history (
      opportunity_id, from_stage_code, to_stage_code, raw_stage_name, actor_user_id
    )
    VALUES ($1::uuid, $2, $3, $4, $5::uuid)
    `,
    [商机.id, 商机.stage_code, 目标阶段, 新阶段名称, 操作人编号],
  );
  const 原因补充 = 参数.原因 ? `订单原因：${参数.原因}` : "";
  const 说明 =
    目标阶段 === "won"
      ? `订单成交，自动将商机阶段由「${商机.raw_stage_name || 商机.stage_code}」推进为「成单」。${原因补充}`
      : `订单取消或退回，自动将商机阶段由「${商机.raw_stage_name || 商机.stage_code}」回退为「谈判」。${原因补充}`;
  await 写入审计日志(client, {
    用户: 参数.用户,
    模块: "opportunities",
    动作: 目标阶段 === "won" ? "opportunity.stage.auto_won" : "opportunity.stage.auto_negotiation",
    对象类型: "opportunity",
    对象编号: 商机.id,
    对象名称: 商机.opportunity_no || 商机.id,
    结果: "success",
    说明,
    变更前: {
      stage: 商机.stage_code,
      rawStageName: 商机.raw_stage_name,
      status: 商机.status_code,
    },
    变更后: {
      stage: 目标阶段,
      rawStageName: 新阶段名称,
      status: 新业务状态,
    },
    附加: { source: "order_status_sync", orderId: 参数.订单编号 },
  });
  await 写入商机Webhook事件(client, {
    eventType: "crm.opportunity.stage.changed",
    opportunityId: 商机.id,
    user: 参数.用户,
    changeReason: 说明,
    changedFields: ["stage"],
  });
  if (目标阶段 === "won") {
    await 写入商机Webhook事件(client, {
      eventType: "crm.opportunity.won",
      opportunityId: 商机.id,
      user: 参数.用户,
      changeReason: 说明,
    });
  }
}

async function 写入订单发件箱事件(
  client: PoolClient,
  订单编号: string,
  事件类型: string,
  载荷: Record<string, unknown>,
  用户: 当前业务用户 | null = null,
  变更原因 = "",
): Promise<void> {
  if (事件类型 === "crm.order.confirmed" || 事件类型 === "crm.order.status.changed") {
    await 写入订单Webhook事件(client, {
      orderId: 订单编号,
      eventType: 事件类型,
      user: 用户,
      changeReason: 变更原因,
      internalPayload: 载荷,
    });
    return;
  }
  await client.query(
    `
    INSERT INTO ops.outbox_events (
      event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
    )
    VALUES ($1, 'order', $2::uuid, $3::jsonb, 'pending', now())
    `,
    [事件类型, 订单编号, JSON.stringify({ orderId: 订单编号, ...载荷 })],
  );
}

async function 写入账号审批发件箱事件(
  client: PoolClient,
  审批编号: string,
  账号编号: string,
): Promise<void> {
  await client.query(
    `
    INSERT INTO ops.outbox_events (
      event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
    ) VALUES ('iam.account.approval.pending', 'approval', $1::uuid, $2::jsonb, 'pending', now())
    `,
    [
      审批编号,
      JSON.stringify({
        approvalId: 审批编号,
        targetId: 账号编号,
        approvalStage: "superadmin_review",
      }),
    ],
  );
}

/**
 * 自动预审只由订单状态机调用：普通订单在区管确认后投递；调价订单仅在超管确认后投递。
 * 幂等范围是订单审批轮次；同轮重复流转和并发请求不得生成第二条 OA 发起记录，明确失败的旧轮次允许真实退回重提后创建新轮次。
 */
async function 写入订单预审自动发起事件(
  client: PoolClient,
  参数: {
    订单编号: string;
    订单编号文本: string;
    原状态: string;
    新状态: string;
    是否当前调价: boolean;
    是否存在调价记录: boolean;
    审批轮次: number;
    区管用户编号: string | null;
    用户: 当前业务用户 | null;
  },
): Promise<void> {
  const 普通订单区管确认 =
    !参数.是否当前调价 &&
    参数.原状态 === "primary_confirmed" &&
    参数.新状态 === "pending_superadmin_confirm";
  const 调价订单超管确认 =
    !参数.是否当前调价 &&
    参数.原状态 === "pending_superadmin_confirm" &&
    参数.新状态 === "confirmed" &&
    参数.是否存在调价记录;
  if (!普通订单区管确认 && !调价订单超管确认) return;

  const 触发代码 = 普通订单区管确认
    ? "region_confirmed"
    : "superadmin_confirmed_after_price_adjust";
  const 审批轮次 = Number.isInteger(参数.审批轮次) && 参数.审批轮次 > 0 ? 参数.审批轮次 : 1;

  const 历史请求查询 = await client.query<{
    id: string;
    approval_round: number;
    status_code: string;
    external_request_id: string | null;
  }>(
    `
    SELECT id::text AS id, approval_round, status_code, external_request_id
    FROM integration.order_preapproval_requests
    WHERE order_id = $1::uuid
    ORDER BY approval_round DESC, created_at DESC, id DESC
    `,
    [参数.订单编号],
  );
  const 同轮请求 = 历史请求查询.rows.find((请求) => 请求.approval_round === 审批轮次);
  const 已受理或结果不确定请求 = 历史请求查询.rows.find(
    (请求) =>
      请求.approval_round < 审批轮次 &&
      !(请求.status_code === "failed" && !请求.external_request_id),
  );
  if (同轮请求 || 已受理或结果不确定请求) {
    const 阻断请求 = 同轮请求 || 已受理或结果不确定请求;
    await 写入审计日志(client, {
      用户: 参数.用户,
      模块: "order_preapproval",
      动作: "auto_request_skipped",
      对象类型: "order",
      对象编号: 参数.订单编号,
      对象名称: 参数.订单编号文本,
      结果: "skipped",
      说明: 同轮请求
        ? "订单预审同一审批轮次已有请求，已按幂等规则跳过重复发起。"
        : "订单历史预审并非明确失败且无外部流程编号，禁止自动创建新的外部审批流程，请先人工确认旧流程状态。",
      变更后: {
        approvalRound: 审批轮次,
        blockedByRequestId: 阻断请求?.id || "",
        blockedByApprovalRound: 阻断请求?.approval_round || null,
        blockedByStatus: 阻断请求?.status_code || "",
        hasExternalRequestId: Boolean(阻断请求?.external_request_id),
      },
    });
    return;
  }
  const 模板查询 = await client.query<{
    id: string;
    template_version: string;
    workflow_id: string;
    form_id: string;
    field_mapping_json: Record<string, unknown>;
  }>(
    `
    SELECT id::text AS id, template_version, workflow_id, form_id, field_mapping_json
    FROM integration.order_preapproval_templates
    WHERE template_code = 'channel_product_order_precheck'
      AND environment_code = 'shared'
      AND status_code = 'active'
    ORDER BY updated_at DESC, id
    LIMIT 1
    `,
  );
  const 模板 = 模板查询.rows[0];
  const 幂等键 = `order-preapproval:${参数.订单编号}:round-${审批轮次}:${模板?.template_version || "unconfigured"}`;
  const 发起结果 = await client.query<{ id: string }>(
    `
    INSERT INTO integration.order_preapproval_requests (
      order_id, approval_round, template_id, template_version, trigger_code, region_manager_user_id,
      idempotency_key, status_code, failure_code, failure_summary, template_snapshot_json, request_snapshot_json
    )
    VALUES (
      $1::uuid, $2::integer, $3::uuid, $4, $5, $6::uuid,
      $7, $8, $9, $10, $11::jsonb, $12::jsonb
    )
    ON CONFLICT (order_id, approval_round) DO NOTHING
    RETURNING id::text AS id
    `,
    [
      参数.订单编号,
      审批轮次,
      模板?.id || null,
      模板?.template_version || "unconfigured",
      触发代码,
      参数.区管用户编号,
      幂等键,
      模板 ? "pending" : "stopped",
      模板 ? null : "ORDER_PREAPPROVAL_TEMPLATE_UNAVAILABLE",
      模板 ? null : "订单预审模板未启用，已停止自动发起，请由超级管理员核验模板配置。",
      JSON.stringify(
        模板
          ? {
              templateId: 模板.id,
              templateVersion: 模板.template_version,
              workflowId: 模板.workflow_id,
              formId: 模板.form_id,
              fieldMapping: 模板.field_mapping_json,
            }
          : {},
      ),
      JSON.stringify({
        orderNo: 参数.订单编号文本,
        triggerCode: 触发代码,
        approvalRound: 审批轮次,
        regionManagerUserId: 参数.区管用户编号 || "",
      }),
    ],
  );
  const 发起编号 = 发起结果.rows[0]?.id;
  if (!发起编号) {
    await 写入审计日志(client, {
      用户: 参数.用户,
      模块: "order_preapproval",
      动作: "auto_request_skipped",
      对象类型: "order",
      对象编号: 参数.订单编号,
      对象名称: 参数.订单编号文本,
      结果: "skipped",
      说明: "订单预审同一审批轮次已有并发请求，已按数据库幂等约束跳过重复发起。",
      变更后: { approvalRound: 审批轮次, idempotencyKey: 幂等键 },
    });
    return;
  }

  // 固化当前订单预审轮次，后续退回重提可基于存量请求稳定递增。
  await client.query(
    `UPDATE crm.orders
     SET extra_json = extra_json || jsonb_build_object('approvalRound', $2::integer),
         updated_at = now(), row_version = row_version + 1
     WHERE id = $1::uuid`,
    [参数.订单编号, 审批轮次],
  );

  if (模板) {
    await client.query(
      `
      INSERT INTO ops.outbox_events (
        event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
      )
      VALUES ($1, 'order_preapproval', $2::uuid, $3::jsonb, 'pending', now())
      `,
      [
        "crm.order.preapproval.requested",
        发起编号,
        JSON.stringify({
          orderPreapprovalRequestId: 发起编号,
          triggerCode: 触发代码,
          approvalRound: 审批轮次,
        }),
      ],
    );
  }
  await 写入审计日志(client, {
    用户: 参数.用户,
    模块: "order_preapproval",
    动作: "auto_requested",
    对象类型: "order",
    对象编号: 参数.订单编号,
    对象名称: 参数.订单编号文本,
    结果: 模板 ? "queued" : "stopped",
    说明: 模板
      ? "订单状态机已自动创建渠道产品订单预审发起请求。"
      : "订单状态机已创建停止的预审记录，等待模板配置恢复。",
    变更后: { requestId: 发起编号, triggerCode: 触发代码, approvalRound: 审批轮次 },
  });
}

async function 写入报备发件箱事件(
  client: PoolClient,
  报备编号: string,
  事件类型:
    "crm.registration.approved" | "crm.registration.rejected" | "crm.registration.approval.pending",
  载荷: Record<string, unknown>,
  用户: 当前业务用户 | null = null,
  变更原因 = "",
): Promise<void> {
  if (事件类型 === "crm.registration.approved") {
    await 追加报备Webhook快照(client, {
      registrationId: 报备编号,
      user: 用户,
      changeReason: 变更原因,
      internalPayload: { registrationId: 报备编号, ...载荷 },
    });
    return;
  }
  await client.query(
    `
    INSERT INTO ops.outbox_events (
      event_type, aggregate_type, aggregate_id, payload_json, status_code, created_at
    )
    VALUES ($1, 'registration', $2::uuid, $3::jsonb, 'pending', now())
    `,
    [事件类型, 报备编号, JSON.stringify({ registrationId: 报备编号, ...载荷 })],
  );
}

async function 查询操作人编号(
  client: PoolClient,
  用户: 当前业务用户 | null,
): Promise<string | null> {
  if (!用户) return null;
  const 候选 = [用户.userId || "", 用户.externalUserId || "", 用户.username || ""].filter(Boolean);
  for (const 编号 of 候选) {
    const 用户编号 = await 查询账号编号(client, 编号);
    if (用户编号) return 用户编号;
  }
  return null;
}

interface 可关联产品订单 {
  id: string;
  orderNo: string;
}

/**
 * 维保商机或维保订单只能关联同客户的已确认/已完成产品订单。
 * 允许使用 UUID、订单号或 V2 编号传入，写库统一落 UUID，避免外部编号变化破坏关联。
 */
async function 校验维保产品订单关联(
  client: PoolClient,
  客户编号: string | null,
  订单标识列表: string[],
  用途: "opportunity" | "order",
): Promise<可关联产品订单[]> {
  const 错误前缀 = 用途 === "opportunity" ? "V3_MAINTENANCE_OPPORTUNITY" : "V3_MAINTENANCE_ORDER";
  const 标识列表 = [...new Set(订单标识列表.map((项) => String(项 || "").trim()).filter(Boolean))];
  if (!客户编号 || !标识列表.length) {
    throw new 应用错误(
      `${错误前缀}_PRODUCT_ORDER_REQUIRED`,
      用途 === "opportunity"
        ? "维保商机必须关联至少一个同客户的产品订单。"
        : "维保订单必须关联至少一个同客户的产品订单。",
      400,
    );
  }

  const result = await client.query<{
    id: string;
    order_no: string | null;
    v2_source_id: string | null;
    customer_id: string | null;
    status_code: string;
    business_type_code: string;
  }>(
    `
    SELECT id::text AS id, order_no, v2_source_id, customer_id::text AS customer_id,
      status_code, business_type_code
    FROM crm.orders
    WHERE deleted_at IS NULL
      AND (
        id::text = ANY($1::text[])
        OR order_no = ANY($1::text[])
        OR v2_source_id = ANY($1::text[])
      )
    `,
    [标识列表],
  );

  const 按标识 = new Map<string, (typeof result.rows)[number]>();
  for (const row of result.rows) {
    for (const key of [row.id, row.order_no || "", row.v2_source_id || ""]) {
      if (key) 按标识.set(key, row);
    }
  }

  const 已见 = new Set<string>();
  const 关联结果: 可关联产品订单[] = [];
  for (const 标识 of 标识列表) {
    const row = 按标识.get(标识);
    if (!row || 已见.has(row.id)) {
      if (row && 已见.has(row.id)) continue;
      throw new 应用错误(
        `${错误前缀}_PRODUCT_ORDER_INVALID`,
        "所选产品订单不存在，请刷新订单列表后重新选择。",
        400,
      );
    }
    if (规范业务类型(row.business_type_code) !== "product") {
      throw new 应用错误(
        `${错误前缀}_PRODUCT_ORDER_INVALID`,
        "只能关联产品订单，不能关联维保订单。",
        400,
      );
    }
    if (!["confirmed", "completed"].includes(row.status_code)) {
      throw new 应用错误(
        `${错误前缀}_PRODUCT_ORDER_INVALID`,
        "只能关联已确认或已完成的产品订单。",
        409,
      );
    }
    if (row.customer_id !== 客户编号) {
      throw new 应用错误(
        `${错误前缀}_CUSTOMER_MISMATCH`,
        "维保关联的产品订单必须属于同一客户。",
        409,
      );
    }
    已见.add(row.id);
    关联结果.push({ id: row.id, orderNo: row.order_no || row.v2_source_id || row.id });
  }
  return 关联结果;
}

function 校验内存维保产品订单关联(
  订单集合: 阶段9记录[],
  客户名称: string,
  订单标识列表: string[],
  用途: "opportunity" | "order",
): 可关联产品订单[] {
  const 错误前缀 = 用途 === "opportunity" ? "V3_MAINTENANCE_OPPORTUNITY" : "V3_MAINTENANCE_ORDER";
  const 标识列表 = [...new Set(订单标识列表.map((项) => String(项 || "").trim()).filter(Boolean))];
  if (!客户名称.trim() || !标识列表.length) {
    throw new 应用错误(
      `${错误前缀}_PRODUCT_ORDER_REQUIRED`,
      用途 === "opportunity"
        ? "维保商机必须关联至少一个同客户的产品订单。"
        : "维保订单必须关联至少一个同客户的产品订单。",
      400,
    );
  }

  const 已见 = new Set<string>();
  const 关联结果: 可关联产品订单[] = [];
  for (const 标识 of 标识列表) {
    const 订单 = 订单集合.find((项) =>
      [项.id, 项.编号, String(项.原始数据.id || ""), String(项.原始数据.orderNo || "")].includes(
        标识,
      ),
    );
    if (!订单) {
      throw new 应用错误(
        `${错误前缀}_PRODUCT_ORDER_INVALID`,
        "所选产品订单不存在，请刷新订单列表后重新选择。",
        400,
      );
    }
    if (已见.has(订单.id)) continue;
    if (记录业务类型(订单) !== "product") {
      throw new 应用错误(
        `${错误前缀}_PRODUCT_ORDER_INVALID`,
        "只能关联产品订单，不能关联维保订单。",
        400,
      );
    }
    if (!["confirmed", "completed"].includes(订单.状态)) {
      throw new 应用错误(
        `${错误前缀}_PRODUCT_ORDER_INVALID`,
        "只能关联已确认或已完成的产品订单。",
        409,
      );
    }
    if (订单.客户名称 !== 客户名称) {
      throw new 应用错误(
        `${错误前缀}_CUSTOMER_MISMATCH`,
        "维保关联的产品订单必须属于同一客户。",
        409,
      );
    }
    已见.add(订单.id);
    关联结果.push({ id: 订单.id, orderNo: 订单.编号 || 订单.id });
  }
  return 关联结果;
}

function 校验维保报价明细(
  明细: Array<{
    item_type_code?: string | null;
    itemTypeCode?: string | null;
    item_name?: string;
    名称?: string;
    category_code?: string | null;
    categoryCode?: string | null;
  }>,
): void {
  if (!明细.length) {
    throw new 应用错误(
      "V3_MAINTENANCE_QUOTE_ITEM_REQUIRED",
      "维保报价至少需要一个维保服务项。",
      400,
    );
  }
  const 非维保项 = 明细.filter((项) => {
    const 分类编码 = String(项.category_code || 项.categoryCode || "");
    return 分类编码 !== "CAT-MAINTENANCE";
  });
  if (非维保项.length) {
    const 名称 = 非维保项
      .slice(0, 3)
      .map((项) => String(项.item_name || 项.名称 || "未命名项"))
      .join("、");
    throw new 应用错误(
      "V3_MAINTENANCE_QUOTE_ITEM_INVALID",
      `维保报价只能包含产品目录中的维保服务项，请移除：${名称}。`,
      400,
    );
  }
}

/**
 * 产品报价允许普通软件、硬件与维保服务组合，不再拒绝 CAT-MAINTENANCE 明细。
 * 维保报价的排他规则仍由校验维保报价明细()负责，避免维保商机混入普通产品或硬件。
 */
function 校验产品报价明细(
  _明细: Array<{
    item_name?: string;
    名称?: string;
    category_code?: string | null;
    categoryCode?: string | null;
  }>,
): void {
  void _明细;
}

function 读取关联产品订单标识(来源: Record<string, unknown>): string[] {
  const 候选 = [
    来源.linkedProductOrderIds,
    来源.productOrderIds,
    来源.maintenanceProductOrderIds,
    来源["关联产品订单"],
  ];
  const 标识: string[] = [];
  for (const 值 of 候选) {
    if (Array.isArray(值)) {
      标识.push(...值.map((项) => String(项 || "").trim()).filter(Boolean));
    } else if (typeof 值 === "string" && 值.trim()) {
      标识.push(
        ...值
          .split(/[,，\s]+/)
          .map((项) => 项.trim())
          .filter(Boolean),
      );
    }
  }
  return [...new Set(标识)];
}

function 订单审批步骤名称(步骤: 订单审批步骤): string {
  const 映射: Record<订单审批步骤, string> = {
    primary_confirm: "一级分销商确认",
    region_confirm: "区管确认",
    superadmin_confirm: "超管确认",
  };
  return 映射[步骤];
}

function 订单状态审批步骤(status: string): 订单审批步骤 | null {
  if (status === "pending_primary_confirm") return "primary_confirm";
  if (status === "primary_confirmed") return "region_confirm";
  if (status === "pending_superadmin_confirm") return "superadmin_confirm";
  return null;
}

function 退回修改状态对应审批状态(status: string): string | null {
  if (status === "returned_to_secondary") return "pending_primary_confirm";
  if (status === "returned_to_primary") return "primary_confirmed";
  if (status === "returned_to_region") return "pending_superadmin_confirm";
  return null;
}

function 订单状态默认原因(status: string, 是否调价: boolean): string {
  if (status === "primary_confirmed") return "一级分销商确认通过";
  if (status === "pending_superadmin_confirm")
    return 是否调价 ? "区管调价后提交超管确认" : "区管确认通过";
  if (status === "confirmed") return "超管确认通过";
  if (status === "primary_rejected") return "一级分销商驳回";
  if (status === "returned_to_region") return "超管退回区管修改";
  if (status === "returned_to_primary") return "审批退回一级渠道商修改";
  if (status === "returned_to_secondary") return "审批退回二级渠道商修改";
  if (status === "rejected") return "订单驳回";
  if (status === "cancelled") return "订单取消";
  return "订单状态流转";
}

/** 订单操作审计动作编码：与操作审计页「订单操作」分类配套，便于按动作检索。 */
function 订单流转审计动作(新状态: string, 是否调价: boolean): string {
  if (是否调价) return "price_adjust";
  if (新状态 === "primary_confirmed") return "primary_confirm";
  if (新状态 === "pending_superadmin_confirm") return "region_confirm";
  if (新状态 === "confirmed") return "superadmin_confirm";
  if (新状态 === "completed") return "complete";
  if (新状态 === "cancelled") return "cancel";
  if (新状态 === "primary_rejected" || 新状态 === "rejected") return "reject";
  if (新状态.startsWith("returned_to_")) return "return";
  return "status_change";
}

function 读取订单调整金额(输入: Record<string, unknown>): number | null {
  for (const key of ["newAmount", "amount", "total"]) {
    if (!Object.prototype.hasOwnProperty.call(输入, key)) continue;
    const value = 输入[key];
    if (value === null || value === undefined || value === "") continue;
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0) {
      throw new 应用错误("V3_ORDER_PRICE_ADJUST_INVALID", "请输入有效的调整后价格。", 400);
    }
    return number;
  }
  return null;
}

/** 合同附件与报备附件共用上传根目录，容器内固定挂载到 /app/uploads。 */
function 订单合同附件目录(): string {
  const 根目录 = process.env.V3_UPLOAD_DIR?.trim();
  const 上传根目录 = 根目录
    ? path.resolve(根目录)
    : process.env.NODE_ENV === "production"
      ? "/app/uploads"
      : path.join(process.cwd(), "uploads");
  return path.join(上传根目录, "order-contract-attachments");
}

function 读取订单收货信息(
  输入: Record<string, unknown>,
  必填: boolean,
): { 收货人: string; 联系电话: string; 详细地址: string } {
  const 收货人 = 读取文本(输入, ["recipientName", "收货人", "联系人"], "");
  const 联系电话 = 读取文本(输入, ["recipientPhone", "联系电话", "收货电话"], "");
  const 详细地址 = 读取文本(输入, ["deliveryAddress", "deliveryAddr", "收货地址", "详细地址"], "");
  if (必填 && !收货人) {
    throw new 应用错误("V3_ORDER_RECIPIENT_REQUIRED", "请填写收货人。", 400);
  }
  if (必填 && !联系电话) {
    throw new 应用错误("V3_ORDER_RECIPIENT_PHONE_REQUIRED", "请填写收货联系电话。", 400);
  }
  if (必填 && !/^[0-9+\-\s()]{6,24}$/.test(联系电话)) {
    throw new 应用错误("V3_ORDER_RECIPIENT_PHONE_INVALID", "收货联系电话格式不正确。", 400);
  }
  if (必填 && !详细地址) {
    throw new 应用错误("V3_ORDER_DELIVERY_ADDRESS_REQUIRED", "请填写详细收货地址。", 400);
  }
  if (收货人.length > 80 || 联系电话.length > 24 || 详细地址.length > 500) {
    throw new 应用错误("V3_ORDER_FULFILLMENT_FIELD_TOO_LONG", "收货信息长度超出限制。", 400);
  }
  return { 收货人, 联系电话, 详细地址 };
}

function 读取订单合同附件输入(输入: Record<string, unknown>): 订单合同附件输入[] {
  const 原始 = Array.isArray(输入.合同附件)
    ? 输入.合同附件
    : Array.isArray(输入.contractAttachments)
      ? 输入.contractAttachments
      : [];
  if (原始.length > 10) {
    throw new 应用错误("V3_ORDER_ATTACHMENT_TOO_MANY", "每张订单最多上传 10 个合同附件。", 400);
  }
  return 原始.map((值) => {
    const 项 = 值 && typeof 值 === "object" ? (值 as Record<string, unknown>) : {};
    const 文件名 = 读取文本(项, ["文件名", "fileName", "name"], "").slice(0, 180);
    const MIME类型 = 读取文本(项, ["MIME类型", "mimeType", "mime"], "");
    const 大小 = Number(项.大小 ?? 项.size ?? 0);
    const 存储名 = 读取文本(项, ["存储名", "storageName"], "");
    const sha256 = 读取文本(项, ["sha256", "校验值"], "").toLowerCase();
    const 扩展名 = path.extname(文件名).toLowerCase();
    if (!文件名 || !MIME类型 || !Number.isFinite(大小) || 大小 <= 0 || 大小 > 20 * 1024 * 1024) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_INVALID", "合同附件元数据不完整或大小不合规。", 400);
    }
    if (![".pdf", ".doc", ".docx", ".xls", ".xlsx", ".png", ".jpg", ".jpeg"].includes(扩展名)) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_TYPE_INVALID", "合同附件格式不受支持。", 400);
    }
    if (!/^[0-9a-f-]{36}\.(pdf|docx?|xlsx?|png|jpe?g)$/i.test(存储名)) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_STORAGE_INVALID", "合同附件存储名不合规。", 400);
    }
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new 应用错误("V3_ORDER_ATTACHMENT_CHECKSUM_INVALID", "合同附件校验值不合规。", 400);
    }
    return { 文件名, MIME类型, 大小: Math.round(大小), 存储名, sha256 };
  });
}

async function 写入订单合同附件(
  client: PoolClient,
  订单编号: string,
  附件列表: 订单合同附件输入[],
  上传用户编号: string | null,
): Promise<void> {
  for (const 附件 of 附件列表) {
    await client.query(
      `
      INSERT INTO crm.order_contract_attachments (
        order_id, file_name, storage_name, mime_type, size_bytes, sha256, uploaded_by_user_id
      )
      VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::uuid)
      ON CONFLICT (storage_name) DO NOTHING
      `,
      [订单编号, 附件.文件名, 附件.存储名, 附件.MIME类型, 附件.大小, 附件.sha256, 上传用户编号],
    );
  }
}

/** 优先使用报价保存的标准价快照；历史缺失时按报价类型选择最接近的只读兜底。 */
function 计算报价原价快照(
  原始数据: Record<string, unknown>,
  报价类型: 报价类型代码,
  回退金额: number,
): number {
  for (const 键 of ["originalAmount", "standardAmount", "原价", "标准价合计"]) {
    const 值 = Number(原始数据[键]);
    if (Number.isFinite(值) && 值 > 0) return Math.round(值 * 100) / 100;
  }
  const 工作量快照 = 是对象(原始数据.workloadSnapshot) ? 原始数据.workloadSnapshot : {};
  const 明细 = Array.isArray(工作量快照.items) ? 工作量快照.items : [];
  const 标准价合计 = 明细.reduce((合计, 值) => {
    if (!是对象(值)) return 合计;
    const 定价明细 = 是对象(值.定价明细)
      ? 值.定价明细
      : 是对象(值.pricingBreakdown)
        ? 值.pricingBreakdown
        : {};
    const 标准单价 = Number(定价明细.标准单价 ?? 定价明细.standardUnitPrice ?? 0) || 0;
    const 数量 = Number(值.数量 ?? 值.quantity ?? 0) || 0;
    return 合计 + 标准单价 * 数量;
  }, 0);
  if (标准价合计 > 0) return Math.round(标准价合计 * 100) / 100;
  if (报价类型 === "standard") return Math.max(0, Math.round(回退金额 * 100) / 100);
  return Math.max(0, Math.round(回退金额 * 100) / 100);
}

/** 标准原价按明细标准单价乘数量计算；渠道成交价变化不影响该快照。 */
function 计算报价标准原价(明细: 报价试算结果["items"], 回退金额 = 0): number {
  if (!明细.length) return Math.max(0, Math.round(回退金额 * 100) / 100);
  return (
    Math.round(
      明细.reduce((合计, 项) => {
        const 标准单价 =
          Number(项.定价明细?.标准单价 ?? 项.extraJson?.standardUnitPrice ?? 项.单价) || 0;
        return 合计 + 标准单价 * (Number(项.数量) || 0);
      }, 0) * 100,
    ) / 100
  );
}

/**
 * 固化本次报价的取价版本，供报价、订单和审计共同追溯。
 *
 * 产品价格规则没有独立版本表，因此用实际命中的规则内容、区域和渠道等级生成稳定指纹。
 * 价格配置变化后版本随之变化；同一版本在同一规则下可复现。标准报价仍保存版本，
 * 但不保存可反推价格的具体金额，避免渠道侧看到未定价内容。
 */
function 构建报价价格快照(试算: 报价试算结果, 隐藏价格: boolean): Record<string, unknown> {
  const capturedAt = new Date().toISOString();
  const 明细 = 试算.items.map((项) => {
    const 定价 = 项.定价明细;
    const 基础 = {
      id: 项.id,
      name: 项.名称,
      quantity: 项.数量,
      ruleVersion: 定价?.规则版本 || "",
      ruleEffectiveAt: 定价?.规则生效时间 || "",
    };
    if (隐藏价格) return 基础;
    const 调价 = (项.extraJson?.priceAdjustment || null) as Record<string, unknown> | null;
    return {
      ...基础,
      standardUnitPrice: 定价?.标准单价 ?? 0,
      regionUnitPrice: 定价?.区域覆盖单价 ?? null,
      channelRatio: 定价?.渠道比例 ?? null,
      finalUnitPrice: 定价?.最终单价 ?? 项.单价,
      adjustedUnitPrice: 调价 ? Number(调价.adjustedUnitPrice) || 项.单价 : null,
      discountRate: 调价 ? Number(调价.discountRate) || 1 : 1,
      hitRules: 定价?.命中说明 || [],
    };
  });
  const 规则指纹 = crypto.createHash("sha256").update(JSON.stringify(明细), "utf8").digest("hex");
  const 规则版本 = `PRICE-${规则指纹.slice(0, 12).toUpperCase()}`;
  const 规则生效时间 =
    [...new Set(明细.map((项) => 项.ruleEffectiveAt).filter(Boolean))].sort().at(-1) || "";
  return {
    pricingVersion: 规则版本,
    capturedAt,
    ruleFingerprint: `sha256:${规则指纹}`,
    effectiveAt: 规则生效时间,
    pricingContext: 试算.定价上下文 || {},
    items: 明细,
    ...(隐藏价格
      ? {}
      : {
          totals: {
            standard: 试算.渠道价格参考?.标准价 ?? 0,
            region: 试算.渠道价格参考?.区域覆盖价 ?? 0,
            primary: 试算.渠道价格参考?.一级 ?? 0,
            secondary: 试算.渠道价格参考?.二级 ?? 0,
            final: 试算.total,
          },
          ...(试算.价格调整 ? { priceAdjustment: 试算.价格调整 } : {}),
          hitRules: [
            ...new Set(
              试算.items.flatMap((项) => 项.定价明细?.命中说明 || []).map((说明) => 说明.trim()),
            ),
          ].filter(Boolean),
        }),
  };
}

/** 统一构建订单价格对比，渠道端在返回前再移除利润字段。 */
function 构建订单价格对比(原始数据: Record<string, unknown>): Record<string, unknown> {
  const 原价 = Number(原始数据.originalAmount ?? 原始数据.original_amount ?? 0) || 0;
  const 渠道订单价 = Number(原始数据.total ?? 原始数据.amount ?? 0) || 0;
  const 出货金额原始值 = 原始数据.shipmentAmount ?? 原始数据.shipment_amount;
  const 出货金额 =
    出货金额原始值 === null || 出货金额原始值 === undefined || 出货金额原始值 === ""
      ? null
      : Number(出货金额原始值) || 0;
  const 百分比 = (分子: number, 分母: number): number | null =>
    分母 > 0 ? Math.round((分子 / 分母) * 10000) / 100 : null;
  const 渠道利润 = 出货金额 === null ? null : Math.round((出货金额 - 渠道订单价) * 100) / 100;
  return {
    原价,
    渠道订单价,
    出货金额,
    渠道订单折扣率: 百分比(渠道订单价, 原价),
    出货折扣率: 出货金额 === null ? null : 百分比(出货金额, 原价),
    渠道利润,
    出货订单比例: 出货金额 === null ? null : 百分比(出货金额, 渠道订单价),
    originalAmount: 原价,
    channelOrderAmount: 渠道订单价,
    shipmentAmount: 出货金额,
    channelOrderDiscount: 百分比(渠道订单价, 原价),
    shipmentDiscount: 出货金额 === null ? null : 百分比(出货金额, 原价),
    channelProfit: 渠道利润,
    shipmentToOrderRatio: 出货金额 === null ? null : 百分比(出货金额, 渠道订单价),
  };
}

function 转换报价公开记录(记录: 阶段9记录, 上下文: 业务用户上下文 | null = null): 阶段9记录 {
  const 类型 = 解析报价类型(记录.原始数据?.quoteTypeCode);
  return 构建报价公开记录(记录, 类型, { 是渠道用户: 是否渠道业务角色(上下文) });
}

function 转换订单公开记录(记录: 阶段9记录, 用户: 业务用户上下文 | null): 阶段9记录 {
  const 原始数据 = { ...(记录.原始数据 || {}) };
  const 对比 = 构建订单价格对比(原始数据);
  const 是渠道用户 = ["partner_admin", "staff"].includes(用户?.roleCode || "");
  const 报价类型 = 解析报价类型(原始数据.quoteTypeCode);
  const 待区管定价 = 报价类型 === "standard" && 原始数据.pricingStatus !== "priced";
  let 合并原始数据: Record<string, unknown> = {
    ...原始数据,
    ...对比,
    报价类型: 原始数据.quoteTypeName || 报价类型名称(原始数据.quoteTypeCode),
    定价状态: 原始数据.pricingStatusName || "",
  };
  // 标准产品报价在区管补价前不返回任何可反推报价的金额，避免前端隐藏后仍可通过接口读取。
  if (待区管定价) {
    合并原始数据 = {
      ...移除标准报价价格字段(合并原始数据),
      quoteTypeCode: "standard",
      quoteTypeName: "标准产品报价",
      pricingStatus: "pending_region_price",
      pricingStatusName: "待区管定价",
      priceVisible: false,
      pricingNote: "标准产品报价订单尚未补价，价格由区管在审批环节补充。",
    };
  }
  if (是渠道用户) {
    delete 合并原始数据.渠道利润;
    delete 合并原始数据.channelProfit;
    delete 合并原始数据.channelProfitMargin;
  }
  return { ...记录, ...(待区管定价 ? { 金额: 0 } : {}), 原始数据: 合并原始数据 };
}

type 订单修订明细项 = {
  itemName: string;
  quantity: number;
  unitPrice: number;
  lineAmount: number;
  productRefType?: "feature" | "hardware" | "package" | "manual";
  productRefId?: string;
};

type 订单重提定价上下文 = {
  partnerId?: string | null;
  partnerLevel?: string | null;
  region?: string | null;
};

function 读取订单修订明细(输入: Record<string, unknown>): 订单修订明细项[] {
  const 原始明细 = Array.isArray(输入.items)
    ? 输入.items
    : Array.isArray(输入.模块明细)
      ? 输入.模块明细
      : [];
  const 明细 = 原始明细.map((项目) => {
    if (!项目 || typeof 项目 !== "object") {
      throw new 应用错误("V3_ORDER_REVISION_ITEM_INVALID", "订单修订模块明细格式不正确。", 400);
    }
    const 记录 = 项目 as Record<string, unknown>;
    const itemName = 读取文本(记录, ["itemName", "name", "模块名称"], "");
    const productRefType = 读取文本(
      记录,
      ["productRefType", "product_ref_type", "产品类型"],
      "",
    ) as 订单修订明细项["productRefType"];
    const productRefId = 读取文本(记录, ["productRefId", "product_ref_id", "产品编号"], "");
    const quantity = 读取数字(记录, ["quantity", "数量"], 1);
    if (!itemName || !Number.isFinite(quantity) || quantity <= 0) {
      throw new 应用错误(
        "V3_ORDER_REVISION_ITEM_INVALID",
        "订单修订模块明细包含无效名称或数量。",
        400,
      );
    }
    return {
      itemName,
      quantity,
      unitPrice: 0,
      lineAmount: 0,
      ...(productRefType ? { productRefType } : {}),
      ...(productRefId ? { productRefId } : {}),
    };
  });
  if (明细.length > 100)
    throw new 应用错误("V3_ORDER_REVISION_ITEM_TOO_MANY", "订单修订模块明细不能超过100项。", 400);
  return 明细;
}

function 订单修订明细相同(左侧: 订单修订明细项[], 右侧: 订单修订明细项[]): boolean {
  if (左侧.length !== 右侧.length) return false;
  return 左侧.every((项目, 索引) => {
    const 对应 = 右侧[索引];
    return Boolean(
      对应 &&
      项目.itemName === 对应.itemName &&
      Math.abs(项目.quantity - 对应.quantity) <= 0.000001 &&
      Math.abs(项目.unitPrice - 对应.unitPrice) <= 0.01 &&
      Math.abs(项目.lineAmount - 对应.lineAmount) <= 0.01,
    );
  });
}

async function 解析业务归属(
  client: PoolClient,
  输入: Record<string, unknown>,
  用户: 业务用户上下文 | null,
  当前: {
    partnerId: string | null;
    ownerUserId: string | null;
    regionId: string | null;
  } = { partnerId: null, ownerUserId: null, regionId: null },
): Promise<业务归属结果> {
  const 请求渠道 = 读取文本(输入, ["partnerId", "assignedPartnerId", "渠道编号"], "");
  const 请求员工 = 读取文本(
    输入,
    ["ownerUserId", "assignedStaffId", "assignedStaffUserId", "跟进员工编号"],
    "",
  );
  let partnerId = 当前.partnerId;
  let ownerUserId = 当前.ownerUserId;
  let regionId = 当前.regionId;

  if (!用户) {
    partnerId = 请求渠道 ? await 必须查询渠道编号(client, 请求渠道) : partnerId;
    ownerUserId = 请求员工 ? await 必须查询账号编号(client, 请求员工) : ownerUserId;
    if (!partnerId && ownerUserId)
      partnerId = (await 查询账号首个渠道(client, ownerUserId))?.id || null;
  } else if (用户.roleCode === "staff" || 用户.dataScopeCode === "self") {
    ownerUserId = 用户.userId;
    partnerId = 用户.partnerIds[0] || partnerId;
    if (!partnerId) {
      throw new 应用错误(
        "V3_BUSINESS_PARTNER_BINDING_REQUIRED",
        "当前渠道员工未绑定渠道商，不能提交业务记录。",
        403,
      );
    }
  } else if (用户.roleCode === "partner_admin" || 用户.dataScopeCode === "partner") {
    const 指定渠道 = 请求渠道 ? await 必须查询渠道编号(client, 请求渠道) : "";
    partnerId = 指定渠道 || 用户.partnerIds[0] || partnerId;
    if (!partnerId || !用户.partnerIds.includes(partnerId)) {
      throw new 应用错误(
        "V3_BUSINESS_PARTNER_SCOPE_FORBIDDEN",
        "只能操作当前渠道企业范围内的业务记录。",
        403,
      );
    }
    ownerUserId = 请求员工 ? await 必须查询账号编号(client, 请求员工) : ownerUserId || 用户.userId;
    if (ownerUserId && !(await 是否渠道成员(client, partnerId, ownerUserId))) {
      throw new 应用错误(
        "V3_BUSINESS_STAFF_SCOPE_FORBIDDEN",
        "请选择当前渠道企业下的跟进员工。",
        403,
      );
    }
  } else {
    if (请求渠道) partnerId = await 必须查询渠道编号(client, 请求渠道);
    if (请求员工) ownerUserId = await 必须查询账号编号(client, 请求员工);
    if (!partnerId && ownerUserId)
      partnerId = (await 查询账号首个渠道(client, ownerUserId))?.id || null;
    if (partnerId && ownerUserId && !(await 是否渠道成员(client, partnerId, ownerUserId))) {
      throw new 应用错误(
        "V3_BUSINESS_STAFF_PARTNER_MISMATCH",
        "跟进员工不属于所选渠道商，请重新选择。",
        400,
      );
    }
  }

  const partner = partnerId ? await 查询渠道快照(client, partnerId) : null;
  if (
    用户 &&
    (用户.roleCode === "region_manager" || 用户.dataScopeCode === "region") &&
    partner?.regionId &&
    用户.regionId &&
    partner.regionId !== 用户.regionId
  ) {
    throw new 应用错误("V3_BUSINESS_REGION_SCOPE_FORBIDDEN", "只能指派本区域范围内的渠道商。", 403);
  }

  if (!regionId) {
    regionId = partner?.regionId || null;
  }
  if (!regionId) {
    regionId = await 查询区域编号(client, 读取文本(输入, ["region", "区域"], ""));
  }
  if (!regionId && 用户?.regionId) regionId = 用户.regionId;
  regionId = await 规整启用区域编号(client, regionId);

  const owner = ownerUserId ? await 查询账号快照(client, ownerUserId) : null;
  const region = regionId ? await 查询区域快照(client, regionId) : null;
  return {
    partnerId: partner?.id || partnerId || null,
    partnerName: partner?.name || 读取文本(输入, ["partnerName", "assignedPartnerName"], ""),
    ownerUserId: owner?.id || ownerUserId || null,
    ownerUserName: owner?.name || 读取文本(输入, ["assignedStaffName", "ownerName"], ""),
    regionId: region?.id || regionId || null,
    regionName: region?.name || 读取文本(输入, ["region", "区域"], ""),
  };
}

async function 查询渠道层级快照(
  client: PoolClient,
  编号: string,
): Promise<{
  id: string;
  externalId: string;
  name: string;
  level: string;
  regionId: string;
  regionName: string;
} | null> {
  const result = await client.query<{
    id: string;
    external_id: string;
    name: string;
    level: string;
    region_id: string | null;
    region_name: string | null;
  }>(
    `
    SELECT
      p.id::text AS id,
      COALESCE(p.v2_source_id, p.partner_code, p.id::text) AS external_id,
      p.partner_name AS name,
      COALESCE(NULLIF(NULLIF(p.partner_level_code, 'none'), ''), p.extra_json->>'partnerLevel', '') AS level,
      p.region_id::text AS region_id,
      reg.region_name
    FROM channel.partners p
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    WHERE p.status_code = 'active'
      AND (
        p.id::text = $1
        OR p.v2_source_id = $1
        OR p.partner_code = $1
        OR p.extra_json->>'id' = $1
      )
    LIMIT 1
    `,
    [编号],
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        externalId: row.external_id,
        name: row.name,
        level: row.level,
        regionId: row.region_id || "",
        regionName: row.region_name || "",
      }
    : null;
}

function 读取商机渠道层级编号(
  输入: Record<string, unknown>,
  层级: "primary" | "secondary",
): string {
  return 读取文本(
    输入,
    层级 === "primary"
      ? [
          "primaryPartnerId",
          "一级渠道编号",
          "一级分销商",
          "parentPartnerId",
          "assignedParentPartnerId",
        ]
      : ["secondaryPartnerId", "二级渠道编号", "二级分销商", "childPartnerId"],
    "",
  );
}

/**
 * 商机归属统一解析：区管销售之外，渠道归属固定为“最多一个一级 + 一个二级”。
 * 渠道账号不能修改归属；内部管理员可选择，但服务端必须校验层级、区域和一级二级关系。
 */
async function 解析商机归属(
  client: PoolClient,
  输入: Record<string, unknown>,
  用户: 业务用户上下文 | null,
  当前: {
    partnerId: string | null;
    ownerUserId: string | null;
    regionId: string | null;
    primaryPartnerId?: string | null;
    deriveExistingPrimary?: boolean;
  } = { partnerId: null, ownerUserId: null, regionId: null },
): Promise<商机归属结果> {
  const 显式提交一级渠道 = Object.prototype.hasOwnProperty.call(输入, "primaryPartnerId");
  const 显式待定一级渠道 = 显式提交一级渠道 && !读取商机渠道层级编号(输入, "primary");
  const 推导存量一级渠道 = 当前.deriveExistingPrimary !== false && !显式待定一级渠道;
  const 当前区域编号 = await 规整启用区域编号(client, 当前.regionId);
  const 当前渠道 = 当前.partnerId ? await 查询渠道层级快照(client, 当前.partnerId) : null;
  let 当前一级编号 = 显式待定一级渠道 ? "" : 当前.primaryPartnerId || "";
  let 当前二级编号 = "";
  if (当前渠道?.level === "primary") {
    if (推导存量一级渠道) 当前一级编号 = 当前一级编号 || 当前渠道.id;
  } else if (当前渠道?.level === "secondary") {
    当前二级编号 = 当前渠道.id;
    if (!当前一级编号 && 推导存量一级渠道) {
      当前一级编号 = (await 查询一级渠道关系(client, 当前渠道.id))?.id || "";
    }
  }

  const 请求单渠道编号 = 读取文本(输入, ["partnerId", "assignedPartnerId", "渠道编号"], "");
  const 请求一级编号 = 读取商机渠道层级编号(输入, "primary");
  const 请求二级编号 = 读取商机渠道层级编号(输入, "secondary");
  // 兼容 V2 只提交 assignedPartnerId 的改派方式；只有明确提交渠道才视为重新指派。
  const 显式提交渠道 = Boolean(请求单渠道编号 || 请求一级编号 || 请求二级编号);

  if (是否渠道业务角色(用户)) {
    if (显式提交渠道) {
      const 请求渠道 = await 查询渠道层级快照(
        client,
        请求二级编号 || 请求一级编号 || 请求单渠道编号,
      );
      if (!请求渠道 || 请求渠道.id !== 当前.partnerId) {
        throw new 应用错误(
          "V3_OPPORTUNITY_PARTNER_ASSIGNMENT_FORBIDDEN",
          "渠道账号不能调整商机的渠道归属，请联系区管销售处理。",
          403,
        );
      }
    }
    const 归属 = await 解析业务归属(
      client,
      { ...输入, ...(当前.partnerId ? { partnerId: 当前.partnerId } : {}) },
      用户,
      { ...当前, regionId: 当前区域编号 },
    );
    let 一级编号 = 显式待定一级渠道 ? "" : 当前一级编号;
    let 二级编号 = 显式待定一级渠道 ? "" : 当前二级编号;
    let 一级名称 = "";
    let 二级名称 = "";
    if (归属.partnerId && !显式待定一级渠道) {
      const 渠道 = await 查询渠道层级快照(client, 归属.partnerId);
      if (渠道?.level === "primary") {
        一级编号 = 渠道.id;
        一级名称 = 渠道.name;
      } else if (渠道?.level === "secondary") {
        二级编号 = 渠道.id;
        二级名称 = 渠道.name;
        一级编号 = 一级编号 || (await 查询一级渠道关系(client, 渠道.id))?.id || "";
      }
    }
    const 一级 = 一级编号 ? await 查询渠道层级快照(client, 一级编号) : null;
    return {
      ...归属,
      primaryPartnerId: 一级?.id || null,
      primaryPartnerName: 一级名称 || 一级?.name || "",
      secondaryPartnerId: 二级编号 || null,
      secondaryPartnerName:
        二级名称 || (二级编号 ? (await 查询渠道层级快照(client, 二级编号))?.name || "" : ""),
    };
  }

  let 一级编号 = 显式待定一级渠道 ? "" : 当前一级编号;
  let 二级编号 = 显式待定一级渠道 ? "" : 当前二级编号;
  if (显式提交渠道) {
    if (请求一级编号 || 请求二级编号) {
      一级编号 = 请求一级编号
        ? (await 查询渠道层级快照(client, 请求一级编号))?.id || ""
        : 当前一级编号;
      二级编号 = 请求二级编号 ? (await 查询渠道层级快照(client, 请求二级编号))?.id || "" : "";
    } else {
      const 请求渠道 = await 查询渠道层级快照(client, 请求单渠道编号);
      if (!请求渠道) {
        throw new 应用错误(
          "V3_OPPORTUNITY_PARTNER_INVALID",
          "所选渠道商不存在或已停用，请重新选择。",
          400,
        );
      }
      if (请求渠道.level === "primary") {
        一级编号 = 请求渠道.id;
        二级编号 = "";
      } else if (请求渠道.level === "secondary") {
        二级编号 = 请求渠道.id;
        一级编号 = (await 查询一级渠道关系(client, 请求渠道.id))?.id || "";
      } else {
        throw new 应用错误(
          "V3_OPPORTUNITY_PARTNER_LEVEL_INVALID",
          "所选渠道商不是有效分销商，请重新选择。",
          400,
        );
      }
    }
    if (请求二级编号 && !一级编号) {
      throw new 应用错误(
        "V3_OPPORTUNITY_PRIMARY_PARTNER_REQUIRED",
        "选择二级渠道商时必须同时选择其所属一级渠道商。",
        400,
      );
    }
  }

  const 一级 = 一级编号 ? await 查询渠道层级快照(client, 一级编号) : null;
  const 二级 = 二级编号 ? await 查询渠道层级快照(client, 二级编号) : null;
  if (一级编号 && !一级) {
    throw new 应用错误(
      "V3_OPPORTUNITY_PRIMARY_PARTNER_INVALID",
      "所选一级渠道商不存在或已停用，请重新选择。",
      400,
    );
  }
  if (二级编号 && !二级) {
    throw new 应用错误(
      "V3_OPPORTUNITY_SECONDARY_PARTNER_INVALID",
      "所选二级渠道商不存在或已停用，请重新选择。",
      400,
    );
  }
  if (一级 && 一级.level !== "primary") {
    throw new 应用错误(
      "V3_OPPORTUNITY_PRIMARY_PARTNER_LEVEL_INVALID",
      "所选一级渠道商不是一级分销商，请重新选择。",
      400,
    );
  }
  if (二级 && 二级.level !== "secondary") {
    throw new 应用错误(
      "V3_OPPORTUNITY_SECONDARY_PARTNER_LEVEL_INVALID",
      "所选二级渠道商不是二级分销商，请重新选择。",
      400,
    );
  }
  if (一级 && 二级) {
    const 关系 = await 查询一级渠道关系(client, 二级.id, 一级.id);
    if (!关系) {
      throw new 应用错误(
        "V3_OPPORTUNITY_PARTNER_RELATION_INVALID",
        "所选二级渠道商不属于该一级渠道商，请重新选择。",
        400,
      );
    }
  }

  const 区域编号原始 = 当前区域编号 || 一级?.regionId || 二级?.regionId || 用户?.regionId || "";
  const 区域编号 = (await 规整启用区域编号(client, 区域编号原始)) || "";
  for (const 渠道 of [一级, 二级]) {
    const 渠道区域编号 = await 规整启用区域编号(client, 渠道?.regionId || null);
    if (渠道区域编号 && 区域编号 && 渠道区域编号 !== 区域编号) {
      throw new 应用错误(
        "V3_OPPORTUNITY_PARTNER_REGION_MISMATCH",
        "一级渠道、二级渠道与商机必须属于同一区域。",
        400,
      );
    }
  }
  if (显式提交渠道 && !一级 && 二级) {
    throw new 应用错误(
      "V3_OPPORTUNITY_PRIMARY_PARTNER_REQUIRED",
      "选择二级渠道商时必须同时选择其所属一级渠道商。",
      400,
    );
  }

  const 最终渠道编号 = 二级?.id || 一级?.id || 当前.partnerId;
  const 归属 = await 解析业务归属(client, { ...输入, partnerId: 最终渠道编号 || "" }, 用户, {
    partnerId: 最终渠道编号,
    ownerUserId: 当前.ownerUserId,
    regionId: 区域编号 || null,
  });
  const 请求员工 = 读取文本(
    输入,
    ["ownerUserId", "assignedStaffId", "assignedStaffUserId", "跟进员工编号"],
    "",
  );
  if (
    最终渠道编号 &&
    当前.partnerId &&
    最终渠道编号 !== 当前.partnerId &&
    当前.ownerUserId &&
    归属.ownerUserId === 当前.ownerUserId &&
    !请求员工
  ) {
    throw new 应用错误(
      "V3_OPPORTUNITY_OWNER_REQUIRED",
      "渠道归属已变更，请重新选择新渠道下的跟进员工。",
      400,
    );
  }
  return {
    ...归属,
    primaryPartnerId: 一级?.id || null,
    primaryPartnerName: 一级?.name || "",
    secondaryPartnerId: 二级?.id || null,
    secondaryPartnerName: 二级?.name || "",
  };
}

function 读取区管销售编号(输入: Record<string, unknown>): string {
  return 读取文本(
    输入,
    ["assignedRegionManagerUserId", "regionManagerUserId", "区管销售", "区管负责人"],
    "",
  );
}

async function 校验渠道商机维护范围(
  client: PoolClient,
  用户: 业务用户上下文,
  渠道编号: string | null,
): Promise<void> {
  if (!渠道编号 || !用户.partnerIds.length) {
    throw new 应用错误(
      "V3_OPPORTUNITY_PARTNER_SCOPE_FORBIDDEN",
      "只能维护本渠道或其下属有效渠道的商机。",
      403,
    );
  }
  const result = await client.query<{ allowed: boolean }>(
    `
    SELECT EXISTS (
      SELECT 1
      FROM channel.partners p
      WHERE p.id = $1::uuid
        AND p.status_code = 'active'
        AND (
          p.id = ANY($2::uuid[])
          OR EXISTS (
            SELECT 1
            FROM channel.partner_relations relation
            WHERE relation.relation_code = 'primary_secondary'
              AND relation.ended_at IS NULL
              AND relation.parent_partner_id = ANY($2::uuid[])
              AND relation.child_partner_id = p.id
          )
        )
    ) AS allowed
    `,
    [渠道编号, 用户.partnerIds],
  );
  if (!result.rows[0]?.allowed) {
    throw new 应用错误(
      "V3_OPPORTUNITY_PARTNER_SCOPE_FORBIDDEN",
      "只能维护本渠道或其下属有效渠道的商机。",
      403,
    );
  }
}

async function 校验渠道商机受控字段(
  client: PoolClient,
  输入: Record<string, unknown>,
  row: {
    partner_id: string | null;
    primary_partner_id: string | null;
    partner_level_code: string | null;
    owner_user_id: string | null;
  },
): Promise<void> {
  const 渠道字段: Array<{
    键列表: string[];
    名称: string;
    当前编号: string;
  }> = [
    {
      键列表: ["partnerId", "assignedPartnerId", "渠道编号"],
      名称: "渠道归属",
      当前编号: row.partner_id || "",
    },
    {
      键列表: [
        "primaryPartnerId",
        "一级渠道编号",
        "一级分销商",
        "parentPartnerId",
        "assignedParentPartnerId",
      ],
      名称: "一级渠道商",
      当前编号: row.primary_partner_id || "",
    },
    {
      键列表: ["secondaryPartnerId", "二级渠道编号", "二级分销商", "childPartnerId"],
      名称: "二级渠道商",
      当前编号: row.partner_level_code === "secondary" ? row.partner_id || "" : "",
    },
  ];
  for (const 字段 of 渠道字段) {
    const 命中键 = 字段.键列表.find((键) => Object.prototype.hasOwnProperty.call(输入, 键));
    if (!命中键) continue;
    const 提交值 = 读取文本(输入, [命中键], "");
    if (!提交值) continue;
    const 渠道 = await 查询渠道层级快照(client, 提交值);
    if (渠道?.id === 字段.当前编号) continue;
    throw new 应用错误(
      "V3_OPPORTUNITY_CHANNEL_ASSIGNMENT_FORBIDDEN",
      `渠道账号不能调整商机的${字段.名称}，只能维护本商机的区管销售。`,
      403,
    );
  }

  const 员工键 = ["ownerUserId", "assignedStaffId", "assignedStaffUserId", "跟进员工编号"].find(
    (键) => Object.prototype.hasOwnProperty.call(输入, 键),
  );
  if (!员工键) return;
  const 提交员工 = 读取文本(输入, [员工键], "");
  if (!提交员工) return;
  const 员工编号 = await 查询账号编号(client, 提交员工);
  if (员工编号 && 员工编号 === (row.owner_user_id || "")) return;
  throw new 应用错误(
    "V3_OPPORTUNITY_CHANNEL_ASSIGNMENT_FORBIDDEN",
    "渠道账号不能调整商机的跟进员工，只能维护本商机的区管销售。",
    403,
  );
}

function 是否渠道业务角色(用户: 业务用户上下文 | null): boolean {
  return Boolean(
    用户 &&
    (用户.roleCode === "partner_admin" ||
      用户.roleCode === "staff" ||
      用户.dataScopeCode === "partner"),
  );
}

async function 校验区管销售账号(
  client: PoolClient,
  用户编号: string,
  区域编号: string | null,
): Promise<{
  userId: string;
  username: string;
  displayName: string;
  regionId: string;
  regionName: string;
}> {
  const 有效用户编号 = String(用户编号 || "").trim();
  const 有效区域编号 = (await 规整启用区域编号(client, 区域编号)) || null;
  if (!有效用户编号) {
    throw new 应用错误(
      "V3_OPPORTUNITY_REGION_MANAGER_REQUIRED",
      "请选择区管销售后再提交商机。",
      400,
    );
  }
  const result = await client.query<{
    user_id: string;
    username: string;
    display_name: string | null;
    region_id: string | null;
    region_name: string | null;
  }>(
    `
    SELECT u.id::text AS user_id, u.username::text AS username, u.display_name,
      u.region_id::text AS region_id, reg.region_name
    FROM iam.users u
    JOIN iam.user_roles ur ON ur.user_id = u.id
    JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
    LEFT JOIN org.regions reg ON reg.id = u.region_id
    WHERE u.status_code = 'active'
      AND r.role_code = 'region_manager'
      AND (u.id::text = $1 OR u.username::text = $1)
      AND ($2::uuid IS NULL OR u.region_id = $2::uuid)
      AND NOT EXISTS (
        SELECT 1
        FROM iam.user_roles super_role
        JOIN iam.roles superadmin_role ON superadmin_role.id = super_role.role_id
        WHERE super_role.user_id = u.id
          AND superadmin_role.status_code = 'active'
          AND superadmin_role.role_code = 'superadmin'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM channel.partner_members member
        WHERE member.user_id = u.id
          AND member.status_code = 'active'
          AND member.ended_at IS NULL
      )
    LIMIT 1
    `,
    [有效用户编号, 有效区域编号],
  );
  const row = result.rows[0];
  if (!row || !row.region_id) {
    throw new 应用错误(
      "V3_OPPORTUNITY_REGION_MANAGER_INVALID",
      "所选区管销售不属于商机所属区域、未配置所属区域或账号已停用，请重新选择。",
      400,
    );
  }
  return {
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name || row.username,
    regionId: row.region_id,
    regionName: row.region_name || "",
  };
}

interface 客户报备冲突记录 {
  id: string;
  customer_name: string;
  credit_code: string | null;
  registration_no: string | null;
  status_code: string | null;
  conflict_fields: string[];
}

interface 客户重复报备审计详情 {
  conflict: {
    conflictCustomerId: string;
    conflictCustomerName: string;
    conflictCreditCode: string;
    conflictRegistrationNo: string;
    conflictStatus: string;
    conflictFields: string[];
  };
  submission: Record<string, unknown>;
}

function 归一化统一社会信用代码(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

function 归一化可选日期(value: string, 字段名: string): string {
  const 日期 = value.trim();
  if (!日期) return "";
  const 匹配 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(日期);
  if (!匹配) {
    throw new 应用错误("V3_DATE_FORMAT_INVALID", `${字段名}格式不正确，应为 YYYY-MM-DD。`, 400);
  }
  const [年, 月, 日] = [Number(匹配[1]), Number(匹配[2]), Number(匹配[3])];
  const 校验日期 = new Date(Date.UTC(年, 月 - 1, 日));
  if (
    校验日期.getUTCFullYear() !== 年 ||
    校验日期.getUTCMonth() !== 月 - 1 ||
    校验日期.getUTCDate() !== 日
  ) {
    throw new 应用错误("V3_DATE_INVALID", `${字段名}不是有效日期。`, 400);
  }
  return 日期;
}

function 校验订单质保日期(
  质保起始日: string,
  质保到期日: string,
  维保起始日: string,
  维保到期日: string,
): void {
  if (Boolean(质保起始日) !== Boolean(质保到期日)) {
    throw new 应用错误(
      "V3_ORDER_WARRANTY_DATE_REQUIRED",
      "质保起始日和质保到期日必须同时填写或同时留空。",
      400,
    );
  }
  if (Boolean(维保起始日) !== Boolean(维保到期日)) {
    throw new 应用错误(
      "V3_ORDER_MAINTENANCE_DATE_REQUIRED",
      "维保起始日和维保到期日必须同时填写或同时留空。",
      400,
    );
  }
  if (质保起始日 && 质保到期日 && 质保起始日 > 质保到期日) {
    throw new 应用错误("V3_ORDER_WARRANTY_DATE_INVALID", "质保起始日不能晚于质保到期日。", 400);
  }
  if (维保起始日 && 维保到期日 && 维保起始日 > 维保到期日) {
    throw new 应用错误("V3_ORDER_MAINTENANCE_DATE_INVALID", "维保起始日不能晚于维保到期日。", 400);
  }
  if (质保到期日 && 维保起始日 && 维保起始日 <= 质保到期日) {
    throw new 应用错误("V3_ORDER_MAINTENANCE_START_INVALID", "维保起始日必须晚于质保到期日。", 400);
  }
}

interface 客户写入结果 {
  customerId: string;
  created: boolean;
  changedFields: string[];
}

async function 创建报备客户(
  client: PoolClient,
  客户名称: string,
  输入: Record<string, unknown>,
  用户: 当前业务用户 | null,
): Promise<客户写入结果> {
  const 信用代码 = 归一化统一社会信用代码(读取文本(输入, ["creditCode", "统一社会信用代码"], ""));
  const 新增结果 = await client.query<{ id: string }>(
    `
    INSERT INTO crm.customers (customer_name, normalized_name, credit_code, status_code, extra_json)
    VALUES ($1, $2, NULLIF($3, ''), 'active', $4::jsonb)
    ON CONFLICT (normalized_name) WHERE status_code <> 'merged' AND deleted_at IS NULL DO NOTHING
    RETURNING id::text AS id
    `,
    [客户名称, 归一化名称(客户名称), 信用代码, JSON.stringify(输入)],
  );
  const 新增编号 = 新增结果.rows[0]?.id;
  if (新增编号) {
    await 写入客户Webhook事件(client, {
      eventType: "crm.customer.created",
      customerId: 新增编号,
      user: 用户,
      changeReason: "客户报备创建客户档案",
    });
    return { customerId: 新增编号, created: true, changedFields: [] };
  }

  const 已有结果 = await client.query<{ id: string }>(
    `
    SELECT id::text AS id
    FROM crm.customers
    WHERE normalized_name = $1 AND status_code <> 'merged' AND deleted_at IS NULL
    LIMIT 1
    FOR UPDATE
    `,
    [归一化名称(客户名称)],
  );
  const customerId = 已有结果.rows[0]?.id;
  if (!customerId) {
    throw new 应用错误("V3_CUSTOMER_WRITE_FAILED", "客户档案写入失败，请稍后重试。", 500);
  }
  const 变更前 = await 读取客户Webhook数据(client, customerId);
  await client.query(
    `
    UPDATE crm.customers
    SET updated_at = now(),
        credit_code = COALESCE(NULLIF($2, ''), credit_code),
        extra_json = extra_json || $3::jsonb
    WHERE id = $1::uuid AND status_code <> 'merged' AND deleted_at IS NULL
    `,
    [customerId, 信用代码, JSON.stringify(输入)],
  );
  const 变更后 = await 读取客户Webhook数据(client, customerId);
  const changedFields = 变更前 && 变更后 ? 比较客户Webhook变更字段(变更前, 变更后) : [];
  if (changedFields.length) {
    await 写入客户Webhook事件(client, {
      eventType: "crm.customer.updated",
      customerId,
      user: 用户,
      changeReason: "客户报备命中已有客户并补充档案",
      changedFields,
    });
  }
  return { customerId, created: false, changedFields };
}

async function 更新报备客户(
  client: PoolClient,
  customerId: string,
  客户名称: string,
  输入: Record<string, unknown>,
  用户: 当前业务用户 | null,
): Promise<客户写入结果> {
  const 信用代码 = 归一化统一社会信用代码(读取文本(输入, ["creditCode", "统一社会信用代码"], ""));
  const 变更前 = await 读取客户Webhook数据(client, customerId);
  const result = await client.query<{ id: string }>(
    `
    UPDATE crm.customers
    SET customer_name = $2,
        normalized_name = $3,
        credit_code = NULLIF($4, ''),
        updated_at = now(),
        extra_json = extra_json || $5::jsonb
    WHERE id = $1::uuid
      AND status_code <> 'merged'
      AND deleted_at IS NULL
    RETURNING id::text AS id
    `,
    [customerId, 客户名称, 归一化名称(客户名称), 信用代码, JSON.stringify(输入)],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new 应用错误("V3_STAGE9_NOT_FOUND", "客户档案不存在或已合并。", 404);
  const 变更后 = await 读取客户Webhook数据(client, id);
  const changedFields = 变更前 && 变更后 ? 比较客户Webhook变更字段(变更前, 变更后) : [];
  if (changedFields.length) {
    await 写入客户Webhook事件(client, {
      eventType: "crm.customer.updated",
      customerId: id,
      user: 用户,
      changeReason: "客户报备资料更新",
      changedFields,
    });
  }
  return { customerId: id, created: false, changedFields };
}

async function 查询客户报备冲突(
  client: PoolClient,
  客户名称: string,
  信用代码: string,
  排除客户编号?: string,
): Promise<客户报备冲突记录 | null> {
  const result = await client.query<客户报备冲突记录>(
    `
    SELECT
      c.id::text AS id,
      c.customer_name,
      c.credit_code,
      latest.registration_no,
      latest.status_code,
      ARRAY_REMOVE(ARRAY[
        CASE WHEN c.normalized_name = $1 THEN '客户名称' END,
        CASE
          WHEN $2 <> ''
            AND UPPER(REGEXP_REPLACE(BTRIM(COALESCE(c.credit_code, '')), '\\s+', '', 'g')) = $2
          THEN '统一社会信用代码'
        END
      ], NULL)::text[] AS conflict_fields
    FROM crm.customers c
    LEFT JOIN LATERAL (
      SELECT r.registration_no, r.status_code
      FROM crm.registrations r
      WHERE r.customer_id = c.id AND r.deleted_at IS NULL
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT 1
    ) latest ON true
    WHERE c.status_code <> 'merged'
      AND c.deleted_at IS NULL
      AND ($3::uuid IS NULL OR c.id <> $3::uuid)
      AND (
        c.normalized_name = $1
        OR (
          $2 <> ''
          AND UPPER(REGEXP_REPLACE(BTRIM(COALESCE(c.credit_code, '')), '\\s+', '', 'g')) = $2
        )
      )
    ORDER BY
      CASE WHEN c.normalized_name = $1 THEN 0 ELSE 1 END,
      c.created_at ASC,
      c.id
    LIMIT 1
    `,
    [归一化名称(客户名称), 信用代码, 排除客户编号 || null],
  );
  return result.rows[0] || null;
}

function 构建报备提交快照(
  输入: Record<string, unknown>,
  用户: 当前业务用户 | null,
  上下文: 业务用户上下文 | null,
  客户名称: string,
  信用代码: string,
  报备编号?: string,
): Record<string, unknown> {
  const 附件 = Array.isArray(输入.attachments) ? 输入.attachments : [];
  return {
    customerName: 客户名称,
    creditCode: 信用代码,
    contact: 读取文本(输入, ["contact", "联系人"], ""),
    position: 读取文本(输入, ["position", "职务", "contactTitle"], ""),
    phone: 读取文本(输入, ["phone", "联系电话"], ""),
    email: 读取文本(输入, ["email", "邮箱", "联系邮箱"], ""),
    industry: 读取文本(输入, ["industry", "行业", "所属行业"], ""),
    enterpriseScale: 读取文本(输入, ["enterpriseScale", "企业规模"], ""),
    source: 读取文本(输入, ["source", "客户来源"], ""),
    address: 读取文本(输入, ["address", "注册地址"], ""),
    city: 读取文本(输入, ["city", "城市", "注册地"], ""),
    legalPerson: 读取文本(输入, ["legalPerson", "法定代表人"], ""),
    companyStatus: 读取文本(输入, ["companyStatus", "经营状态"], ""),
    hasOpportunity: 读取布尔(输入, ["hasOpportunity", "同时报备商机"], false),
    projectName: 读取文本(输入, ["projectName", "project", "项目名称"], ""),
    endpointRange: 读取文本(输入, ["endpointRange", "预计端点范围", "预计端点数量"], ""),
    protectDays: 读取报备保护天数(输入),
    projectNotes: 读取文本(输入, ["projectNotes", "notes", "项目备注", "项目需求说明"], ""),
    registrationId: 报备编号 || 读取文本(输入, ["registrationId", "报备编号"], ""),
    partnerName:
      读取文本(输入, ["partnerName", "assignedPartnerName"], "") || 上下文?.partnerName || "",
    region: 读取文本(输入, ["region", "区域"], "") || 上下文?.regionName || "",
    submittedByUserId: 上下文?.userId || 用户?.userId || "",
    submittedByUsername: 上下文?.username || 用户?.username || "",
    submittedByName: 上下文?.displayName || 用户?.displayName || "",
    attachmentNames: 附件
      .map((项) =>
        项 && typeof 项 === "object"
          ? 读取文本(项 as Record<string, unknown>, ["文件名", "name"], "")
          : "",
      )
      .filter(Boolean),
  };
}

function 构建客户重复报备错误(
  输入: Record<string, unknown>,
  用户: 当前业务用户 | null,
  上下文: 业务用户上下文 | null,
  客户名称: string,
  信用代码: string,
  冲突客户: 客户报备冲突记录,
  报备编号?: string,
): 应用错误 {
  const 冲突字段 = 冲突客户.conflict_fields.length
    ? 冲突客户.conflict_fields
    : ["客户名称或统一社会信用代码"];
  const 说明 = `客户报备的${冲突字段.join("、")}与现有客户「${冲突客户.customer_name}」重复，不能重复报备。`;
  return new 应用错误("V3_CUSTOMER_DUPLICATE_CONFLICT", 说明, 409, {
    conflict: {
      conflictCustomerId: 冲突客户.id,
      conflictCustomerName: 冲突客户.customer_name,
      conflictCreditCode: 冲突客户.credit_code || "",
      conflictRegistrationNo: 冲突客户.registration_no || "",
      conflictStatus: 冲突客户.status_code || "",
      conflictFields: 冲突字段,
    },
    submission: 构建报备提交快照(输入, 用户, 上下文, 客户名称, 信用代码, 报备编号),
  } satisfies 客户重复报备审计详情);
}

async function 尝试写入客户重复报备审计(
  db: 数据库执行器,
  error: unknown,
  用户: 当前业务用户 | null,
  上下文: 业务用户上下文 | null,
): Promise<void> {
  if (!(error instanceof 应用错误) || error.code !== "V3_CUSTOMER_DUPLICATE_CONFLICT") return;
  const 详情 = error.details as 客户重复报备审计详情 | undefined;
  if (!详情?.conflict || !详情.submission) return;
  const 提交快照 = 详情.submission;
  await 写入审计日志(db, {
    用户,
    操作者编号: 上下文?.userId || 用户?.userId,
    模块: "registration",
    动作: "customer_duplicate_conflict",
    对象类型: "customer",
    对象编号: 详情.conflict.conflictCustomerId,
    对象名称: 详情.conflict.conflictCustomerName,
    结果: "failed",
    说明: `客户报备被拦截：${详情.conflict.conflictFields.join("、")}与现有客户「${详情.conflict.conflictCustomerName}」重复。`,
    变更前: 详情.conflict,
    变更后: 提交快照,
  });
}

async function 记录客户重复报备放行审计(
  db: 数据库执行器,
  输入: Record<string, unknown>,
  用户: 当前业务用户 | null,
  上下文: 业务用户上下文 | null,
  客户名称: string,
  信用代码: string,
  冲突客户: 客户报备冲突记录,
  报备编号?: string,
): Promise<void> {
  const 冲突字段 = 冲突客户.conflict_fields.length
    ? 冲突客户.conflict_fields
    : ["客户名称或统一社会信用代码"];
  await 写入审计日志(db, {
    用户,
    操作者编号: 上下文?.userId || 用户?.userId,
    模块: "registration",
    动作: "customer_duplicate_conflict",
    对象类型: "customer",
    对象编号: 冲突客户.id,
    对象名称: 冲突客户.customer_name,
    结果: "warning",
    说明: `客户报备的${冲突字段.join("、")}与现有客户「${冲突客户.customer_name}」重复，按临时策略放行，未拦截。`,
    变更前: {
      conflictCustomerId: 冲突客户.id,
      conflictCustomerName: 冲突客户.customer_name,
      conflictCreditCode: 冲突客户.credit_code || "",
      conflictRegistrationNo: 冲突客户.registration_no || "",
      conflictStatus: 冲突客户.status_code || "",
      conflictFields: 冲突字段,
    },
    变更后: 构建报备提交快照(输入, 用户, 上下文, 客户名称, 信用代码, 报备编号),
    附加: { duplicatePolicy: "warn_only" },
  });
}

function 校验报备商机输入(输入: Record<string, unknown>, 同时报备商机: boolean): void {
  if (!同时报备商机) return;
  const 项目名称 = 读取文本(输入, ["projectName", "project", "项目名称"], "");
  const 端点范围 = 读取文本(输入, ["endpointRange", "预计端点范围", "预计端点数量"], "");
  if (!项目名称) {
    throw new 应用错误(
      "V3_REGISTRATION_PROJECT_NAME_REQUIRED",
      "同时报备商机时必须填写项目名称。",
      400,
    );
  }
  if (!端点范围) {
    throw new 应用错误(
      "V3_REGISTRATION_ENDPOINT_RANGE_REQUIRED",
      "同时报备商机时必须选择预计端点范围。",
      400,
    );
  }
  if (!读取区管销售编号(输入)) {
    throw new 应用错误(
      "V3_REGISTRATION_REGION_MANAGER_REQUIRED",
      "同时报备商机时必须选择区管销售。",
      400,
    );
  }
}

interface 来源线索快照 {
  id: string;
  leadNo: string;
  leadName: string;
  leadTypeCode: string;
}

/** 从报备或商机入参中解析来源线索，同时兼容线索 UUID 与业务编号。 */
async function 解析来源线索(
  client: PoolClient,
  数据: Record<string, unknown>,
): Promise<来源线索快照 | null> {
  const 线索标识 = 读取文本(数据, ["leadId", "sourceLeadId", "leadNo", "来源线索"], "");
  if (!线索标识) return null;
  const result = await client.query<{
    id: string;
    lead_no: string | null;
    lead_name: string;
    lead_type_code: string;
  }>(
    `
    SELECT lead.id::text AS id, lead.lead_no, lead.lead_name, lead.lead_type_code
    FROM crm.leads lead
    WHERE lead.id::text = $1 OR lead.lead_no = $1
    LIMIT 1
    `,
    [线索标识],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    leadNo: row.lead_no || row.id,
    leadName: row.lead_name,
    leadTypeCode: row.lead_type_code,
  };
}

async function 自动创建报备商机(
  client: PoolClient,
  参数: {
    报备编号: string;
    客户编号?: string;
    客户名称?: string;
    渠道编号?: string | null;
    负责人编号?: string | null;
    区域编号?: string | null;
    报备数据?: Record<string, unknown>;
    用户: 当前业务用户 | null;
  },
): Promise<string | null> {
  const 报备结果 = await client.query<{
    id: string;
    customer_id: string;
    customer_name: string;
    partner_id: string | null;
    owner_user_id: string | null;
    region_id: string | null;
    status_code: string;
    extra_json: Record<string, unknown>;
  }>(
    `
    SELECT r.id::text AS id, r.customer_id::text AS customer_id, c.customer_name,
      r.partner_id::text AS partner_id, r.owner_user_id::text AS owner_user_id,
      r.region_id::text AS region_id, r.status_code, r.extra_json
    FROM crm.registrations r
    JOIN crm.customers c ON c.id = r.customer_id
    WHERE r.id = $1::uuid
    LIMIT 1
    FOR UPDATE OF r
    `,
    [参数.报备编号],
  );
  const 报备 = 报备结果.rows[0];
  if (!报备 || 报备.status_code !== "approved") return null;
  const 数据 = { ...报备.extra_json, ...(参数.报备数据 || {}) };
  if (!读取布尔(数据, ["hasOpportunity", "同时报备商机"], false)) return null;
  const 来源线索 = await 解析来源线索(client, 数据);
  const 已转换编号 = 读取文本(报备.extra_json, ["convertedOpportunityId"], "");
  if (已转换编号) {
    const 已有 = await client.query<{ id: string }>(
      "SELECT id::text AS id FROM crm.opportunities WHERE id::text = $1 LIMIT 1",
      [已转换编号],
    );
    if (已有.rows[0]?.id) return 已有.rows[0].id;
  }
  const 已有商机 = await client.query<{ id: string; source_lead_id: string | null }>(
    `
    SELECT id::text AS id, source_lead_id::text AS source_lead_id
    FROM crm.opportunities
    WHERE registration_id = $1::uuid
       OR ($2::uuid IS NOT NULL AND source_lead_id = $2::uuid)
    ORDER BY created_at ASC, id ASC
    LIMIT 1
    `,
    [报备.id, 来源线索?.id || null],
  );
  if (已有商机.rows[0]?.id) {
    const opportunityId = 已有商机.rows[0].id;
    await client.query(
      `
      UPDATE crm.registrations
      SET extra_json = extra_json || $2::jsonb, updated_at = now(), row_version = row_version + 1
      WHERE id = $1::uuid AND COALESCE(extra_json->>'convertedOpportunityId', '') = ''
      `,
      [
        报备.id,
        JSON.stringify({
          convertedOpportunityId: opportunityId,
          convertedAt: new Date().toISOString(),
        }),
      ],
    );
    return opportunityId;
  }
  const 项目名称 = 读取文本(数据, ["projectName", "project", "项目名称"], "");
  const 端点范围 = 读取文本(数据, ["endpointRange", "预计端点范围", "预计端点数量"], "");
  // 历史报备可能只保存 hasOpportunity 而未保存项目信息，不阻断历史审核，也不凭空生成商机。
  if (!项目名称 || !端点范围) return null;
  const 商机编号 = await 生成业务编号(client, "opportunity");
  const 阶段 = "registered";
  const 金额 = 读取数字(数据, ["estimatedAmt", "amount", "预计金额"], 0);
  const 客户编号 = 报备.customer_id || 参数.客户编号;
  const 渠道编号 = 报备.partner_id || 参数.渠道编号 || null;
  const 负责人编号 = 报备.owner_user_id || 参数.负责人编号 || null;
  let 区域编号 = 报备.region_id || 参数.区域编号 || null;
  const 区管销售 = await 校验区管销售账号(client, 读取区管销售编号(数据), 区域编号);
  if (!区域编号 && 区管销售.regionId) {
    区域编号 = 区管销售.regionId;
    await client.query(
      `
      UPDATE crm.registrations
      SET region_id = $2::uuid, updated_at = now(), row_version = row_version + 1
      WHERE id = $1::uuid AND region_id IS NULL
      `,
      [报备.id, 区域编号],
    );
  }
  const 渠道 = 渠道编号 ? await 查询渠道层级快照(client, 渠道编号) : null;
  const 一级渠道编号 =
    渠道?.level === "secondary"
      ? (await 查询一级渠道关系(client, 渠道.id))?.id || null
      : 渠道?.level === "primary"
        ? 渠道.id
        : null;
  const 操作人编号 = await 查询操作人编号(client, 参数.用户);
  const 商机结果 = await client.query<{ id: string }>(
    `
    INSERT INTO crm.opportunities (
      opportunity_no, customer_id, registration_id, source_lead_id, partner_id, owner_user_id,
      region_id, assigned_region_manager_user_id, primary_partner_id,
      stage_code, raw_stage_name, status_code, expected_amount,
      created_at, updated_at, extra_json
    )
    VALUES (
      $1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::uuid,
      $9::uuid, $10, $10, 'active', $11, now(), now(), $12::jsonb
    )
    RETURNING id::text AS id
    `,
    [
      商机编号,
      客户编号,
      报备.id,
      来源线索?.id || null,
      渠道编号,
      负责人编号,
      区域编号,
      区管销售.userId,
      一级渠道编号,
      阶段,
      金额,
      JSON.stringify({
        ...数据,
        id: 商机编号,
        name: 项目名称,
        opportunityName: 项目名称,
        customer: 报备.customer_name,
        customerName: 报备.customer_name,
        partnerId: 渠道编号 || "",
        assignedPartnerId: 渠道编号 || "",
        assignedRegionManagerUserId: 区管销售.userId,
        assignedRegionManagerName: 区管销售.displayName,
        primaryPartnerId: 一级渠道编号 || "",
        secondaryPartnerId: 渠道?.level === "secondary" ? 渠道.id : "",
        secondaryPartnerName: 渠道?.level === "secondary" ? 渠道.name : "",
        ownerUserId: 负责人编号 || "",
        assignedStaffId: 负责人编号 || "",
        regionId: 区域编号 || "",
        region: 读取文本(数据, ["region", "区域"], ""),
        registrationId: 报备.id,
        leadId: 来源线索?.id || 读取文本(数据, ["leadId", "sourceLeadId"], ""),
        leadNo: 来源线索?.leadNo || 读取文本(数据, ["leadNo"], ""),
        leadName: 来源线索?.leadName || 读取文本(数据, ["leadName"], ""),
        leadTypeCode: 来源线索?.leadTypeCode || 读取文本(数据, ["leadTypeCode"], ""),
        sourceLeadId: 来源线索?.id || "",
        sourceLeadNo: 来源线索?.leadNo || "",
        sourceLeadName: 来源线索?.leadName || "",
        stage: 阶段,
        source: 读取文本(数据, ["source", "客户来源", "商机来源"], ""),
        endpoints: 端点范围,
        expectedClose: 读取文本(数据, ["signDate", "预计签约日期", "expectedClose"], ""),
        projectNotes: 读取文本(数据, ["projectNotes", "notes", "项目备注"], ""),
        createdFromRegistration: true,
        createdByName: 参数.用户?.displayName || "系统",
      }),
    ],
  );
  const 商机编号结果 = 读取返回编号(商机结果.rows[0]);
  await 写入商机Webhook事件(client, {
    eventType: "crm.opportunity.created",
    opportunityId: 商机编号结果,
    user: 参数.用户,
    changeReason: "客户报备审批通过后自动创建商机",
  });
  await client.query(
    `
    UPDATE crm.registrations
    SET extra_json = extra_json || $2::jsonb, updated_at = now(), row_version = row_version + 1
    WHERE id = $1::uuid
    `,
    [
      报备.id,
      JSON.stringify({
        convertedOpportunityId: 商机编号结果,
        convertedAt: new Date().toISOString(),
        opportunityName: 项目名称,
      }),
    ],
  );
  await client.query(
    `
    INSERT INTO crm.registration_events (
      registration_id, event_code, from_status_code, to_status_code, actor_user_id, reason, extra_json
    )
    VALUES ($1::uuid, 'opportunity_created', 'approved', 'approved', $2::uuid, '报备审核通过后自动创建商机', $3::jsonb)
    `,
    [
      报备.id,
      操作人编号,
      JSON.stringify({
        opportunityId: 商机编号结果,
        opportunityName: 项目名称,
        leadId: 来源线索?.id || "",
        leadNo: 来源线索?.leadNo || "",
      }),
    ],
  );
  if (来源线索) {
    await client.query(
      `
      UPDATE crm.leads
      SET extra_json = extra_json || $2::jsonb, updated_at = now(), row_version = row_version + 1
      WHERE id = $1::uuid
      `,
      [
        来源线索.id,
        JSON.stringify({
          convertedCustomerId: 客户编号 || "",
          convertedOpportunityId: 商机编号结果,
          convertedOpportunityNo: 商机编号,
          convertedAt: new Date().toISOString(),
        }),
      ],
    );
    await client.query(
      `
      INSERT INTO crm.lead_events (
        lead_id, event_code, from_status_code, to_status_code, actor_user_id, reason, extra_json
      )
      VALUES ($1::uuid, 'lead.opportunity_created', 'converted', 'converted', $2::uuid,
        '客户报备审批通过后自动生成商机', $3::jsonb)
      `,
      [
        来源线索.id,
        操作人编号 || null,
        JSON.stringify({
          opportunityId: 商机编号结果,
          opportunityNo: 商机编号,
          opportunityName: 项目名称,
          registrationId: 报备.id,
        }),
      ],
    );
  }
  await 写入审计日志(client, {
    用户: 参数.用户,
    操作者编号: 操作人编号 || undefined,
    模块: "opportunities",
    动作: "create_from_registration",
    对象类型: "opportunity",
    对象编号: 商机编号结果,
    对象名称: 项目名称,
    结果: "success",
    说明: `客户报备「${报备.id}」审核通过后自动创建商机「${项目名称}」${来源线索 ? `，来源线索「${来源线索.leadNo}」` : ""}。`,
    变更后: {
      opportunityNo: 商机编号,
      opportunityName: 项目名称,
      registrationId: 报备.id,
      customerName: 报备.customer_name,
      sourceLeadId: 来源线索?.id || "",
      sourceLeadNo: 来源线索?.leadNo || "",
      sourceLeadName: 来源线索?.leadName || "",
      regionManagerUserId: 区管销售.userId,
      regionManagerName: 区管销售.displayName,
      endpointRange: 端点范围,
      protectDays: 读取报备保护天数(数据),
    },
  });
  return 商机编号结果;
}

async function 应用订单质保自动日期(client: PoolClient, 订单编号: string): Promise<void> {
  const result = await client.query<{
    quote_id: string | null;
    warranty_manual_override: boolean;
    warranty_years: number | string;
    procurement_maintenance_years: number | string;
    confirmed_date: string;
  }>(
    `
    SELECT
      o.quote_id::text AS quote_id,
      o.warranty_manual_override,
      COALESCE(latest.warranty_years, 3) AS warranty_years,
      COALESCE(latest.procurement_maintenance_years, 0) AS procurement_maintenance_years,
      (now() AT TIME ZONE 'Asia/Shanghai')::date::text AS confirmed_date
    FROM crm.orders o
    LEFT JOIN LATERAL (
      SELECT qpc.warranty_years, qpc.procurement_maintenance_years
      FROM crm.quote_profit_calculations qpc
      WHERE qpc.quote_id = o.quote_id
      ORDER BY qpc.calculation_version DESC, qpc.created_at DESC
      LIMIT 1
    ) latest ON true
    WHERE o.id = $1::uuid
    LIMIT 1
    `,
    [订单编号],
  );
  const 订单 = result.rows[0];
  if (!订单 || 订单.warranty_manual_override) return;
  const 质保年限 = Math.max(1, Math.min(20, Math.trunc(Number(订单.warranty_years) || 3)));
  const 维保年限 = Math.max(
    0,
    Math.min(20, Math.trunc(Number(订单.procurement_maintenance_years) || 0)),
  );
  const 质保起始日 = 订单.confirmed_date;
  const 质保到期日 = 加年减一日(质保起始日, 质保年限);
  const 维保起始日 = 加自然日(质保到期日, 1);
  const 维保到期日 = 维保年限 > 0 ? 加年减一日(维保起始日, 维保年限) : "";
  await client.query(
    `
    UPDATE crm.orders
    SET warranty_start_date = $2::date,
        warranty_end_date = $3::date,
        maintenance_start_date = CASE WHEN $5::date IS NULL THEN NULL ELSE $4::date END,
        maintenance_end_date = $5::date,
        warranty_manual_override = false,
        warranty_updated_at = now(),
        updated_at = now(),
        extra_json = extra_json || $6::jsonb
    WHERE id = $1::uuid
      AND warranty_manual_override = false
    `,
    [
      订单编号,
      质保起始日,
      质保到期日,
      维保年限 > 0 ? 维保起始日 : null,
      维保年限 > 0 ? 维保到期日 : null,
      JSON.stringify({
        warrantyStartDate: 质保起始日,
        warrantyEndDate: 质保到期日,
        maintenanceStartDate: 维保年限 > 0 ? 维保起始日 : "",
        maintenanceEndDate: 维保到期日,
        warrantyManualOverride: false,
      }),
    ],
  );
}

function 加自然日(value: string, days: number): string {
  const 日期 = new Date(`${value}T00:00:00Z`);
  日期.setUTCDate(日期.getUTCDate() + days);
  return 日期.toISOString().slice(0, 10);
}

function 加年减一日(value: string, years: number): string {
  const 日期 = new Date(`${value}T00:00:00Z`);
  日期.setUTCFullYear(日期.getUTCFullYear() + years);
  日期.setUTCDate(日期.getUTCDate() - 1);
  return 日期.toISOString().slice(0, 10);
}

async function 查询或创建客户(
  client: PoolClient,
  客户名称: string,
  输入: Record<string, unknown>,
  用户: 当前业务用户 | null,
): Promise<客户写入结果> {
  const normalized = 归一化名称(客户名称);
  const 新增结果 = await client.query<{ id: string }>(
    `
    INSERT INTO crm.customers (customer_name, normalized_name, credit_code, status_code, extra_json)
    VALUES ($1, $2, $3, 'active', $4::jsonb)
    ON CONFLICT (normalized_name) WHERE status_code <> 'merged' AND deleted_at IS NULL DO NOTHING
    RETURNING id
    `,
    [
      客户名称,
      normalized,
      读取文本(输入, ["creditCode", "统一社会信用代码"], ""),
      JSON.stringify(输入),
    ],
  );
  const 新增编号 = 新增结果.rows[0]?.id;
  if (新增编号) {
    await 写入客户Webhook事件(client, {
      eventType: "crm.customer.created",
      customerId: 新增编号,
      user: 用户,
      changeReason: "商机创建客户档案",
    });
    return { customerId: 新增编号, created: true, changedFields: [] };
  }

  const 已有结果 = await client.query<{ id: string }>(
    `
    SELECT id::text AS id
    FROM crm.customers
    WHERE normalized_name = $1 AND status_code <> 'merged' AND deleted_at IS NULL
    LIMIT 1
    FOR UPDATE
    `,
    [normalized],
  );
  const customerId = 已有结果.rows[0]?.id;
  if (!customerId) {
    throw new 应用错误("V3_CUSTOMER_WRITE_FAILED", "客户档案写入失败，请稍后重试。", 500);
  }
  const 变更前 = await 读取客户Webhook数据(client, customerId);
  await client.query(
    `
    UPDATE crm.customers
    SET updated_at = now(), extra_json = extra_json || $2::jsonb
    WHERE id = $1::uuid AND status_code <> 'merged' AND deleted_at IS NULL
    `,
    [customerId, JSON.stringify(输入)],
  );
  const 变更后 = await 读取客户Webhook数据(client, customerId);
  const changedFields = 变更前 && 变更后 ? 比较客户Webhook变更字段(变更前, 变更后) : [];
  if (changedFields.length) {
    await 写入客户Webhook事件(client, {
      eventType: "crm.customer.updated",
      customerId,
      user: 用户,
      changeReason: "商机维护客户档案",
      changedFields,
    });
  }
  return { customerId, created: false, changedFields };
}

async function 查询渠道编号(client: PoolClient, 输入编号: string): Promise<string | null> {
  if (!输入编号.trim()) return null;
  const result = await client.query<{ id: string }>(
    `
    SELECT id::text AS id
    FROM channel.partners
    WHERE status_code = 'active'
      AND (
        id::text = $1
       OR v2_source_id = $1
       OR partner_code = $1
       OR partner_name = $1
       OR extra_json->>'id' = $1
       OR extra_json->>'partnerId' = $1
      )
    ORDER BY created_at
    LIMIT 1
    `,
    [输入编号],
  );
  return result.rows[0]?.id || null;
}

async function 查询账号编号(client: PoolClient, 输入编号: string): Promise<string | null> {
  if (!输入编号.trim()) return null;
  const result = await client.query<{ id: string }>(
    `
    SELECT id::text AS id
    FROM iam.users
    WHERE id::text = $1
       OR v2_source_id = $1
       OR username::text = $1
       OR display_name = $1
       OR extra_json->>'id' = $1
       OR extra_json->>'userId' = $1
    ORDER BY created_at
    LIMIT 1
    `,
    [输入编号],
  );
  return result.rows[0]?.id || null;
}

async function 必须查询渠道编号(client: PoolClient, 输入编号: string): Promise<string> {
  const id = await 查询渠道编号(client, 输入编号);
  if (!id) throw new 应用错误("V3_BUSINESS_PARTNER_NOT_FOUND", "所选渠道商不存在。", 400);
  return id;
}

async function 必须查询账号编号(client: PoolClient, 输入编号: string): Promise<string> {
  const id = await 查询账号编号(client, 输入编号);
  if (!id) throw new 应用错误("V3_BUSINESS_USER_NOT_FOUND", "所选跟进员工不存在。", 400);
  return id;
}

async function 查询渠道快照(
  client: PoolClient,
  id: string,
): Promise<{ id: string; name: string; regionId: string; regionName: string } | null> {
  const result = await client.query<{
    id: string;
    name: string;
    region_id: string | null;
    region_name: string | null;
  }>(
    `
    SELECT p.id::text AS id, p.partner_name AS name,
      p.region_id::text AS region_id, reg.region_name
    FROM channel.partners p
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    WHERE p.id::text = $1 OR p.v2_source_id = $1 OR p.partner_code = $1 OR p.extra_json->>'id' = $1
    LIMIT 1
    `,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    regionId: row.region_id || "",
    regionName: row.region_name || "",
  };
}

async function 校验渠道可新增业务(
  client: PoolClient,
  渠道编号列表: Array<string | null | undefined>,
): Promise<void> {
  const 编号集合 = [
    ...new Set(渠道编号列表.map((编号) => String(编号 || "").trim()).filter(Boolean)),
  ];
  if (!编号集合.length) return;
  const result = await client.query<{ partner_name: string }>(
    `
    SELECT p.partner_name
    FROM channel.partners p
    WHERE p.cooperation_status_code = 'deprecated'
      AND p.deleted_at IS NULL
      AND (
        p.id::text = ANY($1::text[])
        OR p.v2_source_id = ANY($1::text[])
        OR p.partner_code = ANY($1::text[])
        OR COALESCE(p.extra_json->>'id', '') = ANY($1::text[])
      )
    ORDER BY p.updated_at DESC
    LIMIT 1
    `,
    [编号集合],
  );
  const 已弃用 = result.rows[0];
  if (已弃用) {
    throw new 应用错误(
      "V3_PARTNER_DEPRECATED",
      `渠道商“${已弃用.partner_name}”已弃用，不能新增客户、商机、报价或订单。`,
      409,
    );
  }
}

async function 查询账号快照(
  client: PoolClient,
  id: string,
): Promise<{ id: string; name: string } | null> {
  const result = await client.query<{ id: string; display_name: string }>(
    `
    SELECT id::text AS id, display_name
    FROM iam.users
    WHERE id::text = $1
       OR v2_source_id = $1
       OR username::text = $1
       OR extra_json->>'id' = $1
       OR extra_json->>'userId' = $1
    LIMIT 1
    `,
    [id],
  );
  const row = result.rows[0];
  return row ? { id: row.id, name: row.display_name } : null;
}

async function 查询账号首个渠道(
  client: PoolClient,
  userId: string,
): Promise<{ id: string; name: string } | null> {
  const result = await client.query<{ id: string; name: string }>(
    `
    SELECT p.id::text AS id, p.partner_name AS name
    FROM channel.partner_members pm
    JOIN channel.partners p ON p.id = pm.partner_id
    WHERE pm.user_id = $1::uuid
      AND pm.status_code = 'active'
      AND pm.archived_at IS NULL
      AND p.status_code = 'active'
    ORDER BY pm.started_at DESC
    LIMIT 1
    `,
    [userId],
  );
  return result.rows[0] || null;
}

async function 是否渠道成员(
  client: PoolClient,
  partnerId: string,
  userId: string,
): Promise<boolean> {
  const result = await client.query<{ exists: boolean }>(
    `
    SELECT EXISTS (
      SELECT 1
      FROM channel.partner_members
      WHERE partner_id = $1::uuid
        AND user_id = $2::uuid
        AND status_code = 'active'
        AND archived_at IS NULL
    ) AS exists
    `,
    [partnerId, userId],
  );
  return Boolean(result.rows[0]?.exists);
}

async function 查询区域快照(
  client: PoolClient,
  id: string,
): Promise<{ id: string; name: string } | null> {
  const result = await client.query<{ id: string; region_name: string }>(
    `
    SELECT id::text AS id, region_name
    FROM org.regions
    WHERE id::text = $1 OR region_code = $1 OR region_name = $1
    ORDER BY CASE WHEN status_code = 'active' THEN 0 ELSE 1 END, region_level DESC, id
    LIMIT 1
    `,
    [id],
  );
  const row = result.rows[0];
  return row ? { id: row.id, name: row.region_name } : null;
}

/**
 * 历史迁移可能留下同名的启用区域与停用区域。
 * 对仍指向停用区域的业务记录，按唯一同名启用区域兜底；无法唯一匹配时保持原编号，避免误改其他区域数据。
 */
async function 规整启用区域编号(
  执行器: Pool | PoolClient,
  区域编号: string | null,
): Promise<string | null> {
  const 有效区域编号 = String(区域编号 || "").trim();
  if (!有效区域编号) return null;
  const 当前结果 = await 执行器.query<{
    id: string;
    region_name: string;
    status_code: string;
  }>(
    `
    SELECT id::text AS id, region_name, status_code
    FROM org.regions
    WHERE id::text = $1
    LIMIT 1
    `,
    [有效区域编号],
  );
  const 当前 = 当前结果.rows[0];
  if (!当前) return 有效区域编号;
  if (当前.status_code !== "disabled") return 当前.id;
  const 同名结果 = await 执行器.query<{
    id: string;
    region_name: string;
    status_code: string;
  }>(
    `
    SELECT id::text AS id, region_name, status_code
    FROM org.regions
    WHERE status_code = 'active'
      AND region_name = $1
    ORDER BY region_level DESC, id
    LIMIT 2
    `,
    [当前.region_name],
  );
  return (
    选择启用同名区域(
      { id: 当前.id, regionName: 当前.region_name, statusCode: 当前.status_code },
      同名结果.rows.map((行) => ({
        id: 行.id,
        regionName: 行.region_name,
        statusCode: 行.status_code,
      })),
    ) || 有效区域编号
  );
}

async function 查询区域编号(client: PoolClient, 输入名称: string): Promise<string | null> {
  if (!输入名称.trim()) return null;
  const result = await client.query<{ id: string }>(
    `
    SELECT id::text AS id
    FROM org.regions
    WHERE region_name = $1 OR region_code = $1 OR id::text = $1
    ORDER BY CASE WHEN status_code = 'active' THEN 0 ELSE 1 END, region_level DESC, id
    LIMIT 1
    `,
    [输入名称],
  );
  return result.rows[0]?.id || null;
}

function 分页列表(记录集合: 阶段9记录[], 查询: 阶段9查询参数): 阶段9列表结果 {
  const keyword = (查询.keyword || "").trim().toLowerCase();
  const level = (查询.level || "").trim().toLowerCase();
  const region = (查询.region || "").trim().toLowerCase();
  const filtered = 记录集合.filter((记录) => {
    const 命中关键词 =
      !keyword ||
      [记录.标题, 记录.客户名称, 记录.渠道名称, 记录.负责人, 记录.编号]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    const 命中状态 = !查询.status || 记录.状态 === 查询.status;
    const 记录级别 = 读取记录文本(记录, ["level", "级别", "等级"]).toLowerCase();
    const 记录区域 = 读取记录文本(记录, ["region", "区域", "city", "城市"]).toLowerCase();
    const 命中级别 = !level || 记录级别 === level;
    const 命中区域 = !region || 记录区域.includes(region);
    return 命中关键词 && 命中状态 && 命中级别 && 命中区域;
  });
  const start = (查询.page - 1) * 查询.pageSize;
  return {
    数据: filtered.slice(start, start + 查询.pageSize),
    分页: {
      页码: 查询.page,
      每页: 查询.pageSize,
      总数: filtered.length,
    },
  };
}

function 读取记录文本(记录: 阶段9记录, keys: string[]): string {
  const source = 记录 as unknown as Record<string, unknown>;
  for (const key of keys) {
    const value = source[key] ?? 记录.原始数据[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function 读取阶段8导出数据(): Record<string, Record<string, unknown>[]> {
  const 根目录 = 查找项目根目录();
  const 导出目录 = path.join(根目录, "tmp/stage8/v2-export-official/exported");
  const 实体 = [
    "audit_logs",
    "users",
    "partners",
    "registrations",
    "opportunities",
    "quotes",
    "orders",
    "features",
    "hardwareProducts",
    "packages",
    "implementationWorkloadRules",
    "implementationDeliveryWorkloadRules",
    "implementationWorkloadMappings",
    "pendingApprovals",
    "notifications",
    "openApiClients",
  ];
  return Object.fromEntries(实体.map((名称) => [名称, 读取实体文件(导出目录, 名称)]));
}

function 查找项目根目录(): string {
  let current = process.cwd();
  const 当前文件目录 = path.dirname(fileURLToPath(import.meta.url));
  const 候选目录 = [current, path.resolve(当前文件目录, "../../..")];
  for (const 起点 of 候选目录) {
    current = 起点;
    for (let 次数 = 0; 次数 < 8; 次数 += 1) {
      if (fs.existsSync(path.join(current, "tmp/stage8/v2-export-official/exported"))) {
        return current;
      }
      const packageJson = path.join(current, "package.json");
      if (fs.existsSync(packageJson)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(packageJson, "utf8")) as {
            workspaces?: unknown;
          };
          if (Array.isArray(parsed.workspaces)) return current;
        } catch {
          return current;
        }
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  return process.cwd();
}

function 读取实体文件(导出目录: string, 名称: string): Record<string, unknown>[] {
  const 文件名 = 名称 === "audit_logs" ? "audit-logs.ndjson" : `entities-${名称}.ndjson`;
  const 文件路径 = path.join(导出目录, 文件名);
  if (!fs.existsSync(文件路径)) return [];
  return fs
    .readFileSync(文件路径, "utf8")
    .split("\n")
    .map((行) => 行.trim())
    .filter(Boolean)
    .map((行) => {
      const record = JSON.parse(行) as {
        redactedJson?: Record<string, unknown>;
        data?: Record<string, unknown>;
      };
      return record.redactedJson || record.data || {};
    });
}

function 转报备记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("客户报备", 原始数据, {
    标题: 读取文本(原始数据, ["customer", "customerName"], "未命名客户"),
    客户名称: 读取文本(原始数据, ["customer", "customerName"], "未命名客户"),
    渠道名称: 读取文本(原始数据, ["partnerName"], ""),
    负责人: 读取文本(原始数据, ["assignedStaffName", "createdByName"], ""),
    区域: 读取文本(原始数据, ["region"], ""),
    状态: 规范报备状态(读取文本(原始数据, ["status"], "draft")),
    金额: 0,
  });
}

function 转商机记录(原始数据: Record<string, unknown>): 阶段9记录 {
  const 阶段 = 读取文本(原始数据, ["stage"], "active");
  return 基础记录("商机", 原始数据, {
    标题: 读取文本(原始数据, ["name"], 读取文本(原始数据, ["customer"], "未命名商机")),
    客户名称: 读取文本(原始数据, ["customer"], ""),
    渠道名称: 读取文本(原始数据, ["partnerName", "assignedPartnerName"], ""),
    负责人: 读取文本(原始数据, ["assignedStaffName", "owner", "createdByName"], ""),
    区域: 读取文本(原始数据, ["region"], ""),
    状态: 规范商机状态(阶段),
    状态名称: 状态中文[规范商机状态(阶段)] || 阶段,
    金额: 读取数字(原始数据, ["amount"], 0),
  });
}

function 转报价记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("报价单", 原始数据, {
    标题: 读取文本(原始数据, ["customer"], "未命名报价"),
    客户名称: 读取文本(原始数据, ["customer"], ""),
    渠道名称: 读取文本(原始数据, ["partnerName", "assignedPartnerName"], ""),
    负责人: 读取文本(原始数据, ["assignedStaffName", "createdByName"], ""),
    区域: 读取文本(原始数据, ["region"], ""),
    状态: 规范报价状态(读取文本(原始数据, ["status"], "draft")),
    金额: 读取数字(原始数据, ["total", "originalTotal"], 0),
  });
}

function 转订单记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("订单", 原始数据, {
    标题: 读取文本(原始数据, ["customer"], "未命名订单"),
    客户名称: 读取文本(原始数据, ["customer"], ""),
    渠道名称: 读取文本(原始数据, ["partnerName", "assignedPartnerName"], ""),
    负责人: 读取文本(原始数据, ["assignedStaffName", "createdByName", "lastOperatorName"], ""),
    区域: 读取文本(原始数据, ["region"], ""),
    状态: 规范订单状态(读取文本(原始数据, ["status"], "draft")),
    金额: 读取数字(原始数据, ["total"], 0),
  });
}

function 转渠道记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("渠道商", 原始数据, {
    标题: 读取文本(原始数据, ["name"], "未命名渠道"),
    渠道名称: 读取文本(原始数据, ["name"], ""),
    负责人: 读取文本(原始数据, ["contact"], ""),
    区域: 读取文本(原始数据, ["region"], ""),
    状态: 读取文本(原始数据, ["status"], "active"),
    金额: 读取数字(原始数据, ["totalAmt"], 0),
  });
}

function 转产品记录(原始数据: Record<string, unknown>, 类型: string): 阶段9记录 {
  return 基础记录(类型, 原始数据, {
    标题: 读取文本(原始数据, ["name"], "未命名产品"),
    负责人: 读取文本(原始数据, ["moduleName", "unit", "model"], ""),
    状态: 读取文本(原始数据, ["status"], "active"),
    状态名称: 读取布尔(原始数据, ["published"], false) ? "已发布" : "未发布",
    金额: 读取产品单价(原始数据, 100),
  });
}

function 转账号记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("账号", 原始数据, {
    标题: 读取文本(原始数据, ["name", "username"], "未命名账号"),
    负责人: 读取文本(原始数据, ["username"], ""),
    区域: 读取文本(原始数据, ["region", "bigRegion"], ""),
    状态: 读取文本(原始数据, ["status"], "active"),
    状态名称: 读取文本(原始数据, ["role"], ""),
  });
}

function 转审计记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("审计日志", 原始数据, {
    标题: 读取文本(原始数据, ["message", "action", "module"], "审计记录"),
    负责人: 读取文本(原始数据, ["actorName", "operatorName", "username"], ""),
    状态: 读取文本(原始数据, ["result", "resultCode"], "success"),
    状态名称: 读取文本(原始数据, ["result", "resultCode"], "success"),
  });
}

function 转开放接口记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("开放接口", 原始数据, {
    标题: 读取文本(原始数据, ["name", "appKey"], "开放接口客户端"),
    负责人: 读取文本(原始数据, ["createdByName", "boundUserId"], ""),
    状态: 读取文本(原始数据, ["status"], "active"),
  });
}

function 转工作量记录(原始数据: Record<string, unknown>, 类型: string): 阶段9记录 {
  return 基础记录(类型, 原始数据, {
    标题: 读取文本(原始数据, ["name", "ruleName", "featureName", "item"], "工作量配置"),
    负责人: 读取文本(原始数据, ["productType", "deliveryTag", "moduleName"], ""),
    状态: 读取布尔(原始数据, ["active"], true) ? "active" : "disabled",
    金额: 读取数字(原始数据, ["personDays", "workloadDays"], 0),
  });
}

async function 通知负责人转移(
  client: PoolClient,
  参数: {
    目标类型: "registration" | "opportunity";
    目标编号: string;
    目标名称: string;
    新负责人编号: string;
    操作人: 当前业务用户 | null;
  },
): Promise<void> {
  const 类型名称 = 参数.目标类型 === "registration" ? "客户" : "商机";
  await client.query(
    `
    INSERT INTO message.notifications (
      recipient_user_id, event_code, category_code, priority_code, aggregate_type,
      aggregate_id, target_action, template_version, title, body, status_code, payload_snapshot
    )
    VALUES (
      $1::uuid, $2, 'business', 'strong', $3, $4::uuid, 'view', 1,
      $5, $6, 'unread',
      jsonb_build_object(
        'targetType', $3::text,
        'targetId', $4::text,
        'actorName', $7::text
      )
    )
    `,
    [
      参数.新负责人编号,
      `crm.${参数.目标类型}.owner.transferred`,
      参数.目标类型,
      参数.目标编号,
      `${类型名称}负责人已转移`,
      `${类型名称}“${参数.目标名称}”已转移给您，请及时跟进。`,
      参数.操作人?.displayName || 参数.操作人?.username || "系统",
    ],
  );
}

function 转审核记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("审核任务", 原始数据, {
    标题: 读取文本(原始数据, ["targetName", "type"], "审核任务"),
    客户名称: 读取文本(原始数据, ["customerName", "targetName"], ""),
    渠道名称: 读取文本(原始数据, ["targetPartnerName"], ""),
    负责人: 读取文本(原始数据, ["createdBy"], ""),
    区域: 读取文本(原始数据, ["region", "bigRegion"], ""),
    状态: 规范报备状态(读取文本(原始数据, ["status"], "pending")),
  });
}

function 转通知记录(原始数据: Record<string, unknown>): 阶段9记录 {
  return 基础记录("通知", 原始数据, {
    标题: 读取文本(原始数据, ["title"], "通知"),
    负责人: 读取文本(原始数据, ["userId"], ""),
    状态: 读取布尔(原始数据, ["unread"], false) ? "unread" : "read",
  });
}

function 基础记录(
  类型: string,
  原始数据: Record<string, unknown>,
  覆盖: Partial<阶段9记录>,
): 阶段9记录 {
  const 状态 = 覆盖.状态 || 读取文本(原始数据, ["status"], "active");
  const id = 读取文本(原始数据, ["id"], "");
  return {
    id,
    编号: id,
    类型,
    标题: 覆盖.标题 || id || 类型,
    客户名称: 覆盖.客户名称 || "",
    渠道名称: 覆盖.渠道名称 || "",
    负责人: 覆盖.负责人 || "",
    区域: 覆盖.区域 || "",
    状态,
    状态名称: 覆盖.状态名称 || 状态中文[状态] || 状态,
    金额: 覆盖.金额 || 0,
    创建时间: 读取文本(原始数据, ["createdAt", "time"], ""),
    更新时间: 读取文本(原始数据, ["updatedAt", "createdAt", "time"], ""),
    原始数据,
  };
}

function 转SQL记录(row: SQL阶段9记录): 阶段9记录 {
  const 状态 = row.状态 || "";
  return {
    id: row.id,
    编号: row.编号 || row.id,
    类型: row.类型,
    标题: row.标题 || row.编号 || row.id,
    客户名称: row.客户名称 || "",
    渠道名称: row.渠道名称 || "",
    负责人: row.负责人 || "",
    区域: row.区域 || "",
    状态,
    状态名称: row.状态名称 || 状态中文[状态] || 状态,
    金额: Number(row.金额) || 0,
    创建时间: 格式化时间(row.创建时间),
    更新时间: 格式化时间(row.更新时间),
    原始数据: row.原始数据 || {},
    ...(row.开放商机扩展 ? { 商机联动: 构建开放商机联动(row, row.开放商机扩展) } : {}),
  };
}

const 开放商机业务状态名称: Record<string, string> = {
  active: "推进中",
  won: "已赢单",
  lost: "已丢单",
  cancelled: "已取消",
};

function 构建开放商机联动(row: SQL阶段9记录, extension: SQL开放商机扩展): 开放商机联动 {
  const 原始数据 = row.原始数据 || {};
  const 业务状态 = row.状态 || "";
  const 标准阶段 =
    规范开放商机阶段(业务状态) ||
    规范开放商机阶段(extension.stageCode) ||
    规范开放商机阶段(extension.stageName) ||
    规范开放商机阶段(原始数据.stage);
  const 原始业务类型 = 读取文本(原始数据, ["businessTypeCode"], "product").toLowerCase();
  const 业务类型: 业务类型代码 =
    原始业务类型 === "maintenance" || 原始业务类型 === "维保" ? "maintenance" : "product";
  const 关联产品订单 = Array.isArray(原始数据.linkedProductOrders)
    ? 原始数据.linkedProductOrders.flatMap((value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        const order = value as Record<string, unknown>;
        const 产品订单编号 = 读取文本(order, ["orderNo", "编号", "id"], "");
        if (!产品订单编号) return [];
        return [
          {
            产品订单编号,
            订单状态: 读取文本(order, ["statusCode", "状态"], ""),
            金额: 读取数字(order, ["total", "金额"], 0),
          },
        ];
      })
    : [];

  return {
    商机编号: row.编号 || row.id,
    商机名称: row.标题 || row.编号 || row.id,
    客户: {
      客户编号: extension.customerId || 读取文本(原始数据, ["customerUuid"], ""),
      客户名称: row.客户名称 || "",
      联系人: extension.contact || "",
      联系人职务: extension.contactPosition || "",
      联系电话: extension.contactPhone || "",
      联系邮箱: extension.contactEmail || "",
      注册地址: extension.registeredAddress || "",
    },
    渠道: {
      渠道编号: 读取文本(原始数据, ["partnerId", "partnerUuid"], ""),
      渠道名称: row.渠道名称 || "",
    },
    负责人: {
      负责人编号: 读取文本(
        原始数据,
        ["assignedStaffId", "assignedStaffUserId", "ownerUserUuid"],
        "",
      ),
      负责人姓名: row.负责人 || "",
    },
    区域: {
      区域编号: 读取文本(原始数据, ["regionId"], ""),
      区域名称: row.区域 || "",
    },
    业务类型编码: 业务类型,
    业务类型名称: 业务类型 === "maintenance" ? "维保" : "产品",
    标准阶段编码: 标准阶段 || "",
    标准阶段名称: 商机阶段名称(标准阶段),
    业务状态,
    业务状态名称: 开放商机业务状态名称[业务状态] || 业务状态,
    金额: Number(row.金额) || 0,
    预计签约时间: 读取文本(原始数据, ["expectedClose", "signDate"], ""),
    报备编号: 读取文本(原始数据, ["registrationNo"], ""),
    最新报价编号: 读取文本(原始数据, ["quoteNo"], ""),
    关联产品订单,
    跟进次数: Number(extension.followupCount) || 0,
    最近跟进时间: extension.latestFollowupAt || "",
    创建时间: 格式化时间(row.创建时间),
    更新时间: 格式化时间(row.更新时间),
  };
}

/** 兼容V2百分比阶段文本；仅用于开放接口展示，不改变既有阶段推进校验。 */
function 规范开放商机阶段(value: unknown) {
  const 文本 = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!文本) return null;
  if (/输单|丢单|lost/.test(文本)) return "lost";
  if (/项目取消|已取消|cancel/.test(文本)) return "cancelled";
  if (/赢单|成交|100\s*%|^100$/.test(文本)) return "won";
  if (/招投标|商务谈判|投标|bidding|negotiation|(?:^|\s)[89]0\s*%/.test(文本)) return "tender";
  if (/立项|审批|(?:^|\s)(?:60|65|70)\s*%/.test(文本)) return "project_approval";
  if (/方案|设计|技术交流|(?:^|\s)40\s*%/.test(文本)) return "customer_solution";
  if (/测试|poc|(?:^|\s)50\s*%/.test(文本)) return "poc_trial";
  if (/预算|报价|明确需求|需求|(?:^|\s)(?:20|30)\s*%/.test(文本)) return "demand_discovery";
  if (/联系上客户|客户见面|见面|有兴趣|感兴趣|(?:^|\s)10\s*%/.test(文本)) {
    return /联系上客户|(?:^|\s)1\s*%/.test(文本) ? "customer_contact" : "demand_discovery";
  }
  return 规范商机阶段(value);
}

function 读取文本(来源: Record<string, unknown>, keys: string[], fallback = ""): string {
  for (const key of keys) {
    const value = 来源[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function 规范业务类型(值: unknown, fallback: 业务类型代码 = "product"): 业务类型代码 {
  const 原始 = String(值 ?? "")
    .trim()
    .toLowerCase();
  if (!原始) return fallback;
  if (["maintenance", "maintain", "维保", "维保商机", "维保报价", "维保订单"].includes(原始)) {
    return "maintenance";
  }
  if (["product", "产品", "产品商机", "产品报价", "产品订单"].includes(原始)) return "product";
  throw new 应用错误(
    "V3_BUSINESS_TYPE_INVALID",
    "业务类型只能是产品（product）或维保（maintenance）。",
    400,
  );
}

function 读取业务类型(
  来源: Record<string, unknown>,
  keys: string[] = ["businessTypeCode", "business_type_code", "businessType", "业务类型"],
  fallback: 业务类型代码 = "product",
): 业务类型代码 {
  for (const key of keys) {
    if (!(key in 来源)) continue;
    return 规范业务类型(来源[key], fallback);
  }
  return fallback;
}

function 业务类型中文(类型: 业务类型代码): string {
  return 类型 === "maintenance" ? "维保" : "产品";
}

function 记录业务类型(记录: 阶段9记录 | null | undefined): 业务类型代码 {
  return 规范业务类型(
    记录?.原始数据.businessTypeCode ??
      记录?.原始数据.business_type_code ??
      记录?.原始数据.businessType,
    "product",
  );
}

function 校验客户名称(原名称: string): string {
  const 客户名称 = 原名称.trim();
  if (!客户名称) {
    throw new 应用错误("V3_CUSTOMER_NAME_REQUIRED", "请填写客户名称。", 400);
  }
  if (客户名称.length > 120) {
    throw new 应用错误("V3_CUSTOMER_NAME_TOO_LONG", "客户名称不能超过120个字符。", 400);
  }
  if (/[@#$%^+=|<>{}~`\\/￥＠＃％＾＋＝｜＜＞｛｝～]/.test(客户名称)) {
    throw new 应用错误(
      "V3_CUSTOMER_NAME_INVALID",
      "客户名称不能包含 @、#、￥、%、/ 等特殊字符。",
      400,
    );
  }
  // 名称中的 <、>、&、" 作为普通文本保存，由前端插值自动转义，不能因安全顾虑拒绝合法企业名称。
  return 客户名称;
}

/** 报备表单统一长度和特殊字符校验；未提交的字段不校验，兼容历史资料增量保存。 */
function 包含非法控制字符(值: string, 允许多行: boolean): boolean {
  for (const 字符 of 值) {
    const 码点 = 字符.codePointAt(0) ?? 0;
    if (码点 === 0x7f) return true;
    if (码点 < 0x20 && (!允许多行 || ![0x09, 0x0a, 0x0d].includes(码点))) return true;
  }
  return false;
}

function 校验报备表单字段(输入: Record<string, unknown>): void {
  const 报备客户名称 = 读取已提交字段值(输入, ["customer", "customerName", "客户名称"]);
  if (报备客户名称 !== null) {
    const 值 = String(报备客户名称).trim();
    if (包含非法控制字符(值, false)) {
      throw new 应用错误("V3_REGISTRATION_FIELD_INVALID", "客户名称包含不允许的控制字符。", 400);
    }
    if (/[@#$%^+=|<>{}~`\\/￥＠＃％＾＋＝｜＜＞｛｝～]/.test(值)) {
      throw new 应用错误(
        "V3_REGISTRATION_FIELD_INVALID",
        "客户名称不能包含 @、#、￥、%、/ 等特殊字符。",
        400,
      );
    }
  }
  const 信用代码 = 读取已提交字段值(输入, ["creditCode", "统一社会信用代码"]);
  if (信用代码 !== null && String(信用代码).trim()) {
    if (!/^[0-9A-Z]{18}$/.test(String(信用代码).replace(/\s+/g, "").toUpperCase())) {
      throw new 应用错误(
        "V3_REGISTRATION_CREDIT_CODE_INVALID",
        "统一社会信用代码应为 18 位数字或大写字母。",
        400,
      );
    }
  }
  const 单行字段: Array<[string, string[], number]> = [
    ["统一社会信用代码", ["creditCode", "统一社会信用代码"], 64],
    ["联系人", ["contact", "联系人"], 50],
    ["联系人职务", ["position", "职务", "contactTitle"], 80],
    ["联系电话", ["phone", "联系电话"], 24],
    ["联系邮箱", ["email", "邮箱", "联系邮箱"], 254],
    ["所属行业", ["industry", "行业", "所属行业"], 80],
    ["企业规模", ["enterpriseScale", "企业规模"], 40],
    ["客户来源", ["source", "客户来源"], 80],
    ["注册地址", ["address", "注册地址"], 300],
    ["法定代表人", ["legalPerson", "法定代表人"], 80],
    ["经营状态", ["companyStatus", "经营状态"], 40],
    ["项目名称", ["projectName", "project", "项目名称"], 120],
    ["预计端点范围", ["endpointRange", "预计端点范围", "预计端点数量"], 80],
    ["项目需求说明", ["notes", "项目需求", "项目需求说明"], 2000],
    ["项目备注", ["projectNotes", "项目备注"], 2000],
  ];
  for (const [字段名, 候选键, 最大长度] of 单行字段) {
    const 原始值 = 读取已提交字段值(输入, 候选键);
    if (原始值 === null) continue;
    const 值 = String(原始值).trim();
    if (!值) continue;
    if (值.length > 最大长度) {
      throw new 应用错误(
        "V3_REGISTRATION_FIELD_TOO_LONG",
        `${字段名}不能超过 ${最大长度} 个字符。`,
        400,
      );
    }
    const 允许多行 = 字段名 === "项目需求说明" || 字段名 === "项目备注";
    if (包含非法控制字符(值, 允许多行)) {
      throw new 应用错误("V3_REGISTRATION_FIELD_INVALID", `${字段名}包含不允许的控制字符。`, 400);
    }
    // 备注类字段可能出现“< 100”这类业务比较文本，只拦截完整 HTML 标签；单行字段直接拒绝尖括号。
    if (允许多行 ? /<[A-Za-z/!][^>]*>/.test(值) : /[<>]/.test(值)) {
      throw new 应用错误(
        "V3_REGISTRATION_FIELD_INVALID",
        `${字段名}不能包含 HTML 标签或尖括号。`,
        400,
      );
    }
  }

  const 联系电话 = 读取已提交字段值(输入, ["phone", "联系电话"]);
  if (联系电话 !== null && String(联系电话).trim()) {
    const 值 = String(联系电话).trim();
    if (!/^(?:1\d{10}|0\d{2,3}-?\d{7,8}(?:-\d{1,6})?)$/.test(值)) {
      throw new 应用错误(
        "V3_REGISTRATION_PHONE_INVALID",
        "联系电话格式不正确，请填写 11 位手机号或带区号的固定电话。",
        400,
      );
    }
  }

  const 邮箱 = 读取已提交字段值(输入, ["email", "邮箱", "联系邮箱"]);
  if (邮箱 !== null && String(邮箱).trim()) {
    const 值 = String(邮箱).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(值)) {
      throw new 应用错误("V3_REGISTRATION_EMAIL_INVALID", "联系邮箱格式不正确。", 400);
    }
  }
}

function 读取已提交字段值(输入: Record<string, unknown>, 候选键: string[]): unknown | null {
  for (const 键 of 候选键) {
    if (Object.prototype.hasOwnProperty.call(输入, 键)) return 输入[键];
  }
  return null;
}

/** 驳回必须说明原因，长度受控；文本按纯文本处理，前端插值不得使用 v-html。 */
function 校验审批驳回原因(状态: string, 原因: string): string {
  const 文本值 = 原因.trim();
  if (状态 === "rejected" && !文本值) {
    throw new 应用错误("V3_APPROVAL_REASON_REQUIRED", "驳回时必须填写驳回原因。", 400);
  }
  if (文本值.length > 500) {
    throw new 应用错误("V3_APPROVAL_REASON_TOO_LONG", "驳回原因不能超过 500 个字符。", 400);
  }
  return 文本值;
}

function 读取数字(来源: Record<string, unknown>, keys: string[], fallback: number): number {
  for (const key of keys) {
    const value = 来源[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return fallback;
}

/** 报价端点数量必须由服务端严格校验，避免 0、负数、非数字被静默转成默认值。 */
function 读取报价端点数量(来源: Record<string, unknown>, fallback = 100): number {
  let 原始值: unknown = undefined;
  for (const key of ["endpoints", "端点数"]) {
    if (key in 来源) {
      原始值 = 来源[key];
      break;
    }
  }
  if (原始值 === undefined || 原始值 === null || 原始值 === "") {
    if (Number.isInteger(fallback) && fallback >= 1 && fallback <= 100_000_000) return fallback;
    throw new 应用错误("V3_QUOTE_ENDPOINTS_REQUIRED", "请填写报价端点数量。", 400);
  }
  const 数值 =
    typeof 原始值 === "number"
      ? 原始值
      : typeof 原始值 === "string" && 原始值.trim()
        ? Number(原始值)
        : Number.NaN;
  if (!Number.isInteger(数值) || 数值 < 1 || 数值 > 100_000_000) {
    throw new 应用错误(
      "V3_QUOTE_ENDPOINTS_INVALID",
      "端点数量必须是 1 至 100000000 之间的整数。",
      400,
    );
  }
  return 数值;
}

function 读取可空整数(来源: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    if (!(key in 来源)) continue;
    const 原始值 = 来源[key];
    const 数值 =
      typeof 原始值 === "number"
        ? 原始值
        : typeof 原始值 === "string" && 原始值.trim()
          ? Number(原始值)
          : Number.NaN;
    return Number.isInteger(数值) ? 数值 : null;
  }
  return null;
}

function 读取报备保护天数(来源: Record<string, unknown>, fallback = 180): number {
  const value = 读取数字(来源, ["protectDays", "protectionDays", "保护天数"], fallback);
  if (!Number.isInteger(value) || value < 1 || value > 3650) return fallback;
  return value;
}

function 计算报备保护到期日(开始时间: string, protectDays: number): string {
  const 开始日期 = new Date(开始时间);
  if (Number.isNaN(开始日期.getTime())) return "";
  开始日期.setUTCDate(开始日期.getUTCDate() + protectDays);
  return 开始日期.toISOString().slice(0, 10);
}

function 读取布尔(来源: Record<string, unknown>, keys: string[], fallback: boolean): boolean {
  for (const key of keys) {
    const value = 来源[key];
    if (typeof value === "boolean") return value;
  }
  return fallback;
}

/**
 * 逐项数量输入：支持 itemQuantities 映射（键可用产品 id / V2 编号 / 业务编码）
 * 与 itemQuantitiesList 数组（[{ productId, quantity }]）两种写法。
 * 缺省时保持原口径：硬件取显式数量，端点类按整单端点数，其余为 1。
 */
function 读取逐项数量输入(输入: Record<string, unknown>): Map<string, number> {
  const 结果 = new Map<string, number>();
  const 映射 = 输入.itemQuantities ?? 输入.quantities ?? 输入.模块数量;
  if (映射 && typeof 映射 === "object" && !Array.isArray(映射)) {
    for (const [键, 值] of Object.entries(映射 as Record<string, unknown>)) {
      const 数值 = Math.floor(Number(值));
      if (键 && Number.isFinite(数值) && 数值 > 0) 结果.set(键, 数值);
    }
  }
  const 数组 = 输入.itemQuantitiesList ?? 输入.逐项数量;
  if (Array.isArray(数组)) {
    for (const 项 of 数组) {
      if (!项 || typeof 项 !== "object") continue;
      const 记录 = 项 as Record<string, unknown>;
      const 键 = String(记录.productId ?? 记录.productRefId ?? 记录.id ?? 记录.编号 ?? "");
      const 数值 = Math.floor(Number(记录.quantity ?? 记录.数量));
      if (键 && Number.isFinite(数值) && 数值 > 0) 结果.set(键, 数值);
    }
  }
  return 结果;
}

/** 按 id / V2 编号 / 业务编码匹配逐项数量，未指定返回 null。 */
function 取逐项数量(
  行: { id: string; v2_source_id: string | null; business_code: string | null },
  映射: Map<string, number>,
): number | null {
  for (const 键 of [行.id, 行.v2_source_id, 行.business_code]) {
    if (键 && 映射.has(键)) return 映射.get(键) as number;
  }
  return null;
}

function 规范硬件数量输入(来源: Record<string, unknown>): {
  hardwareIds: string[];
  hardwareItems: Array<{ productId: string; quantity: number }>;
} {
  const 原硬件编号 = 读取文本数组(来源, ["hardwareIds", "硬件编号"]);
  const 原硬件数量 = 来源.hardwareItems;
  const 新格式 = Array.isArray(原硬件数量)
    ? 原硬件数量.map((项) => {
        if (!项 || typeof 项 !== "object" || Array.isArray(项))
          throw new 应用错误("V3_QUOTE_HARDWARE_INPUT_INVALID", "硬件明细格式不正确。", 400);
        const 记录 = 项 as Record<string, unknown>;
        const productId = 读取文本(记录, ["productId", "hardwareId", "id"], "");
        const quantity = 读取数字(记录, ["quantity", "数量"], 0);
        if (!productId) {
          throw new 应用错误("V3_QUOTE_HARDWARE_INPUT_INVALID", "硬件明细缺少产品编号。", 400);
        }
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9_999) {
          throw new 应用错误(
            "V3_QUOTE_HARDWARE_QUANTITY_INVALID",
            "硬件数量必须是1至9999之间的整数。",
            400,
          );
        }
        return { productId, quantity };
      })
    : [];
  const 已见 = new Set<string>();
  for (const 项 of 新格式) {
    if (已见.has(项.productId))
      throw new 应用错误("V3_QUOTE_HARDWARE_DUPLICATED", "同一硬件型号不能重复提交。", 400);
    已见.add(项.productId);
  }
  if (new Set(原硬件编号).size !== 原硬件编号.length)
    throw new 应用错误("V3_QUOTE_HARDWARE_DUPLICATED", "同一硬件型号不能重复提交。", 400);
  if (新格式.length && 原硬件编号.length) {
    const 旧映射 = new Map(原硬件编号.map((编号) => [编号, 1]));
    const 内容一致 =
      旧映射.size === 新格式.length &&
      新格式.every((项) => 旧映射.get(项.productId) === 项.quantity);
    if (!内容一致)
      throw new 应用错误(
        "V3_QUOTE_HARDWARE_INPUT_CONFLICT",
        "hardwareIds与hardwareItems的硬件数量不一致。",
        400,
      );
  }
  return {
    hardwareIds: 原硬件编号.length ? 原硬件编号 : 新格式.map((项) => 项.productId),
    hardwareItems: 新格式.length
      ? 新格式
      : Array.from(new Set(原硬件编号)).map((productId) => ({ productId, quantity: 1 })),
  };
}

function 读取文本数组(来源: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const value = 来源[key];
    if (Array.isArray(value)) return value.map((项) => String(项)).filter(Boolean);
    if (typeof value === "string" && value.trim()) {
      return value
        .split(",")
        .map((项) => 项.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function 读取产品单价(产品: Record<string, unknown>, endpoints: number): number {
  const fixed = 读取数字(产品, ["priceFixed", "listPrice"], 0);
  if (fixed > 0) return fixed;
  const tiers = 产品.tiers;
  if (Array.isArray(tiers)) {
    // 与 计算产品定价明细 同一口径：超出最高档沿用最高档，避免 0 价。
    const 命中 = 命中阶梯(tiers, endpoints);
    if (命中) return 命中.价格;
  }
  return 0;
}

function 规范报备状态(status: string): string {
  if (["approved", "pending", "rejected", "cancelled", "converted", "draft"].includes(status)) {
    return status;
  }
  return "pending";
}

function 规范报备初始状态(status: string, 用户: 业务用户上下文 | null): string {
  if (
    用户 &&
    (用户.roleCode === "staff" ||
      用户.roleCode === "partner_admin" ||
      用户.dataScopeCode === "self" ||
      用户.dataScopeCode === "partner")
  ) {
    return "pending";
  }
  return 规范报备状态(status);
}

function 规范商机状态(stage: string): string {
  if (stage === "won") return "won";
  if (stage === "lost") return "lost";
  if (stage === "cancelled") return "cancelled";
  return "active";
}

interface 商机跟进附件元数据 {
  文件名: string;
  存储名: string;
  大小: number;
  MIME类型: string;
  上传时间: string;
}

/** 只接受上传接口生成的安全存储名，防止客户端通过跟进正文写入任意路径或链接。 */
function 读取商机跟进附件(输入: Record<string, unknown>): 商机跟进附件元数据[] {
  const 原始 = 输入.followupAttachments ?? 输入["跟进附件"] ?? 输入.attachments;
  if (原始 === undefined || 原始 === null) return [];
  if (!Array.isArray(原始)) {
    throw new 应用错误("V3_OPPORTUNITY_ATTACHMENT_INVALID", "跟进附件格式不正确。", 400);
  }
  if (原始.length > 5) {
    throw new 应用错误("V3_OPPORTUNITY_ATTACHMENT_TOO_MANY", "单次跟进最多上传 5 个附件。", 400);
  }
  return 原始.map((项) => {
    const 附件 = (项 || {}) as Record<string, unknown>;
    const 存储名 = String(附件.存储名 || 附件.storageName || "").trim();
    if (!/^[0-9a-f-]{36}\.(pdf|docx?|xlsx?|png|jpe?g|zip)$/i.test(存储名)) {
      throw new 应用错误("V3_OPPORTUNITY_ATTACHMENT_INVALID", "跟进附件标识不合法。", 400);
    }
    const 文件名 = Array.from(String(附件.文件名 || 附件.fileName || "未命名附件").trim())
      .filter((字符) => 字符.charCodeAt(0) >= 32)
      .join("")
      .slice(0, 180);
    const 大小 = Number(附件.大小 || 附件.size || 0);
    if (!Number.isFinite(大小) || 大小 < 0 || 大小 > 10 * 1024 * 1024) {
      throw new 应用错误("V3_OPPORTUNITY_ATTACHMENT_INVALID", "跟进附件大小不合法。", 400);
    }
    return {
      文件名: 文件名 || "未命名附件",
      存储名,
      大小,
      MIME类型: String(附件.MIME类型 || 附件.mimeType || "application/octet-stream"),
      上传时间: String(附件.上传时间 || 附件.uploadedAt || new Date().toISOString()),
    };
  });
}

function 规范报价状态(status: string): string {
  if (["draft", "submitted", "approved", "rejected", "converted", "cancelled"].includes(status)) {
    return status;
  }
  if (status === "confirmed") return "approved";
  return "draft";
}

function 规范订单状态(status: string): string {
  if (
    [
      "draft",
      "pending_primary_confirm",
      "primary_confirmed",
      "primary_rejected",
      "pending_superadmin_confirm",
      "returned_to_region",
      "returned_to_primary",
      "returned_to_secondary",
      "confirmed",
      "rejected",
      "cancelled",
      "replaced",
      "processing",
      "shipped",
      "completed",
    ].includes(status)
  ) {
    return status;
  }
  if (status === "pending") return "pending_primary_confirm";
  if (status === "pending_region_confirm" || status === "pending_region_review")
    return "primary_confirmed";
  if (status === "superadmin_confirm" || status === "pending_superadmin_review")
    return "pending_superadmin_confirm";
  if (status === "approved") return "confirmed";
  return "confirmed";
}

function 规范V2历史订单状态(status: string): string {
  return [
    "draft",
    "pending",
    "confirmed",
    "rejected",
    "cancelled",
    "processing",
    "shipped",
    "completed",
  ].includes(status)
    ? status
    : "";
}

function 推导V2历史订单下一状态(当前状态: string, 请求状态: string): string {
  if (["rejected", "cancelled", "shipped", "completed"].includes(请求状态)) return 请求状态;
  if (当前状态 === "pending" && ["confirmed", "processing"].includes(请求状态)) return "processing";
  if (当前状态 === "processing" && 请求状态 === "confirmed") return "processing";
  return 请求状态;
}

function 推导订单下一状态(当前状态: string, 请求状态: string): string {
  if (["rejected", "primary_rejected", "cancelled", "shipped", "completed"].includes(请求状态)) {
    return 请求状态;
  }
  if (
    当前状态 === "pending_primary_confirm" &&
    ["primary_confirmed", "confirmed", "processing", "pending_superadmin_confirm"].includes(
      请求状态,
    )
  ) {
    return "primary_confirmed";
  }
  if (
    当前状态 === "primary_confirmed" &&
    ["confirmed", "processing", "pending_superadmin_confirm"].includes(请求状态)
  ) {
    return "pending_superadmin_confirm";
  }
  if (当前状态 === "pending_superadmin_confirm" && ["confirmed", "processing"].includes(请求状态)) {
    return "confirmed";
  }
  if (当前状态 === "confirmed" && 请求状态 === "processing") return "processing";
  return 请求状态;
}

function 订单状态流转可执行(当前状态: string, 请求状态: string): boolean {
  const 允许流转: Record<string, readonly string[]> = {
    draft: ["confirmed", "cancelled"],
    pending_primary_confirm: [
      "primary_confirmed",
      "confirmed",
      "primary_rejected",
      "returned_to_secondary",
    ],
    primary_confirmed: [
      "pending_superadmin_confirm",
      "confirmed",
      "rejected",
      "returned_to_primary",
      "returned_to_secondary",
    ],
    pending_superadmin_confirm: [
      "confirmed",
      "rejected",
      "returned_to_region",
      "returned_to_primary",
      "returned_to_secondary",
    ],
    confirmed: ["processing", "shipped", "cancelled"],
    processing: ["shipped", "cancelled"],
    shipped: ["completed", "cancelled"],
  };
  return 允许流转[当前状态]?.includes(请求状态) ?? false;
}

function 读取返回编号(row: { id?: string } | undefined): string {
  if (!row?.id) throw new 应用错误("V3_STAGE9_WRITE_FAILED", "业务记录写入失败。", 500);
  return row.id;
}

function 读取提报账号(...候选账号: Array<string | null | undefined>): string {
  const 提报账号 = 候选账号.find((账号) => typeof 账号 === "string" && 账号.trim())?.trim();
  if (提报账号) return 提报账号;
  return "system";
}

function 生成内存商机编号(商机列表: 阶段9记录[]): string {
  const 日期格式化器 = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const 日期 = Object.fromEntries(
    日期格式化器
      .formatToParts(new Date())
      .filter((项) => 项.type !== "literal")
      .map((项) => [项.type, 项.value]),
  );
  const 日期编号 = `${日期.year}${日期.month}${日期.day}`;
  const 编号正则 = new RegExp(`^SJ-${日期编号}-(\\d{4})$`);
  const 当前最大流水 = 商机列表.reduce((最大值, 商机) => {
    const 匹配 = 商机.编号.match(编号正则);
    return Math.max(最大值, Number(匹配?.[1] || 0));
  }, 0);
  return `SJ-${日期编号}-${String(当前最大流水 + 1).padStart(4, "0")}`;
}

async function 生成业务编号(
  client: PoolClient,
  类型: "registration" | "quote" | "order" | "opportunity",
  提报账号 = "",
): Promise<string> {
  const result = await client.query<{ 编号: string }>(
    'SELECT crm.next_business_number($1, $2) AS "编号"',
    [类型, 提报账号],
  );
  const 编号 = result.rows[0]?.编号;
  if (!编号) throw new 应用错误("V3_BUSINESS_NUMBER_GENERATE_FAILED", "业务编号生成失败。", 500);
  return 编号;
}

async function 生成区管正式订单编号(
  client: PoolClient,
  订单编号: string,
  当前用户: 业务用户上下文 | null,
): Promise<{
  订单编号: string;
  前置订单编号: string;
  区管用户编号: string;
  区管账号: string;
  邮箱前缀: string;
  邮箱缺失提示: string;
  协议编号: string;
  国家电话区号: string;
  合同流水号: number;
  合同年份: number;
}> {
  if (!当前用户?.userId) {
    throw new 应用错误(
      "V3_ORDER_REGION_MANAGER_REQUIRED",
      "区管确认或调价必须由已登录的区管账号执行。",
      403,
    );
  }
  const 订单结果 = await client.query<{
    order_no: string;
    pre_region_order_no: string | null;
    region_confirmed_at: Date | null;
    assigned_region_manager_user_id: string | null;
    agreement_no: string | null;
    country_calling_code: string | null;
    city_name: string | null;
    extra_city_name: string | null;
  }>(
    `
    SELECT o.order_no, o.pre_region_order_no, o.region_confirmed_at,
      o.assigned_region_manager_user_id::text AS assigned_region_manager_user_id,
      p.agreement_no, p.country_calling_code, p.city_name,
      p.extra_json->>'city' AS extra_city_name
    FROM crm.orders o
    JOIN channel.partners p ON p.id = o.partner_id
    WHERE o.id = $1::uuid
    FOR UPDATE OF o, p
    `,
    [订单编号],
  );
  const 订单 = 订单结果.rows[0];
  if (!订单) throw new 应用错误("V3_STAGE9_NOT_FOUND", "未找到关联渠道商的订单。", 404);
  if (订单.pre_region_order_no || 订单.region_confirmed_at) {
    throw new 应用错误(
      "V3_ORDER_FORMAL_NUMBER_EXISTS",
      "该订单已经生成正式编号，不能重复取号。",
      409,
    );
  }
  const 协议编号 = (订单.agreement_no || "").trim();
  if (!协议编号) {
    throw new 应用错误(
      "V3_ORDER_AGREEMENT_NO_REQUIRED",
      "渠道商未维护协议编号，不能执行区管确认或调价。",
      422,
    );
  }
  const 查询可生成编号区管 = (目标用户编号: string | null, 允许停用指定区管 = false) =>
    client.query<{
      user_id: string;
      username: string;
      email: string | null;
    }>(
      `
    SELECT u.id::text AS user_id, u.username::text AS username, u.email::text AS email
    FROM iam.users u
    JOIN iam.user_roles ur ON ur.user_id = u.id
    JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
    JOIN crm.orders o ON o.id = $1::uuid
    JOIN channel.partners p ON p.id = o.partner_id
    WHERE (
        u.status_code = 'active'
        OR (
          $3::boolean
          AND $2::uuid IS NOT NULL
          AND u.id = $2::uuid
        )
      )
      AND r.role_code IN ('admin', 'region_manager')
      AND u.region_id IS NOT NULL
      AND u.region_id = p.region_id
      AND ($2::uuid IS NULL OR u.id = $2::uuid)
    ORDER BY
      CASE WHEN u.id = $2::uuid THEN 0 ELSE 1 END,
      CASE WHEN r.role_code = 'region_manager' THEN 0 ELSE 1 END,
      u.created_at ASC,
      u.id
    LIMIT 1
    `,
      [订单编号, 目标用户编号, 允许停用指定区管],
    );
  const 目标区管编号 =
    当前用户.roleCode === "superadmin" ? 订单.assigned_region_manager_user_id : 当前用户.userId;
  // 超管兜底时必须保留原指定区管的正式编号身份；仅该兜底路径允许读取已停用账号。
  let 区管 = (await 查询可生成编号区管(目标区管编号, 当前用户.roleCode === "superadmin")).rows[0];
  if (!区管 && 当前用户.roleCode === "superadmin") {
    区管 = (await 查询可生成编号区管(null)).rows[0];
  }
  if (!区管) {
    throw new 应用错误(
      "V3_ORDER_REGION_MANAGER_REQUIRED",
      "仅订单所属区域的区管账号可以确认或调价。",
      403,
    );
  }
  const 邮箱 = (区管.email || "").trim();
  const 有效邮箱前缀 = 邮箱.match(/^([^@\s]+)@[^@\s]+$/)?.[1] || "";
  const 邮箱前缀 = 有效邮箱前缀 || 区管.username.trim();
  if (!邮箱前缀) {
    throw new 应用错误(
      "V3_ORDER_REGION_MANAGER_ACCOUNT_REQUIRED",
      "区管账号不能为空，不能生成正式订单编号。",
      422,
    );
  }
  const 邮箱缺失提示 = 有效邮箱前缀
    ? ""
    : `区管邮箱缺失，正式订单编号已使用账号“${区管.username}”代替邮箱前缀。`;
  const 地市 = 订单.city_name || 订单.extra_city_name || "";
  const 原始区号 = 获取地市区号(地市, 订单.country_calling_code || "");
  if (!原始区号) {
    throw new 应用错误(
      "V3_ORDER_COUNTRY_CALLING_CODE_INVALID",
      "渠道商地市未配置有效区号；区号必须为 2 至 4 位数字。",
      422,
    );
  }
  const 国家电话区号 = 原始区号.padStart(3, "0");
  const 年份结果 = await client.query<{ year: number }>(
    "SELECT EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Shanghai')::integer AS year",
  );
  const 合同年份 = 年份结果.rows[0]?.year;
  if (!合同年份) throw new 应用错误("V3_ORDER_CONTRACT_YEAR_FAILED", "无法确定合同编号年份。", 500);
  const 流水结果 = await client.query<{ current_value: number }>(
    `
    INSERT INTO crm.region_manager_contract_counters (
      region_manager_user_id, contract_year, current_value
    )
    VALUES ($1::uuid, $2, 1)
    ON CONFLICT (region_manager_user_id, contract_year) DO UPDATE
    SET current_value = crm.region_manager_contract_counters.current_value + 1
    RETURNING current_value
    `,
    [区管.user_id, 合同年份],
  );
  const 合同流水号 = Number(流水结果.rows[0]?.current_value);
  if (!Number.isInteger(合同流水号) || 合同流水号 < 1) {
    throw new 应用错误("V3_ORDER_CONTRACT_SEQUENCE_FAILED", "合同编号流水生成失败。", 500);
  }
  return {
    订单编号: `${协议编号}-smb-${邮箱前缀}-${国家电话区号}-${String(合同流水号).padStart(2, "0")}`,
    前置订单编号: 订单.order_no,
    区管用户编号: 区管.user_id,
    区管账号: 区管.username,
    邮箱前缀,
    邮箱缺失提示,
    协议编号,
    国家电话区号,
    合同流水号,
    合同年份,
  };
}

/** 取消权限按“渠道创建人、订单所属区管、超管”三档收口，状态范围在服务端硬校验。 */
async function 校验订单取消权限(
  client: PoolClient,
  参数: {
    订单编号: string;
    订单状态: string;
    负责人编号: string | null;
    渠道编号: string | null;
    用户: 业务用户上下文 | null;
  },
): Promise<void> {
  const 终态 = ["completed", "cancelled", "replaced"];
  if (终态.includes(参数.订单状态)) {
    throw new 应用错误("V3_ORDER_CANCEL_STATUS_INVALID", "当前订单状态不能取消。", 409);
  }
  const 角色 = 参数.用户?.roleCode || "";
  if (角色 === "superadmin") return;
  if (角色 === "region_manager" || 角色 === "admin") {
    if (
      ![
        "pending_primary_confirm",
        "primary_confirmed",
        "pending_superadmin_confirm",
        "returned_to_region",
        "returned_to_primary",
        "returned_to_secondary",
        "confirmed",
        "processing",
      ].includes(参数.订单状态)
    ) {
      throw new 应用错误(
        "V3_ORDER_CANCEL_STATUS_INVALID",
        "区管只能取消审批中、已确认或处理中的订单。",
        409,
      );
    }
    await 校验订单所属区域区管(client, 参数.订单编号, 参数.用户);
    return;
  }
  if (角色 === "partner_admin" || 角色 === "staff") {
    const 可取消状态 = [
      "draft",
      "pending_primary_confirm",
      "primary_confirmed",
      "pending_superadmin_confirm",
      "returned_to_region",
      "returned_to_primary",
      "returned_to_secondary",
    ];
    if (!可取消状态.includes(参数.订单状态)) {
      throw new 应用错误(
        "V3_ORDER_CANCEL_STATUS_INVALID",
        "渠道用户只能取消本人尚未最终确认的订单。",
        409,
      );
    }
    const 是本人 = Boolean(参数.用户?.userId && 参数.负责人编号 === 参数.用户.userId);
    const 属于本渠道 = Boolean(参数.渠道编号 && 参数.用户?.partnerIds.includes(参数.渠道编号));
    if (!是本人 || !属于本渠道) {
      throw new 应用错误(
        "V3_ORDER_CANCEL_FORBIDDEN",
        "只有订单创建人可以取消本渠道尚未确认的订单。",
        403,
      );
    }
    return;
  }
  throw new 应用错误("V3_ORDER_CANCEL_FORBIDDEN", "当前账号无权取消订单。", 403);
}

async function 关闭订单全部审批待办(
  client: PoolClient,
  订单编号: string,
  原因: string,
  用户: 当前业务用户 | null,
): Promise<void> {
  const 待办 = await client.query<{ id: string }>(
    `
    UPDATE ops.approvals
    SET status_code = 'cancelled', updated_at = now()
    WHERE target_type = 'order'
      AND target_id = $1::uuid
      AND status_code = 'pending'
    RETURNING id::text AS id
    `,
    [订单编号],
  );
  for (const 项 of 待办.rows) {
    await client.query(
      `
      INSERT INTO ops.approval_events (
        approval_id, event_code, from_status_code, to_status_code, reason, extra_json
      )
      VALUES ($1::uuid, 'cancel', 'pending', 'cancelled', $2, $3::jsonb)
      `,
      [
        项.id,
        原因,
        JSON.stringify({ actorName: 用户?.displayName || "阶段9测试账号", source: "order_cancel" }),
      ],
    );
  }
}

async function 写入订单取消通知(
  client: PoolClient,
  参数: {
    订单编号: string;
    订单编号文本: string;
    订单客户名称: string;
    取消原因: string;
    接收用户编号: string | null;
    操作人: string;
  },
): Promise<void> {
  if (!参数.接收用户编号) return;
  await client.query(
    `
    INSERT INTO ops.notifications (
      v2_source_id, recipient_user_id, title, content, status_code, extra_json
    )
    VALUES ($1, $2::uuid, $3, $4, 'unread', $5::jsonb)
    ON CONFLICT (v2_source_id) DO NOTHING
    `,
    [
      `order-cancel:${参数.订单编号}:${crypto.randomUUID()}`,
      参数.接收用户编号,
      `订单已取消：${参数.订单编号文本}`,
      `订单「${参数.订单编号文本}」已由${参数.操作人}取消，原因：${参数.取消原因}`,
      JSON.stringify({
        orderId: 参数.订单编号,
        customerName: 参数.订单客户名称,
        reason: 参数.取消原因,
        source: "order_cancel",
      }),
    ],
  );
}

async function 校验订单所属区域区管(
  client: PoolClient,
  订单编号: string,
  当前用户: 业务用户上下文 | null,
): Promise<void> {
  if (当前用户?.roleCode === "superadmin") return;
  if (!当前用户?.userId) {
    throw new 应用错误(
      "V3_ORDER_REGION_MANAGER_REQUIRED",
      "区管确认或调价必须由已登录的区管账号执行。",
      403,
    );
  }
  const result = await client.query<{ allowed: boolean }>(
    `
    SELECT true AS allowed
    FROM iam.users u
    JOIN iam.user_roles ur ON ur.user_id = u.id
    JOIN iam.roles r ON r.id = ur.role_id AND r.status_code = 'active'
    JOIN crm.orders o ON o.id = $1::uuid
    JOIN channel.partners p ON p.id = o.partner_id
    WHERE u.id = $2::uuid
      AND u.status_code = 'active'
      AND u.region_id IS NOT NULL
      AND u.region_id = p.region_id
      AND (
        (
          o.assigned_region_manager_user_id IS NOT NULL
          AND o.assigned_region_manager_user_id = u.id
          AND r.role_code = 'region_manager'
        )
        OR (
          o.assigned_region_manager_user_id IS NULL
          AND r.role_code IN ('admin', 'region_manager')
        )
      )
    LIMIT 1
    `,
    [订单编号, 当前用户.userId],
  );
  if (!result.rows[0]?.allowed) {
    throw new 应用错误(
      "V3_ORDER_REGION_MANAGER_REQUIRED",
      "仅该订单指定的区管销售可以审批和操作；存量订单由同区域区管处理。",
      403,
    );
  }
}

async function 校验订单所属一级渠道(
  client: PoolClient,
  订单编号: string,
  当前用户: 业务用户上下文 | null,
): Promise<void> {
  if (当前用户?.roleCode === "superadmin" || 当前用户?.roleCode === "admin") return;
  if (当前用户?.roleCode !== "partner_admin" || !当前用户.partnerIds.length) {
    throw new 应用错误(
      "V3_ORDER_PRIMARY_PARTNER_REQUIRED",
      "仅订单指定的一级渠道商管理员可以确认或驳回订单。",
      403,
    );
  }
  const result = await client.query<{ allowed: boolean }>(
    `
    SELECT true AS allowed
    FROM crm.orders o
    JOIN channel.partners p ON p.id = o.partner_id
    WHERE o.id = $1::uuid
      AND (
        (COALESCE(NULLIF(NULLIF(p.partner_level_code, 'none'), ''), p.extra_json->>'partnerLevel', p.extra_json->>'level', '') = 'primary' AND o.partner_id = ANY($2::uuid[]))
        OR EXISTS (
          SELECT 1
          FROM channel.partner_relations rel
          WHERE rel.child_partner_id = o.partner_id
            AND rel.parent_partner_id = ANY($2::uuid[])
            AND rel.relation_code = 'primary_secondary'
            AND rel.ended_at IS NULL
            AND (
              o.extra_json->>'parentPartnerUuid' = ANY($3::text[])
              OR NULLIF(o.extra_json->>'parentPartnerUuid', '') IS NULL
            )
        )
      )
    LIMIT 1
    `,
    [订单编号, 当前用户.partnerIds, 当前用户.partnerIds],
  );
  if (!result.rows[0]?.allowed) {
    throw new 应用错误(
      "V3_ORDER_PRIMARY_PARTNER_REQUIRED",
      "仅订单指定的一级渠道商管理员可以确认或驳回订单。",
      403,
    );
  }
}

async function 校验订单重提权限(
  client: PoolClient,
  订单编号: string,
  当前用户: 业务用户上下文 | null,
): Promise<void> {
  if (!当前用户?.userId) {
    throw new 应用错误("V3_ORDER_RESUBMIT_PERMISSION_DENIED", "请先登录后再重新提交订单。", 403);
  }
  const result = await client.query<{ allowed: boolean }>(
    `
    SELECT true AS allowed
    FROM crm.orders o
    WHERE o.id = $1::uuid
      AND (
        COALESCE(NULLIF(o.extra_json->>'submittedByUserId', ''), o.owner_user_id::text) = $2::text
        OR $3::text IN ('superadmin', 'admin', 'region_manager')
        OR (
          $3::text = 'partner_admin'
          AND (
            o.partner_id = ANY($4::uuid[])
            OR EXISTS (
              SELECT 1
              FROM channel.partner_relations rel
              WHERE rel.child_partner_id = o.partner_id
                AND rel.parent_partner_id = ANY($4::uuid[])
                AND rel.relation_code = 'primary_secondary'
                AND rel.ended_at IS NULL
            )
          )
        )
      )
    LIMIT 1
    `,
    [订单编号, 当前用户.userId, 当前用户.roleCode, 当前用户.partnerIds],
  );
  if (!result.rows[0]?.allowed) {
    throw new 应用错误(
      "V3_ORDER_RESUBMIT_PERMISSION_DENIED",
      "仅订单提交人本人或管理员可以重新提交订单。",
      403,
    );
  }
}

async function 查询订单重提定价上下文(
  client: PoolClient,
  订单编号: string,
): Promise<订单重提定价上下文 & { submittedByUserId: string | null }> {
  const result = await client.query<{
    owner_user_id: string | null;
    partner_id: string | null;
    partner_level_code: string | null;
    partner_extra_json: Record<string, unknown> | null;
    partner_region: string | null;
    order_extra_json: Record<string, unknown> | null;
  }>(
    `
    SELECT o.owner_user_id::text AS owner_user_id, o.partner_id::text AS partner_id,
      p.partner_level_code, p.extra_json AS partner_extra_json,
      COALESCE(reg.region_name, p.extra_json->>'region', '') AS partner_region,
      o.extra_json AS order_extra_json
    FROM crm.orders o
    LEFT JOIN channel.partners p ON p.id = o.partner_id
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    WHERE o.id = $1::uuid
    LIMIT 1
    `,
    [订单编号],
  );
  const row = result.rows[0];
  if (!row) return { partnerId: null, partnerLevel: null, region: null, submittedByUserId: null };
  const orderExtra = row.order_extra_json || {};
  const partnerExtra = row.partner_extra_json || {};
  const partnerLevel =
    读取文本(orderExtra, ["submittedPartnerLevel", "partnerLevel"], "") ||
    (row.partner_level_code && row.partner_level_code !== "none" ? row.partner_level_code : "") ||
    读取文本(partnerExtra, ["partnerLevel", "level"], "");
  const region =
    读取文本(orderExtra, ["submittedByRegion", "region"], "") || row.partner_region || "";
  return {
    partnerId: row.partner_id,
    partnerLevel,
    region,
    submittedByUserId: row.owner_user_id,
  };
}

async function 查询业务负责人账号(client: PoolClient, userId: string | null): Promise<string> {
  if (!userId) return "";
  const result = await client.query<{ username: string }>(
    "SELECT username::text AS username FROM iam.users WHERE id = $1::uuid LIMIT 1",
    [userId],
  );
  return result.rows[0]?.username?.trim() || "";
}

function 归一化名称(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "");
}

const 地市区号映射: Record<string, string> = {
  北京: "10",
  上海: "21",
  天津: "22",
  重庆: "23",
  南京: "25",
  无锡: "510",
  徐州: "516",
  常州: "519",
  苏州: "512",
  南通: "513",
  连云港: "518",
  淮安: "517",
  盐城: "515",
  扬州: "514",
  镇江: "511",
  泰州: "523",
  宿迁: "527",
  杭州: "571",
  宁波: "574",
  温州: "577",
  嘉兴: "573",
  湖州: "572",
  绍兴: "575",
  金华: "579",
  衢州: "570",
  舟山: "580",
  台州: "576",
  合肥: "551",
  芜湖: "553",
  蚌埠: "552",
  淮南: "554",
  马鞍山: "555",
  安庆: "556",
  黄山: "559",
  滁州: "550",
  阜阳: "558",
  宿州: "557",
  六安: "564",
  亳州: "558",
  池州: "566",
  宣城: "563",
  福州: "591",
  厦门: "592",
  莆田: "594",
  三明: "598",
  泉州: "595",
  漳州: "596",
  南平: "599",
  龙岩: "597",
  宁德: "593",
  济南: "531",
  青岛: "532",
  淄博: "533",
  枣庄: "632",
  东营: "546",
  烟台: "535",
  潍坊: "536",
  济宁: "537",
  泰安: "538",
  威海: "631",
  日照: "633",
  临沂: "539",
  德州: "534",
  聊城: "635",
  滨州: "543",
  菏泽: "530",
  石家庄: "311",
  唐山: "315",
  秦皇岛: "335",
  邯郸: "310",
  邢台: "319",
  保定: "312",
  张家口: "313",
  承德: "314",
  沧州: "317",
  廊坊: "316",
  衡水: "318",
  太原: "351",
  大同: "352",
  阳泉: "353",
  长治: "355",
  晋城: "356",
  朔州: "349",
  晋中: "354",
  运城: "359",
  忻州: "350",
  临汾: "357",
  吕梁: "358",
  呼和浩特: "471",
  包头: "472",
  乌海: "473",
  赤峰: "476",
  通辽: "475",
  鄂尔多斯: "477",
  呼伦贝尔: "470",
  巴彦淖尔: "478",
  乌兰察布: "474",
  沈阳: "24",
  大连: "411",
  鞍山: "412",
  抚顺: "413",
  本溪: "414",
  丹东: "415",
  锦州: "416",
  营口: "417",
  阜新: "418",
  辽阳: "419",
  盘锦: "427",
  铁岭: "410",
  朝阳: "421",
  葫芦岛: "429",
  长春: "431",
  吉林: "432",
  四平: "434",
  辽源: "437",
  通化: "435",
  白山: "439",
  松原: "438",
  白城: "436",
  延边: "433",
  哈尔滨: "451",
  齐齐哈尔: "452",
  牡丹江: "453",
  佳木斯: "454",
  大庆: "459",
  伊春: "458",
  鸡西: "467",
  鹤岗: "468",
  双鸭山: "469",
  七台河: "464",
  绥化: "455",
  黑河: "456",
  大兴安岭: "457",
  郑州: "371",
  开封: "378",
  洛阳: "379",
  平顶山: "375",
  安阳: "372",
  鹤壁: "392",
  新乡: "373",
  焦作: "391",
  濮阳: "393",
  许昌: "374",
  漯河: "395",
  三门峡: "398",
  南阳: "377",
  商丘: "370",
  信阳: "376",
  周口: "394",
  驻马店: "396",
  武汉: "27",
  黄石: "714",
  十堰: "719",
  宜昌: "717",
  襄阳: "710",
  鄂州: "711",
  荆门: "724",
  孝感: "712",
  荆州: "716",
  黄冈: "713",
  咸宁: "715",
  随州: "722",
  恩施: "718",
  长沙: "731",
  株洲: "733",
  湘潭: "732",
  衡阳: "734",
  邵阳: "739",
  岳阳: "730",
  常德: "736",
  张家界: "744",
  益阳: "737",
  郴州: "735",
  永州: "746",
  怀化: "745",
  娄底: "738",
  湘西: "743",
  广州: "20",
  深圳: "755",
  珠海: "756",
  汕头: "754",
  佛山: "757",
  江门: "750",
  湛江: "759",
  茂名: "668",
  肇庆: "758",
  惠州: "752",
  梅州: "753",
  河源: "762",
  阳江: "662",
  清远: "763",
  东莞: "769",
  中山: "760",
  潮州: "768",
  揭阳: "663",
  云浮: "766",
  南宁: "771",
  柳州: "772",
  桂林: "773",
  梧州: "774",
  北海: "779",
  防城港: "770",
  钦州: "777",
  贵港: "775",
  玉林: "775",
  百色: "776",
  贺州: "774",
  河池: "778",
  来宾: "772",
  崇左: "771",
  海口: "898",
  三亚: "899",
  成都: "28",
  自贡: "813",
  攀枝花: "812",
  泸州: "830",
  德阳: "838",
  绵阳: "816",
  广元: "839",
  遂宁: "825",
  内江: "832",
  乐山: "833",
  南充: "817",
  眉山: "833",
  宜宾: "831",
  广安: "826",
  达州: "818",
  雅安: "835",
  巴中: "827",
  资阳: "832",
  贵阳: "851",
  遵义: "852",
  安顺: "853",
  毕节: "857",
  铜仁: "856",
  六盘水: "858",
  黔西南: "859",
  黔东南: "855",
  黔南: "854",
  昆明: "871",
  曲靖: "874",
  玉溪: "877",
  保山: "875",
  昭通: "870",
  丽江: "888",
  普洱: "879",
  临沧: "883",
  楚雄: "878",
  红河: "873",
  文山: "876",
  西双版纳: "691",
  大理: "872",
  德宏: "692",
  怒江: "886",
  迪庆: "887",
  西安: "29",
  铜川: "919",
  宝鸡: "917",
  咸阳: "910",
  渭南: "913",
  延安: "911",
  汉中: "916",
  榆林: "912",
  安康: "915",
  商洛: "914",
  兰州: "931",
  嘉峪关: "937",
  金昌: "935",
  白银: "943",
  天水: "938",
  武威: "935",
  张掖: "936",
  平凉: "933",
  酒泉: "937",
  庆阳: "934",
  定西: "932",
  陇南: "939",
  临夏: "930",
  甘南: "941",
  西宁: "971",
  海东: "972",
  银川: "951",
  石嘴山: "952",
  吴忠: "953",
  固原: "954",
  中卫: "955",
  乌鲁木齐: "991",
  克拉玛依: "990",
  拉萨: "891",
};

/** 自治州、地区等不适合直接补“市”的历史地市简称，仅用于标准城市展示。 */
const 地市全称例外: Record<string, string> = {
  延边: "延边朝鲜族自治州",
  大兴安岭: "大兴安岭地区",
  恩施: "恩施土家族苗族自治州",
  湘西: "湘西土家族苗族自治州",
  黔西南: "黔西南布依族苗族自治州",
  黔东南: "黔东南苗族侗族自治州",
  黔南: "黔南布依族苗族自治州",
  楚雄: "楚雄彝族自治州",
  红河: "红河哈尼族彝族自治州",
  文山: "文山壮族苗族自治州",
  西双版纳: "西双版纳傣族自治州",
  大理: "大理白族自治州",
  德宏: "德宏傣族景颇族自治州",
  怒江: "怒江傈僳族自治州",
  迪庆: "迪庆藏族自治州",
  临夏: "临夏回族自治州",
  甘南: "甘南藏族自治州",
};

/** 返回用于渠道新建城市检索的稳定标准地市名称，不依赖当前渠道数据。 */
export function 列出标准地市名称(): string[] {
  return Object.keys(地市区号映射)
    .map((名称) => 地市全称例外[名称] || `${名称}市`)
    .sort((左, 右) => 左.localeCompare(右, "zh-CN"));
}

export function 规范地市区号(value: string): string {
  const digits = String(value || "").replace(/\D/g, "");
  if (!/^[0-9]{2,4}$/.test(digits)) return "";
  return digits.padStart(3, "0");
}

export function 获取地市区号(cityName: string, fallback: string): string {
  const city = String(cityName || "")
    .replace(/\s+/g, "")
    .replace(/(特别行政区|自治区|自治州|地区|省|市|区|县|盟)$/g, "");
  const matchedCity = Object.keys(地市区号映射).find((name) => city.includes(name));
  if (matchedCity) {
    const 映射区号 = 地市区号映射[matchedCity] || "";
    const 实际区号 = 映射区号.length < 4 ? `0${映射区号}` : 映射区号;
    return 规范地市区号(实际区号);
  }
  const normalizedFallback = 规范地市区号(fallback);
  return normalizedFallback === "086" ? "" : normalizedFallback;
}

function 格式化时间(value: string | Date | null): string {
  if (!value) return "";
  return value instanceof Date ? value.toISOString() : String(value);
}

/** 统一生成渠道经营摘要，转化率保留一位小数，空基数按 0 处理。 */
function 构建渠道经营摘要(输入: {
  客户数: number;
  商机数: number;
  报价单数: number;
  订单数: number;
  商机金额: number;
  订单金额: number;
  当年成交订单数?: number;
  当年成交金额?: number;
  去年成交订单数?: number;
}): 渠道经营摘要 {
  const 比率 = (分子: number, 分母: number): number =>
    分母 > 0 ? Math.round((分子 / 分母) * 1000) / 10 : 0;
  const 当年成交订单数 = Math.max(0, Math.trunc(Number(输入.当年成交订单数 || 0)));
  const 当年成交金额 = Math.max(0, Number(输入.当年成交金额 || 0));
  const 当年客单价 =
    当年成交订单数 > 0 ? Math.round((当年成交金额 / 当年成交订单数) * 100) / 100 : 0;
  const 去年成交订单数 = Math.max(0, Math.trunc(Number(输入.去年成交订单数 || 0)));
  return {
    ...输入,
    当年成交订单数,
    当年成交金额,
    当年客单价,
    去年成交订单数,
    活跃度份数: 计算渠道活跃度份数(当年成交订单数),
    去年活跃度份数: 计算渠道活跃度份数(去年成交订单数),
    活跃度满分: 渠道活跃度满分,
    客户转商机率: 比率(输入.商机数, 输入.客户数),
    商机转报价率: 比率(输入.报价单数, 输入.商机数),
    报价转订单率: 比率(输入.订单数, 输入.报价单数),
    全链路转化率: 比率(输入.订单数, 输入.客户数),
  };
}
