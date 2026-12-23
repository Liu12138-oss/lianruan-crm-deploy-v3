<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import type { 快捷筛选组 } from "./types.js";
import WarQuickFilterRow from "./WarQuickFilterRow.vue";

const props = withDefaults(
  defineProps<{
    组: 快捷筛选组[];
    值: Record<string, string>;
    标题?: string;
    说明?: string;
    搜索词?: string;
    搜索占位?: string;
    页签?: string[];
    当前页签?: string;
  }>(),
  {
    标题: "快捷筛选",
    说明: "",
    搜索词: "",
    搜索占位: "",
  },
);

const emit = defineEmits<{
  更新: [键: string, 值: string];
  重置: [];
  "update:搜索词": [值: string];
  切换页签: [tab: string];
}>();

const 已收起 = ref(false);
const 更多条件展开 = ref(false);
const 更多容器 = ref<HTMLElement | null>(null);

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

function 自定义范围文本(组: 快捷筛选组): string {
  const 开始 = 当前自定义开始(组);
  const 结束 = 当前自定义结束(组);
  if (!开始 && !结束) return "自定义时间段";
  return `${开始 || "不限"} 至 ${结束 || "不限"}`;
}

function 是默认选项(选项: Array<{ 值: string }> | undefined, 当前值: string): boolean {
  if (!选项?.length) return true;
  return 当前值 === 选项[0]?.值;
}

function 选项标签(选项: Array<{ 标签: string; 值: string }> | undefined, 当前值: string): string {
  return 选项?.find((项) => 项.值 === 当前值)?.标签 || 当前值;
}

function 收集已选条件(组列表: 快捷筛选组[]): Array<{ 标签: string; 值: string }> {
  const 列表: Array<{ 标签: string; 值: string }> = [];
  for (const 组 of 组列表) {
    if (组.类型 === "选项") {
      const 当前值 = props.值[组.键] ?? 默认选项值(组);
      if (组.自定义日期 && 当前值 === "custom") {
        列表.push({ 标签: 组.标签, 值: 自定义范围文本(组) });
        continue;
      }
      if (!是默认选项(组.选项, 当前值)) {
        列表.push({ 标签: 组.标签, 值: 选项标签(组.选项, 当前值) });
      }
      continue;
    }
    for (const 字段 of 组.字段 || []) {
      const 当前值 = props.值[字段.键] ?? 字段.选项[0]?.值 ?? "";
      if (!是默认选项(字段.选项, 当前值)) {
        列表.push({ 标签: 字段.标签, 值: 选项标签(字段.选项, 当前值) });
      }
    }
  }
  return 列表;
}

const 常规组 = computed(() => props.组.filter((组) => !组.更多条件));
const 更多分组 = computed(() => props.组.filter((组) => 组.更多条件));
const 已选条件 = computed(() => {
  const 条件 = 收集已选条件(props.组);
  const 关键词 = props.搜索词?.trim();
  return 关键词 ? [{ 标签: "搜索", 值: 关键词 }, ...条件] : 条件;
});
const 更多已选条件数 = computed(() => 收集已选条件(更多分组.value).length);
const 当前激活页签 = computed(() => props.当前页签 || props.页签?.[0] || "");

/** 按“整行独占、其余两列一组”的规则生成布局类名，保证虚线和上排分隔准确。 */
const 布局常规组 = computed(() => {
  const 结果: Array<{ 组: 快捷筛选组; 类名: string[] }> = [];
  let 半列计数 = 0;
  let 当前行 = 0;
  for (const 组 of 常规组.value) {
    const 类名: string[] = [];
    if (组.整行) {
      类名.push("整行");
      if (当前行 === 0) 类名.push("上排");
      结果.push({ 组, 类名 });
      半列计数 = 0;
      当前行 += 1;
      continue;
    }
    类名.push(半列计数 === 0 ? "左列" : "右列");
    if (当前行 === 0) 类名.push("上排");
    结果.push({ 组, 类名 });
    半列计数 += 1;
    if (半列计数 === 2) {
      半列计数 = 0;
      当前行 += 1;
    }
  }
  return 结果;
});

