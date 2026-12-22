<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";

import { 快速报价试算, type 报价试算结果 } from "../../api/business-client.js";
import {
  type 产品套餐,
  type 产品树功能,
  type 产品树大类,
  查询产品套餐,
  查询产品树,
  查询硬件产品,
  type 硬件产品,
} from "../product/product-catalog-client.js";

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

type 页签 = "软件模块" | "套餐" | "硬件";
type 选择类型 = "软件" | "套餐" | "硬件";

interface 已选项 {
  键: string;
  编号: string;
  名称: string;
  类型: 选择类型;
  单位: string;
  端点计价: boolean;
  数量: number | null;
}

interface 展示模块 {
  编号: string;
  名称: string;
  大类名称: string;
  功能: 产品树功能[];
}

const 页签列表: 页签[] = ["软件模块", "套餐", "硬件"];
const 当前页签 = ref<页签>("软件模块");
const 搜索关键词 = ref("");
const 端点数量 = ref(120);
const 当前大类编号 = ref("");
const 产品树 = ref<产品树大类[]>([]);
const 套餐列表 = ref<产品套餐[]>([]);
const 硬件列表 = ref<硬件产品[]>([]);
const 已选 = reactive<Record<string, 已选项>>({});
const 数量草稿 = reactive<Record<string, string>>({});
const 试算结果 = ref<报价试算结果 | null>(null);
const 加载中 = ref(false);
const 试算中 = ref(false);
const 错误 = ref("");
let 试算计时器 = 0;

const 当前大类 = computed(
  () => 产品树.value.find((大类) => 大类.id === 当前大类编号.value) || 产品树.value[0] || null,
);
const 已选列表 = computed(() => Object.values(已选));
const 已选键集合 = computed(() => new Set(Object.keys(已选)));
const 软件已选数量 = computed(() => 已选列表.value.filter((项) => 项.类型 === "软件").length);
const 套餐已选数量 = computed(() => 已选列表.value.filter((项) => 项.类型 === "套餐").length);
const 硬件已选数量 = computed(() => 已选列表.value.filter((项) => 项.类型 === "硬件").length);
const 是否有渠道参考价 = computed(() => Boolean(试算结果.value?.渠道价格参考));
const 价格口径 = computed(() => {
  const 上下文 = 试算结果.value?.定价上下文;
  if (!上下文) return "选择产品和数量后展示参考价";
  const 区域 = 上下文.区域 || "全国默认价";
  const 层级 = 上下文.渠道层级名称 || "无分销等级";
  return `${区域} · ${层级}`;
});

const 当前模块列表 = computed<展示模块[]>(() => {
  const 目标 = 搜索关键词.value.trim().toLowerCase();
  if (目标) {
    return 产品树.value.flatMap((大类) =>
      (大类.modules || []).flatMap((模块) =>
        (模块.features || [])
          .filter((功能) =>
            [功能.name, 功能.productCode, 模块.name, 大类.name]
              .join(" ")
              .toLowerCase()
              .includes(目标),
          )
          .reduce<展示模块[]>((结果, 功能) => {
            const 已有 = 结果.find((项) => 项.编号 === 模块.id);
            if (已有) 已有.功能.push(功能);
            else
              结果.push({
                编号: 模块.id,
                名称: 模块.name,
                大类名称: 大类.name,
                功能: [功能],
              });
            return 结果;
          }, []),
      ),
    );
  }
  const 大类 = 当前大类.value;
  if (!大类) return [];
  return (大类.modules || []).map((模块) => ({
    编号: 模块.id,
    名称: 模块.name,
    大类名称: 大类.name,
    功能: 模块.features || [],
  }));
});

const 过滤后套餐 = computed(() => {
  const 目标 = 搜索关键词.value.trim().toLowerCase();
  if (!目标) return 套餐列表.value;
  return 套餐列表.value.filter((套餐) =>
    [套餐.name, 套餐.code, 套餐.desc].join(" ").toLowerCase().includes(目标),
  );
});

