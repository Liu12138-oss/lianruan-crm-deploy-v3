<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onMounted, reactive, ref, watch } from "vue";

import {
  查询成员证书,
  执行证书导入,
  执行认证体系表导入,
  预览认证体系表,
  预览证书导入,
  type 认证体系预览,
  type 成员证书,
  type 证书导入解析行,
  type 证书模板,
} from "../../api/organization-client.js";
import { 证书到期风险, 证书剩余自然日 } from "./certificate-state.js";
import { 日期文本 } from "../../shared/format/business-format.js";
import {
  发证状态文本,
  等级列表,
  等级文本,
  认证族选项,
  族名称,
} from "./certification-catalog.js";

const 加载中 = ref(false);
const 导出中 = ref(false);
const 导入中 = ref(false);
const 体系导入中 = ref(false);
const 错误 = ref("");
const 证书列表 = ref<成员证书[]>([]);
const 筛选 = reactive({
  检索范围: "all" as "all" | "certificate" | "product",
  family: "",
  level: "",
  regionId: "",
  issueStatus: "",
  状态: "",
  keyword: "",
});
const 当前页 = ref(1);
const 每页条数 = ref(20);
const 导入预览 = ref<{ total: number; valid: number; invalid: number; rows: 证书导入解析行[] } | null>(null);
const 导入行 = ref<Record<string, unknown>[]>([]);
const 体系预览 = ref<认证体系预览 | null>(null);
const 体系文件 = ref<File | null>(null);
const 新建账号结果 = ref<
  Array<{ displayName: string; username: string; partnerName: string; initialPassword: string }>
>([]);

const 等级选项 = computed(() => (筛选.family ? 等级列表(筛选.family) : []));

function 产品文本(证书: 成员证书): string {
  const 认证产品 = String(证书.certificationProductName || "").trim();
  if (认证产品) return 认证产品;
  return (证书.products || []).map((产品) => 产品.name).join("、") || "—";
}

function 证书角色文本(证书: 成员证书): string {
  const 族 = String(证书.certificationFamily || "");
  if (族 === "after_sales") return "技术";
  if (["pre_sales", "sales", "distributor_pre_sales", "distributor_sales"].includes(族)) {
    return "销售";
  }
  return 证书.businessRoleName || "—";
}

