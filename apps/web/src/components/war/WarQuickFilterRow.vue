<script setup lang="ts">
import type { 快捷筛选组 } from "./types.js";

const props = defineProps<{
  组: 快捷筛选组;
  值: Record<string, string>;
}>();

const emit = defineEmits<{
  更新: [键: string, 值: string];
}>();

function 默认选项值(组: 快捷筛选组): string {
  return 组.选项?.[0]?.值 || "";
}

function 自定义开始键(组: 快捷筛选组): string {
  return 组.自定义开始键 || `${组.键}开始`;
}

function 自定义结束键(组: 快捷筛选组): string {
  return 组.自定义结束键 || `${组.键}结束`;
}

function 当前自定义开始(组: 快捷筛选组): string {
  return props.值[自定义开始键(组)] || "";
}

function 当前自定义结束(组: 快捷筛选组): string {
  return props.值[自定义结束键(组)] || "";
}

function 更新(键: string, 值: string): void {
  emit("更新", 键, 值);
}
</script>

<template>
  <div :class="组.类型 === '选项' ? '快捷筛选选项' : '快捷筛选字段组'">
    <template v-if="组.类型 === '选项'">
      <button
        v-for="选项 in 组.选项 || []"
        :key="选项.值"
        type="button"
        class="筛选胶囊"
        :class="{
          激活: (值[组.键] ?? 默认选项值(组)) === 选项.值,
          自定义激活: 组.自定义日期 && 选项.值 === 'custom' && 值[组.键] === 'custom',
        }"
        :aria-pressed="(值[组.键] ?? 默认选项值(组)) === 选项.值"
        @click="更新(组.键, 选项.值)"
      >
        {{ 选项.标签 }}
      </button>
      <span v-if="组.自定义日期 && 值[组.键] === 'custom'" class="快捷日期范围">
        <input
          class="快捷日期输入"
          type="date"
          :value="当前自定义开始(组)"
          aria-label="自定义开始日期"
          @change="更新(自定义开始键(组), ($event.target as HTMLInputElement).value)"
        />
        <span class="快捷日期分隔">至</span>
        <input
          class="快捷日期输入"
          type="date"
          :value="当前自定义结束(组)"
          aria-label="自定义结束日期"
          @change="更新(自定义结束键(组), ($event.target as HTMLInputElement).value)"
        />
      </span>
    </template>

    <template v-else>
      <label v-for="字段 in 组.字段 || []" :key="字段.键" class="快捷字段">
        <span>{{ 字段.标签 }}</span>
        <select
          class="快捷下拉"
          :class="{ 窄: 字段.窄 }"
          :value="值[字段.键] ?? 字段.选项[0]?.值 ?? ''"
          :aria-label="字段.标签"
          @change="更新(字段.键, ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="选项 in 字段.选项" :key="选项.值" :value="选项.值">
            {{ 选项.标签 }}
          </option>
        </select>
      </label>
    </template>
  </div>
</template>

<style scoped>
.快捷筛选选项,
.快捷筛选字段组 {
  min-width: 0;
  min-height: 30px;
  align-items: center;
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 0;
  scrollbar-width: none;
}
.快捷筛选选项::-webkit-scrollbar,
.快捷筛选字段组::-webkit-scrollbar {
  display: none;
}
.快捷筛选选项 {
  display: flex;
  gap: 2px 5px;
}
.筛选胶囊 {
  flex: 0 0 auto;
  padding: 2px 7px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #4c6278;
  font-weight: 400 !important;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background 0.14s ease,
    color 0.14s ease,
    border-color 0.14s ease;
}
.筛选胶囊:hover {
  background: #f2f8ff;
  color: #2862ca;
}
.筛选胶囊.激活 {
  border-color: #bfd7ff;
  background: #e8f2ff;
  color: #1f5fd6;
  font-weight: 700 !important;
  box-shadow: inset 0 0 0 1px rgba(47, 105, 237, 0.03);
}
.筛选胶囊.自定义激活 {
  border-color: #d4d8ff;
  background: #f4f6ff;
  color: #4d55c9;
}
.快捷筛选字段组 {
  display: flex;
  gap: 4px 12px;
}
.快捷字段 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #5b7187;
  white-space: nowrap;
}
.快捷下拉 {
  flex: 0 0 auto;
  height: 26px;
  min-width: 112px;
  padding: 0 24px 0 8px;
  border: 1px solid #cbd9e9;
  border-radius: 6px;
  outline: none;
  background-color: #ffffff;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%236b8299' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 9px center;
  color: #3e536a;
  appearance: none;
  cursor: pointer;
}
.快捷下拉.窄 {
  min-width: 110px;
}
.快捷下拉:focus {
  border-color: #8cb5ee;
  box-shadow: 0 0 0 2px rgba(47, 105, 237, 0.08);
}
.快捷日期范围 {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 5px;
  margin-left: 4px;
}
.快捷日期输入 {
  flex: 0 0 auto;
  width: 96px;
  height: 26px;
  padding: 0 7px;
  border: 1px solid #cbd9e9;
  border-radius: 6px;
  outline: none;
  background: #ffffff;
  color: #3e536a;
}
.快捷日期分隔 {
  color: #7e92a7;
}
</style>
