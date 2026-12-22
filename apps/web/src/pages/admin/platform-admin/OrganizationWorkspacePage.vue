<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { 退出登录 } from "../../../api/auth-client.js";
import {
  type 业务角色,
  type 任职,
  type 企业微信同步状态,
  type 企业微信映射导入预览,
  停用泛微OA身份,
  创建业务角色,
  创建任职,
  创建泛微OA身份候选,
  创建用户,
  创建组织,
  创建证书模板,
  type 同步差异,
  type 同步批次,
  type 外部身份映射结果,
  导入成员,
  导入部门,
  导出成员,
  导出部门,
  type 岗位,
  延期证书 as 延期证书API,
  type 成员业务角色,
  type 成员证书,
  指派成员业务角色,
  type 接口对象,
  撤销证书 as 撤销证书API,
  type 数据范围绑定,
  更新任职 as 更新任职API,
  更新泛微OA身份候选,
  更新用户,
  更新用户状态,
  更新组织,
  更新组织状态,
  更新证书模板,
  type 权限字典资源,
  type 权限角色,
  查询业务角色,
  查询任职,
  查询企微同步差异,
  查询企微同步批次,
  查询区域列表,
  查询外部身份映射,
  查询岗位,
  查询成员业务角色,
  查询成员证书,
  查询权限字典,
  查询权限角色,
  查询用户权限角色,
  查询离职交接,
  查询角色数据范围,
  查询证书模板,
  查询负责人关系,
  type 泛微OA身份候选,
  type 泛微OA身份详情,
  生成组织幂等键,
  确认企业微信身份导入,
  确认泛微OA身份候选,
  type 离职交接单,
  type 组织单元,
  type 组织导入预览,
  组织接口错误,
  type 组织状态,
  结束任职 as 结束任职API,
  结束成员业务角色,
  type 证书模板,
  读取企微同步状态,
  读取泛微OA身份,
  读取渠道组织树,
  读取用户列表,
  读取组织树,
  读取组织状态,
  type 负责人关系,
  type 账号台账行,
  重置用户密码,
  颁发证书 as 颁发证书API,
  预览企业微信身份导入,
  预览成员导入,
  预览部门导入,
  驳回泛微OA身份候选,
} from "../../../api/organization-client.js";
import type { 指标项 } from "../../../components/war/types.js";
import WarKpis from "../../../components/war/WarKpis.vue";
import { 证书到期风险 } from "../../../features/certificate/certificate-state.js";
import {
  发证状态文本,
  方向列表,
  族名称,
  等级列表,
  等级文本,
  认证族选项,
} from "../../../features/certificate/certification-catalog.js";
import {
  查询产品大类,
  查询产品套餐,
  查询产品模块,
  查询功能产品,
  查询硬件产品,
} from "../../../features/product/product-catalog-client.js";
import { 登录用户名错误 } from "../../../shared/format/login-username.js";
import { 联系电话错误 } from "../../../shared/format/phone.js";

type 页面栏目 =
  | "units"
  | "staff"
  | "business-roles"
  | "certifications"
  | "offboarding"
  | "directory-sync"
  | "external-identities"
  | "access";
type 新建类型 = "unit" | "position" | "businessRole" | "certificationTemplate";

interface 导航项 {
  栏目: 页面栏目;
  名称: string;
  路径: string;
}

interface 树节点数据 extends 接口对象 {
  id: string;
  label: string;
  type?: string;
  status: string;
  unitCode?: string;
  unitType?: string;
  parentUnitId?: string | null;
  sortOrder?: number;
  rowVersion?: number;
  members: 接口对象[];
  children?: 树节点数据[];
}

interface 统一用户搜索项 {
  userId: string;
  username: string;
  displayName: string;
  orgUnitId: string;
  部门路径: string;
}

interface 统一搜索项 {
  value: string;
  描述: string;
  类型: "部门" | "用户";
  部门Id: string;
  用户名?: string;
  用户Id?: string;
}

interface 成员概要 extends 接口对象 {
  assignmentId: string;
  userId: string;
  username: string;
  displayName: string;
  isPrimary: boolean;
  positionName: string;
  effectiveAt: string;
  expiredAt: string | null;
  直属负责人: string;
  证书: 成员证书[];
  所属部门: string;
}

interface 渠道成员概要 extends 接口对象 {
  id: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
}

interface 编辑账号状态 extends 接口对象 {
  id: string;
  username: string;
  name: string;
  role: string;
  status: string;
  phone?: string;
  email?: string;
  bigRegion?: string;
  region?: string;
  remark?: string;
  createdAt?: string;
}

const 路由 = useRoute();
const 路由器 = useRouter();
const 加载中 = ref(true);
const 提交中 = ref(false);
const 移动访问 = ref(false);
const 已启动桌面数据加载 = ref(false);
const 错误提示 = ref("");
const 同步错误提示 = ref("");
const 组织功能状态 = ref<组织状态 | null>(null);
const 组织树 = ref<组织单元[]>([]);
const 渠道组织树 = ref<Array<接口对象 & { children?: 接口对象[]; members?: 接口对象[] }>>([]);
const 区域列表 = ref<
  Array<{
    id: string;
    regionCode?: string;
    regionName: string;
    parentRegionId?: string | null;
    regionLevel?: string;
  }>
>([]);
const 岗位列表 = ref<岗位[]>([]);
const 任职列表 = ref<任职[]>([]);
const 业务角色列表 = ref<业务角色[]>([]);
const 负责人关系列表 = ref<负责人关系[]>([]);
const 成员业务角色列表 = ref<成员业务角色[]>([]);
const 证书模板列表 = ref<证书模板[]>([]);
const 成员证书列表 = ref<成员证书[]>([]);
const 离职交接列表 = ref<离职交接单[]>([]);
const 企微同步状态 = ref<企业微信同步状态 | null>(null);
const 企微映射文件输入 = ref<HTMLInputElement | null>(null);
const 企微映射文件 = ref<File | null>(null);
const 企微映射预览 = ref<企业微信映射导入预览 | null>(null);
const 企微映射导入中 = ref(false);
const 同步批次列表 = ref<同步批次[]>([]);
const 同步差异列表 = ref<同步差异[]>([]);
const 部门文件输入 = ref<HTMLInputElement | null>(null);
const 成员文件输入 = ref<HTMLInputElement | null>(null);
const 部门导入预览 = ref<组织导入预览 | null>(null);
const 成员导入预览 = ref<组织导入预览 | null>(null);
const 部门树引用 = ref<{
  filter: (值: string) => void;
  setCurrentKey: (键: string) => void;
} | null>(null);
const 部门搜索词 = ref("");
const 成员搜索词 = ref("");
const 统一搜索词 = ref("");
const 成员高亮用户Id = ref("");
const 选中部门Id = ref<string | null>(null);
const 渠道树引用 = ref<{ filter: (值: string) => void } | null>(null);
const 渠道搜索词 = ref("");
const 渠道成员搜索词 = ref("");
const 选中渠道Id = ref<string | null>(null);
const 新建弹窗打开 = ref(false);
const 当前新建类型 = ref<新建类型>("unit");
const 部门编辑弹窗打开 = ref(false);
const 部门编辑表单 = reactive({
  id: "",
  unitName: "",
  parentUnitId: "",
  sortOrder: 0,
  rowVersion: 0,
  status: "",
});
const 证书模板编辑弹窗打开 = ref(false);
const 证书模板编辑表单 = reactive({
  id: "",
  templateName: "",
  certificationFamily: "after_sales",
  certificationLevel: "LCSA",
  directionCode: "1",
  productFamily: "EPP",
  certificationProductName: "",
  isLegacy: false,
  issuerName: "",
  validityMonths: 24 as number | undefined,
  products: [] as string[],
  rowVersion: 0,
});
const 证书产品选项 = ref<
  Array<{ value: string; label: string; refType: string; refId: string; group: string }>
>([]);

const 账号列表 = ref<账号台账行[]>([]);
const 新建用户弹窗打开 = ref(false);
const 编辑抽屉打开 = ref(false);
const 编辑用户 = ref<编辑账号状态 | null>(null);
const 外部身份映射数据 = ref<外部身份映射结果 | null>(null);
const 外部身份映射加载中 = ref(false);
const 外部身份映射错误 = ref("");
const 外部身份筛选 = reactive({
  keyword: "",
  regionId: "",
  roleCode: "",
  provider: "all",
  mappingStatus: "all",
  includeInactive: false,
  page: 1,
  pageSize: 20,
});
const 编辑用户任职 = ref<任职[]>([]);
const 编辑用户业务角色 = ref<成员业务角色[]>([]);
const 编辑用户证书 = ref<成员证书[]>([]);
const 编辑用户权限角色 = ref<权限角色[]>([]);
const 泛微OA身份 = ref<泛微OA身份详情 | null>(null);
const 基本信息表单 = reactive({
  username: "",
  name: "",
  phone: "",
  email: "",
  status: "active",
});
const 泛微候选表单 = reactive<{
  externalSubject: string;
  externalUsername: string;
  sourceCode: "manual" | "eteams_directory";
}>({ externalSubject: "", externalUsername: "", sourceCode: "manual" });
const 新任职表单 = reactive({ orgUnitId: "", positionId: "", isPrimary: false });
const 新业务角色表单 = reactive({ businessRoleId: "" });
const 新证书表单 = reactive({ certificationTemplateId: "", certificateNo: "", expiresOn: "" });
const 新建用户表单 = reactive({
  username: "",
  name: "",
  phone: "",
  email: "",
  password: "123456",
  status: "active",
  role: "staff",
  bigRegion: "",
  region: "",
  orgUnitId: "",
  isPrimary: true,
  positionId: "",
  businessRoleIds: [] as string[],
  certificationTemplateId: "",
  certificateExpiresOn: "",
});

const 调整任职弹窗打开 = ref(false);
const 调整任职表单 = reactive({
  id: "",
  userId: "",
  displayName: "",
  orgUnitId: "",
  positionId: "",
  rowVersion: 0,
});
const 延期证书弹窗打开 = ref(false);
const 延期证书表单 = reactive({
  id: "",
  templateName: "",
  expiresOn: "",
  rowVersion: 0,
});
const 权限角色列表 = ref<权限角色[]>([]);
const 权限字典资源列表 = ref<权限字典资源[]>([]);
const 权限加载中 = ref(false);
const 权限错误 = ref("");
const 选中权限角色Id = ref("");
const 选中角色数据范围 = ref<数据范围绑定[]>([]);

/** 区域必须来自组织主数据；大区与负责区域均按 parentRegionId 实时归组。 */
const 大区列表 = computed(() =>
  区域列表.value
    .filter((区域) => 区域.regionLevel === "big_region")
    .map((大区) => ({
      id: 大区.id,
      label: 大区.regionName,
      regions: 区域列表.value
        .filter((区域) => 区域.regionLevel === "region" && 区域.parentRegionId === 大区.id)
        .map((区域) => ({ id: 区域.id, label: 区域.regionName })),
    })),
);
const 新建用户区域分组 = computed(() =>
  大区列表.value.filter(
    (大区) =>
      (!新建用户表单.bigRegion || 大区.label === 新建用户表单.bigRegion) && 大区.regions.length > 0,
  ),
);
const 新建用户全部区域 = computed(() => 新建用户区域分组.value.flatMap((大区) => 大区.regions));
const 新建用户需要区域 = computed(() => ["admin", "region_manager"].includes(新建用户表单.role));
/**
 * 区域管理角色只能任职到已绑定正式区域的部门。
 * 大区节点本身没有 regionId，必须选择其下具体区域，否则后端会拒绝且会留下半成品账号。
 */
const 新建用户可选部门 = computed(() =>
  新建用户需要区域.value
    ? 平铺组织列表.value.filter((组织) => Boolean(组织.regionId))
    : 平铺组织列表.value,
);
const 选中权限角色 = computed(
  () => 权限角色列表.value.find((角色) => 角色.id === 选中权限角色Id.value) || null,
);
const 权限名称映射 = computed(() => {
  const 映射 = new Map<string, string>();
  for (const 资源 of 权限字典资源列表.value) {
    for (const 权限 of 资源.permissions) 映射.set(权限.permissionCode, 权限.permissionName);
  }
  return 映射;
});

/**
 * 工作区基础路径：独立全屏工作区走 /workspace/...，管理端内嵌走 /admin/organization，
 * 页内栏目切换必须留在当前形态下，避免从顶部「配置」二级菜单进入后被弹出外壳。
 */
const 当前路径 = computed(() => 路由.path || "");
const 内嵌管理端 = computed(() => 当前路径.value.startsWith("/admin/organization"));
const 工作区前缀 = computed(() =>
  内嵌管理端.value ? "/admin/organization" : "/workspace/admin/platform-admin/organization",
);

const 导航项列表 = computed<导航项[]>(() =>
  (
    [
      { 栏目: "units", 名称: "组织与岗位", 片段: "units" },
      { 栏目: "staff", 名称: "人员与任职", 片段: "staff" },
      { 栏目: "business-roles", 名称: "业务角色", 片段: "business-roles" },
      { 栏目: "certifications", 名称: "证书管理", 片段: "certifications" },
      { 栏目: "access", 名称: "权限与范围", 片段: "data-scopes" },
      { 栏目: "offboarding", 名称: "离职交接", 片段: "offboarding" },
      { 栏目: "directory-sync", 名称: "企微同步", 片段: "directory-sync" },
      { 栏目: "external-identities", 名称: "外部身份映射", 片段: "external-identities" },
    ] as Array<{ 栏目: 页面栏目; 名称: string; 片段: string }>
  ).map((项) => ({ 栏目: 项.栏目, 名称: 项.名称, 路径: `${工作区前缀.value}/${项.片段}` })),
);

const 新建表单 = reactive({
  unitCode: "",
  unitName: "",
  unitType: "department",
  parentUnitId: "",
  sortOrder: 0,
  orgUnitId: "",
  positionCode: "",
  positionName: "",
  positionCategory: "other",
  roleCode: "",
  roleName: "",
  domainCode: "internal",
  roleCategory: "other",
  templateCode: "",
  templateName: "",
  certificationFamily: "after_sales",
  certificationLevel: "LCSA",
  directionCode: "1",
  productFamily: "EPP",
  certificationProductName: "",
  isLegacy: false,
  issuerName: "",
  validityMonths: 24 as number | undefined,
  products: [] as string[],
});

const 新建可用等级 = computed(() => 等级列表(新建表单.certificationFamily));
const 新建可用方向 = computed(() => 方向列表(新建表单.certificationFamily));
const 编辑可用等级 = computed(() => 等级列表(证书模板编辑表单.certificationFamily));
const 编辑可用方向 = computed(() => 方向列表(证书模板编辑表单.certificationFamily));

function 切换新建认证族(): void {
  const 等级 = 新建可用等级.value[0] || "";
  const 方向 = 新建可用方向.value[0];
  新建表单.certificationLevel = 等级;
  新建表单.directionCode = 方向?.code || "";
  新建表单.productFamily = 方向?.productFamily || "";
  新建表单.certificationProductName = 方向?.productName || "";
}

function 更新新建认证产品(): void {
  const 方向 = 新建可用方向.value.find((项) => 项.code === 新建表单.directionCode);
  新建表单.productFamily = 方向?.productFamily || 新建表单.productFamily;
  新建表单.certificationProductName = 方向?.productName || "";
}

function 切换编辑认证族(): void {
  const 等级 = 编辑可用等级.value[0] || "";
  const 方向 = 编辑可用方向.value[0];
  证书模板编辑表单.certificationLevel = 等级;
  证书模板编辑表单.directionCode = 方向?.code || "";
  证书模板编辑表单.productFamily = 方向?.productFamily || "";
  证书模板编辑表单.certificationProductName = 方向?.productName || "";
}

function 更新编辑认证产品(): void {
  const 方向 = 编辑可用方向.value.find((项) => 项.code === 证书模板编辑表单.directionCode);
  证书模板编辑表单.productFamily = 方向?.productFamily || 证书模板编辑表单.productFamily;
  证书模板编辑表单.certificationProductName = 方向?.productName || "";
}

function 方向名称(族: string, 编码: string): string {
  return 方向列表(族).find((方向) => 方向.code === 编码)?.name || 编码;
}

const 当前栏目 = computed<页面栏目>(() => (路由.meta.组织栏目 as 页面栏目 | undefined) || "units");
const 当前导航 = computed(
  () =>
    导航项列表.value.find((item) => item.栏目 === 当前栏目.value) ?? {
      栏目: "units" as const,
      名称: "组织与岗位",
      路径: `${工作区前缀.value}/units`,
    },
);
const 已启用 = computed(() => 组织功能状态.value?.enabled === true);
const 可写 = computed(() => 已启用.value && 组织功能状态.value?.writeEnabled === true);
const 平铺组织列表 = computed(() => 展开组织树(组织树.value));
const _平铺渠道组织列表 = computed(() => 展开渠道树(渠道组织树.value));
const 树节点属性 = { label: "label", children: "children" };
const 树数据 = computed<树节点数据[]>(() => 组织树.value.map(构建树节点));
const 平铺树数据 = computed(() => 展开树数据(树数据.value));
const 部门路径映射 = computed(() => 构建部门路径映射(树数据.value));
const 统一用户列表 = computed<统一用户搜索项[]>(() => {
  const 结果 = new Map<string, 统一用户搜索项>();
  for (const 节点 of 平铺树数据.value) {
    for (const 成员 of 节点.members || []) {
      const 用户Id = String(成员.userId || "");
      const 用户名 = String(成员.username || "");
      if (!用户Id || !用户名 || 结果.has(`${用户Id}:${节点.id}`)) continue;
      结果.set(`${用户Id}:${节点.id}`, {
        userId: 用户Id,
        username: 用户名,
        displayName: String(成员.displayName || 用户名),
        orgUnitId: 节点.id,
        部门路径: 部门路径映射.value.get(节点.id) || 节点.label,
      });
    }
  }
  return Array.from(结果.values()).sort((左, 右) =>
    左.displayName.localeCompare(右.displayName, "zh-CN"),
  );
});
const 渠道树数据 = computed<树节点数据[]>(() => 渠道组织树.value.map(构建渠道树节点));
const _平铺渠道树数据 = computed(() => 展开树数据(渠道树数据.value));
/** 组织工作区顶部指标：全部取当前已加载的真实组织数据。 */
function 统计单元(节点列表: 组织单元[]): number {
  return 节点列表.reduce((合计, 节点) => {
    const 子节点 = (节点 as { children?: 组织单元[] }).children;
    return 合计 + 1 + (Array.isArray(子节点) ? 统计单元(子节点) : 0);
  }, 0);
}

const 外部身份映射汇总 = computed(() => {
  const 汇总 = 外部身份映射数据.value?.summary;
  return {
    mappingTotal: 汇总?.mappingTotal ?? 0,
    mappingActive: 汇总?.mappingActive ?? 0,
    mappingEteamsActive: 汇总?.mappingEteamsActive ?? 0,
    mappingWecomActive: 汇总?.mappingWecomActive ?? 0,
  };
});

/** 与接口同口径：外部身份映射只统计当前有效归属联软内部组织的人员（见 external-identities-internal-scope 方案）。 */
const 外部身份映射脚注 = computed(() => {
  const 汇总 = 外部身份映射汇总.value;
  if (!汇总.mappingActive) return "泛微 / 企微身份映射（仅内部组织人员）";
  const 有效说明 = `有效映射（泛微 ${汇总.mappingEteamsActive} / 企微 ${汇总.mappingWecomActive}，仅内部组织人员）`;
  return 汇总.mappingTotal > 汇总.mappingActive
    ? `${有效说明}；含停用共 ${汇总.mappingTotal} 条`
    : 有效说明;
});

const 组织指标 = computed<指标项[]>(() => [
  {
    label: "组织单元",
    value: String(统计单元(组织树.value)),
    unit: "个",
    note: "含总部、大区与区域",
  },
  { label: "岗位", value: String(岗位列表.value.length), unit: "个", note: "岗位主数据" },
  { label: "任职记录", value: String(任职列表.value.length), unit: "条", note: "在岗与历史任职" },
  { label: "业务角色", value: String(业务角色列表.value.length), unit: "个", note: "业务角色定义" },
  { label: "成员证书", value: String(成员证书列表.value.length), unit: "条", note: "持证记录" },
  {
    label: "外部身份映射",
    // 口径为「生效中的映射记录数」：不能取 summary.total（那是目录内账号数），
    // 也不能只统计当前分页（默认 20 条）造成少报。
    value: String(外部身份映射汇总.value.mappingActive),
    unit: "条",
    note: 外部身份映射脚注.value,
  },
]);

