/** 快捷筛选时间范围：供商机、订单、客户、渠道列表共用，不改变既有高级搜索时间口径。 */

export type 快捷时间范围值 =
  | "all"
  | "today"
  | "yesterday"
  | "thisWeek"
  | "lastWeek"
  | "thisMonth"
  | "lastMonth"
  | "thisQuarter"
  | "halfYear"
  | "year"
  | "custom";

export interface 快捷时间选项 {
  标签: string;
  值: 快捷时间范围值;
}

export const 快捷时间选项列表: 快捷时间选项[] = [
  { 标签: "全部", 值: "all" },
  { 标签: "今天", 值: "today" },
  { 标签: "昨天", 值: "yesterday" },
  { 标签: "本周", 值: "thisWeek" },
  { 标签: "上周", 值: "lastWeek" },
  { 标签: "本月", 值: "thisMonth" },
  { 标签: "上月", 值: "lastMonth" },
  { 标签: "本季度", 值: "thisQuarter" },
  { 标签: "近半年", 值: "halfYear" },
  { 标签: "近一年", 值: "year" },
  { 标签: "自定义时间段", 值: "custom" },
];

export interface 快捷时间边界 {
  开始?: number;
  结束?: number;
}

function 当天开始(日期: Date): Date {
  return new Date(日期.getFullYear(), 日期.getMonth(), 日期.getDate());
}

function 增加天数(日期: Date, 天数: number): Date {
  const 结果 = new Date(日期);
  结果.setDate(结果.getDate() + 天数);
  return 结果;
}

function 解析日期输入(值: string): Date | null {
  const 匹配 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(值.trim());
  if (!匹配) return null;
  const 年 = Number(匹配[1]);
  const 月 = Number(匹配[2]);
  const 日 = Number(匹配[3]);
  const 日期 = new Date(年, 月 - 1, 日);
  if (日期.getFullYear() !== 年 || 日期.getMonth() !== 月 - 1 || 日期.getDate() !== 日) {
    return null;
  }
  return 日期;
}

function 周一零点(日期: Date): Date {
  const 今天 = 当天开始(日期);
  const 星期 = 今天.getDay();
  return 增加天数(今天, 星期 === 0 ? -6 : 1 - 星期);
}

/** 统一计算快捷时间边界；结束边界使用次日零点，保证覆盖结束日期当天。 */
export function 计算快捷时间边界(
  范围: 快捷时间范围值,
  开始日期 = "",
  结束日期 = "",
  当前时间 = new Date(),
): 快捷时间边界 | null {
  if (范围 === "all") return null;

  if (范围 === "custom") {
    const 开始 = 解析日期输入(开始日期);
    const 结束日 = 解析日期输入(结束日期);
    if (!开始 && !结束日) return null;
    return {
      ...(开始 ? { 开始: 开始.getTime() } : {}),
      ...(结束日 ? { 结束: 增加天数(结束日, 1).getTime() } : {}),
    };
  }

  const 今天 = 当天开始(当前时间);
  const 明天 = 增加天数(今天, 1);
  if (范围 === "today") return { 开始: 今天.getTime(), 结束: 明天.getTime() };
  if (范围 === "yesterday") {
    const 昨天 = 增加天数(今天, -1);
    return { 开始: 昨天.getTime(), 结束: 今天.getTime() };
  }
  if (范围 === "thisWeek") {
    const 周一 = 周一零点(当前时间);
    return { 开始: 周一.getTime(), 结束: 增加天数(周一, 7).getTime() };
  }
  if (范围 === "lastWeek") {
    const 本周一 = 周一零点(当前时间);
    return {
      开始: 增加天数(本周一, -7).getTime(),
      结束: 本周一.getTime(),
    };
  }
  if (范围 === "thisMonth" || 范围 === "lastMonth") {
    const 基准月 = 范围 === "thisMonth" ? 今天.getMonth() : 今天.getMonth() - 1;
    const 月初 = new Date(今天.getFullYear(), 基准月, 1);
    const 下月初 = new Date(今天.getFullYear(), 基准月 + 1, 1);
    return { 开始: 月初.getTime(), 结束: 下月初.getTime() };
  }
  if (范围 === "thisQuarter") {
    const 季度首月 = Math.floor(今天.getMonth() / 3) * 3;
    const 季度初 = new Date(今天.getFullYear(), 季度首月, 1);
    const 下季度初 = new Date(今天.getFullYear(), 季度首月 + 3, 1);
    return { 开始: 季度初.getTime(), 结束: 下季度初.getTime() };
  }

  const 天数 = 范围 === "halfYear" ? 183 : 365;
  return {
    开始: 增加天数(今天, -天数).getTime(),
    结束: 明天.getTime(),
  };
}

function 读取记录时间(row: unknown, 字段键列表: string[]): number | null {
  const 记录 = (row || {}) as Record<string, unknown>;
  const 原始 = (记录.原始数据 || {}) as Record<string, unknown>;
  for (const 键 of 字段键列表) {
    const 值 = 记录[键] ?? 原始[键];
    if (值 === null || 值 === undefined || String(值).trim() === "") continue;
    const 时间 = new Date(String(值)).getTime();
    if (Number.isFinite(时间)) return 时间;
  }
  return null;
}

/** 按指定时间字段判断记录是否落在快捷时间范围内；未选择时间或自定义日期为空时不过滤。 */
export function 匹配快捷时间(
  row: unknown,
  范围: 快捷时间范围值,
  开始日期 = "",
  结束日期 = "",
  字段键列表: string[] = ["创建时间", "createdAt", "created_at"],
  当前时间 = new Date(),
): boolean {
  const 边界 = 计算快捷时间边界(范围, 开始日期, 结束日期, 当前时间);
  if (!边界) return true;
  const 时间 = 读取记录时间(row, 字段键列表);
  if (时间 === null) return false;
  if (边界.开始 !== undefined && 时间 < 边界.开始) return false;
  if (边界.结束 !== undefined && 时间 >= 边界.结束) return false;
  return true;
}
