import { describe, expect, it } from "vitest";

import {
  type 内部Crm区管映射,
  type 内部Crm商机快照,
  type 内部Crm客户快照,
  构建商机同步表单,
  构建客户同步表单,
} from "../src/internal-crm-mapper.js";

const 区管: 内部Crm区管映射 = {
  internalCrmUserId: "2223986",
  internalCrmUsername: "wangchunchao",
  internalCrmDepartmentId: "5772",
};

const 地区 = {
  countryId: "4",
  provinceId: "19",
  cityId: "224",
  districtId: "1901",
  usedDefault: false,
};

function 客户快照(覆盖: Partial<内部Crm客户快照> = {}): 内部Crm客户快照 {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "广州联调测试客户有限公司",
    creditCode: "91440101MA5TEST001",
    cityName: "广州市",
    industry: "金融",
    enterpriseScale: "100-300人",
    source: "渠道合作",
    partnerName: "广州测试渠道有限公司",
    regionName: "广东区",
    contactName: "张经理",
    contactPhone: "13800138000",
    contactEmail: "test@example.com",
    address: "广州市天河区测试路 1 号",
    note: "客户报备备注",
    ...覆盖,
  };
}

function 商机快照(覆盖: Partial<内部Crm商机快照> = {}): 内部Crm商机快照 {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    opportunityNo: "SJ-20261202-0001",
    name: "广州联调测试商机",
    customerId: "33333333-3333-4333-8333-333333333333",
    customerName: "广州联调测试客户有限公司",
    partnerName: "广州测试渠道有限公司",
    primaryPartnerName: "华南一级渠道有限公司",
    regionName: "广东区",
    stageCode: "customer_solution",
    rawStageName: "方案确认",
    businessTypeCode: "product",
    expectedAmount: "428000",
    expectedCloseDate: "2026-11-20",
    source: "渠道合作",
    projectNotes: "客户计划年底前完成选型",
    note: "商机备注",
    sourceLeadNo: "XS-20261201-0001",
    createdAt: "2026-12-01T08:00:00.000Z",
    ...覆盖,
  };
}

describe("内部 CRM 客户字段映射", () => {
  it("按内部真实参数名、选项编码和区管映射生成客户申请", () => {
    const 结果 = 构建客户同步表单(客户快照(), 区管, 地区);

    expect(结果.params.get("customer[name]")).toBe("广州联调测试客户有限公司");
    expect(结果.params.get("customer[text_asset_e56875]")).toBe("sel_9587");
    expect(结果.params.get("customer[text_asset_909c19]")).toBe("广州市");
    expect(结果.params.getAll("customer[text_asset_1a877b][]")).toEqual(["mul_c13a"]);
    expect(结果.params.getAll("customer[text_asset_e553a7][]")).toEqual(["mul_7a7d"]);
    expect(结果.params.get("customer[category]")).toBe("89102");
    expect(结果.params.get("customer[text_asset_73af11]")).toBe("sel_a13c");
    expect(结果.params.get("customer[status]")).toBe("88991");
    expect(结果.params.get("customer[text_asset_aea81e]")).toBe("91440101MA5TEST001");
    expect(结果.params.get("customer[text_asset_e56aee]")).toBe("sel_e84c");
    expect(结果.params.get("customer[text_asset_d8e00e]")).toBe("sel_d452");
    expect(结果.params.get("customer[text_asset_d1a61c]")).toBe("sel_8648");
    expect(结果.params.get("customer[text_asset_ef9d1d]")).toBe("广州测试渠道有限公司");
    expect(结果.params.get("customer[staff_size]")).toBe("88989");
    expect(结果.params.get("customer[source]")).toBe("89000");
    expect(结果.params.get("customer[user_id]")).toBe("2223986");
    expect(结果.params.get("customer[want_department_id]")).toBe("5772");
    expect(结果.params.get("customer[approve_status]")).toBe("");
    expect(结果.params.has("commit")).toBe(false);
    expect(结果.params.get("customer[custom_field_template_id]")).toBe("200");
    expect(结果.params.get("customer[note]")).toContain(结果.marker);

    expect(结果.defaults).toMatchObject({
      是否跨区域: "否",
      客户分类: "-",
      客户等级: "100客户",
      是否由LCC跟进: "否",
      跟进状态: "初次联络",
      客户运营阶段: "空白开发阶段（新客户）",
      年度IT投入: "<1000万",
      年度安全预算: "<50万",
    });
    expect(结果.defaults["代理商名称1"]).toBeUndefined();
    expect(结果.defaults["地区"]).toBeUndefined();
  });

  it("缺失字段使用确认的默认值并完整留痕", () => {
    const 结果 = 构建客户同步表单(
      客户快照({
        creditCode: "",
        cityName: "",
        industry: "未知行业",
        enterpriseScale: "未知规模",
        source: "",
        partnerName: "",
        regionName: "",
        contactPhone: "",
        contactEmail: "",
        address: "",
        note: "",
      }),
      区管,
      { ...地区, usedDefault: true },
    );

    expect(结果.params.get("customer[text_asset_aea81e]")).toBe("/");
    expect(结果.params.get("customer[text_asset_ef9d1d]")).toBe("无");
    expect(结果.params.get("customer[address_attributes][tel]")).toBe("/");
    expect(结果.params.get("customer[address_attributes][detail_address]")).toBe("未填写");
    expect(结果.params.get("customer[note]")).toBe(结果.marker);
    expect(结果.defaults).toMatchObject({
      客户所属主行业: "其他",
      客户人员规模: "<100人",
      客户来源: "其他",
      统一社会信用代码: "/",
      电话: "/",
      地址: "未填写",
      地区: "中国 上海 上海市 卢湾区",
      IT决策权所在地: "待补录",
      代理商名称1: "无",
    });
  });
});