const 过滤后硬件 = computed(() => {
  const 目标 = 搜索关键词.value.trim().toLowerCase();
  if (!目标) return 硬件列表.value;
  return 硬件列表.value.filter((硬件) =>
    [硬件.name, 硬件.model, 硬件.desc].join(" ").toLowerCase().includes(目标),
  );
});

function 功能键(功能: 产品树功能): string {
  return `软件:${功能.id}`;
}

function 套餐键(套餐: 产品套餐): string {
  return `套餐:${套餐.id}`;
}

function 硬件键(硬件: 硬件产品): string {
  return `硬件:${硬件.id}`;
}

function 是端点计价(单位: string): boolean {
  return /端点|终端|点/.test(单位 || "");
}

function 添加功能(功能: 产品树功能): void {
  const 键 = 功能键(功能);
  if (已选[键]) {
    delete 已选[键];
    delete 数量草稿[键];
    return;
  }
  delete 数量草稿[键];
  已选[键] = {
    键,
    编号: 功能.id,
    名称: 功能.name || "未命名功能",
    类型: "软件",
    单位: 功能.unit || "套",
    端点计价: 是端点计价(功能.unit || ""),
    数量: null,
  };
}

function 添加套餐(套餐: 产品套餐): void {
  const 键 = 套餐键(套餐);
  if (已选[键]) {
    delete 已选[键];
    delete 数量草稿[键];
    return;
  }
  delete 数量草稿[键];
  已选[键] = {
    键,
    编号: 套餐.id,
    名称: 套餐.name || "未命名套餐",
    类型: "套餐",
    单位: "套",
    端点计价: false,
    数量: null,
  };
}

function 添加硬件(硬件: 硬件产品): void {
  const 键 = 硬件键(硬件);
  if (已选[键]) {
    delete 已选[键];
    delete 数量草稿[键];
    return;
  }
  delete 数量草稿[键];
  已选[键] = {
    键,
    编号: 硬件.id,
    名称: 硬件.name || 硬件.model || "未命名硬件",
    类型: "硬件",
    单位: 硬件.unit || "台",
    端点计价: false,
    数量: 1,
  };
}

function 移除(项: 已选项): void {
  delete 已选[项.键];
  delete 数量草稿[项.键];
}

function 已选功能(功能: 产品树功能): boolean {
  return 已选键集合.value.has(功能键(功能));
}

function 已选套餐(套餐: 产品套餐): boolean {
  return 已选键集合.value.has(套餐键(套餐));
}

function 已选硬件(硬件: 硬件产品): boolean {
  return 已选键集合.value.has(硬件键(硬件));
}

function 模块已选数量(模块: 展示模块): number {
  return 模块.功能.filter(已选功能).length;
}

function 模块全选(模块: 展示模块): boolean {
  return 模块.功能.length > 0 && 模块已选数量(模块) === 模块.功能.length;
}

function 模块半选(模块: 展示模块): boolean {
  const 数量 = 模块已选数量(模块);
  return 数量 > 0 && 数量 < 模块.功能.length;
}

function 切换模块(模块: 展示模块): void {
  const 全选 = 模块全选(模块);
  for (const 功能 of 模块.功能) {
    if (全选) delete 已选[功能键(功能)];
    else 添加功能(功能);
  }
}

function 数量展示(项: 已选项): string | number {
  const 草稿 = 数量草稿[项.键];
  if (草稿 !== undefined) return 草稿;
  return 项.数量 ?? (项.端点计价 ? 端点数量.value : 1);
}

function 更新数量(项: 已选项, 事件: Event): void {
  const 输入 = 事件.target as HTMLInputElement;
  const 原始值 = 输入.value;
  数量草稿[项.键] = 原始值;
  if (!原始值.trim()) {
    项.数量 = null;
    return;
  }
  const 数值 = Number(原始值);
  if (!Number.isFinite(数值) || 数值 <= 0) {
    项.数量 = null;
    return;
  }
  项.数量 = Math.floor(数值);
  数量草稿[项.键] = String(项.数量);
}

