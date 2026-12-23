import { 应用错误 } from "@lianruan/shared";
import type { Pool, QueryResultRow } from "pg";

import type { 业务用户上下文 } from "./business-store.js";
import { 标准城市省份对照 } from "./city-province-map.js";
import { 有效商机条件 } from "./opportunity-stage.js";

export type 阶段代码 =
  "firstVisit" | "training" | "customerOpen" | "certification" | "registration" | "firstOrder";

export interface 区域经营总览范围 {
  类型: "national" | "region";
  名称: string;
  区域名称列表: string[];
  已映射省份: string[];
  未映射区域: string[];
  待核对渠道数: number;
}

export interface 区域经营总览汇总 {
  渠道总数: number;
  合作中渠道: number;
  首单渠道: number;
  首单率: number;
  有效商机金额: number;
  确认订单金额: number;
  待审批: number;
}

export interface 省份经营总览 {
  名称: string;
  简称: string;
  区域名称列表: string[];
  渠道总数: number;
  合作中渠道: number;
  首单渠道: number;
  首单率: number;
  有效商机金额: number;
  确认订单金额: number;
  待审批: number;
  阶段: Record<阶段代码, number>;
  渠道状态: {
    合作中: number;
    待审核: number;
    未通过: number;
    已停用: number;
  };
}

export interface 城市经营总览 {
  名称: string;
  省份: string;
  区域名称列表: string[];
  渠道总数: number;
  合作中渠道: number;
  首单渠道: number;
  有效商机金额: number;
  确认订单金额: number;
}

export interface 区域汇总 {
  名称: string;
  所属大区: string;
  省份列表: string[];
  渠道总数: number;
  合作中渠道: number;
  首单渠道: number;
  首单率: number;
  有效商机金额: number;
  确认订单金额: number;
  待审批: number;
  阶段: Record<阶段代码, number>;
}

export interface 经营提醒 {
  级别: "high" | "medium" | "low";
  标题: string;
  描述: string;
}

export interface 区域经营总览 {
  范围: 区域经营总览范围;
  统计月份: string;
  数据截至: string;
  汇总: 区域经营总览汇总;
  阶段: Array<{ 代码: 阶段代码; 名称: string; 数量: number }>;
  省份: 省份经营总览[];
  城市: 城市经营总览[];
  区域: 区域汇总[];
  经营提醒: 经营提醒[];
}

export interface 区域经营总览快照渠道 {
  partnerId: string;
  partnerName: string;
  statusCode: string;
  extraStatus: string;
  cityName: string;
  serviceArea: string;
  regionName: string;
  bigRegionName: string;
  firstVisit: boolean;
  training: boolean;
  customerOpen: boolean;
  certification: boolean;
  registration: boolean;
  firstOrder: boolean;
  opportunityAmount: number;
  confirmedOrderAmount: number;
  pendingApprovals: number;
}

interface 区域省份规则 {
  省份列表: string[];
  归省方式: "直接" | "按城市";
}

interface 渠道查询行 extends QueryResultRow {
  partner_id: string;
  partner_name: string;
  status_code: string;
  extra_status: string;
  city_name: string;
  service_area: string;
  region_name: string;
  big_region_name: string;
  first_visit: boolean;
  training: boolean;
  customer_open: boolean;
  certification: boolean;
  registration: boolean;
  first_order: boolean;
  opportunity_amount: string | number | null;
}

interface 订单金额行 extends QueryResultRow {
  partner_id: string;
  amount: string | number | null;
}

interface 审批数量行 extends QueryResultRow {
  partner_id: string;
  count: string | number;
}

interface 数据库能力 {
  has_certifications: boolean;
  has_partner_member_archived_at: boolean;
  has_partner_deleted_at: boolean;
  has_registration_deleted_at: boolean;
  has_opportunity_deleted_at: boolean;
  has_order_deleted_at: boolean;
}

export const 六段成长阶段: ReadonlyArray<{ 代码: 阶段代码; 名称: string }> = [
  { 代码: "firstVisit", 名称: "初次拜访" },
  { 代码: "training", 名称: "统一培训" },
  { 代码: "customerOpen", 名称: "客户开放" },
  { 代码: "certification", 名称: "技术认证" },
  { 代码: "registration", 名称: "商机报备" },
  { 代码: "firstOrder", 名称: "首单合作" },
];

export const 标准省份全称 = [
  "北京市",
  "天津市",
  "河北省",
  "山西省",
  "内蒙古自治区",
  "辽宁省",
  "吉林省",
  "黑龙江省",
  "上海市",
  "江苏省",
  "浙江省",
  "安徽省",
  "福建省",
  "江西省",
  "山东省",
  "河南省",
  "湖北省",
  "湖南省",
  "广东省",
  "广西壮族自治区",
  "海南省",
  "重庆市",
  "四川省",
  "贵州省",
  "云南省",
  "西藏自治区",
  "陕西省",
  "甘肃省",
  "青海省",
  "宁夏回族自治区",
  "新疆维吾尔自治区",
  "台湾省",
  "香港特别行政区",
  "澳门特别行政区",
] as const;

export const 西部十二省份 = [
  "重庆市",
  "四川省",
  "贵州省",
  "云南省",
  "西藏自治区",
  "陕西省",
  "甘肃省",
  "青海省",
  "宁夏回族自治区",
  "新疆维吾尔自治区",
  "内蒙古自治区",
  "广西壮族自治区",
] as const;

