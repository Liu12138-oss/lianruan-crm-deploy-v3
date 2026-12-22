<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

import {
  创建证书模板,
  删除成员证书,
  延期证书,
  type 成员证书,
  撤销证书,
  更新证书模板,
  查询成员证书,
  查询证书模板,
  生成组织幂等键,
  type 证书模板,
  颁发证书,
} from "../../api/organization-client.js";
import type { 指标项 } from "../../components/war/types.js";
import WarKpis from "../../components/war/WarKpis.vue";
import WarLayout from "../../components/war/WarLayout.vue";
import WarRecordCard from "../../components/war/WarRecordCard.vue";
import { 文本, 日期文本 } from "../../shared/format/business-format.js";
import { 是超级管理员 } from "../../shared/permission/role.js";
import { useSessionStore } from "../../stores/session.js";
import {
  查询产品大类,
  查询产品套餐,
  查询产品模块,
  查询功能产品,
  查询硬件产品,
} from "../product/product-catalog-client.js";
import { 合并证书更新, 证书到期风险, 证书剩余自然日 } from "./certificate-state.js";
import CertificateEditDialog from "./CertificateEditDialog.vue";
import {
  发证状态文本,
  方向列表,
  族名称,
  等级列表,
  等级文本,
  认证族选项,
  证书体系文本,
} from "./certification-catalog.js";

const 路由器 = useRouter();
const 会话 = useSessionStore();
const 超级管理员 = computed(() => 是超级管理员(会话.user));
const 加载中 = ref(false);
const 提交中 = ref(false);
const 错误 = ref("");
const 模板列表 = ref<证书模板[]>([]);
const 证书列表 = ref<成员证书[]>([]);
const 当前标签 = ref("模板");
const 选中编号 = ref("");
const 搜索词 = ref("");
const 弹窗 = ref<"" | "模板" | "颁发">("");
const 编辑模板编号 = ref("");
const 模板信息编号 = ref("");
const 选中认证族 = ref("");
const 证书编辑可见 = ref(false);
const 编辑证书对象 = ref<成员证书 | null>(null);
const 表单 = ref({
  templateCode: "",
  templateName: "",
  certificationFamily: "after_sales",
  certificationLevel: "LCSA",
  directionCode: "1",
  productFamily: "EPP",
  certificationProductName: "",
  isLegacy: false,
  validityMonths: 24,
  products: [] as string[],
  userId: "",
  expiresOn: "",
});
const 产品选项 = ref<Array<{ value: string; label: string; group: string }>>([]);

const 标签列表 = ["模板", "持证记录", "到期风险"];

const 可用等级 = computed(() => 等级列表(表单.value.certificationFamily));
const 可用方向 = computed(() => 方向列表(表单.value.certificationFamily));

function 切换认证族(): void {
  const 等级 = 可用等级.value[0] || "";
  const 方向 = 可用方向.value[0];
  表单.value.certificationLevel = 等级;
  表单.value.directionCode = 方向?.code || "";
  表单.value.productFamily = 方向?.productFamily || "";
  表单.value.certificationProductName = 方向?.productName || "";
}

function 更新认证产品(): void {
  const 方向 = 可用方向.value.find((项) => 项.code === 表单.value.directionCode);
  表单.value.productFamily = 方向?.productFamily || 表单.value.productFamily;
  表单.value.certificationProductName = 方向?.productName || "";
}

function 表单方向名称(): string {
  return (
    可用方向.value.find((方向) => 方向.code === 表单.value.directionCode)?.name ||
    表单.value.directionCode
  );
}

function 产品输入(): Array<{ refType: string; refId: string }> {
  return 表单.value.products
    .map((值) => {
      const 位置 = 值.indexOf(":");
      return 位置 > 0 ? { refType: 值.slice(0, 位置), refId: 值.slice(位置 + 1) } : null;
    })
    .filter((项): 项 is { refType: string; refId: string } => Boolean(项));
}

function 风险文本(证书: 成员证书): string {
  const 风险 = 证书到期风险(证书);
  if (风险 !== "30 天内到期") return 风险;
  return `即将到期 ${证书剩余自然日(证书.expiresOn) ?? 0} 天`;
}

function 风险色调(证书: 成员证书): "green" | "amber" | "red" | "gray" {
  const 文本值 = 风险文本(证书);
  if (文本值 === "已过期" || 文本值 === "已撤销") return "red";
  if (文本值.startsWith("即将到期")) return "amber";
  if (文本值 === "有效") return "green";
  return "gray";
}

