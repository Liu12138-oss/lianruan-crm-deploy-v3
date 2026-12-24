<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import {
  type 业务趋势结果,
  type 态势快照,
  读取态势趋势,
  type 读取态势趋势参数,
} from "../../api/situation-awareness-client.js";
import { 概览金额 } from "../../shared/format/business-format.js";

type 趋势页签 = "month" | "day";
type 时间预设类型 = "3m" | "6m" | "12m" | "custom";

interface 统一趋势点 {
  key: string;
  label: string;
  customerCount: number;
  opportunityCount: number;
  opportunityAmount: number;
  orderCount: number;
  confirmedOrderAmount: number;
}

interface 曲线系列配置 {
  key: string;
  name: string;
  color: string;
  fill: string;
  values: number[];
  path: string;
  areaPath: string;
}

const props = defineProps<{ 快照: 态势快照 | null }>();

const 四大区名称 = ["大东区", "大南区", "大北区", "大西区"] as const;
const 图表宽 = 720;
const 图表高 = 150;
const 边距 = { 左: 34, 右: 12, 上: 14, 下: 24 };
const 初始区间 = 最近月份区间(12);

const 当前页签 = ref<趋势页签>("month");
const 时间预设 = ref<时间预设类型>("12m");
const 开始月份 = ref(初始区间.startMonth);
const 结束月份 = ref(初始区间.endMonth);
const 选定大区 = ref("");
const 选定省份 = ref("");
const 月度趋势 = ref<业务趋势结果 | null>(null);
const 趋势加载中 = ref(false);
const 趋势错误 = ref("");
const 悬停索引 = ref<number | null>(null);
let 请求序号 = 0;
let 已同步快照时间 = "";

const 是否区管锁定 = computed(() => props.快照?.scope.type === "region");
const 锁定范围名称 = computed(
  () => 月度趋势.value?.scope.name || props.快照?.scope.name || "本区域",
);

const 大区省份映射 = computed<Record<string, string[]>>(() => {
  const 映射 = new Map<string, string[]>();
  for (const 区域 of props.快照?.regions || []) {
    const 大区 = 区域.bigRegion.trim();
    if (!大区) continue;
    const 列表 = 映射.get(大区) || [];
    for (const 省份 of 区域.provinces || []) {
      if (省份 && !列表.includes(省份)) 列表.push(省份);
    }
    映射.set(大区, 列表);
  }
  return Object.fromEntries(映射);
});

const 当前可选省份 = computed(() =>
  选定大区.value ? 大区省份映射.value[选定大区.value] || [] : [],
);

const 月度点位 = computed<统一趋势点[]>(() =>
  (月度趋势.value?.points || []).map((点) => ({
    key: 点.month,
    label: `${Number(点.month.slice(5))}月`,
    customerCount: 点.customerCount,
    opportunityCount: 点.opportunityCount,
    opportunityAmount: 点.opportunityAmount,
    orderCount: 点.orderCount,
    confirmedOrderAmount: 点.confirmedOrderAmount,
  })),
);

const 日度点位 = computed<统一趋势点[]>(() =>
  (props.快照?.trend || []).map((点) => ({
    key: 点.date,
    label: 点.date.slice(5),
    customerCount: 点.registrationCount,
    opportunityCount: 点.opportunityCount,
    opportunityAmount: 点.opportunityAmount,
    orderCount: 点.orderCount || 0,
    confirmedOrderAmount: 点.confirmedOrderAmount,
  })),
);

const 当前趋势点 = computed(() => (当前页签.value === "month" ? 月度点位.value : 日度点位.value));
const 有趋势数据 = computed(() =>
  当前页签.value === "month" ? Boolean(月度趋势.value) : Boolean(props.快照),
);

const 当前汇总 = computed(() => {
  if (当前页签.value === "month" && 月度趋势.value) {
    return {
      ...月度趋势.value.summary,
      peakKey: 月度趋势.value.summary.peakMonth,
    };
  }
  const 点位 = 当前趋势点.value;
  let 峰值点: 统一趋势点 | null = null;
  let 峰值数量 = 0;
  for (const 点 of 点位) {
    const 数量 = 点.customerCount + 点.opportunityCount + 点.orderCount;
    if (数量 > 峰值数量) {
      峰值点 = 点;
      峰值数量 = 数量;
    }
  }
  return {
    customerCount: 点位.reduce((合计, 点) => 合计 + 点.customerCount, 0),
    opportunityCount: 点位.reduce((合计, 点) => 合计 + 点.opportunityCount, 0),
    opportunityAmount: 点位.reduce((合计, 点) => 合计 + 点.opportunityAmount, 0),
    orderCount: 点位.reduce((合计, 点) => 合计 + 点.orderCount, 0),
    confirmedOrderAmount: 点位.reduce((合计, 点) => 合计 + 点.confirmedOrderAmount, 0),
    peakKey: 峰值点?.key || "",
  };
});