const 单省区域规则: Array<{ 匹配: RegExp; 省份: string }> = [
  { 匹配: /上海/, 省份: "上海市" },
  { 匹配: /安徽/, 省份: "安徽省" },
  { 匹配: /山东/, 省份: "山东省" },
  { 匹配: /江苏/, 省份: "江苏省" },
  { 匹配: /广州|深圳/, 省份: "广东省" },
  { 匹配: /河南/, 省份: "河南省" },
  { 匹配: /湖北/, 省份: "湖北省" },
  { 匹配: /湖南/, 省份: "湖南省" },
];

const 多省区域规则: Array<{ 匹配: RegExp; 省份列表: string[] }> = [
  { 匹配: /东北/, 省份列表: ["辽宁省", "吉林省", "黑龙江省"] },
  { 匹配: /晋冀/, 省份列表: ["山西省", "河北省"] },
  { 匹配: /浙赣/, 省份列表: ["浙江省", "江西省"] },
  { 匹配: /西区/, 省份列表: [...西部十二省份] },
];

/**
 * 城市归省仅覆盖需要按城市拆分的多省经营区域。
 * 匹配使用规范化后的前缀，能够兼容“阿坝藏族羌族自治州”“阿坝州”等历史写法。
 */
const 城市省份对照: ReadonlyArray<[string, string]> = [
  ["北京", "北京市"],
  ["天津", "天津市"],
  ["上海", "上海市"],
  ["广州", "广东省"],
  ["深圳", "广东省"],
  ["南宁", "广西壮族自治区"],
  ["海口", "海南省"],
  ["厦门", "福建省"],
  ["福州", "福建省"],
  ["沈阳", "辽宁省"],
  ["大连", "辽宁省"],
  ["鞍山", "辽宁省"],
  ["抚顺", "辽宁省"],
  ["本溪", "辽宁省"],
  ["丹东", "辽宁省"],
  ["锦州", "辽宁省"],
  ["营口", "辽宁省"],
  ["阜新", "辽宁省"],
  ["辽阳", "辽宁省"],
  ["盘锦", "辽宁省"],
  ["铁岭", "辽宁省"],
  ["朝阳", "辽宁省"],
  ["葫芦岛", "辽宁省"],
  ["长春", "吉林省"],
  ["吉林", "吉林省"],
  ["四平", "吉林省"],
  ["辽源", "吉林省"],
  ["通化", "吉林省"],
  ["白山", "吉林省"],
  ["松原", "吉林省"],
  ["白城", "吉林省"],
  ["延边", "吉林省"],
  ["哈尔滨", "黑龙江省"],
  ["齐齐哈尔", "黑龙江省"],
  ["鸡西", "黑龙江省"],
  ["鹤岗", "黑龙江省"],
  ["双鸭山", "黑龙江省"],
  ["大庆", "黑龙江省"],
  ["伊春", "黑龙江省"],
  ["佳木斯", "黑龙江省"],
  ["七台河", "黑龙江省"],
  ["牡丹江", "黑龙江省"],
  ["黑河", "黑龙江省"],
  ["绥化", "黑龙江省"],
  ["大兴安岭", "黑龙江省"],
  ["太原", "山西省"],
  ["大同", "山西省"],
  ["阳泉", "山西省"],
  ["长治", "山西省"],
  ["晋城", "山西省"],
  ["朔州", "山西省"],
  ["晋中", "山西省"],
  ["运城", "山西省"],
  ["忻州", "山西省"],
  ["临汾", "山西省"],
  ["吕梁", "山西省"],
  ["石家庄", "河北省"],
  ["唐山", "河北省"],
  ["秦皇岛", "河北省"],
  ["邯郸", "河北省"],
  ["邢台", "河北省"],
  ["保定", "河北省"],
  ["张家口", "河北省"],
  ["承德", "河北省"],
  ["沧州", "河北省"],
  ["廊坊", "河北省"],
  ["衡水", "河北省"],
  ["杭州", "浙江省"],
  ["宁波", "浙江省"],
  ["温州", "浙江省"],
  ["嘉兴", "浙江省"],
  ["湖州", "浙江省"],
  ["绍兴", "浙江省"],
  ["金华", "浙江省"],
  ["衢州", "浙江省"],
  ["舟山", "浙江省"],
  ["台州", "浙江省"],
  ["丽水", "浙江省"],
  ["南昌", "江西省"],
  ["景德镇", "江西省"],
  ["萍乡", "江西省"],
  ["九江", "江西省"],
  ["新余", "江西省"],
  ["鹰潭", "江西省"],
  ["赣州", "江西省"],
  ["吉安", "江西省"],
  ["宜春", "江西省"],
  ["抚州", "江西省"],
  ["上饶", "江西省"],
  ["重庆", "重庆市"],
  ["成都", "四川省"],
  ["自贡", "四川省"],
  ["攀枝花", "四川省"],
  ["泸州", "四川省"],
  ["德阳", "四川省"],
  ["绵阳", "四川省"],
  ["广元", "四川省"],
  ["遂宁", "四川省"],
  ["内江", "四川省"],
  ["乐山", "四川省"],
  ["南充", "四川省"],
  ["眉山", "四川省"],
  ["宜宾", "四川省"],
  ["广安", "四川省"],
  ["达州", "四川省"],
  ["雅安", "四川省"],
  ["巴中", "四川省"],
  ["资阳", "四川省"],
  ["阿坝", "四川省"],
  ["甘孜", "四川省"],
  ["凉山", "四川省"],
  ["贵阳", "贵州省"],
  ["六盘水", "贵州省"],
  ["遵义", "贵州省"],
  ["安顺", "贵州省"],
  ["毕节", "贵州省"],
  ["铜仁", "贵州省"],
  ["黔西南", "贵州省"],
  ["黔东南", "贵州省"],
  ["黔南", "贵州省"],
  ["昆明", "云南省"],
  ["曲靖", "云南省"],
  ["玉溪", "云南省"],
  ["保山", "云南省"],
  ["昭通", "云南省"],
  ["丽江", "云南省"],
  ["普洱", "云南省"],
  ["临沧", "云南省"],
  ["楚雄", "云南省"],
  ["红河", "云南省"],
  ["文山", "云南省"],
  ["西双版纳", "云南省"],
  ["大理", "云南省"],
  ["德宏", "云南省"],
  ["怒江", "云南省"],
  ["迪庆", "云南省"],
  ["拉萨", "西藏自治区"],
  ["日喀则", "西藏自治区"],
  ["昌都", "西藏自治区"],
  ["林芝", "西藏自治区"],
  ["山南", "西藏自治区"],
  ["那曲", "西藏自治区"],
  ["阿里", "西藏自治区"],
  ["西安", "陕西省"],
  ["铜川", "陕西省"],
  ["宝鸡", "陕西省"],
  ["咸阳", "陕西省"],
  ["渭南", "陕西省"],
  ["延安", "陕西省"],
  ["汉中", "陕西省"],
  ["榆林", "陕西省"],
  ["安康", "陕西省"],
  ["商洛", "陕西省"],
  ["兰州", "甘肃省"],
  ["嘉峪关", "甘肃省"],
  ["金昌", "甘肃省"],
  ["白银", "甘肃省"],
  ["天水", "甘肃省"],
  ["武威", "甘肃省"],
  ["张掖", "甘肃省"],
  ["平凉", "甘肃省"],
  ["酒泉", "甘肃省"],
  ["庆阳", "甘肃省"],
  ["定西", "甘肃省"],
  ["陇南", "甘肃省"],
  ["临夏", "甘肃省"],
  ["甘南", "甘肃省"],
  ["西宁", "青海省"],
  ["海东", "青海省"],
  ["海北", "青海省"],
  ["黄南", "青海省"],
  ["海南州", "青海省"],
  ["果洛", "青海省"],
  ["玉树", "青海省"],
  ["海西", "青海省"],
  ["银川", "宁夏回族自治区"],
  ["石嘴山", "宁夏回族自治区"],
  ["吴忠", "宁夏回族自治区"],
  ["固原", "宁夏回族自治区"],
  ["中卫", "宁夏回族自治区"],
  ["乌鲁木齐", "新疆维吾尔自治区"],
  ["克拉玛依", "新疆维吾尔自治区"],
  ["吐鲁番", "新疆维吾尔自治区"],
  ["哈密", "新疆维吾尔自治区"],
  ["昌吉", "新疆维吾尔自治区"],
  ["博尔塔拉", "新疆维吾尔自治区"],
  ["巴音郭楞", "新疆维吾尔自治区"],
  ["阿克苏", "新疆维吾尔自治区"],
  ["克孜勒苏", "新疆维吾尔自治区"],
  ["喀什", "新疆维吾尔自治区"],
  ["和田", "新疆维吾尔自治区"],
  ["伊犁", "新疆维吾尔自治区"],
  ["塔城", "新疆维吾尔自治区"],
  ["阿勒泰", "新疆维吾尔自治区"],
  ["石河子", "新疆维吾尔自治区"],
  ["阿拉尔", "新疆维吾尔自治区"],
  ["图木舒克", "新疆维吾尔自治区"],
  ["五家渠", "新疆维吾尔自治区"],
  ["北屯", "新疆维吾尔自治区"],
  ["铁门关", "新疆维吾尔自治区"],
  ["双河", "新疆维吾尔自治区"],
  ["可克达拉", "新疆维吾尔自治区"],
  ["昆玉", "新疆维吾尔自治区"],
  ["胡杨河", "新疆维吾尔自治区"],
  ["新星", "新疆维吾尔自治区"],
  ["呼和浩特", "内蒙古自治区"],
  ["包头", "内蒙古自治区"],
  ["乌海", "内蒙古自治区"],
  ["赤峰", "内蒙古自治区"],
  ["通辽", "内蒙古自治区"],
  ["鄂尔多斯", "内蒙古自治区"],
  ["呼伦贝尔", "内蒙古自治区"],
  ["巴彦淖尔", "内蒙古自治区"],
  ["乌兰察布", "内蒙古自治区"],
  ["兴安", "内蒙古自治区"],
  ["锡林郭勒", "内蒙古自治区"],
  ["阿拉善", "内蒙古自治区"],
  ["南宁", "广西壮族自治区"],
  ["柳州", "广西壮族自治区"],
  ["桂林", "广西壮族自治区"],
  ["梧州", "广西壮族自治区"],
  ["北海", "广西壮族自治区"],
  ["防城港", "广西壮族自治区"],
  ["钦州", "广西壮族自治区"],
  ["贵港", "广西壮族自治区"],
  ["玉林", "广西壮族自治区"],
  ["百色", "广西壮族自治区"],
  ["贺州", "广西壮族自治区"],
  ["河池", "广西壮族自治区"],
  ["来宾", "广西壮族自治区"],
  ["崇左", "广西壮族自治区"],
];

