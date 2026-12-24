<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import {
  查询商机归属候选,
  查询渠道成员,
  type 商机归属候选,
  type 渠道成员记录,
} from "../../api/business-client.js";
import {
  type 线索详情,
  type 线索记录,
  type 线索导入预览结果,
  type 线索导入执行结果,
  下载线索导入模板,
  关闭线索,
  归档线索,
  分派线索,
  批量分派线索,
  申请认领线索,
  撤销认领线索,
  新增线索跟进,
  查询线索列表,
  查询线索详情,
  执行线索导入文件,
  线索企业规模选项,
  线索价值等级选项,
  线索客户资质选项,
  线索来源选项,
  线索状态选项,
  线索行业选项,
  线索类型选项,
  预览线索导入文件,
  转客户报备,
} from "../../api/lead-client.js";
import { 查询区域列表 } from "../../api/organization-client.js";
import { use外壳前缀 } from "../../shared/navigation/shell-prefix.js";
import {
  下载列表CSV,
  导出日期戳,
  注册当前列表导出,
  注销当前列表导出,
} from "../../shared/export/current-list-export.js";
import { 是内部管理员, 是超级管理员 } from "../../shared/permission/role.js";
import { useSessionStore } from "../../stores/session.js";

const 会话 = useSessionStore();
const 路由 = useRoute();
const 路由器 = useRouter();
const 外壳前缀 = use外壳前缀();

const 加载中 = ref(false);
const 详情加载中 = ref(false);
const 操作中 = ref(false);
const 搜索词 = ref("");
const 当前标签 = ref("待跟进");
const 当前类型 = ref("");
const 当前来源 = ref("");
const 当前区域 = ref("");
const 当前行业 = ref("");
const 当前规模 = ref("");
const 当前资质 = ref("");
const 当前省份 = ref("");
const 当前城市 = ref("");
const 当前区县 = ref("");
const 当前价值等级 = ref("");
const 当前分派状态 = ref("");
const 当前页 = ref(1);
const 每页条数 = ref(20);
const 总条数 = ref(0);
const 跳转页码 = ref("");
const 线索列表 = ref<线索记录[]>([]);
const 选中编号集合 = ref<Set<string>>(new Set());
const 当前编号 = ref("");
const 当前线索 = ref<线索详情 | null>(null);
const 详情弹窗可见 = ref(false);
const 区域选项 = ref<Array<{ id: string; regionName: string }>>([]);
const 列表请求序号 = ref(0);

const 转报备弹窗可见 = ref(false);
const 分派弹窗可见 = ref(false);
const 分派成员加载中 = ref(false);
const 分派候选 = ref<商机归属候选>({
  regionId: "",
  regionName: "",
  regionManagers: [],
  primaryPartners: [],
  secondaryPartners: [],
});
const 分派成员候选 = ref<渠道成员记录[]>([]);
const 分派表单 = reactive({
  渠道商: "",
  负责人: "",
  分派原因: "",
});
const 归属候选 = ref<商机归属候选>({
  regionId: "",
  regionName: "",
  regionManagers: [],
  primaryPartners: [],
  secondaryPartners: [],
});
const 转报备成员候选 = ref<渠道成员记录[]>([]);
const 转报备成员加载中 = ref(false);
const 转报备表单 = reactive({
  hasOpportunity: true,
  projectName: "",
  endpointRange: "",
  assignedRegionManagerUserId: "",
  partnerId: "",
  ownerUserId: "",
  estimatedAmt: "",
  signDate: "",
  projectNotes: "",
  protectDays: 180,
  remark: "",
});

const 批量派发可见 = ref(false);
const 批量候选 = ref<商机归属候选>({
  regionId: "",
  regionName: "",
  regionManagers: [],
  primaryPartners: [],
  secondaryPartners: [],
});
const 批量成员 = ref<渠道成员记录[]>([]);
const 批量成员加载中 = ref(false);
const 批量表单 = reactive({
  渠道商: "",
  负责人: "",
  分派原因: "",
});

const 导入可见 = ref(false);
const 导入文件 = ref<File | null>(null);
const 导入文件名 = ref("");
const 导入预检 = ref<线索导入预览结果 | null>(null);
const 导入结果 = ref<线索导入执行结果 | null>(null);
const 导入预检中 = ref(false);
const 导入执行中 = ref(false);

const 端点范围选项 = ["10~19", "20~49", "50~99", "100~199", "200~500", "500以上"];

const 标签列表 = ["待跟进", "已转合作伙伴", "全部线索", "已转客户报备"];
const 状态映射: Record<string, string> = {
  待跟进: "pending_followup",
  已转合作伙伴: "transferred_to_partner",
  全部线索: "",
  已转客户报备: "converted",
};

const 当前统计 = ref({
  总数: 0,
  待跟进: 0,
  跟进中: 0,
  已转合作伙伴: 0,
  已转报备: 0,
  本月新增: 0,
  高价值: 0,
  中价值: 0,
  待派发: 0,
  已指派: 0,
  已转商机: 0,
  待认领: 0,
  已认领: 0,
});

const 是内部 = computed(() => 是内部管理员(会话.user));
const 是超管 = computed(() => 是超级管理员(会话.user));
const 可新建 = computed(() => 是内部.value);

const 指标 = computed(() => {
  const 统计 = 当前统计.value;
  if (!是内部.value) {
    return [
      {
        标签: "线索总量（当前筛选）",
        值: String(统计.总数),
        单位: "条",
        说明: "当前筛选范围内的有效线索",
      },
      { 标签: "重点机会线索", 值: String(统计.高价值), 单位: "条", 说明: "手动新建和漏扫来源" },
      {
        标签: "培育跟进线索",
        值: String(统计.中价值),
        单位: "条",
        说明: "批量导入默认培育跟进线索",
      },
      { 标签: "待认领", 值: String(统计.待认领), 单位: "条", 说明: "已指派渠道、等待渠道员工认领" },
      { 标签: "已认领", 值: String(统计.已认领), 单位: "条", 说明: "已由渠道承接的线索" },
      {
        标签: "已转商机",
        值: String(统计.已转商机),
        单位: "条",
        说明: "已生成关联商机的线索（交叉统计，不参与合计）",
      },
    ];
  }
  return [
    {
      标签: "线索总量（当前筛选）",
      值: String(统计.总数),
      单位: "条",
      说明: "当前筛选范围内的有效线索",
    },
    { 标签: "重点机会线索", 值: String(统计.高价值), 单位: "条", 说明: "手动新建和漏扫来源" },
    {
      标签: "培育跟进线索",
      值: String(统计.中价值),
      单位: "条",
      说明: "批量导入默认培育跟进线索",
    },
    { 标签: "待派发", 值: String(统计.待派发), 单位: "条", 说明: "尚未分派渠道商" },
    { 标签: "已指派", 值: String(统计.已指派), 单位: "条", 说明: "已分派渠道商的线索" },
    {
      标签: "已转商机",
      值: String(统计.已转商机),
      单位: "条",
      说明: "已生成关联商机的线索（交叉统计，不参与合计）",
    },
  ];
});

const 分派渠道选项 = computed(() => [
  ...分派候选.value.primaryPartners,
  ...分派候选.value.secondaryPartners,
  ...(分派候选.value.unclassifiedPartners || []),
]);
const 批量渠道选项 = computed(() => [
  ...批量候选.value.primaryPartners,
  ...批量候选.value.secondaryPartners,
  ...(批量候选.value.unclassifiedPartners || []),
]);
const 转报备渠道选项 = computed(() => [
  ...归属候选.value.primaryPartners,
  ...归属候选.value.secondaryPartners,
  ...(归属候选.value.unclassifiedPartners || []),
]);

function 渠道等级展示(渠道: { partnerLevelCode: string }): string {
  if (渠道.partnerLevelCode === "primary") return "一级分销";
  if (渠道.partnerLevelCode === "secondary") return "二级分销";
  return "未分级";
}

const 总页数 = computed(() => Math.max(1, Math.ceil(总条数.value / 每页条数.value)));
const 选中数量 = computed(() => 选中编号集合.value.size);
const 当前页全选 = computed(
  () =>
    线索列表.value.length > 0 && 线索列表.value.every((线索) => 选中编号集合.value.has(线索.id)),
);

const 页码列表 = computed<Array<number | "…">>(() => {
  const 总数 = 总页数.value;
  const 当前 = 当前页.value;
  if (总数 <= 7) return Array.from({ length: 总数 }, (_, 序号) => 序号 + 1);
  const 结果: Array<number | "…"> = [1];
  const 开始 = Math.max(2, 当前 - 1);
  const 结束 = Math.min(总数 - 1, 当前 + 1);
  if (开始 > 2) 结果.push("…");
  for (let 页 = 开始; 页 <= 结束; 页++) 结果.push(页);
  if (结束 < 总数 - 1) 结果.push("…");
  结果.push(总数);
  return 结果;
});

const 状态标签映射: Record<string, string> = {
  pending_followup: "待跟进",
  following: "跟进中",
  qualified: "已确认有效",
  converted: "已转客户报备",
  closed: "已关闭",
  archived: "已归档",
};

const 动作名称: Record<string, string> = {
  "lead.created": "创建线索",
  "lead.updated": "编辑线索资料",
  "lead.followup_added": "新增跟进",
  "lead.closed": "关闭线索",
  "lead.archived": "归档线索",
  "lead.converted_to_registration": "转为客户报备",
  "lead.registration_resubmitted": "客户报备重新提交",
  "lead.assigned": "分派渠道",
  "lead.assigned_partner": "分派渠道",
  "lead.assigned_owner": "分派并指定负责人",
  "lead.batch_assigned": "批量分派渠道",
  "lead.claim_requested": "申请认领线索",
  "lead.claim_cancelled": "撤销认领申请",
  "lead.claim_approved": "认领审批通过",
  "lead.claim.approved": "认领审批通过",
  "lead.claim_rejected": "认领审批驳回",
  "lead.claim.rejected": "认领审批驳回",
};

const 操作动态 = computed(() =>
  (当前线索.value?.操作记录 || []).map((项) => ({
    标题: 动作名称[项.动作] || "业务操作",
    说明:
      项.原因 || `${状态标签映射[项.原状态] || "未开始"} → ${状态标签映射[项.新状态] || "未开始"}`,
    时间: 格式化时间(项.发生时间),
  })),
);

function 格式化时间(值: string): string {
  if (!值) return "—";
  const 时间 = new Date(值);
  if (Number.isNaN(时间.getTime())) return 值;
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(时间);
}

function 报备待重提(线索: 线索记录 | 线索详情): boolean {
  return 线索.状态 === "converted" && ["rejected", "cancelled", "draft"].includes(线索.报备状态);
}

function 待渠道认领(线索: 线索记录 | 线索详情): boolean {
  return Boolean(线索.渠道编号) && 线索.认领状态 === "unclaimed" && !线索.负责人编号;
}

function 认领待审批(线索: 线索记录 | 线索详情): boolean {
  return 线索.认领状态 === "pending";
}

