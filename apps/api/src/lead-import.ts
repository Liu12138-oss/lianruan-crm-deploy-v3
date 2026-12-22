import * as XLSX from "xlsx";

import { type 线索导入模式, 线索来源名称, 线索类型名称 } from "./lead-store.js";

/**
 * 线索批量导入只做文件解析和表头映射。
 * 字段格式、区域权限、渠道归属和负责人校验统一走线索服务，避免导入与手工创建出现两套规则。
 */

export const 线索导入表头 = [
  "线索名称*",
  "客户名称*",
  "统一社会信用代码",
  "所属区域*",
  "省份",
  "城市",
  "区县",
  "行业",
  "企业规模",
  "客户资质",
  "线索类型",
  "线索来源*",
  "联系人",
  "联系电话",
  "联系邮箱",
  "定价策略",
  "关键信号",
  "招标信息",
  "安全需求预估(万元)",
  "需求摘要*",
  "价值等级",
] as const;

const 表头映射: Record<string, string> = {
  "线索名称*": "leadName",
  线索名称: "leadName",
  企业名称: "企业名称",
  "客户名称*": "customer",
  客户名称: "customer",
  统一社会信用代码: "creditCode",
  信用代码: "creditCode",
  "所属区域*": "regionId",
  所属区域: "regionId",
  区域: "regionId",
  省份: "province",
  省: "province",
  城市: "city",
  市: "city",
  区县: "district",
  区: "district",
  项目名称: "leadName",
  "招标人/采购单位": "customer",
  招标人采购单位: "customer",
  采购单位: "customer",
  招标人: "customer",
  地区: "regionId",
  地区名称: "regionId",
  公告类型: "tenderType",
  公告标题: "tenderTitle",
  原始公告链接: "tenderUrl",
  数据来源: "tenderSource",
  发布时间: "tenderPublishTime",
  开标时间: "tenderOpenTime",
  类别: "tenderCategory",
  行业: "industry",
  企业规模: "enterpriseScale",
  规模: "enterpriseScale",
  客户资质: "customerQualification",
  分级: "valueLevel",
  线索类型: "leadType",
  类型: "leadType",
  "线索来源*": "source",
  线索来源: "source",
  来源: "source",
  "联系人*": "contact",
  联系人: "contact",
  "联系电话*": "phone",
  联系电话: "phone",
  电话: "phone",
  联系邮箱: "email",
  邮箱: "email",
  定价策略: "pricingStrategy",
  关键信号: "keySignals",
  招标信息: "tenderInfo",
  "安全需求预估(万元)": "securityDemandAmount",
  安全需求预估: "securityDemandAmount",
  "需求摘要*": "requirement",
  需求摘要: "requirement",
  价值等级: "valueLevel",
};

const 类型标签映射 = Object.fromEntries(
  Object.entries(线索类型名称).map(([编码, 名称]) => [名称, 编码]),
);
const 来源标签映射 = Object.fromEntries(
  Object.entries(线索来源名称).map(([编码, 名称]) => [名称, 编码]),
);

export interface 线索导入行 {
  rowIndex: number;
  data: Record<string, unknown>;
  errors: string[];
}

export interface 线索导入解析结果 {
  totalCount: number;
  validCount: number;
  errorCount: number;
  mode: 线索导入模式;
  rows: 线索导入行[];
}

function 规范单元格(值: unknown): string {
  if (值 === null || 值 === undefined) return "";
  return String(值).trim();
}

function 规范表头(值: unknown): string {
  return 规范单元格(值).replace(/\s+/g, "");
}

function 判断导入模式(表头行: unknown[]): 线索导入模式 {
  const 表头集合 = new Set(表头行.map(规范表头));
  const 命中字段 = [
    "项目名称",
    "招标人/采购单位",
    "采购单位",
    "招标人",
    "公告类型",
    "公告标题",
    "原始公告链接",
  ].filter((表头) => 表头集合.has(表头));
  return 命中字段.length >= 2 ? "tender" : "standard";
}

function 提取地区层级(地区: string): { province: string; city: string; district: string } {
  const 文本 = 地区.trim();
  if (!文本) return { province: "", city: "", district: "" };
  const 省份 = 文本.match(/^(.+?(?:省|自治区|特别行政区))/)?.[1] || "";
  const 剩余 = 省份 ? 文本.slice(省份.length) : 文本;
  const 城市 = 剩余.match(/^(.+?(?:市|自治州|地区))/)?.[1] || "";
  const 区县 = 城市 ? 剩余.slice(城市.length) : "";
  return {
    province: 省份 || (城市 ? "" : 文本),
    city: 城市 || (省份 ? "" : 文本),
    district: 区县,
  };
}