const 标准城市键列表 = Object.keys(标准城市省份对照).sort((左, 右) => 右.length - 左.length);

const 省份简称: Readonly<Record<string, string>> = {
  内蒙古自治区: "内蒙古",
  广西壮族自治区: "广西",
  西藏自治区: "西藏",
  宁夏回族自治区: "宁夏",
  新疆维吾尔自治区: "新疆",
  香港特别行政区: "香港",
  澳门特别行政区: "澳门",
};

export function 读取省份简称(名称: string): string {
  if (省份简称[名称]) return 省份简称[名称]!;
  return 名称.replace(/(?:省|市|特别行政区)$/u, "");
}

export function 解析区域省份规则(区域名称: string): 区域省份规则 | null {
  const 名称 = 区域名称.trim();
  if (!名称) return null;
  if (/^北区/.test(名称)) return { 省份列表: ["北京市"], 归省方式: "直接" };
  const 单省 = 单省区域规则.find((规则) => 规则.匹配.test(名称));
  if (单省) return { 省份列表: [单省.省份], 归省方式: "直接" };
  const 多省 = 多省区域规则.find((规则) => 规则.匹配.test(名称));
  if (多省) return { 省份列表: 多省.省份列表, 归省方式: "按城市" };
  if ((标准省份全称 as readonly string[]).includes(名称))
    return { 省份列表: [名称], 归省方式: "直接" };
  return null;
}

