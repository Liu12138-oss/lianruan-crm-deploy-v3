export type 渠道合作状态代码 = "active" | "deprecated";

function 文本(值: unknown): string {
  return 值 === undefined || 值 === null ? "" : String(值).trim();
}

export function 读取合作状态代码(值: unknown): 渠道合作状态代码 {
  const 代码 = 文本(值).toLowerCase();
  return 代码 === "deprecated" || 代码 === "弃用" ? "deprecated" : "active";
}

export function 合作状态文本(值: unknown): string {
  return 读取合作状态代码(值) === "deprecated" ? "弃用" : "合作中";
}

export function 当前上海日期文本(): string {
  const 部分 = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const 值 = Object.fromEntries(部分.map((项) => [项.type, 项.value]));
  return `${值.year}-${值.month}-${值.day}`;
}

export function 合作级别是否过期(结束日期: unknown, 服务端标记?: unknown): boolean {
  if (typeof 服务端标记 === "boolean") return 服务端标记;
  const 日期 = 文本(结束日期);
  return !日期 || 日期 < 当前上海日期文本();
}

export function 合作级别有效期文本(
  合作状态: unknown,
  结束日期: unknown,
  服务端标记?: unknown,
): string {
  if (读取合作状态代码(合作状态) === "deprecated") return "—";
  return 合作级别是否过期(结束日期, 服务端标记) ? "已过期" : "有效";
}

export function 合作日期区间文本(开始日期: unknown, 结束日期: unknown): string {
  const 开始 = 文本(开始日期);
  const 结束 = 文本(结束日期);
  if (!开始 && !结束) return "未填写（按已过期处理）";
  return `${开始 || "未填写"} 至 ${结束 || "未填写"}`;
}