function 认领已驳回(线索: 线索记录 | 线索详情): boolean {
  return 线索.认领状态 === "rejected";
}

function 认领提示(线索: 线索详情): string {
  if (认领待审批(线索)) {
    return `认领申请已提交，正在等待${线索.区域}区管审批。审批通过前暂不能跟进或转客户报备。`;
  }
  if (认领已驳回(线索)) {
    return `上次认领申请未通过：${线索.认领驳回原因 || "区管未填写驳回原因"}。可确认信息后重新申请。`;
  }
  if (!线索.渠道编号) {
    return "该线索属于本区域且尚未分派渠道，可申请转为本人负责；所属区管审批通过后才能跟进和转客户报备。";
  }
  return "该线索已分派给本渠道，请申请转为本人负责；所属区管审批通过后才能跟进和转客户报备。";
}

function 区域展示(线索: 线索记录): string {
  const 省市县 = [线索.省份, 线索.城市, 线索.区县].filter(Boolean).join(" · ");
  if (线索.区域) return 线索.区域;
  return 省市县 ? `待补区域（${省市县}）` : "待补区域";
}

function 企业名称展示(线索: 线索记录): string {
  return 线索.客户名称 || 线索.标题 || "未命名线索";
}

function 价值等级样式(线索: 线索记录): string {
  if (线索.价值等级 === "high") return "高";
  if (线索.价值等级 === "medium") return "中";
  if (线索.价值等级 === "low") return "低";
  return "待定";
}

function 关键信号列表(线索: 线索记录): Array<{ 文本: string; 级别: string }> {
  return (线索.关键信号 || []).map((项) => ({
    文本: [项.类型, 项.内容].filter(Boolean).join(" "),
    级别: 项.级别 || "",
  }));
}

function 招标状态(线索: 线索记录): string {
  return 线索.招标信息?.状态 || "—";
}

function 安全需求展示(线索: 线索记录): string {
  const 金额 = Number(线索.安全需求预估 || 0);
  return 金额 > 0 ? `¥${金额.toLocaleString("zh-CN")}万` : "—";
}

function 负责人展示(线索: 线索记录): string {
  if (线索.负责人) return 线索.负责人;
  if (待渠道认领(线索)) return "待渠道认领";
  return "待分配";
}

function 列表参数(页码 = 当前页.value, 条数 = 每页条数.value) {
  return {
    ...(搜索词.value.trim() ? { keyword: 搜索词.value.trim() } : {}),
    ...(状态映射[当前标签.value] ? { status: 状态映射[当前标签.value] } : {}),
    ...(当前类型.value ? { type: 当前类型.value } : {}),
    ...(当前来源.value ? { source: 当前来源.value } : {}),
    ...(当前区域.value ? { regionId: 当前区域.value } : {}),
    ...(当前行业.value ? { industry: 当前行业.value } : {}),
    ...(当前规模.value ? { scale: 当前规模.value } : {}),
    ...(当前资质.value ? { qualification: 当前资质.value } : {}),
    ...(当前省份.value.trim() ? { province: 当前省份.value.trim() } : {}),
    ...(当前城市.value.trim() ? { city: 当前城市.value.trim() } : {}),
    ...(当前区县.value.trim() ? { district: 当前区县.value.trim() } : {}),
    ...(当前价值等级.value ? { valueLevel: 当前价值等级.value } : {}),
    ...(当前分派状态.value ? { dispatchStatus: 当前分派状态.value } : {}),
    page: 页码,
    pageSize: 条数,
  };
}

async function 刷新列表(选中线索编号 = ""): Promise<void> {
  const 序号 = 列表请求序号.value + 1;
  列表请求序号.value = 序号;
  加载中.value = true;
  try {
    const 结果 = await 查询线索列表(列表参数());
    if (序号 !== 列表请求序号.value) return;
    线索列表.value = 结果.数据;
    总条数.value = 结果.分页.总数;
    当前统计.value = 结果.统计;
    const 现有编号 = new Set(结果.数据.map((项) => 项.id));
    选中编号集合.value = new Set([...选中编号集合.value].filter((编号) => 现有编号.has(编号)));
    if (当前编号.value && !现有编号.has(当前编号.value)) {
      当前编号.value = "";
      当前线索.value = null;
    }
    const 目标编号 =
      选中线索编号 || (线索列表.value.some((项) => 项.id === 当前编号.value) ? 当前编号.value : "");
    if (目标编号) {
      当前编号.value = 目标编号;
      await 载入详情(目标编号);
    }
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取线索列表失败。");
  } finally {
    if (序号 === 列表请求序号.value) 加载中.value = false;
  }
}

async function 载入详情(编号: string): Promise<void> {
  const 序号 = 列表请求序号.value;
  详情加载中.value = true;
  try {
    const 详情 = await 查询线索详情(编号);
    if (序号 === 列表请求序号.value && 当前编号.value === 编号) 当前线索.value = 详情;
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取线索详情失败。");
  } finally {
    详情加载中.value = false;
  }
}

async function 打开详情(线索: 线索记录): Promise<void> {
  当前编号.value = 线索.id;
  详情弹窗可见.value = true;
  await 载入详情(线索.id);
}

async function 加载区域选项(): Promise<void> {
  if (!是内部.value) return;
  try {
    if (是超管.value) {
      const 结果 = await 查询区域列表();
      区域选项.value = 结果.items
        .filter((项) => !项.statusCode || 项.statusCode === "active")
        .map((项) => ({ id: 项.id, regionName: 项.regionName }));
      return;
    }
    const 候选 = await 查询商机归属候选();
    区域选项.value = 候选.regionId ? [{ id: 候选.regionId, regionName: 候选.regionName }] : [];
  } catch {
    区域选项.value = [];
  }
}

function 重置筛选(): void {
  搜索词.value = "";
  当前标签.value = "待跟进";
  当前类型.value = "";
  当前来源.value = "";
  当前区域.value = "";
  当前行业.value = "";
  当前规模.value = "";
  当前资质.value = "";
  当前省份.value = "";
  当前城市.value = "";
  当前区县.value = "";
  当前价值等级.value = "";
  当前分派状态.value = "";
  当前页.value = 1;
}

function 重置区域(): void {
  当前区域.value = "";
  当前省份.value = "";
  当前城市.value = "";
  当前区县.value = "";
  当前页.value = 1;
}

function 切换标签(标签: string): void {
  当前标签.value = 标签;
  当前页.value = 1;
}

function 切换选中(编号: string): void {
  const 新集合 = new Set(选中编号集合.value);
  if (新集合.has(编号)) 新集合.delete(编号);
  else 新集合.add(编号);
  选中编号集合.value = 新集合;
}

function 切换当前页全选(选中: boolean): void {
  选中编号集合.value = 选中 ? new Set(线索列表.value.map((线索) => 线索.id)) : new Set<string>();
}

function 清空选中(): void {
  选中编号集合.value = new Set<string>();
}

function 跳页(页: number | "…"): void {
  if (页 === "…" || 页 < 1 || 页 > 总页数.value) return;
  当前页.value = 页;
}

function 确认跳转(): void {
  const 页 = Number(跳转页码.value);
  if (!Number.isFinite(页) || 页 < 1 || 页 > 总页数.value) {
    ElMessage.warning(`请输入 1 到 ${总页数.value} 之间的页码。`);
    return;
  }
  当前页.value = Math.floor(页);
  跳转页码.value = "";
}

async function 记录跟进(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  try {
    const 结果 = await ElMessageBox.prompt("请输入本次跟进的真实沟通内容。", "记录线索跟进", {
      confirmButtonText: "保存跟进",
      cancelButtonText: "取消",
      inputType: "textarea",
      inputValidator: (值) => (值?.trim() ? true : "跟进内容不能为空。"),
      inputErrorMessage: "跟进内容不能为空。",
    });
    const 内容 = String(结果.value || "").trim();
    if (!内容) return;
    操作中.value = true;
    await 新增线索跟进(当前线索.value.id, 内容);
    ElMessage.success("跟进记录已保存。");
    await 刷新列表(当前线索.value.id);
    当前线索.value = await 查询线索详情(当前线索.value.id);
  } catch (错误) {
    if (错误 !== "cancel" && 错误 !== "close") {
      ElMessage.error(错误 instanceof Error ? 错误.message : "保存跟进失败。");
    }
  } finally {
    操作中.value = false;
  }
}

async function 关闭当前线索(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  try {
    const 结果 = await ElMessageBox.prompt(
      "关闭后该线索不再在正常列表中展示，请填写关闭原因。",
      "关闭线索",
      {
        confirmButtonText: "确认关闭",
        cancelButtonText: "取消",
        inputType: "textarea",
        inputValidator: (值) => (值?.trim() ? true : "关闭原因不能为空。"),
      },
    );
    const 原因 = String(结果.value || "").trim();
    if (!原因) return;
    操作中.value = true;
    await 关闭线索(当前线索.value.id, 原因);
    ElMessage.success("线索已关闭，并保留操作留痕。");
    详情弹窗可见.value = false;
    await 刷新列表();
  } catch (错误) {
    if (错误 !== "cancel" && 错误 !== "close") {
      ElMessage.error(错误 instanceof Error ? 错误.message : "关闭线索失败。");
    }
  } finally {
    操作中.value = false;
  }
}

async function 归档当前线索(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  try {
    const 结果 = await ElMessageBox.prompt(
      "归档后该线索不再在正常列表中展示，请填写归档原因。",
      "归档线索",
      {
        confirmButtonText: "确认归档",
        cancelButtonText: "取消",
        inputType: "textarea",
        inputValidator: (值) => (值?.trim() ? true : "归档原因不能为空。"),
      },
    );
    const 原因 = String(结果.value || "").trim();
    if (!原因) return;
    操作中.value = true;
    await 归档线索(当前线索.value.id, 原因);
    ElMessage.success("线索已归档，并保留操作留痕。");
    详情弹窗可见.value = false;
    await 刷新列表();
  } catch (错误) {
    if (错误 !== "cancel" && 错误 !== "close") {
      ElMessage.error(错误 instanceof Error ? 错误.message : "归档线索失败。");
    }
  } finally {
    操作中.value = false;
  }
}

async function 加载分派成员(保留负责人 = ""): Promise<void> {
  const 渠道编号 = 分派表单.渠道商;
  if (!渠道编号) {
    分派成员候选.value = [];
    分派表单.负责人 = "";
    return;
  }
  分派成员加载中.value = true;
  try {
    const 成员 = await 查询渠道成员(渠道编号);
    分派成员候选.value = 成员.filter((项) => 项.status === "active");
    const 命中 = 分派成员候选.value.find((项) =>
      [项.id, 项.accountUserId, 项.partnerMemberId, 项.username].includes(保留负责人),
    );
    分派表单.负责人 = 命中?.accountUserId || 命中?.id || "";
  } catch (错误) {
    分派成员候选.value = [];
    分派表单.负责人 = "";
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取渠道成员失败。");
  } finally {
    分派成员加载中.value = false;
  }
}

