<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import {
  创建报价,
  type 友商参考价,
  type 报价试算结果,
  更新报价,
  查询阶段9全部,
  试算友商参考价,
  试算报价,
  type 阶段9记录,
} from "../../api/business-client.js";
import {
  type 业务类型代码,
  业务类型名称,
  记录业务类型,
} from "../../shared/business/business-type.js";
import { 取数, 文本, 日期文本 } from "../../shared/format/business-format.js";
import { 计算历史缺价序号 } from "../../shared/format/quote-history.js";
import { use外壳前缀 } from "../../shared/navigation/shell-prefix.js";
import { type 产品树大类, 查询产品树 } from "../product/product-catalog-client.js";
import {
  分组已选报价明细,
  type 报价目录功能,
  type 报价目录大类,
  type 报价目录模块,
  是维保报价产品,
  构建报价目录,
  筛选套餐功能目录,
  过滤报价目录,
} from "./quote-catalog-tree.js";
import {
  计算可调区域折扣上限,
  计算可调区域折扣上限金额,
  计算原价折扣,
  计算原价折扣目标金额,
  计算规则价调整系数,
  计算配置比例,
  限制调价目标金额,
} from "./quote-discount-display.js";

type 报价明细项 = 报价试算结果["items"][number];
type 报价类型代码 = "standard" | "channel_distribution";

interface 报价汇总分区 {
  编号: string;
  标题: string;
  说明: string;
  明细: 报价明细项[];
}

const 路由 = useRoute();
const 路由器 = useRouter();
const 外壳前缀 = use外壳前缀();
const 折扣两位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 100) / 100;
/** 渠道端复用管理端三栏结构，只在报价明细中隐藏单价、小计等内部价格字段。 */
const 是渠道报价端 = computed(() => 外壳前缀.value === "/partner");
const 提交中 = ref(false);
const 试算中 = ref(false);
const 友商参考计算中 = ref(false);
const 友商参考错误 = ref("");
const 友商参考结果 = ref<友商参考价 | null>(null);
let 友商参考请求序号 = 0;
const 商机列表 = ref<阶段9记录[]>([]);
const 产品列表 = ref<阶段9记录[]>([]);
const 产品树数据 = ref<产品树大类[]>([]);
const 试算结果 = ref<报价试算结果 | null>(null);
/** 内部管理角色专用：报价折扣调整。渠道端页面不渲染该面板。 */
const 调价模式 = ref<"none" | "ratio" | "primary" | "secondary">("none");
/** 页面折扣统一按区域覆盖价 100% 展示；无区域覆盖时自然退化为标准原价。 */
const 区域配置折扣 = ref(100);
const 调价原因 = ref("");
const 已存价格调整 = ref<报价试算结果["价格调整"] | null>(null);
/**
 * 报价模块按报价方式分开保存，避免切换方式或换套餐时把用户已勾选的内容冲掉（对齐旧 UI）：
 * - 套餐报价：入单模块完全来自套餐；
 * - 补充功能：套餐内模块 + 本清单里手动加选的模块；
 * - 自定义报价：入单模块完全来自本清单。
 */
const 补充功能选择 = ref<string[]>([]);
const 自定义选择 = ref<string[]>([]);
/** 自定义报价首次进入时用当前报价内容引导一次，之后以用户勾选为准。 */
const 自定义已引导 = ref(false);
const 选中硬件 = ref<Record<string, number>>({});
/** 逐项数量：用户手工调整过的模块数量，键为产品 id；未调整的模块沿用服务端口径（端点类=端点数，其余=1）。 */
const 选中数量 = ref<Record<string, number>>({});
const 选中套餐 = ref("");
const 搜索产品 = ref("");
const 展开套餐详情 = ref(true);
const 展开大类编号 = ref("");
const 显示硬件选择 = ref(false);

const 报价方式列表 = ["套餐报价", "补充功能", "自定义报价"] as const;
const 表单 = reactive({
  商机编号: "",
  端点数量: 120,
  报价方式: "套餐报价" as (typeof 报价方式列表)[number],
  报价有效期: 30,
  报价类型: "channel_distribution" as 报价类型代码,
});
const 编辑编号 = computed(() => String(路由.params.id || ""));
const 编辑单号 = ref("");
const 是标准报价 = computed(() => 表单.报价类型 === "standard");
const 报价类型名称 = computed(() => (是标准报价.value ? "标准产品报价" : "渠道分销产品报价"));
const 报价类型已锁定 = computed(() => Boolean(编辑编号.value));
/** 编辑历史报价时，只要用户没有改套餐、模块、数量或端点，就用服务端原明细保存，避免旧编码无法试算时把金额归零。 */
const 编辑已改动 = ref(false);
const 可保留原明细 = ref(false);
/** 编辑历史报价时沿用原创建日期，不能用打开页面的当天覆盖历史事实。 */
const 存档创建时间 = ref("");
/** 编辑报价时携带打开页面的版本号，服务端据此拒绝另一窗口的覆盖保存。 */
const 存档版本 = ref<number | null>(null);

const 选中商机 = computed(
  () => 商机列表.value.find((商机) => 商机.id === 表单.商机编号) || 商机列表.value[0] || null,
);

const 商机业务类型 = computed<业务类型代码>(() => 记录业务类型(选中商机.value));
const 是维保报价 = computed(() => 商机业务类型.value === "maintenance");
const 商机业务类型名称 = computed(() => 业务类型名称(商机业务类型.value, "报价"));
const 关联产品订单 = computed(() => {
  const 项 = 选中商机.value?.原始数据?.linkedProductOrders;
  return Array.isArray(项) ? (项 as Array<Record<string, unknown>>) : [];
});

/** 报价只能选择已发布且启用中的产品；下架硬件、功能和套餐不能继续进入新报价。 */
function 是可选产品(产品: 阶段9记录): boolean {
  const 原始 = (产品.原始数据 || {}) as Record<string, unknown>;
  return 产品.状态 === "active" && 原始.published !== false;
}

const 全部功能模块 = computed(() =>
  产品列表.value.filter((产品) => 产品.类型 === "功能模块" && 是可选产品(产品)),
);
/** 产品报价可选全部功能，维保服务作为独立服务项供产品商机加选；维保商机仍只展示维保服务。 */
const 功能模块列表 = computed(() => 全部功能模块.value);
const 维保服务列表 = computed(() => 全部功能模块.value.filter(是维保报价产品));
const 维保产品编号集合 = computed(() => new Set(维保服务列表.value.map((产品) => 产品.id)));
const 硬件产品列表 = computed(() =>
  产品列表.value.filter((产品) => 产品.类型 === "硬件产品" && 是可选产品(产品)),
);
/** 历史测试套餐可能很多：保留全部数据，但优先展示配置顺序靠前、功能完整的套餐。 */
const 套餐列表 = computed(() =>
  产品列表.value
    .filter((产品) => 产品.类型 === "产品套餐" && 是可选产品(产品))
    .sort((左, 右) => {
      const 左排序 = Number((左.原始数据 as Record<string, unknown>)?.sort);
      const 右排序 = Number((右.原始数据 as Record<string, unknown>)?.sort);
      return (
        (Number.isFinite(左排序) ? 左排序 : 9999) - (Number.isFinite(右排序) ? 右排序 : 9999) ||
        套餐功能编号(右).length - 套餐功能编号(左).length ||
        文本(左.标题).localeCompare(文本(右.标题), "zh-CN")
      );
    }),
);
const 选中套餐对象 = computed(
  () => 套餐列表.value.find((套餐) => 套餐.id === 选中套餐.value) || null,
);

/** 套餐通过 extra_json.featureIds 关联功能模块，键为功能模块 V2 编号。 */
function 套餐功能编号(套餐: 阶段9记录 | null): string[] {
  const 原始 = (套餐?.原始数据 as Record<string, unknown>) || {};
  const 列表 = 原始.featureIds;
  return Array.isArray(列表) ? (列表 as unknown[]).map((项) => String(项)) : [];
}
function 功能键(产品: 阶段9记录): string {
  const 原始 = (产品.原始数据 as Record<string, unknown>) || {};
  return 文本(原始.id, 产品.编号, 产品.id);
}

/** 存档明细按名称回填产品 id：老报价只存名称与金额，编辑态要靠 id 才能调数量、移除模块。 */
function 按名称找产品编号(名称: string): string {
  const 目标 = 名称.trim();
  if (!目标) return "";
  const 命中 = 产品列表.value.find((产品) => 文本(产品.标题, 产品.原始数据?.name).trim() === 目标);
  return 命中?.id || "";
}
/** 报价明细接口里的 id 是报价行编号，产品编号在 productRefId；历史数据两者都缺时再按名称回填。 */
function 解析存档明细产品编号(项: Record<string, unknown>): string {
  const 引用编号 = 文本(项.productRefId);
  if (引用编号) return 引用编号;
  const 存档编号 = 文本(项.id);
  if (存档编号 && 按业务编号找产品(存档编号)) return 存档编号;
  return 按名称找产品编号(文本(项.名称, 项.name, 项.itemName));
}

/** 兼容 V2 的业务编码、V3 的 UUID 和目录原始编号，统一解析成当前产品记录。 */
function 按业务编号找产品(编号: unknown): 阶段9记录 | null {
  const 目标 = 文本(编号);
  if (!目标) return null;
  return (
    产品列表.value.find((产品) => {
      const 原始 = (产品.原始数据 as Record<string, unknown>) || {};
      return [
        产品.id,
        产品.编号,
        文本(原始.id),
        文本(原始.v2_source_id, 原始.v2SourceId),
        文本(原始.feature_code, 原始.featureCode, 原始.productCode),
        文本(原始.hardware_code, 原始.hardwareCode),
        文本(原始.package_code, 原始.packageCode),
      ].includes(目标);
    }) || null
  );
}
function 归一产品编号(编号: unknown): string {
  return 按业务编号找产品(编号)?.id || 文本(编号);
}
const 套餐功能键集合 = computed(() => new Set(套餐功能编号(选中套餐对象.value)));

/** 套餐内模块的产品 id：由套餐 featureIds（V2 功能编号）解析到产品目录后得到。 */
const 套餐内产品编号 = computed(() =>
  功能模块列表.value
    .filter((产品) => 套餐功能键集合.value.has(功能键(产品)))
    .map((产品) => 产品.id),
);

/** 当前入单模块：套餐报价=套餐内；补充功能=套餐内+手动加选；自定义报价=完全按勾选。 */
const 选中产品 = computed<string[]>(() => {
  const 可入单集合 = new Set(
    (是维保报价.value ? 维保服务列表.value : 功能模块列表.value).map((产品) => 产品.id),
  );
  if (是维保报价.value) {
    return 自定义选择.value.filter((编号) => 可入单集合.has(编号));
  }
  const 套餐内 = 套餐内产品编号.value;
  if (表单.报价方式 === "自定义报价") return 自定义选择.value;
  if (表单.报价方式 === "补充功能") {
    const 套餐内集合 = new Set(套餐内);
    return [...套餐内, ...补充功能选择.value.filter((编号) => !套餐内集合.has(编号))];
  }
  // 套餐报价允许额外选择维保服务，普通套餐外功能仍保持锁定。
  const 附加维保 = 补充功能选择.value.filter((编号) => 维保产品编号集合.value.has(编号));
  return [...new Set([...套餐内, ...附加维保])];
});

/** 套餐报价出套餐内功能 + 可选维保服务；补充功能出套餐外功能；自定义报价出全部功能。 */
const 可选功能列表 = computed(() => {
  if (是维保报价.value) return 维保服务列表.value;
  if (表单.报价方式 === "自定义报价") return 功能模块列表.value;
  if (表单.报价方式 === "套餐报价") {
    return [
      ...功能模块列表.value.filter((产品) => 套餐功能键集合.value.has(功能键(产品))),
      ...维保服务列表.value,
    ];
  }
  return 功能模块列表.value.filter(
    (产品) => 是维保报价产品(产品) || !套餐功能键集合.value.has(功能键(产品)),
  );
});

const 全部报价目录 = computed(() => 构建报价目录(全部功能模块.value, 产品树数据.value));
const 可选用报价目录 = computed(() => 构建报价目录(可选功能列表.value, 产品树数据.value));
const 过滤后可选目录 = computed(() => 过滤报价目录(可选用报价目录.value, 搜索产品.value));
const 当前展开大类 = computed(
  () =>
    过滤后可选目录.value.find((大类) => 大类.编号 === 展开大类编号.value) ||
    过滤后可选目录.value[0] ||
    null,
);
const 套餐目录映射 = computed(
  () =>
    new Map(
      套餐列表.value.map((套餐) => [
        套餐.id,
        筛选套餐功能目录(全部报价目录.value, 套餐功能编号(套餐)),
      ]),
    ),
);
const 当前套餐硬件 = computed(() => {
  const 编号列表 = (选中套餐对象.value?.原始数据 as Record<string, unknown> | undefined)
    ?.hardwareIds;
  if (!Array.isArray(编号列表)) return [];
  return 编号列表
    .map((编号) => 按业务编号找产品(编号))
    .filter((产品): 产品 is 阶段9记录 => Boolean(产品));
});

const 试算明细 = computed(() => 试算结果.value?.items || []);
/** 历史明细可能只有报价项 id 或名称，先回产品目录找同一产品，再判断硬件/服务。 */
function 匹配目录产品(项: 报价明细项): 阶段9记录 | null {
  const 编号 = 文本(项.id);
  const 名称 = 文本(项.名称).trim();
  return (
    产品列表.value.find((产品) => 编号 && 产品.id === 编号) ||
    产品列表.value.find((产品) => 名称 && 文本(产品.标题, 产品.原始数据?.name).trim() === 名称) ||
    null
  );
}
function 是服务产品(产品: 阶段9记录 | null): boolean {
  if (!产品) return false;
  // 维保服务使用显式分类；实施类服务再结合产品负责人和编码判断，避免仅凭名称误判软件功能。
  return (
    是维保报价产品(产品) ||
    /维保|实施|技术服务/.test(文本(产品.负责人)) ||
    /^MAINT-/.test(文本(产品.编号))
  );
}
/** 历史报价可能只保存名称，类型会落成软件产品；结合产品目录识别硬件和服务，避免展示到错误分区。 */
function 是硬件或服务明细(项: 报价明细项): boolean {
  // 维保服务单独在主区域展示，不并入普通硬件或实施服务。
  if (文本(项.categoryCode) === "CAT-MAINTENANCE") return false;
  if (项.itemTypeCode === "hardware" || 项.itemTypeCode === "service") return true;
  const 目录产品 = 匹配目录产品(项);
  if (目录产品) return 目录产品.类型 === "硬件产品" || 是服务产品(目录产品);
  const 类型文本 = 文本(项.类型);
  if (/硬件|设备|服务器|网关|探针/.test(类型文本)) return true;
  return /质保|维保|维护|实施|培训|部署|安装|售后/.test(类型文本);
}
function 明细类型(项: 报价明细项): string {
  if (文本(项.categoryCode) === "CAT-MAINTENANCE") return "维保服务";
  const 目录产品 = 匹配目录产品(项);
  if (目录产品?.类型 === "硬件产品") return "硬件产品";
  if (是服务产品(目录产品)) return "服务项";
  return 文本(项.类型, "软件产品");
}

const 硬件明细 = computed(() => 试算明细.value.filter(是硬件或服务明细));
const 维保明细 = computed(() =>
  试算明细.value.filter((项) => 文本(项.categoryCode) === "CAT-MAINTENANCE"),
);
const 软件明细 = computed(() =>
  试算明细.value.filter(
    (项) => !是硬件或服务明细(项) && 文本(项.categoryCode) !== "CAT-MAINTENANCE",
  ),
);
const 软件小计 = computed(() =>
  软件明细.value.reduce((合计, 项) => 合计 + Number(项.小计 || 0), 0),
);
const 维保小计 = computed(() =>
  维保明细.value.reduce((合计, 项) => 合计 + Number(项.小计 || 0), 0),
);
const 已选软件分组 = computed(() => 分组已选报价明细(软件明细.value, 全部报价目录.value));
/**
 * 报价单沿用 V2 的分区口径：基础套餐、补充功能、自选功能分别成段。
 * 这里按当前报价方式拆分，数量与金额仍直接取服务端试算明细。
 */