export function 解析城市省份(城市名称: string): string {
  const 城市 = 城市名称.trim();
  if (!城市) return "";
  const 命中 = 城市省份对照.find(([关键词]) => 城市.startsWith(关键词));
  if (命中) return 命中[1];
  const 精确命中 = 标准城市省份对照[城市];
  if (精确命中) return 精确命中;
  const 前缀键 = 标准城市键列表.find((键) => 键.length >= 2 && 城市.startsWith(键));
  if (前缀键) return 标准城市省份对照[前缀键] || "";
  const 省级精确 = 标准省份全称.find((省) => 城市 === 省 || 城市 === 读取省份简称(省));
  if (省级精确) return 省级精确;
  const 省级前缀 = 标准省份全称.find(
    (省) => 城市.startsWith(省) || 城市.startsWith(读取省份简称(省)),
  );
  return 省级前缀 || "";
}

/** 服务区域兼容标准地市数组与历史逗号/顿号分隔字符串，取首个有效服务城市。 */
export function 解析主要服务城市(服务区域: unknown): string {
  if (Array.isArray(服务区域)) {
    return 服务区域.map((值) => String(值 ?? "").trim()).find(Boolean) || "";
  }
  return (
    String(服务区域 ?? "")
      .trim()
      .split(/[、,，;；|/]+/u)
      .map((值) => 值.trim())
      .find(Boolean) || ""
  );
}

/** 读取渠道服务区域首个值，兼容 JSON 数组与历史字符串。 */
export function 服务区域SQL(别名 = "p"): string {
  return `CASE
    WHEN jsonb_typeof(${别名}.extra_json->'serviceAreas') = 'array'
      THEN COALESCE(${别名}.extra_json->'serviceAreas'->>0, '')
    WHEN jsonb_typeof(${别名}.extra_json->'serviceAreas') = 'string'
      THEN COALESCE(${别名}.extra_json->>'serviceAreas', '')
    ELSE ''
  END`;
}

/** 返回标准省名；无法确认时返回空串，禁止按近似名称猜测。 */
export function 确定渠道省份(区域名称: string, 城市名称: string, 服务区域?: unknown): string {
  const 服务城市 = 解析主要服务城市(服务区域);
  const 服务省份 = 解析城市省份(服务城市);
  if (服务省份) return 服务省份;

  const 城市省份 = 解析城市省份(城市名称);
  const 规则 = 解析区域省份规则(区域名称);
  // 区域缺失时仍可按真实城市归省；城市也无法确认时保持待核对，不做猜测。
  if (!规则) return 城市省份;
  if (规则.归省方式 === "直接") {
    // 服务区域为空时回退所属区域；业绩归属仍由渠道商所属区域决定。
    return 规则.省份列表[0] || 城市省份;
  }
  // 多省区域且服务区域为空时，按渠道所在城市兜底归省。
  return 城市省份;
}

export function 解析统计月份(月份?: string): { 月份: string; 起始日期: string; 结束日期: string } {
  const 默认月份 = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 7);
  const 规范月份 = (月份 || 默认月份).trim();
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(规范月份)) {
    throw new 应用错误(
      "V3_REGIONAL_OVERVIEW_MONTH_INVALID",
      "统计月份格式不正确，请使用 YYYY-MM。",
      400,
    );
  }
  const 年份 = Number(规范月份.slice(0, 4));
  if (年份 < 2000 || 年份 > 2100) {
    throw new 应用错误("V3_REGIONAL_OVERVIEW_MONTH_INVALID", "统计月份超出允许范围。", 400);
  }
  const [年, 月] = 规范月份.split("-").map(Number);
  const 下月 = new Date(Date.UTC(年!, 月!, 1));
  return {
    月份: 规范月份,
    起始日期: `${规范月份}-01`,
    结束日期: 下月.toISOString().slice(0, 10),
  };
}

export function 确定总览范围(
  上下文: 业务用户上下文 | null,
  区域名称列表: string[] = [],
): 区域经营总览范围 {
  if (!上下文) {
    throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再查看经营总揽。", 401);
  }
  if (上下文.roleCode === "superadmin") {
    return {
      类型: "national",
      名称: "全国",
      区域名称列表,
      已映射省份: [...标准省份全称],
      未映射区域: [],
      待核对渠道数: 0,
    };
  }
  if (上下文.roleCode !== "region_manager") {
    throw new 应用错误(
      "V3_REGIONAL_OVERVIEW_FORBIDDEN",
      "经营总揽仅对超级管理员和区域管理员开放。",
      403,
    );
  }
  const 区域名称 = 上下文.regionName.trim();
  if (!区域名称 && !上下文.regionId) {
    throw new 应用错误(
      "V3_REGIONAL_OVERVIEW_SCOPE_REQUIRED",
      "当前区域管理员未绑定正式辖区，不能查看经营总揽。",
      403,
    );
  }
  if (!区域名称) {
    throw new 应用错误(
      "V3_REGIONAL_OVERVIEW_SCOPE_REQUIRED",
      "当前区域管理员缺少正式辖区名称，请先完善组织与数据范围。",
      403,
    );
  }
  const 规则 = 解析区域省份规则(区域名称);
  return {
    类型: "region",
    名称: 区域名称,
    区域名称列表: [区域名称],
    已映射省份: 规则?.省份列表 || [],
    未映射区域: 规则 ? [] : [区域名称],
    待核对渠道数: 0,
  };
}

