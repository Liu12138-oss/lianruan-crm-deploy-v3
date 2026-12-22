<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import {
  type 区域经营总览,
  type 区域经营汇总,
  type 区域经营阶段代码,
  type 省份经营总览,
  读取区域经营总览,
} from "../../api/business-client.js";
import { 是超级管理员 } from "../../shared/permission/role.js";
import { useSessionStore } from "../../stores/session.js";
import MetalProvinceMap from "./MetalProvinceMap.vue";

type 地图指标键 =
  "channels" | "cooperation" | "firstOrder" | "opportunity" | "order" | `stage:${区域经营阶段代码}`;

interface 指标定义 {
  键: 地图指标键;
  名称: string;
  短名称: string;
  说明: string;
  类型: "数量" | "金额";
  读取省份: (省份: 省份经营总览) => number;
  读取区域: (区域: 区域经营汇总) => number;
  读取汇总: (总览: 区域经营总览) => number;
}

interface 经营判断 {
  级别: "high" | "medium" | "low";
  标题: string;
  描述: string;
}

interface 大区经营汇总 {
  名称: string;
  区域列表: 区域经营汇总[];
  渠道总数: number;
  合作中渠道: number;
  首单渠道: number;
  首单率: number;
  有效商机金额: number;
  确认订单金额: number;
  阶段: Record<区域经营阶段代码, number>;
}

const 阶段定位: Record<区域经营阶段代码, string> = {
  firstVisit: "建立渠道联系，完成首次拜访并确认合作意向",
  training: "完成产品、政策、报价与交付体系的统一培训",
  customerOpen: "开放客户资源，具备客户线索跟进与报备资格",
  certification: "渠道成员通过技术认证，具备方案与交付支持能力",
  registration: "形成有效客户报备并沉淀可推进的商机线索",
  firstOrder: "完成首笔有效订单，进入实际业务合作",
};

const 会话 = useSessionStore();
const 总览 = ref<区域经营总览 | null>(null);
const 加载中 = ref(false);
const 页面错误 = ref("");
const 统计月份 = ref(当前月份文本());
const 选中指标键 = ref<地图指标键>("channels");
const 选中省份名称 = ref("");
const 选中大区名称 = ref("");
const 省份弹窗打开 = ref(false);
const 大区弹窗打开 = ref(false);
let 请求序号 = 0;
let 原页面溢出 = "";

const 超管 = computed(() => 是超级管理员(会话.user));
const 详情弹窗打开 = computed(() => 省份弹窗打开.value || 大区弹窗打开.value);

const 主指标定义: 指标定义[] = [
  {
    键: "channels",
    名称: "渠道总量",
    短名称: "渠道",
    说明: "未归档渠道商总量",
    类型: "数量",
    读取省份: (省份) => 省份.渠道总数,
    读取区域: (区域) => 区域.渠道总数,
    读取汇总: (数据) => 数据.汇总.渠道总数,
  },
  {
    键: "cooperation",
    名称: "合作中渠道",
    短名称: "合作中",
    说明: "状态为合作中的渠道商",
    类型: "数量",
    读取省份: (省份) => 省份.合作中渠道,
    读取区域: (区域) => 区域.合作中渠道,
    读取汇总: (数据) => 数据.汇总.合作中渠道,
  },
  {
    键: "firstOrder",
    名称: "首单渠道",
    短名称: "首单渠道",
    说明: "已形成有效首单的渠道商",
    类型: "数量",
    读取省份: (省份) => 省份.首单渠道,
    读取区域: (区域) => 区域.首单渠道,
    读取汇总: (数据) => 数据.汇总.首单渠道,
  },
  {
    键: "opportunity",
    名称: "有效商机金额",
    短名称: "商机金额",
    说明: "active 商机预计金额合计",
    类型: "金额",
    读取省份: (省份) => 省份.有效商机金额,
    读取区域: (区域) => 区域.有效商机金额,
    读取汇总: (数据) => 数据.汇总.有效商机金额,
  },
  {
    键: "order",
    名称: "确认订单金额",
    短名称: "订单金额",
    说明: "按首次确认月份归集的有效订单金额",
    类型: "金额",
    读取省份: (省份) => 省份.确认订单金额,
    读取区域: (区域) => 区域.确认订单金额,
    读取汇总: (数据) => 数据.汇总.确认订单金额,
  },
];

const 阶段指标定义: 指标定义[] = [
  {
    键: "stage:firstVisit",
    名称: "初次拜访",
    短名称: "初访",
    说明: "已完成初次拜访的渠道",
    类型: "数量",
    读取省份: (省份) => 省份.阶段.firstVisit,
    读取区域: (区域) => 区域.阶段.firstVisit,
    读取汇总: (数据) => 数据.阶段.find((项) => 项.代码 === "firstVisit")?.数量 || 0,
  },
  {
    键: "stage:training",
    名称: "统一培训",
    短名称: "培训",
    说明: "已完成统一培训的渠道",
    类型: "数量",
    读取省份: (省份) => 省份.阶段.training,
    读取区域: (区域) => 区域.阶段.training,
    读取汇总: (数据) => 数据.阶段.find((项) => 项.代码 === "training")?.数量 || 0,
  },
  {
    键: "stage:customerOpen",
    名称: "客户开放",
    短名称: "开放",
    说明: "已开放客户资源的渠道",
    类型: "数量",
    读取省份: (省份) => 省份.阶段.customerOpen,
    读取区域: (区域) => 区域.阶段.customerOpen,
    读取汇总: (数据) => 数据.阶段.find((项) => 项.代码 === "customerOpen")?.数量 || 0,
  },
  {
    键: "stage:certification",
    名称: "技术认证",
    短名称: "认证",
    说明: "已有有效成员技术认证的渠道",
    类型: "数量",
    读取省份: (省份) => 省份.阶段.certification,
    读取区域: (区域) => 区域.阶段.certification,
    读取汇总: (数据) => 数据.阶段.find((项) => 项.代码 === "certification")?.数量 || 0,
  },
  {
    键: "stage:registration",
    名称: "商机报备",
    短名称: "报备",
    说明: "已产生客户报备的渠道",
    类型: "数量",
    读取省份: (省份) => 省份.阶段.registration,
    读取区域: (区域) => 区域.阶段.registration,
    读取汇总: (数据) => 数据.阶段.find((项) => 项.代码 === "registration")?.数量 || 0,
  },
  {
    键: "stage:firstOrder",
    名称: "首单合作",
    短名称: "首单",
    说明: "已形成有效首单的渠道",
    类型: "数量",
    读取省份: (省份) => 省份.阶段.firstOrder,
    读取区域: (区域) => 区域.阶段.firstOrder,
    读取汇总: (数据) => 数据.阶段.find((项) => 项.代码 === "firstOrder")?.数量 || 0,
  },
];

const 全部指标定义 = computed(() => [...主指标定义, ...阶段指标定义]);
const 当前指标 = computed(
  () => 全部指标定义.value.find((项) => 项.键 === 选中指标键.value) || 主指标定义[0]!,
);
const 当前区域指标 = computed(() => 当前指标.value);
const 省份列表 = computed(() => 总览.value?.省份 || []);
const 区域列表 = computed(() => 总览.value?.区域 || []);
const 城市列表 = computed(() => 总览.value?.城市 || []);
const 大区列表 = computed(() => 汇总大区(区域列表.value));
const 当前大区 = computed(
  () => 大区列表.value.find((项) => 项.名称 === 选中大区名称.value) || 大区列表.value[0] || null,
);
const 当前省份 = computed(
  () => 省份列表.value.find((项) => 项.名称 === 选中省份名称.value) || 省份列表.value[0] || null,
);

const 地图指标值 = computed(() => {
  const 读取 = 当前指标.value.读取省份;
  return Object.fromEntries(省份列表.value.map((省份) => [省份.名称, 读取(省份)]));
});

const 省份排行 = computed(() =>
  [...省份列表.value]
    .sort((左, 右) => 当前指标.value.读取省份(右) - 当前指标.value.读取省份(左))
    .slice(0, 6),
);

const 省份排行最大值 = computed(() =>
  Math.max(1, ...省份排行.value.map((省份) => 当前指标.value.读取省份(省份))),
);

const 区域排行 = computed(() =>
  [...区域列表.value]
    .sort((左, 右) => 当前区域指标.value.读取区域(右) - 当前区域指标.value.读取区域(左))
    .slice(0, 7),
);

const 区域排行最大值 = computed(() =>
  Math.max(1, ...区域排行.value.map((区域) => 当前区域指标.value.读取区域(区域))),
);

const 省份表格 = computed(() =>
  [...省份列表.value].sort((左, 右) => 当前指标.value.读取省份(右) - 当前指标.value.读取省份(左)),
);

const 区域表格 = computed(() =>
  [...(当前大区.value?.区域列表 || [])].sort(
    (左, 右) =>
      当前区域指标.value.读取区域(右) - 当前区域指标.value.读取区域(左) ||
      右.渠道总数 - 左.渠道总数,
  ),
);

const 地图已选省份 = computed(() =>
  省份列表.value.some((项) => 项.名称 === 选中省份名称.value)
    ? 选中省份名称.value
    : 当前省份.value?.名称 || "",
);

const 范围标题 = computed(() => {
  const 数据 = 总览.value;
  if (!数据) return "正在读取经营范围";
  if (数据.范围.类型 === "national") return "全国 · 34 个省级行政区";
  return `${数据.范围.名称} · ${数据.范围.已映射省份.length} 个省级区域`;
});

const 范围角色文案 = computed(() =>
  超管.value ? "超级管理员 · 全国视角" : "区域管理员 · 辖区视角",
);

const 六段成长 = computed(() => {
  const 数据 = 总览.value;
  if (!数据) return [];
  return 数据.阶段.map((阶段, 序号) => {
    const 上一阶段 = 序号 > 0 ? 数据.阶段[序号 - 1] : null;
    return {
      ...阶段,
      序号: 序号 + 1,
      定位: 阶段定位[阶段.代码],
      比例: 百分比(阶段.数量, 数据.汇总.渠道总数),
      比例数值: 数据.汇总.渠道总数 ? (阶段.数量 / 数据.汇总.渠道总数) * 100 : 0,
      转化率: 上一阶段?.数量 ? 百分比(阶段.数量, 上一阶段.数量) : "—",
      流失: 上一阶段 ? Math.max(0, 上一阶段.数量 - 阶段.数量) : 0,
    };
  });
});

const 最大阶段流失 = computed(
  () => [...六段成长.value].sort((左, 右) => 右.流失 - 左.流失)[0] || null,
);

const 当前省份判断 = computed(() => (当前省份.value ? 生成省份判断(当前省份.value) : []));

const 当前省份区域文案 = computed(() => {
  const 区域 = 当前省份.value?.区域名称列表 || [];
  return 区域.length ? 区域.join("、") : "尚未建立经营区域归属";
});

const 当前省份订单排名 = computed(() => {
  const 排序 = [...省份列表.value].sort((左, 右) => 右.确认订单金额 - 左.确认订单金额);
  const 序号 = 排序.findIndex((项) => 项.名称 === 当前省份.value?.名称);
  return 序号 >= 0 ? 序号 + 1 : 0;
});

const 当前省份状态分段 = computed(() => {
  const 省份 = 当前省份.value;
  if (!省份) return [];
  const 总计 = Math.max(1, 省份.渠道总数);
  return [
    { 名称: "合作中", 数量: 省份.渠道状态.合作中, 宽度: (省份.渠道状态.合作中 / 总计) * 100 },
    { 名称: "待审核", 数量: 省份.渠道状态.待审核, 宽度: (省份.渠道状态.待审核 / 总计) * 100 },
    { 名称: "未通过", 数量: 省份.渠道状态.未通过, 宽度: (省份.渠道状态.未通过 / 总计) * 100 },
    { 名称: "已停用", 数量: 省份.渠道状态.已停用, 宽度: (省份.渠道状态.已停用 / 总计) * 100 },
  ];
});

