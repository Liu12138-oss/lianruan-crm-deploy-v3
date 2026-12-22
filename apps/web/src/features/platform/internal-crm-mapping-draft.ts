import type { 内部Crm区管映射项, 内部Crm目录用户 } from "../../api/internal-crm-sync-client.js";

export interface 内部Crm映射草稿行 extends 内部Crm区管映射项 {
  草稿: {
    internalCrmUserId: string;
    internalCrmUsername: string;
    internalCrmDepartmentId: string;
    statusCode: "active" | "disabled";
  };
  选中候选编号: string;
}

export function 唯一内部Crm候选(项: 内部Crm映射草稿行): 内部Crm目录用户 | null {
  const 候选列表 = 项.internalCrmCandidates || [];
  if (!候选列表.length) return null;
  const 唯一编号集合 = new Set(候选列表.map((候选) => 候选.internalCrmUserId));
  if (唯一编号集合.size !== 1) return null;
  return 候选列表[0] || null;
}

export function 可以填入唯一候选(项: 内部Crm映射草稿行): boolean {
  const 候选 = 唯一内部Crm候选(项);
  if (!候选) return false;
  const 当前编号 = 项.草稿.internalCrmUserId.trim();
  return !当前编号 || 当前编号 === 候选.internalCrmUserId;
}

export function 映射有未保存变更(项: 内部Crm映射草稿行): boolean {
  const 草稿编号 = 项.草稿.internalCrmUserId.trim();
  if (!草稿编号) return false;
  const 原状态 = 项.statusCode === "disabled" ? "disabled" : "active";
  return (
    草稿编号 !== 项.internalCrmUserId ||
    项.草稿.internalCrmUsername.trim() !== 项.internalCrmUsername ||
    项.草稿.internalCrmDepartmentId.trim() !== 项.internalCrmDepartmentId ||
    项.草稿.statusCode !== 原状态
  );
}