const 峰值点 = computed(
  () => 当前趋势点.value.find((点) => 点.key === 当前汇总.value.peakKey) || null,
);
const 峰值标题 = computed(() => (当前页签.value === "month" ? "峰值月份" : "峰值日期"));
const 客户均量标题 = computed(() => (当前页签.value === "month" ? "月均" : "日均"));
const 客户月均 = computed(() => {
  if (!当前趋势点.value.length) return "0";
  return (当前汇总.value.customerCount / 当前趋势点.value.length).toFixed(1);
});

const 最大数量 = computed(() =>
  Math.max(
    1,
    ...当前趋势点.value.flatMap((点) => [点.customerCount, 点.opportunityCount, 点.orderCount]),
  ),
);

const 纵轴最大值 = computed(() => 计算纵轴最大值(最大数量.value));
const 纵轴刻度 = computed(() => {
  const 最大 = 纵轴最大值.value;
  if (最大 <= 2) return [最大, 0];
  return [最大, Math.round(最大 / 2), 0];
});

const 图表几何 = computed(() => {
  const 总数 = 当前趋势点.value.length;
  const 绘图宽 = 图表宽 - 边距.左 - 边距.右;
  const 绘图高 = 图表高 - 边距.上 - 边距.下;
  const x = (索引: number) =>
    总数 <= 1 ? 边距.左 + 绘图宽 / 2 : 边距.左 + (索引 / (总数 - 1)) * 绘图宽;
  const y = (值: number) => 边距.上 + 绘图高 - (值 / 纵轴最大值.value) * 绘图高;
  return { 总数, 绘图宽, 绘图高, x, y };
});

const 曲线系列 = computed<曲线系列配置[]>(() => {
  const { x, y } = 图表几何.value;
  const 点位 = 当前趋势点.value;
  const 定义 = [
    {
      key: "customer",
      name: "客户报备",
      color: "#49dcff",
      fill: "rgba(73, 220, 255, 0.12)",
      value: (点: 统一趋势点) => 点.customerCount,
    },
    {
      key: "opportunity",
      name: "有效商机",
      color: "#ffb26b",
      fill: "rgba(255, 178, 107, 0.09)",
      value: (点: 统一趋势点) => 点.opportunityCount,
    },
    {
      key: "order",
      name: "确认订单",
      color: "#5ce0a2",
      fill: "rgba(92, 224, 162, 0.1)",
      value: (点: 统一趋势点) => 点.orderCount,
    },
  ];
  return 定义.map((项) => {
    const values = 点位.map(项.value);
    const path = values
      .map((值, 索引) => `${索引 === 0 ? "M" : "L"} ${x(索引).toFixed(1)} ${y(值).toFixed(1)}`)
      .join(" ");
    const areaPath = values.length
      ? `${path} L ${x(values.length - 1).toFixed(1)} ${y(0).toFixed(1)} L ${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`
      : "";
    return { ...项, values, path, areaPath };
  });
});

const 横轴标签 = computed(() =>
  当前趋势点.value
    .map((点, 索引) => ({
      索引,
      label: 点.label,
      x: 图表几何.value.x(索引),
      显示:
        当前页签.value === "month" ||
        索引 === 0 ||
        索引 === 当前趋势点.value.length - 1 ||
        索引 % 5 === 0,
    }))
    .filter((项) => 项.显示),
);

const 悬停点 = computed(() => {
  if (悬停索引.value === null) return null;
  return 当前趋势点.value[悬停索引.value] || null;
});

const 悬停X = computed(() => (悬停索引.value === null ? 0 : 图表几何.value.x(悬停索引.value)));

const 悬停提示位置 = computed(() => {
  if (悬停索引.value === null) return "50%";
  const 百分比 = (悬停X.value / 图表宽) * 100;
  return `${Math.min(82, Math.max(18, 百分比))}%`;
});