function 规范检索文本(值: unknown): string {
  return String(值 || "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function 证书检索文本(证书: 成员证书): string {
  return [
    证书.templateName,
    证书.certificationLevel,
    证书.directionCode,
    证书.directionName,
    证书.certificateNo,
    证书.displayName,
    证书.username,
    证书.partnerName,
    `${证书.certificationLevel || ""}${证书.directionName || ""}认证`,
    `${证书.certificationLevel || ""} ${证书.directionName || ""} 认证`,
    `${证书.directionName || ""}认证`,
  ].join(" ");
}

function 产品检索文本(证书: 成员证书): string {
  return [证书.certificationProductName, ...(证书.products || []).map((产品) => 产品.name)]
    .filter(Boolean)
    .join(" ");
}

function 状态文本(证书: 成员证书): string {
  const 风险 = 证书到期风险(证书);
  if (风险 === "已撤销") return "已撤销";
  if (风险 === "已过期") return "已过期";
  if (风险 === "30 天内到期") return "即将到期";
  if (风险 === "有效") return "有效";
  return 风险;
}

function 状态类(证书: 成员证书): string {
  const 风险 = 证书到期风险(证书);
  if (风险 === "已过期") return "状态-过期";
  if (风险 === "已撤销") return "状态-撤销";
  if (风险 === "30 天内到期") return "状态-临近";
  if (风险 === "有效") return "状态-有效";
  return "状态-其他";
}

const 过滤后列表 = computed(() => {
  const 关键词 = 筛选.keyword.trim().toLowerCase();
  const 规范关键词 = 规范检索文本(筛选.keyword);
  return 证书列表.value.filter((证书) => {
    if (筛选.family && 证书.certificationFamily !== 筛选.family) return false;
    if (筛选.level && 证书.certificationLevel !== 筛选.level) return false;
    if (筛选.issueStatus && 证书.issueStatusCode !== 筛选.issueStatus) return false;
    if (筛选.状态 && 状态文本(证书) !== 筛选.状态) return false;
    if (筛选.regionId && !String(证书.regionName || "").includes(筛选.regionId)) return false;
    if (!关键词) return true;
    const 证书文本 = 规范检索文本(证书检索文本(证书));
    const 产品文本值 = 规范检索文本(产品检索文本(证书));
    if (筛选.检索范围 === "certificate") return 证书文本.includes(规范关键词);
    if (筛选.检索范围 === "product") return 产品文本值.includes(规范关键词);
    return 证书文本.includes(规范关键词) || 产品文本值.includes(规范关键词);
  });
});

const 状态排序: Record<string, number> = {
  有效: 0,
  即将到期: 1,
  已过期: 2,
  已撤销: 3,
  无到期日: 4,
  日期异常: 5,
};

const 排序后列表 = computed(() =>
  [...过滤后列表.value].sort((甲, 乙) => {
    const 甲序 = 状态排序[状态文本(甲)] ?? 9;
    const 乙序 = 状态排序[状态文本(乙)] ?? 9;
    if (甲序 !== 乙序) return 甲序 - 乙序;
    return String(甲.expiresOn || "9999-12-31").localeCompare(
      String(乙.expiresOn || "9999-12-31"),
    );
  }),
);

const 总条数 = computed(() => 排序后列表.value.length);
const 总页数 = computed(() => Math.max(1, Math.ceil(总条数.value / 每页条数.value)));
const 分页列表 = computed(() => {
  const 起始 = (当前页.value - 1) * 每页条数.value;
  return 排序后列表.value.slice(起始, 起始 + 每页条数.value);
});
const 页码列表 = computed(() => {
  const 总数 = 总页数.value;
  const 当前 = 当前页.value;
  const 起点 = Math.max(1, Math.min(当前 - 3, 总数 - 6));
  return Array.from({ length: Math.min(7, 总数) }, (_, 索引) => 起点 + 索引).filter(
    (页) => 页 >= 1 && 页 <= 总数,
  );
});

watch(
  [
    () => 筛选.检索范围,
    () => 筛选.family,
    () => 筛选.level,
    () => 筛选.regionId,
    () => 筛选.issueStatus,
    () => 筛选.状态,
    () => 筛选.keyword,
    () => 每页条数.value,
  ],
  () => {
    当前页.value = 1;
  },
);
watch(总页数, (值) => {
  if (当前页.value > 值) 当前页.value = 值;
});

const 区域选项 = computed(() =>
  [...new Set(证书列表.value.map((证书) => 证书.regionName).filter(Boolean))].sort(),
);

const 指标 = computed(() => {
  const 列表 = 过滤后列表.value;
  const 有效 = 列表.filter((证书) => 证书到期风险(证书) === "有效" || 证书到期风险(证书) === "30 天内到期").length;
  const LCSA = 列表.filter((证书) => 证书.certificationLevel === "LCSA" && 证书.statusCode === "active").length;
  const LCSP = 列表.filter((证书) => 证书.certificationLevel === "LCSP" && 证书.statusCode === "active").length;
  const LCSE = 列表.filter((证书) => 证书.certificationLevel === "LCSE" && 证书.statusCode === "active").length;
  const 待发证 = 列表.filter((证书) => 证书.issueStatusCode === "pending_issue").length;
  const 临近 = 列表.filter((证书) => 证书到期风险(证书) === "30 天内到期").length;
  return { 有效, LCSA, LCSP, LCSE, 待发证, 临近 };
});

onMounted(() => void 加载());

async function 加载(): Promise<void> {
  加载中.value = true;
  错误.value = "";
  try {
    const 证书结果 = await 查询成员证书();
    证书列表.value = 证书结果.items;
  } catch (异常) {
    错误.value = 异常 instanceof Error ? 异常.message : "证书报表加载失败。";
  } finally {
    加载中.value = false;
  }
}

async function 加载XLSX(): Promise<typeof XLSX> {
  if (typeof XLSX !== "undefined") return XLSX;
  await new Promise<void>((resolve, reject) => {
    const 已存在 = document.querySelector<HTMLScriptElement>('script[data-xlsx-loader="1"]');
    if (已存在) {
      已存在.addEventListener("load", () => resolve(), { once: true });
      已存在.addEventListener("error", () => reject(new Error("Excel 组件加载失败。")), { once: true });
      return;
    }
    const 脚本 = document.createElement("script");
    脚本.src = "/libs/xlsx.full.min.js";
    脚本.dataset.xlsxLoader = "1";
    脚本.onload = () => resolve();
    脚本.onerror = () => reject(new Error("Excel 组件加载失败。"));
    document.head.appendChild(脚本);
  });
  return XLSX;
}

function 导出表头(): string[] {
  return ["区域", "渠道商", "登录账号", "持有人", "业务角色", "认证族", "等级", "证书名称", "产品", "证书编号", "发证状态", "颁发日期", "到期日期", "剩余天数", "状态"];
}

function 导出数据(): (string | number)[][] {
  return 排序后列表.value.map((证书) => [
    证书.regionName || "",
    证书.partnerName || "",
    证书.username || "",
    证书.displayName,
    证书角色文本(证书),
    族名称(证书.certificationFamily),
    等级文本(证书.certificationLevel),
    证书.templateName,
    产品文本(证书),
    证书.certificateNo || "",
    发证状态文本(证书.issueStatusCode),
    日期文本(证书.issuedOn),
    证书.expiresOn ? 日期文本(证书.expiresOn) : "长期有效",
    证书剩余自然日(证书.expiresOn) ?? "",
    状态文本(证书),
  ]);
}

async function 导出报表(): Promise<void> {
  导出中.value = true;
  try {
    const xlsx = await 加载XLSX();
    const 工作表 = xlsx.utils.aoa_to_sheet([导出表头(), ...导出数据()]);
    const 工作簿 = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(工作簿, 工作表, "证书报表");
    xlsx.writeFile(工作簿, `证书报表-${new Date().toISOString().slice(0, 10)}.xlsx`);
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "导出失败。");
  } finally {
    导出中.value = false;
  }
}

