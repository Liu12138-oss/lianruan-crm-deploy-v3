import * as XLSX from "xlsx";

import {
  从工作表名解析认证信息,
  提取发证批次,
  解析发证状态,
  解析证书编号,
  认证方向名称规范化,
} from "./certification-catalog.js";

export interface 体系表证书行 {
  sheetName: string;
  rowIndex: number;
  family: string;
  level: string;
  directionCode: string;
  directionName: string;
  productFamily: string;
  productName: string;
  isLegacy: boolean;
  name: string;
  region: string;
  partnerName: string;
  certificateNo: string;
  issuedOn: string;
  expiresOn: string;
  remark: string;
  issueStatusCode: "pending_issue" | "issued";
  issueBatch: string;
  writtenScore: number | null;
  interviewScore: number | null;
  dataError: string;
}

export interface 体系表解析结果 {
  rows: 体系表证书行[];
  sheetCount: number;
  skippedSheets: string[];
}

const 最大行数 = 3000;

export function 解析认证体系工作簿(内容: Buffer): 体系表解析结果 {
  if (!内容.length) throw new Error("上传文件为空，请选择联软认证体系 Excel。");
  let 工作簿: XLSX.WorkBook;
  try {
    工作簿 = XLSX.read(内容, { type: "buffer", cellDates: true, codepage: 65001 });
  } catch {
    throw new Error("文件格式不正确，请上传联软认证体系 Excel（.xlsx）。");
  }

  const rows: 体系表证书行[] = [];
  const skippedSheets: string[] = [];
  let sheetCount = 0;

  for (const 工作表名 of 工作簿.SheetNames) {
    const 认证信息 = 从工作表名解析认证信息(工作表名);
    if (!认证信息) {
      skippedSheets.push(工作表名);
      continue;
    }
    const 工作表 = 工作簿.Sheets[工作表名];
    if (!工作表) continue;
    sheetCount += 1;
    const 表格 = XLSX.utils.sheet_to_json<unknown[]>(工作表, {
      header: 1,
      defval: "",
      raw: true,
    });
    if (表格.length < 3) continue;
    const 表头 = (表格[1] || []).map((值) => String(值 || "").replace(/\s+/g, ""));
    const 查找列 = (关键词: string[], 默认: number) => {
      const 命中 = 关键词.map((词) => 表头.findIndex((值) => 值.includes(词))).find((索引) => 索引 >= 0);
      return 命中 === undefined ? 默认 : 命中;
    };
    const 姓名列 = 查找列(["姓名"], 1);
    const 区域列 = 查找列(["区域"], 2);
    const 渠道列 = 查找列(["代理商", "渠道商", "公司"], 3);
    const 证书编号列 = 查找列(["证书编号"], 认证信息.level === "LCSP" ? 6 : 4);
    const 有效期列 = 查找列(["有效期"], 认证信息.level === "LCSP" ? 7 : 5);
    const 备注列 = 查找列(["备注"], 认证信息.level === "LCSP" ? 8 : 6);
    const 笔试列 = 查找列(["笔试"], -1);
    const 面试列 = 查找列(["面试"], -1);

    for (let 行号 = 3; 行号 <= 表格.length; 行号 += 1) {
      if (rows.length >= 最大行数) break;
      const 原始行 = 表格[行号 - 1] || [];
      const 姓名 = 规范文本(原始行[姓名列]);
      if (!姓名 || 姓名 === "姓名") continue;
      const 区域 = 规范文本(原始行[区域列]);
      const 渠道商 = 规范文本(原始行[渠道列]);
      const 证书编号 = 规范文本(原始行[证书编号列]);
      const 有效期原文 = 原始行[有效期列];
      const 备注 = 规范文本(原始行[备注列]);
      const 笔试分 = 解析分数(原始行[笔试列]);
      const 面试分 = 解析分数(原始行[面试列]);

      const 编号解析 = 解析证书编号(证书编号);
      let 颁发日期 = 编号解析 ? `${编号解析.year}-${String(编号解析.month).padStart(2, "0")}-01` : "";
      let 到期日期 = 解析日期(有效期原文);
      if (!到期日期 && 颁发日期) 到期日期 = 按月份增加(颁发日期, 24);
      if (!颁发日期 && 到期日期) 颁发日期 = 按月份增加(到期日期, -24);

      let dataError = "";
      if (!到期日期) dataError = "缺少可识别的有效期。";
      else if (!颁发日期) dataError = "缺少可识别的颁发日期。";
      else if (到期日期 < 颁发日期) dataError = "到期日期早于颁发日期。";

      const 方向名称 = 认证方向名称规范化(认证信息.directionName);
      rows.push({
        sheetName: 工作表名,
        rowIndex: 行号,
        family: 认证信息.family,
        level: 认证信息.level,
        directionCode: 认证信息.directionCode,
        directionName: 方向名称,
        productFamily: 认证信息.productFamily,
        productName: 认证信息.productName,
        isLegacy: 认证信息.isLegacy,
        name: 姓名,
        region: 区域,
        partnerName: 渠道商,
        certificateNo: 证书编号,
        issuedOn: 颁发日期,
        expiresOn: 到期日期,
        remark: 备注,
        issueStatusCode: 解析发证状态(备注, 证书编号),
        issueBatch: 提取发证批次(备注),
        writtenScore: 笔试分,
        interviewScore: 面试分,
        dataError,
      });
    }
  }

  return { rows, sheetCount, skippedSheets };
}