export function 构建区域经营总览(
  范围: 区域经营总览范围,
  快照: 区域经营总览快照渠道[],
  统计月份: string,
  数据截至 = new Date().toISOString(),
): 区域经营总览 {
  const 省份名称列表 = 范围.已映射省份;
  const 省份表 = new Map<string, 省份经营总览>();
  for (const 名称 of 省份名称列表) {
    省份表.set(名称, 创建空省份(名称));
  }

  const 未映射区域 = new Set(范围.未映射区域);
  let 待核对渠道数 = 0;
  let 渠道总数 = 0;
  let 合作中渠道 = 0;
  let 首单渠道 = 0;
  let 有效商机金额 = 0;
  let 确认订单金额 = 0;
  let 待审批 = 0;
  const 阶段合计 = 创建空阶段();
  const 区域表 = new Map<string, 区域汇总>();
  const 城市表 = new Map<string, 城市经营总览>();

  for (const 渠道 of 快照) {
    const 区域名称 = 渠道.regionName || "未归属区域";
    const 大区名称 = 渠道.bigRegionName || "";
    const 规则 = 解析区域省份规则(区域名称);
    if (!规则) 未映射区域.add(区域名称);
    const 省份名称 = 确定渠道省份(区域名称, 渠道.cityName, 渠道.serviceArea);
    if (!省份名称) 待核对渠道数 += 1;

    渠道总数 += 1;
    const 状态 = 归类渠道状态(渠道.statusCode, 渠道.extraStatus);
    if (状态 === "合作中") 合作中渠道 += 1;
    if (渠道.firstOrder) 首单渠道 += 1;
    有效商机金额 += 渠道.opportunityAmount;
    确认订单金额 += 渠道.confirmedOrderAmount;
    待审批 += 渠道.pendingApprovals;
    for (const 阶段 of 六段成长阶段) {
      if (渠道[阶段.代码]) 阶段合计[阶段.代码] += 1;
    }

    const 区域项 =
      区域表.get(区域名称) ||
      ({
        名称: 区域名称,
        所属大区: 大区名称,
        省份列表: 规则?.省份列表 || [],
        渠道总数: 0,
        合作中渠道: 0,
        首单渠道: 0,
        首单率: 0,
        有效商机金额: 0,
        确认订单金额: 0,
        待审批: 0,
        阶段: 创建空阶段(),
      } satisfies 区域汇总);
    if (!区域项.所属大区 && 大区名称) 区域项.所属大区 = 大区名称;
    区域项.渠道总数 += 1;
    if (状态 === "合作中") 区域项.合作中渠道 += 1;
    if (渠道.firstOrder) 区域项.首单渠道 += 1;
    区域项.有效商机金额 += 渠道.opportunityAmount;
    区域项.确认订单金额 += 渠道.confirmedOrderAmount;
    区域项.待审批 += 渠道.pendingApprovals;
    for (const 阶段 of 六段成长阶段) {
      if (渠道[阶段.代码]) 区域项.阶段[阶段.代码] += 1;
    }
    区域表.set(区域名称, 区域项);

    if (!省份名称 || !省份表.has(省份名称)) continue;
    const 省份 = 省份表.get(省份名称)!;
    省份.渠道总数 += 1;
    if (状态 === "合作中") 省份.合作中渠道 += 1;
    if (渠道.firstOrder) 省份.首单渠道 += 1;
    省份.有效商机金额 += 渠道.opportunityAmount;
    省份.确认订单金额 += 渠道.confirmedOrderAmount;
    省份.待审批 += 渠道.pendingApprovals;
    省份.渠道状态[状态] += 1;
    if (!省份.区域名称列表.includes(区域名称)) 省份.区域名称列表.push(区域名称);
    for (const 阶段 of 六段成长阶段) {
      if (渠道[阶段.代码]) 省份.阶段[阶段.代码] += 1;
    }

    const 城市名称 = (解析主要服务城市(渠道.serviceArea) || 渠道.cityName).trim();
    if (城市名称) {
      const 城市键 = `${省份名称}|${城市名称}`;
      const 城市项 =
        城市表.get(城市键) ||
        ({
          名称: 城市名称,
          省份: 省份名称,
          区域名称列表: [],
          渠道总数: 0,
          合作中渠道: 0,
          首单渠道: 0,
          有效商机金额: 0,
          确认订单金额: 0,
        } satisfies 城市经营总览);
      城市项.渠道总数 += 1;
      if (状态 === "合作中") 城市项.合作中渠道 += 1;
      if (渠道.firstOrder) 城市项.首单渠道 += 1;
      城市项.有效商机金额 += 渠道.opportunityAmount;
      城市项.确认订单金额 += 渠道.confirmedOrderAmount;
      if (!城市项.区域名称列表.includes(区域名称)) 城市项.区域名称列表.push(区域名称);
      城市表.set(城市键, 城市项);
    }
  }

  for (const 省份 of 省份表.values()) {
    省份.首单率 = 比率(省份.首单渠道, 省份.渠道总数);
  }
  for (const 区域名称 of 范围.区域名称列表) {
    if (区域表.has(区域名称)) continue;
    区域表.set(区域名称, {
      名称: 区域名称,
      所属大区: "",
      省份列表: 解析区域省份规则(区域名称)?.省份列表 || [],
      渠道总数: 0,
      合作中渠道: 0,
      首单渠道: 0,
      首单率: 0,
      有效商机金额: 0,
      确认订单金额: 0,
      待审批: 0,
      阶段: 创建空阶段(),
    });
  }
  for (const 区域 of 区域表.values()) {
    区域.首单率 = 比率(区域.首单渠道, 区域.渠道总数);
  }

  const 省份列表 = 省份名称列表.map((名称) => 省份表.get(名称)!).filter(Boolean);
  const 城市列表 = [...城市表.values()]
    .map((城市) => ({
      ...城市,
      有效商机金额: 两位小数(城市.有效商机金额),
      确认订单金额: 两位小数(城市.确认订单金额),
    }))
    .sort(
      (左, 右) =>
        省份名称列表.indexOf(左.省份) - 省份名称列表.indexOf(右.省份) ||
        右.渠道总数 - 左.渠道总数 ||
        左.名称.localeCompare(右.名称, "zh-CN"),
    );
  const 汇总: 区域经营总览汇总 = {
    渠道总数,
    合作中渠道,
    首单渠道,
    首单率: 比率(首单渠道, 渠道总数),
    有效商机金额: 两位小数(有效商机金额),
    确认订单金额: 两位小数(确认订单金额),
    待审批,
  };
  const 阶段 = 六段成长阶段.map((项) => ({ ...项, 数量: 阶段合计[项.代码] }));
  const 最终范围: 区域经营总览范围 = {
    ...范围,
    未映射区域: [...未映射区域].filter(Boolean),
    待核对渠道数,
  };
  return {
    范围: 最终范围,
    统计月份,
    数据截至,
    汇总,
    阶段,
    省份: 省份列表,
    城市: 城市列表,
    区域: [...区域表.values()].sort((左, 右) => 右.渠道总数 - 左.渠道总数),
    经营提醒: 生成经营提醒(最终范围, 汇总, 阶段),
  };
}