const 证书按用户 = computed(() => {
  const 分组 = new Map<string, 成员证书[]>();
  for (const 证 of 成员证书列表.value) {
    if (!分组.has(证.userId)) 分组.set(证.userId, []);
    分组.get(证.userId)!.push(证);
  }
  return 分组;
});
const 当前部门节点 = computed(() => 查找树节点(树数据.value, 选中部门Id.value));
const 当前部门名称 = computed(() => 当前部门节点.value?.label || "组织架构");
const 当前部门含下级 = computed(() => Boolean(当前部门节点.value?.children?.length));
/** 成员口径与组织树计数一致：当前部门直属成员 + 全部子部门成员。 */
const 当前部门成员 = computed(() => {
  const 节点 = 当前部门节点.value;
  if (!选中部门Id.value || !节点) return [];
  const 收集成员 = (当前节点: 树节点数据): 成员概要[] => [
    ...(当前节点.members || []).map((成员) => 组装成员概要(成员, 当前节点.label)),
    ...(当前节点.children || []).flatMap(收集成员),
  ];
  return 收集成员(节点);
});
const 过滤后成员 = computed(() => {
  const 词 = 成员搜索词.value.trim().toLowerCase();
  if (!词) return 当前部门成员.value;
  return 当前部门成员.value.filter(
    (成员) =>
      String(成员.displayName || "")
        .toLowerCase()
        .includes(词) ||
      String(成员.username || "")
        .toLowerCase()
        .includes(词),
  );
});
const 当前渠道名称 = computed(() => {
  const 节点 = 查找树节点(渠道树数据.value, 选中渠道Id.value);
  return 节点 ? 节点.label : "渠道组织";
});
const 当前渠道维护编号 = computed(() => {
  const 节点 = 查找树节点(渠道树数据.value, 选中渠道Id.value);
  return String(节点?.partnerCode || 当前渠道成员.value[0]?.partnerId || 选中渠道Id.value || "");
});
const 当前渠道成员 = computed<渠道成员概要[]>(() => {
  if (!选中渠道Id.value) return [];
  const 节点 = 查找树节点(渠道树数据.value, 选中渠道Id.value);
  if (!节点) return [];
  return (节点.members || []).map(组装渠道成员概要);
});
const 过滤后渠道成员 = computed(() => {
  const 词 = 渠道成员搜索词.value.trim().toLowerCase();
  if (!词) return 当前渠道成员.value;
  return 当前渠道成员.value.filter(
    (成员) =>
      String(成员.displayName || "")
        .toLowerCase()
        .includes(词) ||
      String(成员.username || "")
        .toLowerCase()
        .includes(词),
  );
});

function 展开渠道树(
  节点: Array<接口对象 & { children?: 接口对象[] }>,
  层级 = 0,
): Array<接口对象 & { 层级: number; 渠道名称: string; 渠道级别: string }> {
  return 节点.flatMap((节点项) => [
    {
      ...节点项,
      层级,
      渠道名称: String(节点项.partnerName || ""),
      渠道级别: String(节点项.partnerLevelCode || ""),
    },
    ...展开渠道树(节点项.children || [], 层级 + 1),
  ]);
}
const 直属负责人映射 = computed(
  () =>
    new Map(
      负责人关系列表.value
        .filter((关系) => 关系.relationType === "direct" && !关系.expiredAt)
        .map((关系) => [关系.subordinateAssignmentId, 关系.managerDisplayName || "—"]),
    ),
);
const 业务角色持有人数量 = computed(() => {
  const 结果 = new Map<string, number>();
  for (const 成员角色 of 成员业务角色列表.value) {
    if (!成员角色.expiredAt) {
      结果.set(成员角色.businessRoleId, (结果.get(成员角色.businessRoleId) || 0) + 1);
    }
  }
  return 结果;
});
const 近期到期数 = computed(
  () => 成员证书列表.value.filter((item) => 证书到期风险(item) === "30 天内到期").length,
);
const 已过期数 = computed(
  () => 成员证书列表.value.filter((item) => 证书到期风险(item) === "已过期").length,
);

function 展开组织树(节点: 组织单元[], 层级 = 0): Array<组织单元 & { 层级: number }> {
  return 节点.flatMap((节点项) => [
    { ...节点项, 层级 },
    ...展开组织树(节点项.children || [], 层级 + 1),
  ]);
}

function 展开树数据(节点们: 树节点数据[], 层级 = 0): Array<树节点数据 & { 层级: number }> {
  return 节点们.flatMap((节点) => [
    { ...节点, 层级 },
    ...展开树数据(节点.children || [], 层级 + 1),
  ]);
}

function 构建部门路径映射(
  节点们: 树节点数据[],
  前缀: string[] = [],
  结果 = new Map<string, string>(),
): Map<string, string> {
  for (const 节点 of 节点们) {
    const 路径 = [...前缀, 节点.label];
    结果.set(节点.id, 路径.join(" / "));
    构建部门路径映射(节点.children || [], 路径, 结果);
  }
  return 结果;
}

function 搜索部门与成员(查询: string, 回调: (结果: 统一搜索项[]) => void) {
  const 关键词 = 查询.trim().toLowerCase();
  const 部门结果 = 平铺树数据.value
    .filter((节点) => !关键词 || 节点.label.toLowerCase().includes(关键词))
    .slice(0, 20)
    .map((节点) => ({
      value: `部门：${节点.label}`,
      描述: 部门路径映射.value.get(节点.id) || 节点.label,
      类型: "部门" as const,
      部门Id: 节点.id,
    }));
  const 用户结果 = 统一用户列表.value
    .filter(
      (用户) =>
        !关键词 ||
        用户.displayName.toLowerCase().includes(关键词) ||
        用户.username.toLowerCase().includes(关键词),
    )
    .slice(0, 30)
    .map((用户) => ({
      value: `成员：${用户.displayName}（${用户.username}）`,
      描述: 用户.部门路径,
      类型: "用户" as const,
      部门Id: 用户.orgUnitId,
      用户名: 用户.username,
      用户Id: 用户.userId,
    }));
  回调([...部门结果, ...用户结果]);
}

async function 选择统一搜索结果(项: 统一搜索项) {
  // 搜索上下文保留在左侧输入框，不能把关键词搬到右侧成员搜索框，
  // 否则用户会以为搜索结果被移动了。
  统一搜索词.value = 项.value;
  定位部门(项.部门Id);
  if (项.类型 !== "用户" || !项.用户名 || !项.用户Id) {
    成员搜索词.value = "";
    成员高亮用户Id.value = "";
    return;
  }
  成员搜索词.value = "";
  成员高亮用户Id.value = 项.用户Id;
  await nextTick();
  await nextTick();
  document
    .querySelector<HTMLElement>(`[data-user-id="${CSS.escape(项.用户Id)}"]`)
    ?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function 是渠道商节点(单元: 接口对象): boolean {
  return Boolean(单元.partnerName || 单元.partnerCode);
}

function 聚合渠道成员(单元: 接口对象, 所属渠道商Id = "", 所属渠道商名称 = ""): 接口对象[] {
  if (String(单元.statusCode || "") === "archived") return [];
  const 是渠道商 = 是渠道商节点(单元);
  const 渠道商Id = 是渠道商 ? String(单元.id || "") : 所属渠道商Id;
  const 渠道商名称 = 是渠道商 ? String(单元.partnerName || 单元.partnerCode || "") : 所属渠道商名称;
  const 直属: 接口对象[] = ((单元.members || []) as 接口对象[]).map((成员) => ({
    ...成员,
    partnerId: String(成员.partnerId || 渠道商Id),
    partnerName: String(成员.partnerName || 渠道商名称),
  }));
  for (const 子节点 of (单元.children || []) as 接口对象[]) {
    直属.push(...聚合渠道成员(子节点, 渠道商Id, 渠道商名称));
  }
  return 直属;
}

function 构建渠道树节点(单元: 接口对象): 树节点数据 {
  const 是渠道商 = 是渠道商节点(单元);
  return {
    id: String(单元.id),
    partnerCode: String(单元.partnerCode || ""),
    label: 是渠道商
      ? String(单元.partnerName || 单元.partnerCode || "渠道商")
      : String(单元.name || "区域"),
    type: 是渠道商 ? "partner" : String(单元.type || "region"),
    status: String(单元.statusCode || ""),
    members: 聚合渠道成员(单元),
    children: ((单元.children || []) as 接口对象[])
      .filter((子节点) => String(子节点.statusCode || "") !== "archived")
      .map(构建渠道树节点),
  };
}

function 定位部门(id: string) {
  if (!id) return;
  选中部门Id.value = id;
  const 节点 = 查找树节点(树数据.value, id);
  if (节点) 部门树引用.value?.setCurrentKey?.(id);
}

function 渠道节点成员数(节点: 树节点数据): number {
  return (节点.members || []).length;
}

function 过滤渠道节点(值: string, 数据: 树节点数据) {
  return !值 || String(数据.label).includes(值);
}

function 选择渠道(节点: 树节点数据) {
  选中渠道Id.value = 节点.id;
}

function 组装渠道成员概要(成员: 接口对象): 渠道成员概要 {
  const isAdmin = String(成员.memberRoleCode || "") === "partner_admin";
  return {
    ...成员,
    id: String(成员.id || 成员.username),
    displayName: String(成员.displayName || ""),
    username: String(成员.username || ""),
    isAdmin,
  };
}

function 构建树节点(单元: 组织单元): 树节点数据 {
  return {
    id: 单元.id,
    label: 单元.unitName,
    status: 单元.statusCode,
    unitCode: 单元.unitCode,
    unitType: 单元.unitType,
    parentUnitId: 单元.parentUnitId,
    sortOrder: 单元.sortOrder,
    rowVersion: 单元.rowVersion,
    members: (单元 as 组织单元 & { members?: 接口对象[] }).members || [],
    children: (单元.children || []).map(构建树节点),
  };
}

function 查找树节点(节点们: 树节点数据[], id: string | null): 树节点数据 | null {
  if (!id) return null;
  for (const 节点 of 节点们) {
    if (节点.id === id) return 节点;
    const 子节点 = 查找树节点(节点.children || [], id);
    if (子节点) return 子节点;
  }
  return null;
}

function 节点成员数(节点: 树节点数据): number {
  const 直属 = (节点.members || []).length;
  const 子孙 = (节点.children || []).reduce((合计, 子节点) => 合计 + 节点成员数(子节点), 0);
  return 直属 + 子孙;
}

function 选择部门(节点: 树节点数据) {
  选中部门Id.value = 节点.id;
  成员高亮用户Id.value = "";
}

function 组装成员概要(成员: 接口对象, 所属部门: string): 成员概要 {
  const 任职 = 任职列表.value.find((项) => 项.id === 成员.assignmentId);
  return {
    ...成员,
    assignmentId: String(成员.assignmentId),
    userId: String(成员.userId || ""),
    username: String(成员.username || ""),
    displayName: String(成员.displayName || ""),
    isPrimary: 任职?.isPrimary ?? false,
    positionName: 任职?.positionName || "",
    effectiveAt: 任职?.effectiveAt || "",
    expiredAt: 任职?.expiredAt || null,
    直属负责人: 直属负责人映射.value.get(String(成员.assignmentId)) || "",
    证书: 证书按用户.value.get(String(成员.userId || "")) || [],
    所属部门,
  };
}

function 过滤部门节点(值: string, 数据: 树节点数据) {
  return !值 || String(数据.label).includes(值);
}

function 证书状态类型(证: 成员证书): "info" | "success" | "danger" | "warning" {
  const 风险 = 证书到期风险(证);
  if (风险 === "已过期") return "danger";
  if (风险 === "30 天内到期") return "warning";
  if (风险 === "有效") return "success";
  return "info";
}

function 证书详情(证: 成员证书) {
  return `${证.templateName}｜颁发：${证.issuedOn || "—"}｜到期：${证.expiresOn || "长期有效"}｜${
    证.statusCode === "active" ? "有效" : "已撤销"
  }`;
}

function 读取错误信息(error: unknown, 默认信息: string) {
  return error instanceof Error ? error.message : 默认信息;
}

function 同步访问终端() {
  移动访问.value = typeof window !== "undefined" && window.innerWidth < 900;
}

function 按访问终端加载页面() {
  同步访问终端();
  if (移动访问.value || 已启动桌面数据加载.value) return;

  已启动桌面数据加载.value = true;
  void 加载页面();
}

async function 加载页面() {
  加载中.value = true;
  错误提示.value = "";
  同步错误提示.value = "";
  try {
    const 状态 = await 读取组织状态();
    组织功能状态.value = 状态;
    if (!状态.enabled) return;

    const [组织, 岗位, 任职, 负责人关系, 角色, 成员角色, 模板, 证书, 离职, 区域] =
      await Promise.all([
        读取组织树(),
        查询岗位(),
        查询任职(),
        查询负责人关系(),
        查询业务角色(),
        查询成员业务角色(),
        查询证书模板(),
        查询成员证书(),
        查询离职交接(),
        查询区域列表(),
      ]);
    组织树.value = 组织.items;
    void 加载账号列表();
    try {
      渠道组织树.value = (await 读取渠道组织树()).items;
    } catch {
      渠道组织树.value = [];
    }
    岗位列表.value = 岗位.items;
    任职列表.value = 任职.items;
    负责人关系列表.value = 负责人关系.items;
    业务角色列表.value = 角色.items;
    成员业务角色列表.value = 成员角色.items;
    证书模板列表.value = 模板.items;
    成员证书列表.value = 证书.items;
    离职交接列表.value = 离职.items;
    区域列表.value = 区域.items;
    await 加载证书产品选项();
    加载账号列表();
    await 加载外部身份映射();
    if (当前栏目.value === "access") await 加载权限范围();

    if (状态.directorySyncEnabled) {
      try {
        const [同步状态, 批次, 差异] = await Promise.all([
          读取企微同步状态(),
          查询企微同步批次({ pageSize: 10 }),
          查询企微同步差异(),
        ]);
        企微同步状态.value = 同步状态;
        同步批次列表.value = 批次.items;
        同步差异列表.value = 差异.items;
      } catch (error) {
        同步错误提示.value = 读取错误信息(error, "企微同步状态读取失败，请稍后重试。");
      }
    }
  } catch (error) {
    if (error instanceof 组织接口错误 && error.错误码 === "ORG_PERMISSION_DENIED") {
      await 路由器.replace("/403");
      return;
    }
    错误提示.value = 读取错误信息(error, "组织架构数据读取失败，请稍后重试。");
  } finally {
    加载中.value = false;
  }
}

async function 加载证书产品选项(): Promise<void> {
  try {
    const [大类, 模块, 功能, 硬件, 套餐] = await Promise.all([
      查询产品大类(),
      查询产品模块(),
      查询功能产品(),
      查询硬件产品(),
      查询产品套餐(),
    ]);
    证书产品选项.value = [
      ...大类.map((项) => ({
        value: `category:${项.id}`,
        label: 项.name,
        refType: "category",
        refId: 项.id,
        group: "产品大类",
      })),
      ...模块.map((项) => ({
        value: `module:${项.id}`,
        label: 项.name,
        refType: "module",
        refId: 项.id,
        group: "产品模块",
      })),
      ...功能.map((项) => ({
        value: `feature:${项.id}`,
        label: 项.name,
        refType: "feature",
        refId: 项.id,
        group: "产品功能",
      })),
      ...硬件.map((项) => ({
        value: `hardware:${项.id}`,
        label: 项.name,
        refType: "hardware",
        refId: 项.id,
        group: "硬件产品",
      })),
      ...套餐.map((项) => ({
        value: `package:${项.id}`,
        label: 项.name,
        refType: "package",
        refId: 项.id,
        group: "产品套餐",
      })),
    ];
  } catch {
    证书产品选项.value = [];
  }
}

function 读取模板产品输入(values: string[]): Array<{ refType: string; refId: string }> {
  return values
    .map((值) => {
      const 分隔位置 = 值.indexOf(":");
      return 分隔位置 > 0
        ? { refType: 值.slice(0, 分隔位置), refId: 值.slice(分隔位置 + 1) }
        : null;
    })
    .filter((项): 项 is { refType: string; refId: string } => Boolean(项));
}

async function 加载外部身份映射(): Promise<void> {
  外部身份映射加载中.value = true;
  外部身份映射错误.value = "";
  try {
    外部身份映射数据.value = await 查询外部身份映射({
      ...外部身份筛选,
      ...(外部身份筛选.keyword.trim() ? { keyword: 外部身份筛选.keyword.trim() } : {}),
      ...(外部身份筛选.regionId ? { regionId: 外部身份筛选.regionId } : {}),
      ...(外部身份筛选.roleCode ? { roleCode: 外部身份筛选.roleCode } : {}),
      provider: 外部身份筛选.provider as "all" | "eteams" | "wecom",
      mappingStatus: 外部身份筛选.mappingStatus as
        "all" | "complete" | "eteams_missing" | "wecom_missing" | "abnormal",
    });
  } catch (error) {
    外部身份映射错误.value = 读取错误信息(error, "外部身份映射读取失败，请稍后重试。");
  } finally {
    外部身份映射加载中.value = false;
  }
}

async function 加载权限范围(强制刷新 = false): Promise<void> {
  if (权限加载中.value || (!强制刷新 && 权限角色列表.value.length)) return;
  权限加载中.value = true;
  权限错误.value = "";
  try {
    const [角色结果, 权限结果] = await Promise.all([查询权限角色(), 查询权限字典()]);
    权限角色列表.value = 角色结果.items || [];
    权限字典资源列表.value = 权限结果.resources || [];
    if (!选中权限角色Id.value && 权限角色列表.value[0]) {
      选中权限角色Id.value = 权限角色列表.value[0].id;
    }
    if (选中权限角色Id.value) await 选择权限角色(选中权限角色Id.value);
  } catch (error) {
    权限错误.value = 读取错误信息(error, "权限角色与数据范围读取失败，请稍后重试。");
  } finally {
    权限加载中.value = false;
  }
}

async function 选择权限角色(roleId: string): Promise<void> {
  选中权限角色Id.value = roleId;
  选中角色数据范围.value = [];
  if (!roleId) return;
  try {
    const 结果 = await 查询角色数据范围(roleId);
    选中角色数据范围.value = 结果.items || [];
  } catch (error) {
    权限错误.value = 读取错误信息(error, "角色数据范围读取失败，请稍后重试。");
  }
}

function 权限名称(权限代码: string): string {
  return 权限名称映射.value.get(权限代码) || 权限代码;
}

function 数据范围类型中文(类型: string): string {
  return (
    {
      all: "全部数据",
      org_subtree: "组织子树",
      region: "指定区域",
      partner: "指定渠道",
      self: "仅本人",
    }[类型] ||
    类型 ||
    "—"
  );
}

function 数据范围引用名称(绑定: 数据范围绑定): string {
  if (!绑定.scopeRefId) return "无需指定对象";
  if (绑定.scopeType === "region") {
    return 区域列表.value.find((区域) => 区域.id === 绑定.scopeRefId)?.regionName || "区域已停用";
  }
  if (绑定.scopeType === "org_subtree") {
    return 平铺组织列表.value.find((组织) => 组织.id === 绑定.scopeRefId)?.unitName || "部门已停用";
  }
  if (绑定.scopeType === "partner") {
    return (
      _平铺渠道组织列表.value.find((组织) => String(组织.id) === 绑定.scopeRefId)?.渠道名称 ||
      "渠道已停用"
    );
  }
  return 绑定.scopeRefId;
}

function 业务资源名称(resourceCode: string): string {
  return (
    {
      organization: "组织架构",
      customer: "客户",
      registration: "客户报备",
      opportunity: "商机",
      quote: "报价",
      order: "订单",
    }[resourceCode] ||
    resourceCode ||
    "—"
  );
}

function 选择权限角色行(行: 权限角色): void {
  void 选择权限角色(行.id);
}

function 应用外部身份筛选(): void {
  外部身份筛选.page = 1;
  void 加载外部身份映射();
}
function 外部身份状态中文(status: string): string {
  return (
    (
      {
        active: "已确认",
        pending: "待核验",
        disabled: "已停用",
        missing: "缺失",
        duplicate: "重复",
      } as Record<string, string>
    )[status] || status
  );
}
function 外部身份状态类型(status: string): "success" | "info" | "warning" | "danger" {
  return status === "active"
    ? "success"
    : status === "missing"
      ? "danger"
      : status === "duplicate"
        ? "danger"
        : "warning";
}

function 触发文件选择(类型: "部门" | "成员") {
  const 输入 = 类型 === "部门" ? 部门文件输入.value : 成员文件输入.value;
  输入?.click();
}

function 触发企微映射文件选择(): void {
  企微映射文件输入.value?.click();
}

async function 处理企微映射文件(event: Event): Promise<void> {
  const 输入 = event.target as HTMLInputElement | null;
  const file = 输入?.files?.[0] || null;
  if (输入) 输入.value = "";
  if (!file || !可写.value) return;
  if (!/\.(xlsx|csv)$/i.test(file.name)) {
    ElMessage.warning("仅支持 .xlsx 或 .csv 文件。");
    return;
  }
  企微映射文件.value = file;
  企微映射预览.value = null;
  企微映射导入中.value = true;
  try {
    企微映射预览.value = await 预览企业微信身份导入(file);
    ElMessage.success("文件预览完成，请核对阻断项后再确认导入。");
  } catch (error) {
    企微映射文件.value = null;
    ElMessage.error("企微映射预览失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    企微映射导入中.value = false;
  }
}

function 企微映射状态中文(status: string): string {
  return (
    {
      ready: "待新增",
      unchanged: "已一致",
      waiting_for_user: "等待系统账号",
      blocked: "阻断",
    }[status] || status
  );
}

function 企微映射状态类型(status: string): "success" | "info" | "warning" | "danger" {
  return status === "ready"
    ? "success"
    : status === "unchanged"
      ? "info"
      : status === "waiting_for_user"
        ? "warning"
        : "danger";
}

async function 确认企微映射导入(): Promise<void> {
  const file = 企微映射文件.value;
  const preview = 企微映射预览.value;
  if (!file || !preview || !可写.value || preview.summary.blocked > 0) return;
  if (
    !window.confirm(
      `确认导入 ${preview.summary.ready} 条新的企业微信身份映射？已有映射不会被停用。`,
    )
  )
    return;
  企微映射导入中.value = true;
  try {
    const result = await 确认企业微信身份导入(file, { 幂等键: 生成组织幂等键() });
    ElMessage.success(
      `企微映射导入完成，新增 ${result.imported} 条，已一致 ${result.unchanged} 条。`,
    );
    企微映射预览.value = await 预览企业微信身份导入(file);
  } catch (error) {
    ElMessage.error("企微映射导入失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    企微映射导入中.value = false;
  }
}

let Excel库加载任务: Promise<void> | null = null;

/** 新 UI 入口没有预加载 Excel 库，首次导入或导出时按需加载，兼容未引入脚本的页面路由。 */
function 确保Excel库已加载(): Promise<void> {
  if (typeof XLSX !== "undefined") return Promise.resolve();
  if (Excel库加载任务) return Excel库加载任务;
  Excel库加载任务 = new Promise<void>((resolve, reject) => {
    const 现有脚本 = document.querySelector<HTMLScriptElement>('script[data-xlsx-loader="1"]');
    if (现有脚本) {
      现有脚本.addEventListener("load", () => resolve(), { once: true });
      现有脚本.addEventListener("error", () => reject(new Error("Excel 组件加载失败。")), {
        once: true,
      });
      return;
    }
    const 脚本 = document.createElement("script");
    脚本.src = "/libs/xlsx.full.min.js";
    脚本.async = true;
    脚本.dataset.xlsxLoader = "1";
    脚本.addEventListener("load", () => resolve(), { once: true });
    脚本.addEventListener("error", () => reject(new Error("Excel 组件加载失败。")), { once: true });
    document.head.appendChild(脚本);
  }).catch((错误: unknown) => {
    Excel库加载任务 = null;
    throw 错误;
  });
  return Excel库加载任务;
}

async function 解析Excel工作簿(file: File): Promise<Record<string, unknown>[]> {
  await 确保Excel库已加载();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const 数据 = event.target?.result;
        if (!(数据 instanceof ArrayBuffer)) {
          reject(new Error("文件读取失败。"));
          return;
        }
        const workbook = XLSX.read(new Uint8Array(数据), { type: "array" });
        const 表名 = workbook.SheetNames[0];
        if (!表名) {
          reject(new Error("Excel 未包含有效工作表。"));
          return;
        }
        resolve(XLSX.utils.sheet_to_json(workbook.Sheets[表名], { defval: "" }));
      } catch (error) {
        reject(
          new Error("Excel 解析失败：" + (error instanceof Error ? error.message : String(error))),
        );
      }
    };
    reader.onerror = () => reject(new Error("文件读取失败。"));
    reader.readAsArrayBuffer(file);
  });
}

