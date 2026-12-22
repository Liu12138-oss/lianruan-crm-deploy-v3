import { ref } from "vue";

export type 当前列表导出器 = () => void | Promise<void>;

const 导出器 = ref<当前列表导出器 | null>(null);

/** 页面挂载时注册自己的导出动作，顶栏只负责触发，不直接读取业务列表。 */
export function 注册当前列表导出(处理器: 当前列表导出器): void {
  导出器.value = 处理器;
}

/** 仅当仍是自己注册的处理器时才清空，避免路由切换时误删新页面的导出动作。 */
export function 注销当前列表导出(处理器: 当前列表导出器): void {
  if (导出器.value === 处理器) 导出器.value = null;
}

export function 当前列表导出状态() {
  return 导出器;
}

export async function 触发当前列表导出(): Promise<void> {
  await 导出器.value?.();
}

export function 导出日期戳(时间 = new Date()): string {
  const 补零 = (值: number) => String(值).padStart(2, "0");
  return `${时间.getFullYear()}${补零(时间.getMonth() + 1)}${补零(时间.getDate())}-${补零(时间.getHours())}${补零(时间.getMinutes())}`;
}

function 单元格文本(值: string | number | null | undefined): string {
  const 文本 = 值 === null || 值 === undefined ? "" : String(值);
  // 表格软件会把 =、+、-、@ 开头的单元格当公式执行，导出前按文本处理。
  return /^[=+\-@]/.test(文本) ? `'${文本}` : 文本;
}

function 转义单元格(值: string | number | null | undefined): string {
  const 文本 = 单元格文本(值);
  return /[",\r\n]/.test(文本) ? `"${文本.replace(/"/g, '""')}"` : 文本;
}

export function 列表CSV文本(
  表头: string[],
  行: Array<Array<string | number | null | undefined>>,
): string {
  return [表头, ...行].map((列) => 列.map(转义单元格).join(",")).join("\r\n");
}

export function 下载列表CSV(
  文件名: string,
  表头: string[],
  行: Array<Array<string | number | null | undefined>>,
): void {
  const 内容 = 列表CSV文本(表头, 行);
  const 文件 = new Blob([`\uFEFF${内容}`], { type: "text/csv;charset=utf-8" });
  const 地址 = URL.createObjectURL(文件);
  const 链接 = document.createElement("a");
  链接.href = 地址;
  链接.download = 文件名;
  链接.style.display = "none";
  document.body.appendChild(链接);
  链接.click();
  链接.remove();
  URL.revokeObjectURL(地址);
}
