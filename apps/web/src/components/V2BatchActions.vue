<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const 属性 = defineProps<{
  导入目标?: string | null;
  可导出?: boolean;
}>();

const 发出 = defineEmits<{
  (事件: "导出"): void;
}>();

const 容器 = ref<HTMLDetailsElement | null>(null);
const 有可用操作 = computed(() => Boolean(属性.导入目标) || Boolean(属性.可导出));

function 关闭菜单() {
  if (容器.value) 容器.value.open = false;
}

function 触发导出() {
  关闭菜单();
  发出("导出");
}

function 处理页面点击(事件: MouseEvent) {
  if (!容器.value?.open) return;
  if (事件.target instanceof Node && 容器.value.contains(事件.target)) return;
  关闭菜单();
}

onMounted(() => document.addEventListener("click", 处理页面点击));
onBeforeUnmount(() => document.removeEventListener("click", 处理页面点击));
</script>

<template>
  <button
    v-if="!有可用操作"
    class="v2-顶部主操作 v2-顶部次操作 v2-顶部操作槽"
    type="button"
    disabled
  >
    ⇅ 批量
  </button>
  <details v-else ref="容器" class="v2-顶部批量">
    <summary class="v2-顶部主操作 v2-顶部次操作 v2-顶部操作槽 v2-顶部批量入口">
      ⇅ 批量
      <i class="v2-顶部批量箭头" aria-hidden="true"></i>
    </summary>
    <div class="v2-顶部批量面板">
      <RouterLink v-if="属性.导入目标" class="v2-顶部批量项" :to="属性.导入目标" @click="关闭菜单">
        批量导入
      </RouterLink>
      <button v-else class="v2-顶部批量项" type="button" disabled>批量导入</button>
      <button class="v2-顶部批量项" type="button" :disabled="!属性.可导出" @click="触发导出">
        批量导出
      </button>
    </div>
  </details>
</template>

<style scoped>
.v2-顶部批量 {
  position: relative;
}

.v2-顶部批量 > summary {
  list-style: none;
  cursor: pointer;
  user-select: none;
}

.v2-顶部批量 > summary::-webkit-details-marker {
  display: none;
}

.v2-顶部批量箭头 {
  width: 6px;
  height: 6px;
  margin-left: 2px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(45deg) translateY(-1px);
  transition: transform 150ms ease;
}

.v2-顶部批量[open] .v2-顶部批量箭头 {
  transform: rotate(225deg) translate(-1px, -1px);
}

.v2-顶部批量面板 {
  position: absolute;
  top: calc(100% + 7px);
  right: 0;
  z-index: 240;
  display: grid;
  min-width: 132px;
  padding: 5px;
  border: 1px solid #d6e4f2;
  border-radius: 10px;
  background: #ffffff;
  box-shadow: 0 14px 32px rgba(32, 68, 112, 0.16);
}

.v2-顶部批量项 {
  display: flex;
  min-height: 34px;
  align-items: center;
  padding: 0 11px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #29415f;
  font-size: 12px;
  text-align: left;
  white-space: nowrap;
}

.v2-顶部批量项:hover:not(:disabled),
.v2-顶部批量项:focus-visible:not(:disabled) {
  background: #eef5ff;
  color: #1d56b5;
}

.v2-顶部批量项:focus-visible {
  outline: 2px solid #8bb6ee;
  outline-offset: -2px;
}

.v2-顶部批量项:disabled {
  color: #a8b3c2;
  cursor: not-allowed;
}
</style>