const 区间说明 = computed(() => {
  if (当前页签.value === "day") return "近30天";
  const 开始 = 月度趋势.value?.startMonth || 开始月份.value;
  const 结束 = 月度趋势.value?.endMonth || 结束月份.value;
  return `${开始} 至 ${结束}`;
});

watch(
  () => props.快照?.generatedAt || "",
  (时间) => {
    if (!时间 || 时间 === 已同步快照时间) return;
    已同步快照时间 = 时间;
    if (当前页签.value === "month") void 刷新月度趋势();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  请求序号 += 1;
});

async function 刷新月度趋势() {
  if (!校验月份区间()) return;
  const 序号 = ++请求序号;
  趋势加载中.value = true;
  趋势错误.value = "";
  try {
    const 结果 = await 读取态势趋势(构建查询参数());
    if (序号 !== 请求序号) return;
    月度趋势.value = 结果;
    悬停索引.value = null;
  } catch (错误) {
    if (序号 !== 请求序号) return;
    趋势错误.value = 错误 instanceof Error ? 错误.message : "趋势数据读取失败。";
  } finally {
    if (序号 === 请求序号) 趋势加载中.value = false;
  }
}

function 构建查询参数(): 读取态势趋势参数 {
  const 参数: 读取态势趋势参数 = {
    startMonth: 开始月份.value,
    endMonth: 结束月份.value,
  };
  if (!是否区管锁定.value) {
    if (选定省份.value) {
      参数.scopeType = "province";
      参数.scopeName = 选定省份.value;
    } else if (选定大区.value) {
      参数.scopeType = "bigRegion";
      参数.scopeName = 选定大区.value;
    }
  }
  return 参数;
}

function 校验月份区间(): boolean {
  const 月份格式 = /^\d{4}-(?:0[1-9]|1[0-2])$/;
  if (!月份格式.test(开始月份.value) || !月份格式.test(结束月份.value)) {
    趋势错误.value = "请选择有效的起止月份。";
    return false;
  }
  if (开始月份.value > 结束月份.value) {
    趋势错误.value = "开始月份不能晚于结束月份。";
    return false;
  }
  return true;
}

function 切换页签(页签: 趋势页签) {
  当前页签.value = 页签;
  悬停索引.value = null;
  if (页签 === "month") void 刷新月度趋势();
}

function 切换时间预设() {
  if (时间预设.value === "custom") return;
  const 月数 = 时间预设.value === "3m" ? 3 : 时间预设.value === "6m" ? 6 : 12;
  const 区间 = 最近月份区间(月数);
  开始月份.value = 区间.startMonth;
  结束月份.value = 区间.endMonth;
  void 刷新月度趋势();
}

function 处理大区变化() {
  if (选定大区.value && !当前可选省份.value.includes(选定省份.value)) {
    选定省份.value = "";
  }
  void 刷新月度趋势();
}

function 处理省份变化() {
  void 刷新月度趋势();
}

function 最近月份区间(月数: number): { startMonth: string; endMonth: string } {
  const endMonth = 当前月份文本();
  return { startMonth: 月份偏移(endMonth, -(月数 - 1)), endMonth };
}

function 当前月份文本(): string {
  const 部分 = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const 年 = 部分.find((项) => 项.type === "year")?.value || "1970";
  const 月 = 部分.find((项) => 项.type === "month")?.value || "01";
  return `${年}-${月}`;
}

function 月份偏移(month: string, delta: number): string {
  const [年份文本, 月份文本] = month.split("-");
  const 年份 = Number(年份文本 || 0);
  const 月份 = Number(月份文本 || 1);
  const 总月数 = 年份 * 12 + (月份 - 1) + delta;
  const 新年份 = Math.floor(总月数 / 12);
  const 新月份 = (总月数 % 12) + 1;
  return `${String(新年份).padStart(4, "0")}-${String(新月份).padStart(2, "0")}`;
}

function 计算纵轴最大值(最大值: number): number {
  if (最大值 <= 1) return 1;
  if (最大值 <= 4) return 最大值;
  const 步长 = 最大值 <= 10 ? 2 : 最大值 <= 50 ? 10 : 最大值 <= 100 ? 20 : 50;
  return Math.ceil(最大值 / 步长) * 步长;
}

function 格式金额(value: number): string {
  const 结果 = 概览金额(value || 0);
  return `${结果.value} ${结果.unit}`;
}
</script>

