<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { 城市经营总览, 省份经营总览 } from "../../api/business-client.js";
import {
  type 下钻结果,
  type 实时事件,
  type 态势快照,
  type 网络渠道节点,
  读取态势下钻,
  读取态势事件,
  读取态势快照,
} from "../../api/situation-awareness-client.js";
import { 概览金额 } from "../../shared/format/business-format.js";
import MetalProvinceMap from "../platform/MetalProvinceMap.vue";
import { 构建下钻渠道网络, 构建全国渠道网络 } from "./channel-network.js";

type 地图模式类型 =
  | "effective"
  | "registered"
  | "opportunityCount"
  | "opportunityAmount"
  | "annualConfirmedOrderAmount";

const 四大区名称 = ["大东区", "大南区", "大北区", "大西区"] as const;

const 快照 = ref<态势快照 | null>(null);
const 事件列表 = ref<实时事件[]>([]);
const 事件游标 = ref<string | null>(null);
const 地图模式 = ref<地图模式类型>("effective");
const 选中省份 = ref("");
const 下钻 = ref<下钻结果 | null>(null);
const 下钻级别 = ref<"province" | "region" | null>(null);
const 展开一级 = ref<string[]>([]);
const 事件滚动容器 = ref<HTMLElement | null>(null);
const 事件滚动暂停 = ref(false);
const 排行滚动容器 = ref<HTMLElement | null>(null);
const 排行滚动暂停 = ref(false);
const 下钻加载中 = ref(false);
const 快照错误 = ref("");
const 事件错误 = ref("");
const 快照刷新中 = ref(false);
const 事件刷新中 = ref(false);
const 全屏中 = ref(false);
const 最近快照刷新 = ref("");
const 最近事件刷新 = ref("");
const 趋势悬停索引 = ref<number | null>(null);
const 未归属弹窗可见 = ref(false);

let 快照定时器 = 0;
let 事件定时器 = 0;
let 事件滚动定时器 = 0;
let 排行滚动定时器 = 0;
let 已卸载 = false;

const 地区标题 = computed(() => 下钻.value?.name || 快照.value?.scope.name || "正在读取经营范围");
const 全屏状态 = computed(() => (全屏中.value ? "退出全屏" : "全屏播放"));
const 覆盖模式 = computed(() => 地图模式.value === "effective" || 地图模式.value === "registered");
const 地图指标名称 = computed(
  () =>
    ({
      effective: "合作中渠道",
      registered: "渠道总量",
      opportunityCount: "商机数",
      opportunityAmount: "商机金额",
      annualConfirmedOrderAmount: "年度确认订单金额",
    })[地图模式.value],
);
const 地图省份 = computed<省份经营总览[]>(() =>
  (快照.value?.coverage.provinces || []).map((省份) => ({
    名称: 省份.name,
    简称: 省份.shortName,
    区域名称列表: [],
    渠道总数: 省份.channelCount,
    合作中渠道: 省份.activeChannelCount,
    首单渠道: 0,
    首单率: 0,
    有效商机金额: 省份.opportunityAmount,
    确认订单金额: 省份.annualConfirmedOrderAmount,
    待审批: 0,
    阶段: {
      firstVisit: 0,
      training: 0,
      customerOpen: 0,
      certification: 0,
      registration: 0,
      firstOrder: 0,
    },
    渠道状态: { 合作中: 省份.activeChannelCount, 待审核: 0, 未通过: 0, 已停用: 0 },
  })),
);
const 地图城市 = computed<城市经营总览[]>(() => []);
const 地图指标 = computed(() => {
  const 键 = (
    {
      effective: "activeChannelCount",
      registered: "channelCount",
      opportunityCount: "opportunityCount",
      opportunityAmount: "opportunityAmount",
      annualConfirmedOrderAmount: "annualConfirmedOrderAmount",
    } as const
  )[地图模式.value];
  return Object.fromEntries(
    (快照.value?.coverage.provinces || []).map((省份) => [省份.name, 省份[键]]),
  );
});
const 地图指标文本 = computed(() =>
  Object.fromEntries(Object.entries(地图指标.value).map(([名称, 值]) => [名称, 格式地图指标(值)])),
);
const 地图覆盖省份数 = computed(() => {
  const 数据 = 快照.value;
  if (!数据) return 0;
  if (地图模式.value === "effective")
    return 数据.coverage.provinces.filter((省份) => 省份.effective).length;
  if (地图模式.value === "registered")
    return 数据.coverage.provinces.filter((省份) => 省份.channelCount > 0).length;
  return 数据.coverage.provinces.filter((省份) => (地图指标.value[省份.name] || 0) > 0).length;
});
const 地图指标总值 = computed(() =>
  Object.values(地图指标.value).reduce((合计, 值) => 合计 + (值 || 0), 0),
);
interface 大区经营项 {
  name: string;
  opportunityCount: number;
  opportunityAmount: number;
  annualConfirmedOrderAmount: number;
  activeChannelCount: number;
  channelCount: number;
}

const 大区经营 = computed<大区经营项[]>(() =>
  四大区名称.map((名称) => {
    const 区域列表 = (快照.value?.regions || []).filter((区域) => 区域.bigRegion === 名称);
    return {
      name: 名称,
      opportunityCount: 区域列表.reduce((合计, 区域) => 合计 + 区域.opportunityCount, 0),
      opportunityAmount: 区域列表.reduce((合计, 区域) => 合计 + 区域.opportunityAmount, 0),
      annualConfirmedOrderAmount: 区域列表.reduce(
        (合计, 区域) => 合计 + 区域.annualConfirmedOrderAmount,
        0,
      ),
      activeChannelCount: 区域列表.reduce((合计, 区域) => 合计 + 区域.activeChannelCount, 0),
      channelCount: 区域列表.reduce((合计, 区域) => 合计 + 区域.channelCount, 0),
    };
  }),
);
const 未归属大区经营 = computed(() => {
  const 数据 = 快照.value;
  if (!数据) return null;
  const 合计 = 大区经营.value.reduce(
    (结果, 区域) => ({
      opportunityCount: 结果.opportunityCount + 区域.opportunityCount,
      opportunityAmount: 结果.opportunityAmount + 区域.opportunityAmount,
      annualConfirmedOrderAmount: 结果.annualConfirmedOrderAmount + 区域.annualConfirmedOrderAmount,
      activeChannelCount: 结果.activeChannelCount + 区域.activeChannelCount,
      channelCount: 结果.channelCount + 区域.channelCount,
    }),
    {
      opportunityCount: 0,
      opportunityAmount: 0,
      annualConfirmedOrderAmount: 0,
      activeChannelCount: 0,
      channelCount: 0,
    },
  );
  const 结果 = {
    name: "未归属大区",
    opportunityCount: Math.max(0, 数据.metrics.opportunityCount - 合计.opportunityCount),
    opportunityAmount: Math.max(0, 数据.metrics.opportunityAmount - 合计.opportunityAmount),
    annualConfirmedOrderAmount: Math.max(
      0,
      数据.metrics.annualConfirmedOrderAmount - 合计.annualConfirmedOrderAmount,
    ),
    activeChannelCount: Math.max(0, 数据.metrics.activePartnerCount - 合计.activeChannelCount),
    channelCount: Math.max(0, 数据.metrics.partnerCount - 合计.channelCount),
  };
  return 结果.opportunityCount ||
    结果.opportunityAmount ||
    结果.annualConfirmedOrderAmount ||
    结果.activeChannelCount ||
    结果.channelCount
    ? 结果
    : null;
});

function 大区口径值(区域: 大区经营项): number {
  if (地图模式.value === "effective") return 区域.activeChannelCount;
  if (地图模式.value === "registered") return 区域.channelCount;
  if (地图模式.value === "opportunityCount") return 区域.opportunityCount;
  if (地图模式.value === "opportunityAmount") return 区域.opportunityAmount;
  return 区域.annualConfirmedOrderAmount;
}