const 省份弹窗指标 = computed(() => {
  const 省份 = 当前省份.value;
  if (!省份) return [];
  const 商机 = 金额文本(省份.有效商机金额);
  const 订单 = 金额文本(省份.确认订单金额);
  return [
    {
      标签: "渠道总量",
      数值: String(省份.渠道总数),
      单位: "家",
      说明: `${省份.区域名称列表.length || 0} 个经营区域`,
    },
    {
      标签: "合作中",
      数值: String(省份.合作中渠道),
      单位: "家",
      说明: `合作率 ${百分比(省份.合作中渠道, 省份.渠道总数)}`,
    },
    {
      标签: "首单渠道",
      数值: String(省份.首单渠道),
      单位: "家",
      说明: `首单率 ${百分比(省份.首单渠道, 省份.渠道总数)}`,
    },
    {
      标签: "有效商机",
      数值: 商机.数值,
      单位: 商机.单位,
      说明: `占范围 ${百分比(省份.有效商机金额, 总览.value?.汇总.有效商机金额 || 0)}`,
    },
    {
      标签: "确认订单",
      数值: 订单.数值,
      单位: 订单.单位,
      说明: `占范围 ${百分比(省份.确认订单金额, 总览.value?.汇总.确认订单金额 || 0)}`,
    },
    {
      标签: "待审批",
      数值: String(省份.待审批),
      单位: "项",
      说明: `占渠道 ${百分比(省份.待审批, 省份.渠道总数)}`,
    },
  ];
});

const 大区弹窗指标 = computed(() => {
  const 大区 = 当前大区.value;
  if (!大区) return [];
  const 商机 = 金额文本(大区.有效商机金额);
  const 订单 = 金额文本(大区.确认订单金额);
  return [
    {
      标签: "经营区域",
      数值: String(大区.区域列表.length),
      单位: "个",
      说明: "大区下辖经营区域",
    },
    {
      标签: "渠道总量",
      数值: String(大区.渠道总数),
      单位: "家",
      说明: "排除已归档渠道",
    },
    {
      标签: "合作中",
      数值: String(大区.合作中渠道),
      单位: "家",
      说明: `合作率 ${百分比(大区.合作中渠道, 大区.渠道总数)}`,
    },
    {
      标签: "首单渠道",
      数值: String(大区.首单渠道),
      单位: "家",
      说明: `首单率 ${大区.首单率.toFixed(1)}%`,
    },
    {
      标签: "有效商机",
      数值: 商机.数值,
      单位: 商机.单位,
      说明: "当前大区有效商机金额",
    },
    {
      标签: "确认订单",
      数值: 订单.数值,
      单位: 订单.单位,
      说明: "当前大区确认订单金额",
    },
  ];
});

const 经营阶段代码列表: 区域经营阶段代码[] = [
  "firstVisit",
  "training",
  "customerOpen",
  "certification",
  "registration",
  "firstOrder",
];
const 大区排序 = ["大东区", "大北区", "大南区", "大西区"];

function 汇总大区(区域数据: 区域经营汇总[]): 大区经营汇总[] {
  const 大区表 = new Map<string, 大区经营汇总>();
  for (const 区域 of 区域数据) {
    const 名称 = (区域.所属大区 || "").trim() || "未归属大区";
    const 大区 =
      大区表.get(名称) ||
      ({
        名称,
        区域列表: [],
        渠道总数: 0,
        合作中渠道: 0,
        首单渠道: 0,
        首单率: 0,
        有效商机金额: 0,
        确认订单金额: 0,
        阶段: {
          firstVisit: 0,
          training: 0,
          customerOpen: 0,
          certification: 0,
          registration: 0,
          firstOrder: 0,
        },
      } satisfies 大区经营汇总);
    大区.区域列表.push(区域);
    大区.渠道总数 += 区域.渠道总数;
    大区.合作中渠道 += 区域.合作中渠道;
    大区.首单渠道 += 区域.首单渠道;
    大区.有效商机金额 += 区域.有效商机金额;
    大区.确认订单金额 += 区域.确认订单金额;
    for (const 代码 of 经营阶段代码列表) 大区.阶段[代码] += 区域.阶段[代码];
    大区表.set(名称, 大区);
  }
  return [...大区表.values()]
    .map((大区) => ({
      ...大区,
      区域列表: [...大区.区域列表].sort((左, 右) => 右.渠道总数 - 左.渠道总数),
      首单率: 大区.渠道总数 ? Math.round((大区.首单渠道 / 大区.渠道总数) * 1000) / 10 : 0,
      有效商机金额: Math.round(大区.有效商机金额 * 100) / 100,
      确认订单金额: Math.round(大区.确认订单金额 * 100) / 100,
    }))
    .sort((左, 右) => {
      const 左序 = 大区排序.indexOf(左.名称);
      const 右序 = 大区排序.indexOf(右.名称);
      return (左序 < 0 ? 99 : 左序) - (右序 < 0 ? 99 : 右序) || 右.渠道总数 - 左.渠道总数;
    });
}

function 当前月份文本(): string {
  const 当前 = new Date();
  return `${当前.getFullYear()}-${String(当前.getMonth() + 1).padStart(2, "0")}`;
}

async function 加载数据(): Promise<void> {
  const 本次序号 = ++请求序号;
  加载中.value = true;
  页面错误.value = "";
  try {
    const 数据 = await 读取区域经营总览(统计月份.value);
    if (本次序号 !== 请求序号) return;
    总览.value = 数据;
    const 大区 = 汇总大区(数据.区域);
    if (!大区.some((项) => 项.名称 === 选中大区名称.value)) {
      选中大区名称.value = 大区[0]?.名称 || "";
    }
    if (!数据.省份.some((省份) => 省份.名称 === 选中省份名称.value)) {
      选中省份名称.value = 推荐默认省份(数据);
    }
  } catch (错误) {
    if (本次序号 !== 请求序号) return;
    页面错误.value = 错误 instanceof Error ? 错误.message : "经营总揽加载失败，请稍后重试。";
  } finally {
    if (本次序号 === 请求序号) 加载中.value = false;
  }
}

function 推荐默认省份(数据: 区域经营总览): string {
  return (
    [...数据.省份]
      .sort((左, 右) => 右.渠道总数 - 左.渠道总数 || 右.确认订单金额 - 左.确认订单金额)
      .find((省份) => 省份.渠道总数 > 0)?.名称 ||
    数据.省份[0]?.名称 ||
    ""
  );
}

function 切换指标(键: 地图指标键): void {
  选中指标键.value = 键;
}

function 打开省份(省份名称: string): void {
  选中省份名称.value = 省份名称;
  省份弹窗打开.value = true;
}

function 关闭省份弹窗(): void {
  省份弹窗打开.value = false;
}

function 打开大区弹窗(大区名称: string): void {
  选中大区名称.value = 大区名称;
  大区弹窗打开.value = true;
}

function 关闭大区弹窗(): void {
  大区弹窗打开.value = false;
}

function 处理键盘(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  if (大区弹窗打开.value) {
    关闭大区弹窗();
    return;
  }
  if (省份弹窗打开.value) 关闭省份弹窗();
}

watch(详情弹窗打开, (打开) => {
  if (打开) {
    原页面溢出 = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return;
  }
  document.body.style.overflow = 原页面溢出;
});

onMounted(() => {
  window.addEventListener("keydown", 处理键盘);
  void 加载数据();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", 处理键盘);
  document.body.style.overflow = 原页面溢出;
});

function 金额文本(值: number): { 数值: string; 单位: string; 完整: string } {
  if (Math.abs(值) >= 100000000) {
    return {
      数值: (值 / 100000000).toFixed(2),
      单位: "亿元",
      完整: `${(值 / 100000000).toFixed(2)} 亿元`,
    };
  }
  if (Math.abs(值) >= 10000) {
    return {
      数值: (值 / 10000).toFixed(1),
      单位: "万元",
      完整: `${(值 / 10000).toFixed(1)} 万元`,
    };
  }
  return { 数值: String(Math.round(值)), 单位: "元", 完整: `${Math.round(值)} 元` };
}

function 金额简写(值: number): string {
  const 金额 = 金额文本(值);
  return 金额.单位 === "元" ? `${金额.数值} 元` : `${金额.数值}${金额.单位.replace("元", "")}`;
}

function 排行数值(值: number): string {
  if (当前指标.value.类型 === "金额") return 金额文本(值).完整;
  return `${Math.round(值)} 家`;
}

function 区域排行数值(值: number): string {
  if (当前区域指标.value.类型 === "金额") return 金额文本(值).完整;
  return `${Math.round(值)} 家`;
}

function 百分比(分子: number, 分母: number): string {
  if (!分母) return "0.0%";
  return `${((分子 / 分母) * 100).toFixed(1)}%`;
}

function 占比宽度(分子: number, 分母: number): number {
  if (!分母) return 0;
  return Math.min(100, Math.max(0, (分子 / 分母) * 100));
}

function 是当前阶段(代码: 区域经营阶段代码): boolean {
  return 选中指标键.value === `stage:${代码}`;
}

function 首单率差(省份: 省份经营总览): string {
  const 差值 = 省份.首单率 - (总览.value?.汇总.首单率 || 0);
  return `${差值 >= 0 ? "+" : ""}${差值.toFixed(1)} 个百分点`;
}

function 阶段比例(省份: 省份经营总览, 代码: 区域经营阶段代码): string {
  return 百分比(省份.阶段[代码], 省份.渠道总数);
}

function 格式化日期(值: string): string {
  if (!值) return "未知";
  const 日期 = new Date(值);
  if (Number.isNaN(日期.getTime())) return 值;
  return 日期.toLocaleString("zh-CN", { hour12: false });
}

function 生成省份判断(省份: 省份经营总览): 经营判断[] {
  const 数据 = 总览.value;
  const 判断: 经营判断[] = [];
  if (省份.待审批 > 0) {
    判断.push({
      级别: 省份.待审批 >= 3 ? "high" : "medium",
      标题: `待审批 ${省份.待审批} 项`,
      描述: `待审批数量占本省渠道总量 ${百分比(省份.待审批, 省份.渠道总数)}，建议优先清理等待最久的任务。`,
    });
  }
  if (!省份.渠道总数) {
    判断.push({
      级别: "low",
      标题: "暂无渠道数据",
      描述: "当前权限范围内该省份尚无渠道商，可关注招商覆盖与首访计划。",
    });
  } else if (!省份.首单渠道) {
    判断.push({
      级别: "medium",
      标题: "首单尚未破零",
      描述: "已有渠道覆盖但还没有有效首单，建议从已报备商机中筛选重点对象推进报价。",
    });
  } else if (数据 && 省份.首单率 < 数据.汇总.首单率) {
    判断.push({
      级别: "medium",
      标题: "首单转化低于范围均值",
      描述: `本省首单率 ${省份.首单率.toFixed(1)}%，低于范围均值 ${数据.汇总.首单率.toFixed(1)}%。`,
    });
  }
  const 流失阶段 = 六段成长.value
    .map((阶段, 序号) => ({
      名称: `${阶段.名称} → ${六段成长.value[序号 + 1]?.名称 || "下一阶段"}`,
      数量: 阶段.流失,
    }))
    .sort((左, 右) => 右.数量 - 左.数量)[0];
  if (省份.渠道总数 && 流失阶段?.数量) {
    判断.push({
      级别: "low",
      标题: `阶段流失 ${流失阶段.数量} 家`,
      描述: `${流失阶段.名称}是当前范围整体最大转化缺口；省内明细可结合阶段指标进一步核验。`,
    });
  }
  if (!判断.length) {
    判断.push({
      级别: "low",
      标题: "经营节奏平稳",
      描述: "当前省份未发现明显待审批积压或首单断点，可继续关注商机向订单的转化质量。",
    });
  }
  return 判断.slice(0, 3);
}
</script>