<template>
  <section class="业务趋势">
    <header class="趋势头部">
      <div class="趋势标题">
        <h2>业务趋势</h2>
        <span>
          {{
            当前页签 === "month"
              ? "客户报备 / 有效商机 / 确认订单 · 按自然月统计"
              : "客户报备 / 有效商机 / 确认订单 · 近30天"
          }}
        </span>
      </div>
      <div class="趋势操作">
        <div class="趋势页签" role="tablist" aria-label="趋势周期">
          <button type="button" :class="{ 激活: 当前页签 === 'month' }" @click="切换页签('month')">
            近12个月
          </button>
          <button type="button" :class="{ 激活: 当前页签 === 'day' }" @click="切换页签('day')">
            近30天
          </button>
        </div>
        <template v-if="当前页签 === 'month' && !是否区管锁定">
          <select v-model="时间预设" class="趋势选择" aria-label="时间范围" @change="切换时间预设">
            <option value="3m">近3个月</option>
            <option value="6m">近6个月</option>
            <option value="12m">近12个月</option>
            <option value="custom">自定义</option>
          </select>
          <template v-if="时间预设 === 'custom'">
            <input
              v-model="开始月份"
              class="趋势月份"
              type="month"
              aria-label="开始月份"
              @change="刷新月度趋势"
            />
            <span class="趋势分隔">至</span>
            <input
              v-model="结束月份"
              class="趋势月份"
              type="month"
              aria-label="结束月份"
              @change="刷新月度趋势"
            />
          </template>
          <select v-model="选定大区" class="趋势选择" aria-label="大区" @change="处理大区变化">
            <option value="">全国</option>
            <option v-for="大区 in 四大区名称" :key="大区" :value="大区">{{ 大区 }}</option>
          </select>
          <select
            v-if="选定大区"
            v-model="选定省份"
            class="趋势选择"
            aria-label="省份"
            @change="处理省份变化"
          >
            <option value="">全部省份</option>
            <option v-for="省份 in 当前可选省份" :key="省份" :value="省份">{{ 省份 }}</option>
          </select>
        </template>
        <span v-else-if="当前页签 === 'month'" class="趋势锁定范围">{{ 锁定范围名称 }}</span>
        <span v-else class="趋势锁定范围">当前视野 · {{ 快照?.scope.name || "全国" }}</span>
      </div>
    </header>

    <div class="趋势汇总">
      <article class="汇总卡 客户">
        <span>客户报备</span>
        <strong>{{ 有趋势数据 ? 当前汇总.customerCount : "—" }}<em>条</em></strong>
        <small>{{ 客户均量标题 }} {{ 有趋势数据 ? 客户月均 : "—" }} 条</small>
      </article>
      <article class="汇总卡 商机">
        <span>有效商机</span>
        <strong>{{ 有趋势数据 ? 当前汇总.opportunityCount : "—" }}<em>条</em></strong>
        <small>商机金额 {{ 有趋势数据 ? 格式金额(当前汇总.opportunityAmount) : "—" }}</small>
      </article>
      <article class="汇总卡 订单">
        <span>确认订单</span>
        <strong>{{ 有趋势数据 ? 当前汇总.orderCount : "—" }}<em>单</em></strong>
        <small> 确认金额 {{ 有趋势数据 ? 格式金额(当前汇总.confirmedOrderAmount) : "—" }} </small>
      </article>
      <article class="汇总卡 峰值">
        <span>{{ 峰值标题 }}</span>
        <strong class="峰值文本">{{ 峰值点?.key || (有趋势数据 ? "暂无" : "—") }}</strong>
        <small v-if="峰值点">
          客户 {{ 峰值点.customerCount }} · 商机 {{ 峰值点.opportunityCount }} · 订单
          {{ 峰值点.orderCount }}
        </small>
        <small v-else>当前范围暂无业务数据</small>
      </article>
    </div>

    <div class="趋势图区">
      <div class="趋势图例">
        <div>
          <span class="图例项 客户"><i />客户报备</span>
          <span class="图例项 商机"><i />有效商机</span>
          <span class="图例项 订单"><i />确认订单</span>
        </div>
        <small>{{ 区间说明 }}</small>
      </div>
      <div class="趋势画布">
        <svg
          :viewBox="`0 0 ${图表宽} ${图表高}`"
          role="img"
          aria-label="客户、商机、订单业务趋势图"
        >
          <g v-for="刻度 in 纵轴刻度" :key="刻度">
            <line
              :x1="边距.左"
              :y1="图表几何.y(刻度)"
              :x2="图表宽 - 边距.右"
              :y2="图表几何.y(刻度)"
              stroke="rgba(103, 179, 210, 0.18)"
              stroke-width="1"
              :stroke-dasharray="刻度 === 0 ? undefined : '4 7'"
            />
            <text
              :x="边距.左 - 8"
              :y="图表几何.y(刻度) + 4"
              text-anchor="end"
              fill="#6f93aa"
              font-size="10"
            >
              {{ 刻度 }}
            </text>
          </g>
          <g v-for="标签 in 横轴标签" :key="标签.索引">
            <text :x="标签.x" :y="图表高 - 8" text-anchor="middle" fill="#6f93aa" font-size="10">
              {{ 标签.label }}
            </text>
          </g>
          <g v-for="系列 in 曲线系列" :key="系列.key">
            <path v-if="系列.areaPath" :d="系列.areaPath" :fill="系列.fill" />
            <path
              v-if="系列.path"
              :d="系列.path"
              fill="none"
              :stroke="系列.color"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <circle
              v-for="(值, 索引) in 系列.values"
              :key="`${系列.key}-${索引}`"
              :cx="图表几何.x(索引)"
              :cy="图表几何.y(值)"
              :r="当前趋势点.length > 16 ? 2 : 3"
              fill="#071b29"
              :stroke="系列.color"
              stroke-width="1.6"
            />
          </g>
          <line
            v-if="悬停点"
            :x1="悬停X"
            :y1="边距.上"
            :x2="悬停X"
            :y2="图表高 - 边距.下"
            stroke="rgba(117, 231, 255, 0.55)"
            stroke-width="1"
            stroke-dasharray="4 4"
          />
        </svg>
        <div v-if="悬停点" class="趋势提示" :style="{ left: 悬停提示位置 }">
          <small>{{ 悬停点.key }}</small>
          <span class="客户">客户报备 {{ 悬停点.customerCount }} 条</span>
          <span class="商机">
            有效商机 {{ 悬停点.opportunityCount }} 条 · {{ 格式金额(悬停点.opportunityAmount) }}
          </span>
          <span class="订单">
            确认订单 {{ 悬停点.orderCount }} 单 · {{ 格式金额(悬停点.confirmedOrderAmount) }}
          </span>
        </div>
        <div v-if="趋势加载中" class="趋势加载">
          {{ 当前趋势点.length ? "正在更新趋势…" : "正在读取趋势数据…" }}
        </div>
        <div v-if="当前趋势点.length" class="趋势交互层">
          <button
            v-for="(点, 索引) in 当前趋势点"
            :key="点.key"
            type="button"
            :aria-label="`${点.key} 趋势`"
            @mouseenter="悬停索引 = 索引"
            @focus="悬停索引 = 索引"
            @blur="悬停索引 = null"
            @mouseleave="悬停索引 = null"
          />
        </div>
      </div>
    </div>
    <p v-if="趋势错误" class="趋势错误">{{ 趋势错误 }}</p>
  </section>