const 持证视图 = computed(() => {
  const 关键词 = 搜索词.value.trim().toLowerCase();
  return 证书列表.value
    .filter((证书) => {
      if (当前标签.value === "到期风险") return 风险文本(证书) !== "有效";
      return true;
    })
    .filter((证书) =>
      关键词
        ? [证书.displayName, 证书.templateName, 风险文本(证书)].some((值) =>
            String(值 || "")
              .toLowerCase()
              .includes(关键词),
          )
        : true,
    );
});

const 模板视图 = computed(() => {
  const 关键词 = 搜索词.value.trim().toLowerCase();
  return 模板列表.value.filter((模板) => {
    if (选中认证族.value && 模板.certificationFamily !== 选中认证族.value) return false;
    return 关键词
      ? [模板.templateName, 模板.templateCode, 模板.category].some((值) =>
          String(值 || "")
            .toLowerCase()
            .includes(关键词),
        )
      : true;
  });
});

const 认证族筛选项 = computed(() => [
  { value: "", label: "全部认证族", count: 模板列表.value.length },
  ...认证族选项.map((项) => ({
    value: 项.value,
    label: 项.label,
    count: 模板列表.value.filter((模板) => 模板.certificationFamily === 项.value).length,
  })),
]);

const 当前模板 = computed(
  () => 模板列表.value.find((模板) => 模板.id === 选中编号.value) || 模板视图.value[0] || null,
);
const 模板信息模板 = computed(
  () => 模板列表.value.find((模板) => 模板.id === 模板信息编号.value) || null,
);
const 当前证书 = computed(
  () => 证书列表.value.find((证书) => 证书.id === 选中编号.value) || 持证视图.value[0] || null,
);

const 认证族排序: Record<string, number> = {
  after_sales: 0,
  pre_sales: 1,
  sales: 2,
  distributor_pre_sales: 3,
  distributor_sales: 4,
  other: 5,
};
const 等级排序: Record<string, number> = {
  LCSA: 0,
  LCSP: 1,
  LCSE: 2,
  "LCS-Pre-Sales": 0,
  "LCS-Sales": 0,
  "LCS-Pre-Sales-F": 0,
  "LCS-Sales-F": 0,
};

const 模板分组 = computed(() => {
  const 分组 = new Map<string, { key: string; 标题: string; 排序: number; 模板: 证书模板[] }>();
  for (const 模板 of 模板视图.value) {
    const 族 = 模板.certificationFamily || "other";
    const 等级 = 模板.certificationLevel || "未设置等级";
    const key = `${族}|${等级}`;
    if (!分组.has(key)) {
      分组.set(key, {
        key,
        标题: `${族名称(族)} · ${等级文本(等级)}`,
        排序: (认证族排序[族] ?? 99) * 100 + (等级排序[等级] ?? 99),
        模板: [],
      });
    }
    分组.get(key)!.模板.push(模板);
  }
  return [...分组.values()]
    .sort((甲, 乙) => 甲.排序 - 乙.排序)
    .map((组) => ({
      ...组,
      模板: 组.模板.sort((甲, 乙) => {
        const 甲码 = Number(甲.directionCode || 99);
        const 乙码 = Number(乙.directionCode || 99);
        if (Number.isFinite(甲码) && Number.isFinite(乙码) && 甲码 !== 乙码) return 甲码 - 乙码;
        return 甲.templateName.localeCompare(乙.templateName, "zh-CN");
      }),
    }));
});

function 打开新建模板(): void {
  编辑模板编号.value = "";
  表单.value = {
    templateCode: "",
    templateName: "",
    certificationFamily: "after_sales",
    certificationLevel: "LCSA",
    directionCode: "1",
    productFamily: "EPP",
    certificationProductName: "",
    isLegacy: false,
    validityMonths: 24,
    products: [],
    userId: "",
    expiresOn: "",
  };
  弹窗.value = "模板";
}

function 打开编辑模板(模板: 证书模板): void {
  模板信息编号.value = "";
  编辑模板编号.value = 模板.id;
  表单.value = {
    templateCode: 模板.templateCode,
    templateName: 模板.templateName,
    certificationFamily: 模板.certificationFamily || "after_sales",
    certificationLevel: 模板.certificationLevel || "LCSA",
    directionCode: 模板.directionCode || "1",
    productFamily: 模板.productFamily || "EPP",
    certificationProductName: 模板.certificationProductName || "",
    isLegacy: Boolean(模板.isLegacy),
    validityMonths: 模板.validityMonths || 24,
    products: (模板.products || []).map((产品) => `${产品.refType}:${产品.refId}`),
    userId: "",
    expiresOn: "",
  };
  弹窗.value = "模板";
}

