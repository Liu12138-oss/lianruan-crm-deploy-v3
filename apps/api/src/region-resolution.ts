export interface 区域状态记录 {
  id: string;
  regionName: string;
  statusCode: string;
}

/**
 * 历史迁移可能同时留下同名的启用区域与停用区域。
 * 当业务记录仍指向停用区域时，仅在存在唯一同名启用区域的情况下回退，避免同名多启用区域时误判。
 */
export function 选择启用同名区域(
  当前: 区域状态记录 | null,
  同名启用区域: 区域状态记录[],
): string | null {
  if (!当前) return null;
  if (当前.statusCode === "active") return 当前.id;
  if (当前.statusCode !== "disabled") return 当前.id;
  const 唯一启用 = 同名启用区域.filter((区域) => 区域.statusCode === "active");
  return 唯一启用.length === 1 ? 唯一启用[0]!.id : 当前.id;
}
