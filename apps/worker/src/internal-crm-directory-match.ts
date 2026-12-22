import type { 内部Crm目录用户 } from "./internal-crm-client.js";

export interface 待匹配区管 {
  userId: string;
  username: string;
  displayName: string;
  email: string;
}

export interface 自动匹配结果 {
  userId: string;
  username: string;
  displayName: string;
  internalCrmUserId: string;
  internalCrmUsername: string;
  internalCrmDepartmentId: string;
  matchBy: "email" | "name";
}

export function 匹配唯一内部Crm用户(
  区管: 待匹配区管,
  目录: 内部Crm目录用户[],
  已占用编号: ReadonlySet<string>,
): 自动匹配结果 | null {
  const 邮箱 = 规范化匹配值(区管.email);
  if (邮箱) {
    const 邮箱候选 = 目录.filter((用户) => 规范化匹配值(用户.email) === 邮箱);
    if (邮箱候选.length) {
      return 构建匹配结果(区管, 邮箱候选, "email", 已占用编号);
    }
  }
  const 姓名 = 规范化匹配值(区管.displayName);
  if (!姓名) return null;
  const 姓名候选 = 目录.filter((用户) => 规范化匹配值(用户.displayName) === 姓名);
  return 构建匹配结果(区管, 姓名候选, "name", 已占用编号);
}

function 构建匹配结果(
  区管: 待匹配区管,
  候选列表: 内部Crm目录用户[],
  matchBy: "email" | "name",
  已占用编号: ReadonlySet<string>,
): 自动匹配结果 | null {
  if (候选列表.length !== 1) return null;
  const 候选 = 候选列表[0];
  if (!候选 || !候选.usable || 已占用编号.has(候选.internalCrmUserId)) return null;
  return {
    userId: 区管.userId,
    username: 区管.username,
    displayName: 区管.displayName,
    internalCrmUserId: 候选.internalCrmUserId,
    internalCrmUsername: 候选.displayName,
    internalCrmDepartmentId: 候选.departmentId,
    matchBy,
  };
}

function 规范化匹配值(值: string): string {
  return String(值 || "")
    .trim()
    .toLowerCase();
}