function 地图指标单位(): string {
  if (地图模式.value === "effective" || 地图模式.value === "registered") return " 家";
  if (地图模式.value === "opportunityCount") return " 条";
  return "";
}

function 大区悬浮提示(区域: 大区经营项): string {
  return `${区域.name}：${地图指标名称.value} ${格式地图指标(大区口径值(区域))}${地图指标单位()}`;
}

const 未归属大区悬浮提示 = computed(() =>
  未归属大区经营.value ? 大区悬浮提示(未归属大区经营.value) : "",
);
const 存在未归属省份数据 = computed(() => {
  const 对账 = 快照.value?.reconciliation;
  return Boolean(
    对账 &&
    (对账.unassignedChannelCount ||
      对账.unassignedOpportunityCount ||
      对账.unassignedOpportunityAmount ||
      对账.unassignedAnnualConfirmedOrderAmount),
  );
});
const 未归属渠道列表 = computed(() => 快照.value?.reconciliation.unassignedChannels || []);
const 渠道网络 = computed(() => {
  if (下钻.value) return 构建下钻渠道网络(下钻.value);
  const 数据 = 快照.value;
  if (!数据) return { nodes: [], edges: [] };
  return 构建全国渠道网络(
    数据.coverage.provinces,
    数据.headquarters,
    (省份) =>
      ({
        effective: 省份.activeChannelCount,
        registered: 省份.channelCount,
        opportunityCount: 省份.opportunityCount,
        opportunityAmount: 省份.opportunityAmount,
        annualConfirmedOrderAmount: 省份.annualConfirmedOrderAmount,
      })[地图模式.value],
    (省份) =>
      地图模式.value === "effective"
        ? 省份.activeChannelCount > 0
        : 地图模式.value === "registered"
          ? 省份.channelCount > 0
          : {
              opportunityCount: 省份.opportunityCount,
              opportunityAmount: 省份.opportunityAmount,
              annualConfirmedOrderAmount: 省份.annualConfirmedOrderAmount,
            }[地图模式.value] > 0,
  );
});
const 一级渠道 = computed(() =>
  (下钻.value?.network.nodes || []).filter((项) => 项.level === "primary"),
);
const 二级渠道 = computed(() =>
  (下钻.value?.network.nodes || []).filter((项) => 项.level === "secondary"),
);
const 未分级渠道 = computed(() =>
  (下钻.value?.network.nodes || []).filter((项) => 项.level === "unclassified"),
);
const 一级渠道子级 = computed(() => {
  const 结果 = new Map<string, 网络渠道节点[]>();
  for (const 节点 of 下钻.value?.network.nodes || []) {
    if (节点.level !== "secondary" || !节点.parentId) continue;
    const 当前 = 结果.get(节点.parentId) || [];
    当前.push(节点);
    结果.set(节点.parentId, 当前);
  }
  return 结果;
});
const 区域分省渠道 = computed(() => {
  const 分组 = new Map<
    string,
    { province: string; 一级: 网络渠道节点[]; 二级: 网络渠道节点[]; 未分级: 网络渠道节点[] }
  >();
  for (const 节点 of 下钻.value?.network.nodes || []) {
    const 省份 = 节点.province || "未归属省份";
    if (!分组.has(省份)) 分组.set(省份, { province: 省份, 一级: [], 二级: [], 未分级: [] });
    const 组 = 分组.get(省份)!;
    if (节点.level === "secondary") 组.二级.push(节点);
    else if (节点.level === "primary") 组.一级.push(节点);
    else 组.未分级.push(节点);
  }
  return [...分组.values()].sort((甲, 乙) => 甲.province.localeCompare(乙.province, "zh-CN"));
});
const 无有效覆盖省份 = computed(() =>
  地图模式.value === "effective"
    ? (快照.value?.coverage.provinces || [])
        .filter((省份) => !省份.effective)
        .map((省份) => 省份.name)
    : [],
);
const 趋势最大金额 = computed(() =>
  Math.max(1, ...(快照.value?.trend || []).map((点) => 点.opportunityAmount)),
);
const 趋势悬停点 = computed(() => {
  if (趋势悬停索引.value === null) return null;
  return 快照.value?.trend[趋势悬停索引.value] || null;
});
const 趋势悬停位置 = computed(() => {
  const 总数 = 快照.value?.trend.length || 0;
  if (!总数 || 趋势悬停索引.value === null) return "50%";
  const 百分比 = ((趋势悬停索引.value + 0.5) / 总数) * 100;
  return `${Math.min(92, Math.max(8, 百分比))}%`;
});
const 阶段最大数量 = computed(() =>
  Math.max(1, ...(快照.value?.stages || []).map((阶段) => 阶段.count)),
);
const 指标卡 = computed(() => {
  const 数据 = 快照.value;
  if (!数据) return [];
  const 指标 = 数据.metrics;
  return [
    {
      标题: "商机总数",
      值: String(指标.opportunityCount),
      说明: `其中进行中 ${指标.activeOpportunityCount} 条`,
      强调: false,
    },
    {
      标题: "商机金额",
      值: 格式金额(指标.opportunityAmount),
      说明: `进行中 ${格式金额(指标.activeOpportunityAmount)}`,
      强调: false,
    },
    {
      标题: "年度订单目标",
      值:
        指标.annualTargetCompletionRate === null
          ? "未配置目标"
          : 格式百分比(指标.annualTargetCompletionRate),
      说明:
        指标.annualTargetCompletionRate === null
          ? "目标覆盖率 0%"
          : `目标覆盖率 ${格式百分比(指标.targetCoverageRate)}`,
      强调: 指标.annualTargetCompletionRate !== null && 指标.annualTargetCompletionRate < 0.5,
    },
    {
      标题: "累计成交金额",
      值: 格式金额(指标.confirmedOrderAmount),
      说明: `成交订单 ${指标.confirmedOrderCount} 笔`,
    },
    {
      标题: "合作中渠道",
      值: `${指标.activePartnerCount}/${指标.partnerCount}`,
      说明: "合作中 / 渠道总量",
    },
    {
      标题: "今日新增",
      值: `${指标.todayNewOpportunityCount} / ${指标.todayNewOrderCount}`,
      说明: "商机 / 订单",
      强调: false,
    },
  ];
});

onMounted(async () => {
  await 刷新快照();
  await 刷新事件(true);
  快照定时器 = window.setInterval(() => void 刷新快照(), 30_000);
  事件定时器 = window.setInterval(() => void 刷新事件(), 10_000);
  事件滚动定时器 = window.setInterval(自动滚动事件, 70);
  排行滚动定时器 = window.setInterval(自动滚动排行, 90);
  document.addEventListener("visibilitychange", 处理页面可见性);
  document.addEventListener("fullscreenchange", 同步全屏状态);
});

onBeforeUnmount(() => {
  已卸载 = true;
  window.clearInterval(快照定时器);
  window.clearInterval(事件定时器);
  window.clearInterval(事件滚动定时器);
  window.clearInterval(排行滚动定时器);
  document.removeEventListener("visibilitychange", 处理页面可见性);
  document.removeEventListener("fullscreenchange", 同步全屏状态);
});

watch(地图模式, () => {
  const 当前 = 下钻.value;
  if (!当前) return;
  if (当前.level === "province") void 打开省份(当前.name);
  else void 打开区域(当前.name);
});

async function 刷新快照() {
  if (已卸载 || document.hidden || 快照刷新中.value) return;
  快照刷新中.value = true;
  try {
    快照.value = await 读取态势快照();
    快照错误.value = "";
    最近快照刷新.value = 当前时间文本();
  } catch (错误) {
    快照错误.value = 错误 instanceof Error ? 错误.message : "态势感知读取失败。";
  } finally {
    快照刷新中.value = false;
  }
}

