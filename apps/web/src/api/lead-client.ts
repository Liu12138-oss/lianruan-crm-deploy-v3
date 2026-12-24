import { 请求 } from "./business-client.js";

export interface 线索记录 {
  id: string;
  编号: string;
  标题: string;
  客户名称: string;
  区域编号: string;
  区域: string;
  渠道编号: string;
  渠道名称: string;
  负责人: string;
  负责人编号: string;
  线索类型: string;
  线索类型名称: string;
  来源: string;
  来源名称: string;
  联系人: string;
  联系电话: string;
  联系邮箱: string;
  需求摘要: string;
  行业: string;
  企业规模: string;
  客户资质: string;
  省份: string;
  城市: string;
  区县: string;
  定价策略: string;
  安全需求预估: number;
  关键信号: Array<{ 类型: string; 内容: string; 级别: string }>;
  招标信息: Record<string, string>;
  价值等级: string;
  价值等级名称: string;
  状态: string;
  状态名称: string;
  认领状态: string;
  认领状态名称: string;
  认领申请人: string;
  认领申请人编号: string;
  认领申请时间: string;
  认领审批编号: string;
  认领驳回原因: string;
  报备编号: string;
  报备状态: string;
  报备状态名称: string;
  创建时间: string;
  更新时间: string;
  rowVersion: number;
  原始数据: Record<string, unknown>;
}

export interface 线索详情 extends 线索记录 {
  跟进记录: Array<{ id: string; 内容: string; 记录人: string; 记录时间: string }>;
  操作记录: Array<{
    id: string;
    动作: string;
    原状态: string;
    新状态: string;
    原因: string;
    操作人: string;
    发生时间: string;
  }>;
  关联报备: {
    id: string;
    编号: string;
    状态: string;
    状态名称: string;
    创建时间: string;
  } | null;
  关联商机: Array<{
    id: string;
    编号: string;
    名称: string;
    阶段: string;
    阶段名称: string;
    状态: string;
    状态名称: string;
    金额: number;
    创建时间: string;
  }>;
  可操作: {
    编辑: boolean;
    跟进: boolean;
    关闭: boolean;
    归档: boolean;
    转报备: boolean;
    分派渠道: boolean;
    申请认领: boolean;
    撤销认领: boolean;
  };
}

export interface 线索列表结果 {
  数据: 线索记录[];
  分页: { 页码: number; 每页: number; 总数: number };
  统计: {
    总数: number;
    待跟进: number;
    跟进中: number;
    已转合作伙伴: number;
    已转报备: number;
    本月新增: number;
    高价值: number;
    中价值: number;
    待派发: number;
    已指派: number;
    已转商机: number;
    待认领: number;
    已认领: number;
  };
}

export interface 线索列表参数 {
  keyword?: string;
  status?: string;
  type?: string;
  source?: string;
  regionId?: string;
  industry?: string;
  scale?: string;
  qualification?: string;
  province?: string;
  city?: string;
  district?: string;
  valueLevel?: string;
  dispatchStatus?: string;
  page?: number;
  pageSize?: number;
}

export interface 线索转报备输入 {
  hasOpportunity?: boolean;
  partnerId?: string;
  ownerUserId?: string;
  projectName?: string;
  endpointRange?: string;
  assignedRegionManagerUserId?: string;
  estimatedAmt?: number | string;
  signDate?: string;
  projectNotes?: string;
  protectDays?: number;
  remark?: string;
}

export const 线索类型选项 = [
  { 值: "ordinary_sales", 标签: "普通销售线索" },
  { 值: "tender", 标签: "招投标线索" },
  { 值: "security_ransomware", 标签: "勒索事件" },
  { 值: "security_data_leak", 标签: "泄密事件" },
  { 值: "security_other", 标签: "其他安全事件" },
] as const;

export const 线索来源选项 = [
  { 值: "channel_referral", 标签: "渠道推荐" },
  { 值: "marketing_event", 标签: "市场活动" },
  { 值: "existing_customer", 标签: "老客户推荐" },
  { 值: "exhibition", 标签: "展会获客" },
  { 值: "government_relation", 标签: "政府关系" },
  { 值: "website_inquiry", 标签: "网络询盘" },
  { 值: "tender_platform", 标签: "招投标平台" },
  { 值: "security_event", 标签: "安全事件" },
  { 值: "vulnerability_scan", 标签: "漏扫" },
  { 值: "sales_self_developed", 标签: "销售自拓" },
  { 值: "other", 标签: "其他" },
] as const;

export const 线索状态选项 = [
  { 值: "pending_followup", 标签: "待跟进" },
  { 值: "following", 标签: "跟进中" },
  { 值: "qualified", 标签: "已确认有效" },
  { 值: "converted", 标签: "已转客户报备" },
] as const;

export const 线索价值等级选项 = [
  { 值: "unrated", 标签: "待定" },
  { 值: "high", 标签: "重点机会线索" },
  { 值: "medium", 标签: "培育跟进线索" },
  { 值: "low", 标签: "潜在储备线索" },
] as const;

export const 线索行业选项 = [
  "金融",
  "制造",
  "政府/央企",
  "医疗",
  "教育",
  "互联网",
  "零售",
  "能源",
  "交通",
  "其他",
] as const;

export const 线索企业规模选项 = [
  "0-100人",
  "100-300人",
  "300-500人",
  "500-1000人",
  "1000-2000人",
  "2000-5000人",
  "5000人以上",
] as const;

