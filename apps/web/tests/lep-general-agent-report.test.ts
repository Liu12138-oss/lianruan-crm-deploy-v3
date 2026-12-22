// @vitest-environment happy-dom

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { 阶段9记录 } from "../src/api/business-client.js";
import ChannelOperationsReport from "../src/features/dashboard/ChannelOperationsReport.vue";

const 当前年份 = new Date().getFullYear();
const 去年 = 当前年份 - 1;
const 时间 = (年: number) => `${年}-03-15T08:00:00.000Z`;

function 渠道(
  编号: string,
  名称: string,
  区域: string,
  合作级别: string,
  选项: { 状态?: string; 大区?: string } = {},
): 阶段9记录 {
  return {
    id: `uuid-${编号}`,
    编号,
    类型: "渠道商",
    标题: 名称,
    客户名称: "",
    渠道名称: 名称,
    负责人: "",
    区域,
    状态: 选项.状态 || "active",
    状态名称: 选项.状态 || "active",
    金额: 0,
    创建时间: 时间(去年),
    更新时间: 时间(去年),
    原始数据: {
      id: 编号,
      uuid: `uuid-${编号}`,
      name: 名称,
      partnerName: 名称,
      cooperationLevel: 合作级别,
      partnerLevel: "primary",
      region: 区域,
      ...(选项.大区 ? { bigRegion: 选项.大区 } : {}),
    },
  };
}

function 客户(
  编号: string,
  渠道编号: string,
  渠道名称: string,
  年: number,
  客户名称: string,
): 阶段9记录 {
  return {
    id: `customer-${编号}`,
    编号,
    类型: "客户报备",
    标题: 客户名称,
    客户名称,
    渠道名称,
    负责人: "",
    区域: "",
    状态: "converted",
    状态名称: "已转商机",
    金额: 0,
    创建时间: 时间(年),
    更新时间: 时间(年),
    原始数据: {
      ...(渠道编号 ? { partnerId: 渠道编号 } : {}),
      partnerName: 渠道名称,
      customerUuid: `customer-uuid-${编号}`,
    },
  };
}

function 商机(
  编号: string,
  渠道编号: string,
  渠道名称: string,
  年: number,
  金额: number,
  状态 = "active",
): 阶段9记录 {
  return {
    id: `opportunity-${编号}`,
    编号,
    类型: "商机",
    标题: `商机-${编号}`,
    客户名称: `客户-${编号}`,
    渠道名称,
    负责人: "",
    区域: "",
    状态,
    状态名称: 状态,
    金额,
    创建时间: 时间(年),
    更新时间: 时间(年),
    原始数据: { partnerId: 渠道编号, partnerName: 渠道名称, amount: 金额 },
  };
}

function 订单(
  编号: string,
  渠道编号: string,
  渠道名称: string,
  年: number,
  金额: number,
  状态: string,
  客户编号: string,
): 阶段9记录 {
  return {
    id: `order-${编号}`,
    编号,
    类型: "订单",
    标题: `订单-${编号}`,
    客户名称: `客户-${客户编号}`,
    渠道名称,
    负责人: "",
    区域: "",
    状态,
    状态名称: 状态,
    金额,
    创建时间: 时间(年),
    更新时间: 时间(年),
    原始数据: {
      partnerId: 渠道编号,
      partnerName: 渠道名称,
      customerUuid: `customer-uuid-${客户编号}`,
      amount: 金额,
    },
  };
}