async function 导出工作簿(
  表头: string[],
  行数据: (string | number)[][],
  文件名: string,
  工作表名: string,
) {
  await 确保Excel库已加载();
  const worksheet = XLSX.utils.aoa_to_sheet([表头, ...行数据]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 工作表名);
  XLSX.writeFile(workbook, 文件名);
}

async function 导出部门Excel() {
  try {
    const 结果 = await 导出部门();
    await 导出工作簿(
      ["部门名称", "上级部门", "排序", "状态"],
      结果.items.map((item) => [
        item.name,
        item.parentName || "",
        item.sortOrder ?? 0,
        item.statusCode,
      ]),
      "组织架构-部门导出.xlsx",
      "部门",
    );
  } catch (error) {
    ElMessage.error(读取错误信息(error, "部门导出失败。"));
  }
}

async function 导出成员Excel() {
  try {
    const 结果 = await 导出成员();
    await 导出工作簿(
      ["用户名", "姓名", "部门名称", "生效时间"],
      结果.items.map((item) => [
        item.username,
        item.displayName,
        item.departmentName,
        item.effectiveAt || "",
      ]),
      "组织架构-成员导出.xlsx",
      "成员",
    );
  } catch (error) {
    ElMessage.error(读取错误信息(error, "成员导出失败。"));
  }
}

async function 处理部门导入文件(event: Event) {
  const 目标 = event.target as HTMLInputElement | null;
  if (!目标) return;
  const 输入 = 目标;
  const file = 输入.files?.[0];
  输入.value = "";
  if (!file || !可写.value) return;
  try {
    const 原始行 = await 解析Excel工作簿(file);
    const 行数据 = 原始行
      .map((row) => ({
        name: String(row["部门名称"] ?? "").trim(),
        parentName: String(row["上级部门"] ?? "").trim() || undefined,
        sortOrder: Number(row["排序"] ?? 0) || 0,
        statusCode: ["active", "draft", "disabled"].includes(String(row["状态"] ?? "").trim())
          ? String(row["状态"]).trim()
          : "active",
      }))
      .filter((row) => row.name);
    if (!行数据.length) {
      ElMessage.warning("未识别到有效部门数据，请按「部门名称/上级部门/排序/状态」表头填写。");
      return;
    }
    const 预览 = await 预览部门导入(行数据, { 幂等键: 生成组织幂等键() });
    部门导入预览.value = 预览;
    if (!预览.validCount) {
      ElMessage.warning(
        `预览发现 ${预览.errorCount} 行错误，没有可导入的部门，请下载错误报告修正。`,
      );
      return;
    }
    await ElMessageBox.confirm(
      `共 ${预览.totalCount} 行，通过 ${预览.validCount} 行，错误 ${预览.errorCount} 行。${
        预览.errorCount ? "继续后仅导入通过行，错误行不会落库。" : "确认后将覆盖当前组织部门。"
      }`,
      "部门导入预览",
      {
        confirmButtonText: 预览.errorCount ? "仅导入通过行" : "确认导入",
        cancelButtonText: 预览.errorCount ? "取消失败批次" : "取消",
        type: 预览.errorCount ? "warning" : "info",
      },
    );
    const 通过行 = 预览.rows.filter((row) => row.status === "valid").map((row) => row.data);
    const 结果 = await 导入部门(
      通过行,
      { 幂等键: 生成组织幂等键() },
      预览.taskId,
      预览.errorCount === 0,
    );
    部门导入预览.value = { ...预览, taskId: 结果.taskId };
    ElMessage.success(`部门导入完成，共 ${结果.imported} 条。`);
    await 加载页面();
  } catch (error) {
    if (error === "cancel" || error === "close") return;
    ElMessage.error(读取错误信息(error, "部门导入失败。"));
  }
}

async function 处理成员导入文件(event: Event) {
  const 目标 = event.target as HTMLInputElement | null;
  if (!目标) return;
  const 输入 = 目标;
  const file = 输入.files?.[0];
  输入.value = "";
  if (!file || !可写.value) return;
  try {
    const 原始行 = await 解析Excel工作簿(file);
    const 行数据 = 原始行
      .map((row) => ({
        username: String(row["用户名"] ?? "").trim(),
        departmentName: String(row["部门名称"] ?? "").trim(),
      }))
      .filter((row) => row.username && row.departmentName);
    if (!行数据.length) {
      ElMessage.warning("未识别到有效成员数据，请按「用户名/部门名称」表头填写。");
      return;
    }
    const 预览 = await 预览成员导入(行数据, { 幂等键: 生成组织幂等键() });
    成员导入预览.value = 预览;
    if (!预览.validCount) {
      ElMessage.warning(
        `预览发现 ${预览.errorCount} 行错误，没有可导入的成员，请下载错误报告修正。`,
      );
      return;
    }
    await ElMessageBox.confirm(
      `共 ${预览.totalCount} 行，通过 ${预览.validCount} 行，错误 ${预览.errorCount} 行。${
        预览.errorCount ? "继续后仅导入通过行，错误行不会落库。" : "确认后将覆盖内部成员任职。"
      }`,
      "成员导入预览",
      {
        confirmButtonText: 预览.errorCount ? "仅导入通过行" : "确认导入",
        cancelButtonText: 预览.errorCount ? "取消失败批次" : "取消",
        type: 预览.errorCount ? "warning" : "info",
      },
    );
    const 通过行 = 预览.rows.filter((row) => row.status === "valid").map((row) => row.data);
    const 结果 = await 导入成员(
      通过行,
      { 幂等键: 生成组织幂等键() },
      预览.taskId,
      预览.errorCount === 0,
    );
    成员导入预览.value = { ...预览, taskId: 结果.taskId };
    ElMessage.success(`成员导入完成，共 ${结果.imported} 条。`);
    await 加载页面();
  } catch (error) {
    if (error === "cancel" || error === "close") return;
    ElMessage.error(读取错误信息(error, "成员导入失败。"));
  }
}

function 下载组织导入错误报告(url: string): void {
  if (!url) return;
  const 链接 = document.createElement("a");
  链接.href = url;
  链接.target = "_blank";
  链接.rel = "noopener";
  链接.click();
}

function 打开新建弹窗(类型: 新建类型) {
  当前新建类型.value = 类型;
  新建弹窗打开.value = true;
}

/** 当前选中部门直接作为下级部门的新上级，避免重复在长列表中查找。 */
function 打开新建下级部门(): void {
  const 部门 = 当前部门节点.value;
  if (!部门) return;
  打开新建弹窗("unit");
  新建表单.parentUnitId = 部门.id;
}

function 打开部门编辑(): void {
  const 部门 = 当前部门节点.value;
  if (!部门 || !可写.value) return;
  部门编辑表单.id = 部门.id;
  部门编辑表单.unitName = 部门.label;
  部门编辑表单.parentUnitId = 部门.parentUnitId || "";
  部门编辑表单.sortOrder = Number(部门.sortOrder || 0);
  部门编辑表单.rowVersion = Number(部门.rowVersion || 0);
  部门编辑表单.status = 部门.status;
  部门编辑弹窗打开.value = true;
}