async function 打开分派渠道(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  分派表单.渠道商 = 当前线索.value.渠道编号;
  分派表单.负责人 = 当前线索.value.负责人编号;
  分派表单.分派原因 = "";
  分派成员候选.value = [];
  try {
    分派候选.value = await 查询商机归属候选({
      regionId: 当前线索.value.区域编号,
      includeUnclassifiedPartners: true,
    });
    if (!分派渠道选项.value.some((项) => 项.partnerUuid === 分派表单.渠道商)) {
      分派表单.渠道商 = "";
    }
    分派弹窗可见.value = true;
    if (分派表单.渠道商) await 加载分派成员(当前线索.value.负责人编号);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取渠道商候选失败。");
  }
}

async function 提交分派渠道(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  if (!分派表单.渠道商) {
    ElMessage.warning("请选择要分派的渠道商。");
    return;
  }
  if (!分派表单.分派原因.trim()) {
    ElMessage.warning("请填写分派原因。");
    return;
  }
  操作中.value = true;
  try {
    const 更新 = await 分派线索(当前线索.value.id, {
      partnerId: 分派表单.渠道商,
      ...(分派表单.负责人 ? { ownerUserId: 分派表单.负责人 } : {}),
      reason: 分派表单.分派原因.trim(),
    });
    ElMessage.success(
      更新.负责人
        ? `线索已分派给${更新.渠道名称 || "渠道商"}，负责人为${更新.负责人}。`
        : `线索已分派给${更新.渠道名称 || "渠道商"}，等待渠道员工申请认领。`,
    );
    分派弹窗可见.value = false;
    当前线索.value = 更新;
    await 刷新列表(更新.id);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "分派线索失败。");
  } finally {
    操作中.value = false;
  }
}

async function 申请认领当前线索(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  try {
    await ElMessageBox.confirm(
      "申请后由线索所属区域的区管审批。审批通过前，该线索仍不能跟进或转客户报备。",
      "申请转为我的线索",
      { confirmButtonText: "提交申请", cancelButtonText: "取消", type: "info" },
    );
  } catch {
    return;
  }
  操作中.value = true;
  try {
    const 更新 = await 申请认领线索(当前线索.value.id);
    ElMessage.success("认领申请已提交，等待所属区管审批。");
    当前线索.value = 更新;
    await 刷新列表(更新.id);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "提交认领申请失败。");
  } finally {
    操作中.value = false;
  }
}

async function 撤销当前认领(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  try {
    await ElMessageBox.confirm("撤销后线索恢复为待渠道认领，需要时可重新申请。", "撤销认领申请", {
      confirmButtonText: "确认撤销",
      cancelButtonText: "取消",
      type: "warning",
    });
  } catch {
    return;
  }
  操作中.value = true;
  try {
    const 更新 = await 撤销认领线索(当前线索.value.id);
    ElMessage.success("认领申请已撤销。");
    当前线索.value = 更新;
    await 刷新列表(更新.id);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "撤销认领申请失败。");
  } finally {
    操作中.value = false;
  }
}

async function 加载转报备成员(保留负责人 = ""): Promise<void> {
  const 渠道编号 = 转报备表单.partnerId;
  if (!渠道编号) {
    转报备成员候选.value = [];
    转报备表单.ownerUserId = "";
    return;
  }
  转报备成员加载中.value = true;
  try {
    const 成员 = await 查询渠道成员(渠道编号);
    转报备成员候选.value = 成员.filter((项) => 项.status === "active");
    const 命中 = 转报备成员候选.value.find((项) =>
      [项.id, 项.accountUserId, 项.partnerMemberId, 项.username].includes(保留负责人),
    );
    转报备表单.ownerUserId = 命中?.accountUserId || 命中?.id || "";
  } catch (错误) {
    转报备成员候选.value = [];
    转报备表单.ownerUserId = "";
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取渠道成员失败。");
  } finally {
    转报备成员加载中.value = false;
  }
}

async function 打开转客户报备(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  转报备表单.hasOpportunity = true;
  转报备表单.projectName = 当前线索.value.标题;
  转报备表单.endpointRange = "";
  转报备表单.assignedRegionManagerUserId = "";
  转报备表单.partnerId = 当前线索.value.渠道编号;
  转报备表单.ownerUserId = 当前线索.value.负责人编号;
  转报备表单.estimatedAmt = "";
  转报备表单.signDate = "";
  转报备表单.projectNotes = 当前线索.value.需求摘要;
  转报备表单.protectDays = 180;
  转报备表单.remark = "";
  转报备成员候选.value = [];
  try {
    归属候选.value = await 查询商机归属候选({
      regionId: 当前线索.value.区域编号,
      includeUnclassifiedPartners: true,
    });
    if (归属候选.value.regionManagers.length === 1) {
      转报备表单.assignedRegionManagerUserId = 归属候选.value.regionManagers[0]?.userId || "";
    }
    if (
      是内部.value &&
      转报备表单.partnerId &&
      !转报备渠道选项.value.some((项) => 项.partnerUuid === 转报备表单.partnerId)
    ) {
      转报备表单.partnerId = "";
      转报备表单.ownerUserId = "";
    }
    转报备弹窗可见.value = true;
    if (是内部.value && 转报备表单.partnerId) {
      await 加载转报备成员(当前线索.value.负责人编号);
    }
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取区管销售候选失败。");
  }
}

async function 提交转客户报备(): Promise<void> {
  if (!当前线索.value || 操作中.value) return;
  if (是内部.value && !转报备表单.partnerId) {
    ElMessage.warning("请选择客户报备归属渠道商。");
    return;
  }
  if (转报备表单.hasOpportunity) {
    if (!转报备表单.projectName.trim()) {
      ElMessage.warning("请填写商机项目名称。");
      return;
    }
    if (!转报备表单.endpointRange) {
      ElMessage.warning("请选择预计端点范围。");
      return;
    }
    if (!转报备表单.assignedRegionManagerUserId) {
      ElMessage.warning("请选择区管销售。");
      return;
    }
  }
  const 重提 = 报备待重提(当前线索.value);
  操作中.value = true;
  try {
    const 返回 = await 转客户报备(当前线索.value.id, {
      hasOpportunity: 转报备表单.hasOpportunity,
      ...(转报备表单.partnerId ? { partnerId: 转报备表单.partnerId } : {}),
      ...(转报备表单.ownerUserId ? { ownerUserId: 转报备表单.ownerUserId } : {}),
      ...(转报备表单.hasOpportunity
        ? {
            projectName: 转报备表单.projectName.trim(),
            endpointRange: 转报备表单.endpointRange,
            assignedRegionManagerUserId: 转报备表单.assignedRegionManagerUserId,
            ...(转报备表单.estimatedAmt ? { estimatedAmt: Number(转报备表单.estimatedAmt) } : {}),
            ...(转报备表单.signDate ? { signDate: 转报备表单.signDate } : {}),
            projectNotes: 转报备表单.projectNotes.trim(),
            protectDays: 转报备表单.protectDays,
          }
        : {}),
      ...(转报备表单.remark.trim() ? { remark: 转报备表单.remark.trim() } : {}),
    });
    ElMessage.success(
      `${重提 ? "已重新提交" : "已生成"}客户报备 ${返回.报备.编号}${转报备表单.hasOpportunity ? "，审批通过后将自动生成商机" : ""}。`,
    );
    转报备弹窗可见.value = false;
    当前编号.value = 返回.线索.id;
    await 刷新列表(返回.线索.id);
  } catch (错误) {
    ElMessage.error(
      错误 instanceof Error ? 错误.message : `${重提 ? "重新提交" : "转为"}客户报备失败。`,
    );
  } finally {
    操作中.value = false;
  }
}

async function 加载批量成员(): Promise<void> {
  const 渠道编号 = 批量表单.渠道商;
  if (!渠道编号) {
    批量成员.value = [];
    批量表单.负责人 = "";
    return;
  }
  批量成员加载中.value = true;
  try {
    const 成员 = await 查询渠道成员(渠道编号);
    批量成员.value = 成员.filter((项) => 项.status === "active");
    批量表单.负责人 = "";
  } catch (错误) {
    批量成员.value = [];
    批量表单.负责人 = "";
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取渠道成员失败。");
  } finally {
    批量成员加载中.value = false;
  }
}

async function 打开批量派发(): Promise<void> {
  if (!选中数量.value) {
    ElMessage.warning("请先勾选要派发的线索。");
    return;
  }
  const 选中线索 = 线索列表.value.filter((线索) => 选中编号集合.value.has(线索.id));
  const 区域集合 = new Set(选中线索.map((线索) => 线索.区域编号));
  if (区域集合.size !== 1) {
    ElMessage.warning("批量派发只能选择同一区域的线索，请按区域分批处理。");
    return;
  }
  const 区域编号 = 选中线索[0]?.区域编号 || "";
  批量表单.渠道商 = "";
  批量表单.负责人 = "";
  批量表单.分派原因 = "";
  批量成员.value = [];
  try {
    批量候选.value = await 查询商机归属候选({
      regionId: 区域编号,
      includeUnclassifiedPartners: true,
    });
    批量派发可见.value = true;
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取渠道商候选失败。");
  }
}

async function 提交批量派发(): Promise<void> {
  if (!批量表单.渠道商) {
    ElMessage.warning("请选择要分派的渠道商。");
    return;
  }
  if (!批量表单.分派原因.trim()) {
    ElMessage.warning("请填写分派原因。");
    return;
  }
  操作中.value = true;
  try {
    const 结果 = await 批量分派线索([...选中编号集合.value], {
      partnerId: 批量表单.渠道商,
      ...(批量表单.负责人 ? { ownerUserId: 批量表单.负责人 } : {}),
      reason: 批量表单.分派原因.trim(),
    });
    ElMessage.success(`已批量派发 ${结果.成功} 条线索。`);
    批量派发可见.value = false;
    清空选中();
    await 刷新列表();
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "批量派发失败。");
  } finally {
    操作中.value = false;
  }
}

function 选择导入文件(event: Event): void {
  const 输入 = event.target as HTMLInputElement;
  导入文件.value = 输入.files?.[0] || null;
  导入文件名.value = 导入文件.value?.name || "";
  导入预检.value = null;
  导入结果.value = null;
}

async function 下载导入模板(): Promise<void> {
  try {
    const 结果 = await 下载线索导入模板();
    const 地址 = URL.createObjectURL(结果.内容);
    const 链接 = document.createElement("a");
    链接.href = 地址;
    链接.download = 结果.文件名;
    链接.click();
    URL.revokeObjectURL(地址);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "下载模板失败。");
  }
}

async function 预检导入文件(): Promise<void> {
  if (!导入文件.value) {
    ElMessage.warning("请先选择要导入的线索文件。");
    return;
  }
  导入预检中.value = true;
  try {
    导入预检.value = await 预览线索导入文件(导入文件.value);
    导入结果.value = null;
    if (导入预检.value.errorCount > 0) {
      ElMessage.warning(
        `预检完成：${导入预检.value.validCount} 行可导入，${导入预检.value.errorCount} 行需要修正，${导入预检.value.regionEmptyCount} 行待补区域。`,
      );
    } else {
      ElMessage.success(
        `预检通过：共 ${导入预检.value.validCount} 行可导入，${导入预检.value.regionEmptyCount} 行待补区域。`,
      );
    }
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "导入预检失败。");
  } finally {
    导入预检中.value = false;
  }
}