function 打开模板信息(模板: 证书模板): void {
  选中编号.value = 模板.id;
  模板信息编号.value = 模板.id;
}

function 关闭模板信息(): void {
  模板信息编号.value = "";
}

const 指标 = computed<指标项[]>(() => {
  const 已过期 = 证书列表.value.filter((证书) => 风险文本(证书) === "已过期").length;
  const 临近 = 证书列表.value.filter((证书) => 风险文本(证书).startsWith("即将到期")).length;
  const 已撤销 = 证书列表.value.filter((证书) => 证书.statusCode === "revoked").length;
  const 本月 = new Date();
  const 本月颁发 = 证书列表.value.filter((证书) => {
    const 时间 = new Date(证书.issuedOn);
    return (
      !Number.isNaN(时间.getTime()) &&
      时间.getFullYear() === 本月.getFullYear() &&
      时间.getMonth() === 本月.getMonth()
    );
  }).length;
  return [
    {
      label: "证书模板",
      value: String(模板列表.value.length),
      unit: "个",
      note: "可颁发的证书类型",
    },
    { label: "持证记录", value: String(证书列表.value.length), unit: "条", note: "成员证书总数" },
    { label: "本月颁发", value: String(本月颁发), unit: "条", note: "按颁证日期统计" },
    { label: "即将到期", value: String(临近), unit: "条", note: "30 天内到期" },
    { label: "已过期", value: String(已过期), unit: "条", note: "超过到期日" },
    { label: "已撤销", value: String(已撤销), unit: "条", note: "保留历史记录" },
  ];
});

onMounted(() => void 加载());

async function 加载() {
  加载中.value = true;
  错误.value = "";
  try {
    const [模板结果, 证书结果] = await Promise.all([查询证书模板(), 查询成员证书()]);
    模板列表.value = 模板结果.items;
    证书列表.value = 证书结果.items;
    try {
      const [大类, 模块, 功能, 硬件, 套餐] = await Promise.all([
        查询产品大类(),
        查询产品模块(),
        查询功能产品(),
        查询硬件产品(),
        查询产品套餐(),
      ]);
      产品选项.value = [
        ...大类.map((项) => ({ value: `category:${项.id}`, label: 项.name, group: "产品大类" })),
        ...模块.map((项) => ({ value: `module:${项.id}`, label: 项.name, group: "产品模块" })),
        ...功能.map((项) => ({ value: `feature:${项.id}`, label: 项.name, group: "产品功能" })),
        ...硬件.map((项) => ({ value: `hardware:${项.id}`, label: 项.name, group: "硬件产品" })),
        ...套餐.map((项) => ({ value: `package:${项.id}`, label: 项.name, group: "产品套餐" })),
      ];
    } catch {
      产品选项.value = [];
    }
    const 可选项 = 当前标签.value === "模板" ? 模板列表.value : 证书列表.value;
    const 原选中仍存在 = 可选项.some((项) => 项.id === 选中编号.value);
    选中编号.value = 原选中仍存在 ? 选中编号.value : 可选项[0]?.id || "";
  } catch (异常) {
    错误.value = 异常 instanceof Error ? 异常.message : "证书数据加载失败。";
  } finally {
    加载中.value = false;
  }
}

async function 保存模板() {
  if (提交中.value) return;
  const 内容 = {
    templateCode: 表单.value.templateCode,
    templateName: 表单.value.templateName,
    category:
      表单.value.certificationFamily === "after_sales"
        ? "post_sales"
        : 表单.value.certificationFamily === "pre_sales"
          ? "pre_sales"
          : "other",
    certificationFamily: 表单.value.certificationFamily,
    certificationLevel: 表单.value.certificationLevel,
    directionCode: 表单.value.directionCode,
    directionName: 表单方向名称(),
    productFamily: 表单.value.productFamily,
    certificationProductName: 表单.value.certificationProductName,
    isLegacy: 表单.value.isLegacy,
    validityMonths: 表单.value.validityMonths || 24,
    products: 产品输入(),
  };
  提交中.value = true;
  try {
    if (编辑模板编号.value) {
      const 原模板 = 模板列表.value.find((模板) => 模板.id === 编辑模板编号.value);
      await 更新证书模板(编辑模板编号.value, 内容, {
        rowVersion: 原模板?.rowVersion || 0,
        幂等键: 生成组织幂等键(),
      });
      ElMessage.success("证书模板已更新");
    } else {
      await 创建证书模板(内容);
      ElMessage.success("证书模板已创建");
    }
    弹窗.value = "";
    编辑模板编号.value = "";
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "保存模板失败。");
  } finally {
    提交中.value = false;
  }
}