describe("内部 CRM 商机字段映射", () => {
  it("按内部参数映射产品商机、金额、日期、产品兜底和代理商字段", () => {
    const 结果 = 构建商机同步表单(商机快照(), 区管, "1142388");

    expect(结果.params.get("opportunity[title]")).toBe("广州联调测试商机");
    expect(结果.params.get("opportunity[text_asset_3d89d6]")).toBe("SJ-20261202-0001");
    expect(结果.params.get("opportunity[customer_id]")).toBe("1142388");
    expect(结果.params.get("opportunity[approve_status]")).toBe("approved");
    expect(结果.params.get("opportunity[stage]")).toBe("89058");
    expect(结果.params.get("opportunity[kind]")).toBe("89062");
    expect(结果.params.get("opportunity[source]")).toBe("89049");
    expect(结果.params.get("opportunity[expect_amount]")).toBe("428000.00");
    expect(结果.params.get("opportunity[expect_sign_date]")).toBe("2026-11-20");
    expect(结果.params.get("opportunity[text_asset_6f2199]")).toBe("sel_9667");
    expect(结果.params.get("opportunity[text_asset_17c3cb]")).toBe("广州测试渠道有限公司");
    expect(结果.params.get("opportunity[text_asset_80e98a]")).toBe("华南一级渠道有限公司");
    expect(结果.params.get("opportunity[product_assets_attributes][][product_id]")).toBe("8382");
    expect(结果.params.get("opportunity[text_asset_cd11ac][]")).toBe("mul_33d9");
    expect(结果.params.get("opportunity[text_asset_1d6ce3]")).toBe("sel_ceb1");
    expect(结果.params.get("opportunity[text_asset_bfbf65][]")).toBe("mul_4454");
    expect(结果.params.get("opportunity[text_asset_5d7025]")).toBe("sel_7955");
    expect(结果.params.get("opportunity[text_asset_e032e8]")).toBe("sel_f6a7");
    expect(结果.params.get("opportunity[text_asset_0fba36]")).toBe("sel_98d8");
    expect(结果.params.get("opportunity[text_asset_cfd87c]")).toBe("sel_40fc");
    expect(结果.params.get("opportunity[text_asset_96585a]")).toBe("sel_fd61");
    expect(结果.params.get("opportunity[text_asset_4aa6cd]")).toBe("sel_0b16");
    expect(结果.params.get("opportunity[text_asset_498479]")).toBe("无");
    expect(结果.params.get("opportunity[text_asset_63688f]")).toBe("无");
    expect(结果.params.get("opportunity[user_id]")).toBe("2223986");
    expect(结果.params.get("opportunity[want_department_id]")).toBe("5772");
    expect(结果.params.get("opportunity[note]")).toContain(结果.marker);
    expect(结果.defaults).toMatchObject({
      研发重点关注: "否",
      生态项目分类: "非生态项目",
      信创项目: "非信创",
      实施方: "我方",
      签约承诺: "否",
      关联产品: "其他（8382）",
      产品解决方案: "其他",
      行业解决方案: "其他",
      平行解决方案: "其他",
      季度重点项目: "全年重点",
      被续签合同号: "无",
      代理商分类: "无",
      项目级别: "销售个人一般项目",
      售前: "无",
    });
    expect(结果.defaults["代理商全称"]).toBeUndefined();
    expect(结果.defaults["对应分销区域总代"]).toBeUndefined();
  });

  it("维保商机使用维保产品与实施方，缺失日期和代理商时使用默认值", () => {
    const 结果 = 构建商机同步表单(
      商机快照({
        businessTypeCode: "maintenance",
        expectedAmount: "0",
        expectedCloseDate: "",
        partnerName: "",
        primaryPartnerName: "",
        source: "",
        sourceLeadNo: "",
        projectNotes: "",
      }),
      区管,
      "1142388",
    );

    expect(结果.params.get("opportunity[kind]")).toBe("89064");
    expect(结果.params.get("opportunity[product_assets_attributes][][product_id]")).toBe("8381");
    expect(结果.params.get("opportunity[text_asset_cfd87c]")).toBe("sel_d8e0");
    expect(结果.params.get("opportunity[expect_amount]")).toBe("0.00");
    expect(结果.params.get("opportunity[expect_sign_date]")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(结果.params.get("opportunity[text_asset_17c3cb]")).toBe("无");
    expect(结果.params.get("opportunity[text_asset_80e98a]")).toBe("无");
    expect(结果.params.get("opportunity[text_asset_dc5e66]")).toBe("无");
    expect(结果.defaults).toMatchObject({
      实施方: "维保",
      关联产品: "维保（8381）",
      预计有效收入: "0.00",
      代理商全称: "无",
      对应分销区域总代: "无",
      线索编号: "无",
      项目现状及关键点: "无",
      商机来源: "其他",
      签约季度来源: "按同步日期默认",
    });
    expect(结果.defaults["预计签单日期"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