export const 线索客户资质选项 = [
  "上市",
  "拟上市",
  "国企央企",
  "事业单位",
  "民营",
  "外资",
  "其他",
] as const;

export function 查询线索列表(参数: 线索列表参数 = {}): Promise<线索列表结果> {
  const 查询 = new URLSearchParams();
  for (const [键, 值] of Object.entries(参数)) {
    if (值 !== undefined && 值 !== "") 查询.set(键, String(值));
  }
  查询.set("page", String(参数.page || 1));
  查询.set("pageSize", String(参数.pageSize || 20));
  return 请求<线索列表结果>(`/api/leads?${查询.toString()}`);
}

export function 查询线索详情(编号: string): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}`);
}

export function 创建线索(输入: Record<string, unknown>): Promise<线索详情> {
  return 请求<线索详情>("/api/leads", { method: "POST", body: JSON.stringify(输入) });
}

export function 更新线索(编号: string, 输入: Record<string, unknown>): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}`, {
    method: "PUT",
    body: JSON.stringify(输入),
  });
}

export function 分派线索(
  编号: string,
  输入: { partnerId: string; ownerUserId?: string; reason: string },
): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}/assign`, {
    method: "POST",
    body: JSON.stringify(输入),
  });
}

export function 批量分派线索(
  ids: string[],
  输入: { partnerId: string; ownerUserId?: string; reason: string },
): Promise<{ 成功: number }> {
  return 请求<{ 成功: number }>("/api/leads/batch/assign", {
    method: "POST",
    body: JSON.stringify({ ids, ...输入 }),
  });
}

export interface 线索导入预览行 {
  rowIndex: number;
  data: Record<string, unknown>;
  errors: string[];
}

export interface 线索导入预览结果 {
  totalCount: number;
  validCount: number;
  errorCount: number;
  preview: 线索导入预览行[];
  previewCount: number;
  headers: string[];
  mode: "standard" | "tender";
  regionEmptyCount: number;
}

export interface 线索导入执行结果 {
  totalCount: number;
  success: number;
  failed: number;
  errors: Array<{ rowIndex: number; message: string }>;
  mode: "standard" | "tender";
  regionEmptyCount: number;
}

/** 上传原始文件，由后端统一解析 Excel/CSV，避免前后端两套解析规则。 */
async function 上传线索文件<T>(路径: string, 文件: File): Promise<T> {
  const 表单 = new FormData();
  表单.append("file", 文件, 文件.name);
  let 响应: Response;
  try {
    响应 = await fetch(路径, {
      method: "POST",
      credentials: "include",
      body: 表单,
      cache: "no-store",
    });
  } catch {
    throw new Error("网络连接失败，请检查网络后重试。");
  }
  const 内容 = (await 响应.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    error?: string | { message?: string };
  } | null;
  if (响应.status === 401) throw new Error("登录已失效，请重新登录。");
  if (!响应.ok || !内容?.success || 内容.data === undefined) {
    const 错误 = 内容?.error;
    throw new Error(
      (typeof 错误 === "string" ? 错误 : 错误?.message) || "导入请求失败，请稍后重试。",
    );
  }
  return 内容.data;
}

export function 预览线索导入文件(文件: File): Promise<线索导入预览结果> {
  return 上传线索文件<线索导入预览结果>("/api/leads/import/preview", 文件);
}

export function 执行线索导入文件(文件: File): Promise<线索导入执行结果> {
  return 上传线索文件<线索导入执行结果>("/api/leads/import/execute", 文件);
}

export async function 下载线索导入模板(): Promise<{ 文件名: string; 内容: Blob }> {
  let 响应: Response;
  try {
    响应 = await fetch("/api/leads/import/template", { credentials: "include", cache: "no-store" });
  } catch {
    throw new Error("网络连接失败，请检查网络后重试。");
  }
  if (响应.status === 401) throw new Error("登录已失效，请重新登录。");
  if (!响应.ok) throw new Error("模板下载失败，请稍后重试。");
  const 处置 = 响应.headers.get("content-disposition") || "";
  const 编码文件名 = 处置.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  return {
    文件名: 编码文件名 ? decodeURIComponent(编码文件名) : "线索导入模板.xlsx",
    内容: await 响应.blob(),
  };
}

export function 申请认领线索(编号: string): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}/claim`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function 撤销认领线索(编号: string): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}/claim/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function 新增线索跟进(编号: string, 内容: string): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}/followups`, {
    method: "POST",
    body: JSON.stringify({ content: 内容 }),
  });
}

export function 关闭线索(编号: string, 原因: string): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}/close`, {
    method: "POST",
    body: JSON.stringify({ reason: 原因 }),
  });
}

export function 归档线索(编号: string, 原因: string): Promise<线索详情> {
  return 请求<线索详情>(`/api/leads/${encodeURIComponent(编号)}/archive`, {
    method: "POST",
    body: JSON.stringify({ reason: 原因 }),
  });
}

export function 转客户报备(
  编号: string,
  输入: 线索转报备输入 = {},
): Promise<{
  线索: 线索详情;
  报备: { id: string; 编号: string; 状态: string; 状态名称: string; 创建时间: string };
}> {
  return 请求(`/api/leads/${encodeURIComponent(编号)}/convert`, {
    method: "POST",
    body: JSON.stringify(输入),
  });
}