async function 执行导入(): Promise<void> {
  if (!导入文件.value) {
    ElMessage.warning("请先选择要导入的线索文件。");
    return;
  }
  导入执行中.value = true;
  try {
    导入结果.value = await 执行线索导入文件(导入文件.value);
    导入预检.value = null;
    if (导入结果.value.failed > 0) {
      ElMessage.warning(
        `导入完成：成功 ${导入结果.value.success} 条，失败 ${导入结果.value.failed} 条，待补区域 ${导入结果.value.regionEmptyCount} 条。`,
      );
    } else {
      ElMessage.success(
        `导入完成：成功 ${导入结果.value.success} 条，待补区域 ${导入结果.value.regionEmptyCount} 条。`,
      );
    }
    await 刷新列表();
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "执行导入失败。");
  } finally {
    导入执行中.value = false;
  }
}

function 打开导入(): void {
  导入可见.value = true;
  导入文件.value = null;
  导入文件名.value = "";
  导入预检.value = null;
  导入结果.value = null;
}

function 编辑当前线索(): void {
  if (!当前线索.value) return;
  void 路由器.push(`${外壳前缀.value}/leads/${encodeURIComponent(当前线索.value.id)}/edit`);
}

function 新建线索(): void {
  void 路由器.push(`${外壳前缀.value}/leads/new`);
}

function 商机档案路径(编号: string): string {
  return 编号 ? `${外壳前缀.value}/opportunity?opportunityId=${encodeURIComponent(编号)}` : "";
}

async function 导出线索当前列表(): Promise<void> {
  if (!总条数.value) {
    ElMessage.warning("当前筛选条件下没有可导出的线索。");
    return;
  }
  const 全部: 线索记录[] = [];
  const 上限 = 2000;
  for (let 页 = 1; 页 <= 20 && 全部.length < Math.min(总条数.value, 上限); 页++) {
    const 结果 = await 查询线索列表(列表参数(页, 100));
    全部.push(...结果.数据);
    if (结果.数据.length < 100) break;
  }
  下载列表CSV(
    `线索列表-${导出日期戳()}.csv`,
    [
      "线索编号",
      "线索名称",
      "客户名称",
      "价值等级",
      "行业",
      "省份",
      "城市",
      "区县",
      "企业规模",
      "客户资质",
      "线索类型",
      "线索来源",
      "负责销售",
      "渠道商",
      "招标状态",
      "安全需求预估(万元)",
      "状态",
      "创建时间",
    ],
    全部.map((线索) => [
      线索.编号,
      线索.标题,
      线索.客户名称,
      线索.价值等级名称,
      线索.行业,
      线索.省份,
      线索.城市,
      线索.区县,
      线索.企业规模,
      线索.客户资质,
      线索.线索类型名称,
      线索.来源名称,
      线索.负责人,
      线索.渠道名称,
      线索.招标信息?.状态 || "",
      线索.安全需求预估 || "",
      线索.状态名称,
      线索.创建时间,
    ]),
  );
  if (总条数.value > 上限) {
    ElMessage.warning(`本次导出前 ${上限} 条，建议缩小筛选范围后再导出全量。`);
  }
}

let 搜索计时器: ReturnType<typeof setTimeout> | null = null;
watch(搜索词, () => {
  if (搜索计时器) clearTimeout(搜索计时器);
  搜索计时器 = setTimeout(() => {
    if (当前页.value !== 1) 当前页.value = 1;
    else void 刷新列表();
  }, 300);
});

watch(
  [
    当前标签,
    当前类型,
    当前来源,
    当前区域,
    当前行业,
    当前规模,
    当前资质,
    当前省份,
    当前城市,
    当前区县,
    当前价值等级,
    当前分派状态,
    当前页,
    每页条数,
  ],
  () => {
    清空选中();
    void 刷新列表();
  },
);

watch(
  () => 分派表单.渠道商,
  (渠道编号, 旧渠道编号) => {
    if (!分派弹窗可见.value || 渠道编号 === 旧渠道编号) return;
    void 加载分派成员();
  },
);

watch(
  () => 批量表单.渠道商,
  (渠道编号, 旧渠道编号) => {
    if (!批量派发可见.value || 渠道编号 === 旧渠道编号) return;
    void 加载批量成员();
  },
);

watch(
  () => 路由.query.import,
  (值) => {
    if (String(值 || "") !== "1" || !可新建.value) return;
    打开导入();
    const { import: _忽略, ...其余查询 } = 路由.query;
    void 路由器.replace({ query: 其余查询 });
  },
);

onMounted(async () => {
  注册当前列表导出(导出线索当前列表);
  await 加载区域选项();
  const 预选线索 = String(路由.query.selected || 路由.query.leadId || "").trim();
  if (预选线索) 当前标签.value = "全部线索";
  await 刷新列表(预选线索);
  if (String(路由.query.import || "") === "1" && 可新建.value) 打开导入();
});

onBeforeUnmount(() => {
  注销当前列表导出(导出线索当前列表);
});
</script>