function 归一化数量(项: 已选项): void {
  delete 数量草稿[项.键];
  if (项.数量 === null && !项.端点计价) 项.数量 = 1;
}

function 清空(): void {
  for (const 键 of Object.keys(已选)) delete 已选[键];
  for (const 键 of Object.keys(数量草稿)) delete 数量草稿[键];
  试算结果.value = null;
  错误.value = "";
}

function 关闭(): void {
  emit("update:modelValue", false);
}

function 读取整数(值: unknown, 默认值: number): number {
  const 数值 = Number(值);
  return Number.isFinite(数值) && 数值 > 0 ? Math.floor(数值) : 默认值;
}

async function 执行试算(): Promise<void> {
  if (!已选列表.value.length) {
    试算结果.value = null;
    错误.value = "";
    return;
  }
  const 套餐映射 = new Map(套餐列表.value.map((套餐) => [套餐.id, 套餐]));
  const 已选套餐 = 已选列表.value
    .filter((项) => 项.类型 === "套餐")
    .map((项) => 套餐映射.get(项.编号))
    .filter((套餐): 套餐 is 产品套餐 => Boolean(套餐));
  // 目录套餐多数只负责组合功能，套餐价为 0；按老 UI 口径展开为实际功能后走同一价格引擎。
  const 零价套餐 = 已选套餐.filter((套餐) => !Number(套餐.priceFixed));
  const 固定价套餐编号 = 已选套餐
    .filter((套餐) => Number(套餐.priceFixed) > 0)
    .map((套餐) => 套餐.id);
  const 套餐功能编号 = 零价套餐.flatMap((套餐) => 套餐.featureIds || []);
  const productIds = [
    ...new Set([
      ...已选列表.value.filter((项) => 项.类型 === "软件").map((项) => 项.编号),
      ...固定价套餐编号,
      ...套餐功能编号,
    ]),
  ];
  const 硬件数量映射 = new Map(
    已选列表.value.filter((项) => 项.类型 === "硬件").map((项) => [项.编号, 读取整数(项.数量, 1)]),
  );
  for (const 套餐 of 零价套餐) {
    for (const 硬件编号 of 套餐.hardwareIds || []) {
      if (!硬件数量映射.has(硬件编号)) 硬件数量映射.set(硬件编号, 1);
    }
  }
  const hardwareItems = [...硬件数量映射].map(([productId, quantity]) => ({ productId, quantity }));
  const itemQuantities = Object.fromEntries(
    已选列表.value
      .filter((项) => 项.类型 === "软件" && 项.数量 !== null)
      .map((项) => [项.编号, 读取整数(项.数量, 1)]),
  );

  试算中.value = true;
  错误.value = "";
  try {
    试算结果.value = await 快速报价试算({
      endpoints: 读取整数(端点数量.value, 1),
      productIds,
      hardwareItems,
      itemQuantities,
    });
  } catch (异常) {
    错误.value = 异常 instanceof Error ? 异常.message : "快速报价试算失败，请稍后重试。";
    试算结果.value = null;
  } finally {
    试算中.value = false;
  }
}

function 安排试算(): void {
  window.clearTimeout(试算计时器);
  试算计时器 = window.setTimeout(() => void 执行试算(), 300);
}

async function 加载目录(): Promise<void> {
  if (产品树.value.length || 套餐列表.value.length || 硬件列表.value.length) return;
  加载中.value = true;
  错误.value = "";
  const [树结果, 套餐结果, 硬件结果] = await Promise.allSettled([
    查询产品树(),
    查询产品套餐(),
    查询硬件产品(),
  ]);
  if (树结果.status === "fulfilled") {
    产品树.value = 树结果.value;
    当前大类编号.value = 树结果.value[0]?.id || "";
  }
  if (套餐结果.status === "fulfilled") 套餐列表.value = 套餐结果.value;
  if (硬件结果.status === "fulfilled") 硬件列表.value = 硬件结果.value;
  if ([树结果, 套餐结果, 硬件结果].every((结果) => 结果.status === "rejected")) {
    错误.value = "产品目录加载失败，请关闭后重试。";
  }
  加载中.value = false;
}