async function 颁发() {
  if (提交中.value) return;
  提交中.value = true;
  try {
    await 颁发证书(表单.value.userId, {
      certificationTemplateId: 当前模板.value?.id,
      ...(表单.value.expiresOn ? { expiresOn: 表单.value.expiresOn } : {}),
    });
    ElMessage.success("证书已颁发");
    弹窗.value = "";
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "颁发证书失败。");
  } finally {
    提交中.value = false;
  }
}

function 提示授予入口(): void {
  ElMessage.info("请到渠道成员维护页面为技术人员授予证书，证书中心负责模板、台账和到期管理。");
}

async function 延期() {
  if (!当前证书.value) return;
  if (当前证书.value.statusCode !== "active") {
    ElMessage.warning("只有有效证书可以延期。");
    return;
  }
  const 目标 = window.prompt("请输入新的到期日（YYYY-MM-DD）", 当前证书.value.expiresOn || "");
  if (!目标) return;
  try {
    const 更新 = await 延期证书(
      当前证书.value.id,
      { expiresOn: 目标, rowVersion: 当前证书.value.rowVersion },
      { rowVersion: 当前证书.value.rowVersion, 幂等键: `cert-extend-${Date.now()}` },
    );
    应用证书更新(更新);
    ElMessage.success("证书已延期");
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "延期失败。");
  }
}

async function 撤销() {
  if (!当前证书.value) return;
  if (当前证书.value.statusCode !== "active") {
    ElMessage.warning("只有有效证书可以撤销。");
    return;
  }
  if (!window.confirm(`确认撤销「${当前证书.value.templateName}」证书？`)) return;
  try {
    const 更新 = await 撤销证书(
      当前证书.value.id,
      { reason: "页面撤销", rowVersion: 当前证书.value.rowVersion },
      { rowVersion: 当前证书.value.rowVersion, 幂等键: `cert-revoke-${Date.now()}` },
    );
    应用证书更新(更新);
    ElMessage.success("证书已撤销");
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "撤销失败。");
  }
}

function 打开编辑证书(证书: 成员证书): void {
  编辑证书对象.value = 证书;
  证书编辑可见.value = true;
}

async function 删除证书(证书: 成员证书): Promise<void> {
  if (!超级管理员.value) return;
  const 原因 = window.prompt(
    `确认删除「${证书.templateName}」证书，请填写删除原因`,
    "删除错误证书记录",
  );
  if (!原因) return;
  if (!window.confirm("删除后不可恢复，确认删除该证书记录？")) return;
  try {
    await 删除成员证书(
      证书.id,
      { reason: 原因, rowVersion: 证书.rowVersion },
      { 幂等键: `cert-delete-${Date.now()}` },
    );
    ElMessage.success("证书已删除");
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "删除证书失败。");
  }
}

function 应用证书更新(更新: 成员证书): void {
  证书列表.value = 合并证书更新(证书列表.value, 更新);
  选中编号.value = 更新.id;
}

async function 切换标签(标签: string) {
  当前标签.value = 标签;
  模板信息编号.value = "";
  选中编号.value = 标签 === "模板" ? 模板列表.value[0]?.id || "" : 证书列表.value[0]?.id || "";
}

function 选择认证族(认证族: string): void {
  选中认证族.value = 认证族;
  选中编号.value = 模板视图.value[0]?.id || "";
}
</script>