export async function 读取PostgreSQL区域经营总览(
  数据库: Pool,
  上下文: 业务用户上下文,
  月份?: string,
): Promise<区域经营总览> {
  const 月份信息 = 解析统计月份(月份);
  const 范围 = 确定总览范围(上下文);
  const 能力 = await 探测数据库能力(数据库);
  const 查询参数: unknown[] = [];
  const 范围条件 = 构建渠道范围条件(上下文, 查询参数);
  const 渠道删除条件 = 能力.has_partner_deleted_at ? "AND p.deleted_at IS NULL" : "";
  const 成员归档条件 = 能力.has_partner_member_archived_at ? "AND pm.archived_at IS NULL" : "";
  const 报备删除条件 = 能力.has_registration_deleted_at ? "AND r.deleted_at IS NULL" : "";
  const 商机删除条件 = 能力.has_opportunity_deleted_at ? "AND o.deleted_at IS NULL" : "";
  const 订单删除条件 = 能力.has_order_deleted_at ? "AND o.deleted_at IS NULL" : "";
  const 证书条件 = 能力.has_certifications
    ? `EXISTS (
        SELECT 1
        FROM channel.partner_members pm
        JOIN org.member_certifications mc ON mc.user_id = pm.user_id
        WHERE pm.partner_id = p.id
          AND pm.status_code = 'active'
          AND (pm.ended_at IS NULL OR pm.ended_at > now())
          ${成员归档条件}
          AND mc.status_code = 'active'
          AND (mc.expires_on IS NULL OR mc.expires_on >= CURRENT_DATE)
      )`
    : "false";
  const 合作步骤 = "COALESCE(pp.extra_json->'cooperationSteps', p.extra_json->'cooperationSteps')";
  const 渠道结果 = await 数据库.query<渠道查询行>(
    `
    SELECT
      p.id::text AS partner_id,
      p.partner_name,
      p.status_code,
      COALESCE(NULLIF(p.extra_json->>'status', ''), '') AS extra_status,
      COALESCE(
        NULLIF(p.city_name, ''),
        NULLIF(p.extra_json->>'city', ''),
        ''
      ) AS city_name,
      COALESCE(NULLIF(${服务区域SQL("p")}, ''), '') AS service_area,
      COALESCE(NULLIF(reg.region_name, ''), NULLIF(p.extra_json->>'region', ''), '') AS region_name,
      COALESCE(
        CASE WHEN reg.region_level = 'big_region' THEN reg.region_name END,
        NULLIF(big_reg.region_name, ''),
        NULLIF(p.extra_json->>'bigRegion', ''),
        ''
      ) AS big_region_name,
      CASE WHEN ${合作步骤}->>'firstVisit' IN ('true', '1') THEN true ELSE false END AS first_visit,
      CASE WHEN ${合作步骤}->>'training' IN ('true', '1') THEN true ELSE false END AS training,
      CASE WHEN ${合作步骤}->>'customerOpen' IN ('true', '1') THEN true ELSE false END AS customer_open,
      ${证书条件} AS certification,
      EXISTS (
        SELECT 1 FROM crm.registrations r
        WHERE r.partner_id = p.id
          AND r.status_code IN ('pending', 'approved', 'converted')
          ${报备删除条件}
      ) AS registration,
      EXISTS (
        SELECT 1 FROM crm.orders o
        WHERE o.partner_id = p.id
          AND o.status_code IN ('confirmed', 'processing', 'shipped', 'completed')
          ${订单删除条件}
      ) AS first_order,
      COALESCE((
        SELECT SUM(o.expected_amount)
        FROM crm.opportunities o
        WHERE o.partner_id = p.id
          AND ${有效商机条件("o")}
          ${商机删除条件}
      ), 0)::text AS opportunity_amount
    FROM channel.partners p
    LEFT JOIN org.regions reg ON reg.id = p.region_id
    LEFT JOIN org.regions big_reg
      ON big_reg.id = reg.parent_region_id
      AND big_reg.region_level = 'big_region'
    LEFT JOIN LATERAL (
      SELECT extra_json
      FROM channel.partner_profiles
      WHERE partner_id = p.id AND status_code = 'active'
      ORDER BY id
      LIMIT 1
    ) pp ON true
    WHERE p.status_code <> 'archived'
      ${渠道删除条件}
      AND (${范围条件})
    ORDER BY p.partner_name
    `,
    查询参数,
  );
  const 渠道快照: 区域经营总览快照渠道[] = 渠道结果.rows.map((行) => ({
    partnerId: 行.partner_id,
    partnerName: 行.partner_name,
    statusCode: 行.status_code,
    extraStatus: 行.extra_status,
    cityName: 行.city_name,
    serviceArea: 行.service_area,
    regionName: 行.region_name,
    bigRegionName: 行.big_region_name,
    firstVisit: 行.first_visit,
    training: 行.training,
    customerOpen: 行.customer_open,
    certification: 行.certification,
    registration: 行.registration,
    firstOrder: 行.first_order,
    opportunityAmount: 数值(行.opportunity_amount),
    confirmedOrderAmount: 0,
    pendingApprovals: 0,
  }));
  const 渠道编号 = 渠道快照.map((项) => 项.partnerId);
  if (渠道编号.length) {
    const [订单结果, 审批结果] = await Promise.all([
      数据库.query<订单金额行>(
        `
        SELECT o.partner_id::text AS partner_id, COALESCE(SUM(o.total_amount), 0)::text AS amount
        FROM crm.orders o
        LEFT JOIN LATERAL (
          SELECT MIN(h.changed_at) AS confirmed_at
          FROM crm.order_status_history h
          WHERE h.order_id = o.id
            AND h.to_status_code IN ('confirmed', 'processing', 'shipped', 'completed')
        ) confirmed ON true
        WHERE o.partner_id = ANY($1::uuid[])
          AND o.status_code IN ('confirmed', 'processing', 'shipped', 'completed')
          ${订单删除条件.replaceAll("o.deleted_at", "o.deleted_at")}
          AND COALESCE(confirmed.confirmed_at, o.updated_at, o.created_at) >= $2::date
          AND COALESCE(confirmed.confirmed_at, o.updated_at, o.created_at) < $3::date
        GROUP BY o.partner_id
        `,
        [渠道编号, 月份信息.起始日期, 月份信息.结束日期],
      ),
      数据库.query<审批数量行>(
        `
        SELECT 审批.partner_id, COUNT(*)::int AS count
        FROM (
          SELECT
            a.id,
            COALESCE(target_partner.id::text, applicant_partner.id::text, target_member.partner_id::text, a.extra_json->>'partnerUuid', '') AS partner_id
          FROM ops.approvals a
          LEFT JOIN channel.partners target_partner
            ON a.target_type = 'partner' AND target_partner.id = a.target_id
          LEFT JOIN channel.partners applicant_partner
            ON applicant_partner.id = a.applicant_partner_id
          LEFT JOIN LATERAL (
            SELECT pm.partner_id
            FROM channel.partner_members pm
            WHERE a.target_type IN ('user', 'staff', 'account')
              AND pm.user_id = a.target_id
            ORDER BY pm.started_at DESC NULLS LAST
            LIMIT 1
          ) target_member ON true
          LEFT JOIN iam.users target_user
            ON a.target_type IN ('user', 'staff', 'account') AND target_user.id = a.target_id
          WHERE a.status_code = 'pending'
            AND (
              a.target_type = 'partner'
              OR a.target_type IN ('user', 'staff', 'account')
            )
            AND (
              (
                a.target_type = 'partner'
                AND target_partner.id IS NOT NULL
                AND (
                  target_partner.status_code = 'pending'
                  OR target_partner.extra_json->>'status' = 'pending'
                )
              )
              OR (
                a.target_type IN ('user', 'staff', 'account')
                AND target_user.id IS NOT NULL
                AND (
                  target_user.status_code = 'pending'
                  OR target_user.extra_json->>'status' = 'pending'
                )
              )
            )
        ) 审批
        WHERE 审批.partner_id = ANY($1::text[])
        GROUP BY 审批.partner_id
        `,
        [渠道编号],
      ),
    ]);
    const 订单表 = new Map(订单结果.rows.map((行) => [行.partner_id, 数值(行.amount)]));
    const 审批表 = new Map(审批结果.rows.map((行) => [行.partner_id, Math.trunc(数值(行.count))]));
    for (const 渠道 of 渠道快照) {
      渠道.confirmedOrderAmount = 订单表.get(渠道.partnerId) || 0;
      渠道.pendingApprovals = 审批表.get(渠道.partnerId) || 0;
    }
  }
  return 构建区域经营总览(范围, 渠道快照, 月份信息.月份);
}

