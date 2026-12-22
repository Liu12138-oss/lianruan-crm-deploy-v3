import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import { 解析线索导入文件 } from "../src/lead-import.js";
import { 匹配区域编号 } from "../src/lead-store.js";

function 生成工作簿(表头: string[], 数据行: unknown[][]): Buffer {
  const 工作表 = XLSX.utils.aoa_to_sheet([表头, ...数据行]);
  const 工作簿 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(工作簿, 工作表, "线索");
  return XLSX.write(工作簿, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

const 招投标表头 = [
  "数据来源",
  "公告类型",
  "开标时间",
  "原始公告链接",
  "发布时间",
  "招标人/采购单位",
  "地区",
  "项目名称",
  "公告标题",
  "类别",
];

describe("招投标线索导入", () => {
  it("识别招投标采集表并映射项目、采购单位、公告和地区字段", () => {
    const 文件 = 生成工作簿(招投标表头, [
      [
        "中国政府采购网",
        "招标公告",
        "2026-12-20 09:30",
        "https://example.com/tender/001",
        "2026-12-01",
        "山东某医院",
        "山东省济南市历下区",
        "终端安全采购项目",
        "终端安全采购项目招标公告",
        "安全",
      ],
    ]);

    const 解析结果 = 解析线索导入文件(文件);
    expect(解析结果.mode).toBe("tender");
    expect(解析结果.errorCount).toBe(0);
    const 数据 = 解析结果.rows[0]?.data || {};
    expect(数据.leadName).toBe("终端安全采购项目");
    expect(数据.customer).toBe("山东某医院");
    expect(数据.leadType).toBe("tender");
    expect(数据.source).toBe("tender_platform");
    expect(数据.regionId).toBe("山东省济南市历下区");
    expect(数据.province).toBe("山东省");
    expect(数据.city).toBe("济南市");
    expect(数据.district).toBe("历下区");
    expect(数据.requirement).toContain("终端安全采购项目招标公告");
    expect(数据.tenderInfo).toMatchObject({
      状态: "招标公告",
      标题: "终端安全采购项目招标公告",
      链接: "https://example.com/tender/001",
      数据来源: "中国政府采购网",
      发布时间: "2026-12-01",
      开标时间: "2026-12-20 09:30",
      类别: "安全",
    });
  });

  it("招投标数据没有联系人和联系电话时仍可通过字段校验", () => {
    const 文件 = 生成工作簿(招投标表头, [
      [
        "中国政府采购网",
        "招标公告",
        "",
        "",
        "2026-12-01",
        "北京某单位",
        "",
        "安全规划项目",
        "安全规划项目公告",
        "安全",
      ],
    ]);

    const 解析结果 = 解析线索导入文件(文件);
    expect(解析结果.mode).toBe("tender");
    expect(解析结果.rows[0]?.errors).toEqual([]);
    expect(解析结果.rows[0]?.data.contact).toBeUndefined();
    expect(解析结果.rows[0]?.data.phone).toBeUndefined();
    expect(解析结果.rows[0]?.data.regionId).toBe("");
  });

  it("招投标采集表缺少采购单位时以项目名称兜底客户名称", () => {
    const 文件 = 生成工作簿(招投标表头, [
      [
        "中国政府采购网",
        "招标公告",
        "2026-12-20 09:30",
        "https://example.com/tender/002",
        "2026-12-01",
        "",
        "山东省青岛市",
        "终端安全沙箱采购项目",
        "终端安全沙箱采购项目公告",
        "安全",
      ],
    ]);

    const 解析结果 = 解析线索导入文件(文件);
    expect(解析结果.mode).toBe("tender");
    expect(解析结果.rows[0]?.errors).toEqual([]);
    expect(解析结果.rows[0]?.data.customer).toBe("终端安全沙箱采购项目");
  });

  it("标准线索模板保留区域必填，联系人和联系电话允许为空", () => {
    const 文件 = 生成工作簿(
      ["线索名称*", "客户名称*", "所属区域*", "线索来源*", "联系人*", "联系电话*", "需求摘要*"],
      [["标准线索", "标准客户", "", "市场活动", "", "", "需要终端安全方案"]],
    );

    const 解析结果 = 解析线索导入文件(文件);
    expect(解析结果.mode).toBe("standard");
    expect(解析结果.rows[0]?.errors).toEqual(["缺少必填字段：所属区域"]);
  });

  it("漏扫来源可按中文标签识别", () => {
    const 文件 = 生成工作簿(
      ["线索名称", "客户名称", "所属区域", "线索来源", "联系人", "联系电话", "需求摘要"],
      [
        [
          "漏扫线索",
          "漏扫客户",
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "漏扫",
          "",
          "",
          "漏扫发现高风险资产",
        ],
      ],
    );

    const 解析结果 = 解析线索导入文件(文件);
    expect(解析结果.rows[0]?.errors).toEqual([]);
    expect(解析结果.rows[0]?.data.source).toBe("vulnerability_scan");
  });

  it("区域匹配支持省市拆分，无法命中时不猜测归属", () => {
    const 候选项 = [
      { id: "region-shandong", region_code: "SD", region_name: "山东区" },
      { id: "region-jiangsu", region_code: "JS", region_name: "江苏区" },
      { id: "region-shenzhen", region_code: "SZ", region_name: "深圳区" },
      { id: "region-north-a", region_code: "NA", region_name: "北区（政府企业）" },
      { id: "region-north-b", region_code: "NB", region_name: "北区（政企企业）" },
    ];

    expect(匹配区域编号(候选项, "山东省济南市历下区")).toBe("region-shandong");
    expect(匹配区域编号(候选项, "江苏省苏州市工业园区")).toBe("region-jiangsu");
    expect(匹配区域编号(候选项, "广东省深圳市南山区")).toBe("region-shenzhen");
    expect(匹配区域编号(候选项, "北京市朝阳区")).toBe("");
    expect(匹配区域编号(候选项, "北区")).toBe("");
  });
});