function 转换为导入输入(
  原始行: Record<string, unknown>,
  模式: 线索导入模式,
): Record<string, unknown> {
  const 数据: Record<string, unknown> = {};
  for (const [表头, 值] of Object.entries(原始行)) {
    const 键 = 表头映射[规范表头(表头)];
    if (!键) continue;
    const 文本值 = 规范单元格(值);
    if (!文本值) continue;
    if (键 === "企业名称") {
      // 原型里的“企业名称”同时作为线索名称和客户名称；显式填写客户名称列时以客户名称列为准。
      数据.leadName = 文本值;
      数据.customer = 数据.customer || 文本值;
    } else {
      数据[键] = 文本值;
    }
  }
  const 类型文本 = 规范单元格(数据.leadType);
  if (类型文本) 数据.leadType = 类型标签映射[类型文本] || 类型文本;
  const 来源文本 = 规范单元格(数据.source);
  if (来源文本) 数据.source = 来源标签映射[来源文本] || 来源文本;
  if (模式 === "tender") {
    const 项目名称 = 规范单元格(数据.leadName);
    const 公告标题 = 规范单元格(数据.tenderTitle);
    const 区县市 = 规范单元格(数据.regionId);
    const 层级 = 提取地区层级(区县市);
    数据.leadName = 项目名称 || 公告标题;
    // 招投标采集表偶尔缺少招标人/采购单位；保留项目，用项目名称兜底客户名称，后续可在线索中补正。
    数据.customer = 数据.customer || 数据.leadName;
    数据.regionId = 区县市;
    数据.province = 数据.province || 层级.province;
    数据.city = 数据.city || 层级.city;
    数据.district = 数据.district || 层级.district;
    数据.leadType = "tender";
    数据.source = "tender_platform";
    数据.requirement =
      数据.requirement ||
      [公告标题, 数据.tenderCategory ? `类别：${数据.tenderCategory}` : ""]
        .filter(Boolean)
        .join("；");
    数据.tenderInfo = {
      ...(数据.tenderType ? { 状态: 数据.tenderType } : {}),
      ...(公告标题 || 项目名称 ? { 标题: 公告标题 || 项目名称 } : {}),
      ...(数据.tenderUrl ? { 链接: 数据.tenderUrl } : {}),
      ...(数据.tenderSource ? { 数据来源: 数据.tenderSource } : {}),
      ...(数据.tenderPublishTime ? { 发布时间: 数据.tenderPublishTime } : {}),
      ...(数据.tenderOpenTime ? { 开标时间: 数据.tenderOpenTime } : {}),
      ...(数据.tenderCategory ? { 类别: 数据.tenderCategory } : {}),
    };
    if (!数据.keySignals && 数据.tenderCategory) {
      数据.keySignals = [{ 类型: "招投标", 内容: 数据.tenderCategory, 级别: "" }];
    }
  }
  return 数据;
}

function 校验必填单元格(数据: Record<string, unknown>, 模式: 线索导入模式): string[] {
  const 错误: string[] = [];
  for (const [键, 名称] of [
    ["leadName", "线索名称"],
    ["customer", "客户名称"],
    ["source", "线索来源"],
    ["requirement", "需求摘要"],
  ] as const) {
    if (!规范单元格(数据[键])) 错误.push(`缺少必填字段：${名称}`);
  }
  if (模式 === "standard") {
    for (const [键, 名称] of [["regionId", "所属区域"]] as const) {
      if (!规范单元格(数据[键])) 错误.push(`缺少必填字段：${名称}`);
    }
  }
  return 错误;
}

/** 解析 Excel/CSV 文件，不写数据库；单批最多 1000 行。 */
export function 解析线索导入文件(内容: Buffer): 线索导入解析结果 {
  if (!内容.length) {
    throw Object.assign(new Error("上传文件为空，请选择线索导入模板。"), { statusCode: 400 });
  }
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(内容, { type: "buffer", cellDates: true, codepage: 65001 });
  } catch {
    throw Object.assign(new Error("文件格式不正确，请上传 Excel 或 CSV 文件。"), {
      statusCode: 400,
    });
  }
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : null;
  if (!sheet) {
    throw Object.assign(new Error("文件内容为空或格式不正确。"), { statusCode: 400 });
  }
  const 表格 = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  }) as unknown[][];
  if (表格.length < 2) {
    throw Object.assign(new Error("文件中没有可导入的数据行。"), { statusCode: 400 });
  }
  const 表头行 = 表格[0] || [];
  const 模式 = 判断导入模式(表头行);
  const 数据行 = 表格.slice(1).filter((行) => 行.some((单元格) => 规范单元格(单元格)));
  if (数据行.length > 1000) {
    throw Object.assign(new Error("单次导入不能超过 1000 行，请拆分文件后重试。"), {
      statusCode: 400,
    });
  }
  const rows: 线索导入行[] = [];
  for (let 序号 = 0; 序号 < 数据行.length; 序号++) {
    const 行 = 数据行[序号] || [];
    const 原始行: Record<string, unknown> = {};
    表头行.forEach((表头, 列索引) => {
      const 键 = 规范单元格(表头);
      if (键) 原始行[键] = 行[列索引];
    });
    const 数据 = 转换为导入输入(原始行, 模式);
    rows.push({
      rowIndex: 序号 + 2,
      data: 数据,
      errors: 校验必填单元格(数据, 模式),
    });
  }
  return {
    totalCount: rows.length,
    validCount: rows.filter((行) => 行.errors.length === 0).length,
    errorCount: rows.filter((行) => 行.errors.length > 0).length,
    mode: 模式,
    rows,
  };
}

/** 生成与解析规则完全一致的导入模板，用户不需要手工猜测列名。 */
export function 生成线索导入模板(): Buffer {
  const 示例 = [
    "某医院勒索事件线索",
    "某医院",
    "91370000163044273K",
    "山东区域",
    "山东省",
    "济南市",
    "历下区",
    "医疗",
    "1000-2000人",
    "事业单位",
    "勒索事件",
    "安全事件",
    "王主任",
    "13800138000",
    "wang@example.com",
    "AI",
    "高危端口|5985暴露|高",
    "招标中|终端安全采购项目|ZB-2026-001|https://example.com",
    "100",
    "发生勒索事件，需要终端安全与数据恢复支持。",
    "待定",
  ];
  const 工作表 = XLSX.utils.aoa_to_sheet([[...线索导入表头], 示例]);
  工作表["!cols"] = 线索导入表头.map((表头) => ({
    wch: Math.max(12, Math.min(32, 表头.length * 2 + 4)),
  }));
  const 工作簿 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(工作簿, 工作表, "线索导入模板");
  return XLSX.write(工作簿, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
