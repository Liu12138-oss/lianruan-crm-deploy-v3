import { shallowRef } from "vue";

export interface 当前页面主操作 {
  文案: string;
  执行: () => void | Promise<void>;
}

const 主操作 = shallowRef<当前页面主操作 | null>(null);

/** 页面挂载时注册自己的主操作；顶栏只负责触发，不侵入各页面内部逻辑。 */
export function 注册当前页面主操作(操作: 当前页面主操作): void {
  主操作.value = 操作;
}

/** 仅清空仍是自己注册的操作，避免路由切换时误删新页面动作。 */
export function 注销当前页面主操作(操作: 当前页面主操作): void {
  if (主操作.value === 操作) 主操作.value = null;
}

export function 当前页面主操作状态() {
  return 主操作;
}

export async function 触发当前页面主操作(): Promise<void> {
  await 主操作.value?.执行();
}
