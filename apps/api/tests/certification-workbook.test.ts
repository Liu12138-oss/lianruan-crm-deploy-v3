import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import {
  从工作表名解析认证信息,
  售后方向,
  解析证书编号,
} from "../src/certification-catalog.js";
import { 解析认证体系工作簿 } from "../src/certification-workbook.js";

function 生成测试工作簿(): Buffer {
  const 工作簿 = XLSX.utils.book_new();
  const 标准表 = XLSX.utils.aoa_to_sheet([
    ["通过 LCSA-Access 认证"],
    ["序号", "姓名", "区域", "代理商", "证书编号", "有效期", "备注"],
    ["1", "王长博", "北区", "山东凯航信息科技有限公司", "LCSA202512010002", "12/31/27", "12/31/27"],
  ]);
  XLSX.utils.book_append_sheet(工作簿, 标准表, "1-LCSA-Acccess");
  const 安域表 = XLSX.utils.aoa_to_sheet([
    ["通过 LCSA-安域 认证"],
    ["序号", "姓名", "区域", "代理商", "证书编号", "有效期", "备注"],
    ["1", "谭荣焜", "深区", "伟仕佳杰控股有限公司", "LCSA20250516011", "9/30/27", "第3期集训营"],
  ]);
  XLSX.utils.book_append_sheet(工作簿, 安域表, "12-LCSA-安域");
  const 资深表 = XLSX.utils.aoa_to_sheet([
    ["通过 LCSP-DLP 认证"],
    ["序号", "姓名", "区域", "代理商", "笔试", "面试", "证书编号", "有效期", "备注"],
    ["1", "沈佳乐", "东区", "上海缔诚计算机信息技术有限公司", 88, "", "", "3/30/27", "待发证"],
  ]);
  XLSX.utils.book_append_sheet(工作簿, 资深表, "2-LCSP-DLP");
  return XLSX.write(工作簿, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("联软认证体系表解析", () => {
  it("识别认证方向、等级、有效期和发证状态", () => {
    const 结果 = 解析认证体系工作簿(生成测试工作簿());
    expect(结果.rows).toHaveLength(3);

    const Access = 结果.rows.find((行) => 行.directionName === "Access");
    expect(Access).toMatchObject({
      family: "after_sales",
      level: "LCSA",
      directionCode: "1",
      productFamily: "EPP",
      name: "王长博",
      partnerName: "山东凯航信息科技有限公司",
      issuedOn: "2025-12-01",
      expiresOn: "2027-12-31",
      issueStatusCode: "issued",
    });

    const 安域 = 结果.rows.find((行) => 行.directionName === "安域");
    expect(安域).toMatchObject({
      directionCode: "12",
      productFamily: "国产化",
      issueBatch: "第3期",
    });

    const 资深 = 结果.rows.find((行) => 行.level === "LCSP");
    expect(资深).toMatchObject({
      directionCode: "2",
      writtenScore: 88,
      interviewScore: null,
      issueStatusCode: "pending_issue",
    });
  });

  it("售后方向包含安域共 12 个，历史 EPP 方向可识别", () => {
    expect(售后方向).toHaveLength(12);
    expect(从工作表名解析认证信息("售后-LCSA-EPP")).toMatchObject({
      family: "after_sales",
      level: "LCSA",
      directionName: "EPP",
      isLegacy: true,
    });
    expect(解析证书编号("LCSA202408010001")).toMatchObject({
      year: 2024,
      month: 8,
      directionCode: "1",
      sequence: "0001",
    });
  });
});