<template>
  <div class="区域经营总览页">
    <header class="总揽页头">
      <div class="页头标题">
        <div class="面包屑"><span>经营分析</span><i>/</i><b>经营总揽</b></div>
        <h1>合作伙伴经营总览</h1>
        <div class="页头副文">
          <span class="状态点"></span>
          <b>{{ 范围标题 }}</b>
          <span>·</span>
          <span>仅展示当前账号权限范围</span>
          <span>·</span>
          <span>只读数据</span>
        </div>
      </div>
      <div class="页头操作">
        <span class="视角标签">
          <i></i>
          {{ 范围角色文案 }}
        </span>
        <label class="月份选择">
          <span>统计月份</span>
          <input v-model="统计月份" type="month" :disabled="加载中" @change="加载数据" />
        </label>
        <button class="刷新按钮" type="button" :disabled="加载中" @click="加载数据">
          <span :class="{ 旋转中: 加载中 }">↻</span>
          {{ 加载中 ? "读取中…" : "刷新数据" }}
        </button>
        <RouterLink v-if="超管" class="管理入口按钮" to="/admin/organization">管理入口</RouterLink>
      </div>
    </header>

    <div v-if="总览?.范围.待核对渠道数 || 总览?.范围.未映射区域.length" class="范围校验条">
      <strong>区域归属待核对</strong>
      <span v-if="总览?.范围.待核对渠道数"
        >{{ 总览.范围.待核对渠道数 }} 家渠道未填写或无法识别所在城市，暂未计入省份地图。</span
      >
      <span v-if="总览?.范围.未映射区域.length"
        >未识别区域：{{ 总览.范围.未映射区域.join("、") }}。</span
      >
      <em>请到组织与账号中核对正式辖区。</em>
    </div>

    <section v-if="页面错误 && !总览" class="页面状态卡">
      <div class="状态图标">!</div>
      <h2>经营总揽暂时无法读取</h2>
      <p>{{ 页面错误 }}</p>
      <button type="button" @click="加载数据">重新加载</button>
    </section>

    <template v-else>
      <section class="地图卡片">
        <header class="地图卡头">
          <div class="地图标题">
            <span class="地图标题图标">◎</span>
            <div>
              <strong>合作伙伴覆盖空间态势 · 金属浮雕</strong>
              <p>
                {{ 总览 ? 范围标题 : "正在读取权限范围" }} · 固定机位 · 省份边界随指标分级着色 ·
                地市光点按实际位置落点 · 点击省份查看经营档案
              </p>
            </div>
          </div>
          <div class="指标切换组" aria-label="地图主指标">
            <button
              v-for="指标 in 主指标定义"
              :key="指标.键"
              type="button"
              :class="{ active: 选中指标键 === 指标.键 }"
              :title="指标.说明"
              @click="切换指标(指标.键)"
            >
              {{ 指标.短名称 }}
            </button>
          </div>
        </header>

        <div class="阶段指标条">
          <span class="阶段指标标题">按成长阶段着色</span>
          <button
            v-for="(指标, 序号) in 阶段指标定义"
            :key="指标.键"
            type="button"
            :class="{ active: 选中指标键 === 指标.键 }"
            @click="切换指标(指标.键)"
          >
            <b>{{ String(序号 + 1).padStart(2, "0") }}</b
            >{{ 指标.名称 }}
          </button>
          <span class="当前指标说明">{{ 当前指标.说明 }}</span>
        </div>

        <div class="地图工作台">
          <aside v-if="总览" class="地图侧栏 地图范围栏">
            <div class="侧栏标题">
              <span>当前数据范围</span>
              <em>{{ 超管 ? "全国视角" : "辖区视角" }}</em>
            </div>
            <strong class="范围名称">{{
              总览.范围.类型 === "national" ? "全国合作伙伴经营总览" : 总览.范围.名称
            }}</strong>
            <p>{{ 范围角色文案 }}</p>
            <div class="范围小指标">
              <div>
                <span>渠道总量</span><b>{{ 总览.汇总.渠道总数 }}</b
                ><small>家</small>
              </div>
              <div>
                <span>合作中</span><b>{{ 总览.汇总.合作中渠道 }}</b
                ><small>家</small>
              </div>
              <div>
                <span>首单渠道</span><b>{{ 总览.汇总.首单渠道 }}</b
                ><small>家</small>
              </div>
              <div>
                <span>首单率</span><b>{{ 总览.汇总.首单率.toFixed(1) }}</b
                ><small>%</small>
              </div>
            </div>
            <div class="范围结论">
              <span>经营判断</span>
              <p v-if="最大阶段流失 && 最大阶段流失.流失 > 0">
                当前最大转化缺口为「{{ 最大阶段流失.名称 }}」后续阶段，涉及
                {{ 最大阶段流失.流失 }} 家渠道。
              </p>
              <p v-else>当前六段成长链路未出现明显阶段流失，可继续关注商机质量。</p>
            </div>
            <div class="范围阶段">
              <div class="范围阶段头"><span>六阶段达成</span><em>渠道商数量</em></div>
              <div v-for="阶段 in 六段成长" :key="阶段.代码" class="范围阶段行">
                <span>{{ 阶段.名称 }}</span>
                <b>{{ 阶段.数量 }}</b>
                <i><em :style="{ width: `${阶段.比例数值}%` }"></em></i>
              </div>
            </div>
          </aside>

          <div class="地图舞台">
            <MetalProvinceMap
              v-if="总览"
              :省份数据="省份列表"
              :指标值="地图指标值"
              :指标名称="当前指标.名称"
              :选中省份="地图已选省份"
              :城市数据="城市列表"
              @选择="打开省份"
            />
            <div v-else class="地图骨架">
              <span></span>
              <strong>正在构建辖区三维沙盘…</strong>
              <p>地图按当前账号权限范围自动适配，不展示范围外省份。</p>
            </div>
            <div v-if="总览 && 总览.汇总.渠道总数 === 0" class="地图空态">
              <strong>当前范围暂无渠道数据</strong>
              <span>页面按真实业务数据展示，新增渠道或调整辖区后自动更新。</span>
            </div>
          </div>

          <aside v-if="总览" class="地图侧栏 地图排行栏">
            <div class="侧栏标题">
              <span>省份经营排行</span><em>{{ 当前指标.短名称 }} · 前 {{ 省份排行.length }}</em>
            </div>
            <button
              v-for="(省份, 序号) in 省份排行"
              :key="省份.名称"
              type="button"
              class="排行行"
              :class="{ active: 当前省份?.名称 === 省份.名称 }"
              @click="打开省份(省份.名称)"
            >
              <b class="排行序号">{{ String(序号 + 1).padStart(2, "0") }}</b>
              <span class="排行主体">
                <span class="排行名称"
                  ><strong>{{ 省份.简称 }}</strong
                  ><em>{{
                    当前指标.读取省份(省份) ? 排行数值(当前指标.读取省份(省份)) : "—"
                  }}</em></span
                >
                <span class="排行轨道"
                  ><i :style="{ width: `${(当前指标.读取省份(省份) / 省份排行最大值) * 100}%` }"></i
                ></span>
              </span>
            </button>

            <div class="地图提醒">
              <div class="地图提醒头">
                <span>重点经营提醒</span><em>{{ 总览.经营提醒.length }} 条</em>
              </div>
              <div
                v-for="提醒 in 总览.经营提醒.slice(0, 2)"
                :key="`${提醒.级别}-${提醒.标题}`"
                class="地图提醒项"
                :class="提醒.级别"
                :title="提醒.描述"
              >
                <i></i>
                <div>
                  <strong>{{ 提醒.标题 }}</strong>
                  <p>{{ 提醒.描述 }}</p>
                </div>
              </div>
              <p v-if="!总览.经营提醒.length" class="地图提醒空">当前范围暂无重点经营提醒。</p>
            </div>

            <div v-if="当前省份" class="省份速览">
              <div class="省份速览头">
                <div>
                  <span>省份经营情报</span>
                  <strong>{{ 当前省份.简称 }}</strong>
                </div>
                <button type="button" @click="打开省份(当前省份.名称)">完整详情</button>
              </div>
              <p>{{ 当前省份区域文案 }}</p>
              <div class="省份速览指标">
                <div>
                  <span>渠道总量</span><b>{{ 当前省份.渠道总数 }}</b
                  ><em>家</em>
                </div>
                <div>
                  <span>合作中</span><b>{{ 当前省份.合作中渠道 }}</b
                  ><em>家</em>
                </div>
                <div>
                  <span>有效商机</span><b>{{ 金额文本(当前省份.有效商机金额).数值 }}</b
                  ><em>{{ 金额文本(当前省份.有效商机金额).单位 }}</em>
                </div>
                <div>
                  <span>确认订单</span><b>{{ 金额文本(当前省份.确认订单金额).数值 }}</b
                  ><em>{{ 金额文本(当前省份.确认订单金额).单位 }}</em>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <section v-if="总览" class="经营分析区" aria-label="六阶段经营明细">
        <article class="分析卡 经营明细卡 成长明细卡">
          <header class="分析卡头 经营明细卡头">
            <div>
              <span class="卡头眉题">范围漏斗 · {{ 范围标题 }}</span>
              <h2>六阶段合作成长明细</h2>
              <p>阶段数量为当前范围已达成该阶段的渠道商数量，阶段转化率按相邻阶段计算。</p>
            </div>
            <div class="卡头统计">
              <span
                ><small>渠道总量</small><b>{{ 总览.汇总.渠道总数 }}</b
                ><em>家</em></span
              >
              <span
                ><small>首单率</small><b>{{ 总览.汇总.首单率.toFixed(1) }}</b
                ><em>%</em></span
              >
            </div>
          </header>
          <div class="明细表滚动 成长表滚动">
            <table class="经营明细表 成长明细表">
              <thead>
                <tr>
                  <th class="阶段名称列">成长阶段</th>
                  <th class="阶段说明列">阶段定位</th>
                  <th class="数值列">达成渠道商</th>
                  <th class="比率列">占渠道总量</th>
                  <th class="比率列">阶段转化率</th>
                  <th class="流失列">较上一阶段流失</th>
                  <th class="进度列">覆盖进度</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="阶段 in 六段成长" :key="阶段.代码">
                  <td class="阶段名称列">
                    <span class="阶段序号">{{ String(阶段.序号).padStart(2, "0") }}</span>
                    <strong>{{ 阶段.名称 }}</strong>
                  </td>
                  <td class="阶段说明列">{{ 阶段.定位 }}</td>
                  <td class="数值列">
                    <b>{{ 阶段.数量 }}</b
                    ><small>家</small>
                  </td>
                  <td class="比率列">{{ 阶段.比例 }}</td>
                  <td class="比率列">{{ 阶段.转化率 }}</td>
                  <td class="流失列" :class="{ 存在流失: 阶段.流失 > 0 }">
                    <template v-if="阶段.序号 > 1"
                      ><b>{{ 阶段.流失 }}</b
                      ><small>家</small></template
                    >
                    <template v-else>—</template>
                  </td>
                  <td class="进度列">
                    <span class="明细轨道"><i :style="{ width: `${阶段.比例数值}%` }"></i></span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <footer class="经营明细注脚">
            <span v-if="最大阶段流失 && 最大阶段流失.流失 > 0">
              <b>最大转化缺口：</b>{{ 最大阶段流失.名称 }}后续阶段流失
              {{ 最大阶段流失.流失 }} 家，可结合下方区域与省份明细定位重点辖区。
            </span>
            <span v-else><b>阶段判断：</b>当前六阶段链路未出现明显流失。</span>
            <em>注：各阶段按已达成该阶段的渠道商数量统计，并非阶段增量。</em>
          </footer>
        </article>

        <article class="分析卡 经营明细卡 大区明细卡">
          <header class="分析卡头 经营明细卡头">
            <div>
              <span class="卡头眉题">大区视角 · {{ 大区列表.length }} 个大区</span>
              <h2>{{ 超管 ? "四大区六阶段经营明细" : "所属大区六阶段经营明细" }}</h2>
              <p>按组织主数据汇总四大区六阶段达成情况，点击大区行打开经营明细弹窗。</p>
            </div>
            <span class="卡片徽标">点击大区查看弹窗</span>
          </header>
          <div class="明细表滚动 大区表滚动">
            <table class="经营明细表 大区矩阵表">
              <thead>
                <tr>
                  <th class="大区名称列">大区</th>
                  <th class="数值列">经营区域</th>
                  <th class="数值列">渠道</th>
                  <th class="数值列">合作中</th>
                  <th
                    v-for="阶段 in 六段成长"
                    :key="阶段.代码"
                    class="阶段列"
                    :class="{ 选中阶段列: 是当前阶段(阶段.代码) }"
                  >
                    <span>{{ 阶段.名称 }}</span>
                    <small>达成数</small>
                  </th>
                  <th class="金额列">商机金额</th>
                  <th class="金额列">订单金额</th>
                  <th class="比率列">首单率</th>
                </tr>
              </thead>
              <tbody v-if="大区列表.length">
                <tr
                  v-for="大区 in 大区列表"
                  :key="大区.名称"
                  class="大区行"
                  :class="{ 选中大区行: 大区弹窗打开 && 当前大区?.名称 === 大区.名称 }"
                  tabindex="0"
                  aria-haspopup="dialog"
                  :aria-label="`查看${大区.名称}经营明细`"
                  @click="打开大区弹窗(大区.名称)"
                  @keydown.enter="打开大区弹窗(大区.名称)"
                  @keydown.space.prevent="打开大区弹窗(大区.名称)"
                >
                  <td class="大区名称列">
                    <strong>{{ 大区.名称 }}</strong>
                    <small>{{ 大区.区域列表.length }} 个经营区域</small>
                  </td>
                  <td class="数值列">{{ 大区.区域列表.length }}</td>
                  <td class="数值列">
                    <b>{{ 大区.渠道总数 }}</b>
                  </td>
                  <td class="数值列">{{ 大区.合作中渠道 }}</td>
                  <td
                    v-for="阶段 in 六段成长"
                    :key="阶段.代码"
                    class="阶段数值列"
                    :class="{ 选中阶段列: 是当前阶段(阶段.代码) }"
                  >
                    <strong>{{ 大区.阶段[阶段.代码] }}</strong>
                    <span class="阶段迷你轨道">
                      <i
                        :style="{
                          width: `${占比宽度(大区.阶段[阶段.代码], 大区.渠道总数)}%`,
                        }"
                      ></i>
                    </span>
                    <small>{{ 百分比(大区.阶段[阶段.代码], 大区.渠道总数) }}</small>
                  </td>
                  <td class="金额列">{{ 金额简写(大区.有效商机金额) }}</td>
                  <td class="金额列">{{ 金额简写(大区.确认订单金额) }}</td>
                  <td class="比率列">{{ 大区.首单率.toFixed(1) }}%</td>
                </tr>
              </tbody>
              <tbody v-else>
                <tr>
                  <td colspan="13" class="空表格">当前范围暂无大区经营数据。</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>

        <article class="分析卡 经营明细卡 省份明细卡">
          <header class="分析卡头 经营明细卡头">
            <div>
              <span class="卡头眉题">省份视角 · {{ 省份列表.length }} 个省级区域</span>
              <h2>省份六阶段经营明细</h2>
              <p>仅展示当前账号权限范围内的省份；点击行可打开省份经营档案。</p>
            </div>
            <span class="卡片徽标">按{{ 当前指标.短名称 }}排序</span>
          </header>
          <div class="明细表滚动 省份表滚动">
            <table class="经营明细表 矩阵明细表">
              <thead>
                <tr>
                  <th class="名称列">省份 / 区域</th>
                  <th class="数值列">渠道</th>
                  <th class="数值列">合作中</th>
                  <th
                    v-for="阶段 in 六段成长"
                    :key="阶段.代码"
                    class="阶段列"
                    :class="{ 选中阶段列: 是当前阶段(阶段.代码) }"
                  >
                    <span>{{ 阶段.名称 }}</span>
                    <small>达成数</small>
                  </th>
                  <th class="金额列">商机金额</th>
                  <th class="金额列">订单金额</th>
                  <th class="比率列">首单率</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="省份 in 省份表格"
                  :key="省份.名称"
                  tabindex="0"
                  @click="打开省份(省份.名称)"
                  @keydown.enter="打开省份(省份.名称)"
                  @keydown.space.prevent="打开省份(省份.名称)"
                >
                  <td class="名称列">
                    <strong>{{ 省份.简称 }}</strong>
                    <small>{{ 省份.区域名称列表.join("、") || "未归属" }}</small>
                  </td>
                  <td class="数值列">
                    <b>{{ 省份.渠道总数 }}</b>
                  </td>
                  <td class="数值列">{{ 省份.合作中渠道 }}</td>
                  <td
                    v-for="阶段 in 六段成长"
                    :key="阶段.代码"
                    class="阶段数值列"
                    :class="{ 选中阶段列: 是当前阶段(阶段.代码) }"
                  >
                    <strong>{{ 省份.阶段[阶段.代码] }}</strong>
                    <span class="阶段迷你轨道">
                      <i
                        :style="{
                          width: `${占比宽度(省份.阶段[阶段.代码], 省份.渠道总数)}%`,
                        }"
                      ></i>
                    </span>
                    <small>{{ 百分比(省份.阶段[阶段.代码], 省份.渠道总数) }}</small>
                  </td>
                  <td class="金额列">{{ 金额简写(省份.有效商机金额) }}</td>
                  <td class="金额列">{{ 金额简写(省份.确认订单金额) }}</td>
                  <td class="比率列">{{ 省份.首单率.toFixed(1) }}%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>
      </section>

      <section v-if="总览" class="辅助分析区" aria-label="区域排行与经营提醒">
        <article class="分析卡 区域排行卡">
          <header class="分析卡头">
            <div>
              <h2>区域经营排行</h2>
              <p>按{{ 当前区域指标.短名称 }}排序</p>
            </div>
            <span class="卡片徽标">{{ 区域列表.length }} 个区域</span>
          </header>
          <div class="区域排行列表">
            <div v-for="(区域, 序号) in 区域排行" :key="区域.名称" class="区域排行行">
              <span class="区域序号">{{ String(序号 + 1).padStart(2, "0") }}</span>
              <span class="区域信息"
                ><strong>{{ 区域.名称 }}</strong
                ><small>{{ 区域.省份列表.length }} 个省级区域</small></span
              >
              <b>{{ 区域排行数值(当前区域指标.读取区域(区域)) }}</b>
              <span class="区域轨道"
                ><i
                  :style="{ width: `${(当前区域指标.读取区域(区域) / 区域排行最大值) * 100}%` }"
                ></i
              ></span>
            </div>
          </div>
        </article>

        <article class="分析卡 提醒卡">
          <header class="分析卡头">
            <div>
              <h2>区域经营提醒</h2>
              <p>只针对当前账号权限范围</p>
            </div>
            <span class="卡片徽标">{{ 总览.经营提醒.length }} 项</span>
          </header>
          <div v-if="总览.经营提醒.length" class="提醒列表">
            <div
              v-for="(提醒, 序号) in 总览.经营提醒"
              :key="`${提醒.标题}-${序号}`"
              class="提醒项"
              :class="提醒.级别"
            >
              <span class="提醒序号">{{ String(序号 + 1).padStart(2, "0") }}</span>
              <div>
                <strong>{{ 提醒.标题 }}</strong>
                <p>{{ 提醒.描述 }}</p>
              </div>
            </div>
          </div>
          <p v-else class="空提示">当前范围暂无经营提醒。</p>
        </article>
      </section>

      <section v-if="超管" class="管理入口区">
        <div>
          <strong>管理入口</strong>
          <p>
            开放接口、业务事件外发、MCP 接入与内部 CRM 同步仍保留在管理配置中，仅超级管理员可见。
          </p>
        </div>
        <div class="管理入口链接">
          <RouterLink to="/admin/openapi-integration">开放接口</RouterLink>
          <RouterLink to="/admin/webhook-integration">业务事件外发</RouterLink>
          <RouterLink to="/admin/mcp-integration">MCP 接入</RouterLink>
          <RouterLink to="/admin/internal-crm-sync">内部 CRM 同步</RouterLink>
        </div>
      </section>

      <footer class="数据口径">
        <span>数据截至 {{ 总览 ? 格式化日期(总览.数据截至) : "正在读取" }}</span>
        <p>
          口径：渠道总量排除已归档；首单包含已确认、处理中、已发货、已完成订单；订单金额按首次确认月份统计；
          有效商机统计审批通过且未输单、未取消、未归档的商机。金额单位随数值自动切换。
        </p>
      </footer>
    </template>

    <Teleport to="body">
      <div
        v-if="省份弹窗打开 && 当前省份"
        class="省份详情弹窗"
        role="dialog"
        aria-modal="true"
        aria-labelledby="省份详情标题"
      >
        <button
          class="弹窗遮罩"
          type="button"
          aria-label="关闭省份经营详情"
          @click="关闭省份弹窗"
        ></button>
        <section class="弹窗主体">
          <header class="弹窗头">
            <div class="弹窗口径">
              <span><i></i>省份经营档案</span>
              <em>{{ 超管 ? "全国权限" : "辖区权限" }}</em>
            </div>
            <h2 id="省份详情标题">{{ 当前省份.名称 }}</h2>
            <p>
              <span>{{ 当前省份区域文案 }}</span>
              <i>·</i>
              <span>订单贡献排名第 {{ 当前省份订单排名 || "—" }} / {{ 省份列表.length }}</span>
              <i>·</i>
              <span>数据截至 {{ 总览 ? 格式化日期(总览.数据截至) : "" }}</span>
            </p>
            <button class="弹窗关闭" type="button" aria-label="关闭" @click="关闭省份弹窗">
              ×
            </button>
          </header>

          <div class="弹窗内容">
            <section class="弹窗指标区">
              <article v-for="指标 in 省份弹窗指标" :key="指标.标签" class="弹窗指标">
                <span>{{ 指标.标签 }}</span>
                <strong>{{ 指标.数值 }}</strong
                ><em>{{ 指标.单位 }}</em>
                <p>{{ 指标.说明 }}</p>
              </article>
            </section>

            <div class="弹窗双列">
              <section class="弹窗卡">
                <header class="弹窗卡头">
                  <div>
                    <h3>六段合作成长</h3>
                    <p>阶段转化与渠道覆盖</p>
                  </div>
                  <span>以渠道总量为分母</span>
                </header>
                <div class="弹窗阶段列表">
                  <div v-for="(阶段, 序号) in 六段成长" :key="阶段.代码" class="弹窗阶段">
                    <span class="阶段序号">{{ String(序号 + 1).padStart(2, "0") }}</span>
                    <strong>{{ 阶段.名称 }}</strong>
                    <span class="阶段轨道"
                      ><i :style="{ width: `${阶段比例(当前省份, 阶段.代码)}` }"></i
                    ></span>
                    <b>{{ 当前省份.阶段[阶段.代码] }} / {{ 当前省份.渠道总数 }}</b>
                  </div>
                </div>
              </section>

              <section class="弹窗卡">
                <header class="弹窗卡头">
                  <div>
                    <h3>经营贡献对标</h3>
                    <p>与当前权限范围均值比较</p>
                  </div>
                  <span>{{ 超管 ? "全国均值" : "辖区均值" }}</span>
                </header>
                <div class="贡献列表">
                  <div class="贡献项">
                    <span>订单金额贡献</span
                    ><b>{{ 百分比(当前省份.确认订单金额, 总览?.汇总.确认订单金额 || 0) }}</b>
                    <i
                      ><em
                        :style="{
                          width: `${Math.min(100, (当前省份.确认订单金额 / Math.max(1, 总览?.汇总.确认订单金额 || 1)) * 100)}%`,
                        }"
                      ></em
                    ></i>
                  </div>
                  <div class="贡献项">
                    <span>有效商机贡献</span
                    ><b>{{ 百分比(当前省份.有效商机金额, 总览?.汇总.有效商机金额 || 0) }}</b>
                    <i
                      ><em
                        :style="{
                          width: `${Math.min(100, (当前省份.有效商机金额 / Math.max(1, 总览?.汇总.有效商机金额 || 1)) * 100)}%`,
                        }"
                      ></em
                    ></i>
                  </div>
                  <div class="贡献项">
                    <span>首单率差值</span><b>{{ 首单率差(当前省份) }}</b>
                    <p>
                      本省 {{ 当前省份.首单率.toFixed(1) }}% · 范围
                      {{ (总览?.汇总.首单率 || 0).toFixed(1) }}%
                    </p>
                  </div>
                  <div class="贡献项">
                    <span>待审批占比</span><b>{{ 百分比(当前省份.待审批, 当前省份.渠道总数) }}</b>
                    <p>共 {{ 当前省份.待审批 }} 项待审批任务</p>
                  </div>
                </div>
              </section>
            </div>

            <div class="弹窗双列">
              <section class="弹窗卡">
                <header class="弹窗卡头">
                  <div>
                    <h3>渠道结构状态</h3>
                    <p>当前省份渠道构成</p>
                  </div>
                  <span>共 {{ 当前省份.渠道总数 }} 家</span>
                </header>
                <div class="状态总轨">
                  <i
                    v-for="(状态, 序号) in 当前省份状态分段"
                    :key="状态.名称"
                    :class="`状态色${序号 + 1}`"
                    :style="{ width: `${状态.宽度}%` }"
                  ></i>
                </div>
                <div class="状态图例">
                  <span v-for="(状态, 序号) in 当前省份状态分段" :key="状态.名称"
                    ><i :class="`状态色${序号 + 1}`"></i>{{ 状态.名称 }}
                    <b>{{ 状态.数量 }} 家</b></span
                  >
                </div>
              </section>

              <section class="弹窗卡">
                <header class="弹窗卡头">
                  <div>
                    <h3>经营判断与下一步</h3>
                    <p>基于当前真实数据自动生成</p>
                  </div>
                  <span>经营动作</span>
                </header>
                <div class="判断列表">
                  <div
                    v-for="(判断, 序号) in 当前省份判断"
                    :key="`${判断.标题}-${序号}`"
                    class="判断项"
                    :class="判断.级别"
                  >
                    <span>{{ String(序号 + 1).padStart(2, "0") }}</span>
                    <div>
                      <strong>{{ 判断.标题 }}</strong>
                      <p>{{ 判断.描述 }}</p>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            <footer class="弹窗脚注">
              <span>数据仅展示当前账号权限范围内的渠道与经营数据，金额按元换算后展示。</span>
              <strong>联软 CRM · 合作伙伴经营总览</strong>
            </footer>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="大区弹窗打开 && 当前大区"
        class="大区详情弹窗"
        role="dialog"
        aria-modal="true"
        aria-labelledby="大区详情标题"
      >
        <button
          class="弹窗遮罩"
          type="button"
          aria-label="关闭大区经营明细"
          @click="关闭大区弹窗"
        ></button>
        <section class="弹窗主体 大区弹窗主体">
          <header class="弹窗头">
            <div class="弹窗口径">
              <span><i></i>大区经营明细</span>
              <em>{{ 超管 ? "全国权限" : "辖区权限" }}</em>
            </div>
            <h2 id="大区详情标题">{{ 当前大区.名称 }}</h2>
            <p>
              <span>{{ 当前大区.区域列表.length }} 个经营区域</span>
              <i>·</i>
              <span>渠道总量 {{ 当前大区.渠道总数 }} 家</span>
              <i>·</i>
              <span>数据截至 {{ 总览 ? 格式化日期(总览.数据截至) : "" }}</span>
            </p>
            <button class="弹窗关闭" type="button" aria-label="关闭" @click="关闭大区弹窗">
              ×
            </button>
          </header>

          <div class="弹窗内容">
            <section class="弹窗指标区 大区弹窗指标区">
              <article v-for="指标 in 大区弹窗指标" :key="指标.标签" class="弹窗指标">
                <span>{{ 指标.标签 }}</span>
                <strong>{{ 指标.数值 }}</strong
                ><em>{{ 指标.单位 }}</em>
                <p>{{ 指标.说明 }}</p>
              </article>
            </section>

            <section class="大区弹窗表卡">
              <header class="大区弹窗表头">
                <div>
                  <h3>下属经营区域</h3>
                  <p>六阶段达成、商机、订单与首单率明细</p>
                </div>
                <span>按{{ 当前区域指标.短名称 }}排序</span>
              </header>
              <div class="明细表滚动 大区弹窗表滚动">
                <table class="经营明细表 矩阵明细表 大区区域表">
                  <thead>
                    <tr>
                      <th class="名称列">经营区域</th>
                      <th class="数值列">渠道</th>
                      <th class="数值列">合作中</th>
                      <th
                        v-for="阶段 in 六段成长"
                        :key="阶段.代码"
                        class="阶段列"
                        :class="{ 选中阶段列: 是当前阶段(阶段.代码) }"
                      >
                        <span>{{ 阶段.名称 }}</span>
                        <small>达成数</small>
                      </th>
                      <th class="金额列">商机金额</th>
                      <th class="金额列">订单金额</th>
                      <th class="比率列">首单率</th>
                    </tr>
                  </thead>
                  <tbody v-if="区域表格.length">
                    <tr v-for="区域 in 区域表格" :key="区域.名称">
                      <td class="名称列">
                        <strong>{{ 区域.名称 }}</strong>
                        <small>{{ 区域.省份列表.length }} 个省级区域</small>
                      </td>
                      <td class="数值列">
                        <b>{{ 区域.渠道总数 }}</b>
                      </td>
                      <td class="数值列">{{ 区域.合作中渠道 }}</td>
                      <td
                        v-for="阶段 in 六段成长"
                        :key="阶段.代码"
                        class="阶段数值列"
                        :class="{ 选中阶段列: 是当前阶段(阶段.代码) }"
                      >
                        <strong>{{ 区域.阶段[阶段.代码] }}</strong>
                        <span class="阶段迷你轨道">
                          <i
                            :style="{
                              width: `${占比宽度(区域.阶段[阶段.代码], 区域.渠道总数)}%`,
                            }"
                          ></i>
                        </span>
                        <small>{{ 百分比(区域.阶段[阶段.代码], 区域.渠道总数) }}</small>
                      </td>
                      <td class="金额列">{{ 金额简写(区域.有效商机金额) }}</td>
                      <td class="金额列">{{ 金额简写(区域.确认订单金额) }}</td>
                      <td class="比率列">{{ 区域.首单率.toFixed(1) }}%</td>
                    </tr>
                  </tbody>
                  <tbody v-else>
                    <tr>
                      <td colspan="12" class="空表格">当前大区暂无经营区域数据。</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <footer class="弹窗脚注">
              <span>数据仅展示当前账号权限范围内的大区与经营区域数据。</span>
              <strong>联软 CRM · 合作伙伴经营总览</strong>
            </footer>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.区域经营总览页 {
  --总揽蓝: #1f5fae;
  --总揽深蓝: #102c4d;
  --总揽青: #1a8bbd;
  --总揽线: #d8e5f0;
  display: grid;
  width: 100%;
  min-width: 1080px;
  gap: 14px;
  padding: 0 2px 20px;
  color: #29445f;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
}