<template>
  <div class="vui 线索页面">
    <section class="线索指标" aria-label="线索指标">
      <article v-for="指标项 in 指标" :key="指标项.标签" class="指标卡">
        <span class="指标名称">{{ 指标项.标签 }}</span>
        <div class="metric-value">
          <strong>{{ 加载中 ? "—" : 指标项.值 }}</strong>
          <small v-if="指标项.单位 && !加载中">{{ 指标项.单位 }}</small>
        </div>
        <span class="指标说明">{{ 加载中 ? "数据加载中…" : 指标项.说明 }}</span>
      </article>
    </section>

    <section class="区域工具条">
      <div class="区域工具左">
        <span class="列表视图标识">列表视图</span>
        <label>
          <span>所属区域</span>
          <select v-model="当前区域">
            <option value="">全部区域</option>
            <option v-for="区域 in 区域选项" :key="区域.id" :value="区域.id">
              {{ 区域.regionName }}
            </option>
          </select>
        </label>
        <label>
          <span>省份</span>
          <input v-model="当前省份" placeholder="输入省份" />
        </label>
        <label>
          <span>城市</span>
          <input v-model="当前城市" placeholder="输入城市" />
        </label>
        <label>
          <span>区县</span>
          <input v-model="当前区县" placeholder="输入区县" />
        </label>
      </div>
      <button type="button" class="文本按钮" @click="重置区域">重置区域</button>
    </section>

    <section class="线索列表卡">
      <div class="列表筛选区">
        <label class="搜索框">
          <span class="搜索图标" aria-hidden="true">⌕</span>
          <input
            v-model="搜索词"
            placeholder="搜索线索名称、客户、联系人、电话或编号"
            @keyup.enter="刷新列表()"
          />
        </label>
        <select v-model="当前行业" aria-label="行业">
          <option value="">行业</option>
          <option v-for="行业 in 线索行业选项" :key="行业" :value="行业">{{ 行业 }}</option>
        </select>
        <select v-model="当前规模" aria-label="企业规模">
          <option value="">企业规模</option>
          <option v-for="规模 in 线索企业规模选项" :key="规模" :value="规模">{{ 规模 }}</option>
        </select>
        <select v-model="当前资质" aria-label="客户资质">
          <option value="">客户资质</option>
          <option v-for="资质 in 线索客户资质选项" :key="资质" :value="资质">{{ 资质 }}</option>
        </select>
        <select v-model="当前价值等级" aria-label="价值等级">
          <option value="">价值等级</option>
          <option v-for="等级 in 线索价值等级选项" :key="等级.值" :value="等级.值">
            {{ 等级.标签 }}
          </option>
        </select>
        <select v-model="当前类型" aria-label="线索类型">
          <option value="">线索类型</option>
          <option v-for="类型 in 线索类型选项" :key="类型.值" :value="类型.值">
            {{ 类型.标签 }}
          </option>
        </select>
        <select v-model="当前来源" aria-label="线索来源">
          <option value="">线索来源</option>
          <option v-for="来源 in 线索来源选项" :key="来源.值" :value="来源.值">
            {{ 来源.标签 }}
          </option>
        </select>
        <select v-model="当前分派状态" aria-label="分派状态">
          <option value="">分派状态</option>
          <option value="pending">待派发</option>
          <option value="assigned">已指派</option>
          <option value="pending_claim">待认领</option>
          <option value="claimed">已认领</option>
        </select>
        <button type="button" class="文本按钮" @click="重置筛选">重置</button>
      </div>

      <div class="列表切换行">
        <div class="状态标签组">
          <button
            v-for="标签 in 标签列表"
            :key="标签"
            type="button"
            :class="{ 激活: 当前标签 === 标签 }"
            @click="切换标签(标签)"
          >
            {{ 标签 }}
          </button>
        </div>
        <div class="列表操作组">
          <span class="总条数">共 {{ 总条数 }} 条（{{ 当前标签 }}）</span>
          <button v-if="可新建" type="button" class="次按钮" @click="新建线索">＋ 新建线索</button>
          <button v-if="可新建" type="button" class="次按钮" @click="打开导入">批量导入</button>
          <button v-if="可新建" type="button" class="次按钮" @click="打开批量派发">
            批量派发{{ 选中数量 ? `（${选中数量}）` : "" }}
          </button>
          <button type="button" class="次按钮" @click="导出线索当前列表">导出</button>
        </div>
      </div>

      <div v-if="加载中" class="空状态">正在读取线索…</div>
      <div v-else class="表格滚动区">
        <table class="线索宽表">
          <thead>
            <tr>
              <th v-if="可新建" class="选择列">
                <input
                  type="checkbox"
                  :checked="当前页全选"
                  aria-label="全选当前页线索"
                  @change="切换当前页全选(($event.target as HTMLInputElement).checked)"
                />
              </th>
              <th>价值等级</th>
              <th class="主列">企业名称</th>
              <th class="次要列">行业</th>
              <th class="次要列">省 · 市 · 区县</th>
              <th class="次要列">规模</th>
              <th class="次要列">客户资质</th>
              <th class="次要列">关键信号</th>
              <th class="次要列">定价策略</th>
              <th>负责销售</th>
              <th class="次要列">招标信息</th>
              <th class="次要列">安全需求预估</th>
              <th class="操作列">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="线索 in 线索列表"
              :key="线索.id"
              :class="{ 已选中: 选中编号集合.has(线索.id) }"
              @click="打开详情(线索)"
            >
              <td v-if="可新建" class="选择列" @click.stop>
                <input
                  type="checkbox"
                  :checked="选中编号集合.has(线索.id)"
                  :aria-label="`选择线索 ${线索.编号}`"
                  @change="切换选中(线索.id)"
                />
              </td>
              <td>
                <span class="价值标签" :class="价值等级样式(线索)">
                  <i aria-hidden="true"></i>{{ 线索.价值等级名称 || "待定" }}
                </span>
              </td>
              <td class="主列">
                <div class="企业信息">
                  <strong :title="企业名称展示(线索)">{{ 企业名称展示(线索) }}</strong>
                  <small>{{ 线索.编号 }} · {{ 线索.标题 }}</small>
                </div>
              </td>
              <td class="次要列">{{ 线索.行业 || "—" }}</td>
              <td class="次要列">{{ 区域展示(线索) }}</td>
              <td class="次要列">{{ 线索.企业规模 || "—" }}</td>
              <td class="次要列">{{ 线索.客户资质 || "—" }}</td>
              <td class="次要列">
                <div v-if="关键信号列表(线索).length" class="信号列表">
                  <span
                    v-for="信号 in 关键信号列表(线索).slice(0, 2)"
                    :key="信号.文本"
                    :class="['信号', 信号.级别 === '高' ? '高' : 信号.级别 === '中' ? '中' : '低']"
                    :title="信号.文本"
                  >
                    {{ 信号.文本 }}
                  </span>
                  <span v-if="关键信号列表(线索).length > 2" class="更多信号">
                    +{{ 关键信号列表(线索).length - 2 }}
                  </span>
                </div>
                <span v-else>—</span>
              </td>
              <td class="次要列">{{ 线索.定价策略 || "—" }}</td>
              <td>{{ 负责人展示(线索) }}</td>
              <td class="次要列">{{ 招标状态(线索) }}</td>
              <td class="次要列">{{ 安全需求展示(线索) }}</td>
              <td class="操作列" @click.stop>
                <button type="button" @click="打开详情(线索)">详情</button>
                <button
                  v-if="是内部 && 线索.状态 !== 'converted'"
                  type="button"
                  class="主操作"
                  @click="
                    当前编号 = 线索.id;
                    载入详情(线索.id).then(打开分派渠道);
                  "
                >
                  派发
                </button>
                <button
                  v-else-if="!是内部 && 线索.认领状态 === 'unclaimed' && !线索.负责人编号"
                  type="button"
                  class="主操作"
                  @click="
                    当前编号 = 线索.id;
                    载入详情(线索.id).then(申请认领当前线索);
                  "
                >
                  认领
                </button>
                <button
                  v-else-if="!是内部 && 线索.负责人编号"
                  type="button"
                  @click="
                    当前编号 = 线索.id;
                    载入详情(线索.id).then(记录跟进);
                  "
                >
                  跟进
                </button>
              </td>
            </tr>
            <tr v-if="!线索列表.length">
              <td :colspan="可新建 ? 13 : 12" class="空行">当前筛选条件下没有线索。</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="分页条">
        <div class="分页信息">
          共 {{ 总条数 }} 条　第 {{ 总条数 ? (当前页 - 1) * 每页条数 + 1 : 0 }}-{{
            Math.min(当前页 * 每页条数, 总条数)
          }}
          条　第 {{ 当前页 }} / {{ 总页数 }} 页　每页
          <select v-model.number="每页条数" aria-label="每页条数">
            <option :value="20">20</option>
            <option :value="50">50</option>
            <option :value="100">100</option>
          </select>
          条
        </div>
        <div class="分页按钮">
          <button type="button" :disabled="当前页 <= 1" @click="跳页(1)">«</button>
          <button type="button" :disabled="当前页 <= 1" @click="跳页(当前页 - 1)">‹</button>
          <button
            v-for="(页, 序号) in 页码列表"
            :key="`${页}-${序号}`"
            type="button"
            :class="{ 当前页: 页 === 当前页 }"
            :disabled="页 === '…'"
            @click="跳页(页)"
          >
            {{ 页 }}
          </button>
          <button type="button" :disabled="当前页 >= 总页数" @click="跳页(当前页 + 1)">›</button>
          <button type="button" :disabled="当前页 >= 总页数" @click="跳页(总页数)">»</button>
          <label class="跳页">
            跳至
            <input v-model="跳转页码" inputmode="numeric" @keyup.enter="确认跳转" />
            页
          </label>
        </div>
      </div>
    </section>

    <el-dialog
      v-model="详情弹窗可见"
      width="1100px"
      append-to-body
      align-center
      :show-close="false"
      class="线索详情弹窗"
    >
      <div v-if="详情加载中" class="空状态">正在读取线索详情…</div>
      <div v-else-if="当前线索" class="线索详情壳">
        <header class="线索详情头">
          <div class="线索详情标题区">
            <div class="线索详情标题行">
              <h2>{{ 当前线索.客户名称 || 当前线索.标题 }}</h2>
              <span class="线索详情编号">{{ 当前线索.编号 }}</span>
            </div>
            <div class="线索详情元信息">
              <span>{{ 当前线索.区域 }}</span>
              <span>创建于 {{ 格式化时间(当前线索.创建时间) }}</span>
              <span>更新于 {{ 格式化时间(当前线索.更新时间) }}</span>
            </div>
            <div class="线索详情标签行">
              <span class="线索详情标签 主">{{ 当前线索.状态名称 }}</span>
              <span
                :class="[
                  '线索详情标签',
                  认领已驳回(当前线索) ? '危险' : 认领待审批(当前线索) ? '警告' : '',
                ]"
              >
                {{ 当前线索.认领状态名称 }}
              </span>
              <span class="线索详情标签">{{ 当前线索.来源名称 }}</span>
            </div>
          </div>
          <div class="线索详情头操作">
            <button
              v-if="当前线索.可操作.编辑"
              type="button"
              class="线索操作按钮"
              @click="编辑当前线索"
            >
              编辑线索
            </button>
            <button
              v-if="当前线索.可操作.分派渠道"
              type="button"
              class="线索操作按钮"
              :disabled="操作中"
              @click="打开分派渠道"
            >
              分派渠道
            </button>
            <button
              v-if="当前线索.可操作.申请认领"
              type="button"
              class="线索操作按钮 主操作"
              :disabled="操作中"
              @click="申请认领当前线索"
            >
              申请转为我的线索
            </button>
            <button
              v-if="当前线索.可操作.撤销认领"
              type="button"
              class="线索操作按钮"
              :disabled="操作中"
              @click="撤销当前认领"
            >
              撤销认领申请
            </button>
            <button
              v-if="当前线索.可操作.跟进"
              type="button"
              class="线索操作按钮 主操作"
              :disabled="操作中"
              @click="记录跟进"
            >
              记录跟进
            </button>
            <button
              type="button"
              class="线索详情关闭"
              aria-label="关闭线索详情"
              @click="详情弹窗可见 = false"
            >
              ×
            </button>
          </div>
        </header>

        <div class="线索详情主体">
          <div class="线索详情主列">
            <p
              v-if="
                认领待审批(当前线索) || 认领已驳回(当前线索) || (待渠道认领(当前线索) && !是内部)
              "
              class="线索认领提示"
              :class="{ 危险: 认领已驳回(当前线索) }"
            >
              {{ 认领提示(当前线索) }}
            </p>

            <div class="线索摘要条">
              <div class="线索摘要项">
                <span>归属渠道商</span>
                <strong>{{ 当前线索.渠道名称 || "暂未指定" }}</strong>
              </div>
              <div class="线索摘要项">
                <span>负责人</span>
                <strong>{{ 当前线索.负责人 || "暂未指定" }}</strong>
              </div>
              <div class="线索摘要项">
                <span>认领申请人</span>
                <strong>{{ 当前线索.认领申请人 || "—" }}</strong>
              </div>
              <div class="线索摘要项">
                <span>最近更新</span>
                <strong>{{ 格式化时间(当前线索.更新时间) }}</strong>
              </div>
            </div>

            <section class="线索分区">
              <header class="线索分区标题">
                <h3>线索档案</h3>
                <p>客户、归属与来源</p>
              </header>
              <div class="线索双列">
                <div class="线索字段">
                  <span>客户名称</span><strong>{{ 当前线索.客户名称 }}</strong>
                </div>
                <div class="线索字段">
                  <span>线索类型</span><strong>{{ 当前线索.线索类型名称 }}</strong>
                </div>
                <div class="线索字段">
                  <span>线索来源</span><strong>{{ 当前线索.来源名称 }}</strong>
                </div>
                <div class="线索字段">
                  <span>所属区域</span><strong>{{ 区域展示(当前线索) }}</strong>
                </div>
                <div class="线索字段">
                  <span>创建时间</span><strong>{{ 格式化时间(当前线索.创建时间) }}</strong>
                </div>
                <div class="线索字段">
                  <span>更新时间</span><strong>{{ 格式化时间(当前线索.更新时间) }}</strong>
                </div>
              </div>
            </section>

            <section class="线索分区">
              <header class="线索分区标题">
                <h3>企业画像</h3>
                <p>行业、规模、资质与安全需求</p>
              </header>
              <div class="线索画像网格">
                <div class="线索画像卡">
                  <span>行业</span><strong>{{ 当前线索.行业 || "未填写" }}</strong>
                </div>
                <div class="线索画像卡">
                  <span>企业规模</span><strong>{{ 当前线索.企业规模 || "未填写" }}</strong>
                </div>
                <div class="线索画像卡">
                  <span>客户资质</span><strong>{{ 当前线索.客户资质 || "未填写" }}</strong>
                </div>
                <div class="线索画像卡">
                  <span>价值等级</span><strong>{{ 当前线索.价值等级名称 }}</strong>
                </div>
              </div>
              <div class="线索双列 线索画像补充">
                <div class="线索字段">
                  <span>省 · 市 · 区县</span><strong>{{ 区域展示(当前线索) }}</strong>
                </div>
                <div class="线索字段">
                  <span>定价策略</span><strong>{{ 当前线索.定价策略 || "未填写" }}</strong>
                </div>
                <div class="线索字段">
                  <span>安全需求预估</span><strong>{{ 安全需求展示(当前线索) }}</strong>
                </div>
                <div class="线索字段">
                  <span>招标状态</span><strong>{{ 当前线索.招标信息.状态 || "—" }}</strong>
                </div>
              </div>
              <div v-if="当前线索.招标信息.标题" class="线索招标信息">
                <span>招标项目</span>
                <p>
                  {{ 当前线索.招标信息.标题 }}
                  <template v-if="当前线索.招标信息.编号"
                    >（{{ 当前线索.招标信息.编号 }}）</template
                  >
                </p>
                <a
                  v-if="当前线索.招标信息.链接"
                  :href="当前线索.招标信息.链接"
                  target="_blank"
                  rel="noreferrer"
                >
                  查看招标公告
                </a>
              </div>
              <div v-if="关键信号列表(当前线索).length" class="线索信号区">
                <span>关键信号</span>
                <div class="信号列表">
                  <span
                    v-for="信号 in 关键信号列表(当前线索)"
                    :key="信号.文本"
                    :class="['信号', 信号.级别 === '高' ? '高' : 信号.级别 === '中' ? '中' : '低']"
                  >
                    {{ 信号.文本 }}
                  </span>
                </div>
              </div>
            </section>

            <section class="线索分区">
              <header class="线索分区标题">
                <h3>联系人与需求</h3>
                <p>用于后续跟进和客户报备</p>
              </header>
              <div class="线索双列">
                <div class="线索字段">
                  <span>联系人</span><strong>{{ 当前线索.联系人 || "待补充" }}</strong>
                </div>
                <div class="线索字段">
                  <span>联系电话</span><strong>{{ 当前线索.联系电话 || "待补充" }}</strong>
                </div>
                <div class="线索字段">
                  <span>联系邮箱</span><strong>{{ 当前线索.联系邮箱 || "未填写" }}</strong>
                </div>
              </div>
              <p class="线索需求摘要">{{ 当前线索.需求摘要 || "未填写" }}</p>
            </section>

            <section v-if="当前线索.关联报备 || 当前线索.关联商机.length" class="线索分区">
              <header class="线索分区标题">
                <h3>关联业务</h3>
                <p>客户报备与商机</p>
              </header>
              <div class="线索关联列表">
                <div v-if="当前线索.关联报备" class="线索关联行">
                  <span class="线索关联标签">客户报备</span>
                  <strong>{{ 当前线索.关联报备.编号 }} · {{ 当前线索.关联报备.状态名称 }}</strong>
                </div>
                <div v-for="商机 in 当前线索.关联商机" :key="商机.id" class="线索关联行">
                  <span class="线索关联标签">关联商机</span>
                  <RouterLink :to="商机档案路径(商机.id)">
                    {{ 商机.编号 }} · {{ 商机.名称 }} · {{ 商机.阶段名称 }}
                  </RouterLink>
                </div>
              </div>
            </section>
          </div>

          <aside class="线索详情侧列">
            <section class="线索侧卡">
              <header class="线索侧标题">
                <div>
                  <h3>当前进度</h3>
                  <p>线索状态与下一步动作</p>
                </div>
              </header>
              <div class="线索状态列表">
                <div class="线索状态行">
                  <span>线索状态</span><strong>{{ 当前线索.状态名称 }}</strong>
                </div>
                <div class="线索状态行">
                  <span>认领状态</span><strong>{{ 当前线索.认领状态名称 }}</strong>
                </div>
                <div class="线索状态行">
                  <span>报备状态</span><strong>{{ 当前线索.报备状态名称 || "未发起" }}</strong>
                </div>
                <div class="线索状态行">
                  <span>最近更新</span><strong>{{ 格式化时间(当前线索.更新时间) }}</strong>
                </div>
              </div>
            </section>

            <section class="线索侧卡 线索跟进卡">
              <header class="线索侧标题">
                <div>
                  <h3>跟进记录</h3>
                  <p>持续沉淀客户沟通情况</p>
                </div>
                <button
                  v-if="当前线索.可操作.跟进"
                  type="button"
                  class="线索小操作"
                  :disabled="操作中"
                  @click="记录跟进"
                >
                  记录本次跟进
                </button>
              </header>
              <div class="线索侧滚动">
                <div v-if="当前线索.跟进记录.length" class="线索侧时间线">
                  <article v-for="跟进 in 当前线索.跟进记录" :key="跟进.id">
                    <div>
                      <strong>{{ 跟进.记录人 }}</strong
                      ><time>{{ 格式化时间(跟进.记录时间) }}</time>
                    </div>
                    <p>{{ 跟进.内容 }}</p>
                  </article>
                </div>
                <div v-else class="线索空状态">尚未记录跟进。</div>
              </div>
            </section>

            <section class="线索侧卡 线索操作卡">
              <header class="线索侧标题">
                <div>
                  <h3>操作记录</h3>
                  <p>全程留痕</p>
                </div>
              </header>
              <div class="线索侧滚动 线索操作滚动">
                <div v-if="操作动态.length" class="线索侧时间线">
                  <article v-for="(项, 序号) in 操作动态" :key="序号">
                    <div>
                      <strong>{{ 项.标题 }}</strong
                      ><time>{{ 项.时间 }}</time>
                    </div>
                    <p>{{ 项.说明 }}</p>
                  </article>
                </div>
                <div v-else class="线索空状态">暂无操作记录。</div>
              </div>
            </section>
          </aside>
        </div>

        <footer class="线索详情底栏">
          <span class="线索详情底提示"
            >所有关键动作均写入操作记录；关闭和归档后不再进入默认线索列表。</span
          >
          <div class="线索详情底操作">
            <button
              v-if="当前线索.可操作.转报备"
              type="button"
              class="线索操作按钮 主操作"
              :disabled="操作中"
              @click="打开转客户报备"
            >
              {{ 报备待重提(当前线索) ? "重新提交报备" : "转为客户报备与商机" }}
            </button>
            <button
              v-if="当前线索.可操作.关闭"
              type="button"
              class="线索操作按钮"
              :disabled="操作中"
              @click="关闭当前线索"
            >
              关闭线索
            </button>
            <button
              v-if="当前线索.可操作.归档"
              type="button"
              class="线索操作按钮 危险"
              :disabled="操作中"
              @click="归档当前线索"
            >
              归档线索
            </button>
          </div>
        </footer>
      </div>
    </el-dialog>

    <el-dialog
      v-model="分派弹窗可见"
      title="分派线索渠道"
      width="560px"
      append-to-body
      align-center
      class="线索表单弹窗"
    >
      <div class="弹窗表单">
        <label>
          <span>渠道商 <em>*</em></span>
          <select v-model="分派表单.渠道商">
            <option value="" disabled>请选择渠道商</option>
            <option v-for="渠道 in 分派渠道选项" :key="渠道.partnerUuid" :value="渠道.partnerUuid">
              {{ 渠道.partnerName }}（{{ 渠道等级展示(渠道) }}）
            </option>
          </select>
        </label>
        <label>
          <span>渠道负责人</span>
          <select v-model="分派表单.负责人" :disabled="分派成员加载中 || !分派表单.渠道商">
            <option value="">暂不指定，等待渠道员工认领</option>
            <option
              v-for="成员 in 分派成员候选"
              :key="成员.accountUserId || 成员.id"
              :value="成员.accountUserId || 成员.id"
            >
              {{ 成员.name }}（{{ 成员.username }}）
            </option>
          </select>
        </label>
        <label>
          <span>分派原因 <em>*</em></span>
          <textarea
            v-model="分派表单.分派原因"
            rows="3"
            maxlength="500"
            placeholder="请说明分派依据，例如区域协同、渠道报备来源或客户指定"
          />
        </label>
      </div>
      <template #footer>
        <div class="弹窗底部操作">
          <button
            type="button"
            class="线索操作按钮"
            :disabled="操作中"
            @click="分派弹窗可见 = false"
          >
            取消
          </button>
          <button
            type="button"
            class="线索操作按钮 主操作"
            :disabled="操作中"
            @click="提交分派渠道"
          >
            {{ 操作中 ? "分派中…" : "确认分派" }}
          </button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="批量派发可见"
      title="批量派发线索"
      width="580px"
      append-to-body
      align-center
      class="线索表单弹窗"
    >
      <p class="弹窗提示">
        已选择 {{ 选中数量 }} 条线索。批量派发要求线索属于同一区域，系统会整批校验并一次性提交。
      </p>
      <div class="弹窗表单">
        <label>
          <span>渠道商 <em>*</em></span>
          <select v-model="批量表单.渠道商">
            <option value="" disabled>请选择渠道商</option>
            <option v-for="渠道 in 批量渠道选项" :key="渠道.partnerUuid" :value="渠道.partnerUuid">
              {{ 渠道.partnerName }}（{{ 渠道等级展示(渠道) }}）
            </option>
          </select>
        </label>
        <label>
          <span>渠道负责人</span>
          <select v-model="批量表单.负责人" :disabled="批量成员加载中 || !批量表单.渠道商">
            <option value="">暂不指定，等待渠道员工认领</option>
            <option
              v-for="成员 in 批量成员"
              :key="成员.accountUserId || 成员.id"
              :value="成员.accountUserId || 成员.id"
            >
              {{ 成员.name }}（{{ 成员.username }}）
            </option>
          </select>
        </label>
        <label>
          <span>分派原因 <em>*</em></span>
          <textarea
            v-model="批量表单.分派原因"
            rows="3"
            maxlength="500"
            placeholder="请填写本次批量派发的业务依据"
          />
        </label>
      </div>
      <template #footer>
        <div class="弹窗底部操作">
          <button
            type="button"
            class="线索操作按钮"
            :disabled="操作中"
            @click="批量派发可见 = false"
          >
            取消
          </button>
          <button
            type="button"
            class="线索操作按钮 主操作"
            :disabled="操作中"
            @click="提交批量派发"
          >
            {{ 操作中 ? "提交中…" : "确认批量派发" }}
          </button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="导入可见"
      title="批量导入线索"
      width="760px"
      append-to-body
      align-center
      class="线索表单弹窗"
    >
      <p class="弹窗提示">
        支持标准线索模板和招投标采集表。招投标表可自动识别项目名称、采购单位、公告和地区；地区无法匹配时留空，后续在编辑线索中补齐区域。导入不会自动创建客户报备，单次最多
        1000 行。
      </p>
      <div class="导入工具">
        <button type="button" @click="下载导入模板">下载导入模板</button>
        <label class="文件选择">
          <input type="file" accept=".xlsx,.xls,.csv" @change="选择导入文件" />
          <span>{{ 导入文件名 || "选择 Excel / CSV 文件" }}</span>
        </label>
        <button type="button" :disabled="导入预检中 || !导入文件" @click="预检导入文件">
          {{ 导入预检中 ? "预检中…" : "预检文件" }}
        </button>
        <button
          type="button"
          class="主操作"
          :disabled="导入执行中 || !导入文件 || !导入预检 || 导入预检.validCount === 0"
          @click="执行导入"
        >
          {{ 导入执行中 ? "导入中…" : "确认导入" }}
        </button>
      </div>

      <div v-if="导入预检" class="导入结果">
        <p>
          共 {{ 导入预检.totalCount }} 行，可导入 {{ 导入预检.validCount }} 行，需修正
          {{ 导入预检.errorCount }} 行，待补区域 {{ 导入预检.regionEmptyCount }} 行。
          <span v-if="导入预检.mode === 'tender'">已识别为招投标采集表。</span>
        </p>
        <div v-if="导入预检.errorCount" class="错误表">
          <table>
            <thead>
              <tr>
                <th>行号</th>
                <th>错误原因</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="行 in 导入预检.preview.filter((项) => 项.errors.length)"
                :key="行.rowIndex"
              >
                <td>{{ 行.rowIndex }}</td>
                <td>{{ 行.errors.join("；") }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-if="导入结果" class="导入结果">
        <p>
          导入完成：成功 {{ 导入结果.success }} 条，失败 {{ 导入结果.failed }} 条，待补区域
          {{ 导入结果.regionEmptyCount }} 条。
        </p>
        <div v-if="导入结果.errors.length" class="错误表">
          <table>
            <thead>
              <tr>
                <th>行号</th>
                <th>失败原因</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="行 in 导入结果.errors" :key="行.rowIndex">
                <td>{{ 行.rowIndex }}</td>
                <td>{{ 行.message }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <template #footer>
        <div class="弹窗底部操作">
          <button type="button" class="线索操作按钮" @click="导入可见 = false">关闭</button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="转报备弹窗可见"
      :title="当前线索 && 报备待重提(当前线索) ? '重新提交客户报备与商机' : '转为客户报备与商机'"
      width="620px"
      append-to-body
      align-center
      class="线索表单弹窗 线索转报备弹窗"
    >
      <p class="弹窗提示">
        客户报备审批通过后，系统会同步创建客户和商机；行业、规模、省市区等企业画像会自动带入客户档案。
      </p>
      <div class="弹窗表单">
        <label class="转报备开关">
          <input v-model="转报备表单.hasOpportunity" type="checkbox" />
          <span>同时报备商机（推荐）</span>
        </label>
        <div v-if="是内部" class="两列表单">
          <label>
            <span>归属渠道商 <em>*</em></span>
            <select v-model="转报备表单.partnerId" @change="加载转报备成员()">
              <option value="" disabled>请选择渠道商</option>
              <option
                v-for="渠道 in 转报备渠道选项"
                :key="渠道.partnerUuid"
                :value="渠道.partnerUuid"
              >
                {{ 渠道.partnerName }}（{{ 渠道等级展示(渠道) }}）
              </option>
            </select>
          </label>
          <label>
            <span>渠道负责人</span>
            <select
              v-model="转报备表单.ownerUserId"
              :disabled="转报备成员加载中 || !转报备表单.partnerId"
            >
              <option value="">暂不指定，后续由渠道认领</option>
              <option
                v-for="成员 in 转报备成员候选"
                :key="成员.accountUserId || 成员.id"
                :value="成员.accountUserId || 成员.id"
              >
                {{ 成员.name }}（{{ 成员.username }}）
              </option>
            </select>
          </label>
        </div>
        <template v-if="转报备表单.hasOpportunity">
          <label>
            <span>项目名称 <em>*</em></span>
            <input
              v-model="转报备表单.projectName"
              maxlength="120"
              placeholder="请输入商机项目名称"
            />
          </label>
          <div class="两列表单">
            <label>
              <span>预计端点范围 <em>*</em></span>
              <select v-model="转报备表单.endpointRange">
                <option value="" disabled>请选择</option>
                <option v-for="范围 in 端点范围选项" :key="范围" :value="范围">{{ 范围 }}</option>
              </select>
            </label>
            <label>
              <span>区管销售 <em>*</em></span>
              <select v-model="转报备表单.assignedRegionManagerUserId">
                <option value="" disabled>请选择</option>
                <option
                  v-for="区管 in 归属候选.regionManagers"
                  :key="区管.userId"
                  :value="区管.userId"
                >
                  {{ 区管.displayName }}
                </option>
              </select>
            </label>
            <label>
              <span>预计金额</span>
              <input
                v-model="转报备表单.estimatedAmt"
                type="number"
                min="0"
                step="0.01"
                placeholder="选填"
              />
            </label>
            <label>
              <span>预计签约日期</span>
              <input v-model="转报备表单.signDate" type="date" />
            </label>
            <label>
              <span>客户保护期</span>
              <select v-model.number="转报备表单.protectDays">
                <option :value="90">90天</option>
                <option :value="180">180天</option>
                <option :value="365">365天</option>
              </select>
            </label>
          </div>
          <label>
            <span>项目备注</span>
            <textarea
              v-model="转报备表单.projectNotes"
              rows="2"
              maxlength="2000"
              placeholder="选填"
            />
          </label>
        </template>
        <label>
          <span>报备说明</span>
          <textarea v-model="转报备表单.remark" rows="2" maxlength="500" placeholder="选填" />
        </label>
      </div>
      <template #footer>
        <div class="弹窗底部操作">
          <button
            type="button"
            class="线索操作按钮"
            :disabled="操作中"
            @click="转报备弹窗可见 = false"
          >
            取消
          </button>
          <button
            type="button"
            class="线索操作按钮 主操作"
            :disabled="操作中"
            @click="提交转客户报备"
          >
            {{ 操作中 ? "提交中…" : "提交客户报备" }}
          </button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.线索页面 {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: calc(100% - 20px);
  max-width: none;
  min-width: 1180px;
  height: calc(100vh - var(--v3-board-topbar-h, 0px) - 20px);
  min-height: 620px;
  margin: 10px auto;
  padding: 11px 20px 20px;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px solid #cadbed;
  border-radius: 14px;
  background: var(--page, #edf5fc);
  box-shadow: 0 26px 64px rgba(31, 69, 111, 0.16);
}

.线索指标 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  height: 96px;
}

.指标卡 {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding: 9px 13px 8px;
  overflow: hidden;
  border: 1px solid #d8e7f6;
  border-radius: 10px;
  background: linear-gradient(135deg, #f7fbff 0%, #edf6ff 100%);
}

.指标名称 {
  color: #48617a;
}

.指标说明 {
  overflow: hidden;
  color: #7d8fa3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.区域工具条,
.线索列表卡 {
  border: 1px solid #dbe7f3;
  border-radius: 10px;
  background: #ffffff;
}

.区域工具条 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
}

.区域工具左 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.列表视图标识 {
  padding: 4px 10px;
  border: 1px solid #bcd4ee;
  border-radius: 6px;
  background: #eef6ff;
  color: #245c9e;
}

.区域工具条 label {
  display: flex;
  align-items: center;
  gap: 5px;
  color: #5b7086;
}

.区域工具条 select,
.区域工具条 input,
.列表筛选区 select,
.列表筛选区 input,
.分页条 select,
.分页条 input {
  height: 28px;
  box-sizing: border-box;
  padding: 0 8px;
  border: 1px solid #d7e3ef;
  border-radius: 6px;
  background: #fff;
  color: #22384f;
  font: inherit;
}

.区域工具条 input {
  width: 104px;
}

.线索列表卡 {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.列表筛选区 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid #edf2f8;
  background: #f8fbff;
}

.搜索框 {
  display: flex;
  flex: 1 1 240px;
  align-items: center;
  gap: 6px;
  min-width: 200px;
  height: 30px;
  padding: 0 9px;
  border: 1px solid #d7e3ef;
  border-radius: 6px;
  background: #fff;
}

.搜索框 input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
}

.搜索图标 {
  color: #7f93a8;
  font-size: 16px;
}

.列表筛选区 select {
  max-width: 128px;
}

.文本按钮 {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #2f69ed;
  line-height: 1;
  cursor: pointer;
}

.文本按钮:hover,
.文本按钮:focus-visible {
  background: #eef5ff;
  outline: none;
}

.列表切换行 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid #edf2f8;
}

.状态标签组 {
  display: flex;
  gap: 4px;
}

.状态标签组 button {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #5b7086;
  line-height: 1;
  cursor: pointer;
}

.状态标签组 button.激活 {
  background: #eaf2ff;
  color: #245c9e;
}

.列表操作组 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.总条数 {
  margin-right: 4px;
  color: #6c8095;
}

.次按钮 {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border: 1px solid #cfdded;
  border-radius: 7px;
  background: #fff;
  color: #2f4d6e;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}

.次按钮:hover {
  border-color: #9fc2e8;
  color: #245c9e;
}

.表格滚动区 {
  flex: 1;
  min-height: 220px;
  max-height: none;
  overflow: auto;
}

.线索宽表 {
  width: 100%;
  min-width: 1180px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}

.线索宽表 th,
.线索宽表 td {
  padding: 9px 10px;
  border-bottom: 1px solid #edf2f8;
  color: #22384f;
  text-align: left;
  vertical-align: middle;
}

.线索宽表 th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: #f7fafd;
  color: #5b7086;
  white-space: nowrap;
}

.线索宽表 tbody tr {
  cursor: pointer;
}

.线索宽表 tbody tr:hover,
.线索宽表 tbody tr.已选中 {
  background: #f2f8ff;
}

.选择列 {
  width: 38px;
  text-align: center !important;
}

.主列 {
  width: 220px;
}

.操作列 {
  width: 128px;
  white-space: nowrap;
}

.次要列 {
  width: 120px;
}

.企业信息 {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.企业信息 strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.企业信息 small {
  overflow: hidden;
  color: #7d8fa3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.价值标签 {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #6c8095;
  white-space: nowrap;
}

.价值标签 i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #b6c3d1;
}

.价值标签.高 {
  color: #c0392b;
}

.价值标签.高 i {
  background: #e74c3c;
}

.价值标签.中 {
  color: #b9770e;
}

.价值标签.中 i {
  background: #f39c12;
}

.价值标签.低 {
  color: #2471a3;
}

.价值标签.低 i {
  background: #3498db;
}

.信号列表 {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.信号 {
  overflow: hidden;
  max-width: 130px;
  color: #c0392b;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.信号.中 {
  color: #b9770e;
}

.信号.低 {
  color: #2471a3;
}

.更多信号 {
  color: #7d8fa3;
}

.操作列 button {
  display: inline-flex;
  align-items: center;
  height: 24px;
  margin-right: 4px;
  padding: 0 8px;
  border: 1px solid #d7e3ef;
  border-radius: 5px;
  background: #fff;
  color: #2f4d6e;
  line-height: 1;
  cursor: pointer;
}

.操作列 button.主操作,
.主操作 {
  border-color: #2f69ed;
  background: #2f69ed;
  color: #fff;
}

.分页条 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-top: 1px solid #edf2f8;
  color: #5b7086;
}

.分页信息 {
  display: flex;
  align-items: center;
  gap: 4px;
}

.分页按钮 {
  display: flex;
  align-items: center;
  gap: 3px;
}

.分页按钮 button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid #d7e3ef;
  border-radius: 5px;
  background: #fff;
  color: #2f4d6e;
  line-height: 1;
  cursor: pointer;
}