function 重置(): void {
  window.clearTimeout(试算计时器);
  当前页签.value = "软件模块";
  搜索关键词.value = "";
  端点数量.value = 120;
  清空();
}

function 处理按键(事件: KeyboardEvent): void {
  if (事件.key === "Escape" && props.modelValue) 关闭();
}

watch(
  () => props.modelValue,
  (打开) => {
    if (打开) {
      void 加载目录();
      window.addEventListener("keydown", 处理按键);
    } else {
      window.removeEventListener("keydown", 处理按键);
      重置();
    }
  },
);

watch([已选, 端点数量], 安排试算, { deep: true });

onBeforeUnmount(() => {
  window.clearTimeout(试算计时器);
  window.removeEventListener("keydown", 处理按键);
});
</script>

<template>
  <Teleport to="body">
    <div v-if="modelValue" class="quick-quote-overlay" @click.self="关闭">
      <section class="quick-quote-modal" role="dialog" aria-modal="true" aria-label="快速报价器">
        <header class="quick-quote-header">
          <div>
            <h2>快速报价器</h2>
            <p>按当前账号口径实时试算，仅供报价参考；不关联商机、不保存报价单。</p>
          </div>
          <button class="quick-quote-close" type="button" aria-label="关闭" @click="关闭">×</button>
        </header>

        <div class="quick-quote-toolbar">
          <label class="quick-quote-endpoints">
            <span>端点数量</span>
            <input v-model.number="端点数量" type="number" min="1" step="1" />
          </label>
          <label class="quick-quote-search">
            <span>搜索</span>
            <input v-model="搜索关键词" type="search" placeholder="搜索产品、模块或功能" />
          </label>
          <span class="quick-quote-basis">{{ 价格口径 }}</span>
        </div>

        <div class="quick-quote-body">
          <section class="quick-quote-catalog">
            <nav class="quick-quote-tabs" aria-label="快速报价产品类型">
              <button
                v-for="页签项 in 页签列表"
                :key="页签项"
                type="button"
                :class="{ active: 当前页签 === 页签项 }"
                @click="当前页签 = 页签项"
              >
                {{ 页签项 }}
                <small v-if="页签项 === '软件模块'">{{ 软件已选数量 }}</small>
                <small v-else-if="页签项 === '套餐'">{{ 套餐已选数量 }}</small>
                <small v-else>{{ 硬件已选数量 }}</small>
              </button>
            </nav>

            <div v-if="加载中" class="quick-quote-empty">产品目录加载中...</div>

            <div v-else-if="当前页签 === '软件模块'" class="quick-quote-catalog-grid">
              <aside class="quick-quote-categories">
                <button
                  v-for="大类 in 产品树"
                  :key="大类.id"
                  type="button"
                  :class="{ active: 当前大类编号 === 大类.id && !搜索关键词.trim() }"
                  @click="
                    当前大类编号 = 大类.id;
                    搜索关键词 = '';
                  "
                >
                  <span>{{ 大类.name }}</span>
                  <small>{{ (大类.modules || []).length }}</small>
                </button>
              </aside>
              <div class="quick-quote-modules">
                <section
                  v-for="模块 in 当前模块列表"
                  :key="`${模块.大类名称}-${模块.编号}`"
                  class="quick-quote-module"
                >
                  <header>
                    <label>
                      <input
                        type="checkbox"
                        :checked="模块全选(模块)"
                        :indeterminate="模块半选(模块)"
                        @change="切换模块(模块)"
                      />
                      <strong>{{ 模块.名称 }}</strong>
                    </label>
                    <small v-if="搜索关键词.trim()"
                      >{{ 模块.大类名称 }} · {{ 模块.功能.length }} 项</small
                    >
                    <small v-else>{{ 模块.功能.length }} 项</small>
                  </header>
                  <div class="quick-quote-features">
                    <label v-for="功能 in 模块.功能" :key="功能.id" class="quick-quote-feature">
                      <input type="checkbox" :checked="已选功能(功能)" @change="添加功能(功能)" />
                      <span>
                        <strong>{{ 功能.name }}</strong>
                        <small>{{ 功能.productCode || 功能.id }} · {{ 功能.unit || "套" }}</small>
                      </span>
                    </label>
                  </div>
                </section>
                <div v-if="!当前模块列表.length" class="quick-quote-empty">没有匹配的功能模块</div>
              </div>
            </div>

            <div v-else-if="当前页签 === '套餐'" class="quick-quote-card-list">
              <button
                v-for="套餐 in 过滤后套餐"
                :key="套餐.id"
                type="button"
                class="quick-quote-card"
                :class="{ selected: 已选套餐(套餐) }"
                @click="添加套餐(套餐)"
              >
                <span>
                  <strong>{{ 套餐.name }}</strong>
                  <small>{{ 套餐.desc || 套餐.code || "标准套餐" }}</small>
                </span>
                <b>{{ 已选套餐(套餐) ? "已选" : "加入" }}</b>
              </button>
              <div v-if="!过滤后套餐.length" class="quick-quote-empty">暂无匹配套餐</div>
            </div>

            <div v-else class="quick-quote-card-list">
              <button
                v-for="硬件 in 过滤后硬件"
                :key="硬件.id"
                type="button"
                class="quick-quote-card"
                :class="{ selected: 已选硬件(硬件) }"
                @click="添加硬件(硬件)"
              >
                <span>
                  <strong>{{ 硬件.name }}</strong>
                  <small
                    >{{ 硬件.model || 硬件.desc || "硬件产品" }} · {{ 硬件.unit || "台" }}</small
                  >
                </span>
                <b>{{ 已选硬件(硬件) ? "已选" : "加入" }}</b>
              </button>
              <div v-if="!过滤后硬件.length" class="quick-quote-empty">暂无匹配硬件</div>
            </div>
          </section>

          <aside class="quick-quote-summary">
            <header>
              <strong>已选清单</strong>
              <button type="button" :disabled="!已选列表.length" @click="清空">清空</button>
            </header>
            <div v-if="!已选列表.length" class="quick-quote-empty quick-quote-empty--summary">
              从左侧选择软件模块、套餐或硬件，参考价会自动计算。
            </div>
            <div v-else class="quick-quote-selected">
              <div v-for="项 in 已选列表" :key="项.键" class="quick-quote-selected-item">
                <span class="quick-quote-selected-main">
                  <strong>{{ 项.名称 }}</strong>
                  <small>{{ 项.类型 }} · {{ 项.单位 }}</small>
                </span>
                <label v-if="项.类型 !== '套餐'" class="quick-quote-quantity">
                  <span>数量</span>
                  <input
                    :value="数量展示(项)"
                    type="number"
                    min="1"
                    step="1"
                    :placeholder="项.端点计价 ? String(端点数量) : '1'"
                    @input="更新数量(项, $event)"
                    @blur="归一化数量(项)"
                  />
                </label>
                <button type="button" aria-label="移除" @click="移除(项)">×</button>
              </div>
            </div>

            <p v-if="错误" class="quick-quote-error">{{ 错误 }}</p>
            <div v-else-if="试算中" class="quick-quote-calculating">正在计算参考价...</div>

            <div v-if="试算结果" class="quick-quote-result">
              <div class="quick-quote-total">
                <span>参考总价</span>
                <strong
                  >¥
                  {{ 试算结果.total.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) }}</strong
                >
              </div>
              <div class="quick-quote-context">
                <span>{{ 价格口径 }}</span>
                <small v-if="!是否有渠道参考价"
                  >仅展示当前账号适用的渠道等级价，不含标准价、其他层级价和内部成本。</small
                >
                <small v-else>内部参考口径，正式报价以审批和合同为准。</small>
              </div>

              <div
                v-if="是否有渠道参考价 && 试算结果.渠道价格参考"
                class="quick-quote-reference-grid"
              >
                <span
                  ><small>标准价</small
                  ><b>¥ {{ 试算结果.渠道价格参考.标准价.toLocaleString("zh-CN") }}</b></span
                >
                <span
                  ><small>区域覆盖价</small
                  ><b>¥ {{ 试算结果.渠道价格参考.区域覆盖价.toLocaleString("zh-CN") }}</b></span
                >
                <span
                  ><small>一级渠道价</small
                  ><b>¥ {{ 试算结果.渠道价格参考.一级.toLocaleString("zh-CN") }}</b></span
                >
                <span
                  ><small>二级渠道价</small
                  ><b>¥ {{ 试算结果.渠道价格参考.二级.toLocaleString("zh-CN") }}</b></span
                >
              </div>

              <div class="quick-quote-detail">
                <div v-for="项 in 试算结果.items" :key="项.id" class="quick-quote-detail-row">
                  <span>
                    <strong>{{ 项.名称 }}</strong>
                    <small>{{ 项.数量 }} × ¥ {{ 项.单价.toLocaleString("zh-CN") }}</small>
                  </span>
                  <b>¥ {{ 项.小计.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) }}</b>
                </div>
              </div>
              <p class="quick-quote-workload">{{ 试算结果.workloadSummary }}</p>
            </div>
          </aside>
        </div>

        <footer class="quick-quote-footer">
          <span>仅供报价参考，不生成报价单、不打印、不转订单。</span>
          <button type="button" @click="关闭">关闭</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.quick-quote-overlay {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.48);
}

