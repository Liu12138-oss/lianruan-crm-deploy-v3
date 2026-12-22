/**
 * 联软科技技术认证体系字典。
 * 说明：证书分类以《联软科技技术认证-售后-渠道》体系为准，不再使用“产品证书”分类。
 */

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

export const 认证族名称: Record<认证族, string> = {
  after_sales: "售后",
  pre_sales: "售前",
  sales: "销售",
  distributor_pre_sales: "分销商售前",
  distributor_sales: "分销商销售",
  other: "其他",
};

export const 认证等级名称: Record<string, string> = {
  LCSA: "LCSA 初级",
  LCSP: "LCSP 中级",
  LCSE: "LCSE 高级",
  "LCS-Pre-Sales": "售前专家",
  "LCS-Sales": "销售专家",
  "LCS-Pre-Sales-F": "分销商售前专家",
  "LCS-Sales-F": "分销商销售专家",
};

export function 读取认证族(value: unknown, fallback: 认证族 = "after_sales"): 认证族 {
  const 文本 = String(value || "").trim();
  return 文本 in 认证族名称 ? (文本 as 认证族) : fallback;
}

export function 等级列表(族: 认证族): string[] {
  if (族 === "after_sales") return ["LCSA", "LCSP", "LCSE"];
  if (族 === "pre_sales") return ["LCS-Pre-Sales"];
  if (族 === "sales") return ["LCS-Sales"];
  if (族 === "distributor_pre_sales") return ["LCS-Pre-Sales-F"];
  if (族 === "distributor_sales") return ["LCS-Sales-F"];
  return [];
}

export function 方向列表(族: 认证族): 认证方向[] {
  if (族 === "after_sales") return 售后方向;
  if (族 === "pre_sales" || 族 === "sales") return 售前销售方向;
  if (族 === "distributor_pre_sales" || 族 === "distributor_sales") return 分销商方向;
  return [];
}

export function 读取方向(族: 认证族, value: unknown): 认证方向 | null {
  const 文本 = String(value || "").trim();
  if (!文本) return null;
  return (
    方向列表(族).find((方向) => 方向.code === 文本 || 方向.name.toLowerCase() === 文本.toLowerCase()) ||
    null
  );
}

export function 等级文本(等级: string | null | undefined): string {
  const 文本 = String(等级 || "").trim();
  return 认证等级名称[文本] || 文本 || "未设置等级";
}

export function 族文本(族: string | null | undefined): string {
  return 认证族名称[读取认证族(族, "other")];
}

export function 方向文本(方向编码?: string | null, 方向名称?: string | null): string {
  const 名称 = String(方向名称 || "").trim();
  const 编码 = String(方向编码 || "").trim();
  if (名称 && 编码) return `${名称}（${编码}）`;
  return 名称 || 编码 || "未设置方向";
}

export function 认证方向名称规范化(值: string): string {
  const 文本 = 值.trim();
  if (/^acc+ess$/i.test(文本)) return "Access";
  return 文本;
}

/** 从工作表名解析认证族、等级、方向和产品族。 */
export function 从工作表名解析认证信息(工作表名: string): {
  family: 认证族;
  level: string;
  directionCode: string;
  directionName: string;
  productFamily: string;
  productName: string;
  isLegacy: boolean;
} | null {
  const 原始 = 工作表名.trim();
  if (!原始) return null;
  if (/^(版本说明|认证体介绍系|证书查询|渠道名单汇总)$/.test(原始)) return null;

  const 售后匹配 = 原始.match(/^售后-(LCSA|LCSP|LCSE)-(.+)$/i);
  const 通用匹配 =
    售后匹配 ||
    原始.match(/^(?:\d+-)?(LCS-Pre-Sales-F|LCS-Sales-F|LCS-Pre-Sales|LCS-Sales|LCSA|LCSP|LCSE)-(.+)$/i);
  if (!通用匹配) return null;

  const 等级 = 通用匹配[1] || "";
  const 方向原始 = 通用匹配[2] || "";
  if (!等级 || !方向原始) return null;
  const 方向名称 = 认证方向名称规范化(方向原始);
  const family: 认证族 = /^LCSA|^LCSP|^LCSE/i.test(等级)
    ? "after_sales"
    : /Pre-Sales-F/i.test(等级)
      ? "distributor_pre_sales"
      : /Sales-F/i.test(等级)
        ? "distributor_sales"
        : /Pre-Sales/i.test(等级)
          ? "pre_sales"
          : "sales";
  const 方向 = 读取方向(family, 方向名称);
  const isLegacy = /^(EPP|BS)$/i.test(方向名称) && family === "after_sales";
  return {
    family,
    level: 等级,
    directionCode: 方向?.code || (isLegacy ? 方向名称.toUpperCase() : 方向名称),
    directionName: 方向?.name || 方向名称,
    productFamily: 方向?.productFamily || (isLegacy ? 方向名称.toUpperCase() : ""),
    productName: 方向?.productName || "",
    isLegacy,
  };
}

/** 证书编号规则：前缀 + 年月(YYYYMM) + 方向码 + 序号。 */
export function 解析证书编号(编号: string): {
  prefix: string;
  year: number;
  month: number;
  directionCode: string;
  sequence: string;
} | null {
  const 文本 = String(编号 || "").trim();
  const 匹配 = 文本.match(
    /^(LCS-Pre-Sales-F|LCS-Sales-F|LCS-Pre-Sales|LCS-Sales|LCSA|LCSP|LCSE)(\d{6})([0-9A-Z]+)$/i,
  );
  if (!匹配) return null;
  const 前缀 = 匹配[1] || "";
  const 年月 = 匹配[2] || "";
  const 剩余 = 匹配[3] || "";
  if (!前缀 || !年月 || !剩余) return null;
  let directionCode = "";
  let sequence = "";
  if (/^\d+$/.test(剩余)) {
    if (剩余.length >= 5) {
      const 方向长度 = Math.max(1, 剩余.length - 4);
      directionCode = 剩余.slice(0, 方向长度).replace(/^0+(?=\d)/, "");
      sequence = 剩余.slice(方向长度);
    } else {
      directionCode = 剩余;
    }
  } else {
    directionCode = 剩余;
  }
  const 年 = Number(年月.slice(0, 4));
  const 月 = Number(年月.slice(4, 6));
  if (!年 || !月 || 月 > 12) return null;
  return { prefix: 前缀, year: 年, month: 月, directionCode, sequence };
}

export function 模板编码(等级: string, 方向编码: string, isLegacy: boolean): string {
  const 等级码 = 等级.toUpperCase();
  if (isLegacy) return `${等级码}-${方向编码.toUpperCase()}`;
  return `${等级码}-${方向编码}`;
}

export function 模板名称(等级: string, 方向名称: string, _isLegacy: boolean): string {
  return `${等级}-${方向名称}`;
}

export function 解析发证状态(备注: string, 证书编号: string): "pending_issue" | "issued" {
  const 文本 = String(备注 || "");
  if (文本.includes("待发证")) return "pending_issue";
  if (文本.includes("已发证")) return "issued";
  return 证书编号 ? "issued" : "pending_issue";
}

export function 提取发证批次(备注: string): string {
  const 文本 = String(备注 || "");
  const 期数 = 文本.match(/第\s*\d+\s*期/);
  if (期数) return 期数[0].replace(/\s+/g, "");
  if (文本.includes("锻造营")) return "锻造营";
  if (文本.includes("集训营")) return "集训营";
  return "";
}