async function 保存部门编辑(): Promise<void> {
  if (!可写.value || 提交中.value || !部门编辑表单.id) return;
  if (!部门编辑表单.unitName.trim()) {
    ElMessage.warning("请填写部门名称。");
    return;
  }
  提交中.value = true;
  try {
    await 更新组织(
      部门编辑表单.id,
      {
        unitName: 部门编辑表单.unitName.trim(),
        parentUnitId: 部门编辑表单.parentUnitId || null,
        sortOrder: Number(部门编辑表单.sortOrder || 0),
      },
      { rowVersion: 部门编辑表单.rowVersion, 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("部门信息已保存。");
    部门编辑弹窗打开.value = false;
    await 加载页面();
  } catch (error) {
    ElMessage.error("保存部门失败：" + 读取错误信息(error, "请检查上级部门后重试。"));
  } finally {
    提交中.value = false;
  }
}

async function 切换部门状态(目标状态: "active" | "disabled" | "archived"): Promise<void> {
  const 部门 = 当前部门节点.value;
  if (!部门 || !可写.value) return;
  const 动作 = 目标状态 === "archived" ? "删除" : 目标状态 === "active" ? "恢复" : "停用";
  const 提示 =
    目标状态 === "archived"
      ? `确认删除部门「${部门.label}」吗？删除采用归档方式保留历史引用；存在有效下级部门或任职时系统会拒绝。`
      : `确认${动作}部门「${部门.label}」吗？`;
  if (!window.confirm(提示)) return;
  提交中.value = true;
  try {
    await 更新组织状态(
      部门.id,
      { statusCode: 目标状态 },
      { rowVersion: Number(部门.rowVersion || 0), 幂等键: 生成组织幂等键() },
    );
    if (目标状态 === "archived") 选中部门Id.value = null;
    ElMessage.success(`部门已${动作}${目标状态 === "archived" ? "（归档保留历史引用）" : ""}。`);
    await 加载页面();
  } catch (error) {
    const 原因 = 读取错误信息(error, "请检查部门引用关系后重试。");
    ElMessage.error(
      目标状态 === "archived" && /子组织|任职|ORG_HAS_/.test(原因)
        ? "该部门仍有有效下级部门或任职，不能归档；请先调整下级部门和成员任职。"
        : `${动作}部门失败：${原因}`,
    );
  } finally {
    提交中.value = false;
  }
}

function 重置新建表单() {
  Object.assign(新建表单, {
    unitCode: "",
    unitName: "",
    unitType: "department",
    parentUnitId: "",
    sortOrder: 0,
    orgUnitId: "",
    positionCode: "",
    positionName: "",
    positionCategory: "other",
    roleCode: "",
    roleName: "",
    domainCode: "internal",
    roleCategory: "other",
    templateCode: "",
    templateName: "",
    certificationFamily: "after_sales",
    certificationLevel: "LCSA",
    directionCode: "1",
    productFamily: "EPP",
    certificationProductName: "",
    isLegacy: false,
    issuerName: "",
    validityMonths: 24,
    products: [] as string[],
  });
}

async function 提交新建() {
  if (!可写.value || 提交中.value) return;
  提交中.value = true;
  try {
    const 选项 = { 幂等键: 生成组织幂等键() };
    if (当前新建类型.value === "unit") {
      await 创建组织(
        {
          unitName: 新建表单.unitName,
          ...(新建表单.parentUnitId ? { parentUnitId: 新建表单.parentUnitId } : {}),
          sortOrder: Number(新建表单.sortOrder),
        },
        选项,
      );
    } else if (当前新建类型.value === "businessRole") {
      await 创建业务角色(
        {
          roleCode: 新建表单.roleCode,
          roleName: 新建表单.roleName,
          domainCode: 新建表单.domainCode,
          category: 新建表单.roleCategory,
        },
        选项,
      );
    } else {
      await 创建证书模板(
        {
          templateCode: 新建表单.templateCode,
          templateName: 新建表单.templateName,
          category:
            新建表单.certificationFamily === "after_sales"
              ? "post_sales"
              : 新建表单.certificationFamily === "pre_sales"
                ? "pre_sales"
                : "other",
          certificationFamily: 新建表单.certificationFamily,
          certificationLevel: 新建表单.certificationLevel,
          directionCode: 新建表单.directionCode,
          directionName: 方向名称(新建表单.certificationFamily, 新建表单.directionCode),
          productFamily: 新建表单.productFamily,
          certificationProductName: 新建表单.certificationProductName,
          isLegacy: 新建表单.isLegacy,
          issuerName: 新建表单.issuerName,
          validityMonths: Number(新建表单.validityMonths || 24),
          products: 读取模板产品输入(新建表单.products),
        },
        选项,
      );
    }
    ElMessage.success("已提交并写入审计记录。");
    新建弹窗打开.value = false;
    重置新建表单();
    await 加载页面();
  } catch (error) {
    ElMessage.error(读取错误信息(error, "提交失败，请检查填写内容后重试。"));
  } finally {
    提交中.value = false;
  }
}

function 打开证书模板编辑(模板: 证书模板): void {
  证书模板编辑表单.id = 模板.id;
  证书模板编辑表单.templateName = 模板.templateName;
  证书模板编辑表单.certificationFamily = 模板.certificationFamily || "after_sales";
  证书模板编辑表单.certificationLevel = 模板.certificationLevel || "LCSA";
  证书模板编辑表单.directionCode = 模板.directionCode || "1";
  证书模板编辑表单.productFamily = 模板.productFamily || "EPP";
  证书模板编辑表单.certificationProductName = 模板.certificationProductName || "";
  证书模板编辑表单.isLegacy = Boolean(模板.isLegacy);
  证书模板编辑表单.issuerName = 模板.issuerName || "";
  证书模板编辑表单.validityMonths = 模板.validityMonths || 24;
  证书模板编辑表单.products = (模板.products || []).map((产品) => `${产品.refType}:${产品.refId}`);
  证书模板编辑表单.rowVersion = Number(模板.rowVersion || 0);
  证书模板编辑弹窗打开.value = true;
}

async function 保存证书模板(): Promise<void> {
  if (!可写.value || 提交中.value) return;
  if (!证书模板编辑表单.templateName.trim()) {
    ElMessage.warning("请填写证书模板名称。");
    return;
  }
  提交中.value = true;
  try {
    await 更新证书模板(
      证书模板编辑表单.id,
      {
        templateName: 证书模板编辑表单.templateName.trim(),
        category:
          证书模板编辑表单.certificationFamily === "after_sales"
            ? "post_sales"
            : 证书模板编辑表单.certificationFamily === "pre_sales"
              ? "pre_sales"
              : "other",
        certificationFamily: 证书模板编辑表单.certificationFamily,
        certificationLevel: 证书模板编辑表单.certificationLevel,
        directionCode: 证书模板编辑表单.directionCode,
        directionName: 方向名称(
          证书模板编辑表单.certificationFamily,
          证书模板编辑表单.directionCode,
        ),
        productFamily: 证书模板编辑表单.productFamily,
        certificationProductName: 证书模板编辑表单.certificationProductName,
        isLegacy: 证书模板编辑表单.isLegacy,
        issuerName: 证书模板编辑表单.issuerName.trim(),
        validityMonths: Number(证书模板编辑表单.validityMonths || 24),
        products: 读取模板产品输入(证书模板编辑表单.products),
      },
      { rowVersion: 证书模板编辑表单.rowVersion, 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("证书模板已更新。");
    证书模板编辑弹窗打开.value = false;
    await 加载页面();
  } catch (error) {
    ElMessage.error("保存证书模板失败：" + 读取错误信息(error, "请刷新后重试。"));
  } finally {
    提交中.value = false;
  }
}

// —— 账号统一维护（组织架构内编辑/新建，不触碰登录与单点登录）——
const 当前部门岗位列表 = computed(() =>
  新任职表单.orgUnitId
    ? 岗位列表.value.filter(
        (p) => p.orgUnitId === 新任职表单.orgUnitId && p.statusCode === "active",
      )
    : [],
);
const 编辑部门岗位列表 = computed(() =>
  新建用户表单.orgUnitId
    ? 岗位列表.value.filter(
        (p) => p.orgUnitId === 新建用户表单.orgUnitId && p.statusCode === "active",
      )
    : [],
);
const 调整任职岗位列表 = computed(() =>
  调整任职表单.orgUnitId
    ? 岗位列表.value.filter(
        (岗位项) => 岗位项.orgUnitId === 调整任职表单.orgUnitId && 岗位项.statusCode === "active",
      )
    : [],
);

function 角色中文(角色: string): string {
  return (
    {
      superadmin: "超级管理员",
      admin: "管理员",
      region_manager: "区域管理员",
      partner_admin: "企业管理员",
      staff: "员工",
    }[角色] ||
    角色 ||
    "—"
  );
}
function 状态中文(状态: string | null | undefined, 空文本 = "—"): string {
  const 映射: Record<string, string> = {
    active: "启用",
    disabled: "停用",
    pending: "待审批",
    approved: "已审批",
    rejected: "已驳回",
    processing: "处理中",
    completed: "已完成",
    closed: "已关闭",
    expired: "已过期",
    revoked: "已撤销",
    locked: "已锁定",
    draft: "草稿",
    syncing: "同步中",
    success: "成功",
    failed: "失败",
    applied: "已应用",
    skipped: "已跳过",
    running: "运行中",
    inactive: "停用",
  };
  return 状态 === null || 状态 === undefined || String(状态).trim() === ""
    ? 空文本
    : 映射[状态] || 状态;
}
function 领域中文(域: string | undefined): string {
  if (域 === "internal") return "内部";
  if (域 === "channel") return "渠道";
  return 域 || "—";
}
function 业务角色类别中文(类别: string): string {
  return (
    {
      sales: "销售",
      pre_sales: "售前",
      post_sales: "售后",
      tech_engineer: "技术工程师",
      business_assistant: "业务助理",
      manager: "管理",
      other: "其他",
    }[类别] ||
    类别 ||
    "—"
  );
}
function 证书产品文本(证书: 证书模板): string {
  return (
    (证书.products || [])
      .map((产品) => 产品.name)
      .filter(Boolean)
      .join("、") || "—"
  );
}
function 同步运行类型中文(类型: string): string {
  return { full: "全量", incremental: "增量" }[类型] || 类型 || "—";
}
function 同步对象中文(对象: string): string {
  return { user: "用户", department: "部门", partner: "渠道商" }[对象] || 对象 || "—";
}
function 同步变更类型中文(类型: string): string {
  return (
    {
      create: "新增",
      update: "更新",
      disable: "停用",
      delete: "删除",
      move: "移动",
      rename: "改名",
    }[类型] ||
    类型 ||
    "—"
  );
}
function 风险级别中文(级别: string): string {
  return { low: "低", medium: "中", high: "高" }[级别] || 级别 || "—";
}
function 审批状态中文(状态: string): string {
  return { pending: "待审批", approved: "已审批", rejected: "已驳回" }[状态] || 状态 || "—";
}
function 应用状态中文(状态: string): string {
  return (
    { pending: "待应用", applied: "已应用", skipped: "已跳过", failed: "失败" }[状态] || 状态 || "—"
  );
}
function 格式化时间(值: string | null | undefined, 空文本 = "—"): string {
  if (值 === null || 值 === undefined || String(值).trim() === "") return 空文本;
  const 文本 = String(值).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(文本)) return 文本;
  const 日期 = new Date(文本);
  if (Number.isNaN(日期.getTime()))
    return 文本
      .replace("T", " ")
      .replace(/(\.\d+)?Z$/, "")
      .slice(0, 16);
  const 部分 = Object.fromEntries(
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(日期)
      .filter((部分) => 部分.type !== "literal")
      .map((部分) => [部分.type, 部分.value]),
  );
  return `${部分.year}-${部分.month}-${部分.day} ${部分.hour}:${部分.minute}`;
}

function 解析账号行(行: 接口对象): 账号台账行 {
  const 原始 = (行.原始数据 || {}) as 接口对象;
  return {
    id: String(行.id || ""),
    username: String(行.负责人 || 原始.username || ""),
    name: String(行.标题 || 原始.name || ""),
    role: String(原始.role || "staff"),
    status: String(行.状态 || 原始.status || "active"),
    phone: String(原始.phone || ""),
    email: String(原始.email || ""),
    bigRegion: String(原始.bigRegion || ""),
    region: String(行.区域 || 原始.region || ""),
    remark: String(原始.remark || ""),
    createdAt: String(行.创建时间 || ""),
  };
}
async function 加载账号列表(): Promise<void> {
  try {
    const 结果 = await 读取用户列表();
    账号列表.value = (结果.数据 || []).map(解析账号行);
  } catch {
    账号列表.value = [];
  }
}
async function 打开账号编辑(账号: 账号台账行 | null): Promise<void> {
  const 匹配账号 = 账号?.id
    ? 账号列表.value.find((a) => a.id === String(账号.id))
    : 账号列表.value.find((a) => a.username === String(账号?.username || ""));
  const 目标 = 匹配账号
    ? {
        ...匹配账号,
        ...账号,
        id: String(账号?.id || 匹配账号.id),
        username: String(账号?.username || 匹配账号.username),
        name: String(账号?.name || 匹配账号.name),
        phone: String(账号?.phone || 匹配账号.phone || ""),
        email: String(账号?.email || 匹配账号.email || ""),
      }
    : 账号;
  if (!目标) return;
  编辑用户.value = { ...目标, avatar: (目标.name || "?").slice(0, 1) };
  基本信息表单.username = 目标.username || "";
  基本信息表单.name = 目标.name || "";
  基本信息表单.phone = 目标.phone || "";
  基本信息表单.email = 目标.email || "";
  基本信息表单.status = 目标.status === "disabled" ? "disabled" : "active";
  await 加载编辑详情(目标.id);
  编辑抽屉打开.value = true;
}
async function 打开成员编辑(成员: 成员概要): Promise<void> {
  await 打开账号编辑({
    id: 成员.userId,
    username: 成员.username,
    name: 成员.displayName,
    role: "staff",
    status: "active",
  });
}
async function 打开任职编辑(任职: 任职): Promise<void> {
  await 打开账号编辑({
    id: String(任职.userId || ""),
    username: "",
    name: String(任职.displayName || ""),
    role: "staff",
    status: "active",
  });
}
async function 加载编辑详情(userId: string): Promise<void> {
  编辑用户任职.value = 任职列表.value.filter((项) => 项.userId === userId && !项.expiredAt);
  编辑用户证书.value = 证书按用户.value.get(userId) || [];
  编辑用户业务角色.value = 成员业务角色列表.value.filter(
    (项) => 项.userId === userId && 项.staffAssignmentId && !项.expiredAt,
  );
  try {
    const 权限结果 = await 查询用户权限角色(userId);
    编辑用户权限角色.value = 权限结果.roles || [];
  } catch {
    编辑用户权限角色.value = [];
  }
  try {
    泛微OA身份.value = await 读取泛微OA身份(userId);
    填充泛微候选表单(待核验泛微候选.value);
  } catch (error) {
    泛微OA身份.value = null;
    重置泛微候选表单();
    ElMessage.warning("泛微 OA 身份读取失败：" + 读取错误信息(error, "未知错误"));
  }
}

const 待核验泛微候选 = computed<泛微OA身份候选 | null>(
  () => 泛微OA身份.value?.candidates.find((候选) => 候选.statusCode === "pending") || null,
);

function 填充泛微候选表单(候选: 泛微OA身份候选 | null): void {
  泛微候选表单.externalSubject = 候选?.externalSubject || "";
  泛微候选表单.externalUsername = 候选?.externalUsername || "";
  泛微候选表单.sourceCode = 候选?.sourceCode || "manual";
}

function 重置泛微候选表单(): void {
  填充泛微候选表单(null);
}

function 泛微候选来源中文(来源: string): string {
  return 来源 === "eteams_directory" ? "泛微用户目录" : "人工录入";
}

function 泛微候选状态中文(状态: string): string {
  return (
    { pending: "待核验", confirmed: "已确认", rejected: "已驳回", superseded: "已替代" }[状态] ||
    状态 ||
    "—"
  );
}

async function 保存泛微候选(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  if (!泛微候选表单.externalSubject.trim() || !泛微候选表单.externalUsername.trim()) {
    ElMessage.warning("请填写泛微 OA 账号和对方姓名或登录名。");
    return;
  }
  提交中.value = true;
  try {
    const 内容 = {
      externalSubject: 泛微候选表单.externalSubject.trim(),
      externalUsername: 泛微候选表单.externalUsername.trim(),
      sourceCode: 泛微候选表单.sourceCode,
    };
    if (待核验泛微候选.value) {
      await 更新泛微OA身份候选(编辑用户.value.id, 待核验泛微候选.value.id, 内容, {
        rowVersion: 待核验泛微候选.value.rowVersion,
        幂等键: 生成组织幂等键(),
      });
      ElMessage.success("泛微 OA 身份候选已更新，仍需人工确认。");
    } else {
      await 创建泛微OA身份候选(编辑用户.value.id, 内容, { 幂等键: 生成组织幂等键() });
      ElMessage.success("泛微 OA 身份候选已保存，尚不能用于发起流程。");
    }
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("保存候选失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}

async function 确认当前泛微候选(): Promise<void> {
  if (!编辑用户.value || !待核验泛微候选.value || !可写.value) return;
  const 核验说明 = window.prompt("请填写核验依据（可留空）；确认后该身份将可用于 OA 发起：", "");
  if (核验说明 === null) return;
  if (!window.confirm("确认该泛微 OA 账号已属于当前账号？确认后将创建正式映射。")) return;
  提交中.value = true;
  try {
    await 确认泛微OA身份候选(
      编辑用户.value.id,
      待核验泛微候选.value.id,
      核验说明.trim() ? { verificationNote: 核验说明.trim() } : {},
      { rowVersion: 待核验泛微候选.value.rowVersion, 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("泛微 OA 身份已确认，可供后续订单预审流程使用。");
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("确认失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}

async function 驳回当前泛微候选(): Promise<void> {
  if (!编辑用户.value || !待核验泛微候选.value || !可写.value) return;
  const 原因 = window.prompt("请填写驳回原因：", "");
  if (原因 === null) return;
  if (!原因.trim()) {
    ElMessage.warning("请填写驳回原因。");
    return;
  }
  提交中.value = true;
  try {
    await 驳回泛微OA身份候选(
      编辑用户.value.id,
      待核验泛微候选.value.id,
      { rejectedReason: 原因.trim() },
      { rowVersion: 待核验泛微候选.value.rowVersion, 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("泛微 OA 身份候选已驳回。");
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("驳回失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}

async function 停用当前泛微正式身份(): Promise<void> {
  if (!编辑用户.value || !泛微OA身份.value?.formalIdentity || !可写.value) return;
  const 原因 = window.prompt("请填写停用原因：", "");
  if (原因 === null) return;
  if (!原因.trim()) {
    ElMessage.warning("请填写停用原因。");
    return;
  }
  if (!window.confirm("停用后该账号不能再作为 OA 流程发起人，确认继续？")) return;
  提交中.value = true;
  try {
    await 停用泛微OA身份(
      编辑用户.value.id,
      { identityId: 泛微OA身份.value.formalIdentity.id, reason: 原因.trim() },
      { rowVersion: 泛微OA身份.value.formalIdentity.rowVersion, 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("泛微 OA 正式身份已停用，历史记录仍保留。");
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("停用失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
function 任职部门名(任职: 任职): string {
  const 节点 = 查找树节点(树数据.value, String(任职.orgUnitId || ""));
  return 节点 ? 节点.label : "—";
}
function 编辑用户主职任职(): 任职 | null {
  return 编辑用户任职.value.find((项) => 项.isPrimary) || 编辑用户任职.value[0] || null;
}
async function 保存基本信息(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  const 电话错误 = 联系电话错误(基本信息表单.phone);
  if (电话错误) {
    ElMessage.warning(电话错误);
    return;
  }
  const 新用户名 = 基本信息表单.username.trim();
  const 原用户名 = String(编辑用户.value.username || "").trim();
  const 用户名已变更 = 新用户名 !== 原用户名;
  if (用户名已变更) {
    const 用户名错误 = 登录用户名错误(新用户名);
    if (用户名错误) {
      ElMessage.warning(用户名错误);
      return;
    }
    try {
      await ElMessageBox.confirm(
        "登录用户名用于账号密码登录及 IAM、UniSDP 单点登录匹配。修改后请同步更新对应单点账号，否则单点登录可能失败。确认修改吗？",
        "确认修改登录用户名",
        {
          confirmButtonText: "确认修改",
          cancelButtonText: "取消",
          type: "warning",
        },
      );
    } catch {
      return;
    }
  }
  提交中.value = true;
  try {
    const 基本信息载荷: 接口对象 = {
      name: 基本信息表单.name,
      phone: 基本信息表单.phone,
      email: 基本信息表单.email,
    };
    if (新用户名 || 原用户名) 基本信息载荷.username = 新用户名;
    const 结果 = await 更新用户(编辑用户.value.id, 基本信息载荷);
    编辑用户.value.username = 新用户名 || 编辑用户.value.username;
    编辑用户.value.name = 基本信息表单.name;
    编辑用户.value.phone = 基本信息表单.phone;
    编辑用户.value.email = 基本信息表单.email;
    if ((结果 as Record<string, unknown>).requiresRelogin === true) {
      ElMessage.success("登录用户名已修改，请使用新用户名重新登录。");
      try {
        await 退出登录();
      } catch {
        // 即使退出接口失败，本地页面会话也已清理，继续跳转登录页。
      }
      window.location.replace("/login?reason=username_changed");
      return;
    }
    ElMessage.success("基本信息已保存。");
    await 加载账号列表();
    await 加载页面();
  } catch (error) {
    ElMessage.error("保存失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
async function 切换账号状态(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  const 当前状态 = 编辑用户.value.status === "disabled" ? "disabled" : "active";
  const 目标状态 = 当前状态 === "disabled" ? "active" : "disabled";
  const 动作 = 目标状态 === "active" ? "启用" : "停用";
  if (
    !window.confirm(
      `确认${动作}账号「${编辑用户.value.name}」吗？停用后该账号不能登录，历史业务与审计仍保留。`,
    )
  )
    return;
  提交中.value = true;
  try {
    await 更新用户状态(编辑用户.value.id, 目标状态);
    编辑用户.value.status = 目标状态;
    基本信息表单.status = 目标状态;
    ElMessage.success(`账号已${动作}。`);
    await 加载账号列表();
    await 加载页面();
  } catch (error) {
    ElMessage.error(`${动作}账号失败：` + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
async function 切换成员账号状态(成员: 成员概要): Promise<void> {
  if (!可写.value || !成员.userId) return;
  const 账号 = 账号列表.value.find(
    (项) => String(项.id) === 成员.userId || String(项.username) === 成员.username,
  );
  const 当前状态 = String(账号?.status || "active");
  const 目标状态 = 当前状态 === "disabled" ? "active" : "disabled";
  const 动作 = 目标状态 === "active" ? "启用" : "停用";
  if (
    !window.confirm(
      `确认${动作}账号「${成员.displayName}（${成员.username}）」吗？停用后该账号不能登录，历史业务与审计仍保留。`,
    )
  )
    return;
  提交中.value = true;
  try {
    await 更新用户状态(成员.userId, 目标状态);
    ElMessage.success(`账号已${动作}。`);
    await 加载账号列表();
    await 加载页面();
  } catch (error) {
    ElMessage.error(`${动作}账号失败：` + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}

async function 重置密码(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  if (!window.confirm(`确认将「${编辑用户.value.name}」的密码重置为 123456 吗？`)) return;
  try {
    await 重置用户密码(编辑用户.value.id, "123456");
    ElMessage.success("密码已重置为 123456。");
  } catch (error) {
    ElMessage.error("重置失败：" + 读取错误信息(error, "未知错误"));
  }
}
async function 新增任职(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  if (!新任职表单.orgUnitId) {
    ElMessage.warning("请选择部门。");
    return;
  }
  提交中.value = true;
  try {
    await 创建任职(
      编辑用户.value.id,
      {
        orgUnitId: 新任职表单.orgUnitId,
        ...(新任职表单.positionId ? { positionId: 新任职表单.positionId } : {}),
        isPrimary: !!新任职表单.isPrimary,
      },
      { 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("任职已添加。");
    新任职表单.orgUnitId = "";
    新任职表单.positionId = "";
    新任职表单.isPrimary = false;
    await 加载页面();
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("添加失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
async function 结束任职(任职: 任职): Promise<void> {
  if (!可写.value) return;
  if (!window.confirm("确认结束该任职吗？")) return;
  try {
    await 结束任职API(
      任职.id,
      { rowVersion: Number(任职.rowVersion) },
      { 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("任职已结束。");
    await 加载页面();
    await 加载编辑详情(编辑用户.value?.id || "");
  } catch (error) {
    ElMessage.error("操作失败：" + 读取错误信息(error, "未知错误"));
  }
}

function 打开调整任职(任职: 任职): void {
  调整任职表单.id = 任职.id;
  调整任职表单.userId = String(任职.userId || "");
  调整任职表单.displayName = String(任职.displayName || "");
  调整任职表单.orgUnitId = String(任职.orgUnitId || "");
  调整任职表单.positionId = String(任职.positionId || "");
  调整任职表单.rowVersion = Number(任职.rowVersion);
  调整任职弹窗打开.value = true;
}

async function 提交调整任职(): Promise<void> {
  if (!可写.value || 提交中.value) return;
  if (!调整任职表单.orgUnitId) {
    ElMessage.warning("请选择调整后的部门。");
    return;
  }
  提交中.value = true;
  try {
    await 更新任职API(
      调整任职表单.id,
      {
        orgUnitId: 调整任职表单.orgUnitId,
        ...(调整任职表单.positionId ? { positionId: 调整任职表单.positionId } : { positionId: "" }),
      },
      { rowVersion: Number(调整任职表单.rowVersion), 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("部门与岗位已调整，数据范围按新任职生效。");
    调整任职弹窗打开.value = false;
    await 加载页面();
    if (调整任职表单.userId) await 加载编辑详情(调整任职表单.userId);
  } catch (error) {
    ElMessage.error("调整失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
async function 指派业务角色(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  if (!新业务角色表单.businessRoleId) {
    ElMessage.warning("请选择业务角色。");
    return;
  }
  const 主职 = 编辑用户主职任职();
  if (!主职) {
    ElMessage.warning("请先为账号添加任职，再指派业务角色。");
    return;
  }
  提交中.value = true;
  try {
    await 指派成员业务角色(
      {
        businessRoleId: 新业务角色表单.businessRoleId,
        staffAssignmentId: 主职.id,
        isPrimaryDisplay: true,
      },
      { 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("业务角色已指派。");
    新业务角色表单.businessRoleId = "";
    await 加载页面();
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("指派失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
async function 结束业务角色(角色: 成员业务角色): Promise<void> {
  if (!可写.value) return;
  if (!window.confirm("确认结束该业务角色吗？")) return;
  try {
    await 结束成员业务角色(
      角色.id,
      { rowVersion: Number(角色.rowVersion) },
      { 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("业务角色已结束。");
    await 加载页面();
    await 加载编辑详情(编辑用户.value?.id || "");
  } catch (error) {
    ElMessage.error("操作失败：" + 读取错误信息(error, "未知错误"));
  }
}
async function 颁发证书(): Promise<void> {
  if (!编辑用户.value || !可写.value) return;
  if (!新证书表单.certificationTemplateId) {
    ElMessage.warning("请选择证书模板。");
    return;
  }
  提交中.value = true;
  try {
    await 颁发证书API(
      编辑用户.value.id,
      {
        certificationTemplateId: 新证书表单.certificationTemplateId,
        certificateNo: 新证书表单.certificateNo || "",
        issuedOn: new Date().toISOString().slice(0, 10),
        ...(新证书表单.expiresOn ? { expiresOn: 新证书表单.expiresOn } : {}),
      },
      { 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("证书已颁发。");
    新证书表单.certificationTemplateId = "";
    新证书表单.certificateNo = "";
    新证书表单.expiresOn = "";
    await 加载页面();
    await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("颁发失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
async function 撤销证书(证: 成员证书): Promise<void> {
  if (!可写.value) return;
  if (!window.confirm(`确认撤销证书「${证.templateName}」吗？`)) return;
  try {
    await 撤销证书API(
      证.id,
      { reason: "管理员撤销", rowVersion: Number(证.rowVersion) },
      { 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("证书已撤销。");
    await 加载页面();
    await 加载编辑详情(编辑用户.value?.id || "");
  } catch (error) {
    ElMessage.error("操作失败：" + 读取错误信息(error, "未知错误"));
  }
}

function 打开延期证书(证: 成员证书): void {
  延期证书表单.id = 证.id;
  延期证书表单.templateName = 证.templateName;
  延期证书表单.expiresOn = 证.expiresOn || "";
  延期证书表单.rowVersion = Number(证.rowVersion);
  延期证书弹窗打开.value = true;
}

async function 提交延期证书(): Promise<void> {
  if (!可写.value || 提交中.value) return;
  if (!延期证书表单.expiresOn) {
    ElMessage.warning("请选择新的到期日。");
    return;
  }
  提交中.value = true;
  try {
    await 延期证书API(
      延期证书表单.id,
      { expiresOn: 延期证书表单.expiresOn },
      { rowVersion: Number(延期证书表单.rowVersion), 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("证书有效期已延期。");
    延期证书弹窗打开.value = false;
    await 加载页面();
    if (编辑用户.value) await 加载编辑详情(编辑用户.value.id);
  } catch (error) {
    ElMessage.error("延期失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}
function 关闭编辑抽屉(): void {
  编辑抽屉打开.value = false;
  编辑用户.value = null;
  编辑用户任职.value = [];
  编辑用户业务角色.value = [];
  编辑用户证书.value = [];
  编辑用户权限角色.value = [];
  泛微OA身份.value = null;
  重置泛微候选表单();
  新任职表单.orgUnitId = "";
  新任职表单.positionId = "";
  新任职表单.isPrimary = false;
  新业务角色表单.businessRoleId = "";
  新证书表单.certificationTemplateId = "";
  新证书表单.certificateNo = "";
  新证书表单.expiresOn = "";
}
function 打开新建用户弹窗(): void {
  新建用户表单.username = "";
  新建用户表单.name = "";
  新建用户表单.phone = "";
  新建用户表单.email = "";
  新建用户表单.password = "123456";
  新建用户表单.status = "active";
  新建用户表单.role = "staff";
  新建用户表单.bigRegion = "";
  新建用户表单.region = "";
  新建用户表单.orgUnitId =
    选中部门Id.value || (平铺组织列表.value[0] ? 平铺组织列表.value[0].id : "");
  新建用户表单.isPrimary = true;
  新建用户表单.positionId = "";
  新建用户表单.businessRoleIds = [];
  新建用户表单.certificationTemplateId = "";
  新建用户表单.certificateExpiresOn = "";
  新建用户弹窗打开.value = true;
}
async function 提交新建用户(): Promise<void> {
  if (!可写.value || 提交中.value) return;
  if (!新建用户表单.username || !新建用户表单.name) {
    ElMessage.warning("请填写登录账号和姓名。");
    return;
  }
  if (!新建用户表单.orgUnitId) {
    ElMessage.warning("请选择所属部门。");
    return;
  }
  const 电话错误 = 联系电话错误(新建用户表单.phone);
  if (电话错误) {
    ElMessage.warning(电话错误);
    return;
  }
  if (新建用户需要区域.value && !新建用户表单.region) {
    ElMessage.warning("请选择负责区域。");
    return;
  }
  const 选中部门 = 平铺组织列表.value.find((组织) => 组织.id === 新建用户表单.orgUnitId);
  if (新建用户需要区域.value) {
    if (!选中部门?.regionId) {
      ElMessage.warning(
        "该部门尚未绑定正式区域，不能创建区域管理账号。请选择具体区域部门，或先在组织架构中为部门绑定区域。",
      );
      return;
    }
    const 选中区域 = 区域列表.value.find(
      (区域) => 区域.regionLevel === "region" && 区域.regionName === 新建用户表单.region,
    );
    if (选中区域 && 选中部门.regionId !== 选中区域.id) {
      ElMessage.warning("所属部门与负责区域不一致，请选择该区域下的部门。");
      return;
    }
  }
  提交中.value = true;
  try {
    const 账号载荷: 接口对象 = {
      username: 新建用户表单.username,
      name: 新建用户表单.name,
      role: 新建用户表单.role,
      status: 新建用户表单.status,
      phone: 新建用户表单.phone,
      email: 新建用户表单.email,
      password: 新建用户表单.password || "123456",
      ...(["admin", "region_manager"].includes(新建用户表单.role)
        ? { bigRegion: 新建用户表单.bigRegion, region: 新建用户表单.region }
        : {}),
    };
    await 创建用户(账号载荷);
    await 加载账号列表();
    const 新账号 = 账号列表.value.find(
      (账号) => 账号.username === String(新建用户表单.username).trim(),
    );
    if (!新账号) {
      ElMessage.warning("账号已创建，但未能定位到用户ID，请稍后在人员与任职中打开并完善组织信息。");
      新建用户弹窗打开.value = false;
      await 加载页面();
      return;
    }
    const 用户Id = 新账号.id;
    await 创建任职(
      用户Id,
      {
        orgUnitId: 新建用户表单.orgUnitId,
        ...(新建用户表单.positionId ? { positionId: 新建用户表单.positionId } : {}),
        isPrimary: !!新建用户表单.isPrimary,
      },
      { 幂等键: 生成组织幂等键() },
    );
    const 任职结果 = await 查询任职(新建用户表单.orgUnitId);
    const 新任职 = (任职结果.items || []).find((项) => 项.userId === 用户Id && !项.expiredAt);
    for (const 角色Id of 新建用户表单.businessRoleIds || []) {
      if (新任职) {
        await 指派成员业务角色(
          {
            businessRoleId: 角色Id,
            staffAssignmentId: 新任职.id,
            isPrimaryDisplay: true,
          },
          { 幂等键: 生成组织幂等键() },
        );
      }
    }
    if (新建用户表单.certificationTemplateId) {
      await 颁发证书API(
        用户Id,
        {
          certificationTemplateId: 新建用户表单.certificationTemplateId,
          certificateNo: "",
          issuedOn: new Date().toISOString().slice(0, 10),
          ...(新建用户表单.certificateExpiresOn
            ? { expiresOn: 新建用户表单.certificateExpiresOn }
            : {}),
        },
        { 幂等键: 生成组织幂等键() },
      );
    }
    ElMessage.success("用户已创建，并完成任职与授权。");
    新建用户弹窗打开.value = false;
    await 加载页面();
  } catch (error) {
    ElMessage.error("创建失败：" + 读取错误信息(error, "未知错误"));
  } finally {
    提交中.value = false;
  }
}

watch(新建弹窗打开, (打开) => {
  if (!打开) 重置新建表单();
});

/** 选择负责区域后自动落到同名区域部门，减少误选大区或上级部门。 */
watch(
  () => 新建用户表单.region,
  (区域名称) => {
    if (!新建用户需要区域.value || !区域名称) return;
    const 选中区域 = 区域列表.value.find(
      (区域) => 区域.regionLevel === "region" && 区域.regionName === 区域名称,
    );
    const 所属大区 = 选中区域
      ? 大区列表.value.find((大区) => 大区.id === 选中区域.parentRegionId)
      : null;
    if (所属大区 && 新建用户表单.bigRegion !== 所属大区.label) {
      新建用户表单.bigRegion = 所属大区.label;
    }
    const 匹配部门 = 平铺组织列表.value.find(
      (组织) => Boolean(组织.regionId) && 组织.unitName === 区域名称,
    );
    if (匹配部门) 新建用户表单.orgUnitId = 匹配部门.id;
  },
);

watch(组织树, (树) => {
  if (!选中部门Id.value && 树.length && 树[0]) 选中部门Id.value = 树[0].id;
});

watch(部门搜索词, (词) => {
  部门树引用.value?.filter(词);
});

watch(渠道组织树, (树) => {
  if (!选中渠道Id.value && 树.length && 树[0]) 选中渠道Id.value = String(树[0].id);
});

watch(渠道搜索词, (词) => {
  渠道树引用.value?.filter(词);
});

watch(当前栏目, (栏目) => {
  if (栏目 === "external-identities" && 已启用.value) void 加载外部身份映射();
  if (栏目 === "access" && 已启用.value) void 加载权限范围();
});

watch(
  () => 新建用户表单.bigRegion,
  (大区) => {
    if (!新建用户需要区域.value || !大区 || !新建用户表单.region) return;
    const 选中区域 = 区域列表.value.find(
      (区域) => 区域.regionLevel === "region" && 区域.regionName === 新建用户表单.region,
    );
    const 所属大区 = 大区列表.value.find((当前大区) => 当前大区.id === 选中区域?.parentRegionId);
    if (所属大区 && 所属大区.label !== 大区) 新建用户表单.region = "";
  },
);

onMounted(() => {
  按访问终端加载页面();
  window.addEventListener("resize", 按访问终端加载页面);
});

onBeforeUnmount(() => window.removeEventListener("resize", 按访问终端加载页面));
</script>

<template>
  <main class="vui war-artboard-plain 组织工作区">
    <div v-if="!内嵌管理端" class="组织返回行">
      <RouterLink class="返回按钮" to="/admin">返回管理工作台</RouterLink>
    </div>
    <WarKpis :items="组织指标" :加载中="加载中" />
    <header class="组织顶栏">
      <div>
        <p class="组织面包屑">平台管理 / 组织架构</p>
        <h1>{{ 当前导航.名称 }}</h1>
      </div>
      <div class="组织顶栏动作">
        <el-tag :type="可写 ? 'success' : 'info'" effect="plain">
          {{ 可写 ? "写入已受控开启" : "只读观察模式" }}
        </el-tag>
        <el-tag
          :type="组织功能状态?.accountStatusCheckEnabled ? 'success' : 'warning'"
          effect="plain"
        >
          {{
            组织功能状态?.accountStatusCheckEnabled ? "账号停权防护已开启" : "账号停权防护未开启"
          }}
        </el-tag>
      </div>
    </header>

    <el-alert
      v-if="移动访问"
      title="组织架构首期仅支持桌面端管理"
      type="warning"
      :closable="false"
      show-icon
      description="当前页面不会在管理端、渠道端或移动端正式业务页中展示。请使用桌面端继续，既有业务不受影响。"
    />

    <template v-else>
      <nav class="组织导航" aria-label="组织架构导航">
        <RouterLink
          v-for="item in 导航项列表"
          :key="item.栏目"
          :to="item.路径"
          :class="{ '组织导航-激活': 当前栏目 === item.栏目 }"
        >
          {{ item.名称 }}
        </RouterLink>
      </nav>

      <el-alert
        v-if="!加载中 && !已启用"
        title="组织架构功能尚未启用"
        type="info"
        :closable="false"
        show-icon
        description="当前环境保持默认关闭，不读取或修改组织数据；请完成灰度审批和主业务回归后，再由运维受控启用。"
      />
      <el-alert
        v-else-if="!加载中 && !可写"
        title="当前为只读观察模式"
        type="warning"
        :closable="false"
        show-icon
        description="可以核对组织、岗位、任职、角色、证书、离职交接和企微预览状态；所有写入按钮均保持关闭。"
      />
      <el-alert v-if="错误提示" :title="错误提示" type="error" :closable="false" show-icon />

      <section v-if="加载中" class="组织加载中">
        <el-skeleton :rows="8" animated />
      </section>

      <template v-else-if="已启用 && !错误提示">
        <section v-if="当前栏目 === 'units'" class="组织双栏">
          <article class="组织卡片" style="grid-column: 1 / -1">
            <div class="组织卡片标题">
              <div>
                <h2>组织架构</h2>
                <p>左侧选择部门，右侧查看该部门成员的概要信息与证书。</p>
              </div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
                <el-button v-if="可写" @click="触发文件选择('部门')">导入部门</el-button>
                <el-button @click="导出部门Excel">导出部门</el-button>
                <el-button v-if="可写" type="primary" @click="打开新建弹窗('unit')"
                  >新建组织</el-button
                >
                <el-button v-if="可写" type="primary" plain @click="打开新建用户弹窗"
                  >新建用户</el-button
                >
              </div>
            </div>
            <input
              ref="部门文件输入"
              type="file"
              accept=".xlsx,.xls"
              style="display: none"
              @change="处理部门导入文件"
            />
            <el-alert
              v-if="部门导入预览"
              class="组织导入预览"
              :type="部门导入预览.errorCount ? 'warning' : 'success'"
              :closable="false"
              show-icon
              :title="`部门导入预览：${部门导入预览.totalCount} 行，通过 ${部门导入预览.validCount} 行，错误 ${部门导入预览.errorCount} 行`"
            >
              <template #default>
                <el-button
                  v-if="部门导入预览.errorCount"
                  size="small"
                  text
                  type="primary"
                  @click="下载组织导入错误报告(部门导入预览.errorReportUrl)"
                  >下载错误报告</el-button
                >
              </template>
            </el-alert>
            <div class="组织左右布局">
              <aside class="组织部门树">
                <el-autocomplete
                  v-model="统一搜索词"
                  :fetch-suggestions="搜索部门与成员"
                  clearable
                  placeholder="搜索部门、成员姓名或用户名"
                  size="small"
                  class="组织搜索框 统一组织搜索框"
                  @select="选择统一搜索结果"
                >
                  <template #default="{ item }">
                    <div class="统一搜索项">
                      <span>{{ item.value }}</span>
                      <small>{{ item.描述 }}</small>
                    </div>
                  </template>
                </el-autocomplete>
                <el-input
                  v-model="部门搜索词"
                  placeholder="搜索部门"
                  clearable
                  size="small"
                  class="组织搜索框"
                />
                <el-tree
                  ref="部门树引用"
                  :data="树数据"
                  node-key="id"
                  :props="树节点属性"
                  :filter-node-method="过滤部门节点"
                  :expand-on-click-node="false"
                  highlight-current
                  default-expand-all
                  @node-click="选择部门"
                >
                  <template #default="{ data }">
                    <span class="组织树节点">
                      <span>{{ data.label }}</span>
                      <el-tag v-if="data.status === 'disabled'" size="small" type="info"
                        >已停用</el-tag
                      >
                      <el-tag size="small" type="info" class="组织树计数">{{
                        节点成员数(data)
                      }}</el-tag>
                    </span>
                  </template>
                </el-tree>
              </aside>
              <section class="组织成员面板">
                <div class="组织成员面板标题">
                  <h3>{{ 当前部门名称 }}</h3>
                  <el-tag size="small" :type="当前部门成员.length ? 'success' : 'info'">
                    共 {{ 当前部门成员.length }} 名成员{{ 当前部门含下级 ? "（含子部门）" : "" }}
                  </el-tag>
                  <el-input
                    v-model="成员搜索词"
                    placeholder="搜索成员姓名/用户名"
                    clearable
                    size="small"
                    class="组织搜索框"
                  />
                </div>
                <div v-if="当前部门节点 && 可写" class="组织部门维护条">
                  <span>
                    部门状态：{{ 状态中文(当前部门节点.status) }}
                    <template v-if="当前部门节点.unitCode"
                      >· 编码 {{ 当前部门节点.unitCode }}</template
                    >
                  </span>
                  <div>
                    <el-button size="small" @click="打开部门编辑">编辑部门</el-button>
                    <el-button size="small" @click="打开新建下级部门">新建下级部门</el-button>
                    <el-button
                      v-if="当前部门节点.status !== 'disabled'"
                      size="small"
                      type="warning"
                      plain
                      @click="切换部门状态('disabled')"
                      >停用</el-button
                    >
                    <el-button
                      v-else
                      size="small"
                      type="success"
                      plain
                      @click="切换部门状态('active')"
                      >恢复</el-button
                    >
                    <el-button size="small" type="danger" plain @click="切换部门状态('archived')"
                      >删除部门</el-button
                    >
                  </div>
                </div>
                <div v-if="过滤后成员.length" class="组织成员网格">
                  <article
                    v-for="成员 in 过滤后成员"
                    :key="成员.assignmentId"
                    class="组织成员卡片"
                    :class="{ 组织成员高亮: 成员高亮用户Id === 成员.userId }"
                    :data-user-id="成员.userId"
                  >
                    <div class="组织成员头部">
                      <span class="组织成员头像">{{ 成员.displayName.slice(0, 1) }}</span>
                      <div class="组织成员身份">
                        <div class="组织成员姓名">{{ 成员.displayName }}</div>
                        <div class="组织成员账号">{{ 成员.username }}</div>
                      </div>
                      <el-tag size="small" :type="成员.isPrimary ? 'success' : 'info'">{{
                        成员.isPrimary ? "主职" : "兼职"
                      }}</el-tag>
                      <el-button
                        v-if="可写"
                        size="small"
                        text
                        type="primary"
                        @click.stop="打开成员编辑(成员)"
                        >编辑</el-button
                      >
                      <el-button
                        v-if="可写"
                        size="small"
                        text
                        :type="
                          账号列表.find(
                            (项) =>
                              String(项.id) === 成员.userId ||
                              String(项.username) === 成员.username,
                          )?.status === 'disabled'
                            ? 'success'
                            : 'danger'
                        "
                        @click.stop="切换成员账号状态(成员)"
                        >{{
                          账号列表.find(
                            (项) =>
                              String(项.id) === 成员.userId ||
                              String(项.username) === 成员.username,
                          )?.status === "disabled"
                            ? "启用"
                            : "停用"
                        }}</el-button
                      >
                    </div>
                    <dl class="组织成员概要">
                      <div class="组织成员部门">
                        <dt>所属部门</dt>
                        <dd>{{ 成员.所属部门 || "—" }}</dd>
                      </div>
                      <div>
                        <dt>岗位</dt>
                        <dd>{{ 成员.positionName || "—" }}</dd>
                      </div>
                      <div>
                        <dt>直属负责人</dt>
                        <dd>{{ 成员.直属负责人 || "—" }}</dd>
                      </div>
                      <div>
                        <dt>生效时间</dt>
                        <dd>{{ 格式化时间(成员.effectiveAt) }}</dd>
                      </div>
                      <div>
                        <dt>证书</dt>
                        <dd>{{ 成员.证书.length }} 份</dd>
                      </div>
                    </dl>
                    <div v-if="成员.证书.length" class="组织成员证书">
                      <el-tag
                        v-for="证 in 成员.证书"
                        :key="证.id"
                        size="small"
                        :type="证书状态类型(证)"
                        :title="证书详情(证)"
                        >{{ 证.templateName }}</el-tag
                      >
                    </div>
                    <p v-else class="组织无证书">暂无证书</p>
                  </article>
                </div>
                <el-empty
                  v-else
                  :description="当前部门含下级 ? '该部门及子部门暂无成员' : '该部门暂无成员'"
                />
              </section>
            </div>
          </article>
          <article class="组织卡片" style="grid-column: 1 / -1">
            <div class="组织卡片标题">
              <div>
                <h2>渠道组织树</h2>
                <p>左侧选择渠道商，右侧查看该渠道商的成员；企业管理员会单独标识。</p>
              </div>
              <el-tag type="warning" effect="plain">只读数据，来源于渠道商管理</el-tag>
            </div>
            <div class="组织左右布局">
              <aside class="组织部门树">
                <el-input
                  v-model="渠道搜索词"
                  placeholder="搜索渠道商"
                  clearable
                  size="small"
                  class="组织搜索框"
                />
                <el-tree
                  ref="渠道树引用"
                  :data="渠道树数据"
                  node-key="id"
                  :props="树节点属性"
                  :filter-node-method="过滤渠道节点"
                  :expand-on-click-node="false"
                  highlight-current
                  default-expand-all
                  @node-click="选择渠道"
                >
                  <template #default="{ data }">
                    <span class="组织树节点">
                      <span>{{ data.label }}</span>
                      <el-tag
                        v-if="data.type === 'partner' && data.status === 'pending'"
                        size="small"
                        type="warning"
                        >待审批</el-tag
                      >
                      <el-tag size="small" type="info" class="组织树计数">{{
                        渠道节点成员数(data)
                      }}</el-tag>
                    </span>
                  </template>
                </el-tree>
              </aside>
              <section class="组织成员面板">
                <div class="组织成员面板标题">
                  <h3>{{ 当前渠道名称 }}</h3>
                  <el-tag size="small" :type="当前渠道成员.length ? 'success' : 'info'"
                    >共 {{ 当前渠道成员.length }} 名成员</el-tag
                  >
                  <el-button
                    v-if="当前渠道维护编号"
                    size="small"
                    type="primary"
                    plain
                    @click="路由器.push(`/admin/partners/${当前渠道维护编号}/members`)"
                    >维护成员与企业管理员</el-button
                  >
                  <el-input
                    v-model="渠道成员搜索词"
                    placeholder="搜索成员姓名/用户名"
                    clearable
                    size="small"
                    class="组织搜索框"
                  />
                </div>
                <div v-if="过滤后渠道成员.length" class="组织成员网格">
                  <article v-for="成员 in 过滤后渠道成员" :key="成员.id" class="组织成员卡片">
                    <div class="组织成员头部">
                      <span class="组织成员头像" :class="{ '组织成员头像-管理员': 成员.isAdmin }">{{
                        成员.displayName.slice(0, 1)
                      }}</span>
                      <div class="组织成员身份">
                        <div class="组织成员姓名">{{ 成员.displayName }}</div>
                        <div class="组织成员账号">{{ 成员.username }}</div>
                      </div>
                      <el-tag v-if="成员.isAdmin" size="small" type="danger" effect="dark"
                        >企业管理员</el-tag
                      >
                      <el-tag v-else size="small" type="info">成员</el-tag>
                    </div>
                    <dl class="组织成员概要">
                      <div>
                        <dt>用户名</dt>
                        <dd>{{ 成员.username }}</dd>
                      </div>
                      <div>
                        <dt>角色</dt>
                        <dd>{{ 成员.isAdmin ? "企业管理员" : "普通成员" }}</dd>
                      </div>
                    </dl>
                  </article>
                </div>
                <el-empty v-else description="该渠道商暂无成员" />
              </section>
            </div>
          </article>
        </section>

        <article v-else-if="当前栏目 === 'external-identities'" class="组织卡片">
          <div class="组织卡片标题">
            <div>
              <h2>外部身份映射</h2>
              <p>只读核对泛微 OA 与企业微信身份；完整账号仅在既有账号详情中查看。</p>
            </div>
            <el-button :loading="外部身份映射加载中" @click="加载外部身份映射">刷新</el-button>
          </div>
          <div class="组织筛选栏">
            <el-input
              v-model="外部身份筛选.keyword"
              placeholder="登录名或姓名，按回车查询"
              clearable
              @keyup.enter="应用外部身份筛选"
              @clear="应用外部身份筛选"
            />
            <el-select
              v-model="外部身份筛选.regionId"
              clearable
              placeholder="全部区域"
              @change="应用外部身份筛选"
            >
              <el-option
                v-for="区域 in 区域列表"
                :key="区域.id"
                :label="区域.regionName"
                :value="区域.id"
              />
            </el-select>
            <el-input
              v-model="外部身份筛选.roleCode"
              placeholder="系统角色代码，按回车查询"
              clearable
              @keyup.enter="应用外部身份筛选"
              @clear="应用外部身份筛选"
            />
            <el-select v-model="外部身份筛选.provider" @change="应用外部身份筛选">
              <el-option label="全部映射" value="all" />
              <el-option label="仅泛微" value="eteams" />
              <el-option label="仅企微" value="wecom" />
            </el-select>
            <el-select v-model="外部身份筛选.mappingStatus" @change="应用外部身份筛选">
              <el-option label="全部状态" value="all" />
              <el-option label="完整" value="complete" />
              <el-option label="泛微缺失" value="eteams_missing" />
              <el-option label="企微缺失" value="wecom_missing" />
              <el-option label="任一异常" value="abnormal" />
            </el-select>
            <el-checkbox v-model="外部身份筛选.includeInactive" @change="应用外部身份筛选"
              >包含停用账号</el-checkbox
            >
          </div>
          <p v-if="外部身份映射错误" class="组织错误">
            {{ 外部身份映射错误 }}
            <el-button text type="primary" @click="加载外部身份映射">重新加载</el-button>
          </p>
          <template v-else>
            <div v-if="外部身份映射数据" class="外部身份统计">
              <span
                >账号总数：<b>{{ 外部身份映射数据.summary.total }}</b></span
              >
              <span
                >泛微已确认：<b>{{ 外部身份映射数据.summary.eteamsActive }}</b></span
              >
              <span
                >泛微缺失：<b>{{ 外部身份映射数据.summary.eteamsMissing }}</b></span
              >
              <span
                >泛微待核验：<b>{{ 外部身份映射数据.summary.eteamsPending }}</b></span
              >
              <span
                >企微已维护：<b>{{ 外部身份映射数据.summary.wecomActive }}</b></span
              >
              <span
                >企微缺失：<b>{{ 外部身份映射数据.summary.wecomMissing }}</b></span
              >
              <span
                >映射异常：<b>{{ 外部身份映射数据.summary.abnormal }}</b></span
              >
            </div>
            <el-table
              v-loading="外部身份映射加载中"
              :data="外部身份映射数据?.items || []"
              empty-text="当前筛选条件下暂无账号"
            >
              <el-table-column prop="username" label="登录名" min-width="140" />
              <el-table-column prop="displayName" label="姓名" min-width="120" />
              <el-table-column label="账号状态" width="100"
                ><template #default="{ row }">{{
                  状态中文(row.statusCode)
                }}</template></el-table-column
              >
              <el-table-column prop="regionName" label="区域" min-width="130"
                ><template #default="{ row }">{{
                  row.regionName || "—"
                }}</template></el-table-column
              >
              <el-table-column label="系统角色" min-width="160"
                ><template #default="{ row }">{{
                  row.roleNames?.join("、") || "—"
                }}</template></el-table-column
              >
              <el-table-column label="泛微 OA 状态" min-width="130"
                ><template #default="{ row }"
                  ><el-tag :type="外部身份状态类型(row.eteams.status)" size="small">{{
                    外部身份状态中文(row.eteams.status)
                  }}</el-tag></template
                ></el-table-column
              >
              <el-table-column label="企业微信状态" min-width="130"
                ><template #default="{ row }"
                  ><el-tag :type="外部身份状态类型(row.wecom.status)" size="small">{{
                    外部身份状态中文(row.wecom.status)
                  }}</el-tag></template
                ></el-table-column
              >
              <el-table-column label="操作" width="110" fixed="right"
                ><template #default="{ row }"
                  ><el-button
                    text
                    type="primary"
                    @click="
                      打开账号编辑({
                        id: row.userId,
                        username: row.username,
                        name: row.displayName,
                        role: row.roleCodes?.[0] || 'staff',
                        status: row.statusCode,
                      })
                    "
                    >查看详情</el-button
                  ></template
                ></el-table-column
              >
            </el-table>
            <el-pagination
              v-if="外部身份映射数据"
              class="组织分页"
              layout="total, sizes, prev, pager, next"
              :total="外部身份映射数据.pagination.total"
              :current-page="外部身份筛选.page"
              :page-size="外部身份筛选.pageSize"
              :page-sizes="[20, 50, 100]"
              @update:current-page="
                (page: number) => {
                  外部身份筛选.page = page;
                  加载外部身份映射();
                }
              "
              @update:page-size="
                (pageSize: number) => {
                  外部身份筛选.pageSize = pageSize;
                  外部身份筛选.page = 1;
                  加载外部身份映射();
                }
              "
            />
          </template>
        </article>

        <article v-else-if="当前栏目 === 'staff'" class="组织卡片">
          <div class="组织卡片标题">
            <div>
              <h2>人员与任职</h2>
              <p>任职可有主职和兼职；负责人关系由服务端状态机和行版本校验。</p>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap">
              <el-button v-if="可写" @click="触发文件选择('成员')">导入成员</el-button>
              <el-button @click="导出成员Excel">导出成员</el-button>
            </div>
          </div>
          <input
            ref="成员文件输入"
            type="file"
            accept=".xlsx,.xls"
            style="display: none"
            @change="处理成员导入文件"
          />
          <el-alert
            v-if="成员导入预览"
            class="组织导入预览"
            :type="成员导入预览.errorCount ? 'warning' : 'success'"
            :closable="false"
            show-icon
            :title="`成员导入预览：${成员导入预览.totalCount} 行，通过 ${成员导入预览.validCount} 行，错误 ${成员导入预览.errorCount} 行`"
          >
            <template #default>
              <el-button
                v-if="成员导入预览.errorCount"
                size="small"
                text
                type="primary"
                @click="下载组织导入错误报告(成员导入预览.errorReportUrl)"
                >下载错误报告</el-button
              >
            </template>
          </el-alert>
          <el-table :data="任职列表" empty-text="暂无任职数据">
            <el-table-column prop="displayName" label="人员" min-width="140" />
            <el-table-column prop="positionName" label="岗位" min-width="140" />
            <el-table-column label="主职" width="100"
              ><template #default="{ row }"
                ><el-tag :type="row.isPrimary ? 'success' : 'info'" size="small">{{
                  row.isPrimary ? "主职" : "兼职"
                }}</el-tag></template
              ></el-table-column
            >
            <el-table-column label="直属负责人" min-width="140"
              ><template #default="{ row }">{{
                直属负责人映射.get(row.id) || "—"
              }}</template></el-table-column
            >
            <el-table-column label="生效时间" min-width="170"
              ><template #default="{ row }">{{
                格式化时间(row.effectiveAt)
              }}</template></el-table-column
            >
            <el-table-column label="失效时间" min-width="170"
              ><template #default="{ row }">{{
                格式化时间(row.expiredAt)
              }}</template></el-table-column
            >
            <el-table-column label="操作" width="110" fixed="right"
              ><template #default="{ row }"
                ><el-button v-if="可写" size="small" text type="primary" @click="打开任职编辑(row)"
                  >编辑</el-button
                ></template
              ></el-table-column
            >
          </el-table>
          <p class="组织说明">
            负责人关系已由接口返回。本期页面只读展示关系，后续编辑界面必须携带 rowVersion
            与幂等键，且不能绕过服务端校验。
          </p>
        </article>

        <article v-else-if="当前栏目 === 'business-roles'" class="组织卡片">
          <el-alert
            title="业务角色不等于权限角色"
            type="warning"
            :closable="false"
            show-icon
            description="业务角色用于业务显示和资格约束；实际权限由权限角色与服务端数据范围共同决定。"
          />
          <div class="组织卡片标题">
            <div>
              <h2>业务角色字典</h2>
              <p>内部与渠道角色分别管理，避免跨工作身份串权。</p>
            </div>
            <el-button v-if="可写" type="primary" @click="打开新建弹窗('businessRole')"
              >新建业务角色</el-button
            >
          </div>
          <el-table :data="业务角色列表" empty-text="暂无业务角色数据">
            <el-table-column prop="roleName" label="角色名称" min-width="160" />
            <el-table-column label="领域" min-width="100"
              ><template #default="{ row }">{{
                领域中文(row.domainCode)
              }}</template></el-table-column
            >
            <el-table-column label="类别" min-width="140"
              ><template #default="{ row }">{{
                业务角色类别中文(row.category)
              }}</template></el-table-column
            >
            <el-table-column label="当前持有人" min-width="120"
              ><template #default="{ row }">{{
                业务角色持有人数量.get(row.id) || 0
              }}</template></el-table-column
            >
            <el-table-column label="状态" width="110"
              ><template #default="{ row }">{{
                状态中文(row.statusCode)
              }}</template></el-table-column
            >
            <el-table-column label="操作" width="100" fixed="right">
              <template #default="{ row }">
                <el-button v-if="可写" link type="primary" @click="打开证书模板编辑(row)">
                  编辑
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </article>

        <article v-else-if="当前栏目 === 'certifications'" class="组织卡片">
          <el-alert
            title="证书到期仅告警，不自动撤销业务角色"
            type="info"
            :closable="false"
            show-icon
            description="管理员需要结合实际业务情况，手工处理业务角色和权限差异。"
          />
          <div class="证书统计">
            <span
              >7天内到期：<b>{{ 近期到期数 }}</b> 条</span
            ><span
              >已过期：<b>{{ 已过期数 }}</b> 条</span
            ><span
              >有效记录：<b>{{ 成员证书列表.length - 已过期数 }}</b> 条</span
            >
          </div>
          <div class="组织卡片标题">
            <div>
              <h2>证书模板</h2>
              <p>支持不同类别的证书模板；模板与人员持证记录分别管理。</p>
            </div>
            <el-button v-if="可写" type="primary" @click="打开新建弹窗('certificationTemplate')"
              >新建证书模板</el-button
            >
          </div>
          <el-table :data="证书模板列表" empty-text="暂无证书模板数据">
            <el-table-column prop="templateName" label="模板名称" min-width="180" />
            <el-table-column label="认证族" min-width="100"
              ><template #default="{ row }">{{
                族名称(row.certificationFamily)
              }}</template></el-table-column
            >
            <el-table-column label="等级" min-width="120"
              ><template #default="{ row }">{{
                等级文本(row.certificationLevel)
              }}</template></el-table-column
            >
            <el-table-column label="认证产品" min-width="200"
              ><template #default="{ row }">{{
                row.certificationProductName || "—"
              }}</template></el-table-column
            >
            <el-table-column label="产品族" min-width="100"
              ><template #default="{ row }">{{
                row.productFamily || "—"
              }}</template></el-table-column
            >
            <el-table-column label="绑定产品" min-width="240">
              <template #default="{ row }">
                {{ 证书产品文本(row) }}
              </template>
            </el-table-column>
            <el-table-column label="状态" width="110"
              ><template #default="{ row }">{{
                状态中文(row.statusCode)
              }}</template></el-table-column
            >
            <el-table-column label="操作" width="100" fixed="right">
              <template #default="{ row }">
                <el-button v-if="可写" link type="primary" @click="打开证书模板编辑(row)">
                  编辑
                </el-button>
              </template>
            </el-table-column>
          </el-table>
          <h3>员工证书</h3>
          <el-table :data="成员证书列表" empty-text="暂无员工证书数据">
            <el-table-column prop="displayName" label="持有人" min-width="140" />
            <el-table-column prop="templateName" label="证书模板" min-width="180" />
            <el-table-column label="等级" min-width="110"
              ><template #default="{ row }">{{
                等级文本(row.certificationLevel)
              }}</template></el-table-column
            >
            <el-table-column label="发证状态" width="110"
              ><template #default="{ row }">{{
                发证状态文本(row.issueStatusCode)
              }}</template></el-table-column
            >
            <el-table-column label="颁发日" min-width="120"
              ><template #default="{ row }">{{
                格式化时间(row.issuedOn)
              }}</template></el-table-column
            >
            <el-table-column label="到期日" min-width="120"
              ><template #default="{ row }">{{
                格式化时间(row.expiresOn, "长期有效")
              }}</template></el-table-column
            >
            <el-table-column label="状态" width="110"
              ><template #default="{ row }">{{
                状态中文(row.statusCode)
              }}</template></el-table-column
            >
          </el-table>
        </article>

        <article v-else-if="当前栏目 === 'access'" class="组织卡片">
          <el-alert
            title="首期仅支持角色级数据范围"
            type="warning"
            :closable="false"
            show-icon
            description="用户级覆盖默认关闭；业务角色、权限角色和数据范围不能相互替代。"
          />
          <div class="组织卡片标题" style="margin-top: 16px">
            <div>
              <h2>权限角色与数据范围</h2>
              <p>系统权限角色只读展示；数据范围按角色统一生效，避免个人覆盖造成越权。</p>
            </div>
            <el-button :loading="权限加载中" @click="加载权限范围(true)">刷新</el-button>
          </div>
          <p v-if="权限错误" class="组织错误">
            {{ 权限错误 }}
            <el-button text type="primary" @click="加载权限范围(true)">重新加载</el-button>
          </p>
          <el-table
            v-loading="权限加载中"
            :data="权限角色列表"
            empty-text="暂无权限角色"
            highlight-current-row
            @row-click="选择权限角色行"
          >
            <el-table-column prop="roleName" label="权限角色" min-width="150" />
            <el-table-column prop="roleCode" label="角色代码" min-width="150" />
            <el-table-column label="类型" width="100"
              ><template #default="{ row }">{{
                row.isSystem ? "系统内置" : "自定义"
              }}</template></el-table-column
            >
            <el-table-column label="账号数" width="90"
              ><template #default="{ row }">{{ row.userCount || 0 }}</template></el-table-column
            >
            <el-table-column label="权限点" width="90"
              ><template #default="{ row }">{{
                row.permissionCodes?.length || 0
              }}</template></el-table-column
            >
            <el-table-column label="状态" width="90"
              ><template #default="{ row }">{{
                状态中文(row.statusCode)
              }}</template></el-table-column
            >
          </el-table>
          <template v-if="选中权限角色">
            <h3>{{ 选中权限角色.roleName }} · 权限点</h3>
            <div v-if="选中权限角色.permissionCodes?.length" class="权限标签组">
              <el-tag
                v-for="权限代码 in 选中权限角色.permissionCodes"
                :key="权限代码"
                size="small"
                effect="plain"
                >{{ 权限名称(权限代码) }}</el-tag
              >
            </div>
            <div v-else class="组织空状态">该角色暂无单独权限点。</div>
            <h3>{{ 选中权限角色.roleName }} · 数据范围</h3>
            <el-table :data="选中角色数据范围" empty-text="该角色暂无数据范围绑定">
              <el-table-column label="业务资源" min-width="130"
                ><template #default="{ row }">{{
                  业务资源名称(row.resourceCode)
                }}</template></el-table-column
              >
              <el-table-column label="范围" min-width="130"
                ><template #default="{ row }">{{
                  数据范围类型中文(row.scopeType)
                }}</template></el-table-column
              >
              <el-table-column label="范围对象" min-width="180"
                ><template #default="{ row }">{{
                  数据范围引用名称(row)
                }}</template></el-table-column
              >
              <el-table-column label="状态" width="90"
                ><template #default="{ row }">{{
                  状态中文(row.statusCode)
                }}</template></el-table-column
              >
            </el-table>
            <p class="组织说明">
              用户级数据范围仅供核对，不在本页写入；如需调整，请维护对应角色范围。
            </p>
          </template>
        </article>

        <article v-else-if="当前栏目 === 'offboarding'" class="组织卡片">
          <el-alert
            v-if="!组织功能状态?.accountStatusCheckEnabled"
            title="账号停权防护尚未启用"
            type="error"
            :closable="false"
            show-icon
            description="当前只能预览影响；启用停用归档前必须先开启账号状态防护，回退交接执行时也必须保持该防护开启。"
          />
          <el-alert
            title="停用归档由服务端立即停权并异步交接"
            type="warning"
            :closable="false"
            show-icon
            description="账号、历史申请人和审批事实保留；业务负责人分批转移，待办按接收人的有效角色与区域动态可见。"
          />
          <div class="组织卡片标题">
            <div>
              <h2>离职交接单</h2>
              <p>展示已创建交接单及其状态，不删除历史记录。</p>
            </div>
          </div>
          <el-table :data="离职交接列表" empty-text="暂无离职交接单">
            <el-table-column prop="displayName" label="人员" min-width="160" />
            <el-table-column label="状态" min-width="140"
              ><template #default="{ row }">{{
                状态中文(row.statusCode)
              }}</template></el-table-column
            >
            <el-table-column label="生效时间" min-width="180"
              ><template #default="{ row }">{{
                格式化时间(row.effectiveAt)
              }}</template></el-table-column
            >
          </el-table>
        </article>

        <article v-else class="组织卡片">
          <section class="组织抽屉区块" style="margin-bottom: 18px">
            <div class="组织卡片标题">
              <div>
                <h2>企业微信账号映射导入</h2>
                <p>上传“姓名、账号”文件，服务端严格匹配系统姓名后预览；账号列就是企业微信账号。</p>
              </div>
              <div style="display: flex; gap: 8px; flex-wrap: wrap">
                <el-button v-if="可写" :loading="企微映射导入中" @click="触发企微映射文件选择"
                  >上传并预览</el-button
                >
                <el-button
                  v-if="企微映射预览"
                  type="primary"
                  :loading="企微映射导入中"
                  :disabled="企微映射预览.summary.blocked > 0 || !企微映射预览.summary.ready"
                  @click="确认企微映射导入"
                  >确认导入</el-button
                >
              </div>
            </div>
            <input
              ref="企微映射文件输入"
              type="file"
              accept=".xlsx,.csv"
              hidden
              @change="处理企微映射文件"
            />
            <el-alert
              title="导入边界"
              type="info"
              :closable="false"
              show-icon
              description="不会修改角色、区域、订单、泛微 OA 映射或自动拉群成员规则；文件未包含的旧企微映射不会自动停用。"
            />
            <template v-if="企微映射预览">
              <div class="同步状态" style="margin-top: 12px">
                <span
                  >文件：<b>{{ 企微映射预览.fileName }}</b></span
                >
                <span
                  >总行数：<b>{{ 企微映射预览.summary.total }}</b></span
                >
                <span
                  >待新增：<b>{{ 企微映射预览.summary.ready }}</b></span
                >
                <span
                  >已一致：<b>{{ 企微映射预览.summary.unchanged }}</b></span
                >
                <span
                  >等待账号：<b>{{ 企微映射预览.summary.waitingForUser }}</b></span
                >
                <span
                  >阻断：<b>{{ 企微映射预览.summary.blocked }}</b></span
                >
              </div>
              <el-table
                :data="企微映射预览.rows"
                max-height="360"
                size="small"
                empty-text="暂无数据行"
              >
                <el-table-column prop="rowNumber" label="源行" width="75" />
                <el-table-column prop="displayName" label="姓名" min-width="120" />
                <el-table-column prop="wecomUserId" label="企业微信账号" min-width="180" />
                <el-table-column label="结果" width="130">
                  <template #default="{ row }"
                    ><el-tag :type="企微映射状态类型(row.status)" size="small">{{
                      企微映射状态中文(row.status)
                    }}</el-tag></template
                  >
                </el-table-column>
                <el-table-column prop="message" label="说明" min-width="280" />
              </el-table>
            </template>
          </section>
          <el-alert
            title="企微组织同步仅支持只读预览"
            type="warning"
            :closable="false"
            show-icon
            description="不会自动创建账号、停用账号、离职、授予权限、发放证书、修改渠道归属或改写 CRM 负责人。"
          />
          <div v-if="!组织功能状态?.directorySyncEnabled" class="组织空状态">
            企微同步开关尚未启用，当前没有发起连接、预览或应用的入口。
          </div>
          <template v-else>
            <p v-if="同步错误提示" class="组织错误">{{ 同步错误提示 }}</p>
            <div class="同步状态">
              <span
                >模式：<b>{{ 企微同步状态?.mode || "readonly_preview" }}</b></span
              ><span>应用能力：<b>关闭</b></span
              ><span
                >差异数：<b>{{ 同步差异列表.length }}</b></span
              >
            </div>
            <h2>最近同步批次</h2>
            <el-table :data="同步批次列表" empty-text="暂无同步批次">
              <el-table-column label="状态" min-width="120"
                ><template #default="{ row }">{{
                  状态中文(row.statusCode)
                }}</template></el-table-column
              >
              <el-table-column label="类型" min-width="120"
                ><template #default="{ row }">{{
                  同步运行类型中文(row.runType)
                }}</template></el-table-column
              >
              <el-table-column label="创建时间" min-width="180"
                ><template #default="{ row }">{{
                  格式化时间(row.createdAt)
                }}</template></el-table-column
              >
              <el-table-column label="完成时间" min-width="180"
                ><template #default="{ row }">{{
                  格式化时间(row.completedAt, "处理中")
                }}</template></el-table-column
              >
            </el-table>
            <h3>待核对差异</h3>
            <el-table :data="同步差异列表" empty-text="暂无同步差异">
              <el-table-column label="对象" min-width="120"
                ><template #default="{ row }">{{
                  同步对象中文(row.objectType)
                }}</template></el-table-column
              >
              <el-table-column label="变更类型" min-width="130"
                ><template #default="{ row }">{{
                  同步变更类型中文(row.changeType)
                }}</template></el-table-column
              >
              <el-table-column label="风险级别" min-width="120"
                ><template #default="{ row }">{{
                  风险级别中文(row.riskLevel)
                }}</template></el-table-column
              >
              <el-table-column label="审批状态" min-width="130"
                ><template #default="{ row }">{{
                  审批状态中文(row.approvalStatus)
                }}</template></el-table-column
              >
              <el-table-column label="应用状态" min-width="130"
                ><template #default="{ row }">{{
                  应用状态中文(row.applyStatus)
                }}</template></el-table-column
              >
            </el-table>
          </template>
        </article>
      </template>
    </template>

    <el-dialog
      v-model="新建弹窗打开"
      :title="
        当前新建类型 === 'unit'
          ? '新建组织'
          : 当前新建类型 === 'businessRole'
            ? '新建业务角色'
            : '新建证书模板'
      "
      width="min(560px, 92vw)"
      :close-on-click-modal="false"
    >
      <el-form label-position="top" @submit.prevent="提交新建">
        <template v-if="当前新建类型 === 'unit'">
          <el-form-item label="部门名称" required
            ><el-input v-model="新建表单.unitName" autocomplete="off"
          /></el-form-item>
          <el-form-item label="上级部门"
            ><el-select v-model="新建表单.parentUnitId" clearable class="组织全宽"
              ><el-option
                v-for="组织 in 平铺组织列表"
                :key="组织.id"
                :label="组织.unitName"
                :value="组织.id" /></el-select
          ></el-form-item>
          <el-form-item label="排序"
            ><el-input-number v-model="新建表单.sortOrder" :min="0"
          /></el-form-item>
        </template>
        <template v-else-if="当前新建类型 === 'businessRole'">
          <el-form-item label="角色编码" required
            ><el-input v-model="新建表单.roleCode" autocomplete="off"
          /></el-form-item>
          <el-form-item label="角色名称" required
            ><el-input v-model="新建表单.roleName" autocomplete="off"
          /></el-form-item>
          <el-form-item label="领域" required
            ><el-select v-model="新建表单.domainCode" class="组织全宽"
              ><el-option label="内部" value="internal" /><el-option
                label="渠道"
                value="channel" /></el-select
          ></el-form-item>
          <el-form-item label="类别" required
            ><el-select v-model="新建表单.roleCategory" class="组织全宽"
              ><el-option
                v-for="类型 in [
                  'sales',
                  'pre_sales',
                  'post_sales',
                  'tech_engineer',
                  'business_assistant',
                  'manager',
                  'other',
                ]"
                :key="类型"
                :label="类型"
                :value="类型" /></el-select
          ></el-form-item>
        </template>
        <template v-else>
          <el-form-item label="模板编码" required
            ><el-input v-model="新建表单.templateCode" autocomplete="off"
          /></el-form-item>
          <el-form-item label="模板名称" required
            ><el-input v-model="新建表单.templateName" autocomplete="off"
          /></el-form-item>
          <el-form-item label="认证族" required>
            <el-select
              v-model="新建表单.certificationFamily"
              class="组织全宽"
              @change="切换新建认证族"
            >
              <el-option
                v-for="族 in 认证族选项"
                :key="族.value"
                :label="族.label"
                :value="族.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="认证等级" required>
            <el-select v-model="新建表单.certificationLevel" class="组织全宽">
              <el-option
                v-for="等级 in 新建可用等级"
                :key="等级"
                :label="等级文本(等级)"
                :value="等级"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="认证方向" required>
            <el-select v-model="新建表单.directionCode" class="组织全宽" @change="更新新建认证产品">
              <el-option
                v-for="方向 in 新建可用方向"
                :key="方向.code"
                :label="方向.name"
                :value="方向.code"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="认证产品">
            <el-input
              v-model="新建表单.certificationProductName"
              placeholder="如 UniNAC网络准入控制系统"
            />
          </el-form-item>
          <el-form-item label="产品族">
            <el-select v-model="新建表单.productFamily" class="组织全宽">
              <el-option label="EPP 端点安全" value="EPP" />
              <el-option label="BS 边界安全" value="BS" />
              <el-option label="CS 云安全" value="CS" />
              <el-option label="EMM 企业移动化" value="EMM" />
              <el-option label="国产化" value="国产化" />
              <el-option label="N 系列" value="N系列" />
              <el-option label="X 系列" value="X系列" />
            </el-select>
          </el-form-item>
          <el-form-item label="历史方向级证书">
            <el-switch v-model="新建表单.isLegacy" />
          </el-form-item>
          <el-form-item label="颁发方"
            ><el-input v-model="新建表单.issuerName" autocomplete="off"
          /></el-form-item>
          <el-form-item label="默认有效月数"
            ><el-input-number v-model="新建表单.validityMonths" :min="1"
          /></el-form-item>
          <el-form-item label="绑定产品（可选）">
            <el-select
              v-model="新建表单.products"
              multiple
              filterable
              collapse-tags
              class="组织全宽"
              placeholder="选择产品大类、功能、硬件或套餐"
            >
              <el-option
                v-for="产品 in 证书产品选项"
                :key="产品.value"
                :label="`${产品.group} · ${产品.label}`"
                :value="产品.value"
              />
            </el-select>
          </el-form-item>
        </template>
      </el-form>
      <template #footer
        ><el-button @click="新建弹窗打开 = false">取消</el-button
        ><el-button type="primary" :loading="提交中" @click="提交新建"
          >确认提交</el-button
        ></template
      >
    </el-dialog>

    <el-dialog
      v-model="证书模板编辑弹窗打开"
      title="编辑证书模板"
      width="min(520px, 92vw)"
      :close-on-click-modal="false"
    >
      <el-form label-position="top" @submit.prevent="保存证书模板">
        <el-form-item label="模板名称" required>
          <el-input v-model="证书模板编辑表单.templateName" maxlength="120" autocomplete="off" />
        </el-form-item>
        <el-form-item label="认证族" required>
          <el-select
            v-model="证书模板编辑表单.certificationFamily"
            class="组织全宽"
            @change="切换编辑认证族"
          >
            <el-option
              v-for="族 in 认证族选项"
              :key="族.value"
              :label="族.label"
              :value="族.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="认证等级" required>
          <el-select v-model="证书模板编辑表单.certificationLevel" class="组织全宽">
            <el-option
              v-for="等级 in 编辑可用等级"
              :key="等级"
              :label="等级文本(等级)"
              :value="等级"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="认证方向" required>
          <el-select
            v-model="证书模板编辑表单.directionCode"
            class="组织全宽"
            @change="更新编辑认证产品"
          >
            <el-option
              v-for="方向 in 编辑可用方向"
              :key="方向.code"
              :label="方向.name"
              :value="方向.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="认证产品">
          <el-input
            v-model="证书模板编辑表单.certificationProductName"
            placeholder="如 UniNAC网络准入控制系统"
          />
        </el-form-item>
        <el-form-item label="产品族">
          <el-select v-model="证书模板编辑表单.productFamily" class="组织全宽">
            <el-option label="EPP 端点安全" value="EPP" />
            <el-option label="BS 边界安全" value="BS" />
            <el-option label="CS 云安全" value="CS" />
            <el-option label="EMM 企业移动化" value="EMM" />
            <el-option label="国产化" value="国产化" />
            <el-option label="N 系列" value="N系列" />
            <el-option label="X 系列" value="X系列" />
          </el-select>
        </el-form-item>
        <el-form-item label="历史方向级证书">
          <el-switch v-model="证书模板编辑表单.isLegacy" />
        </el-form-item>
        <el-form-item label="颁发机构">
          <el-input v-model="证书模板编辑表单.issuerName" maxlength="120" autocomplete="off" />
        </el-form-item>
        <el-form-item label="默认有效月数">
          <el-input-number v-model="证书模板编辑表单.validityMonths" :min="1" :max="240" />
        </el-form-item>
        <el-form-item label="绑定产品（可选）">
          <el-select
            v-model="证书模板编辑表单.products"
            multiple
            filterable
            collapse-tags
            class="组织全宽"
            placeholder="选择产品大类、功能、硬件或套餐"
          >
            <el-option
              v-for="产品 in 证书产品选项"
              :key="产品.value"
              :label="`${产品.group} · ${产品.label}`"
              :value="产品.value"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="证书模板编辑弹窗打开 = false">取消</el-button>
        <el-button type="primary" :loading="提交中" @click="保存证书模板">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="部门编辑弹窗打开"
      title="编辑部门"
      width="min(560px, 92vw)"
      :close-on-click-modal="false"
    >
      <el-form label-position="top" @submit.prevent="保存部门编辑">
        <el-form-item label="部门名称" required
          ><el-input v-model="部门编辑表单.unitName" autocomplete="off"
        /></el-form-item>
        <el-form-item label="上级部门"
          ><el-select v-model="部门编辑表单.parentUnitId" clearable class="组织全宽"
            ><el-option
              v-for="组织 in 平铺组织列表.filter((项) => 项.id !== 部门编辑表单.id)"
              :key="组织.id"
              :label="组织.unitName"
              :value="组织.id" /></el-select
        ></el-form-item>
        <el-form-item label="排序"
          ><el-input-number v-model="部门编辑表单.sortOrder" :min="0"
        /></el-form-item>
      </el-form>
      <template #footer
        ><el-button @click="部门编辑弹窗打开 = false">取消</el-button
        ><el-button type="primary" :loading="提交中" @click="保存部门编辑"
          >保存部门</el-button
        ></template
      >
    </el-dialog>

    <div v-if="新建用户弹窗打开" class="modal-overlay" @click.self="新建用户弹窗打开 = false">
      <div class="modal" style="max-width: 680px">
        <div class="modal-header">
          <div class="modal-title">新建用户</div>
          <span class="modal-close" @click="新建用户弹窗打开 = false">×</span>
        </div>
        <div class="modal-body">
          <div class="form-grid" style="grid-template-columns: 1fr 1fr">
            <div class="form-item">
              <label class="form-label required">登录账号</label
              ><input
                v-model="新建用户表单.username"
                class="form-control"
                placeholder="如：zhangsan"
              />
            </div>
            <div class="form-item">
              <label class="form-label required">姓名</label
              ><input v-model="新建用户表单.name" class="form-control" placeholder="请输入姓名" />
            </div>
            <div class="form-item">
              <label class="form-label">手机号</label
              ><input
                v-model="新建用户表单.phone"
                class="form-control"
                placeholder="138-0000-0000"
              />
            </div>
            <div class="form-item">
              <label class="form-label">邮箱</label
              ><input
                v-model="新建用户表单.email"
                class="form-control"
                placeholder="name@company.com"
              />
            </div>
            <div class="form-item">
              <label class="form-label">初始密码</label
              ><input
                v-model="新建用户表单.password"
                class="form-control"
                placeholder="默认 123456"
              />
            </div>
            <div class="form-item">
              <label class="form-label">账号状态</label>
              <select v-model="新建用户表单.status" class="form-control">
                <option value="active">启用</option>
                <option value="disabled">停用</option>
              </select>
            </div>
            <div class="form-item">
              <label class="form-label">登录角色</label>
              <select v-model="新建用户表单.role" class="form-control">
                <option value="staff">员工</option>
                <option value="region_manager">区域管理员</option>
                <option value="superadmin">超级管理员</option>
              </select>
            </div>
            <template v-if="['admin', 'region_manager'].includes(新建用户表单.role)">
              <div class="form-item">
                <label class="form-label required">所属大区</label>
                <select v-model="新建用户表单.bigRegion" class="form-control">
                  <option value="">请选择大区</option>
                  <option v-for="大区 in 大区列表" :key="大区.id" :value="大区.label">
                    {{ 大区.label }}
                  </option>
                </select>
              </div>
              <div class="form-item">
                <label class="form-label required">负责区域</label>
                <select v-model="新建用户表单.region" class="form-control">
                  <option value="">请选择负责区域</option>
                  <optgroup v-for="大区 in 新建用户区域分组" :key="大区.id" :label="大区.label">
                    <option v-for="区域 in 大区.regions" :key="区域.id" :value="区域.label">
                      {{ 区域.label }}
                    </option>
                  </optgroup>
                </select>
                <div v-if="新建用户需要区域 && !新建用户全部区域.length" class="form-hint">
                  当前没有可用的有效区域，请先在组织架构中维护区域主数据。
                </div>
              </div>
            </template>
            <div class="form-item">
              <label class="form-label required">所属部门</label
              ><select v-model="新建用户表单.orgUnitId" class="form-control">
                <option v-for="组织 in 新建用户可选部门" :key="组织.id" :value="组织.id">
                  {{ " ".repeat(组织.层级 || 0) }}{{ 组织.unitName }}
                  {{ 组织.regionId ? "" : "（未绑定区域）" }}
                </option>
              </select>
            </div>
            <div class="form-item">
              <label class="form-label">岗位（可选）</label
              ><select v-model="新建用户表单.positionId" class="form-control">
                <option value="">不设置</option>
                <option v-for="岗位 in 编辑部门岗位列表" :key="岗位.id" :value="岗位.id">
                  {{ 岗位.positionName }}
                </option>
              </select>
            </div>
            <div class="form-item">
              <label class="form-label">任职类型</label>
              <select v-model="新建用户表单.isPrimary" class="form-control">
                <option :value="true">主职</option>
                <option :value="false">兼职</option>
              </select>
            </div>
            <div class="form-item">
              <label class="form-label">业务角色（可选，多选）</label>
              <select v-model="新建用户表单.businessRoleIds" class="form-control" multiple>
                <option
                  v-for="角色 in 业务角色列表.filter(
                    (r) => r.domainCode === 'internal' && r.statusCode === 'active',
                  )"
                  :key="角色.id"
                  :value="角色.id"
                >
                  {{ 角色.roleName }}
                </option>
              </select>
            </div>
            <div class="form-item">
              <label class="form-label">入职证书模板（可选）</label>
              <select v-model="新建用户表单.certificationTemplateId" class="form-control">
                <option value="">不颁发</option>
                <option
                  v-for="模板 in 证书模板列表.filter((t) => t.statusCode === 'active')"
                  :key="模板.id"
                  :value="模板.id"
                >
                  {{ 模板.templateName }}
                </option>
              </select>
            </div>
            <div class="form-item">
              <label class="form-label">证书到期日（可选）</label
              ><el-date-picker
                v-model="新建用户表单.certificateExpiresOn"
                type="date"
                value-format="YYYY-MM-DD"
                placeholder="选择证书到期日"
                style="width: 100%"
              />
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-default" @click="新建用户弹窗打开 = false">取消</button>
          <button class="btn btn-primary" :disabled="提交中" @click="提交新建用户">
            {{ 提交中 ? "提交中..." : "创建用户" }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="编辑抽屉打开 && 编辑用户" class="组织抽屉遮罩" @click.self="关闭编辑抽屉">
      <aside class="组织抽屉">
        <div class="组织抽屉头部">
          <div>
            <h3>{{ 编辑用户.name }}（{{ 编辑用户.username }}）</h3>
            <p>
              {{ 角色中文(编辑用户.role) }} · {{ 状态中文(编辑用户.status) }} · 创建于
              {{ 格式化时间(编辑用户.createdAt) }}
            </p>
          </div>
          <span class="modal-close" @click="关闭编辑抽屉">×</span>
        </div>
        <div class="组织抽屉主体">
          <section class="组织抽屉区块">
            <h4>基本信息</h4>
            <div class="form-grid" style="grid-template-columns: 1fr 1fr">
              <div class="form-item" style="grid-column: 1 / -1">
                <label class="form-label">登录用户名</label
                ><input
                  v-model="基本信息表单.username"
                  class="form-control"
                  autocomplete="username"
                />
                <p class="组织说明文字" style="margin-top: 6px; margin-bottom: 0">
                  用于账号密码登录及 IAM、UniSDP
                  单点登录匹配；修改后请同步更新对应单点账号，否则单点登录可能失败。
                </p>
              </div>
              <div class="form-item">
                <label class="form-label">姓名</label
                ><input v-model="基本信息表单.name" class="form-control" />
              </div>
              <div class="form-item">
                <label class="form-label">手机号</label
                ><input v-model="基本信息表单.phone" class="form-control" />
              </div>
              <div class="form-item">
                <label class="form-label">邮箱</label
                ><input v-model="基本信息表单.email" class="form-control" />
              </div>
              <div class="form-item">
                <label class="form-label">账号状态</label>
                <input :value="状态中文(编辑用户.status)" class="form-control" disabled />
              </div>
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px">
              <el-button size="small" type="primary" :loading="提交中" @click="保存基本信息"
                >保存基本信息</el-button
              >
              <el-button
                size="small"
                :type="编辑用户.status === 'disabled' ? 'success' : 'danger'"
                plain
                :loading="提交中"
                @click="切换账号状态"
                >{{ 编辑用户.status === "disabled" ? "启用账号" : "停用账号" }}</el-button
              >
              <el-button size="small" @click="重置密码">重置密码（123456）</el-button>
              <span class="组织说明文字"
                >离职账号请使用“停用并交接”；此处停用仅关闭登录，历史业务与审计保留。</span
              >
            </div>
          </section>
          <section class="组织抽屉区块">
            <h4>系统权限角色</h4>
            <div v-if="编辑用户权限角色.length" class="权限标签组">
              <el-tag
                v-for="角色 in 编辑用户权限角色"
                :key="角色.id"
                size="small"
                :type="角色.statusCode === 'active' ? 'success' : 'info'"
                >{{ 角色.roleName }}</el-tag
              >
            </div>
            <div v-else class="组织抽屉空">未分配系统权限角色。</div>
            <p class="组织说明文字">
              此处只读；用户级数据范围随权限角色生效，不在账号详情中单独覆盖。
            </p>
          </section>
          <section class="组织抽屉区块">
            <h4>泛微 OA 身份</h4>
            <p class="组织说明文字">
              仅已确认的泛微账号可作为订单预审的 OA
              发起人；候选身份不会自动绑定，也不能用于流程发起。
            </p>
            <div v-if="泛微OA身份?.formalIdentity" class="组织抽屉小卡">
              <div class="组织抽屉小卡主">
                <b>{{ 泛微OA身份.formalIdentity.externalUsername }}</b>
                <span>泛微账号：{{ 泛微OA身份.formalIdentity.externalSubject }}</span>
                <el-tag size="small" type="success">已确认</el-tag>
              </div>
              <div class="组织抽屉小卡次">
                <span>最近更新：{{ 格式化时间(泛微OA身份.formalIdentity.updatedAt) }}</span>
                <el-button v-if="可写" size="small" text type="danger" @click="停用当前泛微正式身份"
                  >停用映射</el-button
                >
              </div>
            </div>
            <div v-else class="组织抽屉空">未记录已确认的泛微 OA 身份。</div>
            <div v-if="泛微OA身份?.candidates.length" style="margin-top: 10px">
              <div v-for="候选 in 泛微OA身份.candidates" :key="候选.id" class="组织抽屉小卡">
                <div class="组织抽屉小卡主">
                  <b>{{ 候选.externalUsername }}</b>
                  <span>泛微账号：{{ 候选.externalSubject }}</span>
                  <el-tag size="small" :type="候选.statusCode === 'pending' ? 'warning' : 'info'">{{
                    泛微候选状态中文(候选.statusCode)
                  }}</el-tag>
                </div>
                <div class="组织抽屉小卡次">
                  <span>
                    来源：{{ 泛微候选来源中文(候选.sourceCode) }}｜核验：{{
                      候选.verifiedByName || 候选.verifiedByUsername || "未核验"
                    }}
                  </span>
                  <span v-if="候选.rejectedReason">驳回原因：{{ 候选.rejectedReason }}</span>
                </div>
              </div>
            </div>
            <div v-if="!泛微OA身份?.formalIdentity" class="组织抽屉新增行" style="margin-top: 10px">
              <input
                v-model="泛微候选表单.externalSubject"
                class="form-control"
                placeholder="泛微 OA 账号"
              />
              <input
                v-model="泛微候选表单.externalUsername"
                class="form-control"
                placeholder="泛微姓名或登录名"
              />
              <el-select v-model="泛微候选表单.sourceCode" size="small" style="width: 150px">
                <el-option label="人工录入" value="manual" />
                <el-option label="泛微用户目录" value="eteams_directory" />
              </el-select>
              <el-button
                v-if="可写"
                size="small"
                type="primary"
                plain
                :loading="提交中"
                @click="保存泛微候选"
                >{{ 待核验泛微候选 ? "更正候选" : "保存候选" }}</el-button
              >
              <el-button
                v-if="可写 && 待核验泛微候选"
                size="small"
                type="success"
                plain
                :loading="提交中"
                @click="确认当前泛微候选"
                >确认正式映射</el-button
              >
              <el-button
                v-if="可写 && 待核验泛微候选"
                size="small"
                type="danger"
                text
                :loading="提交中"
                @click="驳回当前泛微候选"
                >驳回</el-button
              >
            </div>
            <p v-if="!可写" class="组织说明文字">当前为只读观察模式，不能维护候选或确认映射。</p>
          </section>
          <section class="组织抽屉区块">
            <h4>企业微信身份</h4>
            <p class="组织说明文字">
              仅展示当前账号已维护的企业微信账号，不影响泛微 OA 发起人映射。
            </p>
            <div v-if="泛微OA身份?.wecomIdentities?.length" class="组织抽屉小卡">
              <div v-for="身份 in 泛微OA身份.wecomIdentities" :key="身份.id" class="组织抽屉小卡主">
                <b>{{ 身份.externalUsername || 编辑用户?.name || "企业微信成员" }}</b>
                <span>企业微信账号：{{ 身份.externalSubject }}</span>
                <el-tag size="small" type="success">已启用</el-tag>
              </div>
            </div>
            <div v-else class="组织抽屉空">未记录已确认的企业微信账号。</div>
          </section>
          <section class="组织抽屉区块">
            <h4>任职信息</h4>
            <div v-if="编辑用户任职.length">
              <div v-for="任职 in 编辑用户任职" :key="任职.id" class="组织抽屉小卡">
                <div class="组织抽屉小卡主">
                  <b>{{ 任职部门名(任职) }}</b>
                  <span>{{ 任职.positionName || "未设置岗位" }}</span>
                  <el-tag size="small" :type="任职.isPrimary ? 'success' : 'info'">{{
                    任职.isPrimary ? "主职" : "兼职"
                  }}</el-tag>
                </div>
                <div class="组织抽屉小卡次">
                  <span>生效：{{ 格式化时间(任职.effectiveAt) }}</span>
                  <span v-if="可写" class="组织小卡操作组">
                    <el-button size="small" text type="primary" @click="打开调整任职(任职)"
                      >调整部门/岗位</el-button
                    >
                    <el-button size="small" text type="danger" @click="结束任职(任职)"
                      >结束</el-button
                    >
                  </span>
                </div>
              </div>
            </div>
            <div v-else class="组织抽屉空">暂无任职，请为账号添加任职。</div>
            <div class="组织抽屉新增行">
              <el-select
                v-model="新任职表单.orgUnitId"
                size="small"
                placeholder="选择部门"
                filterable
                style="width: 200px"
                @change="新任职表单.positionId = ''"
              >
                <el-option
                  v-for="组织 in 平铺组织列表"
                  :key="组织.id"
                  :label="' '.repeat(组织.层级 || 0) + 组织.unitName"
                  :value="组织.id"
                />
              </el-select>
              <el-select
                v-model="新任职表单.positionId"
                size="small"
                placeholder="岗位（可选）"
                clearable
                style="width: 160px"
              >
                <el-option
                  v-for="岗位 in 当前部门岗位列表"
                  :key="岗位.id"
                  :label="岗位.positionName"
                  :value="岗位.id"
                />
              </el-select>
              <el-radio-group v-model="新任职表单.isPrimary" size="small">
                <el-radio-button :label="true">主职</el-radio-button>
                <el-radio-button :label="false">兼职</el-radio-button>
              </el-radio-group>
              <el-button size="small" type="primary" plain :loading="提交中" @click="新增任职"
                >添加任职</el-button
              >
            </div>
          </section>
          <section class="组织抽屉区块">
            <h4>业务角色</h4>
            <div v-if="编辑用户业务角色.length">
              <div v-for="角色 in 编辑用户业务角色" :key="角色.id" class="组织抽屉小卡">
                <div class="组织抽屉小卡主">
                  <b>{{ 角色.roleName }}</b>
                  <span>{{ 领域中文(角色.domainCode) }}</span>
                  <el-tag size="small" type="success">有效</el-tag>
                </div>
                <div class="组织抽屉小卡次">
                  <span>生效：{{ 格式化时间(角色.effectiveAt) }}</span>
                  <el-button v-if="可写" size="small" text type="danger" @click="结束业务角色(角色)"
                    >结束</el-button
                  >
                </div>
              </div>
            </div>
            <div v-else class="组织抽屉空">暂无业务角色。</div>
            <div class="组织抽屉新增行">
              <el-select
                v-model="新业务角色表单.businessRoleId"
                size="small"
                placeholder="选择内部业务角色"
                filterable
                style="width: 240px"
              >
                <el-option
                  v-for="角色 in 业务角色列表.filter(
                    (r) => r.domainCode === 'internal' && r.statusCode === 'active',
                  )"
                  :key="角色.id"
                  :label="角色.roleName"
                  :value="角色.id"
                />
              </el-select>
              <el-button size="small" type="primary" plain :loading="提交中" @click="指派业务角色"
                >指派</el-button
              >
            </div>
          </section>
          <section class="组织抽屉区块">
            <h4>证书</h4>
            <div v-if="编辑用户证书.length">
              <div v-for="证 in 编辑用户证书" :key="证.id" class="组织抽屉小卡">
                <div class="组织抽屉小卡主">
                  <b>{{ 证.templateName }}</b>
                  <el-tag size="small" :type="证书状态类型(证)">{{
                    状态中文(证.statusCode)
                  }}</el-tag>
                </div>
                <div class="组织抽屉小卡次">
                  <span
                    >颁发：{{ 格式化时间(证.issuedOn) }}｜到期：{{
                      格式化时间(证.expiresOn, "长期有效")
                    }}</span
                  >
                  <el-button
                    v-if="可写 && 证.statusCode === 'active'"
                    size="small"
                    text
                    type="primary"
                    @click="打开延期证书(证)"
                    >延期</el-button
                  >
                  <el-button
                    v-if="可写 && 证.statusCode === 'active'"
                    size="small"
                    text
                    type="danger"
                    @click="撤销证书(证)"
                    >撤销</el-button
                  >
                </div>
              </div>
            </div>
            <div v-else class="组织抽屉空">暂无证书。</div>
            <div class="组织抽屉新增行">
              <el-select
                v-model="新证书表单.certificationTemplateId"
                size="small"
                placeholder="选择证书模板"
                filterable
                style="width: 220px"
              >
                <el-option
                  v-for="模板 in 证书模板列表.filter((t) => t.statusCode === 'active')"
                  :key="模板.id"
                  :label="模板.templateName"
                  :value="模板.id"
                />
              </el-select>
              <el-date-picker
                v-model="新证书表单.expiresOn"
                type="date"
                value-format="YYYY-MM-DD"
                style="width: 150px"
                placeholder="到期日（可选）"
              />
              <el-button size="small" type="primary" plain :loading="提交中" @click="颁发证书"
                >颁发</el-button
              >
            </div>
          </section>
        </div>
      </aside>
    </div>

    <el-dialog v-model="调整任职弹窗打开" title="调整部门与岗位" width="520px" append-to-body>
      <el-alert
        title="调整后按新部门与负责区域即时生效"
        type="info"
        :closable="false"
        show-icon
        description="历史任职和业务记录保留；保存后请让对应账号重新进入页面核对数据范围。"
      />
      <el-form label-width="100px" style="margin-top: 16px">
        <el-form-item label="人员">
          <span>{{ 调整任职表单.displayName || "当前用户" }}</span>
        </el-form-item>
        <el-form-item label="调整后部门" required>
          <el-select
            v-model="调整任职表单.orgUnitId"
            filterable
            style="width: 100%"
            @change="调整任职表单.positionId = ''"
          >
            <el-option
              v-for="组织 in 平铺组织列表"
              :key="组织.id"
              :label="' '.repeat(组织.层级 || 0) + 组织.unitName"
              :value="组织.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="调整后岗位">
          <el-select v-model="调整任职表单.positionId" clearable style="width: 100%">
            <el-option
              v-for="岗位项 in 调整任职岗位列表"
              :key="岗位项.id"
              :label="岗位项.positionName"
              :value="岗位项.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="调整任职弹窗打开 = false">取消</el-button>
        <el-button type="primary" :loading="提交中" @click="提交调整任职">保存调整</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="延期证书弹窗打开" title="延期证书" width="460px" append-to-body>
      <el-form label-width="100px">
        <el-form-item label="证书">
          <span>{{ 延期证书表单.templateName }}</span>
        </el-form-item>
        <el-form-item label="新到期日" required>
          <el-date-picker
            v-model="延期证书表单.expiresOn"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择新的到期日"
            style="width: 100%"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="延期证书弹窗打开 = false">取消</el-button>
        <el-button type="primary" :loading="提交中" @click="提交延期证书">确认延期</el-button>
      </template>
    </el-dialog>
  </main>