.quick-quote-modal {
  display: grid;
  width: min(1180px, calc(100vw - 40px));
  max-height: calc(100vh - 40px);
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  overflow: hidden;
  border-radius: 16px;
  background: #f7fbff;
  box-shadow: 0 28px 70px rgba(15, 23, 42, 0.32);
}

.quick-quote-header,
.quick-quote-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
}

.quick-quote-header {
  border-bottom: 1px solid #dce9f7;
  background: linear-gradient(135deg, #ffffff, #eef6ff);
}

.quick-quote-header h2 {
  margin: 0;
  color: #173764;
  font-size: 20px;
  font-weight: 700;
}

.quick-quote-header p {
  margin: 6px 0 0;
  color: #637b98;
  font-size: 12px;
}

.quick-quote-close {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid #d3e3f5;
  border-radius: 10px;
  background: #ffffff;
  color: #45627f;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}

.quick-quote-toolbar {
  display: flex;
  align-items: end;
  gap: 14px;
  padding: 14px 22px;
  border-bottom: 1px solid #e2edf8;
  background: #ffffff;
}

.quick-quote-toolbar label {
  display: grid;
  gap: 6px;
  color: #4c647e;
  font-size: 12px;
}

.quick-quote-toolbar input {
  height: 34px;
  padding: 0 10px;
  border: 1px solid #cddff2;
  border-radius: 9px;
  background: #fbfdff;
  color: #20364f;
  font-size: 13px;
  outline: none;
}

.quick-quote-toolbar input:focus {
  border-color: #4f8ee8;
  box-shadow: 0 0 0 3px rgba(79, 142, 232, 0.12);
}

.quick-quote-endpoints input {
  width: 120px;
}

.quick-quote-search {
  flex: 1;
  max-width: 420px;
}

.quick-quote-basis {
  margin-left: auto;
  padding: 7px 11px;
  border: 1px solid #cfe3fa;
  border-radius: 999px;
  background: #eef7ff;
  color: #2d659e;
  font-size: 12px;
  white-space: nowrap;
}

.quick-quote-body {
  display: grid;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr) 380px;
}

.quick-quote-catalog {
  display: grid;
  min-height: 0;
  grid-template-rows: auto minmax(0, 1fr);
  border-right: 1px solid #e1ecf8;
  background: #ffffff;
}

.quick-quote-tabs {
  display: flex;
  gap: 8px;
  padding: 14px 18px 0;
}

.quick-quote-tabs button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  border: 1px solid #d7e6f7;
  border-radius: 10px 10px 0 0;
  background: #f6faff;
  color: #4d6682;
  font-size: 13px;
  cursor: pointer;
}

