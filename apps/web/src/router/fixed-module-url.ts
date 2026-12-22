/**
 * 桌面业务模块固定入口地址。
 *
 * 内部仍使用 `/admin/products`、`/partner/opportunity` 等路由完成匹配和权限校验，
 * 浏览器地址栏只展示固定外壳：
 *   /admin?view=products
 *   /partner?view=opportunity
 *
 * 这样既统一了用户看到的路径，也保留刷新、回退、深链和旧地址兼容能力。
 */

export type 查询值 = string | null | undefined | Array<string | null>;
export type 查询对象 = Record<string, 查询值>;

interface 固定模块入口 {
  基础路径: "/admin" | "/partner";
}

const 固定模块入口列表: 固定模块入口[] = [{ 基础路径: "/admin" }, { 基础路径: "/partner" }];
const 模块查询键 = "view";

/** 把固定入口查询还原为内部路由地址；非固定入口返回 null。 */
export function 解析固定模块内部地址(
  路径: string,
  查询: 查询对象,
): { 路径: string; 查询: Record<string, string | string[]>; 哈希: string } | null {
  const 基础路径 = 规范化基础路径(路径);
  if (!基础路径) return null;

  const 原始模块 = Array.isArray(查询[模块查询键]) ? 查询[模块查询键]?.[0] : 查询[模块查询键];
  if (typeof 原始模块 !== "string") return null;
  const 模块路径 = 规范化模块路径(原始模块);
  if (!模块路径) return null;

  return {
    路径: `${基础路径}/${模块路径}`,
    查询: 去除模块字段(查询),
    哈希: "",
  };
}

/** 把内部路由地址转换为固定入口地址；非管理端/渠道端路径返回 null。 */
export function 构建固定模块地址(路径: string, 查询: 查询对象 = {}, 哈希 = ""): string | null {
  const 基础路径 = 读取路径所属入口(路径);
  if (!基础路径) return null;
  if (路径 === 基础路径) return `${基础路径}${哈希}`;

  const 模块路径 = 路径.slice(基础路径.length + 1).replace(/^\/+|\/+$/g, "");
  if (!模块路径) return `${基础路径}${哈希}`;

  const 参数 = new URLSearchParams();
  for (const [键, 原始值] of Object.entries(去除模块字段(查询))) {
    if (键 === 模块查询键) continue;
    const 值列表 = Array.isArray(原始值) ? 原始值 : [原始值];
    for (const 值 of 值列表) {
      if (typeof 值 === "string" && 值) 参数.append(键, 值);
    }
  }
  参数.set(模块查询键, 模块路径);
  return `${基础路径}?${参数.toString()}${哈希}`;
}

/** 将当前浏览器地址同步为固定外壳地址；地址未变化时不产生历史记录。 */
export function 同步固定模块地址(路径: string, 查询: 查询对象, 哈希 = ""): void {
  if (typeof window === "undefined") return;
  const 目标地址 = 构建固定模块地址(路径, 查询, 哈希);
  if (!目标地址) return;
  const 当前地址 = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (当前地址 === 目标地址) return;
  window.history.replaceState(window.history.state, "", 目标地址);
}

function 读取路径所属入口(路径: string): "/admin" | "/partner" | null {
  const 规范路径 = String(路径 || "");
  if (规范路径 === "/admin" || 规范路径.startsWith("/admin/")) return "/admin";
  if (规范路径 === "/partner" || 规范路径.startsWith("/partner/")) return "/partner";
  return null;
}

function 规范化基础路径(路径: string): "/admin" | "/partner" | null {
  const 规范路径 = String(路径 || "").replace(/\/+$/, "");
  return 固定模块入口列表.some((入口) => 入口.基础路径 === 规范路径)
    ? (规范路径 as "/admin" | "/partner")
    : null;
}

function 规范化模块路径(原始值: string): string {
  const 模块路径 = 原始值.trim().replace(/^\/+|\/+$/g, "");
  if (!模块路径) return "";
  if (模块路径.includes("..") || 模块路径.includes("\\")) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(模块路径)) return "";
  if (/[?#]/.test(模块路径)) return "";
  return 模块路径;
}

function 去除模块字段(查询: 查询对象): Record<string, string | string[]> {
  const 结果: Record<string, string | string[]> = {};
  for (const [键, 值] of Object.entries(查询)) {
    if (键 === 模块查询键 || 值 === null || 值 === undefined) continue;
    if (Array.isArray(值)) {
      const 有效值 = 值.filter((项): 项 is string => typeof 项 === "string");
      if (有效值.length) 结果[键] = 有效值;
      continue;
    }
    结果[键] = 值;
  }
  return 结果;
}