</template>

<style scoped>
.业务趋势 {
  box-sizing: border-box;
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
  padding: 8px 11px;
  border: 1px solid rgba(70, 155, 196, 0.28);
  border-radius: 7px;
  background: linear-gradient(145deg, rgba(15, 42, 59, 0.9), rgba(8, 22, 33, 0.92));
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.16);
}
.趋势头部 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.趋势标题 {
  min-width: 0;
}
.趋势标题 h2 {
  margin: 0;
  color: #d9f2ff;
  font-size: 13px;
  line-height: 1.2;
  white-space: nowrap;
}
.趋势标题 span {
  display: block;
  margin-top: 2px;
  color: #769bb2;
  font-size: 9px;
  line-height: 1.2;
}
.趋势操作 {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  flex-wrap: wrap;
  min-width: 0;
}
.趋势页签 {
  display: flex;
  padding: 2px;
  border: 1px solid rgba(64, 142, 180, 0.32);
  border-radius: 5px;
  background: rgba(8, 26, 39, 0.72);
}
.趋势页签 button {
  border: 0;
  border-radius: 3px;
  padding: 3px 6px;
  color: #759ab1;
  background: transparent;
  cursor: pointer;
  font-size: 10px;
  white-space: nowrap;
}
.趋势页签 button.激活 {
  color: #c9f6ff;
  background: rgba(39, 150, 193, 0.34);
  box-shadow: inset 0 0 0 1px rgba(78, 205, 237, 0.24);
}
.趋势选择,
.趋势月份 {
  box-sizing: border-box;
  max-width: 128px;
  border: 1px solid rgba(70, 155, 196, 0.38);
  border-radius: 5px;
  padding: 3px 5px;
  color: #bfefff;
  background: #0d2b3d;
  color-scheme: dark;
  font-size: 10px;
}
.趋势月份 {
  width: 112px;
}
.趋势分隔 {
  color: #7193a8;
  font-size: 10px;
}
.趋势锁定范围 {
  padding: 3px 7px;
  border: 1px solid rgba(70, 155, 196, 0.3);
  border-radius: 999px;
  color: #a8dff2;
  background: rgba(22, 78, 103, 0.26);
  font-size: 10px;
  white-space: nowrap;
}
.趋势汇总 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.汇总卡 {
  min-width: 0;
  padding: 4px 6px;
  border: 1px solid rgba(70, 155, 196, 0.2);
  border-radius: 6px;
  background: linear-gradient(145deg, rgba(16, 47, 66, 0.76), rgba(8, 25, 37, 0.92));
}
.汇总卡 span,
.汇总卡 small {
  display: block;
  overflow: hidden;
  color: #7fa4bf;
  font-size: 9px;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.汇总卡 strong {
  display: block;
  margin: 2px 0;
  color: #e7fbff;
  font-size: 15px;
  line-height: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.汇总卡 strong em {
  margin-left: 3px;
  color: #8db2c8;
  font-size: 9px;
  font-style: normal;
  font-weight: 400;
}
.汇总卡.客户 strong {
  color: #65e0ff;
}
.汇总卡.商机 strong {
  color: #ffc183;
}
.汇总卡.订单 strong {
  color: #78e7b4;
}
.汇总卡.峰值 strong {
  color: #d9f4ff;
  font-size: 14px;
}
.趋势图区 {
  min-width: 0;
}
.趋势图例 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 0;
  color: #7fa4bf;
  font-size: 10px;
}
.趋势图例 > div {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex-wrap: wrap;
}
.图例项 {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.图例项 i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #49dcff;
}
.图例项.商机 i {
  background: #ffb26b;
}
.图例项.订单 i {
  background: #5ce0a2;
}
.趋势图例 small {
  color: #6f91a7;
  font-size: 9px;
  white-space: nowrap;
}
.趋势画布 {
  position: relative;
  height: 112px;
  min-width: 0;
}
.趋势画布 svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.趋势交互层 {
  position: absolute;
  inset: 10px 8px 18px 30px;
  display: flex;
  align-items: stretch;
}
.趋势交互层 button {
  flex: 1;
  min-width: 0;
  border: 0;
  padding: 0;
  background: transparent;
  cursor: crosshair;
}
.趋势交互层 button:hover,
.趋势交互层 button:focus-visible {
  background: linear-gradient(180deg, rgba(73, 220, 255, 0.06), transparent);
  outline: none;
}
.趋势提示 {
  position: absolute;
  z-index: 4;
  top: 0;
  display: grid;
  gap: 2px;
  min-width: 150px;
  padding: 6px 8px;
  border: 1px solid rgba(83, 201, 235, 0.42);
  border-radius: 6px;
  color: #dff8ff;
  background: rgba(5, 24, 36, 0.96);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  font-size: 10px;
  pointer-events: none;
  transform: translateX(-50%);
  white-space: nowrap;
}
.趋势提示 small {
  color: #7fa4bf;
}
.趋势提示 .客户 {
  color: #65e0ff;
}
.趋势提示 .商机 {
  color: #ffc183;
}
.趋势提示 .订单 {
  color: #78e7b4;
}
.趋势加载 {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #a6d8ee;
  background: rgba(7, 21, 34, 0.55);
  font-size: 11px;
}
.趋势错误 {
  margin: 0;
  color: #ffd5a6;
  font-size: 10px;
}
@media (max-width: 1500px) {
  .趋势标题 span {
    display: none;
  }
  .汇总卡 {
    padding: 6px;
  }
  .汇总卡 strong {
    font-size: 14px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .业务趋势 * {
    animation: none;
  }
}
</style>