</template>

<style scoped>
.组织工作区 {
  /* 与作战室画板同一口径：铺满内容区，四周保留 10px 外边距；内容超出在画板内滚动 */
  height: calc(100vh - var(--v3-board-topbar-h, 0px) - 20px);
  padding: 0;
  background: transparent;
  color: #172b4d;
  overflow-x: hidden;
  overflow-y: auto;
}
.组织返回行 {
  display: flex;
  min-height: 32px;
  align-items: center;
  margin-bottom: 4px;
}
.组织顶栏,
.组织顶栏动作,
.组织导航,
.组织卡片标题,
.证书统计,
.同步状态 {
  display: flex;
  align-items: center;
}
.组织顶栏 {
  justify-content: space-between;
  margin: 20px 0 12px;
  gap: 24px;
}
.组织顶栏 h1 {
  margin: 4px 0 0;
  font-size: 22px;
}
.组织面包屑,
.组织卡片 p,
.组织说明 {
  margin: 0;
  color: #60748c;
  font-size: 11px;
  line-height: 1.6;
}
.组织顶栏动作 {
  gap: 12px;
}
.组织导航 {
  margin: 0 0 12px;
  gap: 8px;
  overflow-x: auto;
}
.组织导航 a {
  flex: none;
  padding: 7px 12px;
  border-radius: 8px;
  color: #40536b;
  font-size: 11px;
}
.组织导航 a:hover,
.组织导航-激活 {
  background: #2f69ed;
  color: #fff !important;
}
.组织双栏 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  margin: 12px 0 0;
  gap: 16px;
}
.组织卡片,
.组织加载中 {
  margin: 12px 0 0;
  padding: 16px;
  border: 1px solid #dce7f3;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 10px 28px rgba(42, 82, 130, 0.07);
}
.组织双栏 .组织卡片 {
  margin: 0;
}
.组织卡片标题 {
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.组织卡片 h2,
.组织卡片 h3 {
  margin: 0 0 6px;
  font-size: 16px;
}
.组织卡片 h3 {
  margin-top: 28px;
}
.组织说明,
.组织错误,
.组织空状态 {
  margin-top: 16px;
}
.组织错误 {
  color: #ce4b58;
}
.组织空状态 {
  padding: 16px;
  border-radius: 10px;
  background: #f6f9fd;
  color: #60748c;
}
.证书统计,
.同步状态 {
  flex-wrap: wrap;
  gap: 20px;
  margin: 16px 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: #fff7df;
  color: #936409;
}
.同步状态 {
  background: #edf5ff;
  color: #1557d6;
}
.组织全宽 {
  width: 100%;
}
.组织导入预览 {
  margin: 8px 0 12px;
}

/* 组织架构左树右成员：按老 UI 口径补齐新 UI 遗漏的布局与卡片样式 */
.组织左右布局 {
  display: flex;
  align-items: stretch;
  gap: 16px;
  min-height: 420px;
}
.组织部门树 {
  flex: 0 0 320px;
  max-width: 320px;
  max-height: 560px;
  overflow: auto;
  padding: 12px;
  border: 1px solid #dce7f3;
  border-radius: 10px;
  background: #f7f9fc;
}
.组织部门树 .el-tree {
  background: transparent;
}
.统一组织搜索框 {
  width: 100%;
}
.统一搜索项 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}
.统一搜索项 small {
  overflow: hidden;
  max-width: 260px;
  color: #5f6f84;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.组织部门树 :deep(.el-tree-node__content) {
  height: 32px;
  margin: 1px 0;
  border-radius: 8px;
}
.组织部门树 :deep(.el-tree-node__content:hover) {
  background: #eef4fb;
}
.组织部门树 :deep(.el-tree--highlight-current .el-tree-node.is-current > .el-tree-node__content) {
  background: #e8f0fe;
  color: #1a56db;
  font-weight: 700;
}
.组织树节点 {
  display: inline-flex;
  width: 100%;
  align-items: center;
  gap: 8px;
}
.组织树计数 {
  margin-left: auto;
}
.组织成员面板 {
  display: flex;
  flex: 1;
  min-width: 0;
  max-height: 560px;
  flex-direction: column;
  padding: 14px;
  border: 1px solid #dce7f3;
  border-radius: 10px;
  background: #fff;
}
.组织成员面板标题 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid #eef4fb;
}
.组织成员面板标题 h3 {
  margin: 0;
}
.组织成员面板标题 .组织搜索框 {
  width: 220px;
  margin: 0 0 0 auto;
}
.组织部门维护条 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin: -4px 0 12px;
  padding: 9px 12px;
  border: 1px solid #dce8f5;
  border-radius: 8px;
  background: #f7faff;
  color: #5f738b;
  font-size: 12px;
}
.组织部门维护条 > div {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.组织成员网格 {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
  overflow: auto;
}
.组织成员卡片 {
  padding: 14px;
  border: 1px solid #e3ecf6;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 2px 8px rgba(36, 75, 119, 0.05);
}
.组织成员卡片:hover {
  border-color: #b8cdea;
  box-shadow: 0 6px 16px rgba(36, 75, 119, 0.1);
}
.组织成员卡片.组织成员高亮 {
  border-color: #f0a020;
  background: #fffaf0;
  box-shadow: 0 8px 22px rgba(240, 160, 32, 0.18);
}
.组织成员头部 {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.组织成员头像 {
  display: inline-flex;
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: linear-gradient(135deg, #4d8df0, #2f6fe0);
  color: #fff;
}
.组织成员身份 {
  flex: 1;
  min-width: 0;
}
.组织成员姓名 {
  color: #172b4d;
}
.组织成员账号 {
  color: #5f6f84;
}
.组织成员概要 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 12px;
  margin: 0 0 10px;
  padding-top: 10px;
  border-top: 1px dashed #e6effa;
}
.组织成员概要 div {
  display: flex;
  min-width: 0;
  gap: 6px;
}
.组织成员概要 .组织成员部门 {
  grid-column: 1 / -1;
}
.组织成员概要 dt {
  flex: 0 0 auto;
  color: #5f6f84;
}
.组织成员概要 dd {
  margin: 0;
  overflow: hidden;
  color: #172b4d;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.组织成员证书 {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px dashed #e6effa;
}
.组织无证书 {
  margin: 0;
  padding-top: 10px;
  border-top: 1px dashed #e6effa;
  color: #5f6f84;
}
.组织筛选栏 {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}
.组织筛选栏 .el-input,
.组织筛选栏 .el-select {
  width: 220px;
}
.外部身份统计 {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin: 12px 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: #f4f9ff;
  color: #40536b;
}
.外部身份统计 b {
  color: #1557d6;
}
.权限标签组 {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 4px;
}
.组织小卡操作组 {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
}
.组织抽屉遮罩 {
  position: fixed;
  inset: 0;
  /* Element Plus 的对话框与下拉浮层从 2000 起分配层级，抽屉必须低于它们 */
  z-index: 1900;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(17, 24, 39, 0.45);
}
.组织抽屉 {
  display: flex;
  width: min(880px, 94vw);
  height: min(86vh, 880px);
  flex-direction: column;
  overflow: hidden;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.18);
}
.组织抽屉头部 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid #e6effa;
  background: linear-gradient(135deg, #f7f9fc, #ffffff);
}
.组织抽屉头部 h3 {
  margin: 0;
}
.组织抽屉头部 p {
  margin: 6px 0 0;
  color: #5f6f84;
}
.组织抽屉主体 {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px 24px;
}
.组织抽屉区块 {
  margin-bottom: 14px;
  padding: 14px 16px;
  border: 1px solid #dce7f3;
  border-radius: 10px;
  background: #fff;
}
.组织抽屉区块 h4 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 12px;
}
.组织抽屉区块 h4::before {
  content: "";
  width: 4px;
  height: 14px;
  border-radius: 2px;
  background: linear-gradient(180deg, #2f69ed, #7254d8);
}
.组织抽屉小卡 {
  margin-bottom: 8px;
  padding: 10px 12px;
  border: 1px solid #e9f0f7;
  border-radius: 10px;
  background: #fafbfc;
}
.组织抽屉小卡主 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.组织抽屉小卡主 b {
  color: #172b4d;
}
.组织抽屉小卡主 span {
  color: #60748c;
}
.组织抽屉小卡次 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  color: #5f6f84;
}
.组织抽屉空 {
  margin-bottom: 10px;
  padding: 12px;
  border: 1px dashed #dce7f3;
  border-radius: 10px;
  background: #fafbfc;
  color: #5f6f84;
  text-align: center;
}
.组织抽屉新增行 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px dashed #e6effa;
}
.组织说明文字 {
  margin: 6px 0 0;
  color: #5f6f84;
}
@media (max-width: 900px) {
  .组织工作区 {
    padding: 20px;
  }
  .组织顶栏 {
    align-items: flex-start;
    flex-direction: column;
  }
  .组织双栏 {
    grid-template-columns: 1fr;
  }
  .组织左右布局 {
    flex-direction: column;
  }
  .组织部门树 {
    flex: none;
    width: 100%;
    max-width: none;
    max-height: 260px;
  }
  .组织成员面板 {
    max-height: none;
  }
}
</style>