async function 下载导入模板(): Promise<void> {
  const xlsx = await 加载XLSX();
  const 表头 = ["渠道商编码", "登录账号", "证书编码", "证书名称", "颁发日期", "到期日期", "证书编号"];
  const 示例 = ["PARTNER-001", "zhangsan", "CERT-PRE-01", "终端安全售前工程师", "2026-01-01", "2027-01-01", "CERT-NO-001"];
  const 工作表 = xlsx.utils.aoa_to_sheet([表头, 示例]);
  const 工作簿 = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(工作簿, 工作表, "证书导入模板");
  xlsx.writeFile(工作簿, "证书导入模板.xlsx");
}

async function 选择导入文件(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const 文件 = input.files?.[0];
  if (!文件) return;
  导入中.value = true;
  导入预览.value = null;
  try {
    const xlsx = await 加载XLSX();
    const 工作簿 = xlsx.read(new Uint8Array(await 文件.arrayBuffer()), { type: "array" });
    const 工作表名称 = 工作簿.SheetNames[0];
    if (!工作表名称) throw new Error("Excel 文件没有工作表。");
    const rows = xlsx.utils.sheet_to_json(工作簿.Sheets[工作表名称], { defval: "" });
    导入行.value = rows;
    导入预览.value = await 预览证书导入(rows);
    ElMessage.success(`预检完成：通过 ${导入预览.value.valid} 行，错误 ${导入预览.value.invalid} 行。`);
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "证书文件预检失败。");
  } finally {
    导入中.value = false;
    input.value = "";
  }
}

async function 确认导入(): Promise<void> {
  if (!导入预览.value?.valid || !导入行.value.length) return;
  if (!window.confirm(`确认导入 ${导入预览.value.valid} 行证书？已有有效证书将更新期限。`)) return;
  导入中.value = true;
  try {
    const 结果 = await 执行证书导入(导入行.value);
    ElMessage.success(`导入完成：新增 ${结果.created} 条，更新 ${结果.updated} 条，失败 ${结果.failed} 条。`);
    导入预览.value = null;
    导入行.value = [];
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "证书导入失败。");
  } finally {
    导入中.value = false;
  }
}