describe("工作台 LEP / 总代情况报表", () => {
  it("只展示启用中的 LEP 和行业总代，并按本年度口径统计", () => {
    const 渠道列表 = [
      渠道("LEP-1", "山东凯航", "山东区", "lep"),
      渠道("LEP-2", "山东卓越", "山东区", "lep"),
      渠道("IND-1", "上海万昆", "江苏区", "industry"),
      渠道("IND-2", "浙江历史总代", "浙江区", "industry", { 大区: "大东区" }),
      渠道("GOLD-1", "金牌渠道", "山东区", "gold"),
      渠道("OFF-1", "停用LEP", "山东区", "lep", { 状态: "disabled" }),
    ];
    const 客户列表 = [
      客户("C1", "LEP-1", "山东凯航旧名", 当前年份, "客户甲"),
      客户("C2", "", "山东凯航", 当前年份, "客户乙"),
      客户("C3", "LEP-1", "山东凯航", 去年, "去年客户"),
      客户("C4", "IND-1", "上海万昆", 当前年份, "客户丙"),
    ];
    const 商机列表 = [
      商机("O1", "LEP-1", "山东凯航", 当前年份, 20000, "active"),
      商机("O2", "LEP-1", "山东凯航", 当前年份, 10000, "won"),
      商机("O3", "LEP-1", "山东凯航", 当前年份, 99000, "cancelled"),
      商机("O4", "LEP-1", "山东凯航", 去年, 50000, "active"),
      商机("O5", "IND-1", "上海万昆", 当前年份, 5000, "active"),
      商机("O6", "IND-1", "上海万昆", 当前年份, 8000, "rejected"),
    ];
    const 订单列表 = [
      订单("D1", "LEP-1", "山东凯航", 当前年份, 10000, "confirmed", "C1"),
      订单("D2", "LEP-1", "山东凯航", 当前年份, 5000, "completed", "C1"),
      订单("D3", "LEP-1", "山东凯航", 当前年份, 8000, "processing", "C2"),
      订单("D4", "LEP-1", "山东凯航", 当前年份, 7000, "primary_confirmed", "C1"),
      订单("D5", "LEP-1", "山东凯航", 当前年份, 9000, "cancelled", "C1"),
      订单("D6", "LEP-1", "山东凯航", 去年, 20000, "confirmed", "C1"),
      订单("D7", "IND-1", "上海万昆", 当前年份, 12000, "confirmed", "C4"),
    ];

    const 包装 = mount(ChannelOperationsReport, {
      props: { 渠道列表, 商机列表, 订单列表, 客户列表 },
    });
    const 表 = 包装.find("table.LEP表");

    expect(表.exists()).toBe(true);
    expect(表.text()).toContain("区域");
    expect(表.text()).toContain("渠道商");
    expect(表.text()).toContain("报备客户（数量）");
    expect(表.text()).toContain("报备商机（金额）");
    expect(表.text()).toContain("签约客户（数量）");
    expect(表.text()).toContain("签约金额");
    expect(表.text()).not.toContain("级别");

    const 行列表 = 表.findAll("tbody tr").map((行) => 行.findAll("td").map((格) => 格.text()));
    const 凯航行 = 行列表.find((格) => 格.includes("山东凯航"));
    expect(凯航行).toEqual(["山东区", "山东凯航", "2", "3.00 万", "2", "2.30 万"]);
    expect(行列表.some((格) => 格.includes("金牌渠道"))).toBe(false);
    expect(行列表.some((格) => 格.includes("停用LEP"))).toBe(false);

    const 万昆行 = 行列表.find((格) => 格.includes("上海万昆"));
    expect(万昆行).toEqual(["江苏区", "上海万昆", "1", "5,000", "1", "1.20 万"]);

    const 区域列 = 表.findAll("tbody td.区域列").map((格) => 格.text());
    expect(区域列).toEqual(["山东区", "江苏区", "浙江区"]);
    expect(表.find("tbody tr td.区域列")?.attributes("rowspan")).toBe("2");

    包装.unmount();
  });

  it("报表继续只展示在超级管理员工作台", async () => {
    const 页面文本 = await readFile(
      resolve(process.cwd(), "src/features/dashboard/DashboardPage.vue"),
      "utf8",
    );

    expect(页面文本).toContain("<ChannelOperationsReport");
    expect(页面文本).toContain('v-if="超级管理员"');
  });
});