<template>
  <div class="vui war-artboard 证书页">
    <div class="证书返回行">
      <button class="返回按钮" type="button" @click="路由器.push('/admin/organization')">
        ← 返回管理配置
      </button>
    </div>
    <WarKpis :items="指标" :加载中="加载中" />

    <WarLayout
      v-model="搜索词"
      :list-title="
        当前标签 === '模板' ? '认证族筛选' : 当前标签 === '持证记录' ? '持证记录' : '到期风险'
      "
      :list-count="当前标签 === '模板' ? '' : String(持证视图.length)"
      search-placeholder="搜索证书名称、人员或风险状态"
      :tabs="标签列表"
      :active-tab="当前标签"
      @切换标签="切换标签"
    >
      <template #list>
        <div v-if="加载中" class="war-empty">正在加载证书数据…</div>
        <div v-else-if="错误" class="war-empty">{{ 错误 }}</div>

        <div v-if="当前标签 === '模板'" class="认证族筛选列表">
          <button
            v-for="项 in 认证族筛选项"
            :key="项.value"
            type="button"
            class="认证族筛选项"
            :class="{ 激活: 选中认证族 === 项.value }"
            @click="选择认证族(项.value)"
          >
            <span>{{ 项.label }}</span>
            <b>{{ 项.count }}</b>
          </button>
        </div>

        <template v-else>
          <WarRecordCard
            v-for="证书 in 持证视图"
            :key="证书.id"
            :title="文本(证书.displayName, '未命名成员')"
            :meta="`${证书体系文本(证书)} · 颁发 ${日期文本(证书.issuedOn)}`"
            :badge="风险文本(证书)"
            :tone="风险色调(证书)"
            :owner="`到期：${日期文本(证书.expiresOn)}`"
            :active="当前证书?.id === 证书.id"
            @选择="选中编号 = 证书.id"
          />
        </template>

        <div
          v-if="!加载中 && !错误 && !(当前标签 === '模板' ? 模板视图.length : 持证视图.length)"
          class="war-empty"
        >
          当前条件下没有记录。
        </div>
      </template>

      <template #center>
        <template v-if="当前标签 === '模板'">
          <div class="war-center-head">
            <div class="deal-title">
              <strong>证书模板</strong>
              <span>共 {{ 模板视图.length }} 个模板 · 点击任意一行直接编辑</span>
            </div>
            <div class="center-actions">
              <button v-if="超级管理员" type="button" class="button" @click="打开新建模板">
                新建模板
              </button>
              <button type="button" class="button primary" @click="提示授予入口">
                授予证书入口
              </button>
            </div>
          </div>
          <div class="证书清单">
            <section v-for="组 in 模板分组" :key="组.key" class="证书清单组">
              <div class="证书清单组标题">
                <strong>{{ 组.标题 }}</strong>
                <span>{{ 组.模板.length }} 个</span>
              </div>
              <button
                v-for="模板 in 组.模板"
                :key="模板.id"
                type="button"
                class="证书清单行"
                :class="{ 激活: 选中编号 === 模板.id }"
                @click="打开模板信息(模板)"
              >
                <strong>{{ 模板.templateName }}</strong>
                <span
                  >{{ 族名称(模板.certificationFamily) }} ·
                  {{ 等级文本(模板.certificationLevel) }}</span
                >
                <span>{{ 模板.certificationProductName || "未填写认证产品" }}</span>
                <em>{{ 模板.statusCode === "disabled" ? "停用" : "启用" }}</em>
                <b>编辑</b>
              </button>
            </section>
            <div v-if="!模板视图.length" class="war-empty">当前条件下没有证书模板。</div>
          </div>
        </template>

        <template v-else-if="当前证书">
          <div class="war-center-head">
            <div class="deal-title">
              <strong>{{ 文本(当前证书.displayName, "未命名成员") }}</strong>
              <span>
                {{ 当前证书.templateName }} · 颁发 {{ 日期文本(当前证书.issuedOn) }} · 到期
                {{ 日期文本(当前证书.expiresOn) }}
              </span>
            </div>
            <div class="center-actions">
              <button
                v-if="当前证书.statusCode !== 'revoked'"
                type="button"
                class="button"
                @click="打开编辑证书(当前证书)"
              >
                编辑证书
              </button>
              <template v-if="当前证书.statusCode === 'active'">
                <button type="button" class="button" @click="延期">延期</button>
                <button type="button" class="button" @click="撤销">撤销</button>
              </template>
              <button
                v-if="超级管理员"
                type="button"
                class="button 危险"
                @click="删除证书(当前证书)"
              >
                删除证书
              </button>
            </div>
          </div>
          <div class="extended-center-grid">
            <section class="panel">
              <header class="panel-head">
                <div>
                  <h2>持证信息</h2>
                  <p>成员证书与风险状态</p>
                </div>
              </header>
              <div class="panel-body">
                <div class="info-grid">
                  <div class="info-item">
                    <span>持证人</span><strong>{{ 文本(当前证书.displayName, "—") }}</strong>
                  </div>
                  <div class="info-item">
                    <span>证书名称</span><strong>{{ 当前证书.templateName }}</strong>
                  </div>
                  <div class="info-item">
                    <span>证书体系</span><strong>{{ 证书体系文本(当前证书) }}</strong>
                  </div>
                  <div class="info-item">
                    <span>发证状态</span
                    ><strong>{{ 发证状态文本(当前证书.issueStatusCode) }}</strong>
                  </div>
                  <div class="info-item">
                    <span>考试成绩</span>
                    <strong
                      >笔试 {{ 当前证书.examWrittenScore ?? "—" }} / 面试
                      {{ 当前证书.examInterviewScore ?? "—" }}</strong
                    >
                  </div>
                  <div class="info-item">
                    <span>发证批次</span><strong>{{ 当前证书.issueBatch || "—" }}</strong>
                  </div>
                  <div class="info-item">
                    <span>认证区域</span><strong>{{ 当前证书.certificationRegion || "—" }}</strong>
                  </div>
                  <div class="info-item">
                    <span>关联产品</span>
                    <strong>{{
                      (当前证书.products || []).map((产品) => 产品.name).join("、") || "未绑定产品"
                    }}</strong>
                  </div>
                  <div class="info-item">
                    <span>颁发日期</span><strong>{{ 日期文本(当前证书.issuedOn) }}</strong>
                  </div>
                  <div class="info-item">
                    <span>到期日期</span><strong>{{ 日期文本(当前证书.expiresOn) }}</strong>
                  </div>
                  <div class="info-item">
                    <span>风险状态</span><strong>{{ 风险文本(当前证书) }}</strong>
                  </div>
                  <div class="info-item">
                    <span>证书状态</span>
                    <strong>{{ 当前证书.statusCode === "revoked" ? "已撤销" : "有效" }}</strong>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </template>
        <div v-else class="war-empty">请选择左侧记录查看详情。</div>
      </template>

      <template #right>
        <article class="right-card highlight">
          <div class="right-card-title"><strong>实时快照</strong><span>证书与风险</span></div>
          <div class="info-grid">
            <div class="info-item">
              <span>证书模板</span><strong>{{ 模板列表.length }} 个</strong>
            </div>
            <div class="info-item">
              <span>持证记录</span><strong>{{ 证书列表.length }} 条</strong>
            </div>
            <div class="info-item">
              <span>即将到期</span>
              <strong
                >{{
                  证书列表.filter((证书) => 风险文本(证书).startsWith("即将到期")).length
                }}
                条</strong
              >
            </div>
            <div class="info-item">
              <span>已过期</span>
              <strong
                >{{ 证书列表.filter((证书) => 风险文本(证书) === "已过期").length }} 条</strong
              >
            </div>
          </div>
        </article>
        <article class="right-card">
          <div class="right-card-title"><strong>风险口径</strong><span>说明</span></div>
          <p class="war-note">
            30 天内到期标记为「即将到期」并进入到期风险列表；过期与撤销记录保留历史，不会删除。
          </p>
        </article>
      </template>
    </WarLayout>

    <div
      v-if="模板信息模板"
      class="证书弹窗 模板信息弹窗"
      role="dialog"
      aria-modal="true"
      aria-label="模板信息"
    >
      <header>
        <h2>模板信息</h2>
        <button type="button" class="弹窗关闭" aria-label="关闭" @click="关闭模板信息">×</button>
      </header>
      <div class="模板信息主体">
        <div class="info-grid">
          <div class="info-item">
            <span>模板名称</span><strong>{{ 模板信息模板.templateName }}</strong>
          </div>
          <div class="info-item">
            <span>模板编号</span><strong>{{ 模板信息模板.templateCode }}</strong>
          </div>
          <div class="info-item">
            <span>认证族</span><strong>{{ 族名称(模板信息模板.certificationFamily) }}</strong>
          </div>
          <div class="info-item">
            <span>认证等级</span><strong>{{ 等级文本(模板信息模板.certificationLevel) }}</strong>
          </div>
          <div class="info-item">
            <span>认证方向</span><strong>{{ 模板信息模板.directionName || "—" }}</strong>
          </div>
          <div class="info-item">
            <span>默认有效期</span><strong>{{ 模板信息模板.validityMonths || 24 }} 个月</strong>
          </div>
          <div class="info-item 全宽">
            <span>产品族与认证产品</span>
            <strong>产品族：{{ 模板信息模板.productFamily || "—" }}</strong>
            <strong>认证产品：{{ 模板信息模板.certificationProductName || "—" }}</strong>
          </div>
          <div class="info-item">
            <span>状态</span
            ><strong>{{ 模板信息模板.statusCode === "disabled" ? "停用" : "启用" }}</strong>
          </div>
        </div>
      </div>
      <footer>
        <button type="button" class="button" @click="关闭模板信息">关闭</button>
        <button
          v-if="超级管理员"
          type="button"
          class="button primary"
          @click="打开编辑模板(模板信息模板)"
        >
          编辑模板
        </button>
      </footer>
    </div>

    <div v-if="弹窗" class="证书弹窗" :class="弹窗 === '模板' ? '模板弹窗' : '颁发弹窗'">
      <header>
        <h2>
          {{ 弹窗 === "模板" ? (编辑模板编号 ? "编辑证书模板" : "新建证书模板") : "颁发证书" }}
        </h2>
        <button type="button" class="弹窗关闭" aria-label="关闭" @click="弹窗 = ''">×</button>
      </header>
      <div class="弹窗内容">
        <template v-if="弹窗 === '模板'">
          <label
            >模板编号<input
              v-model="表单.templateCode"
              :disabled="Boolean(编辑模板编号)"
              placeholder="如 CERT-TECH-01"
          /></label>
          <label
            >模板名称<input v-model="表单.templateName" placeholder="如 终端安全产品认证"
          /></label>
          <label
            >认证族
            <select v-model="表单.certificationFamily" @change="切换认证族">
              <option value="after_sales">售后</option>
              <option value="pre_sales">售前</option>
              <option value="sales">销售</option>
              <option value="distributor_pre_sales">分销商售前</option>
              <option value="distributor_sales">分销商销售</option>
            </select>
          </label>
          <label
            >认证等级
            <select v-model="表单.certificationLevel">
              <option v-for="等级 in 可用等级" :key="等级" :value="等级">
                {{ 等级文本(等级) }}
              </option>
            </select>
          </label>
          <label
            >产品族
            <select v-model="表单.productFamily">
              <option value="EPP">EPP 端点安全</option>
              <option value="BS">BS 边界安全</option>
              <option value="CS">CS 云安全</option>
              <option value="EMM">EMM 企业移动化</option>
              <option value="国产化">国产化</option>
              <option value="N系列">N 系列</option>
              <option value="X系列">X 系列</option>
            </select>
          </label>
          <label
            >认证方向
            <select v-model="表单.directionCode" @change="更新认证产品">
              <option v-for="方向 in 可用方向" :key="方向.code" :value="方向.code">
                {{ 方向.name }}
              </option>
            </select>
          </label>
          <label
            >认证产品
            <input
              v-model="表单.certificationProductName"
              placeholder="如 UniNAC网络准入控制系统"
            />
          </label>
          <label
            >默认有效期（月）
            <input v-model.number="表单.validityMonths" type="number" min="1" max="240" />
          </label>
          <label class="全宽 复选行">
            <span>历史方向级证书</span>
            <input v-model="表单.isLegacy" class="复选输入" type="checkbox" />
          </label>
          <label class="全宽"
            >绑定产品（可选）
            <select v-model="表单.products" class="证书绑定产品" multiple size="10">
              <option v-for="产品 in 产品选项" :key="产品.value" :value="产品.value">
                {{ 产品.group }} · {{ 产品.label }}
              </option>
            </select>
          </label>
        </template>
        <template v-else>
          <label>成员标识<input v-model="表单.userId" placeholder="成员 UUID" /></label>
          <label>到期日期<input v-model="表单.expiresOn" placeholder="YYYY-MM-DD" /></label>
        </template>
      </div>
      <footer>
        <button type="button" class="button" @click="弹窗 = ''">取消</button>
        <button
          type="button"
          class="button primary"
          :disabled="提交中"
          @click="弹窗 === '模板' ? 保存模板() : 颁发()"
        >
          提交
        </button>
      </footer>
    </div>

    <CertificateEditDialog
      v-model:可见="证书编辑可见"
      :证书="编辑证书对象"
      :模板列表="模板列表"
      @已保存="加载"
    />
  </div>
