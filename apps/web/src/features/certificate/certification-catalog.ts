/** 联软科技技术认证体系前端字典；与后端 certification-catalog 保持一致。 */

export type 认证族 =
  | "after_sales"
  | "pre_sales"
  | "sales"
  | "distributor_pre_sales"
  | "distributor_sales"
  | "other";

export interface 认证方向 {
  code: string;
  name: string;
  productFamily: string;
  productName?: string;
}

export const 认证族选项: Array<{ value: 认证族; label: string }> = [
  { value: "after_sales", label: "售后" },
  { value: "pre_sales", label: "售前" },
  { value: "sales", label: "销售" },
  { value: "distributor_pre_sales", label: "分销商售前" },
  { value: "distributor_sales", label: "分销商销售" },
];

export const 售后方向: 认证方向[] = [
  { code: "1", name: "Access", productFamily: "EPP", productName: "UniAccess终端安全管理系统" },
  { code: "2", name: "DLP", productFamily: "EPP", productName: "UniDLP数据防泄露系统" },
  { code: "3", name: "AV", productFamily: "EPP", productName: "UniAV防病毒系统" },
  { code: "4", name: "EDR", productFamily: "EPP", productName: "UniEDR终端检测与响应系统" },
  { code: "5", name: "DES", productFamily: "EPP", productName: "UniDES文档安全管理系统" },
  { code: "6", name: "WMS", productFamily: "EPP", productName: "UniWMS数据水印系统" },
  { code: "7", name: "NAC", productFamily: "EPP", productName: "UniNAC网络准入控制系统" },
  { code: "8", name: "SDP", productFamily: "BS", productName: "UniSDP软件定义边界系统" },
  { code: "9", name: "NXG", productFamily: "BS", productName: "UniNXG安全数据摆渡系统" },
  { code: "10", name: "NSPM", productFamily: "EPP", productName: "UniNSPM安全策略管理系统" },
  { code: "11", name: "EMM", productFamily: "EMM", productName: "UniEMM企业移动安全支撑平台" },
  { code: "12", name: "安域", productFamily: "国产化", productName: "联软安域统一身份终端域控平台软件" },
];

export const 售前销售方向: 认证方向[] = [
  { code: "1", name: "EPP", productFamily: "EPP" },
  { code: "2", name: "BS", productFamily: "BS" },
  { code: "3", name: "CS", productFamily: "CS" },
  { code: "4", name: "EMM", productFamily: "EMM" },
];

export const 分销商方向: 认证方向[] = [
  { code: "N", name: "N系列", productFamily: "N系列" },
  { code: "X", name: "X系列", productFamily: "X系列" },
];

export const 等级名称: Record<string, string> = {
  LCSA: "LCSA 初级",
  LCSP: "LCSP 中级",
  LCSE: "LCSE 高级",
  "LCS-Pre-Sales": "售前专家",
  "LCS-Sales": "销售专家",
  "LCS-Pre-Sales-F": "分销商售前专家",
  "LCS-Sales-F": "分销商销售专家",
};

export const 发证状态名称: Record<string, string> = {
  pending_issue: "待发证",
  issued: "已发证",
  revoked: "已撤销",
};

export function 族名称(族?: string | null): string {
  return 认证族选项.find((项) => 项.value === 族)?.label || "其他";
}

export function 等级文本(等级?: string | null): string {
  const 文本 = String(等级 || "").trim();
  return 等级名称[文本] || 文本 || "未设置等级";
}

export function 方向列表(族: string): 认证方向[] {
  if (族 === "after_sales") return 售后方向;
  if (族 === "pre_sales" || 族 === "sales") return 售前销售方向;
  if (族 === "distributor_pre_sales" || 族 === "distributor_sales") return 分销商方向;
  return [];
}

export function 等级列表(族: string): string[] {
  if (族 === "after_sales") return ["LCSA", "LCSP", "LCSE"];
  if (族 === "pre_sales") return ["LCS-Pre-Sales"];
  if (族 === "sales") return ["LCS-Sales"];
  if (族 === "distributor_pre_sales") return ["LCS-Pre-Sales-F"];
  if (族 === "distributor_sales") return ["LCS-Sales-F"];
  return [];
}

export function 方向文本(编码?: string | null, 名称?: string | null): string {
  const 方向名称 = String(名称 || "").trim();
  if (方向名称) return 方向名称;
  return String(编码 || "").trim() || "未设置方向";
}

export function 发证状态文本(状态?: string | null): string {
  return 发证状态名称[String(状态 || "")] || "已发证";
}

export function 证书体系文本(证书: {
  certificationFamily?: string | null;
  certificationLevel?: string | null;
  directionCode?: string | null;
  directionName?: string | null;
}): string {
  const 族 = 证书.certificationFamily;
  if (!族) return "未分类";
  return `${族名称(族)} · ${等级文本(证书.certificationLevel)}`;
}