function 规范文本(值: unknown): string {
  if (值 === null || 值 === undefined) return "";
  return String(值).replace(/^\s+|\s+$/g, "").replace(/\u3000/g, " ").trim();
}

function 解析分数(值: unknown): number | null {
  if (值 === null || 值 === undefined || 值 === "") return null;
  const 数字 = Number(String(值).replace(/[^\d.]/g, ""));
  return Number.isFinite(数字) && 数字 >= 0 && 数字 <= 100 ? 数字 : null;
}

function 解析日期(值: unknown): string {
  if (值 === null || 值 === undefined || 值 === "") return "";
  if (值 instanceof Date && !Number.isNaN(值.getTime())) return 日期格式(值);
  if (typeof 值 === "number") {
    const 日期 = XLSX.SSF.parse_date_code(值);
    if (日期 && 日期.y && 日期.m && 日期.d) {
      return `${日期.y}-${String(日期.m).padStart(2, "0")}-${String(日期.d).padStart(2, "0")}`;
    }
  }
  const 文本 = String(值).trim();
  let 匹配 = 文本.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
  if (匹配) return `${匹配[1]}-${(匹配[2] || "").padStart(2, "0")}-${(匹配[3] || "").padStart(2, "0")}`;
  匹配 = 文本.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (匹配) return `${匹配[1]}-${(匹配[2] || "").padStart(2, "0")}-${(匹配[3] || "").padStart(2, "0")}`;
  匹配 = 文本.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (匹配) {
    const 年文本 = 匹配[3] || "";
    const 年 = Number(年文本) < 100 ? 2000 + Number(年文本) : Number(年文本);
    return `${年}-${(匹配[1] || "").padStart(2, "0")}-${(匹配[2] || "").padStart(2, "0")}`;
  }
  return "";
}

function 日期格式(日期: Date): string {
  return `${日期.getFullYear()}-${String(日期.getMonth() + 1).padStart(2, "0")}-${String(
    日期.getDate(),
  ).padStart(2, "0")}`;
}

function 按月份增加(日期文本: string, 月份数: number): string {
  const [年, 月, 日] = 日期文本.split("-").map((值) => Number(值));
  if (!年 || !月 || !日) return "";
  const 目标 = new Date(Date.UTC(年, 月 - 1 + 月份数, 1));
  const 月末 = new Date(Date.UTC(目标.getUTCFullYear(), 目标.getUTCMonth() + 1, 0)).getUTCDate();
  const 目标日 = Math.min(日, 月末);
  return `${目标.getUTCFullYear()}-${String(目标.getUTCMonth() + 1).padStart(2, "0")}-${String(
    目标日,
  ).padStart(2, "0")}`;
}
