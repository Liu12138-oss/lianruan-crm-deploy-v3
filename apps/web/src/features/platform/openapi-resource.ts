/**
 * 处理“全部资源”和具体资源的互斥勾选：
 * - 新勾选“全部资源”时，清空具体资源；
 * - 已勾选“全部资源”时再勾选具体资源，转成具体资源；
 * - 取消勾选全部后保留当前具体资源。
 */
export function 同步资源勾选(上次选择: string[], 当前选择: string[]): string[] {
  const 上次集合 = new Set(上次选择.filter(Boolean));
  const 当前集合 = new Set(当前选择.filter(Boolean));
  const 本轮新勾选全部 = 当前集合.has("*") && !上次集合.has("*");
  if (本轮新勾选全部) return ["*"];
  if (当前集合.has("*") && 当前集合.size > 1) {
    return Array.from(当前集合).filter((项) => 项 !== "*");
  }
  return Array.from(当前集合);
}
