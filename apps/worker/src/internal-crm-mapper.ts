import type { 内部Crm地区映射 } from "./internal-crm-client.js";

export interface 内部Crm区管映射 {
  internalCrmUserId: string;
  internalCrmUsername: string;
  internalCrmDepartmentId: string;
}

export interface 内部Crm客户快照 {
  id: string;
  name: string;
  creditCode: string;
  cityName: string;
  industry: string;
  enterpriseScale: string;
  source: string;
  partnerName: string;
  regionName: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  address: string;
  note: string;
}

export interface 内部Crm商机快照 {
  id: string;
  opportunityNo: string;
  name: string;
  customerId: string;
  customerName: string;
  partnerName: string;
  primaryPartnerName: string;
  regionName: string;
  stageCode: string;
  rawStageName: string;
  businessTypeCode: string;
  expectedAmount: string;
  expectedCloseDate: string;
  source: string;
  projectNotes: string;
  note: string;
  sourceLeadNo: string;
  createdAt: string;
}

export interface 构建同步表单结果 {
  params: URLSearchParams;
  defaults: Record<string, string>;
  marker: string;
}

const 客户来源映射: Record<string, string> = {
  渠道推荐: "89000",
  渠道合作: "89000",
  市场活动: "195158",
  老客户续约: "89147",
  老客户运营: "89147",
  展会获客: "89005",
  展会收集: "89005",
  政府关系: "89006",
  网络询盘: "89094",
  其他: "89006",
};

const 客户行业映射: Record<string, string> = {
  金融: "mul_c13a",
  制造: "mul_f271",
  制造业: "mul_f271",
  政府: "mul_d51a",
  "政府/央企": "mul_d51a",
  国央企: "mul_d51a",
  医疗: "mul_9f3c",
  医卫: "mul_9f3c",
  互联网: "mul_71ec",
  能源: "mul_4474",
  能源电力: "mul_4474",
  交通: "mul_e042",
  交通运输: "mul_e042",
};

const 人员规模映射: Record<string, string> = {
  "0-100人": "88985",
  "100-300人": "88989",
  "300-500人": "88989",
  "500-1000人": "88986",
  "1000-2000人": "88986",
  "2000-5000人": "88987",
  "5000人以上": "88988",
  "<100人": "88985",
  "100-500人": "88989",
  "500-2000人": "88986",
  "5000-10000人": "88988",
  "10000-50000人": "88990",
  "50000-100000人": "89120",
  "100000人以上": "89119",
};

const 商机阶段映射: Record<string, string> = {
  registered: "89056",
  customer_contact: "89056",
  demand_discovery: "89057",
  customer_solution: "89058",
  poc_trial: "89058",
  project_approval: "89059",
  tender: "89059",
  won: "89060",
  lost: "89061",
  cancelled: "195150",
};

const 商机来源映射: Record<string, string> = {
  渠道推荐: "89049",
  渠道合作: "89049",
  市场活动: "195159",
  老客户续约: "89148",
  老客户运营: "89148",
  展会获客: "89054",
  展会收集: "89054",
  政府关系: "89055",
  网络询盘: "89095",
  其他: "89055",
};

const 季度编码: Record<"Q1" | "Q2" | "Q3" | "Q4", string> = {
  Q1: "sel_d27a",
  Q2: "sel_ac2e",
  Q3: "sel_4533",
  Q4: "sel_9667",
};

