/** 渠道活跃度满分：每年成交 1 单记 1 分，最多 10 分。 */
export const 渠道活跃度满分 = 10;

/** 将成交订单数换算为活跃度分值；异常值按 0 处理，超过满分按满分处理。字段名保持兼容。 */
export function 计算渠道活跃度份数(成交订单数: number): number {
  const 数值 = Number(成交订单数);
  if (!Number.isFinite(数值) || 数值 <= 0) return 0;
  return Math.min(渠道活跃度满分, Math.trunc(数值));
}