.quick-quote-tabs button.active {
  border-color: #bdd8f7;
  background: #ffffff;
  color: #1559b7;
  font-weight: 700;
}

.quick-quote-tabs small {
  min-width: 18px;
  padding: 1px 5px;
  border-radius: 999px;
  background: #e5f1ff;
  color: #2f69b5;
  font-size: 10px;
  text-align: center;
}

.quick-quote-catalog-grid {
  display: grid;
  min-height: 0;
  grid-template-columns: 190px minmax(0, 1fr);
}

.quick-quote-categories {
  overflow: auto;
  padding: 14px 10px 18px;
  border-right: 1px solid #e6f0fa;
  background: #f8fbff;
}

.quick-quote-categories button {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #42607f;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.quick-quote-categories button:hover,
.quick-quote-categories button.active {
  background: #e9f3ff;
  color: #1559b7;
  font-weight: 700;
}

.quick-quote-categories small {
  color: #8aa1b9;
  font-weight: 400;
}

.quick-quote-modules,
.quick-quote-card-list {
  min-height: 0;
  overflow: auto;
  padding: 14px 18px 22px;
}

.quick-quote-module {
  margin-bottom: 14px;
  border: 1px solid #e1ecf8;
  border-radius: 12px;
  background: #ffffff;
}

.quick-quote-module > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid #edf4fb;
  background: #f9fcff;
}