.分页按钮 button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.分页按钮 button.当前页 {
  border-color: #2f69ed;
  background: #2f69ed;
  color: #fff;
}

.跳页 {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}

.跳页 input {
  width: 42px;
  text-align: center;
}

.空状态 {
  display: grid;
  place-items: center;
  min-height: 120px;
  padding: 18px;
  color: #7d8fa3;
}

.空状态.紧凑 {
  min-height: 60px;
}

.空行 {
  padding: 36px 12px !important;
  color: #7d8fa3;
  text-align: center !important;
}

.线索详情壳 {
  display: flex;
  flex-direction: column;
  height: 816px;
  max-height: calc(100vh - 40px);
  background: #f8fafb;
  color: #22384f;
}

:global(.线索详情弹窗) {
  width: 1100px;
  max-width: calc(100vw - 34px);
  max-height: calc(100vh - 34px);
  padding: 0;
  overflow: hidden;
  border-radius: 16px;
}

:global(.线索详情弹窗 .el-dialog__header) {
  display: none;
}

:global(.线索详情弹窗 .el-dialog__body) {
  padding: 0;
  max-height: calc(100vh - 34px);
  overflow: hidden;
}

.线索详情头 {
  position: relative;
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  padding: 20px 22px 17px 28px;
  border-bottom: 1px solid #e3ebf4;
  background: #fff;
}