const 软件汇总分区 = computed<报价汇总分区[]>(() => {
  const 分区列表: 报价汇总分区[] = [];
  const 已归入分区 = new Set<报价明细项>();
  const 写入分区 = (编号: string, 标题: string, 说明: string, 明细: 报价明细项[]) => {
    if (!明细.length) return;
    明细.forEach((项) => 已归入分区.add(项));
    分区列表.push({ 编号, 标题, 说明, 明细 });
  };

  if (是维保报价.value) {
    写入分区("维保服务", "维保服务", "维保订单仅包含维保服务项", 维保明细.value);
    return 分区列表;
  }
  if (表单.报价方式 === "自定义报价") {
    写入分区("自选功能", "自选功能", "当前自由组合的软件功能", 软件明细.value);
    写入分区("维保服务", "维保服务", "产品报价附加的维保服务项", 维保明细.value);
    return 分区列表;
  }

  const 套餐内集合 = new Set(套餐内产品编号.value);
  const 套餐内明细 = 软件明细.value.filter((项) => 套餐内集合.has(项.id));
  写入分区(
    "基础套餐",
    "基础套餐",
    文本(选中套餐对象.value?.标题, "套餐内标准功能组合"),
    套餐内明细,
  );

  if (表单.报价方式 === "补充功能") {
    写入分区(
      "补充功能",
      "补充功能",
      "套餐外新增的软件功能",
      软件明细.value.filter((项) => !已归入分区.has(项)),
    );
  }

  const 未归入明细 = 软件明细.value.filter((项) => !已归入分区.has(项));
  写入分区("其他软件功能", "其他软件功能", "当前报价明细中的其他软件项", 未归入明细);
  写入分区("维保服务", "维保服务", "产品报价附加的维保服务项", 维保明细.value);
  return 分区列表;
});
const 硬件小计 = computed(() =>
  硬件明细.value.reduce((合计, 项) => 合计 + Number(项.小计 || 0), 0),
);
const 已选项目数 = computed(
  () =>
    已选软件分组.value.reduce((合计, 分组) => 合计 + 分组.明细.length, 0) +
    维保明细.value.length +
    硬件明细.value.length,
);
const 合计 = computed(() => Number(试算结果.value?.total || 0));
const 历史缺价序号 = computed(() =>
  是标准报价.value
    ? new Set<number>()
    : 计算历史缺价序号(
        试算明细.value.map((项) => ({ 单价: 项.单价, 小计: 项.小计 })),
        合计.value,
      ),
);
const 历史明细缺失价格 = computed(() => 历史缺价序号.value.size > 0);
const 报价日期 = computed(() => 日期文本(存档创建时间.value || new Date().toISOString()));
const 定价上下文 = computed(() => 试算结果.value?.定价上下文 || null);
const 渠道价格参考 = computed(() => 试算结果.value?.渠道价格参考 || null);
const 价格调整信息 = computed(() => 试算结果.value?.价格调整 || 已存价格调整.value || null);
const 显示调价面板 = computed(
  () =>
    !是渠道报价端.value && !是标准报价.value && !是维保报价.value && Boolean(价格调整信息.value),
);
const 可调区域折扣最小 = computed(
  () => 计算配置比例(价格调整信息.value?.下限金额 || 0, 价格调整信息.value?.区域覆盖金额 || 0) ?? 0,
);
const 可调区域折扣最大 = computed(() => 计算可调区域折扣上限(价格调整信息.value));
const 使用历史标准原价口径 = computed(() => 可调区域折扣最大.value > 100.01);
const 可调区域折扣上限金额 = computed(() => 计算可调区域折扣上限金额(价格调整信息.value));
const 调价后金额 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 调价模式.value === "none") return 信息?.规则金额 ?? 合计.value;
  if (调价模式.value === "primary") return 信息.下限金额;
  if (调价模式.value === "secondary") {
    return Math.min(Math.max(信息.二级渠道金额, 信息.下限金额), 可调区域折扣上限金额.value);
  }
  const 输入折扣 = Number(区域配置折扣.value) || 0;
  const 计算金额 = 计算原价折扣目标金额(输入折扣, 信息.区域覆盖金额);
  // 历史报价输入到可调上限时直接取已保存金额，避免百分比换算产生分币误差。
  const 目标金额 =
    可调区域折扣最大.value > 100.01 && 输入折扣 >= 可调区域折扣最大.value - 0.01
      ? 可调区域折扣上限金额.value
      : 计算金额;
  return 限制调价目标金额(目标金额, 信息.下限金额, 可调区域折扣上限金额.value);
});
const 调价优惠金额 = computed(() =>
  价格调整信息.value
    ? Math.max(0, Math.round((价格调整信息.value.区域覆盖金额 - 调价后金额.value) * 100) / 100)
    : 0,
);
const 调价相对区域 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 信息.区域覆盖金额 <= 0) return null;
  return 计算配置比例(调价后金额.value, 信息.区域覆盖金额);
});
const 当前规则区域折扣 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 信息.区域覆盖金额 <= 0) return null;
  return 信息.当前规则区域折扣 ?? 计算配置比例(信息.规则金额, 信息.区域覆盖金额);
});
const 一级区域折扣 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 信息.区域覆盖金额 <= 0) return null;
  return 信息.一级区域折扣 ?? 计算配置比例(信息.一级渠道金额, 信息.区域覆盖金额);
});
const 一级标准原价折扣 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 信息.原价金额 <= 0) return null;
  return 信息.一级原价折扣 ?? 计算原价折扣(信息.一级渠道金额, 信息.原价金额);
});
const 二级区域折扣 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 信息.区域覆盖金额 <= 0) return null;
  return 信息.二级区域折扣 ?? 计算配置比例(信息.二级渠道金额, 信息.区域覆盖金额);
});
const 二级标准原价折扣 = computed(() => {
  const 信息 = 价格调整信息.value;
  if (!信息 || 信息.原价金额 <= 0) return null;
  return 信息.二级原价折扣 ?? 计算原价折扣(信息.二级渠道金额, 信息.原价金额);
});
const 价格命中说明 = computed(() => {
  const 命中集合 = new Set<string>();
  for (const 项 of 试算明细.value) {
    for (const 说明 of 项.定价明细?.命中说明 || []) 命中集合.add(说明);
  }
  return [...命中集合];
});
// 等级价系数来自服务端：一级为基准 100%，二级在一级基础上上浮 10%。
const 等级价系数说明 = computed(() => {
  const 系数 = 定价上下文.value?.等级价系数;
  if (系数 === null || 系数 === undefined) return "无分销等级，不套用等级价";
  const 名称 = 定价上下文.value?.渠道层级名称 || "分销等级";
  return 系数 === 100 ? `${名称}基准价 ×100%` : `${名称} ×${系数}%（一级上浮 10%）`;
});
// 来源商机编号：优先取地址栏参数（从商机页跳转），其次取编辑报价单里存档的关联商机。
const 存档商机编号 = ref("");
const 返回商机编号 = computed(() => 文本(路由.query.opportunityId) || 存档商机编号.value);

const 硬件数量列表 = computed(() =>
  是维保报价.value ? [] : Object.entries(选中硬件.value).filter(([, 数量]) => Number(数量) > 0),
);

