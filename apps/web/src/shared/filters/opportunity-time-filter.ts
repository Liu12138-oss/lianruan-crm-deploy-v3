/** 商机列表时间筛选：统一处理快捷周期、自定义日期与创建/更新时间字段。 */

export const 商机时间维度选项 = ["创建时间", "更新时间"] as const;
export type 商机时间维度 = (typeof 商机时间维度选项)[number];

export const 商机时间范围选项 = [
  "不限",
  "本周",
  "本月",
  "本季度",
  "近半年",
  "近一年",
  "自定义",
] as const;
export type 商机时间范围 = (typeof 商机时间范围选项)[number];

export interface 商机时间筛选条件 {
  维度: 商机时间维度;
  范围: 商机时间范围;
  开始日期: string;
  结束日期: string;
}

export interface 商机时间边界 {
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

/** 结束边界统一使用“次日零点”，保证自定义结束日期覆盖当天全部时间。 */
export function 计算商机时间边界(
  条件: 商机时间筛选条件,
  当前时间 = new Date(),
): 商机时间边界 | null {
  if (条件.范围 === "不限") return null;

  if (条件.范围 === "自定义") {
    const 开始 = 解析日期输入(条件.开始日期);
    const 结束日 = 解析日期输入(条件.结束日期);
    if (!开始 && !结束日) return null;
    return {
      ...(开始 ? { 开始: 开始.getTime() } : {}),
      ...(结束日 ? { 结束: 增加天数(结束日, 1).getTime() } : {}),
    };
  }

  const 今天 = 当天开始(当前时间);
  if (条件.范围 === "本周") {
    const 星期 = 今天.getDay();
    const 周一 = 增加天数(今天, 星期 === 0 ? -6 : 1 - 星期);
    return { 开始: 周一.getTime(), 结束: 增加天数(周一, 7).getTime() };
  }
  if (条件.范围 === "本月") {
    const 月初 = new Date(今天.getFullYear(), 今天.getMonth(), 1);
    const 下月初 = new Date(今天.getFullYear(), 今天.getMonth() + 1, 1);
    return { 开始: 月初.getTime(), 结束: 下月初.getTime() };
  }
  if (条件.范围 === "本季度") {
    const 季度首月 = Math.floor(今天.getMonth() / 3) * 3;
    const 季度初 = new Date(今天.getFullYear(), 季度首月, 1);
    const 下季度初 = new Date(今天.getFullYear(), 季度首月 + 3, 1);
    return { 开始: 季度初.getTime(), 结束: 下季度初.getTime() };
  }

  const 天数 = 条件.范围 === "近半年" ? 183 : 365;
  const 明日零点 = 增加天数(今天, 1);
  return {
    开始: 增加天数(今天, -天数).getTime(),
    结束: 明日零点.getTime(),
  };
}

function 读取记录时间(row: unknown, 维度: 商机时间维度): number | null {
  const 记录 = (row || {}) as Record<string, unknown>;
  const 原始 = (记录.原始数据 || {}) as Record<string, unknown>;
  const 键列表 =
    维度 === "创建时间"
      ? ["创建时间", "createdAt", "created_at"]
      : ["更新时间", "updatedAt", "updated_at"];
  for (const 键 of 键列表) {
    const 值 = 记录[键] ?? 原始[键];
    if (值 === null || 值 === undefined || String(值).trim() === "") continue;
    const 时间 = new Date(String(值)).getTime();
    if (Number.isFinite(时间)) return 时间;
  }
  return null;
}

export function 匹配商机时间筛选(
  row: unknown,
  条件: 商机时间筛选条件,
  当前时间 = new Date(),
): boolean {
  const 边界 = 计算商机时间边界(条件, 当前时间);
  if (!边界) return true;
  const 时间 = 读取记录时间(row, 条件.维度);
  if (时间 === null) return false;
  if (边界.开始 !== undefined && 时间 < 边界.开始) return false;
  if (边界.结束 !== undefined && 时间 >= 边界.结束) return false;
  return true;
}

function 格式化日期(时间: number): string {
  const 日期 = new Date(时间);
  const 补零 = (值: number) => String(值).padStart(2, "0");
  return `${日期.getFullYear()}/${补零(日期.getMonth() + 1)}/${补零(日期.getDate())}`;
}

export function 商机时间筛选摘要(条件: 商机时间筛选条件, 当前时间 = new Date()): string {
  if (条件.范围 === "不限") return "";
  const 边界 = 计算商机时间边界(条件, 当前时间);
  if (!边界) return `${条件.维度}：自定义`;
  const 开始 = 边界.开始 === undefined ? "最早" : 格式化日期(边界.开始);
  const 结束 =
    边界.结束 === undefined ? "至今" : 格式化日期(Math.max(边界.开始 || 0, 边界.结束 - 1));
  return `${条件.维度}：${条件.范围}（${开始} 至 ${结束}）`;
}