.quick-quote-module > header label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #29466a;
  font-size: 13px;
}

.quick-quote-module > header small {
  color: #8298af;
  font-size: 11px;
}

.quick-quote-features {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 12px;
  padding: 8px 12px 10px;
}

.quick-quote-feature {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 6px;
  border-radius: 8px;
  color: #334f70;
  font-size: 12px;
  cursor: pointer;
}

.quick-quote-feature:hover {
  background: #f2f8ff;
}

.quick-quote-feature input,
.quick-quote-module > header input {
  margin-top: 2px;
  accent-color: #2f69ed;
}

.quick-quote-feature span {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.quick-quote-feature strong {
  overflow-wrap: anywhere;
  font-weight: 600;
}

.quick-quote-feature small {
  color: #8aa0b8;
  font-size: 10px;
  overflow-wrap: anywhere;
}

.quick-quote-card-list {
  display: grid;
  align-content: start;
  gap: 10px;
}

.quick-quote-card {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 14px;
  border: 1px solid #dfeaf7;
  border-radius: 12px;
  background: #ffffff;
  color: #2b496b;
  text-align: left;
  cursor: pointer;
}

.quick-quote-card:hover,
.quick-quote-card.selected {
  border-color: #a9cbf3;
  background: #f2f8ff;
}

.quick-quote-card span {
  display: grid;
  gap: 4px;
}

.quick-quote-card strong {
  font-size: 13px;
}

.quick-quote-card small {
  color: #8097af;
  font-size: 11px;
}

.quick-quote-card b {
  flex: none;
  color: #2f69ed;
  font-size: 12px;
}

.quick-quote-summary {
  display: flex;
  min-height: 0;
  flex-direction: column;
  padding: 16px 18px;
  background: #f9fcff;
}

.quick-quote-summary > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  color: #27466b;
  font-size: 13px;
}

.quick-quote-summary > header button {
  border: 0;
  background: transparent;
  color: #2f69ed;
  font-size: 12px;
  cursor: pointer;
}

.quick-quote-summary > header button:disabled {
  color: #a8b7c6;
  cursor: default;
}

.quick-quote-selected {
  max-height: 220px;
  overflow: auto;
  padding-right: 2px;
}

.quick-quote-selected-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 9px 0;
  border-bottom: 1px dashed #e0ebf7;
}