export function 构建客户同步表单(
  快照: 内部Crm客户快照,
  区管: 内部Crm区管映射,
  地区: 内部Crm地区映射,
): 构建同步表单结果 {
  const params = new URLSearchParams();
  const defaults: Record<string, string> = {};
  const marker = `[V3CRM:customer:${快照.id}]`;
  const 行业 = 客户行业映射[快照.industry.trim()] || "mul_d522";
  if (!客户行业映射[快照.industry.trim()]) defaults["客户所属主行业"] = "其他";
  const 规模 = 人员规模映射[快照.enterpriseScale.trim()] || "88985";
  if (!人员规模映射[快照.enterpriseScale.trim()]) defaults["客户人员规模"] = "<100人";
  const 来源 = 客户来源映射[快照.source.trim()] || "89006";
  if (!客户来源映射[快照.source.trim()]) defaults["客户来源"] = "其他";
  if (!快照.creditCode.trim()) defaults["统一社会信用代码"] = "/";
  if (!快照.contactPhone.trim()) defaults["电话"] = "/";
  if (!快照.address.trim()) defaults["地址"] = "未填写";
  if (!快照.cityName.trim() || 地区.usedDefault) defaults["地区"] = "中国 上海 上海市 卢湾区";

  params.append("utf8", "✓");
  params.append("customer[name]", 快照.name);
  params.append("customer[text_asset_e56875]", "sel_9587");
  defaults["是否跨区域"] = "否";
  params.append(
    "customer[text_asset_909c19]",
    快照.cityName.trim() || 快照.regionName.trim() || "待补录",
  );
  if (!快照.cityName.trim() && !快照.regionName.trim()) defaults["IT决策权所在地"] = "待补录";
  params.append("customer[text_asset_1a877b][]", 行业);
  params.append("customer[text_asset_e553a7][]", "mul_7a7d");
  defaults["客户分类"] = "-";
  params.append("customer[category]", "89102");
  defaults["客户等级"] = "100客户";
  params.append("customer[text_asset_73af11]", "sel_a13c");
  defaults["是否由LCC跟进"] = "否";
  params.append("customer[status]", "88991");
  defaults["跟进状态"] = "初次联络";
  params.append("customer[text_asset_aea81e]", 快照.creditCode.trim() || "/");
  params.append("customer[text_asset_e56aee]", "sel_e84c");
  defaults["客户运营阶段"] = "空白开发阶段（新客户）";
  params.append("customer[text_asset_d8e00e]", "sel_d452");
  defaults["年度IT投入"] = "<1000万";
  params.append("customer[text_asset_d1a61c]", "sel_8648");
  defaults["年度安全预算"] = "<50万";
  params.append("customer[text_asset_ef9d1d]", 快照.partnerName.trim() || "无");
  if (!快照.partnerName.trim()) defaults["代理商名称1"] = "无";
  params.append("customer[staff_size]", 规模);
  params.append("customer[source]", 来源);
  params.append("customer[note]", 附加同步标记(快照.note, marker));
  params.append("customer[address_attributes][tel]", 快照.contactPhone.trim() || "/");
  params.append("customer[address_attributes][email]", 快照.contactEmail.trim());
  params.append("customer[address_attributes][country_id]", 地区.countryId);
  params.append("customer[address_attributes][province_id]", 地区.provinceId);
  params.append("customer[address_attributes][city_id]", 地区.cityId);
  params.append("customer[address_attributes][district_id]", 地区.districtId);
  params.append("customer[address_attributes][detail_address]", 快照.address.trim() || "未填写");
  params.append("customer[user_id]", 区管.internalCrmUserId);
  if (区管.internalCrmDepartmentId) {
    params.append("customer[want_department_id]", 区管.internalCrmDepartmentId);
  } else {
    defaults["所属部门"] = "内部 CRM 默认部门";
  }
  params.append("customer[custom_field_template_id]", "200");
  // 内部 CRM 客户先以待发起状态保存，由区管补充资料后再发起审批；空状态且不传提交按钮参数不会进入审批流程。
  params.append("customer[approve_status]", "");
  return { params, defaults, marker };
}