.线索详情头::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 5px;
  background: linear-gradient(180deg, #2463e9, #6fa3f5);
}

.线索详情标题区 {
  min-width: 0;
  flex: 1;
}

.线索详情标题行 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.线索详情标题行 h2 {
  overflow: hidden;
  margin: 0;
  color: #1d334a;
  font-size: 20px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.线索详情编号 {
  flex: none;
  padding: 3px 8px;
  border-radius: 5px;
  background: #f4f8fd;
  color: #6a7c8e;
  font-size: 11px;
}

.线索详情元信息 {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 14px;
  margin-top: 7px;
  color: #7d8fa3;
  font-size: 11px;
}

.线索详情标签行 {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 11px;
}

.线索详情标签 {
  display: inline-flex;
  align-items: center;
  height: 23px;
  padding: 0 9px;
  border: 1px solid #d2e2ef;
  border-radius: 999px;
  background: #f7fbfe;
  color: #587088;
  font-size: 11px;
  white-space: nowrap;
}

.线索详情标签.主 {
  border-color: #b8d2f7;
  background: #eaf3ff;
  color: #1f5fb8;
}

.线索详情标签.警告 {
  border-color: #efd6a8;
  background: #fff9eb;
  color: #9b6219;
}

.线索详情标签.危险 {
  border-color: #efc5c8;
  background: #fff4f5;
  color: #a93f48;
}

.线索详情头操作 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  max-width: 610px;
}