.quick-quote-selected-main {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.quick-quote-selected-main strong {
  overflow-wrap: anywhere;
  color: #27466b;
  font-size: 12px;
}

.quick-quote-selected-main small {
  color: #8ba0b7;
  font-size: 10px;
}

.quick-quote-quantity {
  display: grid;
  gap: 3px;
  color: #8ba0b7;
  font-size: 9px;
}

.quick-quote-quantity input {
  width: 68px;
  height: 28px;
  padding: 0 6px;
  border: 1px solid #d4e2f2;
  border-radius: 7px;
  background: #ffffff;
  color: #27466b;
  font-size: 12px;
  text-align: right;
}

.quick-quote-selected-item > button {
  width: 24px;
  height: 24px;
  border: 1px solid #e2d6d6;
  border-radius: 7px;
  background: #fff7f7;
  color: #b25a5a;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.quick-quote-empty {
  padding: 30px 18px;
  color: #8ba0b7;
  font-size: 12px;
  text-align: center;
}

.quick-quote-empty--summary {
  padding: 28px 8px;
  line-height: 1.7;
}

.quick-quote-error {
  margin: 10px 0 0;
  padding: 9px 11px;
  border: 1px solid #f2c7c7;
  border-radius: 9px;
  background: #fff5f5;
  color: #b23b3b;
  font-size: 12px;
  line-height: 1.6;
}

.quick-quote-calculating {
  margin-top: 12px;
  color: #6683a3;
  font-size: 12px;
}

.quick-quote-result {
  display: grid;
  gap: 10px;
  min-height: 0;
  margin-top: 12px;
  overflow: auto;
}

.quick-quote-total {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid #cfe2fb;
  border-radius: 12px;
  background: linear-gradient(135deg, #edf6ff, #ffffff);
}

.quick-quote-total span {
  color: #56718f;
  font-size: 12px;
}

.quick-quote-total strong {
  color: #1559b7;
  font-size: 22px;
}

.quick-quote-context {
  display: grid;
  gap: 4px;
  color: #42607f;
  font-size: 11px;
}

.quick-quote-context small {
  color: #8398ae;
  font-size: 10px;
  line-height: 1.6;
}

.quick-quote-reference-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.quick-quote-reference-grid span {
  display: grid;
  gap: 3px;
  padding: 8px 10px;
  border: 1px solid #e1ecf8;
  border-radius: 9px;
  background: #ffffff;
}

.quick-quote-reference-grid small {
  color: #8398ae;
  font-size: 9px;
}

.quick-quote-reference-grid b {
  color: #27466b;
  font-size: 12px;
}

.quick-quote-detail {
  display: grid;
  gap: 6px;
}

.quick-quote-detail-row {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px dashed #e1ecf8;
}

.quick-quote-detail-row span {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.quick-quote-detail-row strong {
  overflow-wrap: anywhere;
  color: #2e4b6d;
  font-size: 11px;
}

.quick-quote-detail-row small {
  color: #8ba0b7;
  font-size: 10px;
}

.quick-quote-detail-row b {
  flex: none;
  color: #2b5f9f;
  font-size: 11px;
}

.quick-quote-workload {
  margin: 0;
  color: #7c91a8;
  font-size: 10px;
}

.quick-quote-footer {
  border-top: 1px solid #dce9f7;
  background: #ffffff;
  color: #8398ae;
  font-size: 11px;
}

.quick-quote-footer button {
  padding: 8px 16px;
  border: 1px solid #c6dbf4;
  border-radius: 9px;
  background: #f3f9ff;
  color: #2458a6;
  font-size: 12px;
  cursor: pointer;
}

@media (max-width: 900px) {
  .quick-quote-body {
    grid-template-columns: 1fr;
  }

  .quick-quote-summary {
    border-top: 1px solid #e1ecf8;
  }

  .quick-quote-catalog-grid {
    grid-template-columns: 150px minmax(0, 1fr);
  }

  .quick-quote-features {
    grid-template-columns: 1fr;
  }
}
</style>