async function 选择体系文件(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const 文件 = input.files?.[0];
  if (!文件) return;
  体系导入中.value = true;
  体系预览.value = null;
  新建账号结果.value = [];
  try {
    体系文件.value = 文件;
    体系预览.value = await 预览认证体系表(文件);
    ElMessage.success(
      `预检完成：匹配 ${体系预览.value.matched} 行，未匹配渠道商 ${体系预览.value.skippedNoPartner} 行。`,
    );
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "认证体系表预检失败。");
  } finally {
    体系导入中.value = false;
    input.value = "";
  }
}

async function 确认体系导入(): Promise<void> {
  if (!体系文件.value || !体系预览.value?.matched) return;
  if (
    !window.confirm(
      `确认导入联软认证体系表？预计新增 ${体系预览.value.willCreate} 条，更新 ${体系预览.value.willUpdate} 条，新建技术账号 ${体系预览.value.willCreateAccounts} 个（登录名按姓名全拼预置），未匹配渠道商 ${体系预览.value.skippedNoPartner} 行将跳过。`,
    )
  )
    return;
  体系导入中.value = true;
  try {
    const 结果 = await 执行认证体系表导入(体系文件.value, {
      幂等键: `cert-workbook-${Date.now()}`,
    });
    新建账号结果.value = 结果.createdAccounts || [];
    ElMessage.success(
      `导入完成：新增 ${结果.created} 条，更新 ${结果.updated} 条，跳过 ${结果.skipped} 条；新建技术账号 ${新建账号结果.value.length} 个。`,
    );
    体系预览.value = null;
    体系文件.value = null;
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "认证体系表导入失败。");
  } finally {
    体系导入中.value = false;
  }
}
</script>