/** 阶梯越界提示：服务端在命中说明里回传「超出最高档 / 低于最低档」，在方格上直接标出来。 */
function 越档提示(项: 报价明细项): string {
  const 说明 = 项.定价明细?.命中说明 || [];
  return 说明.find((条) => /超出.*最高档|低于.*最低档/.test(条)) || "";
}
function 金额(值: unknown): string {
  const 数值 = Number(值);
  if (!Number.isFinite(数值)) return "—";
  return `¥ ${数值.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
/** 0 元也要显示为金额（例如赠送质保服务），不能用 金额文本 的「—」兜底。 */
function 金额或短横(值: unknown): string {
  const 数值 = Number(值);
  if (!Number.isFinite(数值)) return "—";
  return 金额(数值);
}
function 明细金额(项: 报价明细项, 值: unknown): string {
  return 历史缺价序号.value.has(试算明细.value.indexOf(项)) ? "历史未记录" : 金额或短横(值);
}
/** 维保报价不参与套餐组合，只保留维保服务项选择。 */
function 同步业务类型选择() {
  const 允许集合 = new Set(
    (是维保报价.value ? 维保服务列表.value : 功能模块列表.value).map((产品) => 产品.id),
  );
  自定义选择.value = 自定义选择.value.filter((编号) => 允许集合.has(编号));
  if (!是维保报价.value) return;
  表单.报价方式 = "自定义报价";
  选中套餐.value = "";
  补充功能选择.value = [];
  选中硬件.value = {};
  自定义已引导.value = true;
}

function 规范报价类型(值: unknown): 报价类型代码 {
  return ["standard", "标准", "标准产品报价", "标准报价"].includes(String(值 ?? "").trim())
    ? "standard"
    : "channel_distribution";
}

/** 报价类型决定是否展示价格；创建后不允许切换，避免同一报价的取价口径变化。 */
function 选择报价类型(类型: 报价类型代码) {
  if (报价类型已锁定.value || 表单.报价类型 === 类型) return;
  表单.报价类型 = 类型;
  试算结果.value = null;
  触发试算();
}

function 切换商机() {
  同步业务类型选择();
  触发试算();
}

onMounted(async () => {
  表单.报价类型 = 规范报价类型(路由.query.quoteTypeCode);
  const [商机, 产品, 产品树, 报价] = await Promise.all([
    查询阶段9全部("opportunities").catch(() => ({ 数据: [] as 阶段9记录[], 总数: 0 })),
    查询阶段9全部("products").catch(() => ({ 数据: [] as 阶段9记录[], 总数: 0 })),
    查询产品树().catch(() => [] as 产品树大类[]),
    编辑编号.value
      ? 查询阶段9全部("quotes").catch(() => ({ 数据: [] as 阶段9记录[], 总数: 0 }))
      : Promise.resolve({ 数据: [] as 阶段9记录[], 总数: 0 }),
  ]);
  商机列表.value = 商机.数据;
  产品列表.value = 产品.数据;
  产品树数据.value = 产品树;

  const 待编辑 = 编辑编号.value ? 报价.数据.find((row) => row.id === 编辑编号.value) : undefined;
  if (待编辑) {
    const 存档 = (待编辑.原始数据 as Record<string, unknown>) || {};
    表单.报价类型 = 规范报价类型(存档.quoteTypeCode);
    const 存档调价 =
      存档.priceAdjustment && typeof 存档.priceAdjustment === "object"
        ? (存档.priceAdjustment as Record<string, unknown>)
        : null;
    if (存档调价) {
      已存价格调整.value = 存档调价 as 报价试算结果["价格调整"];
      const 模式 = String(存档调价.模式 ?? 存档调价.mode ?? "none");
      if (["ratio", "primary", "secondary"].includes(模式)) {
        调价模式.value = 模式 as "ratio" | "primary" | "secondary";
        const 存档区域折扣 = Number(存档调价.相对区域折扣);
        const 存档规则金额 = Number(存档调价.规则金额);
        const 存档区域金额 = Number(存档调价.区域覆盖金额 ?? 存档调价.原价金额);
        const 存档规则系数 = Number(存档调价.调整系数 ?? 存档调价.rate ?? 100) || 100;
        区域配置折扣.value = 折扣两位小数(
          (Number.isFinite(存档区域折扣) && 存档区域折扣 > 0
            ? 存档区域折扣
            : 存档区域金额 > 0 && 存档规则金额 > 0
              ? (存档规则系数 * 存档规则金额 * 100) / (100 * 存档区域金额)
              : 100) || 100,
        );
        调价原因.value = String(存档调价.原因 ?? 存档调价.reason ?? "");
      }
    }
    const 版本值 = Number(取数(存档.rowVersion, 存档.row_version));
    存档版本.value = Number.isInteger(版本值) && 版本值 >= 0 ? 版本值 : null;
    编辑单号.value = 文本(存档.quoteNo, 待编辑.编号);
    存档创建时间.value = 待编辑.创建时间;
    存档商机编号.value = 文本(存档.opportunityId, 存档.opportunityUuid);
    表单.商机编号 = (文本(存档.opportunityId, 存档.opportunityUuid) || 商机列表.value[0]?.id) ?? "";
    同步业务类型选择();
    表单.端点数量 = Number(取数(存档.endpoints, 存档.端点数)) || 表单.端点数量;
    表单.报价有效期 = Number(取数(存档.validDays, 存档.有效期)) || 表单.报价有效期;
    const 存档方式 = 文本(存档.quoteMode, 存档.报价方式);
    if (!是维保报价.value && (报价方式列表 as readonly string[]).includes(存档方式)) {
      表单.报价方式 = 存档方式 as (typeof 报价方式列表)[number];
    }
    const 新格式产品 = Array.isArray(存档.productIds) ? (存档.productIds as unknown[]) : [];
    const 旧格式产品 = Array.isArray(存档.products) ? (存档.products as unknown[]) : [];
    const 存档产品 = [
      ...new Set((新格式产品.length ? 新格式产品 : 旧格式产品).map(归一产品编号).filter(Boolean)),
    ];
    const 允许入单集合 = new Set(
      (是维保报价.value ? 维保服务列表.value : 功能模块列表.value).map((产品) => 产品.id),
    );
    const 可回填产品 = 存档产品.filter((编号) => 允许入单集合.has(编号));
    const 存档套餐 = 文本(存档.packageId);
    const 存档套餐对象 = 按业务编号找产品(存档套餐);
    if (存档套餐对象?.类型 === "产品套餐") 选中套餐.value = 存档套餐对象.id;
    // 套餐已被删除或编码无法映射时，退回自定义报价并使用存档产品，保证明细不丢。
    if (表单.报价方式 !== "自定义报价" && !存档套餐对象 && 可回填产品.length) {
      表单.报价方式 = "自定义报价";
    }
    // 套餐内模块由套餐还原；补充加选与自定义勾选分别回到各自清单，避免相互覆盖。
    if (表单.报价方式 === "自定义报价") {
      自定义选择.value = [...可回填产品];
      自定义已引导.value = true;
    } else {
      const 套餐内集合 = new Set(套餐内产品编号.value);
      补充功能选择.value = 可回填产品.filter((编号) => !套餐内集合.has(编号));
    }
    const 新格式硬件 = Array.isArray(存档.hardwareItems) ? (存档.hardwareItems as unknown[]) : [];
    const 旧格式硬件 = Array.isArray(存档.hardwareIds) ? (存档.hardwareIds as unknown[]) : [];
    const 存档硬件 = 新格式硬件.length ? 新格式硬件 : 旧格式硬件;
    if (存档硬件.length) {
      const 硬件映射: Record<string, number> = {};
      for (const 项 of 存档硬件) {
        const 记录 = 项 && typeof 项 === "object" ? (项 as Record<string, unknown>) : null;
        const 编号 = 记录 ? 文本(记录.productId, 记录.hardwareId, 记录.id) : 文本(项);
        const 命中 = 按业务编号找产品(编号);
        if (命中?.类型 !== "硬件产品") continue;
        硬件映射[命中.id] = Math.max(
          1,
          Math.floor(Number(记录 ? 取数(记录.quantity, 记录.数量) : 1) || 1),
        );
      }
      选中硬件.value = 硬件映射;
    }
    // 编辑模式先展示该报价已保存的明细，避免用试算结果覆盖历史成交口径；用户可点「重新试算」刷新。
    const 存档明细 = Array.isArray(存档.items)
      ? (存档.items as Array<Record<string, unknown>>)
      : [];
    const 快照 = (存档.workloadSnapshot as Record<string, unknown>) || {};
    const 快照明细 = Array.isArray(快照.items)
      ? (快照.items as Array<Record<string, unknown>>)
      : [];
    const 明细来源 = 存档明细.length ? 存档明细 : 快照明细;
    if (明细来源.length) {
      const 规范明细: 报价明细项[] = 明细来源.map((项) => ({
        名称: 文本(项.名称, 项.name, 项.itemName, "未命名模块"),
        // 优先使用产品编号，不能用报价行编号，否则重新试算时逐项数量会失效。
        id: 解析存档明细产品编号(项),
        类型: 文本(项.类型, 项.type, "功能模块"),
        categoryCode: 文本(项.categoryCode, 项.category_code),
        数量: Number(取数(项.数量, 项.quantity)) || 0,
        单价: Number(取数(项.单价, 项.unitPrice)) || 0,
        小计: Number(取数(项.小计, 项.lineAmount)) || 0,
      }));
      // 重新试算必须沿用历史逐项数量，否则端点计价模块会被重置为端点数，金额和折扣基准随之变化。
      const 历史数量: Record<string, number> = {};
      for (const 项 of 规范明细) {
        if (项.id && 项.类型 !== "硬件产品" && Number(项.数量) > 0) {
          历史数量[项.id] = Number(项.数量);
        }
      }
      选中数量.value = { ...选中数量.value, ...历史数量 };
      试算结果.value = {
        endpoints: 表单.端点数量,
        productIds: 存档产品,
        hardwareIds: [],
        items: 规范明细,
        total: Number(取数(存档.total, 待编辑.金额)) || 0,
        workloadDays: 0,
        workloadSummary: 文本(存档.workloadSummary),
        ...(快照.定价上下文
          ? { 定价上下文: 快照.定价上下文 as NonNullable<报价试算结果["定价上下文"]> }
          : {}),
        ...(快照.渠道价格参考
          ? { 渠道价格参考: 快照.渠道价格参考 as NonNullable<报价试算结果["渠道价格参考"]> }
          : {}),
      };
      可保留原明细.value = true;
    } else {
      await 试算();
    }
    编辑已改动.value = false;
  } else {
    const 预选商机 = 文本(路由.query.opportunityId);
    表单.商机编号 =
      (商机列表.value.some((row) => row.id === 预选商机) ? 预选商机 : "") ||
      商机列表.value[0]?.id ||
      "";
    同步业务类型选择();
    const 预选套餐 = 文本(路由.query.packageId);
    if (预选套餐 && 套餐列表.value.some((套餐) => 套餐.id === 预选套餐)) {
      选中套餐.value = 预选套餐;
      应用套餐(选中套餐.value);
    }
    await 试算();
  }
});

/** 用户主动改价时解除“保留原明细”，确保重新试算和保存走同一次真实选择。 */
function 标记编辑改动() {
  if (编辑编号.value) 编辑已改动.value = true;
}

function 触发试算() {
  标记编辑改动();
  void 试算();
}

/**
 * 选中基础套餐：只切换套餐本身并重算，不清空用户已勾选内容。
 * 补充加选与自定义勾选分别保存在各自清单里，切回对应模式即可恢复。
 */
function 应用套餐(编号: string) {
  if (是维保报价.value) return;
  if (!套餐列表.value.some((项) => 项.id === 编号)) return;
  选中套餐.value = 编号;
  展开套餐详情.value = true;
  触发试算();
}

/** 取消已选套餐：只清理套餐引用并重算，不删除补充功能或自定义清单里的用户选择。 */
function 取消套餐() {
  if (是维保报价.value || !选中套餐.value) return;
  选中套餐.value = "";
  展开套餐详情.value = false;
  触发试算();
}

/** 查看套餐功能：切换套餐时同步选中并展开，已选套餐再次点击则收起详情。 */
function 切换套餐详情(编号: string) {
  if (是维保报价.value) return;
  if (选中套餐.value !== 编号) {
    应用套餐(编号);
    return;
  }
  展开套餐详情.value = !展开套餐详情.value;
}

/** 切换报价方式只改变入单口径，不再重算并覆盖用户已勾选的模块（对齐旧 UI）。 */
function 切换报价方式(方式: (typeof 报价方式列表)[number]) {
  if (是维保报价.value) return;
  const 切换前模块 = [...选中产品.value];
  表单.报价方式 = 方式;
  搜索产品.value = "";
  展开大类编号.value = "";
  展开套餐详情.value = true;
  if (方式 === "自定义报价") {
    // 自定义报价不再携带套餐引用，避免保存后仍显示已选套餐或按套餐口径回填。
    选中套餐.value = "";
    展开套餐详情.value = false;
    // 首次进入自定义报价时用当前报价内容引导一次，之后完全按用户勾选
    if (!自定义已引导.value) {
      自定义选择.value = 切换前模块;
      自定义已引导.value = true;
    }
  }
  触发试算();
}

async function 试算() {
  if (!表单.商机编号) return;
  试算中.value = true;
  友商参考请求序号 += 1;
  友商参考结果.value = null;
  友商参考错误.value = "";
  友商参考计算中.value = false;
  try {
    const 调价请求 = 当前调价请求();
    const 结果 = await 试算报价({
      opportunityId: 表单.商机编号,
      endpoints: Number(表单.端点数量) || 1,
      productIds: 选中产品.value,
      hardwareItems: 硬件数量列表.value.map(([productId, quantity]) => ({ productId, quantity })),
      itemQuantities: 选中数量.value,
      quoteMode: 是维保报价.value ? "自定义报价" : 表单.报价方式,
      validDays: Number(表单.报价有效期) || 30,
      packageId: 是维保报价.value ? "" : 选中套餐.value,
      quoteTypeCode: 表单.报价类型,
      // 编辑已有报价时携带报价编号，服务端据此为渠道端保留内部已调折扣。
      ...(编辑编号.value ? { quoteId: 编辑编号.value } : {}),
      ...(调价请求 ? { priceAdjustment: 调价请求 } : {}),
    });
    试算结果.value = 结果;
    if (结果.价格调整) {
      已存价格调整.value = 结果.价格调整;
      if (!结果.价格调整.可调整) {
        调价模式.value = "none";
        区域配置折扣.value = 100;
        调价原因.value = "";
      } else if (Number.isFinite(结果.价格调整.相对区域折扣)) {
        区域配置折扣.value = 折扣两位小数(Number(结果.价格调整.相对区域折扣));
      }
    }
    void 刷新友商参考价();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "试算失败。");
  } finally {
    试算中.value = false;
  }
}

/** 调价请求只允许渠道分销产品报价；标准报价和纯维保报价不发送。 */
function 当前调价请求(): Record<string, unknown> | null {
  if (是标准报价.value || 是维保报价.value || 调价模式.value === "none") return null;
  const 信息 = 价格调整信息.value;
  return {
    mode: 调价模式.value,
    ...(调价模式.value === "ratio" && 信息 && 信息.规则金额 > 0
      ? { rate: 计算规则价调整系数(调价后金额.value, 信息.规则金额) }
      : {}),
    reason: 调价原因.value.trim(),
  };
}

function 区域折扣越界(): boolean {
  const 信息 = 价格调整信息.value;
  if (!信息 || 调价模式.value !== "ratio") return false;
  const 折扣 = Number(区域配置折扣.value);
  if (!Number.isFinite(折扣) || 折扣 <= 0) return true;
  return 折扣 < 可调区域折扣最小.value - 0.01 || 折扣 > 可调区域折扣最大.value + 0.01;
}

function 设置调价模式(模式: "none" | "ratio" | "primary" | "secondary") {
  if (!显示调价面板.value && 模式 !== "none") return;
  调价模式.value = 模式;
  if (模式 === "none") {
    区域配置折扣.value = 折扣两位小数(当前规则区域折扣.value ?? 100);
    调价原因.value = "";
  } else if (模式 !== "ratio") {
    const 信息 = 价格调整信息.value;
    const 目标金额 =
      模式 === "primary"
        ? 信息?.下限金额
        : 信息 && 信息.规则金额 > 0
          ? Math.min(Math.max(信息.二级渠道金额, 信息.下限金额), 可调区域折扣上限金额.value)
          : undefined;
    区域配置折扣.value =
      信息 && 目标金额 !== undefined && 信息.区域覆盖金额 > 0
        ? 折扣两位小数(计算配置比例(目标金额, 信息.区域覆盖金额) ?? 100)
        : 100;
  }
  标记编辑改动();
  void 试算();
}

/** 手工输入折扣时立即切回比例模式，避免沿用一级/二级快捷价而忽略输入值。 */
function 手工输入区域折扣() {
  if (!显示调价面板.value) return;
  调价模式.value = "ratio";
  标记编辑改动();
}

function 应用调价并试算() {
  if (!显示调价面板.value) return;
  if (区域折扣越界()) {
    ElMessage.warning(
      `区域配置折扣需在 ${可调区域折扣最小.value.toFixed(2)}% 至 ${可调区域折扣最大.value.toFixed(2)}% 之间`,
    );
    区域配置折扣.value = 折扣两位小数(
      Math.min(
        Math.max(Number(区域配置折扣.value) || 可调区域折扣最小.value, 可调区域折扣最小.value),
        可调区域折扣最大.value,
      ),
    );
  }
  标记编辑改动();
  void 试算();
}

/** 友商 IPG 参考价只做实时对照；不写入报价、不参与订单金额。 */
async function 刷新友商参考价() {
  const 当前序号 = ++友商参考请求序号;
  const 金额总计 = Number(试算结果.value?.total || 0);
  const 功能编号 = 选中产品.value.filter(Boolean);
  友商参考错误.value = "";
  if (是标准报价.value || !功能编号.length || 金额总计 <= 0) {
    友商参考结果.value = null;
    友商参考计算中.value = false;
    return;
  }
  友商参考计算中.value = true;
  try {
    const 结果 = await 试算友商参考价({
      featureIds: 功能编号,
      hardwareIds: 硬件数量列表.value.map(([productId]) => productId),
      endpoints: Number(表单.端点数量) || 1,
      lianruanTotal: 金额总计,
      quoteTypeCode: 表单.报价类型,
      projectParams: { ipgEncryptionMode: "encrypt" },
    });
    if (当前序号 !== 友商参考请求序号) return;
    友商参考结果.value = 结果;
  } catch {
    if (当前序号 !== 友商参考请求序号) return;
    友商参考结果.value = null;
    友商参考错误.value = "暂无友商参考";
  } finally {
    if (当前序号 === 友商参考请求序号) 友商参考计算中.value = false;
  }
}

function 是否已选(产品: 阶段9记录): boolean {
  return 选中产品.value.includes(产品.id);
}

/** 套餐详情直接复用目录结构，功能仍按类型、模块和选择值一一对应。 */
function 套餐功能列表(套餐: 阶段9记录): 报价目录功能[] {
  return (套餐目录映射.value.get(套餐.id) || []).flatMap((大类) =>
    大类.模块.flatMap((模块) => 模块.功能),
  );
}

/** 套餐硬件按 business code、UUID 或展示编号统一解析，兼容历史 V2 套餐。 */
function 套餐硬件列表(套餐: 阶段9记录): 阶段9记录[] {
  const 编号列表 = (套餐.原始数据 as Record<string, unknown> | undefined)?.hardwareIds;
  if (!Array.isArray(编号列表)) return [];
  return 编号列表
    .map((编号) => 按业务编号找产品(编号))
    .filter((产品): 产品 is 阶段9记录 => Boolean(产品));
}

function 套餐预览功能(套餐: 阶段9记录): 报价目录功能[] {
  return 套餐功能列表(套餐).slice(0, 4);
}

function 目录功能数量(大类: 报价目录大类): number {
  return 大类.模块.reduce((合计, 模块) => 合计 + 模块.功能.length, 0);
}

function 模块功能数量(模块: 报价目录模块): number {
  return 模块.功能.length;
}

function 目录已选数量(大类: 报价目录大类): number {
  return 大类.模块.reduce(
    (合计, 模块) => 合计 + 模块.功能.filter((功能) => 是否已选(功能.产品)).length,
    0,
  );
}

function 模块已选数量(模块: 报价目录模块): number {
  return 模块.功能.filter((功能) => 是否已选(功能.产品)).length;
}

/** 快速报价器式模块全选；套餐报价下套餐组合固定，不允许在目录内改选。 */
function 模块全选(模块: 报价目录模块): boolean {
  return 模块.功能.length > 0 && 模块已选数量(模块) === 模块.功能.length;
}

function 模块半选(模块: 报价目录模块): boolean {
  const 已选数量 = 模块已选数量(模块);
  return 已选数量 > 0 && 已选数量 < 模块.功能.length;
}

function 功能单位(功能: 报价目录功能): string {
  const 原始 = (功能.产品.原始数据 as Record<string, unknown>) || {};
  return 文本(原始.unit, 原始.计费单位, "套");
}

/** 套餐报价下套餐内普通功能锁定，但维保服务仍是产品报价可选加项。 */
function 可勾选产品(产品: 阶段9记录): boolean {
  if (是维保报价.value) return 是维保报价产品(产品);
  if (表单.报价方式 !== "套餐报价") return true;
  return 是维保报价产品(产品);
}

function 模块可勾选(模块: 报价目录模块): boolean {
  return 模块.功能.length > 0 && 模块.功能.every((功能) => 可勾选产品(功能.产品));
}

function 明细归属(项: 报价明细项): string {
  const 分组 = 已选软件分组.value.find((项分组) => 项分组.明细.includes(项));
  return 分组 ? `${分组.大类名称} / ${分组.模块名称}` : 明细类型(项);
}

function 明细单位(项: 报价明细项, 默认值: string): string {
  const 产品 = 匹配目录产品(项);
  const 原始 = (产品?.原始数据 as Record<string, unknown> | undefined) || {};
  return 文本(原始.unit, 原始.计费单位, 默认值);
}

function 写入产品选择(编号: string, 选中: boolean) {
  if (是维保报价.value || 表单.报价方式 === "自定义报价") {
    const 已包含 = 自定义选择.value.includes(编号);
    if (选中 === 已包含) return;
    自定义选择.value = 选中
      ? [...自定义选择.value, 编号]
      : 自定义选择.value.filter((项) => 项 !== 编号);
    return;
  }
  if (表单.报价方式 === "补充功能" || 表单.报价方式 === "套餐报价") {
    const 已包含 = 补充功能选择.value.includes(编号);
    if (选中 === 已包含) return;
    补充功能选择.value = 选中
      ? [...补充功能选择.value, 编号]
      : 补充功能选择.value.filter((项) => 项 !== 编号);
  }
}

/** 套餐报价下套餐内模块属于标准组合，不允许在报价单里单独移除。 */
function 可移除(项: 报价明细项): boolean {
  if (是维保报价.value) return Boolean(项.id) && 选中产品.value.includes(项.id);
  if (表单.报价方式 === "套餐报价") {
    return Boolean(项.id) && 维保产品编号集合.value.has(项.id) && 选中产品.value.includes(项.id);
  }
  // 补充功能下套餐内模块同样属于标准组合，只有手动加选的模块可以移除（与旧 UI 一致）。
  if (表单.报价方式 === "补充功能" && 套餐内产品编号.value.includes(项.id)) return false;
  return Boolean(项.id) && 选中产品.value.includes(项.id);
}

/** 写入单个模块数量并重新试算（价格阶梯、渠道比例都按新数量重算）。 */
function 设置模块数量(项: 报价明细项, 数值: number) {
  if (!项.id || !Number.isFinite(数值) || 数值 <= 0) {
    ElMessage.warning("模块数量必须是大于 0 的整数。");
    return;
  }
  const 下一个 = { ...选中数量.value };
  if (数值 === Number(项.数量)) delete 下一个[项.id];
  else 下一个[项.id] = 数值;
  选中数量.value = 下一个;
  触发试算();
}

/** 模块方格的 −/＋ 步进：以当前生效数量为基准，最小为 1。 */
function 步进数量(项: 报价明细项, 步长: number) {
  设置模块数量(项, Math.max(1, Math.floor(Number(项.数量 || 1)) + 步长));
}

/** 硬件方格的 −/＋ 步进：复用硬件数量写入逻辑。 */
function 步进硬件数量(项: 报价明细项, 步长: number) {
  设置硬件数量(
    项.id,
    Math.max(1, Math.floor(Number(选中硬件.value[项.id] || 项.数量 || 1)) + 步长),
  );
}

function 调整数量(项: 报价明细项, 事件: Event) {
  const 输入框 = 事件.target as HTMLInputElement | null;
  const 数值 = Math.floor(Number(输入框?.value));
  if (!项.id || !Number.isFinite(数值) || 数值 <= 0) {
    if (输入框) 输入框.value = String(项.数量 || 1);
    ElMessage.warning("模块数量必须是大于 0 的整数。");
    return;
  }
  设置模块数量(项, 数值);
}

function 移除模块(项: 报价明细项) {
  if (!可移除(项) || !项.id) return;
  if (表单.报价方式 === "自定义报价") {
    自定义选择.value = 自定义选择.value.filter((编号) => 编号 !== 项.id);
  } else {
    补充功能选择.value = 补充功能选择.value.filter((编号) => 编号 !== 项.id);
  }
  触发试算();
}

/** 勾选/取消模块：按当前报价方式写入对应清单，套餐内模块固定不可勾选。 */
function 切换产品(编号: string) {
  const 产品 = 全部功能模块.value.find((项) => 项.id === 编号);
  if (!产品 || !可勾选产品(产品)) return;
  写入产品选择(编号, !选中产品.value.includes(编号));
  触发试算();
}

/** 模块头的全选框按当前模块整体加入或移出，只触发一次试算。 */
function 切换目录模块(模块: 报价目录模块) {
  if (!模块可勾选(模块)) return;
  const 目标选中 = !模块全选(模块);
  for (const 功能 of 模块.功能) 写入产品选择(功能.编号, 目标选中);
  触发试算();
}

function 切换硬件(编号: string) {
  if (是维保报价.value) return;
  if (选中硬件.value[编号]) {
    选中硬件.value = Object.fromEntries(
      Object.entries(选中硬件.value).filter(([键]) => 键 !== 编号),
    );
  } else {
    选中硬件.value = { ...选中硬件.value, [编号]: 1 };
  }
  触发试算();
}

function 设置硬件数量(编号: string, 数量: unknown) {
  const 数值 = Math.max(1, Math.floor(Number(数量) || 1));
  选中硬件.value = { ...选中硬件.value, [编号]: 数值 };
  触发试算();
}

/** 打印当前报价：复用页面已试算的正式报价单内容，不调用新接口，也不改变报价状态。 */
function 打印报价单() {
  if (!试算明细.value.length) {
    ElMessage.warning("请先选择报价内容并完成试算。");
    return;
  }
  window.print();
}

function 返回商机() {
  const 编号 = 返回商机编号.value;
  路由器.push(
    编号
      ? `${外壳前缀.value}/opportunity?opportunityId=${encodeURIComponent(编号)}`
      : `${外壳前缀.value}/opportunity`,
  );
}

async function 提交() {
  if (提交中.value) return;
  if (!表单.商机编号) {
    ElMessage.warning("请先选择关联商机");
    return;
  }
  const 端点数量 = Number(表单.端点数量);
  if (!Number.isInteger(端点数量) || 端点数量 < 1 || 端点数量 > 100_000_000) {
    ElMessage.warning("端点数量必须是 1 至 100000000 之间的整数");
    return;
  }
  const 调价请求 = 当前调价请求();
  if (调价请求) {
    const 信息 = 价格调整信息.value;
    if (!信息 || !信息.可调整) {
      ElMessage.warning(信息?.不可调整原因 || "当前报价没有可调整空间");
      return;
    }
    if (调价模式.value === "ratio" && 区域折扣越界()) {
      ElMessage.warning(
        `区域配置折扣需在 ${可调区域折扣最小.value.toFixed(2)}% 至 ${可调区域折扣最大.value.toFixed(2)}% 之间`,
      );
      return;
    }
    const 目标 = 调价后金额.value;
    if (Math.abs(目标 - 信息.规则金额) > 0.005 && !调价原因.value.trim()) {
      ElMessage.warning("调整报价折扣必须填写原因");
      return;
    }
  }
  提交中.value = true;
  try {
    const 载荷 = {
      opportunityId: 表单.商机编号,
      endpoints: 端点数量,
      productIds: 选中产品.value,
      hardwareItems: 硬件数量列表.value.map(([productId, quantity]) => ({ productId, quantity })),
      // 逐项数量必须随保存一起提交，否则服务端按端点数量重算，界面手工调整的单模块数量会丢失。
      itemQuantities: 选中数量.value,
      quoteMode: 是维保报价.value ? "自定义报价" : 表单.报价方式,
      validDays: Number(表单.报价有效期) || 30,
      packageId: 是维保报价.value ? "" : 选中套餐.value,
      quoteTypeCode: 表单.报价类型,
      ...(调价请求 ? { priceAdjustment: 调价请求 } : {}),
      preserveExistingItems: Boolean(编辑编号.value && 可保留原明细.value && !编辑已改动.value),
      ...(编辑编号.value && 存档版本.value !== null ? { rowVersion: 存档版本.value } : {}),
    };
    if (编辑编号.value) {
      await 更新报价(编辑编号.value, 载荷);
      ElMessage.success("报价单已更新");
    } else {
      await 创建报价(载荷);
      ElMessage.success("报价单已生成");
    }
    路由器.push(
      `${外壳前缀.value}/opportunity${
        返回商机编号.value ? `?opportunityId=${encodeURIComponent(返回商机编号.value)}` : ""
      }`,
    );
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "生成报价失败。");
  } finally {
    提交中.value = false;
  }
}
</script>

<template>
  <div class="vui war-artboard-plain 新建报价页 报价工作台页">
    <header class="war-form-head 报价页头">
      <div class="报价页头主">
        <button class="返回按钮" type="button" @click="返回商机">
          ← {{ 返回商机编号 ? "返回商机" : "返回商机列表" }}
        </button>
        <div class="报价页头文案">
          <h1>{{ 编辑编号 ? "编辑报价单" : "新建 / 编辑报价单" }}</h1>
          <div class="报价页头元信息">
            <span v-if="编辑单号">报价单 {{ 编辑单号 }}</span>
            <span>{{ 文本(选中商机?.客户名称, "未关联客户") }}</span>
            <span>{{ 文本(选中商机?.标题, "未选择商机") }}</span>
            <span class="报价体系标签" :class="{ 标准: 是标准报价 }">{{ 报价类型名称 }}</span>
            <span class="报价业务类型标签" :class="{ 维保: 是维保报价 }">{{
              商机业务类型名称
            }}</span>
          </div>
          <p>
            {{
              是标准报价
                ? "标准产品报价不展示、不返回任何价格；转单后由区管在订单审批环节补充最终订单价格。"
                : 是维保报价
                  ? "维保报价仅选择维保服务项，并关联同客户的产品订单。"
                  : "渠道分销产品报价按区域覆盖价和渠道等级价由服务端实时试算。"
            }}
          </p>
        </div>
      </div>
      <div class="button-row 报价页头动作">
        <button type="button" class="button" :disabled="试算中" @click="触发试算">
          {{ 试算中 ? "试算中…" : "重新试算" }}
        </button>
      </div>
    </header>

    <section class="panel 报价设置面板">
      <div class="报价基础设置">
        <label class="报价设置字段 关联商机字段">
          <span>关联商机</span>
          <select v-model="表单.商机编号" class="form-control" @change="切换商机">
            <option value="">请选择商机</option>
            <option v-for="商机 in 商机列表" :key="商机.id" :value="商机.id">
              {{ 文本(商机.标题, 商机.客户名称) }}（{{ 商机.编号 }}）
            </option>
          </select>
        </label>
        <label class="报价设置字段 端点字段">
          <span>端点数量</span>
          <input v-model="表单.端点数量" class="form-control" @change="触发试算" />
        </label>
        <label class="报价设置字段 有效期字段">
          <span>报价有效期</span>
          <select v-model.number="表单.报价有效期" class="form-control">
            <option :value="15">15 天</option>
            <option :value="30">30 天</option>
            <option :value="60">60 天</option>
            <option :value="90">90 天</option>
          </select>
        </label>
        <div class="报价价格依据">
          <i aria-hidden="true"></i>
          <div>
            <strong>{{ 是标准报价 ? "标准免价口径" : "渠道实时取价" }}</strong>
            <span v-if="是标准报价">订单价格由区管审批时补充</span>
            <span v-else>
              {{ 文本(定价上下文?.区域, 选中商机?.区域, "区域待定") }} ·
              {{ 文本(定价上下文?.渠道层级名称, "渠道层级待试算") }}
            </span>
          </div>
        </div>
      </div>

      <div class="报价设置次级">
        <div class="报价体系切换">
          <span class="报价设置组标题">报价体系</span>
          <div v-if="!报价类型已锁定" class="报价体系按钮组">
            <button
              type="button"
              class="报价体系按钮"
              :class="{ active: 是标准报价 }"
              @click="选择报价类型('standard')"
            >
              <span class="报价体系图标">标</span>
              <span><strong>标准产品报价</strong><small>免价，转单后区管补价</small></span>
            </button>
            <button
              type="button"
              class="报价体系按钮"
              :class="{ active: !是标准报价 }"
              @click="选择报价类型('channel_distribution')"
            >
              <span class="报价体系图标 渠道">渠</span>
              <span
                ><strong>渠道分销产品报价</strong><small>区域覆盖价与等级价自动取价</small></span
              >
            </button>
          </div>
          <div v-else class="报价体系锁定">
            <strong>{{ 报价类型名称 }}</strong>
            <span>{{
              是标准报价
                ? "该报价全链路不展示价格，订单价格由区管补充。"
                : "该报价按渠道分销价格规则展示和保存。"
            }}</span>
          </div>
        </div>

        <div v-if="!是维保报价" class="报价方式切换">
          <span class="报价设置组标题">报价方式</span>
          <button
            v-for="方式 in 报价方式列表"
            :key="方式"
            type="button"
            class="报价方式项"
            :class="{ active: 表单.报价方式 === 方式 }"
            @click="切换报价方式(方式)"
          >
            <span class="报价方式图标" aria-hidden="true">{{
              方式 === "套餐报价" ? "包" : 方式 === "补充功能" ? "＋" : "自"
            }}</span>
            <span class="报价方式文案">
              <strong>{{ 方式 }}</strong>
              <small>{{
                方式 === "套餐报价"
                  ? "选择标准套餐"
                  : 方式 === "补充功能"
                    ? "套餐基础上增加功能"
                    : "自由组合全部功能"
              }}</small>
            </span>
            <span v-if="表单.报价方式 === 方式" class="报价方式勾选" aria-label="当前报价方式"
              >✓</span
            >
          </button>
        </div>
        <div v-else class="维保模式提示">
          <strong>维保报价</strong>
          <span>只允许选择维保服务项，不混入软件、硬件或普通实施服务。</span>
        </div>
      </div>

      <div v-if="是维保报价" class="callout success 维保订单提示">
        <p v-if="关联产品订单.length">
          关联产品订单：{{ 关联产品订单.map((订单) => 文本(订单.orderNo, 订单.id)).join("、") }}
        </p>
        <p v-else>当前维保商机尚未关联产品订单，请先补充关联后再转维保订单。</p>
      </div>
    </section>

    <div class="报价工作台三栏 报价V2工作台">
      <aside class="panel 报价大类栏 报价快速大类栏">
        <header class="报价栏头">
          <div>
            <h2>产品大类</h2>
            <small>{{ 是维保报价 ? "按维保服务大类筛选" : "按业务目录快速定位" }}</small>
          </div>
          <span class="报价栏计数">{{ 过滤后可选目录.length }}</span>
        </header>
        <div class="报价大类列表">
          <button
            v-for="大类 in 过滤后可选目录"
            :key="大类.编号"
            type="button"
            class="报价大类项"
            :class="{ active: 当前展开大类?.编号 === 大类.编号 }"
            @click="展开大类编号 = 大类.编号"
          >
            <span>{{ 大类.名称 }}</span>
            <small>{{ 大类.模块.length }}</small>
          </button>
          <p v-if="!过滤后可选目录.length" class="war-note 大类空提示">
            {{
              是维保报价
                ? "产品目录暂无可匹配的维保服务项。"
                : 表单.报价方式 === "套餐报价" && !选中套餐
                  ? "请先在中间选择产品套餐。"
                  : "没有匹配的产品功能，请调整搜索条件。"
            }}
          </p>
        </div>
      </aside>

      <main class="panel 报价目录栏 报价快速模块区">
        <header class="报价栏头 报价目录头">
          <div>
            <h2>
              {{
                是维保报价
                  ? "维保服务"
                  : 表单.报价方式 === "套餐报价"
                    ? "套餐内容"
                    : 表单.报价方式 === "补充功能"
                      ? "补充功能"
                      : "软件模块"
              }}
            </h2>
            <small>
              {{
                是维保报价
                  ? "选择维保服务，下方立即生成报价清单"
                  : 表单.报价方式 === "套餐报价"
                    ? "套餐内功能已锁定，可另选维保服务，切换套餐后自动重算"
                    : 表单.报价方式 === "补充功能"
                      ? "仅展示套餐外功能，点击即可加入报价"
                      : "按模块勾选功能，数量与价格在下方报价单收口"
              }}
            </small>
          </div>
          <div class="报价目录操作">
            <label class="报价快速搜索">
              <input
                v-model="搜索产品"
                class="form-control"
                :placeholder="是维保报价 ? '搜索维保服务、模块或编码' : '搜索功能、模块或业务编码'"
              />
            </label>
            <span v-if="当前展开大类" class="报价栏计数">
              已选 {{ 目录已选数量(当前展开大类) }} / {{ 目录功能数量(当前展开大类) }}
            </span>
            <button
              v-if="!是维保报价"
              type="button"
              class="button small 硬件目录开关"
              @click="显示硬件选择 = !显示硬件选择"
            >
              {{ 显示硬件选择 ? "收起硬件目录" : "添加硬件或服务" }}
            </button>
          </div>
        </header>

        <div class="报价目录滚动">
          <section v-if="!是维保报价 && 表单.报价方式 !== '自定义报价'" class="套餐选择区精简">
            <header class="报价区段头">
              <div>
                <strong>基础套餐</strong>
                <span>套餐内功能会作为标准组合进入报价，切换后重新试算。</span>
              </div>
              <div v-if="选中套餐对象" class="套餐选择状态">
                <span class="报价区段状态">已选 {{ 文本(选中套餐对象.标题, "未命名套餐") }}</span>
                <button type="button" class="button small 套餐取消按钮" @click="取消套餐">
                  取消套餐
                </button>
              </div>
            </header>
            <div class="套餐横滑列表">
              <article
                v-for="套餐 in 套餐列表"
                :key="套餐.id"
                class="套餐精简卡片"
                :class="{ active: 选中套餐 === 套餐.id }"
              >
                <button
                  type="button"
                  class="套餐精简主体"
                  :title="选中套餐 === 套餐.id ? '取消当前套餐' : '选择当前套餐'"
                  @click="选中套餐 === 套餐.id ? 取消套餐() : 应用套餐(套餐.id)"
                >
                  <span class="套餐精简图标" aria-hidden="true">包</span>
                  <span class="套餐精简文案">
                    <strong>{{ 文本(套餐.标题, "未命名套餐") }}</strong>
                    <small
                      >{{ 套餐功能列表(套餐).length }} 个功能<template
                        v-if="套餐硬件列表(套餐).length"
                      >
                        · {{ 套餐硬件列表(套餐).length }} 个硬件</template
                      ></small
                    >
                  </span>
                  <span class="套餐精简状态">{{ 选中套餐 === 套餐.id ? "取消选择" : "选择" }}</span>
                </button>
                <button type="button" class="套餐详情按钮" @click="切换套餐详情(套餐.id)">
                  {{ 选中套餐 === 套餐.id && 展开套餐详情 ? "收起套餐摘要" : "查看套餐摘要" }}
                </button>
                <div v-if="选中套餐 === 套餐.id && 展开套餐详情" class="套餐摘要素材">
                  <span v-for="功能 in 套餐预览功能(套餐)" :key="功能.编号">{{ 功能.名称 }}</span>
                  <span v-if="套餐功能列表(套餐).length > 套餐预览功能(套餐).length"
                    >+{{ 套餐功能列表(套餐).length - 套餐预览功能(套餐).length }}</span
                  >
                </div>
              </article>
              <p v-if="!套餐列表.length" class="war-note">
                暂无可用套餐，请联系管理员在产品目录配置。
              </p>
            </div>
          </section>

          <section v-if="当前展开大类" class="目录选品区">
            <div class="目录模块列表">
              <section v-for="模块 in 当前展开大类.模块" :key="模块.编号" class="目录模块卡片">
                <header class="目录模块头">
                  <label class="目录模块全选">
                    <input
                      type="checkbox"
                      :checked="模块全选(模块)"
                      :indeterminate="模块半选(模块)"
                      :disabled="!模块可勾选(模块)"
                      @change="切换目录模块(模块)"
                    />
                    <strong>{{ 模块.名称 }}</strong>
                  </label>
                  <span>已选 {{ 模块已选数量(模块) }} / {{ 模块功能数量(模块) }}</span>
                </header>
                <div class="功能选择网格">
                  <button
                    v-for="功能 in 模块.功能"
                    :key="功能.编号"
                    type="button"
                    class="功能选择项"
                    :class="{
                      已选: 是否已选(功能.产品),
                      锁定: !可勾选产品(功能.产品),
                    }"
                    :aria-checked="是否已选(功能.产品)"
                    role="checkbox"
                    :disabled="!可勾选产品(功能.产品)"
                    @click="切换产品(功能.编号)"
                  >
                    <span class="功能选择勾选" aria-hidden="true">{{
                      是否已选(功能.产品) ? "✓" : ""
                    }}</span>
                    <span class="功能选择文案">
                      <strong>{{ 功能.名称 }}</strong>
                      <small>{{ 功能.编码 || "未配置编码" }} · {{ 功能单位(功能) }}</small>
                    </span>
                  </button>
                </div>
              </section>
            </div>
          </section>

          <p v-else class="war-empty">
            {{
              是维保报价
                ? "产品目录暂无可匹配的维保服务项。"
                : 表单.报价方式 === "套餐报价" && !选中套餐
                  ? "请先在上方选择产品套餐。"
                  : 表单.报价方式 === "补充功能"
                    ? "该套餐已覆盖全部可选功能，或搜索条件没有匹配项。"
                    : "没有匹配的产品功能，请调整搜索条件。"
            }}
          </p>

          <section
            v-if="
              !是维保报价 && 表单.报价方式 !== '自定义报价' && 选中套餐对象 && 当前套餐硬件.length
            "
            class="套餐硬件摘要"
          >
            <header>
              <strong>套餐内硬件</strong>
              <span>{{ 当前套餐硬件.length }} 项，数量在下方报价单内调整</span>
            </header>
            <div class="套餐硬件标签">
              <span v-for="硬件 in 当前套餐硬件" :key="硬件.id">
                {{ 文本(硬件.标题, "未命名硬件") }}
              </span>
            </div>
          </section>

          <section v-if="!是维保报价 && 显示硬件选择" class="硬件选择区">
            <header class="报价区段头">
              <div>
                <strong>添加硬件与服务</strong>
                <span>选中的硬件与服务会进入下方报价单，数量可逐项调整。</span>
              </div>
              <span class="报价区段状态">{{ 硬件明细.length }} 项已入单</span>
            </header>
            <div class="硬件选择网格">
              <button
                v-for="产品 in 硬件产品列表"
                :key="产品.id"
                type="button"
                class="硬件选择项"
                :class="{ 已选: Boolean(选中硬件[产品.id]) }"
                @click="切换硬件(产品.id)"
              >
                <span class="功能选择勾选" aria-hidden="true">{{
                  选中硬件[产品.id] ? "✓" : "＋"
                }}</span>
                <span>
                  <strong>{{ 文本(产品.标题, 产品.原始数据?.name) }}</strong>
                  <small>{{ 选中硬件[产品.id] ? "已加入报价" : "点击加入报价" }}</small>
                </span>
              </button>
              <p v-if="!硬件产品列表.length" class="war-note">产品目录暂无可选硬件。</p>
            </div>
          </section>
        </div>
      </main>

      <aside class="panel 报价汇总栏 报价V2汇总面板">
        <header class="报价栏头 报价汇总头">
          <div>
            <h2>报价单</h2>
            <small>
              已选 {{ 已选项目数 }} 项，{{ 是渠道报价端 ? "点数和总价" : "金额" }}随选择实时更新
            </small>
          </div>
          <span class="报价方式徽标">{{ 是维保报价 ? "维保服务" : 表单.报价方式 }}</span>
        </header>

        <div class="报价对象区">
          <div class="报价对象摘要">
            <div>
              <span>客户</span>
              <strong>{{ 文本(选中商机?.客户名称, "未关联") }}</strong>
            </div>
            <div>
              <span>商机</span>
              <strong>{{ 文本(选中商机?.标题, "未关联") }}</strong>
            </div>
            <div>
              <span>区域 / 渠道</span>
              <strong>
                {{ 文本(定价上下文?.区域, 选中商机?.区域, "未填写") }} ·
                {{ 文本(定价上下文?.渠道层级名称, 选中商机?.渠道名称, "未定级") }}
              </strong>
            </div>
            <div v-if="是维保报价" class="全宽">
              <span>关联产品订单</span>
              <strong>{{
                关联产品订单.length
                  ? 关联产品订单.map((订单) => 文本(订单.orderNo, 订单.id)).join("、")
                  : "未关联"
              }}</strong>
            </div>
          </div>
          <div class="报价对象附加">
            <span>端点 {{ 表单.端点数量 }} 点</span>
            <span>有效期 {{ 表单.报价有效期 }} 天</span>
            <span>{{ 报价类型名称 }}</span>
          </div>

          <p v-if="历史明细缺失价格 && !是渠道报价端" class="报价历史提示">
            当前是历史报价快照：总额已保留，但旧数据没有记录各模块单价和小计。直接保存不会覆盖原总额；点击「重新试算」可生成完整的新明细。
          </p>
        </div>

        <div class="报价已选滚动 报价V2汇总体">
          <section
            v-for="分区 in 软件汇总分区"
            :key="分区.编号"
            class="报价V2分区"
            :class="{ '报价V2分区-套餐': 分区.编号 === '基础套餐' }"
          >
            <header class="报价V2分区头">
              <div>
                <strong>{{ 分区.标题 }}</strong>
                <span>{{ 分区.说明 }}</span>
              </div>
              <small>{{ 分区.明细.length }} 项</small>
            </header>
            <div
              v-for="(项, 序号) in 分区.明细"
              :key="`${分区.编号}-${序号}-${项.id}`"
              class="报价V2行"
            >
              <div class="报价V2名称">
                <strong>{{ 文本(项.名称, "未命名模块") }}</strong>
                <small>
                  {{ 明细归属(项) }}
                  <template v-if="!是标准报价 && 越档提示(项)"> · {{ 越档提示(项) }} </template>
                </small>
              </div>
              <div class="报价V2数量">
                <button
                  type="button"
                  class="步进按钮"
                  :disabled="Number(项.数量) <= 1"
                  @click="步进数量(项, -1)"
                >
                  −
                </button>
                <input
                  class="form-control 数量输入框"
                  type="number"
                  min="1"
                  step="1"
                  :value="项.数量"
                  @change="调整数量(项, $event)"
                />
                <button type="button" class="步进按钮" @click="步进数量(项, 1)">＋</button>
                <span>{{ 明细单位(项, "套") }}</span>
              </div>
              <div v-if="!是渠道报价端" class="报价V2金额">
                <template v-if="!是标准报价">
                  <small>单价 {{ 明细金额(项, 项.单价) }}</small>
                  <strong>{{ 明细金额(项, 项.小计) }}</strong>
                </template>
                <span v-else>免价</span>
              </div>
              <div v-else class="报价V2价格隐藏占位" aria-hidden="true"></div>
              <button
                v-if="可移除(项)"
                type="button"
                class="报价V2移除"
                title="从报价单移除"
                @click="移除模块(项)"
              >
                ×
              </button>
              <span v-else class="报价V2移除占位" aria-hidden="true"></span>
            </div>
          </section>

          <section v-if="!是维保报价" class="报价V2分区 报价V2分区-赠送">
            <header class="报价V2分区头">
              <div>
                <strong>赠送服务</strong>
                <span>随标准产品报价附带的质保服务</span>
              </div>
              <small>1 项</small>
            </header>
            <div class="报价V2行">
              <div class="报价V2名称">
                <strong>标准质保服务</strong>
                <small>赠送 1 年，不参与报价金额</small>
              </div>
              <div class="报价V2数量"><span>1 年</span></div>
              <div class="报价V2金额">
                <span>{{ 是标准报价 ? "免价" : "¥ 0.00" }}</span>
              </div>
              <span class="报价V2移除占位" aria-hidden="true"></span>
            </div>
          </section>

          <section v-if="硬件明细.length" class="报价V2分区 报价V2分区-硬件">
            <header class="报价V2分区头">
              <div>
                <strong>硬件与服务</strong>
                <span>选型、数量与金额</span>
              </div>
              <small>{{ 硬件明细.length }} 项</small>
            </header>
            <div v-for="(项, 序号) in 硬件明细" :key="`硬件-${序号}-${项.id}`" class="报价V2行">
              <div class="报价V2名称">
                <strong>{{ 文本(项.名称, "未命名项") }}</strong>
                <small>{{ 明细类型(项) }}</small>
              </div>
              <div v-if="项.id" class="报价V2数量">
                <button
                  type="button"
                  class="步进按钮"
                  :disabled="Number(选中硬件[项.id] || 项.数量) <= 1"
                  @click="步进硬件数量(项, -1)"
                >
                  −
                </button>
                <input
                  class="form-control 数量输入框"
                  type="number"
                  min="1"
                  step="1"
                  :value="选中硬件[项.id] || 项.数量"
                  @change="设置硬件数量(项.id, ($event.target as HTMLInputElement).value)"
                />
                <button type="button" class="步进按钮" @click="步进硬件数量(项, 1)">＋</button>
                <span>{{ 明细单位(项, "台") }}</span>
              </div>
              <div v-else class="报价V2数量">
                <span>数量 {{ 项.数量 }}</span>
              </div>
              <div v-if="!是渠道报价端" class="报价V2金额">
                <template v-if="!是标准报价">
                  <small>单价 {{ 明细金额(项, 项.单价) }}</small>
                  <strong>{{ 明细金额(项, 项.小计) }}</strong>
                </template>
                <span v-else>免价</span>
              </div>
              <div v-else class="报价V2价格隐藏占位" aria-hidden="true"></div>
              <button
                v-if="项.id && 选中硬件[项.id]"
                type="button"
                class="报价V2移除"
                title="从报价单移除此硬件或服务"
                @click="切换硬件(项.id)"
              >
                ×
              </button>
              <span v-else class="报价V2移除占位" aria-hidden="true"></span>
            </div>
          </section>

          <p v-if="!已选项目数" class="war-empty">
            请从上方目录选择套餐或功能，报价内容会显示在这里。
          </p>
        </div>

        <div class="报价结算区 报价V2结算区">
          <section class="报价V2总额框" :class="{ 待定价说明: 是标准报价 }">
            <div v-if="!是渠道报价端" class="报价V2总额行">
              <span>{{ 是维保报价 ? "维保服务小计" : "软件小计" }}</span>
              <strong v-if="!是标准报价">
                {{
                  软件明细.some((项) => 历史缺价序号.has(试算明细.indexOf(项)))
                    ? "历史未记录"
                    : 金额(软件小计)
                }}
              </strong>
              <strong v-else>免价</strong>
            </div>
            <div v-if="!是渠道报价端 && 硬件明细.length" class="报价V2总额行">
              <span>硬件与服务合计</span>
              <strong v-if="!是标准报价">
                {{
                  硬件明细.some((项) => 历史缺价序号.has(试算明细.indexOf(项)))
                    ? "历史未记录"
                    : 金额(硬件小计)
                }}
              </strong>
              <strong v-else>免价</strong>
            </div>
            <div v-if="!是渠道报价端 && !是维保报价 && 维保明细.length" class="报价V2总额行">
              <span>维保服务合计</span>
              <strong v-if="!是标准报价">
                {{
                  维保明细.some((项) => 历史缺价序号.has(试算明细.indexOf(项)))
                    ? "历史未记录"
                    : 金额(维保小计)
                }}
              </strong>
              <strong v-else>免价</strong>
            </div>
            <div class="报价V2总额行 grand">
              <span>报价总额</span>
              <strong>{{ 是标准报价 ? "待区管定价" : 金额(合计) }}</strong>
            </div>
          </section>

          <section v-if="显示调价面板" class="报价V2调价卡">
            <header class="报价V2调价头">
              <div>
                <strong>内部价格调整</strong>
                <small>区管、超管、管理员可用；渠道端不展示</small>
              </div>
              <span class="报价V2调价状态" :class="{ 已调整: 调价模式 !== 'none' }">
                {{ 调价模式 === "none" ? "按规则价" : "已调整" }}
              </span>
            </header>
            <div class="报价V2调价区间">
              <div>
                <span>标准原价</span>
                <b>{{ 金额(价格调整信息?.原价金额) }}</b>
              </div>
              <div>
                <span>规则价</span>
                <b>{{ 金额(价格调整信息?.规则金额) }}</b>
              </div>
              <div>
                <span>一级渠道价</span>
                <b>{{ 金额(价格调整信息?.一级渠道金额) }}</b>
              </div>
              <div>
                <span>二级渠道价</span>
                <b>{{ 金额(价格调整信息?.二级渠道金额) }}</b>
              </div>
            </div>
            <div class="报价V2调价口径">
              <div>
                <span>区域配置折扣区间</span>
                <b> {{ 可调区域折扣最小.toFixed(2) }}% – {{ 可调区域折扣最大.toFixed(2) }}% </b>
              </div>
              <div>
                <span>标准原价折合折扣（仅参考）</span>
                <b>
                  一级
                  {{ 一级标准原价折扣 === null ? "—" : `${一级标准原价折扣.toFixed(2)}%` }} · 二级
                  {{ 二级标准原价折扣 === null ? "—" : `${二级标准原价折扣.toFixed(2)}%` }}
                </b>
              </div>
              <small>
                最低可调金额 {{ 金额(价格调整信息?.下限金额) }}，区域覆盖价
                {{ 金额(价格调整信息?.区域覆盖金额) }}，标准原价
                {{ 金额(价格调整信息?.原价金额) }}。区域配置折扣以区域覆盖价为 100%，一级
                {{ 一级区域折扣 === null ? "—" : `${一级区域折扣.toFixed(2)}%` }}（约
                {{ 一级区域折扣 === null ? "—" : `${(一级区域折扣 / 10).toFixed(1)}折` }}），二级
                {{ 二级区域折扣 === null ? "—" : `${二级区域折扣.toFixed(2)}%` }}。标准原价只作内部
                比价参考，不再作为本页折扣分母。
              </small>
              <small v-if="使用历史标准原价口径" class="报价V2调价历史提示">
                当前为历史标准原价口径，最高 {{ 可调区域折扣最大.toFixed(2) }}%
                仅用于保持原报价金额。
              </small>
            </div>
            <p v-if="!价格调整信息?.可调整" class="报价V2调价不可用">
              {{ 价格调整信息?.不可调整原因 }}
            </p>
            <template v-else>
              <div class="报价V2调价快捷">
                <button
                  type="button"
                  :class="{ active: 调价模式 === 'primary' }"
                  @click="设置调价模式('primary')"
                >
                  一级渠道价
                </button>
                <button
                  type="button"
                  :class="{ active: 调价模式 === 'secondary' }"
                  @click="设置调价模式('secondary')"
                >
                  二级渠道价
                </button>
                <button
                  type="button"
                  :class="{ active: 调价模式 === 'none' }"
                  @click="设置调价模式('none')"
                >
                  恢复规则价
                </button>
              </div>
              <label class="报价V2调价字段">
                <span>区域配置折扣</span>
                <span class="报价V2调价输入">
                  <input
                    v-model.number="区域配置折扣"
                    type="number"
                    :min="可调区域折扣最小"
                    :max="可调区域折扣最大"
                    step="0.01"
                    @input="手工输入区域折扣"
                    @change="应用调价并试算"
                    @keyup.enter="应用调价并试算"
                  />
                  <em>%</em>
                </span>
                <small>
                  以区域覆盖价 100% 为基准，可调 {{ 可调区域折扣最小.toFixed(2) }}% –
                  {{ 可调区域折扣最大.toFixed(2) }}%；无区域覆盖时等同标准原价。
                </small>
              </label>
              <label class="报价V2调价字段 原因">
                <span>调整原因</span>
                <input
                  v-model="调价原因"
                  type="text"
                  maxlength="200"
                  placeholder="系数不等于 100% 时必填"
                  @input="标记编辑改动"
                />
              </label>
              <div class="报价V2调价结果">
                <div>
                  <span>调整后报价</span>
                  <strong>{{ 金额(调价后金额) }}</strong>
                </div>
                <div>
                  <span>相对区域覆盖价优惠</span>
                  <strong>{{ 金额(调价优惠金额) }}</strong>
                </div>
                <div>
                  <span>区域配置折扣</span>
                  <strong>{{ 调价相对区域 === null ? "—" : `${调价相对区域.toFixed(2)}%` }}</strong>
                </div>
                <div v-if="(价格调整信息?.维保金额 || 0) > 0">
                  <span>维保不参与折扣</span>
                  <strong>{{ 金额(价格调整信息?.维保金额) }}</strong>
                </div>
              </div>
            </template>
          </section>

          <section
            v-else-if="
              !是渠道报价端 && !是标准报价 && !是维保报价 && !价格调整信息 && 试算明细.length
            "
            class="报价V2调价卡 调价待加载"
          >
            <header class="报价V2调价头">
              <div>
                <strong>内部价格调整</strong>
                <small>当前展示的是历史报价明细</small>
              </div>
            </header>
            <p class="报价V2调价不可用">
              点击页面右上角「重新试算」加载当前规则价后，即可按比例调整折扣。
            </p>
          </section>

          <div v-if="!是标准报价 && !是渠道报价端" class="报价V2渠道参考">
            <div>
              <span>标准价</span>
              <strong>{{ 金额(渠道价格参考?.标准价 ?? 软件小计) }}</strong>
            </div>
            <div>
              <span>区域覆盖价</span>
              <strong>{{ 金额(渠道价格参考?.区域覆盖价 ?? 软件小计) }}</strong>
            </div>
            <div>
              <span>一级渠道价</span>
              <strong>{{ 金额(渠道价格参考?.一级 ?? 软件小计) }}</strong>
            </div>
            <div>
              <span>二级渠道价</span>
              <strong>{{ 金额(渠道价格参考?.二级 ?? 软件小计) }}</strong>
            </div>
          </div>

          <div v-if="!是渠道报价端" class="报价V2参考网格">
            <section v-if="!是渠道报价端" class="报价V2参考卡 友商">
              <header>
                <strong>友商 IPG 参考对比</strong>
                <small>实时预览</small>
              </header>
              <template v-if="!是标准报价">
                <strong v-if="友商参考计算中" class="报价指标加载中">计算中…</strong>
                <template v-else-if="友商参考结果 && Number(友商参考结果.ipgReferenceTotal) > 0">
                  <strong>{{ 金额(友商参考结果.ipgReferenceTotal) }}</strong>
                  <p>{{ 友商参考结果.differenceText || "已生成友商参考价" }}</p>
                  <div class="报价指标细分">
                    <span
                      >差额 <b>{{ 金额(友商参考结果.difference) }}</b></span
                    >
                    <span
                      >比例 <b>{{ 友商参考结果.differenceRatioText || "—" }}</b></span
                    >
                  </div>
                </template>
                <template v-else>
                  <strong class="报价指标空值">暂无友商参考</strong>
                  <p>{{ 友商参考错误 || "选择功能并完成试算后生成参考价" }}</p>
                </template>
              </template>
              <p v-else>标准产品报价不计算友商价格参考。</p>
              <small class="报价指标脚注">仅用于报价对比，不写入报价、不参与订单金额。</small>
            </section>

            <section class="报价V2参考卡 人天">
              <header>
                <strong>人天参考</strong>
                <small>实施工作量</small>
              </header>
              <strong>
                {{ 试算结果?.workloadDays ? `${试算结果.workloadDays} 人天` : "试算后生成" }}
              </strong>
              <p>{{ 试算结果?.workloadSummary || "选择功能与端点数量后生成实施工作量参考。" }}</p>
              <div class="报价指标细分">
                <span
                  >端点 <b>{{ 表单.端点数量 }} 点</b></span
                >
                <span
                  >等级价 <b>{{ 等级价系数说明 }}</b></span
                >
              </div>
            </section>
          </div>

          <div v-if="!是渠道报价端" class="报价依据条">
            <span v-for="说明 in 价格命中说明" :key="说明">{{ 说明 }}</span>
            <span v-if="!价格命中说明.length"
              >选择商机与产品模块后展示命中的区域覆盖、渠道比例与阶梯价。</span
            >
          </div>

          <p class="报价金额说明">
            {{
              是标准报价
                ? "标准产品报价不展示、不返回任何价格。转单后由区管在订单审批环节补充最终订单价格，未补价不能提交超管确认。"
                : 是渠道报价端
                  ? "渠道报价仅展示点数和最终报价总额，内部价格明细不在页面和下载文件中展示。"
                  : 是维保报价
                    ? "维保报价只能生成维保订单，并需关联同客户的已确认或已完成产品订单。"
                    : "仅展示当前渠道适用价格；硬件按原价计入，最终以审批结果为准。"
            }}
          </p>

          <footer class="报价汇总动作">
            <button type="button" class="button" @click="打印报价单">打印报价单</button>
            <button type="button" class="button primary" :disabled="提交中" @click="提交">
              {{ 编辑编号 ? "保存报价单" : "生成报价单" }}
            </button>
          </footer>
        </div>
      </aside>
    </div>

    <section class="报价单打印内容">
      <div class="quote-document">
        <div class="quote-document-brand">
          <span class="brand-logo">L</span>
          <div>
            <strong>联软安全产品报价单</strong>
            <small>{{ 编辑单号 ? `报价单号 ${编辑单号}` : "报价单号：生成后分配" }}</small>
          </div>
        </div>
        <div class="quote-document-meta">
          <div class="info-item">
            <span>客户</span><strong>{{ 文本(选中商机?.客户名称, "未关联") }}</strong>
          </div>
          <div class="info-item">
            <span>商机</span><strong>{{ 文本(选中商机?.标题, "未关联") }}</strong>
          </div>
          <div class="info-item">
            <span>业务类型</span><strong>{{ 商机业务类型名称 }}</strong>
          </div>
          <div class="info-item">
            <span>报价类型</span><strong>{{ 报价类型名称 }}</strong>
          </div>
          <div class="info-item">
            <span>渠道</span><strong>{{ 文本(选中商机?.渠道名称, "未填写") }}</strong>
          </div>
          <div class="info-item">
            <span>归属区域</span
            ><strong>{{ 文本(定价上下文?.区域, 选中商机?.区域, "未填写") }}</strong>
          </div>
          <div class="info-item">
            <span>报价日期</span><strong>{{ 报价日期 }}</strong>
          </div>
          <div class="info-item">
            <span>有效期</span><strong>{{ 表单.报价有效期 }} 天</strong>
          </div>
        </div>
        <div class="quote-document-lines">
          <div v-for="(项, 序号) in 试算明细" :key="`打印-${序号}-${项.id}`">
            <span>{{ 文本(项.名称, "未命名项") }} × {{ 项.数量 }}</span>
            <strong v-if="!是渠道报价端">{{ 是标准报价 ? "免价" : 明细金额(项, 项.小计) }}</strong>
          </div>
          <div v-if="!试算明细.length"><span>暂无明细</span><strong>—</strong></div>
        </div>
        <div v-if="是标准报价" class="quote-document-total 待定价说明">
          <span>订单价格</span>
          <strong>待区管定价</strong>
        </div>
        <div v-else class="quote-document-total">
          <span>报价总额</span>
          <strong>{{ 金额(合计) }}</strong>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.war-form-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 18px;
  padding: 22px 24px;
  border: 1px solid #dce7f3;
  border-radius: 12px;
  background: linear-gradient(120deg, #fff, #f3f8ff);
}

.war-form-head h1 {
  margin: 7px 0 5px;
  font-size: 22px;
}

.war-form-head p {
  margin: 0;
  color: #60748c;
  font-size: 11px;
}

.报价方式顶部面板 {
  margin-bottom: 12px;
}

.报价方式顶部面板 .quote-mode-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.报价方式顶部面板 .报价方式套餐列表 {
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  max-height: none;
  margin-top: 10px;
}

.报价类型标签组 {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 7px;
}

.报价体系标签 {
  align-self: center;
  padding: 4px 10px;
  border: 1px solid #b8d9ce;
  border-radius: 999px;
  background: #effaf6;
  color: #15735b;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.报价体系标签.标准 {
  border-color: #edcf8d;
  background: #fff9e8;
  color: #8a5a00;
}

.报价业务类型标签 {
  align-self: center;
  padding: 4px 10px;
  border: 1px solid #b9d2ff;
  border-radius: 999px;
  background: #eef5ff;
  color: var(--blue-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.报价业务类型标签.维保 {
  border-color: #f2d58a;
  background: #fff9e8;
  color: #7d5a00;
}

.报价类型选择区 {
  display: grid;
  gap: 11px;
  margin-bottom: 15px;
  padding-bottom: 15px;
  border-bottom: 1px solid #e7eef6;
}

.quote-type-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.quote-type-card {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) 24px;
  align-items: center;
  gap: 11px;
  min-height: 76px;
  padding: 12px 14px;
  border: 2px solid #dce7f3;
  border-radius: 11px;
  color: #3d526b;
  background: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    background 0.2s ease,
    box-shadow 0.2s ease;
}

.quote-type-card:hover {
  border-color: #9ebcf0;
  background: #f8fbff;
}

.quote-type-card.active {
  border-color: #4f86e8;
  background: #f1f7ff;
  box-shadow: 0 4px 14px rgba(47, 105, 237, 0.1);
}

.quote-type-icon {
  display: grid;
  width: 38px;
  height: 38px;
  place-items: center;
  border-radius: 10px;
  color: #8a5a00;
  background: #fff4d8;
  font-size: 13px;
  font-weight: 700;
}

.quote-type-icon.渠道 {
  color: #176b57;
  background: #e9f8f2;
}

.quote-type-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.quote-type-copy strong {
  color: #20354f;
  font-size: 12px;
}

.quote-type-copy small {
  color: #73859a;
  font-size: 11px;
  line-height: 1.5;
}

.quote-type-check {
  display: grid;
  width: 22px;
  height: 22px;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  background: #2f69ed;
  font-size: 11px;
  font-weight: 700;
}

.quote-type-locked {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
  padding: 12px 14px;
  border: 1px solid #e2d5ad;
  border-radius: 9px;
  background: #fffcf2;
}

.quote-type-locked strong {
  color: #6f4b00;
  font-size: 12px;
}

.quote-type-locked span {
  color: #7d6a45;
  font-size: 11px;
}

.quote-document-total.待定价说明 strong {
  color: #9a6400;
  font-size: 13px;
}

.quote-field-list > div.full {
  align-items: flex-start;
  flex-direction: column;
}

.quote-field-list > div.full strong {
  max-width: none;
  text-align: left;
}

.新建报价页 :deep(.form-control) {
  min-height: 30px;
  padding: 5px 9px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #ffffff;
  font: inherit;
  font-size: 11px;
}

.产品勾选列表 {
  display: grid;
  gap: 6px;
  max-height: 320px;
  margin-top: 8px;
  overflow-y: auto;
}

.报价方式套餐列表 {
  max-height: 216px;
}

.产品勾选列表 .quote-mode.locked {
  cursor: default;
  opacity: 0.72;
}

/* 模块方格：对齐老 UI（V2）报价页「一小块一小块」的圆角方格卡片，管理端与渠道端共用同一套样式。 */
.模块方格网格 {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(236px, 1fr));
  gap: 10px;
}

.模块方格 {
  position: relative;
  display: grid;
  gap: 8px;
  align-content: start;
  padding: 12px;
  border: 2px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}

.模块方格:hover {
  border-color: var(--blue);
  box-shadow: 0 4px 12px rgba(47, 105, 237, 0.12);
}

.模块方格.套餐内 {
  background: var(--blue-soft);
}

.方格名称 {
  margin: 0;
  padding-right: 34px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text);
}

.方格套餐组成 {
  display: grid;
  max-height: 112px;
  gap: 3px;
  padding: 6px 7px;
  overflow-y: auto;
  border: 1px solid #d7e5f7;
  border-radius: 7px;
  background: rgb(255 255 255 / 72%);
}

.方格套餐组成 span {
  overflow: hidden;
  color: #526b86;
  font-size: 10px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.方格套餐组成 span.已归档 {
  color: #b14a4a;
  text-decoration: line-through;
}

.方格角标 {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 1px 7px;
  border-radius: 999px;
  background: #e8f1ff;
  color: var(--blue-strong);
  font-size: 10px;
}

.硬件角标 {
  background: var(--amber-soft);
  color: var(--amber);
}

.方格移除 {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 50%;
  background: rgba(23, 43, 77, 0.08);
  color: var(--text-2);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.方格移除:hover {
  background: var(--red);
  color: #ffffff;
}

.方格数量 {
  display: flex;
  align-items: center;
  gap: 6px;
}

.步进按钮 {
  width: 24px;
  height: 24px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: #ffffff;
  color: var(--text);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.步进按钮:hover:not(:disabled) {
  border-color: var(--blue);
  color: var(--blue-strong);
}

.步进按钮:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.方格数量 .数量输入框 {
  flex: 1 1 auto;
  text-align: center;
}

.方格单价,
.方格小计 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
}

.方格单价 span,
.方格小计 span {
  color: var(--text-3);
}

.方格单价 strong {
  color: var(--blue-strong);
  font-size: 14px;
}

.方格小计 {
  padding-top: 7px;
  border-top: 1px dashed var(--line-soft);
}

.方格小计 strong {
  font-size: 12px;
}

.方格价格构成 {
  display: grid;
  gap: 2px;
  margin: 0;
  font-size: 10px;
}

.方格价格构成 > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.方格价格构成 dt {
  color: var(--text-3);
}

.方格价格构成 dd {
  margin: 0;
  color: var(--text-2);
}

.方格越档提示 {
  margin: 0;
  padding: 5px 7px;
  border-radius: var(--radius-sm);
  background: var(--amber-soft);
  color: var(--amber);
  font-size: 10px;
  line-height: 1.5;
}

/* 可选模块方格：与 V2 的补充功能 / 硬件卡片一致，带勾选角标 */
.模块选择网格 {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
  gap: 8px;
  max-height: 320px;
  margin-top: 8px;
  overflow-y: auto;
}

.模块选择方格 {
  position: relative;
  display: grid;
  gap: 2px;
  padding: 9px 12px 9px 32px;
  border: 2px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    background 0.2s ease;
}

.模块选择方格:hover:not(:disabled) {
  border-color: var(--blue);
  box-shadow: 0 3px 10px rgba(47, 105, 237, 0.12);
}

.模块选择方格.已选 {
  border-color: var(--blue);
  background: var(--blue-soft);
}

.模块选择方格.锁定 {
  cursor: default;
  opacity: 0.78;
}

.模块选择方格 strong {
  color: var(--text);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
}

.模块选择方格 small {
  color: var(--text-3);
  font-size: 10px;
}

.选择角标 {
  position: absolute;
  top: 50%;
  left: 9px;
  width: 16px;
  height: 16px;
  margin-top: -8px;
  border-radius: 50%;
  background: var(--line);
  color: #ffffff;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
}

.模块选择方格.已选 .选择角标 {
  background: var(--blue);
}

/* 逐项数量输入框：与表格同高，宽度收窄，便于逐模块调整 */
.数量输入框 {
  width: 78px;
  min-height: 26px;
  padding: 3px 6px;
  text-align: right;
}

.war-empty {
  display: grid;
  place-items: center;
  min-height: 70px;
  padding: 14px;
  color: var(--text-3);
  font-size: 11px;
}

.war-note {
  margin: 8px 0 0;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.6;
}

.callout {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.7;
}

.callout.success {
  border: 1px solid #b7eb8f;
  background: #f6ffed;
  color: #237804;
}

.callout p {
  margin: 0;
}

.quote-add-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.quote-add-row .form-control {
  flex: 1 1 auto;
}

.quote-add-row .war-note {
  margin: 0;
  white-space: nowrap;
}

.quote-document-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 10px 0;
}

.quote-document-total {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
  color: var(--blue-strong);
  font-size: 12px;
  font-weight: 700;
}

.quote-summary-lines {
  display: grid;
  gap: 8px;
}

.quote-summary-lines > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
}

.war-empty-inline {
  color: var(--text-3);
  font-size: 11px;
}

.quote-summary-lines > div.sign {
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
  color: var(--blue-strong);
  font-weight: 700;
}

.报价历史提示 {
  margin: 0;
  padding: 10px 12px;
  border-bottom: 1px solid #f2d58a;
  background: #fff9e8;
  color: #7d5a00;
  font-size: 11px;
  line-height: 1.6;
}

/* 报价方式三级选择：保留新 UI 的卡片语言，按老 UI 的“方式 → 模块 → 功能”组织信息。 */
.报价方式内容 {
  display: grid;
  gap: 14px;
}

.报价方式顶部面板 .quote-mode-grid {
  gap: 10px;
}

.报价方式顶部面板 .quote-mode {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 22px;
  align-items: center;
  gap: 11px;
  min-height: 76px;
  padding: 11px 13px;
  border: 2px solid var(--line);
  border-radius: 12px;
  background: #ffffff;
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    background 0.2s ease,
    box-shadow 0.2s ease;
}

.报价方式顶部面板 .quote-mode:hover {
  border-color: #9dc2ff;
  box-shadow: 0 4px 14px rgba(47, 105, 237, 0.1);
}

.报价方式顶部面板 .quote-mode.active {
  border-color: var(--blue);
  background: linear-gradient(135deg, #f4f8ff, #eaf3ff);
  box-shadow: 0 4px 14px rgba(47, 105, 237, 0.14);
}

.quote-mode-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: #f3f7fc;
  font-size: 20px;
}

.quote-mode.active .quote-mode-icon {
  background: #dfedff;
}

.quote-mode-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.报价方式顶部面板 .quote-mode-copy strong {
  color: var(--text);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
}

.报价方式顶部面板 .quote-mode.active .quote-mode-copy strong {
  color: var(--blue-strong);
}

.报价方式顶部面板 .quote-mode-copy small {
  color: var(--text-3);
  font-size: 10px;
  line-height: 1.45;
}

.quote-mode-check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--blue);
  color: #ffffff !important;
  font-size: 11px !important;
  font-weight: 700;
}

.quote-choice-section {
  display: grid;
  gap: 10px;
  padding-top: 13px;
  border-top: 1px dashed #dce7f3;
}

.quote-choice-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.quote-choice-head h3 {
  margin: 0;
  color: var(--text);
  font-size: 13px;
  font-weight: 700;
}

.quote-choice-head p {
  margin: 4px 0 0;
  color: var(--text-3);
  font-size: 10px;
  line-height: 1.55;
}

.quote-choice-meta {
  flex: 0 0 auto;
  padding: 4px 9px;
  border: 1px solid #d8e6f5;
  border-radius: 999px;
  background: #f7faff;
  color: var(--blue-strong);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.quote-package-grid,
.quote-category-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(216px, 1fr));
  gap: 10px;
}

.quote-package-grid {
  max-height: 356px;
  padding: 2px 4px 2px 2px;
  overflow-y: auto;
}

.quote-package-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 11px;
  border: 2px solid var(--line);
  border-radius: 11px;
  background: #ffffff;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    background 0.2s ease;
}

.quote-package-card:hover {
  border-color: #9dc2ff;
  box-shadow: 0 4px 12px rgba(47, 105, 237, 0.1);
}

.quote-package-card.active {
  border-color: var(--blue);
  background: linear-gradient(135deg, #f7faff, #eef5ff);
}

.quote-package-select {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.quote-package-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: #fff7e3;
  font-size: 17px;
}

.quote-package-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.quote-package-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quote-package-copy small {
  color: var(--text-3);
  font-size: 9px;
}

.quote-package-state {
  padding: 2px 7px;
  border-radius: 999px;
  background: #f0f4fa;
  color: var(--text-3);
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
}

.quote-package-card.active .quote-package-state {
  background: var(--blue);
  color: #ffffff;
}

.quote-package-tags {
  display: flex;
  min-height: 44px;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 5px;
  margin: 10px 0;
}

.quote-package-tags span {
  max-width: 100%;
  overflow: hidden;
  padding: 3px 7px;
  border: 1px solid #e6edf5;
  border-radius: 5px;
  background: #f7f9fc;
  color: var(--text-3);
  font-size: 9px;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quote-package-detail-link {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 30px;
  margin-top: auto;
  padding: 5px 9px;
  border: 1px solid #c8ddf7;
  border-radius: 7px;
  background: #f4f8ff;
  color: var(--blue-strong);
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

.quote-package-detail-link:hover {
  border-color: var(--blue);
  background: #e8f2ff;
}

.quote-catalog-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid #e1ebf6;
  border-radius: 9px;
  background: #f8fbff;
}

.quote-catalog-toolbar .form-control {
  flex: 1 1 auto;
  min-width: 180px;
  background: #ffffff;
}

.quote-catalog-toolbar > span {
  flex: 0 0 auto;
  color: var(--text-3);
  font-size: 10px;
  white-space: nowrap;
}

.quote-category-card {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 9px;
  min-height: 66px;
  padding: 10px 11px;
  border: 2px solid var(--line);
  border-radius: 11px;
  background: #ffffff;
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    background 0.2s ease;
}

.quote-category-card:hover {
  border-color: #9dc2ff;
  box-shadow: 0 4px 12px rgba(47, 105, 237, 0.1);
}

.quote-category-card.active {
  border-color: var(--blue);
  background: linear-gradient(135deg, #f7faff, #edf5ff);
}

.quote-category-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #f2f7ff;
  font-size: 18px;
}

.quote-category-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.quote-category-copy strong {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.quote-category-copy small {
  color: var(--text-3);
  font-size: 9px;
}

.quote-category-count {
  padding: 2px 7px;
  border-radius: 999px;
  background: #e8f2ff;
  color: var(--blue-strong);
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
}

.quote-category-arrow {
  color: var(--blue);
  font-size: 10px;
}

.quote-catalog-detail {
  overflow: hidden;
  border: 1px solid #a9c9fa;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 5px 16px rgba(47, 105, 237, 0.08);
}

.quote-catalog-detail-head {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  padding: 10px 12px;
  border-bottom: 1px solid #cfe1fa;
  background: linear-gradient(120deg, #f4f8ff, #eaf3ff);
}

.quote-catalog-detail-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: #ffffff;
  font-size: 16px;
}

.quote-catalog-detail-head > div {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.quote-catalog-detail-head strong {
  overflow-wrap: anywhere;
  color: var(--blue-strong);
  font-size: 12px;
  line-height: 1.4;
}

.quote-catalog-detail-head small {
  color: var(--text-3);
  font-size: 9px;
  line-height: 1.45;
}

.quote-catalog-detail-count {
  padding: 3px 8px;
  border: 1px solid #c8ddf7;
  border-radius: 999px;
  background: #ffffff;
  color: var(--blue-strong);
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
}

.quote-catalog-module-list {
  display: grid;
  max-height: 380px;
  gap: 10px;
  padding: 11px;
  overflow-y: auto;
}

.套餐硬件清单 {
  display: grid;
  gap: 8px;
  padding: 0 11px 11px;
}

.套餐硬件清单 > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #3d5874;
  font-size: 10px;
}

.quote-catalog-module-group {
  display: grid;
  gap: 8px;
  padding-bottom: 9px;
  border-bottom: 1px dashed #dce7f3;
}

.quote-catalog-module-group:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.quote-catalog-module-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 9px;
  border-radius: 7px;
  background: #f7faff;
}

.quote-catalog-module-head strong,
.quote-catalog-module-title strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.45;
}

.quote-catalog-module-head small,
.quote-catalog-module-title > span {
  flex: 0 0 auto;
  color: var(--text-3);
  font-size: 9px;
}

.quote-catalog-module {
  display: grid;
  gap: 7px;
  padding: 8px 9px;
  border: 1px solid #edf2f8;
  border-radius: 8px;
  background: #fcfdff;
}

.quote-catalog-module-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.quote-feature-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quote-feature-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 27px;
  max-width: 100%;
  padding: 4px 9px;
  border: 1px solid #d9e5f2;
  border-radius: 999px;
  background: #ffffff;
  color: var(--text-2);
  font: inherit;
  font-size: 10px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    background 0.18s ease,
    color 0.18s ease;
}

button.quote-feature-pill:hover {
  border-color: #8db8f8;
  color: var(--blue-strong);
}

.quote-feature-pill.已选 {
  border-color: var(--blue);
  background: var(--blue);
  color: #ffffff;
}

.quote-feature-pill.锁定 {
  cursor: default;
  opacity: 0.9;
}

.quote-feature-check {
  display: inline-grid;
  flex: 0 0 auto;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #eef3f9;
  color: var(--text-3);
  font-size: 9px;
  font-weight: 700;
}

.quote-feature-pill.已选 .quote-feature-check {
  background: rgba(255, 255, 255, 0.2);
  color: #ffffff;
}

.quote-feature-pill small {
  padding-left: 5px;
  border-left: 1px solid rgba(255, 255, 255, 0.35);
  color: rgba(255, 255, 255, 0.82);
  font-size: 8px;
  white-space: nowrap;
}

.已选软件分组列表 {
  display: grid;
  gap: 13px;
  padding: 12px;
}

.已选软件分组 {
  display: grid;
  gap: 9px;
  padding: 10px;
  border: 1px solid #e1ebf6;
  border-radius: 11px;
  background: #fbfdff;
}

.已选软件分组头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 9px;
  border-left: 3px solid var(--blue);
  border-radius: 0 7px 7px 0;
  background: #f2f7ff;
}

.已选软件分组头 > div {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 8px;
}

.已选软件分组头 strong {
  overflow-wrap: anywhere;
  color: var(--text);
  font-size: 11px;
}

.已选软件分组头 span {
  color: var(--blue-strong);
  font-size: 10px;
}

.已选软件分组头 small {
  flex: 0 0 auto;
  color: var(--text-3);
  font-size: 9px;
}

/* 报价单三栏工作台：设置收口在顶部，产品选择与金额确认保持同一视野。 */
.报价工作台页 {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.报价页头 {
  align-items: center;
  margin-bottom: 0;
  padding: 16px 20px;
  background: linear-gradient(120deg, #ffffff, #f3f8ff);
}

.报价页头主 {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  gap: 14px;
}

.报价页头文案 {
  display: grid;
  min-width: 0;
  gap: 5px;
}

.报价页头 h1 {
  margin: 0;
  color: #173764;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.25;
}

.报价页头元信息 {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 11px;
  color: #697f96;
  font-size: 11px;
}

.报价页头元信息 > span:not(.报价体系标签):not(.报价业务类型标签) {
  overflow: hidden;
  max-width: 360px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价页头 p {
  overflow: hidden;
  margin: 0;
  color: #7a8da3;
  font-size: 10px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价页头动作 {
  flex: 0 0 auto;
  align-items: center;
}

.报价设置面板 {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
}

.报价基础设置 {
  display: flex;
  min-width: 0;
  align-items: flex-end;
  gap: 12px;
}

.报价设置字段 {
  display: grid;
  gap: 4px;
  color: #6b8096;
  font-size: 10px;
}

.报价设置字段 > span,
.报价设置组标题 {
  color: #647a91;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

.关联商机字段 {
  min-width: 310px;
  flex: 1 1 430px;
}

.端点字段 {
  width: 112px;
  flex: 0 0 auto;
}

.有效期字段 {
  width: 112px;
  flex: 0 0 auto;
}

.报价设置字段 .form-control {
  min-height: 34px;
  border-color: #d2e0ef;
  border-radius: 8px;
  background: #fbfdff;
  color: #274562;
  font-size: 12px;
}

.报价价格依据 {
  display: flex;
  min-width: 230px;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  padding: 7px 11px;
  border: 1px solid #cfe3fa;
  border-radius: 999px;
  background: #eef7ff;
  color: #2d659e;
}

.报价价格依据 > i {
  width: 6px;
  height: 6px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #35a46f;
}

.报价价格依据 > div {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.报价价格依据 strong {
  color: #285f96;
  font-size: 10px;
  font-weight: 700;
}

.报价价格依据 span {
  overflow: hidden;
  max-width: 250px;
  color: #6686a5;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价设置次级 {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 16px;
  padding-top: 10px;
  border-top: 1px solid #edf3fa;
}

.报价体系切换,
.报价方式切换 {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.报价体系按钮组 {
  display: flex;
  gap: 7px;
}

.报价体系按钮 {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  align-items: center;
  gap: 7px;
  min-height: 43px;
  padding: 5px 9px;
  border: 1px solid #dce7f3;
  border-radius: 9px;
  background: #ffffff;
  color: #34506d;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}

.报价体系按钮:hover {
  border-color: #9fc0ee;
  background: #f8fbff;
}

.报价体系按钮.active {
  border-color: #3b74da;
  background: #eef5ff;
  box-shadow: 0 3px 9px rgba(47, 105, 237, 0.1);
}

.报价体系图标 {
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: 7px;
  background: #fff3d7;
  color: #8a5a00;
  font-size: 10px;
  font-weight: 700;
}

.报价体系图标.渠道 {
  background: #e7f7f1;
  color: #176b57;
}

.报价体系按钮 > span:last-child,
.报价方式文案 {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.报价体系按钮 strong,
.报价方式文案 strong {
  overflow: hidden;
  color: #294761;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价体系按钮 small,
.报价方式文案 small {
  overflow: hidden;
  color: #8396aa;
  font-size: 8px;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价体系锁定 {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 7px 10px;
  border: 1px solid #e5d7b5;
  border-radius: 8px;
  background: #fffbf0;
}

.报价体系锁定 strong {
  color: #755200;
  font-size: 10px;
}

.报价体系锁定 span {
  color: #8a7650;
  font-size: 9px;
}

.报价方式切换 {
  margin-left: auto;
}

.报价方式项 {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) 16px;
  align-items: center;
  gap: 7px;
  min-width: 160px;
  min-height: 43px;
  padding: 5px 8px;
  border: 1px solid #dce7f3;
  border-radius: 9px;
  background: #ffffff;
  color: #34506d;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}

.报价方式项:hover {
  border-color: #9fc0ee;
  background: #f8fbff;
}

.报价方式项.active {
  border-color: #3b74da;
  background: linear-gradient(135deg, #f4f8ff, #e9f2ff);
  box-shadow: 0 3px 9px rgba(47, 105, 237, 0.12);
}

.报价方式图标 {
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: 7px;
  background: #f1f5fa;
  color: #3d6592;
  font-size: 10px;
  font-weight: 700;
}

.报价方式项.active .报价方式图标 {
  background: #dfeeff;
  color: #245eb5;
}

.报价方式勾选 {
  display: grid;
  width: 16px;
  height: 16px;
  place-items: center;
  border-radius: 50%;
  background: #2f69ed;
  color: #ffffff;
  font-size: 9px;
  font-weight: 700;
}

.维保模式提示 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-left: auto;
  padding: 7px 10px;
  border: 1px solid #e7d8a8;
  border-radius: 8px;
  background: #fffbf0;
}

.维保模式提示 strong {
  color: #745000;
  font-size: 10px;
}

.维保模式提示 span {
  color: #856f43;
  font-size: 9px;
}

.维保订单提示 {
  padding: 7px 10px;
}

.维保订单提示 p {
  font-size: 10px;
}

.报价工作台三栏 {
  display: grid;
  grid-template-areas:
    "大类 目录"
    "汇总 汇总";
  grid-template-columns: 216px minmax(0, 1fr);
  grid-template-rows: clamp(350px, calc(100vh - 650px), 500px) 240px;
  min-height: 0;
  align-items: stretch;
  gap: 12px;
}

.报价大类栏,
.报价目录栏,
.报价汇总栏 {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
}

.报价工作台三栏 > .panel {
  margin-top: 0 !important;
}

.报价大类栏 {
  grid-area: 大类;
}

.报价目录栏 {
  grid-area: 目录;
}

.报价汇总栏 {
  display: grid;
  grid-area: 汇总;
  grid-template-areas:
    "汇总头 汇总头 汇总头"
    "对象 清单 结算";
  grid-template-columns: 300px minmax(0, 1fr) 430px;
  grid-template-rows: auto minmax(0, 1fr);
  height: 240px;
}

.报价汇总栏 > .报价栏头 {
  grid-area: 汇总头;
  padding: 10px 14px;
}

.报价对象区 {
  display: flex;
  grid-area: 对象;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 7px;
  padding: 9px 12px;
  overflow-y: auto;
  border-right: 1px solid #e4eef9;
  background: #fbfdff;
}

.报价结算区 {
  display: flex;
  grid-area: 结算;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  border-left: 1px solid #dfeaf6;
  background: #f8fbff;
}

.报价栏头 {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 13px;
  border-bottom: 1px solid #e6eff9;
  background: #ffffff;
}

.报价栏头 > div {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.报价栏头 h2 {
  margin: 0;
  color: #1f3d5d;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
}

.报价栏头 small {
  overflow: hidden;
  color: #8799ab;
  font-size: 9px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价栏计数,
.报价区段状态,
.报价方式徽标 {
  flex: 0 0 auto;
  padding: 3px 8px;
  border: 1px solid #d5e5f6;
  border-radius: 999px;
  background: #f7fbff;
  color: #4272a8;
  font-size: 9px;
  font-weight: 700;
  white-space: nowrap;
}

.套餐选择状态 {
  display: flex;
  align-items: center;
  gap: 6px;
}

.套餐取消按钮 {
  min-height: 26px;
  padding: 0 9px;
  border-color: #d8e4f2;
  color: #5f7892;
  font-size: 9px;
}

.报价方式徽标 {
  border-color: #bfd8fb;
  background: #eaf4ff;
  color: #1b5ca9;
}

.报价大类搜索 {
  flex: 0 0 auto;
  padding: 9px 10px;
  border-bottom: 1px solid #edf3fa;
  background: #fbfdff;
}

.报价大类搜索 .form-control {
  width: 100%;
  min-height: 30px;
  font-size: 10px;
}

.报价大类列表 {
  display: grid;
  min-height: 0;
  flex: 1;
  align-content: start;
  gap: 6px;
  padding: 9px;
  overflow-y: auto;
}

.报价大类项 {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto 12px;
  align-items: center;
  gap: 7px;
  min-height: 52px;
  padding: 7px 8px;
  border: 1px solid #e1ebf6;
  border-radius: 9px;
  background: #ffffff;
  color: #34506d;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}

.报价大类项:hover {
  border-color: #a8c8f2;
  background: #f9fcff;
}

.报价大类项.active {
  border-color: #3f79df;
  background: linear-gradient(135deg, #f3f8ff, #eaf3ff);
  box-shadow: 0 3px 9px rgba(47, 105, 237, 0.1);
}

.报价大类图标 {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border-radius: 8px;
  background: #eef5ff;
  font-size: 14px;
}

.报价大类文案 {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.报价大类文案 strong {
  overflow: hidden;
  color: #294761;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价大类文案 small {
  overflow: hidden;
  color: #8b9cac;
  font-size: 8px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价大类已选 {
  color: #2f69c9;
  font-size: 8px;
  font-weight: 700;
  white-space: nowrap;
}

.报价大类箭头 {
  color: #4d83d2;
  font-size: 9px;
}

.大类空提示 {
  margin: 2px 3px;
}

.报价目录滚动 {
  display: grid;
  min-height: 0;
  flex: 1;
  align-content: start;
  gap: 10px;
  padding: 10px;
  overflow-y: auto;
}

/* 功能目录必须由外层统一滚动；模块卡片自身裁切会让下半部分功能无法访问。 */
.目录选品区 {
  overflow: visible;
}

.报价目录操作 {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
}

.硬件目录开关 {
  min-height: 28px;
  padding: 0 9px;
  font-size: 9px;
  white-space: nowrap;
}

.套餐选择区精简,
.目录选品区,
.套餐硬件摘要,
.硬件选择区 {
  overflow: hidden;
  border: 1px solid #dce8f5;
  border-radius: 11px;
  background: #ffffff;
}

.目录选品区 {
  overflow: visible;
}

.套餐选择区精简 {
  padding: 9px;
}

.报价区段头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 9px;
  padding: 0 1px 8px;
}

.报价区段头 > div {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.报价区段头 strong {
  color: #294761;
  font-size: 11px;
  font-weight: 700;
}

.报价区段头 span {
  color: #899bac;
  font-size: 9px;
}

.套餐横滑列表 {
  display: flex;
  gap: 7px;
  padding: 1px 1px 4px;
  overflow-x: auto;
  scrollbar-width: thin;
}

.套餐精简卡片 {
  display: grid;
  min-width: 224px;
  flex: 0 0 224px;
  gap: 5px;
  padding: 7px;
  border: 1px solid #e0eaf6;
  border-radius: 9px;
  background: #fbfdff;
}

.套餐精简卡片.active {
  border-color: #4b7fe2;
  background: linear-gradient(135deg, #f5f9ff, #eaf3ff);
}

.套餐精简主体 {
  display: grid;
  grid-template-columns: 27px minmax(0, 1fr) auto;
  align-items: center;
  gap: 7px;
  padding: 0;
  border: 0;
  background: transparent;
  color: #34506d;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.套餐精简图标 {
  display: grid;
  width: 27px;
  height: 27px;
  place-items: center;
  border-radius: 7px;
  background: #fff3d8;
  color: #866000;
  font-size: 10px;
  font-weight: 700;
}

.套餐精简文案 {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.套餐精简文案 strong {
  overflow: hidden;
  color: #294761;
  font-size: 10px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.套餐精简文案 small {
  color: #8a9bac;
  font-size: 8px;
  white-space: nowrap;
}

.套餐精简状态 {
  padding: 2px 6px;
  border-radius: 999px;
  background: #eef3f9;
  color: #75889b;
  font-size: 8px;
  font-weight: 700;
}

.套餐精简卡片.active .套餐精简状态 {
  background: #2f69ed;
  color: #ffffff;
}

.套餐详情按钮 {
  justify-self: start;
  padding: 0;
  border: 0;
  background: transparent;
  color: #2f69c9;
  font: inherit;
  font-size: 8px;
  font-weight: 700;
  cursor: pointer;
}

.套餐摘要素材,
.套餐硬件标签 {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.套餐摘要素材 span,
.套餐硬件标签 span {
  max-width: 100%;
  overflow: hidden;
  padding: 2px 5px;
  border: 1px solid #e1eaf4;
  border-radius: 4px;
  background: #f7faff;
  color: #71869a;
  font-size: 8px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.目录选品头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 10px;
  border: 1px solid #cfe2fa;
  border-radius: 10px;
  background: linear-gradient(120deg, #f5f9ff, #ebf4ff);
}

.目录选品标题 {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.目录选品图标 {
  display: grid;
  width: 29px;
  height: 29px;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 8px;
  background: #ffffff;
  font-size: 14px;
}

.目录选品标题 > div {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.目录选品标题 strong {
  color: #245ba4;
  font-size: 12px;
  font-weight: 700;
}

.目录选品标题 small {
  color: #7691ad;
  font-size: 9px;
}

.目录模块列表 {
  display: grid;
  gap: 8px;
  padding-top: 9px;
}

.目录模块卡片 {
  display: grid;
  gap: 7px;
  padding: 8px 9px;
  border: 1px solid #e1ebf6;
  border-radius: 9px;
  background: #fcfdff;
}

.目录模块头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.目录模块头 strong {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 5px;
  overflow: hidden;
  color: #2d4b69;
  font-size: 10px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.目录模块头 > span {
  flex: 0 0 auto;
  color: #8a9daf;
  font-size: 8px;
}

.功能选择网格 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.功能选择项 {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: center;
  gap: 9px;
  min-height: 52px;
  padding: 8px 10px;
  border: 1px solid #e5edf6;
  border-radius: 6px;
  background: #ffffff;
  color: #36536f;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.16s ease,
    background 0.16s ease,
    box-shadow 0.16s ease;
}

.功能选择项:hover:not(:disabled) {
  border-color: #a8c8ef;
  background: #fbfdff;
}

.功能选择项.已选 {
  border-color: #d7e8fb;
  background: #eef6ff;
}

.功能选择项.锁定 {
  cursor: default;
}

.功能选择项:disabled {
  opacity: 1;
}

.功能选择勾选 {
  display: grid;
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid #cbd9e7;
  border-radius: 3px;
  background: #ffffff;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
}

.功能选择项.已选 .功能选择勾选,
.硬件选择项.已选 .功能选择勾选 {
  border-color: #2f69ed;
  background: #2f69ed;
  color: #ffffff;
}

.功能选择文案 {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.功能选择文案 strong {
  overflow: hidden;
  color: #304b66;
  font-size: 11px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.功能选择文案 small {
  overflow: hidden;
  color: #8a9caf;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.套餐硬件摘要 {
  padding: 9px 10px;
}

.套餐硬件摘要 > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 7px;
}

.套餐硬件摘要 strong {
  color: #2d4b69;
  font-size: 10px;
}

.套餐硬件摘要 header span {
  color: #8b9cac;
  font-size: 8px;
}

.硬件选择区 {
  padding: 9px 10px;
}

.硬件选择网格 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.硬件选择项 {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  padding: 7px;
  border: 1px solid #e1eaf5;
  border-radius: 8px;
  background: #ffffff;
  color: #36536f;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.硬件选择项.已选 {
  border-color: #bcd7fb;
  background: #eff7ff;
}

.硬件选择项 > span:last-child {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.硬件选择项 strong {
  overflow: hidden;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.硬件选择项 small {
  color: #8b9dae;
  font-size: 8px;
}

.报价对象摘要 {
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px 10px;
  margin: 0;
  padding: 8px 9px;
  border: 1px solid #dbe8f6;
  border-radius: 9px;
  background: #ffffff;
}

.报价对象摘要 > div {
  display: grid;
  min-width: 0;
  gap: 1px;
}

.报价对象摘要 > div.全宽 {
  grid-column: 1 / -1;
}

.报价对象摘要 span {
  color: #91a2b3;
  font-size: 7.5px;
}

.报价对象摘要 strong {
  overflow: hidden;
  color: #315274;
  font-size: 9.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价对象摘要 .全宽 strong {
  white-space: normal;
}

.报价对象区 .报价历史提示 {
  margin: 0;
  padding: 7px 9px;
  border: 1px solid #f2d58a;
  border-radius: 8px;
  font-size: 8px;
  line-height: 1.5;
}

.报价已选滚动 {
  display: block;
  grid-area: 清单;
  min-height: 0;
  padding: 9px 12px;
  overflow-y: auto;
  background: #ffffff;
}

.报价已选分组 {
  overflow: hidden;
  border: 1px solid #e3edf7;
  border-radius: 9px;
  background: #ffffff;
}

.报价已选分组 + .报价已选分组 {
  margin-top: 7px;
}

.报价已选分组头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-bottom: 1px solid #edf3fa;
  background: #f8fbff;
}

.报价已选分组头 > div {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 6px;
}

.报价已选分组头 strong {
  color: #355372;
  font-size: 9px;
}

.报价已选分组头 span {
  overflow: hidden;
  color: #7c93a9;
  font-size: 8px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价已选分组头 small {
  flex: 0 0 auto;
  color: #8b9daf;
  font-size: 8px;
}

.报价已选项 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto 18px;
  align-items: center;
  gap: 5px;
  padding: 6px 7px;
  border-bottom: 1px dashed #e4edf7;
}

.报价已选项:last-child {
  border-bottom: 0;
}

.报价已选名称 {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 5px;
}

.报价已选名称 strong {
  overflow: hidden;
  max-width: 100%;
  color: #315274;
  font-size: 9.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价已选名称 small {
  width: 100%;
  overflow: hidden;
  color: #94a5b6;
  font-size: 8px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价已选标签 {
  padding: 1px 5px;
  border-radius: 999px;
  background: #eaf3ff;
  color: #356ba9;
  font-size: 7px;
  font-weight: 700;
}

.报价已选数量 {
  display: flex;
  align-items: center;
  gap: 3px;
  color: #6d8298;
  font-size: 8px;
  white-space: nowrap;
}

.报价已选数量 .步进按钮 {
  width: 21px;
  height: 21px;
  font-size: 11px;
}

.报价已选数量 .数量输入框 {
  width: 44px;
  min-height: 22px;
  padding: 1px 3px;
  font-size: 9px;
  text-align: right;
}

.报价已选金额 {
  display: grid;
  justify-items: end;
  gap: 1px;
  min-width: 72px;
  white-space: nowrap;
}

.报价已选金额 strong {
  color: #245caa;
  font-family: "Times New Roman", serif;
  font-size: 9.5px;
}

.报价已选金额 span {
  color: #93a4b5;
  font-size: 7px;
}

.报价已选移除 {
  display: grid;
  width: 18px;
  height: 18px;
  place-items: center;
  padding: 0;
  border: 1px solid #efd9d9;
  border-radius: 5px;
  background: #fffafa;
  color: #b36b6b;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}

.报价价格构成 {
  grid-column: 1 / -1;
  margin-top: 2px;
  padding: 5px 7px;
  border-radius: 6px;
  background: #f8fbff;
}

.报价价格构成 summary {
  color: #6d8baa;
  font-size: 8px;
  cursor: pointer;
}

.报价价格构成 > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 3px;
  color: #8298ad;
  font-size: 8px;
}

.报价价格构成 strong {
  color: #3e648c;
  font-size: 8px;
}

.报价越档提示 {
  grid-column: 1 / -1;
  margin: 1px 0 0;
  padding: 4px 6px;
  border-radius: 5px;
  background: #fff8e7;
  color: #9a6a00;
  font-size: 8px;
  line-height: 1.4;
}

.报价金额区 {
  display: grid;
  min-height: 0;
  flex: 1 1 auto;
  gap: 5px;
  padding: 9px 12px 6px;
  overflow-y: auto;
  border-top: 0;
  background: #f8fbff;
}

.报价价格分档 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.报价价格分档 > div {
  display: grid;
  gap: 1px;
  min-width: 0;
  padding: 4px 5px;
  border: 1px solid #e0eaf5;
  border-radius: 7px;
  background: #ffffff;
}

.报价价格分档 > div.重点 {
  border-color: #c5dcf9;
  background: #f1f8ff;
}

.报价价格分档 span {
  color: #8da0b2;
  font-size: 7px;
  white-space: nowrap;
}

.报价价格分档 strong {
  overflow: hidden;
  color: #315274;
  font-family: "Times New Roman", serif;
  font-size: 8.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价价格分档 > div.重点 strong {
  color: #1b5cab;
}

.报价总额 {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 8px;
  border: 1px solid #cfe2fb;
  border-radius: 8px;
  background: linear-gradient(135deg, #edf6ff, #ffffff);
}

.报价总额 span {
  color: #5f7d9a;
  font-size: 9px;
  font-weight: 700;
}

.报价总额 strong {
  color: #1559b7;
  font-family: "Times New Roman", serif;
  font-size: 18px;
  line-height: 1;
  white-space: nowrap;
}

.报价总额.待定价说明 strong {
  color: #9a6400;
  font-size: 14px;
}

.报价金额说明 {
  margin: 0;
  color: #8ba0b6;
  font-size: 7.5px;
  line-height: 1.45;
}

.报价辅助详情 {
  padding: 5px 7px;
  border-radius: 7px;
  background: #f6faff;
}

.报价辅助详情 summary {
  color: #5f7fa0;
  font-size: 8px;
  font-weight: 700;
  cursor: pointer;
}

.报价辅助详情 .quote-summary-lines {
  gap: 4px;
  margin-top: 5px;
}

.报价辅助详情 .quote-summary-lines > div {
  color: #8297aa;
  font-size: 8px;
}

.报价辅助详情 .quote-summary-lines strong {
  color: #355777;
  font-size: 8px;
}

.报价命中说明 {
  display: grid;
  gap: 3px;
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px dashed #dce8f5;
}

.报价命中说明 p {
  margin: 0;
  color: #6282a1;
  font-size: 8px;
  line-height: 1.45;
}

.报价汇总动作 {
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: 1fr 1.2fr;
  gap: 7px;
  padding: 7px 12px 9px;
  border-top: 1px solid #e4eef9;
  background: #ffffff;
}

.报价汇总动作 .button {
  min-height: 32px;
  font-size: 10px;
}

/* R44：报价单改为上中下纵向结构，已选模块与价格全部展开，不再使用折叠和内部滚动。 */
.报价工作台三栏 {
  grid-template-rows: clamp(350px, calc(100vh - 650px), 500px) auto;
}

.报价汇总栏 {
  display: flex;
  height: auto;
  min-height: 0;
  flex-direction: column;
  overflow: visible;
}

.报价汇总栏 > .报价栏头 {
  padding: 12px 16px;
  background: linear-gradient(120deg, #ffffff, #f6faff);
}

.报价对象区 {
  display: grid;
  flex: 0 0 auto;
  gap: 8px;
  padding: 12px 16px;
  overflow: visible;
  border-right: 0;
  border-bottom: 1px solid #e4eef9;
  background: #fbfdff;
}

.报价对象摘要 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 16px;
  padding: 0;
  border: 0;
  background: transparent;
}

.报价对象摘要 > div {
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #e1ebf6;
  border-radius: 9px;
  background: #ffffff;
}

.报价对象摘要 span {
  color: #8b9db0;
  font-size: 10px;
}

.报价对象摘要 strong {
  color: #294d72;
  font-size: 12px;
  font-weight: 700;
  white-space: normal;
}

.报价对象附加 {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.报价对象附加 span {
  padding: 3px 8px;
  border: 1px solid #dce8f6;
  border-radius: 999px;
  background: #f5faff;
  color: #5f7e9e;
  font-size: 10px;
}

.报价已选滚动 {
  display: block;
  min-height: 0;
  padding: 12px 16px 16px;
  overflow: visible;
  background: #f7fbff;
}

.报价已选分组 {
  border: 1px solid #dce8f5;
  border-radius: 11px;
  background: #ffffff;
}

.报价已选分组 + .报价已选分组 {
  margin-top: 10px;
}

.报价已选分组头 {
  padding: 9px 12px;
  background: #f8fbff;
}

.报价已选分组头 strong {
  font-size: 12px;
}

.报价已选分组头 span,
.报价已选分组头 small {
  font-size: 10px;
}

.报价已选卡片网格 {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
  padding: 2px 12px 6px;
}

.报价已选行 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  min-width: 0;
  min-height: 54px;
  padding: 8px 4px;
  border-bottom: 1px dashed #e5edf7;
  background: transparent;
  transition: background 0.16s ease;
}

.报价已选行:last-child {
  border-bottom: 0;
}

.报价已选行:hover {
  background: #f9fcff;
}

.报价已选行名称 {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.报价已选行标题 {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 7px;
}

.报价已选行标题 strong {
  overflow: hidden;
  color: #274b6f;
  font-size: 12px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价已选行名称 small {
  overflow: hidden;
  color: #8da0b2;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价已选行操作 {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 16px;
}

.报价已选行操作 .报价已选数量 {
  gap: 5px;
  font-size: 9px;
}

.报价已选行操作 .报价已选数量 .步进按钮 {
  width: 24px;
  height: 24px;
  font-size: 12px;
}

.报价已选行操作 .报价已选数量 .数量输入框 {
  width: 50px;
  min-height: 25px;
  padding: 2px 5px;
  font-size: 10px;
}

.报价已选行金额 {
  display: grid;
  min-width: 140px;
  justify-items: end;
  gap: 1px;
}

.报价已选行金额 small {
  color: #91a3b5;
  font-size: 9px;
}

.报价已选行金额 strong {
  color: #1759ad;
  font-family: "Times New Roman", serif;
  font-size: 14px;
  white-space: nowrap;
}

.报价已选移除占位 {
  display: block;
  width: 18px;
  height: 18px;
}

.报价结算区 {
  flex: 0 0 auto;
  overflow: visible;
  border-left: 0;
  border-top: 1px solid #dfeaf6;
  background: #ffffff;
}

.报价底部指标 {
  display: grid;
  grid-template-columns: 1.08fr 1fr 1fr;
  gap: 10px;
  padding: 12px 16px 10px;
  background: #f8fbff;
}

.报价指标卡 {
  display: flex;
  min-width: 0;
  min-height: 126px;
  flex-direction: column;
  gap: 6px;
  padding: 11px 12px;
  border: 1px solid #dce8f6;
  border-radius: 11px;
  background: #ffffff;
}

.报价指标卡-总额 {
  border-color: #c6dcf8;
  background: linear-gradient(135deg, #f2f8ff, #ffffff);
}

.报价指标卡-友商 {
  border-color: #f0dfb9;
  background: linear-gradient(135deg, #fffaf0, #ffffff);
}

.报价指标卡 header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.报价指标卡 header span {
  color: #315274;
  font-size: 11px;
  font-weight: 700;
}

.报价指标卡 header small {
  color: #8da0b2;
  font-size: 9px;
}

.报价指标卡 > strong {
  color: #1559b7;
  font-family: "Times New Roman", serif;
  font-size: 22px;
  line-height: 1.1;
}

.报价指标卡-友商 > strong {
  color: #a66100;
}

.报价指标卡-人天 > strong {
  color: #27624d;
  font-size: 20px;
}

.报价指标卡.待定价说明 > strong {
  color: #9a6400;
  font-size: 18px;
}

.报价指标卡 > p {
  margin: 0;
  color: #74899d;
  font-size: 10px;
  line-height: 1.45;
}

.报价指标加载中,
.报价指标空值 {
  font-family: inherit !important;
  font-size: 16px !important;
}

.报价指标空值 {
  color: #8c9cac !important;
}

.报价指标细分 {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: auto;
}

.报价指标细分 span {
  padding: 2px 6px;
  border: 1px solid #e2ebf5;
  border-radius: 5px;
  background: #fbfdff;
  color: #8195a8;
  font-size: 9px;
}

.报价指标细分 b {
  color: #43698d;
  font-family: "Times New Roman", serif;
  font-weight: 700;
}

.报价指标脚注 {
  color: #a0adba;
  font-size: 9px;
}

.报价依据条 {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  padding: 2px 16px 8px;
  color: #758a9f;
  font-size: 9px;
  line-height: 1.45;
}

.报价依据条 span:not(:last-child)::after {
  margin-left: 12px;
  color: #c7d4e1;
  content: "·";
}

.报价结算区 .报价金额说明 {
  padding: 0 16px 9px;
  color: #8ba0b6;
  font-size: 9px;
}

.报价汇总动作 {
  padding: 9px 16px 12px;
}

.报价单打印内容 {
  display: none;
}

@media (max-width: 1360px) {
  .报价工作台三栏 {
    grid-template-columns: 200px minmax(0, 1fr);
    grid-template-rows: clamp(350px, calc(100vh - 620px), 480px) auto;
  }

  .报价汇总栏 {
    height: auto;
  }

  .报价方式项 {
    min-width: 148px;
  }

  .关联商机字段 {
    min-width: 260px;
  }
}

@media (max-width: 1180px) {
  .报价基础设置,
  .报价设置次级 {
    flex-wrap: wrap;
  }

  .报价价格依据,
  .报价方式切换 {
    margin-left: 0;
  }

  .报价工作台三栏 {
    grid-template-columns: 184px minmax(0, 1fr);
    grid-template-rows: 520px auto;
  }

  .报价汇总栏 {
    height: auto;
  }

  .报价已选卡片网格 {
    grid-template-columns: minmax(0, 1fr);
  }

  .报价底部指标 {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 960px) {
  .报价工作台三栏 {
    grid-template-rows: minmax(420px, 1fr) auto;
  }

  .报价汇总栏 {
    display: flex;
    height: auto;
  }

  .报价对象区,
  .报价结算区 {
    border-right: 0;
    border-left: 0;
  }

  .报价对象区 {
    border-bottom: 1px solid #e4eef9;
  }

  .报价结算区 {
    border-top: 1px solid #e4eef9;
  }
}

@media print {
  :global(body) * {
    visibility: hidden !important;
  }

  .报价单打印内容,
  .报价单打印内容 * {
    visibility: visible !important;
  }

  .报价单打印内容 {
    display: block !important;
    position: absolute;
    inset: 0 auto auto 0;
    width: 100%;
    padding: 0;
    background: #ffffff;
  }

  .报价单打印内容 .quote-document {
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
}

@media (max-width: 1360px) {
  .vui .quote-builder-layout {
    grid-template-columns: 270px minmax(0, 1fr) 310px;
  }
}

@media (max-width: 1180px) {
  .vui .quote-builder-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .vui .quote-builder-side,
  .vui .quote-builder-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    align-items: start;
  }
}

@media (max-width: 840px) {
  .报价方式顶部面板 .quote-mode-grid,
  .quote-package-grid,
  .quote-category-grid,
  .vui .quote-builder-side,
  .vui .quote-builder-summary {
    grid-template-columns: minmax(0, 1fr);
  }

  .quote-choice-head,
  .quote-catalog-toolbar,
  .已选软件分组头 {
    align-items: stretch;
    flex-direction: column;
  }

  .quote-choice-meta,
  .quote-catalog-toolbar > span {
    align-self: flex-start;
  }

  .quote-catalog-detail-head {
    grid-template-columns: 30px minmax(0, 1fr);
  }

  .quote-catalog-detail-count {
    grid-column: 1 / -1;
    justify-self: start;
  }
}

/* 报价页最终版：目录对齐快速报价器，报价单对齐 V2 汇总结构。 */
.报价V2工作台 {
  grid-template-rows: clamp(610px, calc(100vh - 390px), 720px) auto;
  gap: 12px;
}

.报价快速大类栏 {
  overflow: hidden;
  border-color: #dfeaf7;
  background: #f8fbff;
}

.报价快速大类栏 > .报价栏头 {
  display: none;
}

.报价快速大类栏 .报价大类列表 {
  gap: 2px;
  padding: 14px 10px 18px;
  overflow-x: hidden;
}

.报价快速大类栏 .报价大类项 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  width: 100%;
  min-height: 36px;
  align-items: start;
  gap: 8px;
  padding: 8px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #42607f;
  font-size: 12px;
  text-align: left;
}

.报价快速大类栏 .报价大类项:hover,
.报价快速大类栏 .报价大类项.active {
  background: #e9f3ff;
  color: #1559b7;
  box-shadow: none;
}

.报价快速大类栏 .报价大类项.active {
  font-weight: 700;
}

.报价快速大类栏 .报价大类项 > span {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
  line-height: 1.45;
}

.报价快速大类栏 .报价大类项 > small {
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(220, 235, 252, 0.8);
  color: #7893ae;
  font-size: 10px;
  font-weight: 400;
  text-align: center;
}

.报价快速模块区 {
  border-color: #dfeaf7;
  background: #ffffff;
}

.报价快速模块区 .报价目录头 {
  min-height: 58px;
  padding: 10px 14px;
  background: #ffffff;
}

.报价快速模块区 .报价目录操作 {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: nowrap;
  justify-content: flex-end;
}

.报价快速搜索 {
  display: block;
  width: min(300px, 32vw);
  min-width: 190px;
}

.报价快速搜索 .form-control {
  width: 100%;
  min-height: 32px;
  padding: 0 10px;
  border-color: #cddff2;
  border-radius: 9px;
  background: #fbfdff;
  font-size: 11px;
}

.报价快速模块区 .报价目录滚动 {
  display: block;
  min-width: 0;
  gap: 0;
  padding: 12px 14px 16px;
  overflow-x: hidden;
  overflow-y: auto;
}

.报价快速模块区 .套餐选择区精简 {
  margin-bottom: 10px;
  padding: 9px 10px;
  border: 1px solid #e1ecf8;
  border-radius: 10px;
  background: #fbfdff;
}

.报价快速模块区 .目录选品区 {
  border: 0;
  border-radius: 0;
  background: transparent;
}

.报价快速模块区 .目录模块列表 {
  gap: 12px;
  padding-top: 0;
}

.报价快速模块区 .目录模块卡片 {
  gap: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e1ecf8;
  border-radius: 11px;
  background: #ffffff;
}

.报价快速模块区 .目录模块头 {
  min-height: 40px;
  padding: 9px 12px;
  border-bottom: 1px solid #edf4fb;
  background: #f9fcff;
}

.目录模块全选 {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
  color: #29466a;
  font-size: 13px;
}

.目录模块全选 input {
  margin: 0;
  accent-color: #2f69ed;
}

.目录模块全选 strong {
  overflow: hidden;
  font-size: 13px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价快速模块区 .目录模块头 > span {
  color: #8298af;
  font-size: 10px;
}

.报价快速模块区 .功能选择网格 {
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0 10px;
  padding: 4px 12px 8px;
}

.报价快速模块区 .功能选择项 {
  display: flex;
  min-height: 0;
  align-items: flex-start;
  gap: 6px;
  padding: 5px 4px;
  border: 0;
  border-radius: 8px;
  background: transparent;
}

.报价快速模块区 .功能选择项:hover:not(:disabled) {
  border: 0;
  background: #f2f8ff;
}

.报价快速模块区 .功能选择项.已选 {
  border: 0;
  background: #f4f9ff;
}

.报价快速模块区 .功能选择勾选 {
  width: 14px;
  height: 14px;
  margin-top: 1px;
  border-radius: 3px;
  font-size: 9px;
}

.报价快速模块区 .功能选择文案 {
  gap: 2px;
}

.报价快速模块区 .功能选择文案 strong {
  font-size: 11px;
  font-weight: 600;
}

.报价快速模块区 .功能选择文案 small {
  color: #8aa0b8;
  font-size: 9px;
}

.报价快速模块区 .硬件选择区,
.报价快速模块区 .套餐硬件摘要 {
  margin-top: 10px;
}

.报价V2汇总面板 {
  display: flex;
  height: auto;
  min-height: 0;
  flex-direction: column;
  overflow: visible;
  border-color: #dce8f5;
}

.报价V2汇总面板 > .报价栏头 {
  padding: 12px 16px;
  background: linear-gradient(120deg, #ffffff, #f6faff);
}

.报价V2汇总面板 .报价对象区 {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 14px;
  padding: 10px 16px;
  overflow: visible;
  border-right: 0;
  border-bottom: 1px solid #e4eef9;
  background: #fbfdff;
}

.报价V2汇总面板 .报价对象摘要 {
  display: grid;
  width: 100%;
  min-width: 0;
  flex: 1;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  padding: 0;
  border: 0;
  background: transparent;
}

.报价V2汇总面板 .报价对象摘要 > div {
  min-width: 160px;
  flex: 1;
  gap: 2px;
  padding: 0 16px;
  border: 0;
  border-left: 1px solid #e3edf8;
  border-radius: 0;
  background: transparent;
}

.报价V2汇总面板 .报价对象摘要 > div:first-child {
  padding-left: 0;
  border-left: 0;
}

.报价V2汇总面板 .报价对象摘要 span {
  color: #8b9db0;
  font-size: 10px;
}

.报价V2汇总面板 .报价对象摘要 strong {
  color: #294d72;
  font-size: 12px;
  font-weight: 700;
  white-space: normal;
}

.报价V2汇总面板 .报价对象附加 {
  flex: 0 0 auto;
  justify-content: flex-end;
  gap: 6px;
}

.报价V2汇总体 {
  display: block;
  min-height: 0;
  padding: 12px 16px 14px;
  overflow: visible;
  background: #f7fbff;
}

.报价V2分区 {
  overflow: hidden;
  border: 1px solid #e3e9ef;
  border-radius: 10px;
  background: #ffffff;
}

.报价V2分区 + .报价V2分区 {
  margin-top: 10px;
}

.报价V2分区-套餐 {
  border-color: #cfe1f8;
  background: #fbfdff;
}

.报价V2分区-硬件 {
  border-color: #f0dfc8;
  background: #fffdfa;
}

.报价V2分区头 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-bottom: 1px solid #edf2f7;
  background: #fafcff;
}

.报价V2分区头 > div {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 10px;
}

.报价V2分区头 strong {
  color: #315274;
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.报价V2分区头 span {
  overflow: hidden;
  color: #8498ab;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价V2分区头 small {
  flex: 0 0 auto;
  color: #8b9daf;
  font-size: 10px;
}

.报价V2行 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px 150px 24px;
  align-items: center;
  gap: 14px;
  min-height: 46px;
  padding: 7px 12px;
  border-bottom: 1px solid #f1f4f7;
}

.报价V2行:last-child {
  border-bottom: 0;
}

.报价V2行:hover {
  background: #fbfdff;
}

.报价V2名称 {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.报价V2名称 strong {
  overflow: hidden;
  color: #274b6f;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价V2名称 small {
  overflow: hidden;
  color: #8da0b2;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价V2数量 {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  color: #6d8298;
  font-size: 10px;
  white-space: nowrap;
}

.报价V2数量 .步进按钮 {
  width: 24px;
  height: 24px;
  font-size: 12px;
}

.报价V2数量 .数量输入框 {
  width: 54px;
  min-height: 26px;
  padding: 2px 5px;
  font-size: 10px;
  text-align: right;
}

.报价V2金额 {
  display: grid;
  justify-items: end;
  gap: 1px;
  min-width: 0;
  white-space: nowrap;
}

.报价V2金额 small {
  color: #91a3b5;
  font-size: 9px;
}

.报价V2金额 strong {
  color: #1759ad;
  font-family: "Times New Roman", serif;
  font-size: 14px;
}

.报价V2金额 > span {
  color: #6c7f91;
  font-size: 11px;
}

.报价V2移除 {
  display: grid;
  width: 22px;
  height: 22px;
  place-items: center;
  padding: 0;
  border: 1px solid #efd9d9;
  border-radius: 5px;
  background: #fffafa;
  color: #b36b6b;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.报价V2移除占位 {
  display: block;
  width: 22px;
  height: 22px;
}

.报价V2结算区 {
  flex: 0 0 auto;
  gap: 10px;
  padding: 12px 16px 14px;
  overflow: visible;
  border-left: 0;
  border-top: 1px solid #dfeaf6;
  background: #ffffff;
}

.报价V2总额框 {
  width: min(640px, 100%);
  margin-left: auto;
  padding: 10px 14px;
  border: 2px solid #2f69ed;
  border-radius: 10px;
  background: #ffffff;
}

.报价V2总额行 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 5px 0;
  color: #4f677f;
  font-size: 12px;
}

.报价V2总额行 strong {
  color: #264a6d;
  font-family: "Times New Roman", serif;
  font-size: 13px;
}

.报价V2总额行.grand {
  margin-top: 4px;
  padding-top: 10px;
  border-top: 2px solid #2f69ed;
  color: #20364f;
  font-size: 14px;
  font-weight: 700;
}

.报价V2总额行.grand strong {
  color: #1559b7;
  font-size: 22px;
  line-height: 1;
}

.报价V2总额框.待定价说明 .grand strong {
  color: #9a6400;
  font-family: inherit;
  font-size: 18px;
}

.报价V2渠道参考 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.报价V2渠道参考 > div {
  display: grid;
  gap: 4px;
  padding: 8px 10px;
  border: 1px solid #dce8f6;
  border-radius: 8px;
  background: #f8fbff;
}

.报价V2渠道参考 span {
  color: #8195a8;
  font-size: 9px;
}

.报价V2渠道参考 strong {
  color: #416789;
  font-family: "Times New Roman", serif;
  font-size: 13px;
}

.报价V2调价卡 {
  display: grid;
  width: 100%;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid #d7e5f5;
  border-radius: 10px;
  background: #f8fbff;
}

.报价V2调价头 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.报价V2调价头 > div {
  display: grid;
  gap: 2px;
}

.报价V2调价头 strong {
  color: #274b6f;
  font-size: 13px;
  font-weight: 700;
}

.报价V2调价头 small {
  color: #8296a9;
  font-size: 9px;
}

.报价V2调价状态 {
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid #d4e2f1;
  border-radius: 999px;
  background: #fff;
  color: #6f8498;
  font-size: 9px;
}

.报价V2调价状态.已调整 {
  border-color: #efd39a;
  background: #fff8e8;
  color: #9a6400;
}

.报价V2调价区间 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.报价V2调价区间 > div {
  display: grid;
  min-width: 0;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid #e1ebf6;
  border-radius: 7px;
  background: #fff;
}

.报价V2调价区间 span {
  color: #8195a8;
  font-size: 9px;
}

.报价V2调价区间 b {
  overflow: hidden;
  color: #315a80;
  font-family: "Times New Roman", serif;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.报价V2调价口径 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 12px;
  padding: 7px 9px;
  border: 1px solid #dce8f6;
  border-radius: 7px;
  background: #f7fbff;
}

.报价V2调价口径 > div {
  display: flex;
  min-width: 0;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.报价V2调价口径 span,
.报价V2调价口径 small {
  color: #74899d;
  font-size: 9px;
}

.报价V2调价口径 b {
  color: #1f5d9f;
  font-family: "Times New Roman", serif;
  font-size: 11px;
  text-align: right;
}

.报价V2调价口径 small {
  grid-column: 1 / -1;
  line-height: 1.5;
}

.报价V2调价口径 small.报价V2调价历史提示 {
  padding: 5px 7px;
  border-radius: 5px;
  background: #fff7e6;
  color: #8a5a12;
}

.报价V2调价不可用 {
  margin: 0;
  padding: 7px 9px;
  border: 1px dashed #e2cfa7;
  border-radius: 7px;
  background: #fffaf0;
  color: #8c6a23;
  font-size: 10px;
}

.报价V2调价快捷 {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.报价V2调价快捷 button {
  padding: 5px 10px;
  border: 1px solid #cfddec;
  border-radius: 6px;
  background: #fff;
  color: #426382;
  font-size: 10px;
  cursor: pointer;
}

.报价V2调价快捷 button.active {
  border-color: #2f69ed;
  background: #eef4ff;
  color: #1759ad;
  font-weight: 600;
}

.报价V2调价字段 {
  display: grid;
  grid-template-columns: 68px minmax(0, 1fr);
  align-items: center;
  gap: 4px 8px;
  color: #526b82;
  font-size: 10px;
}

.报价V2调价字段 > span:first-child {
  text-align: right;
}

.报价V2调价字段 input {
  width: 100%;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid #cfddec;
  border-radius: 6px;
  background: #fff;
  color: #223f5b;
  font-size: 11px;
}

.报价V2调价字段 > small {
  grid-column: 2;
  color: #8b9daf;
  font-size: 9px;
}

.报价V2调价输入 {
  display: flex;
  align-items: center;
  gap: 5px;
}

.报价V2调价输入 em {
  color: #6f8498;
  font-size: 10px;
  font-style: normal;
}

.报价V2调价结果 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.报价V2调价结果 > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  background: #fff;
}

.报价V2调价结果 span {
  color: #74899d;
  font-size: 9px;
}

.报价V2调价结果 strong {
  color: #1858a6;
  font-family: "Times New Roman", serif;
  font-size: 13px;
}

.报价V2参考网格 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.报价V2参考卡 {
  display: flex;
  min-width: 0;
  min-height: 128px;
  flex-direction: column;
  gap: 6px;
  padding: 11px 12px;
  border: 1px solid #dce8f6;
  border-radius: 10px;
  background: #ffffff;
}

.报价V2参考卡.友商 {
  border-color: #f0dfb9;
  background: #fffdf8;
}

.报价V2参考卡.人天 {
  border-color: #cfe5db;
  background: #fbfefc;
}

.报价V2参考卡 header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.报价V2参考卡 header strong {
  color: #315274;
  font-size: 12px;
}

.报价V2参考卡 header small {
  color: #8da0b2;
  font-size: 9px;
}

.报价V2参考卡 > strong {
  color: #1559b7;
  font-family: "Times New Roman", serif;
  font-size: 22px;
  line-height: 1.1;
}

.报价V2参考卡.友商 > strong {
  color: #a66100;
}

.报价V2参考卡.人天 > strong {
  color: #27624d;
}

.报价V2参考卡 > p {
  margin: 0;
  color: #74899d;
  font-size: 10px;
  line-height: 1.45;
}

.报价V2结算区 .报价依据条 {
  padding: 0;
}

.报价V2结算区 .报价金额说明 {
  padding: 0;
}

.报价V2结算区 .报价汇总动作 {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 2px 0 0;
  border-top: 0;
  background: transparent;
}

.报价V2结算区 .报价汇总动作 .button {
  min-width: 128px;
  min-height: 34px;
  font-size: 12px;
}

@media (max-width: 1180px) {
  .报价V2工作台 {
    grid-template-columns: 170px minmax(0, 1fr);
    grid-template-rows: clamp(610px, calc(100vh - 390px), 720px) auto;
  }

  .报价V2行 {
    grid-template-columns: minmax(0, 1fr) 190px 130px 24px;
    gap: 10px;
  }

  .报价快速搜索 {
    width: 220px;
    min-width: 160px;
  }
}

@media (min-width: 1600px) {
  .报价快速模块区 .功能选择网格 {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
}

@media (max-width: 1279px) {
  .报价快速模块区 .功能选择网格 {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

@media (max-width: 1050px) {
  .报价快速模块区 .功能选择网格 {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 960px) {
  .报价V2工作台 {
    grid-template-columns: 150px minmax(0, 1fr);
    grid-template-rows: minmax(610px, auto) auto;
  }

  .报价快速模块区 .报价目录头,
  .报价V2汇总面板 .报价对象区,
  .报价V2参考网格 {
    align-items: stretch;
    flex-direction: column;
  }

  .报价快速模块区 .报价目录操作 {
    justify-content: flex-start;
  }

  .报价V2汇总面板 .报价对象摘要 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .报价V2汇总面板 .报价对象摘要 > div {
    padding: 0 10px;
  }

  .报价V2行 {
    grid-template-columns: minmax(0, 1fr) 180px 120px 24px;
  }
}
</style>