export function 构建商机同步表单(
  快照: 内部Crm商机快照,
  区管: 内部Crm区管映射,
  内部客户编号: string,
): 构建同步表单结果 {
  const params = new URLSearchParams();
  const defaults: Record<string, string> = {};
  const marker = `[V3CRM:opportunity:${快照.id}]`;
  const 签单日期 = 规范化日期(快照.expectedCloseDate) || 今天日期();
  if (!规范化日期(快照.expectedCloseDate)) defaults["预计签单日期"] = 签单日期;
  const 季度 = 计算季度(签单日期);
  const 维保 = 快照.businessTypeCode === "maintenance";
  const 来源 = 商机来源映射[快照.source.trim()] || "89055";
  if (!商机来源映射[快照.source.trim()]) defaults["商机来源"] = "其他";
  if (!快照.partnerName.trim()) defaults["代理商全称"] = "无";
  if (!快照.primaryPartnerName.trim()) defaults["对应分销区域总代"] = "无";

  params.append("utf8", "✓");
  params.append("opportunity[title]", 快照.name.trim() || `${快照.customerName}商机`);
  if (快照.opportunityNo.trim()) {
    params.append("opportunity[text_asset_3d89d6]", 快照.opportunityNo.trim());
  }
  params.append("opportunity[customer_id]", 内部客户编号);
  params.append("opportunity[approve_status]", "approved");
  params.append("opportunity[text_asset_5d7025]", "sel_7955");
  defaults["研发重点关注"] = "否";
  params.append("opportunity[text_asset_dc5e66]", 快照.sourceLeadNo.trim() || "无");
  if (!快照.sourceLeadNo.trim()) defaults["线索编号"] = "无";
  params.append("opportunity[stage]", 映射商机阶段(快照.stageCode, 快照.rawStageName));
  params.append("opportunity[text_asset_e032e8]", "sel_f6a7");
  defaults["生态项目分类"] = "非生态项目";
  params.append("opportunity[text_asset_0fba36]", "sel_98d8");
  defaults["信创项目"] = "非信创";
  params.append("opportunity[text_asset_cfd87c]", 维保 ? "sel_d8e0" : "sel_40fc");
  defaults["实施方"] = 维保 ? "维保" : "我方";
  params.append("opportunity[text_asset_96585a]", "sel_fd61");
  defaults["签约承诺"] = "否";
  params.append("opportunity[product_assets_attributes][][id]", "");
  params.append("opportunity[product_assets_attributes][][_destroy]", "false");
  params.append("opportunity[product_assets_attributes][][product_id]", 维保 ? "8381" : "8382");
  params.append("opportunity[product_assets_attributes][][recommended_unit_price]", "0");
  params.append("opportunity[product_assets_attributes][][quantity]", "1");
  params.append("opportunity[product_assets_attributes][][remark]", "V3同步自动关联");
  params.append("opportunity[product_assets_attributes][][product_attr_id]", "-1");
  defaults["关联产品"] = 维保 ? "维保（8381）" : "其他（8382）";
  params.append("opportunity[text_asset_cd11ac][]", "mul_33d9");
  defaults["产品解决方案"] = "其他";
  params.append("opportunity[text_asset_1d6ce3]", "sel_ceb1");
  defaults["行业解决方案"] = "其他";
  params.append("opportunity[text_asset_bfbf65][]", "mul_4454");
  defaults["平行解决方案"] = "其他";
  params.append("opportunity[expect_amount]", 规范化金额(快照.expectedAmount));
  if (Number(快照.expectedAmount || 0) <= 0) defaults["预计有效收入"] = "0.00";
  params.append("opportunity[expect_sign_date]", 签单日期);
  params.append("opportunity[text_asset_4aa6cd]", "sel_0b16");
  defaults["季度重点项目"] = "全年重点";
  params.append("opportunity[text_asset_498479]", "无");
  defaults["被续签合同号"] = "无";
  params.append("opportunity[text_asset_6f2199]", 季度编码[季度]);
  defaults["签约季度来源"] = 快照.expectedCloseDate.trim()
    ? "按预计签单日期推导"
    : "按同步日期默认";
  params.append("opportunity[text_asset_17c3cb]", 快照.partnerName.trim() || "无");
  params.append("opportunity[text_asset_43c615]", "sel_6ab8");
  defaults["代理商分类"] = "无";
  params.append("opportunity[text_asset_d2ab72]", "sel_2953");
  defaults["项目级别"] = "销售个人一般项目";
  params.append("opportunity[text_area_asset_0d0919]", 快照.projectNotes.trim() || "无");
  if (!快照.projectNotes.trim()) defaults["项目现状及关键点"] = "无";
  params.append("opportunity[kind]", 维保 ? "89064" : "89062");
  params.append("opportunity[source]", 来源);
  params.append("opportunity[text_asset_63688f]", "无");
  defaults["售前"] = "无";
  params.append("opportunity[note]", 附加同步标记(快照.note, marker));
  params.append("opportunity[text_asset_80e98a]", 快照.primaryPartnerName.trim() || "无");
  params.append("opportunity[user_id]", 区管.internalCrmUserId);
  if (区管.internalCrmDepartmentId) {
    params.append("opportunity[want_department_id]", 区管.internalCrmDepartmentId);
  } else {
    defaults["所属部门"] = "内部 CRM 默认部门";
  }
  params.append("commit", "保存");
  return { params, defaults, marker };
}

function 映射商机阶段(stageCode: string, rawStageName: string): string {
  const 代码 = stageCode.trim().toLowerCase();
  if (商机阶段映射[代码]) return 商机阶段映射[代码];
  if (代码 === "won" || rawStageName.includes("赢单")) return "89060";
  if (代码 === "lost" || rawStageName.includes("输单")) return "89061";
  if (代码 === "cancelled" || rawStageName.includes("取消")) return "195150";
  return "89056";
}

function 附加同步标记(原备注: string, marker: string): string {
  const 备注 = 原备注.trim();
  if (备注.includes(marker)) return 备注;
  return 备注 ? `${备注}\n${marker}` : marker;
}

function 规范化金额(值: string): string {
  const 数值 = Number(值 || 0);
  const 安全值 = Number.isFinite(数值) && 数值 >= 0 ? 数值 : 0;
  return 安全值.toFixed(2);
}

function 规范化日期(值: string): string {
  const 文本值 = 值.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(文本值) ? 文本值 : "";
}

function 今天日期(): string {
  const 部分 = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const 年 = 部分.find((项) => 项.type === "year")?.value || "1970";
  const 月 = 部分.find((项) => 项.type === "month")?.value || "01";
  const 日 = 部分.find((项) => 项.type === "day")?.value || "01";
  return `${年}-${月}-${日}`;
}

function 计算季度(日期: string): "Q1" | "Q2" | "Q3" | "Q4" {
  const 月 = Number(日期.slice(5, 7));
  if (月 <= 3) return "Q1";
  if (月 <= 6) return "Q2";
  if (月 <= 9) return "Q3";
  return "Q4";
}