.线索操作按钮,
.线索小操作,
.导入工具 button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 30px;
  padding: 0 11px;
  border: 1px solid #cfdded;
  border-radius: 7px;
  background: #fff;
  color: #33506e;
  font-family: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}

.线索操作按钮.主操作,
.线索小操作.主操作 {
  border-color: #2463e9;
  background: #2463e9;
  color: #fff;
  box-shadow: 0 4px 10px rgba(36, 99, 233, 0.16);
}

.线索操作按钮.危险 {
  border-color: #e4bfc2;
  background: #fff;
  color: #ad3d46;
}

.线索操作按钮:disabled,
.线索小操作:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.弹窗底部操作 {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.弹窗底部操作 .线索操作按钮 {
  min-width: 72px;
}

:global(.线索表单弹窗) {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 32px);
  margin: auto;
  overflow: hidden;
}

:global(.线索表单弹窗 .el-dialog__header),
:global(.线索表单弹窗 .el-dialog__footer) {
  flex: none;
}

:global(.线索表单弹窗 .el-dialog__body) {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.线索详情关闭 {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #7c8ea1;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}

.线索详情关闭:hover {
  background: #f2f6fb;
  color: #36516f;
}

.线索详情主体 {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 292px;
  gap: 16px;
  min-height: 0;
  padding: 16px 22px 18px;
  overflow-y: auto;
  background: #f8fafb;
}

.线索详情主列,
.线索详情侧列 {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.线索认领提示 {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid #f0d59a;
  border-radius: 9px;
  background: #fff9e8;
  color: #7a5412;
  font-size: 12px;
  line-height: 1.6;
}

.线索认领提示.危险 {
  border-color: #efc4c4;
  background: #fff2f2;
  color: #9b2f2f;
}

.线索摘要条 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.线索摘要项 {
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid #e6eef7;
  border-radius: 9px;
  background: #fff;
}

.线索摘要项 span,
.线索画像卡 span {
  display: block;
  color: #8a9aab;
  font-size: 10px;
}

.线索摘要项 strong,
.线索画像卡 strong {
  display: block;
  overflow: hidden;
  margin-top: 4px;
  color: #31506e;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.线索分区,
.线索侧卡 {
  padding: 14px 16px;
  border: 1px solid #e2ebf4;
  border-radius: 10px;
  background: #fff;
}

.线索分区标题 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 9px;
  margin-bottom: 10px;
}

.线索分区标题 h3,
.线索侧标题 h3 {
  margin: 0;
  color: #263f57;
  font-size: 15px;
}

.线索分区标题 p,
.线索侧标题 p {
  margin: 0;
  color: #8999a9;
  font-size: 10px;
}

.线索双列 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 20px;
}

.线索字段 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
  padding: 8px 0;
  border-bottom: 1px dashed #e9f0f7;
}

.线索字段 span {
  flex: none;
  color: #8193a5;
  font-size: 11px;
}

.线索字段 strong {
  min-width: 0;
  color: #31506e;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  text-align: right;
  overflow-wrap: anywhere;
}

.线索画像网格 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.线索画像卡 {
  min-width: 0;
  padding: 10px;
  border: 1px solid #e5eef7;
  border-radius: 9px;
  background: #f9fcff;
}

.线索画像补充 {
  margin-top: 9px;
}

.线索招标信息,
.线索信号区 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #e9f0f7;
}

.线索招标信息 > span,
.线索信号区 > span {
  flex: none;
  color: #8193a5;
  font-size: 11px;
}

.线索招标信息 p {
  margin: 0;
  color: #31506e;
  font-size: 12px;
  line-height: 1.55;
}

.线索招标信息 a,
.线索关联行 a {
  color: #2f69ed;
  font-size: 11px;
  text-decoration: none;
}

.线索信号区 .信号列表 {
  flex-direction: row;
  flex-wrap: wrap;
  gap: 5px;
}

.线索信号区 .信号 {
  max-width: none;
  padding: 2px 7px;
  border-radius: 5px;
  background: #f4f8fc;
  font-size: 11px;
}

.线索需求摘要 {
  margin: 10px 0 0;
  padding: 9px 11px;
  border-radius: 8px;
  background: #f7faff;
  color: #48657f;
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
}

.线索关联列表 {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.线索关联行 {
  display: flex;
  align-items: baseline;
  gap: 9px;
  min-width: 0;
  padding: 7px 9px;
  border-radius: 7px;
  background: #f8fbff;
  font-size: 12px;
}

.线索关联标签 {
  flex: none;
  color: #8193a5;
  font-size: 11px;
}

.线索关联行 strong {
  color: #31506e;
  font-size: 12px;
  font-weight: 400;
}

.线索详情侧列 {
  min-width: 0;
}

.线索侧标题 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 9px;
}

.线索小操作 {
  min-height: 27px;
  padding: 0 9px;
  font-size: 11px;
}

.线索状态列表 {
  display: flex;
  flex-direction: column;
}

.线索状态行 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  border-bottom: 1px dashed #e9f0f7;
  font-size: 11px;
}

.线索状态行:last-child {
  border-bottom: 0;
}

.线索状态行 span {
  color: #8193a5;
}

.线索状态行 strong {
  color: #31506e;
  font-weight: 400;
  text-align: right;
}

.线索侧滚动 {
  max-height: 190px;
  margin-top: 2px;
  padding-right: 4px;
  overflow-y: auto;
}

.线索操作滚动 {
  max-height: 220px;
}

.线索侧时间线 {
  position: relative;
  display: flex;
  flex-direction: column;
  padding-left: 15px;
}

.线索侧时间线::before {
  content: "";
  position: absolute;
  left: 4px;
  top: 4px;
  bottom: 6px;
  width: 1px;
  background: #dbe7f3;
}

.线索侧时间线 article {
  position: relative;
  padding-bottom: 12px;
}

.线索侧时间线 article:last-child {
  padding-bottom: 0;
}

.线索侧时间线 article::before {
  content: "";
  position: absolute;
  left: -15px;
  top: 4px;
  width: 8px;
  height: 8px;
  border: 2px solid #2d6ce9;
  border-radius: 50%;
  background: #fff;
}

.线索侧时间线 article > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.线索侧时间线 strong {
  color: #31506e;
  font-size: 11px;
  font-weight: 400;
}

.线索侧时间线 time {
  flex: none;
  color: #9aa8b6;
  font-size: 10px;
}

.线索侧时间线 p {
  margin: 4px 0 0;
  color: #7f91a3;
  font-size: 10px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.线索空状态 {
  padding: 15px 10px;
  border-radius: 7px;
  background: #f8fbff;
  color: #93a2b1;
  font-size: 11px;
  text-align: center;
}

.线索详情底栏 {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 60px;
  padding: 8px 22px;
  border-top: 1px solid #e3ebf4;
  background: #fff;
}

.线索详情底提示 {
  color: #91a1b1;
  font-size: 10px;
  line-height: 1.5;
}

.线索详情底操作 {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 1080px) {
  .线索详情壳 {
    height: auto;
  }

  .线索详情主体 {
    grid-template-columns: 1fr;
  }

  .线索详情侧列 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .线索详情头 {
    flex-direction: column;
  }

  .线索详情头操作 {
    justify-content: flex-start;
    max-width: none;
  }
}

@media (max-width: 720px) {
  .线索摘要条,
  .线索画像网格,
  .线索双列,
  .线索详情侧列 {
    grid-template-columns: 1fr;
  }

  .线索详情主体 {
    padding: 12px;
  }

  .线索详情底栏 {
    align-items: flex-start;
    flex-direction: column;
  }
}

.弹窗提示 {
  margin: 0 0 12px;
  padding: 9px 11px;
  border-radius: 7px;
  background: #f5f8fc;
  color: #5b7086;
  line-height: 1.6;
}

.弹窗表单 {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.弹窗表单 label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: #48617a;
}

.弹窗表单 label > span em {
  color: #d64545;
  font-style: normal;
}

.弹窗表单 input:not([type="checkbox"]),
.弹窗表单 select,
.弹窗表单 textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 9px;
  border: 1px solid #d7e3ef;
  border-radius: 6px;
  background: #fff;
  color: #22384f;
  font: inherit;
}

.弹窗表单 textarea {
  resize: vertical;
}

.转报备开关 {
  flex-direction: row !important;
  align-items: center;
  gap: 8px !important;
}

.转报备开关 input {
  width: 15px;
  height: 15px;
}

.两列表单 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.导入工具 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.文件选择 {
  position: relative;
  overflow: hidden;
  padding: 5px 10px;
  border: 1px dashed #b9cee3;
  border-radius: 6px;
  background: #f8fbff;
  color: #48617a;
  cursor: pointer;
}

.文件选择 input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.导入结果 {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid #e1ebf5;
  border-radius: 8px;
  background: #fbfdff;
}

.导入结果 p {
  margin: 0 0 8px;
}

.错误表 {
  max-height: 240px;
  overflow: auto;
}

.错误表 table {
  width: 100%;
  border-collapse: collapse;
}

.错误表 th,
.错误表 td {
  padding: 6px 8px;
  border-bottom: 1px solid #edf2f8;
  text-align: left;
  vertical-align: top;
}

.错误表 th {
  background: #f7fafd;
  color: #5b7086;
}

@media (max-width: 1366px) {
  .线索宽表 .次要列 {
    display: none;
  }

  .线索宽表 {
    min-width: 760px;
  }
}

@media (max-width: 1180px) {
  .线索指标 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    height: auto;
  }
}

@media (max-width: 900px) {
  .线索指标 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .信息网格,
  .两列表单 {
    grid-template-columns: 1fr;
  }

  .区域工具条 {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