</template>

<style scoped>
.证书页 {
  position: relative;
  grid-template-rows: 30px 96px minmax(0, 1fr) !important;
  gap: 11px !important;
  padding-top: 0 !important;
}

.button.危险 {
  color: #d64545;
  border-color: #f0c7c7;
  background: #fff;
}

.证书返回行 {
  display: flex;
  align-items: flex-start;
  padding: 0 42px;
}

.证书返回行 .返回按钮 {
  margin: 0;
  transform: translateY(-6px);
}

.证书弹窗 {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 30;
  width: 420px;
  transform: translate(-50%, -50%);
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 24px 60px rgba(23, 52, 94, 0.18);
}

.证书弹窗.模板弹窗 {
  width: min(920px, 96vw);
}

.证书弹窗.模板信息弹窗 {
  z-index: 31;
  width: min(720px, 94vw);
}

.模板信息主体 {
  padding: 16px;
}

.模板信息主体 .info-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.模板信息主体 .info-item strong {
  overflow-wrap: anywhere;
}

.证书弹窗.模板弹窗 .弹窗内容 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  max-height: calc(100vh - 180px);
  overflow-y: auto;
}

.证书弹窗.模板弹窗 .弹窗内容 .全宽 {
  grid-column: 1 / -1;
}

.证书绑定产品 {
  min-height: 220px;
}