function 更新(键: string, 值: string): void {
  emit("更新", 键, 值);
}

function 更新搜索(值: string): void {
  emit("update:搜索词", 值);
}

function 重置(): void {
  emit("重置");
}

function 切换收起(): void {
  已收起.value = !已收起.value;
  if (已收起.value) 更多条件展开.value = false;
}

function 切换更多条件(): void {
  更多条件展开.value = !更多条件展开.value;
}

function 处理页面点击(事件: MouseEvent): void {
  if (!更多条件展开.value) return;
  if (事件.target instanceof Node && 更多容器.value?.contains(事件.target)) return;
  更多条件展开.value = false;
}

function 处理键盘(事件: KeyboardEvent): void {
  if (事件.key === "Escape") 更多条件展开.value = false;
}

onMounted(() => {
  document.addEventListener("click", 处理页面点击);
  document.addEventListener("keydown", 处理键盘);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", 处理页面点击);
  document.removeEventListener("keydown", 处理键盘);
});
</script>

<template>
  <section class="快捷筛选面板" :class="{ 已收起, 含更多条件: 更多分组.length > 0 }">
    <header class="快捷筛选头">
      <div class="快捷筛选标题">
        <strong>{{ 标题 }}</strong>
        <span>点选条件后列表与指标同步更新</span>
      </div>

      <div v-if="页签?.length" class="快捷视图页签" role="tablist" aria-label="列表视图">
        <button
          v-for="项 in 页签"
          :key="项"
          type="button"
          class="快捷视图按钮"
          :class="{ 激活: 当前激活页签 === 项 }"
          :aria-pressed="当前激活页签 === 项"
          @click="$emit('切换页签', 项)"
        >
          {{ 项 }}
        </button>
      </div>

      <label v-if="搜索占位" class="快捷搜索">
        <svg
          class="快捷搜索图标"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          :value="搜索词"
          type="search"
          :placeholder="搜索占位"
          aria-label="列表搜索"
          @input="更新搜索(($event.target as HTMLInputElement).value)"
        />
      </label>

      <div v-if="$slots.工具" class="快捷筛选工具">
        <slot name="工具" />
      </div>

      <div class="快捷筛选操作">
        <div v-if="更多分组.length" ref="更多容器" class="更多条件容器">
          <button
            type="button"
            class="更多条件按钮"
            :class="{ 展开: 更多条件展开 }"
            :aria-expanded="更多条件展开"
            @click="切换更多条件"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              aria-hidden="true"
            >
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            <span>更多条件</span>
            <em v-if="更多已选条件数">{{ 更多已选条件数 }}</em>
            <svg
              class="更多条件箭头"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              aria-hidden="true"
            >
              <path d="m7 10 5 5 5-5" />
            </svg>
          </button>
          <div v-if="更多条件展开" class="快捷筛选更多浮层">
            <div class="快捷筛选更多头">
              <strong>更多条件</strong>
              <span>低频筛选，选择后即时生效</span>
            </div>
            <div class="快捷筛选更多体">
              <div v-for="筛选项组 in 更多分组" :key="筛选项组.键" class="快捷筛选行">
                <div class="快捷筛选标签">{{ 筛选项组.标签 }}</div>
                <WarQuickFilterRow :组="筛选项组" :值="值" @更新="更新" />
              </div>
            </div>
          </div>
        </div>

        <span class="快捷筛选摘要">
          {{ 已选条件.length ? `已选 ${已选条件.length} 项条件` : "当前：全部条件" }}
        </span>
        <button type="button" class="筛选文字按钮 次要" @click="重置">重置</button>
        <button type="button" class="筛选文字按钮" @click="切换收起">
          {{ 已收起 ? "展开" : "收起" }}
        </button>
      </div>
    </header>

    <div v-show="!已收起" class="快捷筛选主体">
      <div v-for="项 in 布局常规组" :key="项.组.键" class="快捷筛选行" :class="项.类名">
        <div class="快捷筛选标签">{{ 项.组.标签 }}</div>
        <WarQuickFilterRow :组="项.组" :值="值" @更新="更新" />
      </div>
    </div>

    <footer v-show="!已收起" class="快捷筛选脚注">
      <div class="快捷条件列表">
        <template v-if="已选条件.length">
          <span v-for="项 in 已选条件" :key="`${项.标签}-${项.值}`" class="快捷条件标签">
            <b>{{ 项.标签 }}</b
            >{{ 项.值 }}
          </span>
        </template>
        <span v-else class="快捷条件空">未设置快捷筛选条件，当前展示全部记录。</span>
      </div>
      <div v-if="说明" class="快捷说明" :title="说明">{{ 说明 }}</div>
    </footer>
  </section>