<template>
  <div class="vui war-artboard-plain 证书报表页">
    <header class="报表页头">
      <div>
        <h1>证书报表</h1>
        <p>按区域、渠道商和认证体系核对技术团队持证、等级能力与到期风险。</p>
      </div>
      <div class="报表页头操作">
        <button class="button" type="button" :disabled="加载中" @click="加载">刷新</button>
        <button class="button" type="button" @click="下载导入模板">下载自定义模板</button>
        <label class="文件按钮">
          导入自定义证书
          <input type="file" accept=".xlsx,.csv" :disabled="导入中" @change="选择导入文件" />
        </label>
        <label class="文件按钮">
          导入联软认证表
          <input type="file" accept=".xlsx" :disabled="体系导入中" @change="选择体系文件" />
        </label>
        <button class="button primary" type="button" :disabled="导出中" @click="导出报表">
          {{ 导出中 ? "导出中…" : "导出当前报表" }}
        </button>
      </div>
    </header>

    <section class="报表指标">
      <article><span>有效证书</span><strong>{{ 指标.有效 }}</strong><small>含临近到期</small></article>
      <article><span>LCSA 初级</span><strong>{{ 指标.LCSA }}</strong><small>有效记录</small></article>
      <article><span>LCSP 中级</span><strong>{{ 指标.LCSP }}</strong><small>有效记录</small></article>
      <article><span>LCSE 高级</span><strong>{{ 指标.LCSE }}</strong><small>有效记录</small></article>
      <article><span>待发证</span><strong>{{ 指标.待发证 }}</strong><small>等待发证</small></article>
      <article><span>30 天内到期</span><strong>{{ 指标.临近 }}</strong><small>需要提醒</small></article>
    </section>

    <section class="报表筛选">
      <select v-model="筛选.检索范围" aria-label="检索范围">
        <option value="all">全部范围</option>
        <option value="certificate">按证书</option>
        <option value="product">按产品</option>
      </select>
      <select v-model="筛选.family" aria-label="认证族">
        <option value="">全部认证族</option>
        <option v-for="项 in 认证族选项" :key="项.value" :value="项.value">{{ 项.label }}</option>
      </select>
      <select v-model="筛选.level" aria-label="认证等级" :disabled="!筛选.family">
        <option value="">全部等级</option>
        <option v-for="等级 in 等级选项" :key="等级" :value="等级">{{ 等级文本(等级) }}</option>
      </select>
      <select v-model="筛选.issueStatus" aria-label="发证状态">
        <option value="">全部发证状态</option>
        <option value="issued">已发证</option>
        <option value="pending_issue">待发证</option>
      </select>
      <select v-model="筛选.状态" aria-label="证书状态">
        <option value="">全部证书状态</option>
        <option value="有效">有效</option>
        <option value="即将到期">即将到期</option>
        <option value="已过期">已过期</option>
        <option value="已撤销">已撤销</option>
      </select>
      <select v-model="筛选.regionId" aria-label="区域">
        <option value="">全部区域</option>
        <option v-for="区域 in 区域选项" :key="区域" :value="区域">{{ 区域 }}</option>
      </select>
      <input
        v-model="筛选.keyword"
        :placeholder="
          筛选.检索范围 === 'product'
            ? '搜索产品名称，如 联软ESPP企业安全监测保护平台软件V5.0'
            : 筛选.检索范围 === 'certificate'
              ? '搜索证书，如 LCSA NAC认证、LCSA BS认证'
              : '搜索证书、产品、渠道商或持有人'
        "
      />
      <span>共 {{ 总条数 }} 条</span>
    </section>

    <section class="报表表格卡">
      <div v-if="加载中" class="空态">正在加载证书报表…</div>
      <div v-else-if="错误" class="空态">{{ 错误 }}</div>
      <div v-else class="表格滚动">
        <table class="证书报表表">
          <thead><tr><th>区域</th><th>渠道商</th><th>持有人</th><th>角色</th><th>等级</th><th>证书</th><th>证书编号</th><th>产品</th><th>发证状态</th><th>颁发/到期</th><th>状态</th></tr></thead>
          <tbody>
            <tr v-for="证书 in 分页列表" :key="证书.id">
              <td>{{ 证书.regionName || "—" }}</td>
              <td>{{ 证书.partnerName || "—" }}</td>
              <td><strong>{{ 证书.displayName }}</strong><small>{{ 证书.username }}</small></td>
              <td>{{ 证书角色文本(证书) }}</td>
              <td>{{ 等级文本(证书.certificationLevel) }}</td>
              <td>{{ 证书.templateName }}</td>
              <td>{{ 证书.certificateNo || "—" }}</td>
              <td>{{ 产品文本(证书) }}</td>
              <td>{{ 发证状态文本(证书.issueStatusCode) }}</td>
              <td>
                {{ 日期文本(证书.issuedOn) }} /
                {{ 证书.expiresOn ? 日期文本(证书.expiresOn) : "长期有效" }}
              </td>
              <td><span class="报表状态" :class="状态类(证书)">{{ 状态文本(证书) }}</span></td>
            </tr>
            <tr v-if="!分页列表.length"><td colspan="11"><div class="空态">当前筛选条件下没有证书记录。</div></td></tr>
          </tbody>
        </table>
      </div>
      <div class="分页栏">
        <span>共 {{ 总条数 }} 条，第 {{ 当前页 }} / {{ 总页数 }} 页</span>
        <div class="分页按钮">
          <button type="button" :disabled="当前页 <= 1" @click="当前页 -= 1">上一页</button>
          <button
            v-for="页 in 页码列表"
            :key="页"
            type="button"
            :class="{ 当前页: 页 === 当前页 }"
            @click="当前页 = 页"
          >
            {{ 页 }}
          </button>
          <button type="button" :disabled="当前页 >= 总页数" @click="当前页 += 1">下一页</button>
        </div>
        <label class="每页选择">
          每页
          <select v-model.number="每页条数">
            <option :value="20">20 条</option>
            <option :value="50">50 条</option>
            <option :value="100">100 条</option>
          </select>
        </label>
      </div>
    </section>

    <section v-if="导入预览" class="导入预览卡">
      <div class="导入预览头">
        <strong>证书导入预检</strong>
        <span>共 {{ 导入预览.total }} 行，通过 {{ 导入预览.valid }} 行，错误 {{ 导入预览.invalid }} 行</span>
        <button class="button primary" type="button" :disabled="导入中 || !导入预览.valid" @click="确认导入">确认导入</button>
      </div>
      <div class="表格滚动">
        <table class="证书报表表">
          <thead><tr><th>行</th><th>账号</th><th>渠道商</th><th>证书</th><th>动作</th><th>错误</th></tr></thead>
          <tbody>
            <tr v-for="行 in 导入预览.rows" :key="行.rowIndex">
              <td>{{ 行.rowIndex }}</td><td>{{ 行.username }}</td><td>{{ 行.partnerName || "—" }}</td>
              <td>{{ 行.templateName || "—" }}</td><td>{{ 行.action }}</td>
              <td class="错误文本">{{ 行.errors.join("；") || "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="体系预览" class="导入预览卡">
      <div class="导入预览头">
        <strong>联软认证体系表预检</strong>
        <span>
        共 {{ 体系预览.total }} 行，可导入 {{ 体系预览.matched }} 行；将新建技术账号
        {{ 体系预览.willCreateAccounts }} 个；未匹配渠道商 {{ 体系预览.skippedNoPartner }} 行，其他跳过
        {{ 体系预览.skippedOther }} 行
        </span>
        <button
          class="button primary"
          type="button"
          :disabled="体系导入中 || !体系预览.matched"
          @click="确认体系导入"
        >
          {{ 体系导入中 ? "导入中…" : "确认导入" }}
        </button>
      </div>
      <template v-if="体系预览.plannedAccounts.length">
        <div class="拟建账号标题">拟新建技术账号（预置登录名）</div>
        <div class="表格滚动">
          <table class="证书报表表">
            <thead><tr><th>序号</th><th>姓名</th><th>预置登录账号</th><th>所属渠道</th></tr></thead>
            <tbody>
              <tr v-for="(账号, 序号) in 体系预览.plannedAccounts" :key="`${账号.username}-${序号}`">
                <td>{{ 序号 + 1 }}</td>
                <td>{{ 账号.displayName }}</td>
                <td><strong>{{ 账号.username }}</strong></td>
                <td>{{ 账号.partnerName }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <div class="表格滚动">
        <table class="证书报表表">
          <thead><tr><th>工作表</th><th>行</th><th>姓名</th><th>拟登录账号</th><th>渠道商</th><th>等级</th><th>证书编号</th><th>发证状态</th><th>动作</th><th>说明</th></tr></thead>
          <tbody>
            <tr v-for="行 in 体系预览.rows.slice(0, 100)" :key="`${行.sheetName}-${行.rowIndex}`">
              <td>{{ 行.sheetName }}</td>
              <td>{{ 行.rowIndex }}</td>
              <td>{{ 行.name }}</td>
              <td>{{ 行.plannedUsername || "—" }}</td>
              <td>{{ 行.matchedPartnerName || 行.partnerName || "—" }}</td>
              <td>{{ 等级文本(行.level) }}</td>
              <td>{{ 行.certificateNo || "—" }}</td>
              <td>{{ 发证状态文本(行.issueStatusCode) }}</td>
              <td>{{ 行.action }}</td>
              <td class="错误文本">{{ 行.errors.join("；") || "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="新建账号结果.length" class="导入预览卡">
      <div class="导入预览头">
        <strong>已新建技术员工账号</strong>
        <span
          >共 {{ 新建账号结果.length }} 个；初始密码仅展示一次，请通知本人首次登录后修改密码。</span
        >
      </div>
      <div class="表格滚动">
        <table class="证书报表表">
          <thead><tr><th>姓名</th><th>登录账号</th><th>所属渠道</th><th>初始密码</th></tr></thead>
          <tbody>
            <tr v-for="账号 in 新建账号结果" :key="账号.username">
              <td>{{ 账号.displayName }}</td>
              <td>{{ 账号.username }}</td>
              <td>{{ 账号.partnerName }}</td>
              <td>{{ 账号.initialPassword }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.证书报表页 { display: grid; gap: 16px; min-width: 0; }
.报表页头 { display: flex; justify-content: space-between; gap: 20px; align-items: flex-start; padding: 20px 24px; border: 1px solid #dce7f3; border-radius: 12px; background: linear-gradient(120deg, #fff, #f3f8ff); }
.报表页头 h1 { margin: 0; color: #172b4d; font-size: 24px; }
.报表页头 p { margin: 8px 0 0; color: #71869b; font-size: 13px; }
.报表页头操作 { display: flex; flex-wrap: wrap; gap: 8px; }
.文件按钮 { position: relative; overflow: hidden; display: inline-flex; align-items: center; padding: 7px 12px; border: 1px solid #c9dced; border-radius: 6px; background: #fff; color: #31506e; cursor: pointer; font-size: 12px; }
.文件按钮 input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.报表指标 { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
.报表指标 article { padding: 14px 16px; border: 1px solid #dfe9f3; border-radius: 10px; background: #fff; }
.报表指标 span, .报表指标 small { display: block; color: #7d8fa3; font-size: 12px; }
.报表指标 strong { display: block; margin: 6px 0; color: #22384f; font-size: 24px; }
.报表筛选 { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px; border: 1px solid #e1ebf5; border-radius: 9px; background: #fff; }
.报表筛选 select, .报表筛选 input { min-height: 32px; padding: 5px 9px; border: 1px solid #d7e3ef; border-radius: 6px; background: #fff; color: #22384f; }
.报表筛选 input { min-width: 280px; flex: 1; }
.报表筛选 span { color: #71869b; font-size: 12px; }
.分页栏 { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px; border-top: 1px solid #e8eff7; background: #fbfdff; color: #60758a; font-size: 12px; }
.分页按钮 { display: flex; align-items: center; gap: 6px; }
.分页按钮 button { min-width: 32px; height: 30px; padding: 0 10px; border: 1px solid #d7e3ef; border-radius: 6px; background: #fff; color: #31506e; cursor: pointer; }
.分页按钮 button:hover:not(:disabled) { border-color: #2f69ed; color: #2f69ed; }
.分页按钮 button:disabled { cursor: not-allowed; opacity: 0.45; }
.分页按钮 button.当前页 { border-color: #2f69ed; background: #2f69ed; color: #fff; font-weight: 700; }
.每页选择 { display: inline-flex; align-items: center; gap: 6px; }
.每页选择 select { min-height: 30px; padding: 3px 8px; border: 1px solid #d7e3ef; border-radius: 6px; background: #fff; color: #31506e; }
.报表表格卡, .导入预览卡 { overflow: hidden; border: 1px solid #e1ebf5; border-radius: 10px; background: #fff; }
.表格滚动 { overflow: auto; }
.证书报表表 { width: 100%; min-width: 1360px; border-collapse: collapse; font-size: 12px; }
.证书报表表 th, .证书报表表 td { padding: 10px 12px; border-bottom: 1px solid #edf2f8; text-align: left; vertical-align: top; }
.证书报表表 th { background: #f7fafd; color: #5b7086; font-weight: 700; }
.证书报表表 td small { display: block; margin-top: 3px; color: #8ba0b3; }
.报表状态 { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #eef4ff; color: #2f69ed; font-size: 12px; }
.报表状态.状态-有效 { background: #eaf2ff; color: #1f6feb; font-weight: 700; }
.报表状态.状态-过期 { background: #fdecec; color: #d64545; font-weight: 700; }
.报表状态.状态-撤销 { background: #f1f4f8; color: #7b8794; font-weight: 700; }
.报表状态.状态-临近 { background: #fff4e5; color: #b45309; font-weight: 700; }
.报表状态.状态-其他 { background: #eef2f7; color: #52606d; font-weight: 700; }
.导入预览头 { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 14px; background: #f8fbff; }
.导入预览头 span { color: #71869b; font-size: 12px; }
.拟建账号标题 { padding: 10px 14px 8px; border-top: 1px solid #e6eef7; color: #22384f; font-size: 13px; font-weight: 700; background: #fbfdff; }
.错误文本 { color: #d64545; }
.空态 { padding: 30px; color: #8ba0b3; text-align: center; }
@media (max-width: 960px) { .报表指标 { grid-template-columns: repeat(2, minmax(0, 1fr)); } .报表页头 { flex-direction: column; } }
</style>