.认证族筛选列表 {
  display: grid;
  gap: 5px;
  padding-top: 3px;
}

.认证族筛选项 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 11px;
  border: 0;
  border-radius: 8px;
  color: #4b6075;
  background: transparent;
  cursor: pointer;
  font: inherit;
  text-align: left;
  transition:
    color 0.16s ease,
    background 0.16s ease;
}

.认证族筛选项:hover {
  color: #2459bc;
  background: #f1f6fc;
}

.认证族筛选项.激活 {
  color: #1f5bd5;
  background: #eaf2ff;
  font-weight: 600;
}

.认证族筛选项 b {
  min-width: 24px;
  padding: 1px 6px;
  border-radius: 999px;
  color: #7b8b9d;
  background: #edf2f7;
  font-size: 10px;
  font-weight: 500;
  text-align: center;
}

.认证族筛选项.激活 b {
  color: #ffffff;
  background: #2f69ed;
}

.证书清单 {
  display: grid;
  gap: 16px;
  padding-bottom: 16px;
}

.证书清单组 {
  display: grid;
}

.证书清单组标题 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px 7px;
  border-bottom: 1px solid #dfe9f3;
}

.证书清单组标题 strong {
  color: #344b63;
  font-size: 12px;
}

.证书清单组标题 span {
  color: #8a9aab;
  font-size: 11px;
}