</template>

<style scoped>
.快捷筛选面板 {
  position: relative;
  margin: 0 20px;
  overflow: visible;
  border: 1px solid #d4e3f3;
  border-radius: 10px;
  background: #ffffff;
  box-shadow: 0 2px 10px rgba(35, 88, 160, 0.05);
}
.快捷筛选头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  border-bottom: 1px solid #e8f0f9;
  border-radius: 9px 9px 0 0;
  background: linear-gradient(90deg, #f4f9ff 0%, #fbfdff 58%, #ffffff 100%);
}
.快捷筛选面板.已收起 .快捷筛选头 {
  border-bottom: 0;
  border-radius: 10px;
}
.快捷筛选标题 {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.快捷筛选标题::before {
  content: "";
  flex: none;
  width: 4px;
  height: 15px;
  border-radius: 2px;
  background: linear-gradient(180deg, #4c88fa, #255bdc);
}
.快捷筛选标题 strong {
  color: #213750;
  white-space: nowrap;
}
.快捷筛选标题 span {
  overflow: hidden;
  color: #7b8fa4;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.快捷视图页签 {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  margin-left: 2px;
  padding-left: 12px;
  border-left: 1px dashed #d3e1f0;
}
.快捷视图按钮 {
  min-height: 24px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: #edf3fa;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 700;
  line-height: 24px;
  white-space: nowrap;
  cursor: pointer;
}
.快捷视图按钮.激活 {
  background: var(--blue);
  color: #ffffff;
}
.快捷视图按钮:hover:not(.激活) {
  background: #e4eefb;
  color: var(--blue-strong);
}
.快捷搜索 {
  position: relative;
  display: flex;
  flex: 1 1 240px;
  align-items: center;
  max-width: 380px;
  min-width: 180px;
  margin-left: 4px;
}
.快捷搜索图标 {
  position: absolute;
  left: 8px;
  width: 14px;
  height: 14px;
  color: #8da1b5;
  pointer-events: none;
}
.快捷搜索 input {
  width: 100%;
  height: 28px;
  padding: 0 10px 0 27px;
  border: 1px solid #cfdeee;
  border-radius: 7px;
  outline: none;
  background: #ffffff;
  color: #3e536a;
}
.快捷搜索 input::placeholder {
  color: #8a9eb1;
}
.快捷搜索 input:focus {
  border-color: #8cb5ee;
  box-shadow: 0 0 0 2px rgba(47, 105, 237, 0.08);
}
.快捷搜索 input::-webkit-search-cancel-button {
  cursor: pointer;
}
.快捷筛选工具 {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.快捷筛选工具 :deep(.快捷排序) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #596f85;
  white-space: nowrap;
}
.快捷筛选工具 :deep(.快捷排序 select) {
  height: 28px;
  padding: 0 8px;
  border: 1px solid #cfdeee;
  border-radius: 7px;
  outline: none;
  background: #ffffff;
  color: #3e536a;
}
.快捷筛选工具 :deep(.快捷排序 select:focus) {
  border-color: #8cb5ee;
  box-shadow: 0 0 0 2px rgba(47, 105, 237, 0.08);
}
.快捷筛选操作 {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.更多条件容器 {
  position: relative;
  flex: 0 0 auto;
}
.更多条件按钮 {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid #cfdeee;
  border-radius: 7px;
  background: #ffffff;
  color: #3d5d7e;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  font-family: inherit;
}
.更多条件按钮:hover,
.更多条件按钮.展开 {
  border-color: #9fc4f7;
  background: #eef6ff;
  color: #1f5ed0;
}
.更多条件按钮 > svg:first-child {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
}
.更多条件按钮 em {
  display: inline-grid;
  min-width: 18px;
  height: 18px;
  place-items: center;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--blue);
  color: #ffffff;
  font-size: 9px;
  font-style: normal;
  line-height: 1;
}
.更多条件箭头 {
  flex: 0 0 auto;
  width: 11px;
  height: 11px;
  transition: transform 0.15s ease;
}
.更多条件按钮.展开 .更多条件箭头 {
  transform: rotate(180deg);
}
.快捷筛选更多浮层 {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 260;
  width: min(940px, calc(100vw - 80px));
  overflow: hidden;
  border: 1px solid #cbdff2;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 18px 42px rgba(31, 69, 111, 0.18);
}
.快捷筛选更多头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 14px;
  border-bottom: 1px dashed #e4edf6;
  background: #f7fbff;
}
.快捷筛选更多头 strong {
  color: #203a57;
}
.快捷筛选更多头 span {
  color: #7b8fa4;
}
.快捷筛选更多体 {
  padding: 0;
}
.快捷筛选更多体 .快捷筛选行 {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 4px 14px;
  border-bottom: 1px dashed #e4edf6;
  box-sizing: border-box;
}
.快捷筛选更多体 .快捷筛选行:last-child {
  border-bottom: 0;
}
.快捷筛选更多体 .快捷筛选标签 {
  line-height: 26px;
  white-space: nowrap;
}
.快捷筛选更多体 :deep(.快捷筛选选项),
.快捷筛选更多体 :deep(.快捷筛选字段组) {
  min-height: 26px;
}
.快捷筛选摘要 {
  color: #5f7489;
  white-space: nowrap;
}
.筛选文字按钮 {
  padding: 0;
  border: 0;
  background: transparent;
  color: #2f69ed;
  line-height: 1.2;
  cursor: pointer;
}
.筛选文字按钮.次要 {
  color: #7b8fa4;
}
.筛选文字按钮:hover {
  text-decoration: underline;
}
.快捷筛选主体 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 32px;
  gap: 0;
  height: 64px;
  padding: 0 14px;
  align-items: stretch;
  box-sizing: border-box;
}
.快捷筛选主体 > .快捷筛选行 {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  min-height: 32px;
  height: 32px;
  padding: 0 10px 0 0;
  border-bottom: 0;
  box-sizing: border-box;
}
.快捷筛选主体 > .快捷筛选行.左列 {
  padding-right: 14px;
  padding-left: 0;
  border-right: 1px dashed #c8d9eb;
}
.快捷筛选主体 > .快捷筛选行.右列 {
  padding-right: 0;
  padding-left: 14px;
}
.快捷筛选主体 > .快捷筛选行.整行 {
  grid-column: 1 / -1;
  padding-right: 0;
  padding-left: 0;
}
.快捷筛选主体 > .快捷筛选行.上排 {
  border-bottom: 1px dashed #e4edf6;
}
.快捷筛选标签 {
  color: #50677f;
  font-weight: 700 !important;
  line-height: 30px;
  white-space: nowrap;
}
.快捷筛选脚注 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  height: 33px;
  padding: 5px 14px 7px;
  overflow: hidden;
  border-top: 1px solid #edf3fb;
  border-radius: 0 0 9px 9px;
  background: #fbfdff;
  box-sizing: border-box;
}
.快捷条件列表 {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px 6px;
  min-width: 0;
  min-height: 20px;
  overflow-x: auto;
  scrollbar-width: none;
}
.快捷条件列表::-webkit-scrollbar {
  display: none;
}
.快捷条件标签 {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border: 1px solid #dbeaff;
  border-radius: 4px;
  background: #edf5ff;
  color: #2b5fae;
}
.快捷条件标签 b {
  color: #1f4f9b;
}
.快捷条件空 {
  color: #8598ab;
}
.快捷说明 {
  flex: 0 1 auto;
  max-width: 48%;
  overflow: hidden;
  color: #8295a8;
  line-height: 1.45;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