.总揽页头 {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 4px 2px 2px;
}
.页头标题 {
  min-width: 0;
}
.面包屑 {
  display: flex;
  align-items: center;
  gap: 7px;
  color: #91a6b8;
  font-size: 11px;
}
.面包屑 i {
  font-style: normal;
  color: #c1cfdb;
}
.面包屑 b {
  color: var(--总揽蓝);
  font-weight: 600;
}
.页头标题 h1 {
  margin: 5px 0 5px;
  color: var(--总揽深蓝);
  font-size: 28px;
  font-weight: 700;
  letter-spacing: 0.025em;
}
.页头副文 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  color: #7a92a6;
  font-size: 11px;
}
.页头副文 b {
  color: #315a7d;
  font-weight: 600;
}
.状态点 {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #20a77d;
  box-shadow: 0 0 0 4px rgba(32, 167, 125, 0.1);
}
.页头操作 {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.视角标签 {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid #d7e7f2;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.76);
  color: #2d587b;
  font-size: 10px;
  white-space: nowrap;
}
.视角标签 i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #1a8bbd;
  box-shadow: 0 0 0 3px rgba(26, 139, 189, 0.1);
}
.月份选择 {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 9px 0 12px;
  border: 1px solid #d7e4ef;
  border-radius: 8px;
  background: #fff;
  color: #6f879b;
  font-size: 10px;
  box-shadow: 0 4px 12px rgba(44, 87, 124, 0.04);
}
.月份选择 input {
  height: 26px;
  border: 0;
  background: transparent;
  color: #244d70;
  font: inherit;
  outline: none;
}
.刷新按钮,
.管理入口按钮 {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 34px;
  padding: 0 13px;
  border: 1px solid #cfe0ed;
  border-radius: 8px;
  background: #fff;
  color: #2d6594;
  cursor: pointer;
  font-size: 10px;
  font-weight: 600;
  text-decoration: none;
  box-shadow: 0 4px 12px rgba(44, 87, 124, 0.04);
}
.刷新按钮:hover,
.管理入口按钮:hover {
  border-color: #9fc5df;
  background: #f5fbff;
  color: #165b91;
}
.刷新按钮:disabled {
  cursor: wait;
  opacity: 0.62;
}
.刷新按钮 span {
  font-size: 15px;
  line-height: 1;
}
.旋转中 {
  animation: 旋转 0.9s linear infinite;
}
.管理入口按钮 {
  border-color: #1f65a8;
  background: linear-gradient(135deg, #246db0, #1c5c97);
  color: #fff;
}
.管理入口按钮:hover {
  background: linear-gradient(135deg, #2c7dc0, #2168a8);
  color: #fff;
}

.范围校验条 {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid #ead6a8;
  border-radius: 8px;
  background: #fffbf1;
  color: #7a652f;
  font-size: 10px;
}
.范围校验条 strong {
  padding: 2px 6px;
  border-radius: 4px;
  background: #f2dda6;
  color: #705314;
  font-size: 9px;
}
.范围校验条 em {
  margin-left: auto;
  color: #9d8550;
  font-style: normal;
}

.地图卡片 {
  position: relative;
  overflow: hidden;
  border: 1px solid #123d60;
  border-radius: 14px;
  background: #061729;
  box-shadow:
    0 18px 42px rgba(16, 45, 72, 0.18),
    0 0 0 1px rgba(0, 122, 255, 0.04);
}
.地图卡头 {
  position: relative;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 62px;
  padding: 0 16px;
  border-bottom: 1px solid #123c5d;
  background: linear-gradient(90deg, #071b30, #08243e 54%, #071a2d);
}
.地图标题 {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.地图标题图标 {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 1px solid rgba(55, 169, 231, 0.48);
  border-radius: 8px;
  background: linear-gradient(145deg, rgba(0, 122, 255, 0.28), rgba(10, 38, 65, 0.8));
  box-shadow: 0 0 18px rgba(0, 122, 255, 0.2);
  color: #7ee4ff;
  font-size: 16px;
}
.地图标题 strong {
  display: block;
  color: #eaf9ff;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.地图标题 p {
  margin: 2px 0 0;
  color: #75a0bd;
  font-size: 9px;
}
.指标切换组 {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid rgba(34, 121, 177, 0.44);
  border-radius: 8px;
  background: rgba(1, 13, 26, 0.6);
}
.指标切换组 button {
  height: 27px;
  padding: 0 11px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #7ea6c2;
  cursor: pointer;
  font: inherit;
  font-size: 10px;
  white-space: nowrap;
}
.指标切换组 button:hover {
  background: rgba(0, 122, 255, 0.12);
  color: #d9f7ff;
}
.指标切换组 button.active {
  background: linear-gradient(135deg, #007aff, #0aa8e8);
  box-shadow:
    0 4px 14px rgba(0, 122, 255, 0.28),
    inset 0 0 0 1px rgba(147, 231, 255, 0.32);
  color: #fff;
  font-weight: 700;
}
.阶段指标条 {
  position: relative;
  z-index: 8;
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  padding: 0 16px;
  border-bottom: 1px solid #103550;
  background: #061a2d;
}
.阶段指标标题 {
  margin-right: 5px;
  color: #638ca8;
  font-size: 9px;
}
.阶段指标条 button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: #7da0b9;
  cursor: pointer;
  font: inherit;
  font-size: 9px;
}
.阶段指标条 button b {
  color: #547d9a;
  font-size: 8px;
  font-weight: 500;
}
.阶段指标条 button:hover {
  background: rgba(0, 122, 255, 0.12);
  color: #d6f6ff;
}
.阶段指标条 button.active {
  border-color: rgba(46, 164, 225, 0.64);
  background: rgba(0, 122, 255, 0.16);
  box-shadow: 0 0 12px rgba(0, 122, 255, 0.1);
  color: #8cecff;
  font-weight: 700;
}
.阶段指标条 button.active b {
  color: #4dcfff;
}
.当前指标说明 {
  margin-left: auto;
  color: #5b829e;
  font-size: 9px;
}

.地图工作台 {
  display: grid;
  grid-template-columns: 238px minmax(0, 1fr) 268px;
  gap: 12px;
  height: clamp(520px, calc(100vh - 474px), 700px);
  min-height: 520px;
  padding: 12px;
  background:
    radial-gradient(circle at 50% 46%, rgba(0, 122, 255, 0.1), transparent 42%),
    linear-gradient(180deg, #05182a, #030e1b);
}
.地图侧栏 {
  display: flex;
  overflow-x: hidden;
  overflow-y: auto;
  min-width: 0;
  flex-direction: column;
  padding: 14px;
  border: 1px solid rgba(33, 122, 180, 0.38);
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(9, 40, 67, 0.93), rgba(4, 24, 42, 0.96)), #071d33;
  box-shadow:
    inset 0 1px 0 rgba(123, 211, 255, 0.06),
    0 12px 28px rgba(0, 8, 18, 0.24);
  scrollbar-color: rgba(62, 150, 202, 0.45) transparent;
  scrollbar-width: thin;
}
.侧栏标题 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: #789fba;
  font-size: 9px;
}
.侧栏标题 em {
  padding: 2px 6px;
  border: 1px solid rgba(45, 145, 202, 0.34);
  border-radius: 999px;
  background: rgba(0, 122, 255, 0.09);
  color: #6ccce9;
  font-style: normal;
}
.地图舞台 {
  position: relative;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  border: 1px solid rgba(25, 101, 153, 0.5);
  border-radius: 12px;
  background: #041426;
  box-shadow:
    inset 0 0 60px rgba(0, 122, 255, 0.08),
    0 0 0 1px rgba(0, 122, 255, 0.04);
}
.地图舞台 :deep(.金属地图容器) {
  height: 100%;
  min-height: 0;
  border-radius: inherit;
}
.地图骨架 {
  display: grid;
  height: 100%;
  min-height: 0;
  place-content: center;
  gap: 8px;
  color: #7197b2;
  text-align: center;
}
.地图骨架 span {
  width: 42px;
  height: 42px;
  margin: 0 auto;
  border: 2px solid rgba(51, 141, 194, 0.3);
  border-top-color: #20b8ff;
  border-radius: 50%;
  animation: 旋转 0.9s linear infinite;
}
.地图骨架 strong {
  color: #c6ecff;
  font-size: 13px;
}
.地图骨架 p {
  margin: 0;
  color: #678da7;
  font-size: 10px;
}
.范围名称 {
  display: block;
  margin-top: 10px;
  color: #f0fbff;
  font-size: 19px;
  letter-spacing: 0.02em;
}
.地图范围栏 > p {
  margin: 3px 0 12px;
  color: #7199b4;
  font-size: 9px;
}
.范围小指标 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
}
.范围小指标 > div {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: baseline;
  gap: 2px;
  padding: 8px;
  border: 1px solid rgba(45, 132, 185, 0.3);
  border-radius: 6px;
  background: rgba(3, 27, 47, 0.74);
}
.范围小指标 span {
  color: #7297af;
  font-size: 8px;
}
.范围小指标 b {
  color: #d8f8ff;
  font-size: 15px;
}
.范围小指标 small {
  color: #6389a3;
  font-size: 8px;
}
.范围结论 {
  margin-top: 10px;
  padding: 9px;
  border-left: 2px solid #0b9ee0;
  border-radius: 0 5px 5px 0;
  background: rgba(0, 122, 255, 0.08);
}
.范围结论 span {
  color: #57c9ef;
  font-size: 8px;
}
.范围结论 p {
  margin: 2px 0 0;
  color: #91b6ce;
  font-size: 9px;
  line-height: 1.55;
}
.范围阶段 {
  margin-top: auto;
  padding-top: 14px;
}
.范围阶段头 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
  color: #79a4bf;
  font-size: 8px;
}
.范围阶段头 em {
  color: #547b94;
  font-style: normal;
}
.范围阶段行 {
  display: grid;
  grid-template-columns: 58px 24px minmax(0, 1fr);
  align-items: center;
  gap: 7px;
  min-height: 29px;
  border-top: 1px solid rgba(34, 101, 143, 0.22);
  color: #8eb0c5;
  font-size: 9px;
}
.范围阶段行 b {
  color: #dff9ff;
  font-size: 10px;
  font-weight: 600;
  text-align: right;
}
.范围阶段行 i {
  display: block;
  height: 3px;
  overflow: hidden;
  border-radius: 99px;
  background: rgba(43, 108, 149, 0.3);
}
.范围阶段行 i em {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #007aff, #4ddcff);
  box-shadow: 0 0 8px rgba(0, 172, 255, 0.45);
}
.排行行 {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  margin-top: 6px;
  padding: 5px 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  text-align: left;
}
.排行行:hover {
  background: rgba(0, 122, 255, 0.1);
}
.排行行.active {
  background: rgba(0, 122, 255, 0.14);
  box-shadow: inset 2px 0 0 #0baff0;
}
.排行序号 {
  width: 17px;
  color: #527994;
  font-size: 8px;
  font-weight: 500;
}
.排行主体 {
  flex: 1;
  min-width: 0;
}
.排行名称 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.排行名称 strong {
  color: #b9dcef;
  font-size: 10px;
  font-weight: 600;
}
.排行名称 em {
  color: #65cbeb;
  font-size: 9px;
  font-style: normal;
}
.排行轨道 {
  display: block;
  height: 4px;
  margin-top: 4px;
  overflow: hidden;
  border-radius: 99px;
  background: rgba(38, 104, 143, 0.3);
}
.排行轨道 i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #007aff, #3fd5ff);
  box-shadow: 0 0 8px rgba(0, 157, 255, 0.4);
}
.地图提醒 {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid rgba(36, 112, 159, 0.34);
}
.地图提醒头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: #789fba;
  font-size: 9px;
}
.地图提醒头 em {
  color: #54bce4;
  font-style: normal;
}
.地图提醒项 {
  display: flex;
  gap: 7px;
  margin-top: 8px;
  padding: 8px;
  border: 1px solid rgba(44, 121, 166, 0.28);
  border-radius: 6px;
  background: rgba(3, 24, 42, 0.66);
}
.地图提醒项 > i {
  width: 3px;
  flex: none;
  border-radius: 99px;
  background: #2fbbea;
}
.地图提醒项.high > i {
  background: #f2ad42;
}
.地图提醒项 strong {
  display: block;
  overflow: hidden;
  color: #c3e5f5;
  font-size: 9px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.地图提醒项 p {
  display: -webkit-box;
  overflow: hidden;
  margin: 3px 0 0;
  color: #7194ac;
  font-size: 8px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
}
.地图提醒空 {
  margin: 8px 0 0;
  color: #668ca5;
  font-size: 8px;
}
.省份速览 {
  margin-top: 14px;
  padding-top: 13px;
  border-top: 1px solid rgba(36, 112, 159, 0.34);
}
.省份速览头 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.省份速览头 > div > span {
  display: block;
  color: #7099b3;
  font-size: 8px;
}
.省份速览头 strong {
  display: block;
  margin-top: 1px;
  color: #e8fbff;
  font-size: 21px;
}
.省份速览头 button {
  padding: 5px 8px;
  border: 1px solid rgba(52, 160, 218, 0.48);
  border-radius: 5px;
  background: rgba(0, 122, 255, 0.12);
  color: #82e6ff;
  cursor: pointer;
  font: inherit;
  font-size: 8px;
}
.省份速览头 button:hover {
  border-color: rgba(90, 206, 255, 0.72);
  background: rgba(0, 122, 255, 0.22);
}
.省份速览 > p {
  overflow: hidden;
  margin: 2px 0 9px;
  color: #6f94ae;
  font-size: 8px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.省份速览指标 {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}
.省份速览指标 > div {
  display: grid;
  grid-template-columns: auto auto;
  align-items: baseline;
  padding: 5px 6px;
  border: 1px solid rgba(39, 113, 156, 0.28);
  border-radius: 5px;
  background: rgba(3, 25, 43, 0.72);
}
.省份速览指标 span {
  grid-column: 1 / -1;
  color: #6e93ac;
  font-size: 8px;
}
.省份速览指标 b {
  color: #d4f4ff;
  font-size: 13px;
}
.省份速览指标 em {
  color: #6289a2;
  font-size: 7px;
  font-style: normal;
}
.地图空态 {
  position: absolute;
  inset: 50% auto auto 50%;
  z-index: 12;
  display: grid;
  gap: 4px;
  min-width: 230px;
  padding: 15px 18px;
  border: 1px solid rgba(54, 152, 210, 0.5);
  border-radius: 9px;
  background: rgba(3, 24, 42, 0.92);
  box-shadow: 0 16px 34px rgba(0, 5, 12, 0.38);
  text-align: center;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.地图空态 strong {
  color: #c7eeff;
  font-size: 12px;
}
.地图空态 span {
  color: #7297b0;
  font-size: 9px;
}

.经营分析区,
.辅助分析区 {
  display: grid;
  gap: 12px;
}
.辅助分析区 {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: stretch;
}
.分析卡 {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid #d4e2ec;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 8px 20px rgba(36, 77, 111, 0.05);
}
.经营明细卡,
.区域排行卡,
.提醒卡 {
  display: flex;
  flex-direction: column;
}
.大区表滚动 {
  max-height: 286px;
}
.大区矩阵表 {
  min-width: 1080px;
}
.大区矩阵表 .大区名称列 {
  width: 184px;
  text-align: left;
}
.大区矩阵表 .数值列 {
  width: 76px;
}
.大区矩阵表 .阶段列,
.大区矩阵表 .阶段数值列 {
  width: 91px;
}
.大区矩阵表 .金额列 {
  width: 112px;
}
.大区矩阵表 .比率列 {
  width: 88px;
}
.大区行 {
  cursor: pointer;
  outline: none;
}
.大区行 td {
  transition:
    background 0.16s ease,
    box-shadow 0.16s ease;
}
.大区行:hover td {
  background: #f5fbff;
}
.大区行:focus-visible td {
  background: #eef8fe;
}
.大区行.选中大区行 td {
  background: #eaf7ff;
  box-shadow:
    inset 0 1px 0 rgba(31, 122, 177, 0.12),
    inset 0 -1px 0 rgba(31, 122, 177, 0.12);
}
.大区行.选中大区行 td:first-child {
  box-shadow:
    inset 3px 0 0 #2184bf,
    inset 0 1px 0 rgba(31, 122, 177, 0.12),
    inset 0 -1px 0 rgba(31, 122, 177, 0.12);
}
.大区矩阵表 .大区名称列 strong {
  display: block;
  color: #174f78;
  font-size: 12px;
}
.大区矩阵表 .大区名称列 small {
  display: block;
  margin-top: 2px;
  color: #8ea4b4;
  font-size: 8px;
}
.分析卡头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 13px 9px;
  border-bottom: 1px solid #edf2f6;
}
.分析卡头 h2 {
  margin: 0;
  color: #183c5d;
  font-size: 12px;
  font-weight: 700;
}
.分析卡头 p {
  margin: 2px 0 0;
  color: #8aa0b2;
  font-size: 8px;
}
.经营明细卡头 {
  align-items: flex-start;
  padding: 15px 16px 12px;
}
.卡头眉题 {
  display: block;
  color: #5d85a1;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.经营明细卡头 h2 {
  margin-top: 4px;
  font-size: 15px;
}
.经营明细卡头 p {
  max-width: 780px;
  margin-top: 4px;
  font-size: 10px;
  line-height: 1.5;
}
.卡头统计 {
  display: flex;
  flex: 0 0 auto;
  gap: 8px;
}
.卡头统计 > span {
  display: grid;
  grid-template-columns: auto auto auto;
  align-items: baseline;
  gap: 3px;
  min-width: 104px;
  padding: 8px 10px;
  border: 1px solid #e0edf5;
  border-radius: 7px;
  background: #f8fcff;
}
.卡头统计 small {
  grid-column: 1 / -1;
  color: #829bad;
  font-size: 8px;
}
.卡头统计 b {
  color: #164f78;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}
.卡头统计 em {
  color: #7b95a8;
  font-size: 9px;
  font-style: normal;
}
.卡片徽标 {
  align-self: flex-start;
  padding: 4px 8px;
  border: 1px solid #d5e6f2;
  border-radius: 4px;
  background: #f6fbff;
  color: #39759c;
  font-size: 9px;
  white-space: nowrap;
}
.阶段序号 {
  display: inline-grid;
  width: 22px;
  height: 22px;
  place-items: center;
  border-radius: 5px;
  background: #edf6fc;
  color: #688aa2;
  font-size: 8px;
  font-weight: 600;
}
.阶段轨道 {
  display: block;
  height: 6px;
  overflow: hidden;
  border-radius: 99px;
  background: #edf3f7;
}
.阶段轨道 i {
  display: block;
  height: 100%;
  min-width: 1px;
  border-radius: inherit;
  background: linear-gradient(90deg, #2fa8cf, #246db1);
}

.明细表滚动 {
  overflow: auto;
  scrollbar-gutter: stable;
}
.明细表滚动::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
.明细表滚动::-webkit-scrollbar-track {
  background: #f5f9fc;
}
.明细表滚动::-webkit-scrollbar-thumb {
  border: 2px solid #f5f9fc;
  border-radius: 99px;
  background: #b8d2e2;
}
.省份表滚动 {
  max-height: 470px;
}
.经营明细表 {
  width: 100%;
  min-width: 1120px;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 10px;
  table-layout: fixed;
  white-space: nowrap;
}
.经营明细表 th {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 38px;
  padding: 9px 8px;
  border-bottom: 1px solid #e4edf4;
  background: #f6fafd;
  color: #8299ab;
  font-size: 9px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.经营明细表 td {
  height: 43px;
  padding: 7px 8px;
  border-bottom: 1px solid #eff4f7;
  color: #55758c;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  transition: background 0.16s ease;
}
.经营明细表 tbody tr:hover td {
  background: #f7fbfe;
}
.经营明细表 tbody tr:focus {
  outline: none;
}
.经营明细表 tbody tr:focus td {
  background: #eef8fe;
}
.经营明细表 th.名称列,
.经营明细表 td.名称列,
.经营明细表 th.阶段名称列,
.经营明细表 td.阶段名称列,
.经营明细表 th.阶段说明列,
.经营明细表 td.阶段说明列 {
  text-align: left;
}
.经营明细表 .名称列 {
  width: 188px;
}
.经营明细表 .数值列 {
  width: 84px;
}
.经营明细表 .阶段列,
.经营明细表 .阶段数值列 {
  width: 98px;
}
.经营明细表 .金额列 {
  width: 118px;
}
.经营明细表 .比率列 {
  width: 96px;
}
.经营明细表 .名称列 strong {
  display: block;
  color: #234e71;
  font-size: 11px;
}
.经营明细表 .名称列 small {
  display: block;
  max-width: 174px;
  overflow: hidden;
  margin-top: 2px;
  color: #93a6b5;
  font-size: 8px;
  text-overflow: ellipsis;
}
.经营明细表 .数值列 b {
  margin-right: 3px;
  color: #234e71;
  font-size: 11px;
}
.经营明细表 .数值列 small {
  color: #91a5b5;
  font-size: 8px;
}
.阶段名称列 {
  width: 180px;
}
.阶段名称列 strong {
  margin-left: 8px;
  color: #234e71;
  font-size: 11px;
  vertical-align: middle;
}
.阶段说明列 {
  width: auto;
  color: #6f8799;
  font-size: 9px;
  line-height: 1.5;
  white-space: normal;
}
.成长明细表 .阶段名称列 {
  width: 180px;
}
.成长明细表 .数值列 {
  width: 130px;
}
.成长明细表 .比率列 {
  width: 125px;
}
.成长明细表 .流失列 {
  width: 145px;
}
.成长明细表 .进度列 {
  width: 270px;
}
.经营明细表 .比率列 {
  color: #456c88;
}
.经营明细表 .流失列 b {
  color: #627f93;
}
.经营明细表 .流失列.存在流失 b {
  color: #b06a4d;
}
.经营明细表 .流失列 small {
  margin-left: 2px;
  color: #9aaab5;
  font-size: 8px;
}
.明细轨道 {
  display: block;
  height: 7px;
  overflow: hidden;
  border-radius: 99px;
  background: #edf3f7;
}
.明细轨道 i {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
  background: linear-gradient(90deg, #63c0df, #266fb0);
}
.阶段列 span {
  display: block;
  color: #55768e;
  font-size: 9px;
  line-height: 1.3;
}
.阶段列 small {
  display: block;
  margin-top: 2px;
  color: #9aadb9;
  font-size: 8px;
  font-weight: 400;
}
.阶段数值列 strong {
  display: block;
  color: #285878;
  font-size: 11px;
  line-height: 1.2;
}
.阶段数值列 small {
  display: block;
  margin-top: 3px;
  color: #93a7b5;
  font-size: 8px;
}
.阶段迷你轨道 {
  display: block;
  width: 38px;
  height: 3px;
  overflow: hidden;
  margin: 3px 0 0 auto;
  border-radius: 99px;
  background: #edf3f7;
}
.阶段迷你轨道 i {
  display: block;
  height: 100%;
  min-width: 1px;
  border-radius: inherit;
  background: linear-gradient(90deg, #70c8e3, #2d74b0);
}
.经营明细表 .选中阶段列 {
  background: #edf8ff;
}
.经营明细表 th.选中阶段列 {
  box-shadow: inset 0 2px 0 #2a83bd;
  color: #24648e;
}
.经营明细表 tbody tr:hover td.选中阶段列 {
  background: #e6f5ff;
}
.经营明细注脚 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 10px 16px;
  border-top: 1px solid #edf2f6;
  background: #fbfdff;
  color: #718b9e;
  font-size: 9px;
  line-height: 1.55;
}
.经营明细注脚 b {
  color: #8d6a2e;
}
.经营明细注脚 em {
  flex: 0 0 auto;
  color: #93a6b5;
  font-style: normal;
}
.空表格 {
  height: 84px !important;
  color: #91a4b3 !important;
  text-align: center !important;
}
.区域排行卡 {
  display: flex;
  flex-direction: column;
}
.区域排行列表 {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}
.区域排行行 {
  position: relative;
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  width: 100%;
  padding: 7px 13px 8px;
  border: 0;
  border-bottom: 1px solid #f0f4f7;
  background: #fff;
  color: inherit;
  font: inherit;
  text-align: left;
}
.区域序号 {
  color: #9aacba;
  font-size: 8px;
}
.区域信息 {
  min-width: 0;
}
.区域信息 strong {
  display: block;
  overflow: hidden;
  color: #345a76;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.区域信息 small {
  display: block;
  color: #9aacb9;
  font-size: 7px;
}
.区域排行行 > b {
  color: #24648f;
  font-size: 9px;
  font-weight: 600;
}
.区域轨道 {
  position: absolute;
  right: 13px;
  bottom: 3px;
  left: 39px;
  height: 2px;
  overflow: hidden;
  border-radius: 99px;
  background: #edf3f7;
}
.区域轨道 i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #71c6e2, #2e76b1);
}
.提醒列表 {
  display: grid;
  gap: 0;
  max-height: 205px;
  overflow: auto;
}
.提醒项 {
  display: flex;
  gap: 7px;
  padding: 9px 12px;
  border-bottom: 1px solid #f0f4f7;
}
.提醒序号 {
  display: grid;
  width: 19px;
  height: 19px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 4px;
  background: #edf5fa;
  color: #6b8ba2;
  font-size: 8px;
}
.提醒项.high .提醒序号 {
  background: #fff0f1;
  color: #c45e68;
}
.提醒项.medium .提醒序号 {
  background: #fff8e8;
  color: #b0812f;
}
.提醒项 strong {
  display: block;
  color: #375c77;
  font-size: 9px;
}
.提醒项 p {
  margin: 2px 0 0;
  color: #8a9eae;
  font-size: 8px;
  line-height: 1.45;
}
.空提示 {
  margin: 0;
  padding: 16px 13px;
  color: #8ba0b0;
  font-size: 9px;
}
.管理入口区 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 13px 15px;
  border: 1px solid #d5e3ed;
  border-radius: 10px;
  background: linear-gradient(90deg, #fbfdff, #f4faff);
}
.管理入口区 strong {
  color: #2d5676;
  font-size: 10px;
}
.管理入口区 p {
  margin: 2px 0 0;
  color: #8ba0b0;
  font-size: 9px;
}
.管理入口链接 {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.管理入口链接 a {
  padding: 6px 10px;
  border: 1px solid #cfe2ef;
  border-radius: 6px;
  background: #fff;
  color: #256b9b;
  font-size: 9px;
  font-weight: 600;
  text-decoration: none;
}
.管理入口链接 a:hover {
  border-color: #91c2df;
  background: #f1faff;
}
.数据口径 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 1px 3px;
  color: #93a7b6;
  font-size: 8px;
  line-height: 1.55;
}
.数据口径 p {
  max-width: 1050px;
  margin: 0;
  text-align: right;
}

.省份详情弹窗,
.大区详情弹窗 {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: grid;
  place-items: center;
  padding: 24px;
}
.大区详情弹窗 {
  z-index: 3001;
}
.弹窗遮罩 {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
  background: rgba(16, 38, 61, 0.58);
  cursor: default;
  backdrop-filter: blur(4px);
}
.弹窗主体 {
  position: relative;
  z-index: 1;
  width: min(1280px, 96vw);
  max-height: 94vh;
  overflow: auto;
  border: 1px solid rgba(192, 220, 238, 0.92);
  border-radius: 13px;
  background: #f7fbfe;
  box-shadow: 0 28px 80px rgba(8, 30, 53, 0.32);
}
.弹窗头 {
  position: relative;
  padding: 22px 30px 20px;
  overflow: hidden;
  background: linear-gradient(115deg, #102e4e, #173f64 55%, #1d5075);
  color: #fff;
}
.弹窗头::before {
  position: absolute;
  top: -80px;
  right: 70px;
  width: 330px;
  height: 220px;
  border: 1px solid rgba(122, 205, 241, 0.13);
  border-radius: 50%;
  transform: rotate(-13deg);
  content: "";
}
.弹窗头::after {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 38%;
  height: 1px;
  background: linear-gradient(90deg, transparent, #67c7ed);
  content: "";
}
.弹窗口径 {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #a8cbe1;
  font-size: 12px;
}
.弹窗口径 span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.弹窗口径 i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #58d7e8;
  box-shadow: 0 0 0 4px rgba(88, 215, 232, 0.1);
}
.弹窗口径 em {
  padding: 2px 6px;
  border: 1px solid rgba(138, 205, 234, 0.36);
  border-radius: 3px;
  background: rgba(122, 193, 224, 0.13);
  color: #d4f0fc;
  font-style: normal;
}
.弹窗头 h2 {
  margin: 9px 0 5px;
  color: #f2fbff;
  font-size: 31px;
  font-weight: 650;
  letter-spacing: 0.08em;
}
.弹窗头 p {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: #9fc1d7;
  font-size: 12px;
}
.弹窗头 p i {
  color: #5f95b3;
  font-style: normal;
}
.弹窗关闭 {
  position: absolute;
  top: 20px;
  right: 22px;
  z-index: 2;
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid rgba(196, 230, 247, 0.35);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  color: #d9f1fd;
  cursor: pointer;
  font-size: 23px;
  line-height: 1;
}
.弹窗关闭:hover {
  background: rgba(255, 255, 255, 0.16);
}
.弹窗内容 {
  padding: 20px 22px 18px;
}
.大区弹窗主体 {
  width: min(1420px, 97vw);
}
.弹窗指标区 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}
.弹窗指标 {
  min-height: 94px;
  padding: 14px 15px 11px;
  border: 1px solid #dbe8f1;
  border-radius: 7px;
  background: #fff;
  box-shadow: 0 4px 12px rgba(33, 71, 104, 0.04);
}
.弹窗指标 > span {
  color: #8097a9;
  font-size: 12px;
}
.弹窗指标 strong {
  margin-left: 5px;
  color: #173c5e;
  font-size: 29px;
}
.弹窗指标 em {
  margin-left: 3px;
  color: #7891a4;
  font-size: 12px;
  font-style: normal;
}
.弹窗指标 p {
  margin: 4px 0 0;
  color: #93a5b4;
  font-size: 11px;
}
.大区弹窗指标区 {
  margin-bottom: 14px;
}
.大区弹窗表卡 {
  overflow: hidden;
  border: 1px solid #dbe7ef;
  border-radius: 7px;
  background: #fff;
}
.大区弹窗表头 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 15px 18px 13px;
  border-bottom: 1px solid #e5eef4;
  background: linear-gradient(90deg, #f7fbfe, #fff);
}
.大区弹窗表头 h3 {
  margin: 0;
  color: #274c6a;
  font-size: 16px;
}
.大区弹窗表头 p {
  margin: 4px 0 0;
  color: #8ba0af;
  font-size: 11px;
}
.大区弹窗表头 > span {
  color: #829aac;
  font-size: 10px;
  white-space: nowrap;
}
.大区弹窗表滚动 {
  max-height: 52vh;
}
.大区弹窗表滚动 .经营明细表 {
  min-width: 1200px;
  font-size: 11px;
}
.大区弹窗表滚动 .经营明细表 th {
  height: 42px;
  padding: 10px 9px;
  font-size: 10px;
}
.大区弹窗表滚动 .经营明细表 td {
  height: 50px;
  padding: 8px 9px;
  font-size: 11px;
}
.大区弹窗表滚动 .经营明细表 .名称列 strong {
  font-size: 12px;
}
.大区弹窗表滚动 .经营明细表 .名称列 small,
.大区弹窗表滚动 .经营明细表 .数值列 small,
.大区弹窗表滚动 .经营明细表 .阶段数值列 small {
  font-size: 9px;
}
.大区弹窗表滚动 .阶段数值列 strong {
  font-size: 12px;
}
.弹窗双列 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 12px;
}
.弹窗卡 {
  min-width: 0;
  padding: 16px 18px;
  border: 1px solid #dbe7ef;
  border-radius: 7px;
  background: #fff;
}
.弹窗卡头 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}
.弹窗卡头 h3 {
  margin: 0;
  color: #274c6a;
  font-size: 15px;
}
.弹窗卡头 p {
  margin: 4px 0 0;
  color: #95a7b4;
  font-size: 11px;
}
.弹窗卡头 > span {
  color: #829aac;
  font-size: 10px;
  white-space: nowrap;
}
.弹窗阶段列表 {
  display: grid;
  gap: 11px;
}
.弹窗阶段 {
  display: grid;
  grid-template-columns: 24px 76px 1fr auto;
  align-items: center;
  gap: 9px;
}
.弹窗阶段 strong {
  color: #617b8f;
  font-size: 12px;
  font-weight: 500;
}
.弹窗阶段 b {
  color: #55758c;
  font-size: 11px;
  font-weight: 500;
}
.贡献列表 {
  display: grid;
  gap: 15px;
}
.贡献项 {
  position: relative;
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 5px;
  padding-bottom: 5px;
}
.贡献项 > span {
  color: #758fa3;
  font-size: 12px;
}
.贡献项 > b {
  color: #24618d;
  font-size: 13px;
}
.贡献项 > p {
  grid-column: 1 / -1;
  margin: 4px 0 0;
  color: #96a7b3;
  font-size: 10px;
}
.贡献项 > i {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 3px;
  overflow: hidden;
  border-radius: 99px;
  background: #edf3f7;
}
.贡献项 > i em {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #63bfe0, #2c6cab);
}
.状态总轨 {
  display: flex;
  width: 100%;
  height: 28px;
  overflow: hidden;
  gap: 2px;
  border-radius: 4px;
  background: #f2f6f9;
}
.状态总轨 i {
  display: block;
  height: 100%;
}
.状态图例 {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
  color: #7891a5;
  font-size: 11px;
}
.状态图例 span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.状态图例 i {
  width: 6px;
  height: 6px;
  border-radius: 2px;
}
.状态图例 b {
  color: #496b84;
  font-weight: 600;
}
.状态色1 {
  background: #347ec5;
}
.状态色2 {
  background: #e3a33e;
}
.状态色3 {
  background: #d3636d;
}
.状态色4 {
  background: #a0b1be;
}
.判断列表 {
  display: grid;
  gap: 9px;
}
.判断项 {
  display: flex;
  gap: 10px;
  padding: 10px 11px;
  border: 1px solid #edf2f5;
  border-radius: 5px;
  background: #fbfdfe;
}
.判断项 > span {
  display: grid;
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 4px;
  background: #eef5fa;
  color: #6f8ca0;
  font-size: 10px;
}
.判断项.high > span {
  background: #fff0f1;
  color: #c05d67;
}
.判断项.medium > span {
  background: #fff7e6;
  color: #ae802d;
}
.判断项 strong {
  display: block;
  color: #48677f;
  font-size: 12px;
}
.判断项 p {
  margin: 3px 0 0;
  color: #8ea1af;
  font-size: 11px;
  line-height: 1.6;
}
.弹窗脚注 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 13px 2px 0;
  color: #95a8b6;
  font-size: 10px;
}
.弹窗脚注 strong {
  color: #8ba1b1;
  font-weight: 500;
}
.页面状态卡 {
  display: grid;
  min-height: 430px;
  place-content: center;
  gap: 7px;
  border: 1px solid #d7e4ee;
  border-radius: 12px;
  background: #fff;
  text-align: center;
}
.状态图标 {
  display: grid;
  width: 38px;
  height: 38px;
  margin: 0 auto;
  place-items: center;
  border-radius: 50%;
  background: #eef6fc;
  color: #3c7ba7;
  font-size: 20px;
  font-weight: 700;
}
.页面状态卡 h2 {
  margin: 3px 0 0;
  color: #2b5575;
  font-size: 15px;
}
.页面状态卡 p {
  max-width: 480px;
  margin: 0;
  color: #849aab;
  font-size: 10px;
}
.页面状态卡 button {
  justify-self: center;
  height: 30px;
  margin-top: 8px;
  padding: 0 13px;
  border: 1px solid #b8d5e7;
  border-radius: 6px;
  background: #f8fcff;
  color: #236b9b;
  cursor: pointer;
}

@keyframes 旋转 {
  to {
    transform: rotate(360deg);
  }
}
@media (max-width: 1480px) {
  .区域经营总览页 {
    min-width: 980px;
  }
  .地图工作台 {
    grid-template-columns: 218px minmax(0, 1fr) 244px;
    height: clamp(500px, calc(100vh - 468px), 650px);
    min-height: 500px;
    gap: 10px;
    padding: 10px;
  }
  .地图舞台,
  .地图舞台 :deep(.金属地图容器) {
    height: 100%;
    min-height: 0;
  }
  .地图骨架 {
    min-height: 0;
  }
  .省份表滚动 {
    max-height: 430px;
  }
}

@media (max-width: 1180px) {
  .区域经营总览页 {
    min-width: 0;
  }
  .总揽页头 {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }
  .页头操作 {
    justify-content: flex-start;
  }
  .地图卡头 {
    align-items: flex-start;
    flex-direction: column;
    gap: 9px;
    padding: 12px 14px;
  }
  .地图工作台 {
    grid-template-columns: 1fr;
    height: auto;
    min-height: 0;
  }
  .地图舞台,
  .地图舞台 :deep(.金属地图容器) {
    grid-row: 1;
    height: 550px;
    min-height: 550px;
  }
  .地图骨架 {
    min-height: 550px;
  }
  .地图范围栏 {
    grid-row: 2;
  }
  .地图排行栏 {
    grid-row: 3;
  }
  .辅助分析区 {
    grid-template-columns: 1fr;
  }
  .经营明细卡头 {
    align-items: flex-start;
    flex-direction: column;
    gap: 11px;
  }
  .卡头统计 {
    width: 100%;
  }
  .卡头统计 > span {
    flex: 1;
  }
  .数据口径 {
    flex-direction: column;
    gap: 4px;
  }
  .数据口径 p {
    text-align: left;
  }
  .弹窗指标区 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .弹窗双列 {
    grid-template-columns: 1fr;
  }
}

@media (max-height: 1000px) {
  .地图提醒 {
    display: none;
  }
  .省份速览 {
    margin-top: auto;
  }
}

@media (max-width: 760px) {
  .区域经营总览页 {
    gap: 10px;
  }
  .页头标题 h1 {
    font-size: 22px;
  }
  .页头操作 {
    width: 100%;
  }
  .视角标签 {
    width: 100%;
    justify-content: center;
  }
  .月份选择 {
    flex: 1;
  }
  .地图卡头 {
    gap: 8px;
  }
  .指标切换组 {
    width: 100%;
    overflow: auto;
  }
  .指标切换组 button {
    flex: 1;
  }
  .阶段指标条 {
    overflow: auto;
    padding-bottom: 5px;
  }
  .当前指标说明 {
    display: none;
  }
  .地图舞台,
  .地图舞台 :deep(.金属地图容器) {
    min-height: 510px;
  }
  .地图骨架 {
    min-height: 510px;
  }
  .地图范围栏,
  .地图排行栏 {
    display: none;
  }
  .经营明细卡头 {
    padding: 13px 14px 11px;
  }
  .卡头统计 > span {
    min-width: 0;
  }
  .经营明细注脚 {
    align-items: flex-start;
    flex-direction: column;
    gap: 5px;
  }
  .管理入口区 {
    align-items: flex-start;
    flex-direction: column;
  }
  .弹窗遮罩 {
    background: rgba(16, 38, 61, 0.72);
  }
  .省份详情弹窗,
  .大区详情弹窗 {
    padding: 8px;
  }
  .弹窗主体 {
    width: 100%;
    max-height: 96vh;
  }
  .弹窗内容 {
    padding: 8px;
  }
  .弹窗指标区 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .弹窗头 {
    padding: 15px 16px 13px;
  }
  .弹窗头 h2 {
    font-size: 22px;
  }
  .大区弹窗表头 {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
    padding: 13px 14px 11px;
  }
  .弹窗关闭 {
    top: 11px;
    right: 11px;
  }
  .弹窗脚注 {
    align-items: flex-start;
    flex-direction: column;
    gap: 4px;
  }
}
</style>