.证书清单行 {
  display: grid;
  grid-template-columns: minmax(210px, 1.2fr) 120px minmax(220px, 1.7fr) 54px 46px;
  gap: 14px;
  align-items: center;
  width: 100%;
  padding: 12px 8px;
  border: 0;
  border-bottom: 1px solid #edf2f7;
  color: #22384f;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background 0.16s ease;
}

.证书清单行:hover,
.证书清单行.激活 {
  background: #f3f7fc;
}

.证书清单行 > strong {
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.证书清单行 > span {
  overflow: hidden;
  color: #718198;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.证书清单行 > em {
  width: max-content;
  padding: 2px 8px;
  border-radius: 999px;
  color: #177245;
  background: #e8f7ef;
  font-size: 10px;
  font-style: normal;
}

.证书清单行 > b {
  color: #2f69ed;
  font-size: 11px;
  font-weight: 600;
  text-align: right;
}

.弹窗内容 label.复选行 {
  display: flex;
  align-items: center;
  gap: 10px;
}

.弹窗内容 label.复选行 input.复选输入 {
  width: 16px;
  height: 16px;
  min-height: 16px;
  padding: 0;
}

.info-grid .全宽 {
  grid-column: 1 / -1;
}

.产品层级 {
  display: grid;
  gap: 5px;
  margin-top: 4px;
}

.产品层级 .层级根 {
  color: #22384f;
  font-weight: 700;
}

.产品层级 .层级子 {
  display: flex;
  gap: 8px;
  padding-left: 16px;
  color: #52606d;
}

.产品层级 .层级子::before {
  content: "└";
  color: #9fb3c8;
}

.产品层级 .层级子 span {
  min-width: 72px;
  color: #7b8794;
}

.证书弹窗 header,
.证书弹窗 footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line-soft);
}

.证书弹窗 footer {
  border-top: 1px solid var(--line-soft);
  border-bottom: 0;
  justify-content: flex-end;
}

.证书弹窗 h2 {
  margin: 0;
  font-size: 16px;
}

.证书弹窗 header .弹窗关闭 {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #64748b;
  background: #eef3f8;
  cursor: pointer;
  font-size: 20px;
  line-height: 1;
  transition:
    color 0.16s ease,
    background 0.16s ease;
}

.证书弹窗 header .弹窗关闭:hover {
  color: #1f5bd5;
  background: #e3edf9;
}

.弹窗内容 {
  display: grid;
  gap: 10px;
  padding: 16px;
}

.弹窗内容 label {
  display: grid;
  gap: 4px;
  color: var(--text-3);
  font-size: 11px;
}

.弹窗内容 input {
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-size: 11px;
}

.war-empty {
  display: grid;
  place-items: center;
  min-height: 100px;
  padding: 18px;
  color: var(--text-3);
  font-size: 11px;
}

.war-note {
  margin: 8px 0 0;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.6;
}
</style>