function 构建渠道范围条件(上下文: 业务用户上下文, 参数: unknown[]): string {
  if (上下文.roleCode === "superadmin") return "true";
  if (上下文.roleCode !== "region_manager") return "false";
  const 条件: string[] = [];
  if (上下文.regionId) {
    参数.push(上下文.regionId);
    条件.push(`p.region_id = $${参数.length}::uuid`);
  }
  if (上下文.regionName) {
    参数.push(上下文.regionName);
    条件.push(`p.extra_json->>'region' = $${参数.length}`);
  }
  return 条件.length ? 条件.join(" OR ") : "false";
}

async function 探测数据库能力(数据库: Pool): Promise<数据库能力> {
  const { rows } = await 数据库.query<数据库能力>(
    `
    SELECT
      to_regclass('org.member_certifications') IS NOT NULL AS has_certifications,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'channel' AND table_name = 'partner_members' AND column_name = 'archived_at'
      ) AS has_partner_member_archived_at,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'channel' AND table_name = 'partners' AND column_name = 'deleted_at'
      ) AS has_partner_deleted_at,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'crm' AND table_name = 'registrations' AND column_name = 'deleted_at'
      ) AS has_registration_deleted_at,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'crm' AND table_name = 'opportunities' AND column_name = 'deleted_at'
      ) AS has_opportunity_deleted_at,
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'crm' AND table_name = 'orders' AND column_name = 'deleted_at'
      ) AS has_order_deleted_at
    `,
  );
  return (
    rows[0] || {
      has_certifications: false,
      has_partner_member_archived_at: false,
      has_partner_deleted_at: false,
      has_registration_deleted_at: false,
      has_opportunity_deleted_at: false,
      has_order_deleted_at: false,
    }
  );
}