async function 刷新事件(首次 = false) {
  if (已卸载 || document.hidden || 事件刷新中.value) return;
  事件刷新中.value = true;
  try {
    const 结果 = await 读取态势事件(首次 ? undefined : 事件游标.value || undefined, 50);
    if (首次) {
      事件列表.value = 结果.items;
    } else {
      const 已有 = new Set(事件列表.value.map((项) => 项.eventId));
      事件列表.value = [
        ...结果.items.filter((项) => !已有.has(项.eventId)),
        ...事件列表.value,
      ].slice(0, 80);
    }
    事件游标.value = 结果.nextCursor || 事件游标.value;
    事件错误.value = "";
    最近事件刷新.value = 当前时间文本();
  } catch (错误) {
    事件错误.value = 错误 instanceof Error ? 错误.message : "事件流读取失败。";
  } finally {
    事件刷新中.value = false;
  }
}

async function 打开省份(省份名称: string) {
  选中省份.value = 省份名称;
  下钻级别.value = "province";
  展开一级.value = [];
  下钻加载中.value = true;
  try {
    下钻.value = await 读取完整下钻({
      level: "province",
      name: 省份名称,
      metric: 地图模式.value,
    });
  } catch (错误) {
    下钻.value = null;
    快照错误.value = 错误 instanceof Error ? 错误.message : "省份详情读取失败。";
  } finally {
    下钻加载中.value = false;
  }
}

async function 打开区域(区域名称: string) {
  选中省份.value = "";
  下钻级别.value = "region";
  展开一级.value = [];
  下钻加载中.value = true;
  try {
    下钻.value = await 读取完整下钻({
      level: "region",
      name: 区域名称,
      metric: 地图模式.value,
    });
  } catch (错误) {
    快照错误.value = 错误 instanceof Error ? 错误.message : "区域详情读取失败。";
  } finally {
    下钻加载中.value = false;
  }
}

function 关闭下钻() {
  下钻.value = null;
  下钻级别.value = null;
  选中省份.value = "";
  展开一级.value = [];
}

function 打开未归属弹窗() {
  未归属弹窗可见.value = true;
}

function 关闭未归属弹窗() {
  未归属弹窗可见.value = false;
}

async function 读取完整下钻(参数: {
  level: "province" | "region";
  name: string;
  metric: 地图模式类型;
}): Promise<下钻结果> {
  const 首页 = await 读取态势下钻({ ...参数, page: 1, pageSize: 100 });
  const 总页数 = Math.ceil(首页.partners.total / 100);
  if (总页数 <= 1) return 首页;

  const 后续页 = await Promise.all(
    Array.from({ length: 总页数 - 1 }, (_, 索引) =>
      读取态势下钻({ ...参数, page: 索引 + 2, pageSize: 100 }),
    ),
  );
  return {
    ...首页,
    partners: {
      ...首页.partners,
      items: [首页.partners.items, ...后续页.map((页) => 页.partners.items)].flat(),
    },
    network: {
      ...首页.network,
      nodes: [首页.network.nodes, ...后续页.map((页) => 页.network.nodes)].flat(),
    },
  };
}

function 切换一级渠道(id: string) {
  展开一级.value = 展开一级.value.includes(id)
    ? 展开一级.value.filter((项) => 项 !== id)
    : [...展开一级.value, id];
}

function 自动滚动事件() {
  if (已卸载 || document.hidden || 事件滚动暂停.value || 下钻.value) {
    return;
  }
  const 容器 = 事件滚动容器.value;
  if (!容器 || 容器.scrollHeight <= 容器.clientHeight) return;
  容器.scrollTop += 1.2;
  if (容器.scrollTop + 容器.clientHeight >= 容器.scrollHeight - 1) 容器.scrollTop = 0;
}

function 自动滚动排行() {
  if (已卸载 || document.hidden || 排行滚动暂停.value || 下钻.value) return;
  const 容器 = 排行滚动容器.value;
  if (!容器 || 容器.scrollHeight <= 容器.clientHeight) return;
  容器.scrollTop += 1;
  if (容器.scrollTop + 容器.clientHeight >= 容器.scrollHeight - 1) 容器.scrollTop = 0;
}

async function 切换全屏() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    快照错误.value = "当前浏览器不支持全屏播放。";
  }
}

function 同步全屏状态() {
  全屏中.value = Boolean(document.fullscreenElement);
}

function 处理页面可见性() {
  if (!document.hidden) {
    void 刷新快照();
    void 刷新事件();
  }
}

function 格式金额(value: number): string {
  const 结果 = 概览金额(value || 0);
  return `${结果.value} ${结果.unit}`;
}

function 格式数值(value: number): string {
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value || 0);
}

function 格式地图指标(value: number): string {
  return 地图模式.value === "opportunityAmount" || 地图模式.value === "annualConfirmedOrderAmount"
    ? 格式金额(value)
    : 格式数值(value);
}

function 层级文案(level: "primary" | "secondary" | "unclassified"): string {
  if (level === "primary") return "一级";
  if (level === "secondary") return "二级";
  return "未分级";
}

function 渠道口径文本(渠道: 网络渠道节点): string {
  if (地图模式.value === "opportunityCount") return `商机 ${渠道.opportunityCount} 条`;
  if (地图模式.value === "opportunityAmount") return `商机 ${格式金额(渠道.opportunityAmount)}`;
  if (地图模式.value === "annualConfirmedOrderAmount")
    return `年度订单 ${格式金额(渠道.annualConfirmedOrderAmount)}`;
  if (地图模式.value === "effective") return 渠道.statusName === "合作中" ? "有效渠道" : "未有效";
  return 渠道.statusName === "待审核" ? "待注册" : "已注册";
}

function 设置趋势悬停(索引: number | null) {
  趋势悬停索引.value = 索引;
}

