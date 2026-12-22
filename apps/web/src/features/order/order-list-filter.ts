import type { 平台角色 } from "../../shared/permission/role.js";

export type 订单列表分区 = "全部" | "待我处理" | "已完成";

const 通用待处理 = new Set([
  "pending",
  "pending_primary_confirm",
  "region_pending",
  "primary_confirmed",
  "pending_superadmin_confirm",
  "returned_to_primary",
  "returned_to_secondary",
  "returned_to_region",
]);

const 渠道已完成 = new Set([
  "primary_confirmed",
  "pending_superadmin_confirm",
  "confirmed",
  "processing",
  "shipped",
  "completed",
]);

const 区管已完成 = new Set([
  "pending_superadmin_confirm",
  "confirmed",
  "processing",
  "shipped",
  "completed",
]);

/** 成交订单统一口径：已确认并进入履约流程，不含待确认、退回和取消。 */
export const 成交订单状态 = new Set(["confirmed", "processing", "shipped", "completed"]);

const 超管已完成 = 成交订单状态;

/**
 * 订单中心分区按当前账号的真实待办口径计算。
 * 渠道用户完成一级确认后，订单进入区管环节，但对该渠道仍属于“已完成”。
 */
export function 订单匹配列表分区(状态: string, 分区: 订单列表分区, 角色: 平台角色): boolean {
  if (分区 === "全部") return true;
  if (分区 === "待我处理") {
    if (角色 === "region_manager")
      return ["primary_confirmed", "returned_to_region"].includes(状态);
    if (角色 === "superadmin") return 状态 === "pending_superadmin_confirm";
    return 通用待处理.has(状态);
  }
  if (角色 === "region_manager") return 区管已完成.has(状态);
  if (角色 === "superadmin") return 超管已完成.has(状态);
  return 渠道已完成.has(状态);
}

/** 订单快捷筛选阶段分组：按真实审批与履约状态归类，不改变列表页签的待办口径。 */
export function 订单阶段筛选分组(状态码: unknown): string {
  const 代码 = String(状态码 ?? "")
    .trim()
    .toLowerCase();
  if (!代码) return "";
  if (["pending", "pending_primary_confirm"].includes(代码)) return "待一级确认";
  if (代码 === "primary_confirmed") return "一级已确认";
  if (代码 === "region_pending") return "待区管确认";
  if (代码 === "pending_superadmin_confirm") return "待超管确认";
  if (代码 === "confirmed") return "已确认";
  if (代码 === "processing") return "处理中";
  if (代码 === "shipped") return "已发货";
  if (代码 === "completed") return "已完成";
  if (["returned_to_primary", "returned_to_secondary", "returned_to_region"].includes(代码)) {
    return "已退回";
  }
  if (["primary_rejected", "rejected"].includes(代码)) return "已驳回";
  if (["cancelled", "canceled"].includes(代码)) return "已取消";
  return "其他";
}