function 创建空阶段(): Record<阶段代码, number> {
  return {
    firstVisit: 0,
    training: 0,
    customerOpen: 0,
    certification: 0,
    registration: 0,
    firstOrder: 0,
  };
}

function 创建空省份(名称: string): 省份经营总览 {
  return {
    名称,
    简称: 读取省份简称(名称),
    区域名称列表: [],
    渠道总数: 0,
    合作中渠道: 0,
    首单渠道: 0,
    首单率: 0,
    有效商机金额: 0,
    确认订单金额: 0,
    待审批: 0,
    阶段: 创建空阶段(),
    渠道状态: { 合作中: 0, 待审核: 0, 未通过: 0, 已停用: 0 },
  };
}

export function 归类渠道状态(
  状态码: string,
  扩展状态: string,
): "合作中" | "待审核" | "未通过" | "已停用" {
  const 状态 = `${状态码} ${扩展状态}`.toLowerCase();
  if (/pending|待审核/u.test(状态)) return "待审核";
  if (/rejected|驳回|未通过/u.test(状态)) return "未通过";
  if (/disabled|archived|停用|归档/u.test(状态)) return "已停用";
  return "合作中";
}

function 数值(值: string | number | null | undefined): number {
  const 结果 = Number(值 ?? 0);
  return Number.isFinite(结果) ? 结果 : 0;
}

function 两位小数(值: number): number {
  return Math.round(值 * 100) / 100;
}

function 比率(分子: number, 分母: number): number {
  if (!分母) return 0;
  return Math.round((分子 / 分母) * 1000) / 10;
}

function 生成经营提醒(
  范围: 区域经营总览范围,
  汇总: 区域经营总览汇总,
  阶段: Array<{ 代码: 阶段代码; 名称: string; 数量: number }>,
): 经营提醒[] {
  const 提醒: 经营提醒[] = [];
  if (范围.未映射区域.length) {
    提醒.push({
      级别: "high",
      标题: "经营区域尚未配置省份映射",
      描述: `${范围.未映射区域.join("、")} 未纳入省份地图，请先核对区域主数据。`,
    });
  }
  if (范围.待核对渠道数) {
    提醒.push({
      级别: "high",
      标题: `待核对渠道 ${范围.待核对渠道数} 家`,
      描述: "渠道城市缺失或不在经营区域允许省份内，暂未计入省份统计。",
    });
  }
  if (汇总.待审批) {
    提醒.push({
      级别: "medium",
      标题: `待审批 ${汇总.待审批} 项`,
      描述: "包含渠道准入与渠道员工账号审批，建议优先清理等待最久的任务。",
    });
  }
  const 阶段数量 = new Map(阶段.map((项) => [项.代码, 项.数量]));
  let 最大流失 = { 前一阶段: "", 后一阶段: "", 数量: 0 };
  for (let 索引 = 0; 索引 < 阶段.length - 1; 索引 += 1) {
    const 前一阶段 = 阶段[索引]!;
    const 后一阶段 = 阶段[索引 + 1]!;
    const 数量 = Math.max(0, 前一阶段.数量 - 后一阶段.数量);
    if (数量 > 最大流失.数量) {
      最大流失 = { 前一阶段: 前一阶段.名称, 后一阶段: 后一阶段.名称, 数量 };
    }
  }
  if (最大流失.数量) {
    提醒.push({
      级别: "medium",
      标题: `${最大流失.前一阶段} → ${最大流失.后一阶段}流失 ${最大流失.数量} 家`,
      描述: "该环节是当前权限范围内最大转化缺口，可优先安排培训、协访或认证支持。",
    });
  }
  const 首单阶段 = 阶段数量.get("firstOrder") || 0;
  if (汇总.渠道总数 && !首单阶段) {
    提醒.push({
      级别: "low",
      标题: "当前范围暂无首单渠道",
      描述: "建议从已完成商机报备的渠道中筛选重点对象，推进报价与首单转化。",
    });
  }
  if (!汇总.渠道总数) {
    提醒.push({
      级别: "low",
      标题: "当前范围暂无渠道数据",
      描述: "页面按真实业务数据展示，新增渠道或调整辖区后会自动更新。",
    });
  }
  return 提醒.slice(0, 4);
}