function 格式百分比(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function 格式时间(value: string | null | undefined): string {
  if (!value) return "—";
  const 日期 = new Date(value);
  if (Number.isNaN(日期.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(日期);
}

function 当前时间文本(): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());
}

function 事件名称(事件: 实时事件): string {
  return (
    {
      "lead.created": "新线索",
      "registration.status_changed": "报备状态变化",
      "opportunity.stage_changed": "商机阶段变化",
      "quote.status_changed": "报价状态变化",
      "order.status_changed": "订单状态变化",
    }[事件.eventType] || "业务事件"
  );
}

function 状态名称(状态: string): string {
  return (
    {
      active: "进行中",
      pending: "待处理",
      approved: "已通过",
      rejected: "已驳回",
      converted: "已转单",
      confirmed: "已确认",
      processing: "处理中",
      shipped: "已发货",
      completed: "已完成",
      cancelled: "已取消",
      won: "已赢单",
      lost: "已输单",
    }[状态] ||
    状态 ||
    "—"
  );
}
</script>

<template>
  <div class="态势页" :class="{ 态势页全屏: 全屏中 }">
    <header class="态势工具栏">
      <div class="态势范围">
        <span>当前视野</span>
        <strong>{{ 地区标题 }}</strong>
      </div>
      <div class="态势头部操作">
        <span class="态势实时状态"><i />实时刷新中</span>
        <span>快照 {{ 最近快照刷新 || "读取中" }}</span>
        <span>事件 {{ 最近事件刷新 || "读取中" }}</span>
        <button type="button" class="态势按钮" @click="切换全屏">{{ 全屏状态 }}</button>
      </div>
    </header>

    <p v-if="快照错误" class="态势错误">{{ 快照错误 }}</p>
    <p v-if="事件错误" class="态势错误">事件流：{{ 事件错误 }}</p>

    <section class="态势指标带">
      <article
        v-for="(卡片, 索引) in 指标卡"
        :key="`${卡片.标题}-${快照?.generatedAt || 'empty'}`"
        class="态势指标卡"
        :class="{ 强调: 卡片.强调 }"
        :style="{ animationDelay: `${Math.min(索引, 8) * 55}ms` }"
      >
        <span>{{ 卡片.标题 }}</span>
        <strong>{{ 卡片.值 }}</strong>
        <small>{{ 卡片.说明 }}</small>
      </article>
    </section>

    <section class="态势主体">
      <aside class="态势侧栏">
        <div class="态势面板">
          <div class="态势面板头">
            <h2>地图口径</h2>
            <select v-model="地图模式" class="态势选择" aria-label="地图指标">
              <option value="effective">有效覆盖</option>
              <option value="registered">注册覆盖</option>
              <option value="opportunityCount">商机数</option>
              <option value="opportunityAmount">商机金额</option>
              <option value="annualConfirmedOrderAmount">年度确认订单金额</option>
            </select>
          </div>
          <div v-if="覆盖模式" class="覆盖统计">
            <strong>{{ 地图覆盖省份数 }}</strong>
            <span>/ {{ 快照?.scope.provinceCount || 34 }} 省级行政区</span>
          </div>
          <div v-else class="覆盖统计 指标总览">
            <strong>{{ 格式地图指标(地图指标总值) }}</strong>
            <span>覆盖 {{ 地图覆盖省份数 }} 个省</span>
          </div>
          <p class="态势说明">当前展示{{ 地图指标名称 }}的省级分布。</p>
          <button v-if="存在未归属省份数据" type="button" class="覆盖缺口" @click="打开未归属弹窗">
            未归属省份：渠道 {{ 快照?.reconciliation.unassignedChannelCount || 0 }} 家 · 商机
            {{ 快照?.reconciliation.unassignedOpportunityCount || 0 }} 条 /
            {{ 格式金额(快照?.reconciliation.unassignedOpportunityAmount || 0) }} · 年度订单
            {{ 格式金额(快照?.reconciliation.unassignedAnnualConfirmedOrderAmount || 0) }}
            <span class="覆盖缺口入口">查看明细</span>
          </button>
        </div>
        <div class="态势面板 态势阶段">
          <div class="态势面板头">
            <h2>渠道成长阶段</h2>
            <span>已达成</span>
          </div>
          <div class="阶段列表">
            <div v-for="阶段 in 快照?.stages || []" :key="阶段.code" class="阶段项">
              <span>{{ 阶段.name }}</span>
              <div class="阶段轨道">
                <i :style="{ width: `${(阶段.count / 阶段最大数量) * 100}%` }" />
              </div>
              <b>{{ 阶段.count }}</b>
            </div>
          </div>
        </div>
        <div class="态势面板 态势排行">
          <div class="态势面板头">
            <h2>年度订单排行</h2>
            <span>TOP 10 · 滚动</span>
          </div>
          <ol
            v-if="快照?.ranking.length"
            ref="排行滚动容器"
            @mouseenter="排行滚动暂停 = true"
            @mouseleave="排行滚动暂停 = false"
          >
            <li
              v-for="(项, 索引) in 快照.ranking"
              :key="项.partnerId"
              :style="{ animationDelay: `${Math.min(索引, 9) * 35}ms` }"
            >
              <b>{{ 项.rank }}</b>
              <span
                ><strong>{{ 项.partnerName }}</strong
                ><small>{{ 项.region || "未归属区域" }}</small></span
              >
              <em>{{ 格式金额(项.annualConfirmedOrderAmount) }}</em>
            </li>
          </ol>
          <p v-else class="态势空">暂无年度订单排行</p>
        </div>
      </aside>

      <main class="态势地图区">
        <div class="态势地图头">
          <div><span class="态势标记" /> 省级覆盖地图</div>
          <span>点击省份查看经营详情</span>
        </div>
        <div class="态势地图画布">
          <MetalProvinceMap
            :省份数据="地图省份"
            :城市数据="地图城市"
            :指标值="地图指标"
            :指标文本="地图指标文本"
            :指标名称="地图指标名称"
            :选中省份="选中省份"
            :无有效覆盖省份="无有效覆盖省份"
            :聚焦省份="选中省份"
            :网络节点="渠道网络.nodes"
            :网络连线="渠道网络.edges"
            @选择="打开省份"
          />
          <div v-if="!快照" class="态势地图加载">正在读取经营态势…</div>
        </div>
        <div class="态势底部分析">
          <div class="态势趋势">
            <div class="态势面板头">
              <h2>近 30 天商机</h2>
              <span>金额柱 / 数量</span>
            </div>
            <div class="趋势图" @mouseleave="设置趋势悬停(null)">
              <button
                v-for="(点, 索引) in 快照?.trend || []"
                :key="点.date"
                type="button"
                class="趋势柱"
                :style="{
                  height: `${Math.max(4, (点.opportunityAmount / 趋势最大金额) * 100)}%`,
                  animationDelay: `${索引 * 18}ms`,
                }"
                :title="`${点.date}：${点.opportunityCount} 个商机，${格式金额(点.opportunityAmount)}`"
                @mouseenter="设置趋势悬停(索引)"
                @focus="设置趋势悬停(索引)"
                @blur="设置趋势悬停(null)"
              >
                <span v-if="点.opportunityCount" class="趋势柱值">{{ 点.opportunityCount }}</span>
              </button>
              <div v-if="趋势悬停点" class="趋势提示" :style="{ left: 趋势悬停位置 }">
                <small>{{ 趋势悬停点.date }}</small>
                <strong>{{ 趋势悬停点.opportunityCount }} 个商机</strong>
                <span>{{ 格式金额(趋势悬停点.opportunityAmount) }}</span>
              </div>
            </div>
            <div class="趋势说明">
              <span>{{ 快照?.trend[0]?.date?.slice(5) || "—" }}</span>
              <span
                >今日新增商机 {{ 快照?.trend.at(-1)?.opportunityCount || 0 }} 个 ·
                {{ 格式金额(快照?.trend.at(-1)?.opportunityAmount || 0) }}</span
              >
              <span>{{ 快照?.trend.at(-1)?.date?.slice(5) || "—" }}</span>
            </div>
          </div>
          <div class="态势区域矩阵">
            <div class="态势面板头">
              <h2>区域经营</h2>
              <span>商机 / 订单</span>
            </div>
            <div class="区域矩阵表">
              <div class="区域矩阵头">
                <span>大区</span>
                <span>商机数</span>
                <span>商机金额</span>
                <span>年度确认订单</span>
                <span>合作中</span>
              </div>
              <button
                v-for="区域 in 大区经营"
                :key="区域.name"
                type="button"
                class="区域矩阵行"
                :title="大区悬浮提示(区域)"
                @click="打开区域(区域.name)"
              >
                <strong>{{ 区域.name }}</strong>
                <span>{{ 区域.opportunityCount }}</span>
                <span>{{ 格式金额(区域.opportunityAmount) }}</span>
                <span>{{ 格式金额(区域.annualConfirmedOrderAmount) }}</span>
                <span>{{ 区域.activeChannelCount }}/{{ 区域.channelCount }}</span>
              </button>
              <div v-if="未归属大区经营" class="区域矩阵行 未归属行" :title="未归属大区悬浮提示">
                <strong>{{ 未归属大区经营.name }}</strong>
                <span>{{ 未归属大区经营.opportunityCount }}</span>
                <span>{{ 格式金额(未归属大区经营.opportunityAmount) }}</span>
                <span>{{ 格式金额(未归属大区经营.annualConfirmedOrderAmount) }}</span>
                <span
                  >{{ 未归属大区经营.activeChannelCount }}/{{ 未归属大区经营.channelCount }}</span
                >
              </div>
            </div>
          </div>
        </div>
      </main>

      <aside class="态势侧栏">
        <div class="态势面板 态势动态">
          <div class="态势面板头">
            <h2>实时业务事件</h2>
            <span class="态势刷新">{{ 事件刷新中 ? "刷新中" : "10 秒" }}</span>
          </div>
          <div
            ref="事件滚动容器"
            class="动态列表"
            @mouseenter="事件滚动暂停 = true"
            @mouseleave="事件滚动暂停 = false"
          >
            <article
              v-for="(事件, 索引) in 事件列表"
              :key="事件.eventId"
              class="动态项"
              :style="{ animationDelay: `${Math.min(索引, 8) * 35}ms` }"
            >
              <i />
              <div>
                <strong
                  >{{ 事件名称(事件) }} ·
                  {{ 事件.objectNo || 事件.objectName || "业务对象" }}</strong
                >
                <span>{{ 事件.partnerName || 事件.region || "未归属渠道" }}</span>
                <small>{{ 状态名称(事件.status) }} · {{ 格式时间(事件.occurredAt) }}</small>
              </div>
              <em v-if="事件.amount !== null">{{ 格式金额(事件.amount) }}</em>
            </article>
            <p v-if="!事件列表.length" class="态势空">最近没有新的业务事件</p>
          </div>
        </div>
        <div class="态势面板 态势状态">
          <div class="态势面板头">
            <h2>数据状态</h2>
            <span>只读</span>
          </div>
          <p>数据截至：{{ 格式时间(快照?.dataAsOf) }}</p>
          <p>快照生成：{{ 格式时间(快照?.generatedAt) }}</p>
        </div>
      </aside>
    </section>

    <div v-if="下钻 || 下钻加载中" class="态势抽屉遮罩" @click.self="关闭下钻">
      <section class="态势抽屉">
        <header>
          <div>
            <p>
              经营详情 · 当前口径 {{ 地图指标名称 }} ·
              {{ 下钻级别 === "region" ? "渠道所属区域" : "服务区域归省" }}
            </p>
            <h2>{{ 下钻?.name || "读取中" }}</h2>
          </div>
          <button type="button" class="态势关闭" @click="关闭下钻">关闭</button>
        </header>
        <div v-if="下钻加载中" class="态势空">正在读取下钻数据…</div>
        <template v-else-if="下钻">
          <div class="抽屉指标">
            <div>
              <span>渠道总量</span><strong>{{ 下钻.summary.channelCount }}</strong>
            </div>
            <div>
              <span>合作中</span><strong>{{ 下钻.summary.activeChannelCount }}</strong>
            </div>
            <div>
              <span>商机总数</span><strong>{{ 下钻.summary.opportunityCount }}</strong>
            </div>
            <div>
              <span>商机金额</span><strong>{{ 格式金额(下钻.summary.opportunityAmount) }}</strong>
            </div>
            <div>
              <span>年度订单金额</span
              ><strong>{{ 格式金额(下钻.summary.annualConfirmedOrderAmount) }}</strong>
            </div>
            <div>
              <span>覆盖状态</span>
              <strong>
                {{
                  [
                    下钻.summary.registered ? "已注册" : "未注册",
                    下钻.summary.effective ? "有效" : "无有效",
                  ].join(" · ")
                }}
              </strong>
            </div>
          </div>
          <p class="抽屉排序提示">
            {{
              下钻.level === "region"
                ? "大区下钻按渠道所属区域统计；"
                : "省级下钻按渠道服务区域优先归省；"
            }}
            优先展示一级渠道，同层级按{{ 地图指标名称 }}从高到低排序。
          </p>
          <template v-if="下钻.level === 'region'">
            <h3>
              分省渠道 <small>{{ 下钻.summary.channelCount }} 家 · 服务区域归省</small>
            </h3>
            <div class="分省渠道列表">
              <section v-for="组 in 区域分省渠道" :key="组.province" class="分省渠道组">
                <header class="分省渠道头">
                  <strong>{{ 组.province }}</strong>
                  <span
                    >一级 {{ 组.一级.length }} 家 · 二级 {{ 组.二级.length }} 家 · 未分级
                    {{ 组.未分级.length }} 家</span
                  >
                </header>
                <div class="渠道列表">
                  <article
                    v-for="渠道 in [...组.一级, ...组.二级, ...组.未分级]"
                    :key="渠道.id"
                    class="渠道条目"
                    :class="`渠道条目-${渠道.level}`"
                  >
                    <div class="渠道条目主线">
                      <span class="层级标签" :class="层级文案(渠道.level)">
                        {{ 层级文案(渠道.level) }}
                      </span>
                      <strong>{{ 渠道.name }}</strong>
                      <span class="渠道指标">{{ 渠道口径文本(渠道) }}</span>
                      <em>{{ 渠道.statusName }}</em>
                    </div>
                    <p>
                      {{ 渠道.city || "未填写城市" }} · {{ 渠道.region || "未归属区域" }}
                      <template v-if="渠道.parentName"> · 隶属 {{ 渠道.parentName }}</template>
                    </p>
                  </article>
                </div>
              </section>
            </div>
            <span v-if="!区域分省渠道.length" class="态势空">该区域暂无渠道</span>
          </template>
          <template v-else>
            <h3>渠道所属区域</h3>
            <div class="区域列表">
              <button
                v-for="区域 in 下钻.regions"
                :key="区域.name"
                type="button"
                @click="打开区域(区域.name)"
              >
                <strong>{{ 区域.name }}</strong
                ><span>{{ 区域.activeChannelCount }}/{{ 区域.channelCount }} 家合作中</span>
              </button>
              <span v-if="!下钻.regions.length" class="态势空">暂无区域数据</span>
            </div>
            <h3>
              一级渠道 <small>{{ 下钻.summary.primaryChannelCount }} 家</small>
            </h3>
            <div class="渠道层级列表">
              <article v-for="一级 in 一级渠道" :key="一级.id" class="渠道条目 渠道条目-primary">
                <div class="渠道条目主线">
                  <span class="层级标签 一级">一级</span>
                  <strong>{{ 一级.name }}</strong>
                  <span class="渠道指标">{{ 渠道口径文本(一级) }}</span>
                  <em>{{ 一级.statusName }}</em>
                </div>
                <p>
                  {{ 一级.province || "未归属省份" }} · {{ 一级.city || "未填写城市" }} ·
                  {{ 一级.region || "未归属区域" }}
                  <button
                    v-if="一级.childCount"
                    type="button"
                    class="展开二级按钮"
                    @click="切换一级渠道(一级.id)"
                  >
                    {{ 展开一级.includes(一级.id) ? "收起" : "展开" }} {{ 一级.childCount }} 家二级
                  </button>
                  <span v-else class="暂无下级">暂无下级</span>
                </p>
                <div v-if="展开一级.includes(一级.id)" class="二级渠道列表">
                  <article
                    v-for="二级 in 一级渠道子级.get(一级.id) || []"
                    :key="二级.id"
                    class="渠道条目 渠道条目-secondary"
                  >
                    <div class="渠道条目主线">
                      <span class="层级标签 二级">二级</span>
                      <strong>{{ 二级.name }}</strong>
                      <span class="渠道指标">{{ 渠道口径文本(二级) }}</span>
                      <em>{{ 二级.statusName }}</em>
                    </div>
                    <p>
                      {{ 二级.province || "未归属省份" }} · {{ 二级.city || "未填写城市" }} ·
                      {{ 二级.statusName }}
                    </p>
                  </article>
                  <span v-if="!(一级渠道子级.get(一级.id) || []).length" class="态势空">
                    该一级渠道暂无二级渠道
                  </span>
                </div>
              </article>
              <span v-if="!一级渠道.length" class="态势空">暂无一级渠道</span>
            </div>
            <h3>
              二级渠道 <small>{{ 下钻?.summary.secondaryChannelCount || 0 }} 家</small>
            </h3>
            <div class="渠道列表">
              <article v-for="渠道 in 二级渠道" :key="渠道.id" class="渠道条目 渠道条目-secondary">
                <div class="渠道条目主线">
                  <span class="层级标签 二级">二级</span>
                  <strong>{{ 渠道.name }}</strong>
                  <span class="渠道指标">{{ 渠道口径文本(渠道) }}</span>
                  <em>{{ 渠道.statusName }}</em>
                </div>
                <p>
                  {{ 渠道.province || "未归属省份" }} · {{ 渠道.city || "未填写城市" }} · 隶属
                  {{ 渠道.parentName || "未绑定一级渠道" }}
                </p>
              </article>
              <span v-if="!二级渠道.length" class="态势空">暂无二级渠道</span>
            </div>
            <h3>
              未分级渠道 <small>{{ 下钻?.summary.unclassifiedChannelCount || 0 }} 家</small>
            </h3>
            <div class="渠道列表">
              <article
                v-for="渠道 in 未分级渠道"
                :key="渠道.id"
                class="渠道条目 渠道条目-unclassified"
              >
                <div class="渠道条目主线">
                  <span class="层级标签 未分级">未分级</span>
                  <strong>{{ 渠道.name }}</strong>
                  <span class="渠道指标">{{ 渠道口径文本(渠道) }}</span>
                  <em>{{ 渠道.statusName }}</em>
                </div>
                <p>
                  {{ 渠道.province || "未归属省份" }} · {{ 渠道.city || "未填写城市" }} ·
                  {{ 渠道.region || "未归属区域" }}
                </p>
              </article>
              <span v-if="!未分级渠道.length" class="态势空">暂无未分级渠道</span>
            </div>
          </template>
        </template>
      </section>
    </div>

    <div v-if="未归属弹窗可见" class="未归属遮罩" @click.self="关闭未归属弹窗">
      <section class="未归属弹窗" role="dialog" aria-modal="true" aria-label="未归属省份渠道明细">
        <header>
          <div>
            <p>省份归属待核对</p>
            <h2>未归属省份渠道明细</h2>
          </div>
          <button type="button" class="态势关闭" @click="关闭未归属弹窗">关闭</button>
        </header>
        <p class="未归属说明">
          以下渠道所在城市缺失或无法识别，暂无法归属到省份，请到渠道管理中完善。
        </p>
        <div v-if="未归属渠道列表.length" class="未归属表格">
          <div class="未归属表头">
            <span>渠道商</span>
            <span>渠道编码</span>
            <span>所属区域</span>
            <span>所在城市</span>
            <span>原因</span>
          </div>
          <div v-for="渠道 in 未归属渠道列表" :key="渠道.id" class="未归属行">
            <span>{{ 渠道.name }}</span>
            <span>{{ 渠道.code || "未填写" }}</span>
            <span>{{ 渠道.region || "未填写" }}</span>
            <span>{{ 渠道.city || "未填写" }}</span>
            <span>{{ 渠道.reason }}</span>
          </div>
        </div>
        <p v-else class="态势空">暂无未归属省份明细。</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.态势页 {
  box-sizing: border-box;
  display: flex;
  height: calc(100vh - 62px);
  min-height: calc(100vh - 62px);
  flex-direction: column;
  padding: 10px 16px 14px;
  color: #d9ecff;
  background: radial-gradient(circle at 50% 0%, #123855 0%, #071522 58%, #050b12 100%);
  overflow: hidden;
}
.态势页,
.态势页 * {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.态势页 *::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.态势工具栏 {
  display: flex;
  min-height: 34px;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 12px;
}
.态势说明,
.态势空,
.态势状态 p,
.态势地图头 span,
.态势面板头 span {
  color: #7fa4bf;
  font-size: 12px;
}
.态势范围 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: #7697ad;
  font-size: 12px;
}
.态势范围 strong {
  color: #c9f1ff;
  font-size: 14px;
}
.态势头部操作 {
  display: flex;
  align-items: center;
  gap: 14px;
  color: #89adc6;
  font-size: 12px;
}
.态势实时状态 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #8deaff;
}
.态势实时状态 i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #4be3ff;
  box-shadow: 0 0 0 0 rgba(75, 227, 255, 0.65);
  animation: 实时脉冲 1.8s ease-out infinite;
}
.态势按钮,
.态势关闭 {
  border: 1px solid #2b7ca5;
  border-radius: 6px;
  padding: 9px 14px;
  color: #dff6ff;
  background: #0d2b3d;
  cursor: pointer;
}
.态势错误 {
  margin: 0 0 12px;
  padding: 10px 14px;
  border: 1px solid #8e5d2e;
  border-radius: 6px;
  color: #ffd5a6;
  background: #382414;
}
.态势指标带 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  flex: none;
  margin-bottom: 14px;
}
.态势指标卡,
.态势面板,
.态势趋势 {
  border: 1px solid rgba(70, 155, 196, 0.28);
  background: linear-gradient(145deg, rgba(15, 42, 59, 0.9), rgba(8, 22, 33, 0.92));
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.16);
}
.态势指标卡 {
  min-height: 82px;
  padding: 13px 14px;
  border-radius: 7px;
  animation: 指标进入 0.55s ease both;
}
.态势指标卡 > span,
.态势指标卡 small {
  display: block;
  color: #7fa4bf;
  font-size: 11px;
}
.态势指标卡 strong {
  display: block;
  margin: 7px 0 5px;
  color: #e5f8ff;
  font-size: 22px;
}
.态势指标卡.强调 strong {
  color: #ffb26b;
}
.态势主体 {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr) 300px;
  gap: 12px;
  flex: 1;
  min-height: 0;
  align-items: stretch;
}
.态势侧栏 {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  min-width: 0;
}
.态势面板 {
  padding: 14px;
  border-radius: 7px;
  min-width: 0;
}
.态势面板头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.态势面板头 h2,
.态势面板头 h3 {
  margin: 0;
  color: #d9f2ff;
  font-size: 14px;
  white-space: nowrap;
}
.态势切换 {
  display: flex;
  gap: 4px;
}
.态势切换 button {
  border: 0;
  border-bottom: 2px solid transparent;
  padding: 5px 7px;
  color: #7fa4bf;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
}
.态势切换 button.激活 {
  border-color: #39c7f1;
  color: #8eeaff;
}
.态势选择 {
  max-width: 118px;
  border: 1px solid rgba(70, 155, 196, 0.38);
  border-radius: 5px;
  padding: 5px 6px;
  color: #bfefff;
  background: #0d2b3d;
  font-size: 11px;
}
.覆盖统计 {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin: 10px 0 4px;
}
.覆盖统计 strong {
  color: #69d8ff;
  font-size: 32px;
}
.覆盖缺口 {
  display: block;
  width: 100%;
  margin: 7px 0 0;
  padding: 7px 9px;
  border: 1px solid rgba(217, 167, 102, 0.28);
  border-radius: 6px;
  text-align: left;
  color: #d9a766;
  font-size: 10px;
  line-height: 1.5;
  background: rgba(217, 167, 102, 0.08);
  cursor: pointer;
}
.覆盖缺口:hover {
  border-color: rgba(217, 167, 102, 0.55);
  background: rgba(217, 167, 102, 0.14);
}
.覆盖缺口入口 {
  margin-left: 4px;
  color: #69d8ff;
}
.态势排行 ol {
  display: grid;
  min-height: 0;
  gap: 9px;
  margin: 0;
  padding: 0 3px 0 0;
  overflow: auto;
  list-style: none;
}
.态势排行 {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}
.态势排行 ol {
  flex: 1;
  min-height: 0;
  max-height: none;
}
.态势排行 li {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  font-size: 12px;
  animation: 动态进入 0.42s ease both;
}
.态势排行 li b {
  color: #4dc5ea;
}
.态势排行 li span {
  min-width: 0;
}
.态势排行 li strong,
.态势排行 li small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.态势排行 li small {
  margin-top: 2px;
  color: #7293aa;
  font-size: 10px;
}
.态势排行 li em {
  color: #a7dbef;
  font-style: normal;
}
.态势阶段 {
  min-height: 190px;
}
.阶段列表 {
  display: grid;
  gap: 9px;
}
.阶段项 {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr) 24px;
  gap: 7px;
  align-items: center;
  font-size: 11px;
}
.阶段项 > span {
  overflow: hidden;
  color: #9dc3d8;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.阶段项 > b {
  color: #bdeeff;
  font-weight: 600;
  text-align: right;
}
.阶段轨道 {
  height: 7px;
  overflow: hidden;
  border-radius: 4px;
  background: rgba(67, 135, 168, 0.2);
}
.阶段轨道 i {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: linear-gradient(90deg, #1b77a0, #4edaff);
  transform-origin: left center;
  animation: 阶段填充 0.8s ease both;
}
.态势地图区 {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  min-width: 0;
}
.态势地图画布 {
  position: relative;
  flex: 1;
  min-height: 300px;
  border: 1px solid rgba(70, 155, 196, 0.28);
  border-radius: 7px;
  overflow: hidden;
  background: #061522;
}
.态势地图画布::after {
  position: absolute;
  inset: -20% 0 auto;
  z-index: 5;
  height: 22%;
  background: linear-gradient(180deg, transparent, rgba(80, 222, 255, 0.08), transparent);
  content: "";
  opacity: 0.75;
  pointer-events: none;
  animation: 地图扫描 7s linear infinite;
}
.态势地图画布 :deep(canvas),
.态势地图画布 :deep(.地图容器) {
  width: 100%;
  height: 100%;
}
.态势地图加载 {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #7fa4bf;
}
.态势地图头 {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: #caefff;
  font-size: 13px;
}
.态势标记 {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 7px;
  border-radius: 50%;
  background: #38d1ff;
  box-shadow: 0 0 12px #38d1ff;
}
.态势趋势 {
  padding: 13px 14px;
  border-radius: 7px;
}
.态势底部分析 {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 12px;
  flex: none;
  min-width: 0;
}
.态势区域矩阵 {
  min-width: 0;
  padding: 13px 14px;
  border: 1px solid rgba(70, 155, 196, 0.28);
  border-radius: 7px;
  background: linear-gradient(145deg, rgba(15, 42, 59, 0.9), rgba(8, 22, 33, 0.92));
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.16);
}
.区域矩阵表 {
  max-height: 132px;
  overflow: auto;
}
.区域矩阵头,
.区域矩阵行 {
  display: grid;
  grid-template-columns: minmax(48px, 1fr) 46px 76px 76px 64px;
  gap: 6px;
  align-items: center;
  padding: 5px 0;
  font-size: 10px;
}
.区域矩阵头 {
  position: sticky;
  z-index: 1;
  top: 0;
  color: #7193a8;
  background: #0b2332;
}
.区域矩阵行 {
  width: 100%;
  border-right: 0;
  border-bottom: 0;
  border-left: 0;
  border-top: 1px solid rgba(70, 155, 196, 0.12);
  color: #92b6ca;
  background: transparent;
  cursor: pointer;
  font: inherit;
  text-align: left;
  animation: 动态进入 0.42s ease both;
}
.区域矩阵行:hover {
  background: rgba(30, 110, 148, 0.18);
}
.区域矩阵行.未归属行 {
  color: #f2bd74;
  background: rgba(125, 78, 24, 0.12);
  cursor: default;
}
.区域矩阵行 strong {
  overflow: hidden;
  color: #d8f4ff;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.区域矩阵头 span:not(:first-child),
.区域矩阵行 span {
  text-align: right;
}
.趋势图 {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 88px;
  padding: 6px 0 0;
}
.趋势柱 {
  position: relative;
  flex: 1;
  min-width: 2px;
  border: 0;
  border-radius: 3px 3px 0 0;
  padding: 0;
  background: linear-gradient(180deg, #49dcff, #12719b);
  cursor: pointer;
  transform-origin: center bottom;
  animation: 趋势生长 0.65s ease both;
}
.趋势柱:hover,
.趋势柱:focus-visible {
  background: linear-gradient(180deg, #8cf0ff, #178ab6);
  outline: none;
}
.趋势柱值 {
  position: absolute;
  bottom: calc(100% + 2px);
  left: 50%;
  padding: 1px 3px;
  border-radius: 3px;
  color: #bff4ff;
  background: rgba(5, 25, 38, 0.82);
  font-size: 8px;
  line-height: 1.2;
  pointer-events: none;
  transform: translateX(-50%);
  white-space: nowrap;
}
.趋势提示 {
  position: absolute;
  z-index: 8;
  bottom: calc(100% + 9px);
  display: grid;
  gap: 1px;
  min-width: 96px;
  padding: 6px 9px;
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
.趋势提示 strong {
  color: #a8efff;
  font-weight: 600;
}
.趋势说明 {
  display: flex;
  justify-content: space-between;
  margin-top: 8px;
  color: #7293aa;
  font-size: 10px;
}
.态势动态 {
  flex: 1;
  min-height: 0;
  max-height: none;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.动态列表 {
  display: grid;
  gap: 11px;
  flex: 1;
  min-height: 0;
  max-height: none;
  overflow: auto;
  padding-right: 3px;
}
.动态项 {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  gap: 9px;
  align-items: start;
  animation: 动态进入 0.42s ease both;
}
.动态项 > i {
  width: 5px;
  height: 5px;
  margin-top: 6px;
  border-radius: 50%;
  background: #4ddcff;
  box-shadow: 0 0 8px #4ddcff;
}
.动态项 strong,
.动态项 span,
.动态项 small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.动态项 strong {
  color: #d9f4ff;
  font-size: 12px;
  font-weight: 600;
}
.动态项 span {
  margin-top: 3px;
  color: #85a7ba;
  font-size: 10px;
}
.动态项 small {
  margin-top: 3px;
  color: #66869a;
  font-size: 10px;
}
.动态项 em {
  color: #a7dbef;
  font-size: 11px;
  font-style: normal;
}
.态势状态 {
  margin-top: 0;
}
.态势状态 p {
  margin: 7px 0;
}
.态势抽屉遮罩 {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: stretch end;
  padding: 88px 24px 24px;
  background: rgba(0, 8, 14, 0.72);
  animation: 遮罩淡入 0.2s ease both;
}
.态势抽屉 {
  width: min(620px, 46vw);
  min-width: 420px;
  max-height: calc(100vh - 112px);
  overflow: auto;
  padding: 20px;
  border: 1px solid #2b7ca5;
  border-radius: 9px;
  background: #0b1e2c;
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.55);
  animation: 抽屉进入 0.34s ease both;
}
.未归属遮罩 {
  position: fixed;
  inset: 0;
  z-index: 110;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(0, 8, 14, 0.72);
  animation: 遮罩淡入 0.2s ease both;
}
.未归属弹窗 {
  width: min(940px, 94vw);
  max-height: 82vh;
  overflow: auto;
  padding: 20px;
  border: 1px solid #2b7ca5;
  border-radius: 9px;
  background: #0b1e2c;
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.55);
  animation: 抽屉进入 0.24s ease both;
}
.未归属弹窗 header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.未归属弹窗 header p {
  margin: 0 0 4px;
  color: #6fb4d3;
  font-size: 11px;
}
.未归属弹窗 header h2 {
  margin: 0;
  color: #effaff;
}
.未归属说明 {
  margin: 10px 0 0;
  color: #7fa4bf;
  font-size: 12px;
  line-height: 1.6;
}
.未归属表格 {
  margin-top: 14px;
  border: 1px solid rgba(70, 155, 196, 0.25);
  border-radius: 6px;
  overflow-x: auto;
}
.未归属表头,
.未归属行 {
  display: grid;
  min-width: 760px;
  grid-template-columns: minmax(180px, 1.6fr) 130px 100px 110px minmax(180px, 1.5fr);
  gap: 10px;
  align-items: center;
  padding: 9px 12px;
  font-size: 12px;
}
.未归属表头 {
  color: #7fa4bf;
  background: rgba(13, 43, 61, 0.9);
  border-bottom: 1px solid rgba(70, 155, 196, 0.25);
}
.未归属行 {
  color: #d9ecff;
  border-bottom: 1px solid rgba(70, 155, 196, 0.12);
}
.未归属行:last-child {
  border-bottom: 0;
}
.未归属行 span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.态势抽屉 header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}
.态势抽屉 header p {
  margin: 0 0 4px;
  color: #6fb4d3;
  font-size: 11px;
}
.态势抽屉 header h2 {
  margin: 0;
  color: #effaff;
}
.抽屉指标 {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 18px 0;
}
.抽屉指标 div {
  padding: 10px;
  border: 1px solid rgba(70, 155, 196, 0.25);
  border-radius: 6px;
}
.抽屉指标 span,
.抽屉指标 strong {
  display: block;
}
.抽屉指标 span {
  color: #7fa4bf;
  font-size: 11px;
}
.抽屉指标 strong {
  margin-top: 6px;
  color: #c9f2ff;
  font-size: 20px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.态势抽屉 h3 {
  margin: 18px 0 9px;
  color: #bce9fa;
  font-size: 14px;
}
.态势抽屉 h3 small {
  color: #7293aa;
  font-weight: 400;
}
.区域列表 {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.区域列表 button {
  display: flex;
  flex-direction: column;
  gap: 4px;
  border: 1px solid rgba(70, 155, 196, 0.3);
  border-radius: 6px;
  padding: 9px 12px;
  color: #c8ecfb;
  background: #0d2b3d;
  cursor: pointer;
  text-align: left;
}
.区域列表 button span {
  color: #7fa4bf;
  font-size: 10px;
}
.渠道列表 {
  display: grid;
  gap: 7px;
}
.分省渠道列表 {
  display: grid;
  gap: 12px;
}
.分省渠道组 {
  overflow: hidden;
  border: 1px solid rgba(70, 155, 196, 0.24);
  border-radius: 7px;
  background: rgba(8, 30, 45, 0.5);
}
.分省渠道头 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-bottom: 1px solid rgba(70, 155, 196, 0.16);
}
.分省渠道头 strong {
  color: #d7f4ff;
  font-size: 13px;
}
.分省渠道头 span {
  color: #789bb1;
  font-size: 10px;
}
.分省渠道组 .渠道列表 {
  padding: 2px 12px 6px;
}
.渠道条目 {
  padding: 10px 12px;
  border: 1px solid rgba(70, 155, 196, 0.2);
  border-left: 3px solid #658da4;
  border-radius: 7px;
  background: rgba(10, 34, 49, 0.72);
  transition:
    border-color 0.2s ease,
    background 0.2s ease;
}
.渠道条目:hover {
  border-color: rgba(91, 206, 239, 0.42);
  background: rgba(16, 48, 67, 0.82);
}
.渠道条目-primary {
  border-left-color: #59dcff;
}
.渠道条目-secondary {
  border-left-color: #f2b45f;
}
.渠道条目-unclassified {
  border-left-color: #718a99;
}
.渠道条目主线 {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: center;
}
.渠道条目主线 strong {
  overflow: hidden;
  color: #d5f2ff;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.渠道条目主线 em {
  color: #75d6f1;
  font-size: 10px;
  font-style: normal;
  white-space: nowrap;
}
.渠道指标 {
  padding: 2px 7px;
  border-radius: 999px;
  color: #9fdff4;
  background: rgba(44, 137, 170, 0.16);
  font-size: 10px;
  white-space: nowrap;
}
.渠道条目 p {
  margin: 6px 0 0;
  color: #7698ad;
  font-size: 10px;
  line-height: 1.55;
}
.展开二级按钮 {
  margin-left: 8px;
  border: 1px solid rgba(242, 180, 95, 0.35);
  border-radius: 999px;
  padding: 2px 7px;
  color: #f0bd71;
  background: rgba(170, 112, 35, 0.12);
  cursor: pointer;
  font: inherit;
}
.暂无下级 {
  margin-left: 8px;
  color: #6a8798;
}
.抽屉排序提示 {
  margin: -6px 0 0;
  color: #7fa4bf;
  font-size: 11px;
}
.渠道层级列表 {
  display: grid;
  gap: 8px;
}
.层级标签 {
  align-self: center;
  padding: 2px 6px;
  border: 1px solid currentColor;
  border-radius: 999px;
  font-size: 10px;
  line-height: 1.2;
  white-space: nowrap;
}
.层级标签.一级 {
  color: #59dcff;
  background: rgba(36, 151, 193, 0.16);
}
.层级标签.二级 {
  color: #f2b45f;
  background: rgba(170, 112, 35, 0.16);
}
.层级标签.未分级 {
  color: #a8bac7;
  background: rgba(126, 147, 160, 0.14);
}
.二级渠道列表 {
  display: grid;
  gap: 7px;
  padding: 9px 12px 11px 35px;
  border-top: 1px solid rgba(70, 155, 196, 0.18);
  background: rgba(3, 17, 28, 0.62);
}
.态势页全屏 {
  height: 100vh;
  min-height: 100vh;
}
@keyframes 指标进入 {
  from {
    opacity: 0;
    transform: translateY(9px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@keyframes 动态进入 {
  from {
    opacity: 0;
    transform: translateX(8px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}
@keyframes 阶段填充 {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}
@keyframes 趋势生长 {
  from {
    opacity: 0;
    transform: scaleY(0);
  }
  to {
    opacity: 1;
    transform: scaleY(1);
  }
}
@keyframes 实时脉冲 {
  0% {
    box-shadow: 0 0 0 0 rgba(75, 227, 255, 0.7);
  }
  75%,
  100% {
    box-shadow: 0 0 0 8px rgba(75, 227, 255, 0);
  }
}
@keyframes 遮罩淡入 {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes 抽屉进入 {
  from {
    opacity: 0;
    transform: translateX(18px);
  }
  to {
    opacity: 1;
    transform: translateX(0);
  }
}
@keyframes 地图扫描 {
  from {
    transform: translateY(0);
  }
  to {
    transform: translateY(640%);
  }
}
@media (max-height: 900px) and (min-width: 1101px) {
  .态势页 {
    padding: 8px 20px 12px;
  }
  .态势工具栏 {
    min-height: 30px;
    margin-bottom: 8px;
  }
  .态势指标带 {
    gap: 8px;
    margin-bottom: 10px;
  }
  .态势指标卡 {
    min-height: 70px;
    padding: 9px 12px;
  }
  .态势指标卡 strong {
    margin: 4px 0 2px;
    font-size: 18px;
  }
  .态势面板 {
    padding: 12px;
  }
  .态势阶段 {
    min-height: 0;
  }
  .阶段列表,
  .态势排行 ol {
    gap: 6px;
  }
  .态势地图画布 {
    height: 370px;
    min-height: 370px;
  }
  .态势地图画布 :deep(.金属地图容器) {
    height: 100%;
    min-height: 0;
  }
  .态势排行 {
    max-height: none;
  }
  .态势动态 {
    height: auto;
    max-height: none;
  }
  .动态列表 {
    max-height: none;
  }
}
@media (max-width: 1500px) {
  .态势主体 {
    grid-template-columns: 200px minmax(0, 1fr) 260px;
  }
  .态势指标带 {
    gap: 7px;
  }
  .态势指标卡 {
    padding: 10px;
  }
  .态势指标卡 strong {
    font-size: 18px;
  }
}
@media (max-width: 1100px) {
  .态势指标带 {
    grid-template-columns: repeat(3, 1fr);
  }
  .态势主体 {
    grid-template-columns: 1fr;
  }
  .态势底部分析 {
    grid-template-columns: 1fr;
  }
  .态势地图画布 {
    min-height: 430px;
  }
  .态势动态 {
    max-height: 360px;
  }
  .动态列表 {
    max-height: 310px;
  }
}
@media (max-width: 700px) {
  .态势页 {
    padding: 14px;
  }
  .态势工具栏 {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }
  .态势头部操作 {
    flex-wrap: wrap;
  }
  .态势指标带 {
    grid-template-columns: repeat(2, 1fr);
  }
  .态势地图区 {
    display: none;
  }
  .态势侧栏:first-child {
    display: none;
  }
  .抽屉指标 {
    grid-template-columns: repeat(2, 1fr);
  }
  .渠道条目主线 {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .渠道条目主线 em,
  .渠道指标 {
    justify-self: start;
  }
  .态势抽屉遮罩 {
    place-items: center;
    padding: 14px;
  }
  .态势抽屉 {
    width: 94vw;
    min-width: 0;
    max-height: 82vh;
  }
}
@media (prefers-reduced-motion: reduce) {
  .态势指标卡,
  .动态项,
  .区域矩阵行,
  .态势排行 li,
  .阶段轨道 i,
  .趋势柱,
  .态势实时状态 i,
  .态势地图画布::after,
  .态势抽屉遮罩,
  .态势抽屉 {
    animation: none;
  }
}
</style>
