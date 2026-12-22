<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";

import {
  创建开放接口客户端,
  删除开放接口客户端,
  type 开放接口客户端,
  type 开放接口密钥结果,
  type 开放接口日志,
  更新开放接口客户端,
  查询开放接口客户端,
  查询开放接口日志,
  查询阶段9列表,
  重置开放接口密钥,
  type 阶段9记录,
} from "../../api/business-client.js";
import type { 指标项 } from "../../components/war/types.js";
import WarKpis from "../../components/war/WarKpis.vue";
import { 文本, 日期时间文本 } from "../../shared/format/business-format.js";
import { 同步资源勾选 } from "./openapi-resource.js";

const 加载中 = ref(false);
const 错误 = ref("");
const 客户端列表 = ref<开放接口客户端[]>([]);
const 日志列表 = ref<开放接口日志[]>([]);
const 搜索词 = ref("");
const 展开编号 = ref("");
const 用户候选 = ref<阶段9记录[]>([]);
const 表单弹窗 = ref(false);
const 编辑中 = ref(false);
const 编辑编号 = ref("");
const 表单错误 = ref("");
const 提交中 = ref(false);
const 密钥弹窗 = ref(false);
const 密钥结果 = ref<开放接口密钥结果>({ id: "", appKey: "", appSecret: "" });

const 上次资源选择 = ref<string[]>(["*"]);

const 资源选项 = [
  { value: "*", label: "全部资源" },
  { value: "users", label: "用户" },
  { value: "partners", label: "渠道商" },
  { value: "registrations", label: "客户报备" },
  { value: "opportunities", label: "商机" },
  { value: "quotes", label: "报价" },
  { value: "orders", label: "订单" },
  { value: "products", label: "兼容产品" },
  { value: "features", label: "功能模块" },
  { value: "hardware", label: "硬件产品" },
  { value: "packages", label: "产品套餐" },
  { value: "product-tree", label: "产品目录树" },
  { value: "workload-mappings", label: "产品工作量映射" },
  { value: "workload-delivery-rules", label: "交付工作量规则" },
  { value: "audit-logs", label: "操作审计日志" },
];

const 角色名称: Record<string, string> = {
  superadmin: "超级管理员",
  admin: "区域管理员",
  region_manager: "区域管理员",
  partner_admin: "渠道管理员",
  staff: "员工",
};

const 表单 = reactive({
  name: "",
  boundUserId: "",
  status: "active",
  expiresAt: "",
  ipWhitelistText: "",
  allowedResources: ["*"] as string[],
  remark: "",
});

function 状态文本(客户端: 开放接口客户端): string {
  if (客户端.status === "active") return "启用";
  if (客户端.status === "disabled") return "停用";
  return 文本(客户端.status, "未知");
}

function 授权文本(客户端: 开放接口客户端): string {
  const 资源 = 客户端.allowedResources || [];
  if (!资源.length) return "未设置";
  if (资源.includes("*")) return "全部资源";
  return 资源.map((值) => 资源选项.find((项) => 项.value === 值)?.label || 值).join(" / ");
}

function 白名单文本(客户端: 开放接口客户端): string {
  const 白名单 = 客户端.ipWhitelist || [];
  return 白名单.length ? 白名单.join(", ") : "未限制";
}

function 距今天数(时间值: string): number | null {
  if (!时间值) return null;
  const 时间 = new Date(时间值);
  if (Number.isNaN(时间.getTime())) return null;
  return Math.ceil((时间.getTime() - Date.now()) / 86400000);
}

const 过滤后客户端 = computed(() => {
  const 关键词 = 搜索词.value.trim().toLowerCase();
  if (!关键词) return 客户端列表.value;
  return 客户端列表.value.filter((客户端) =>
    [客户端.name, 客户端.appKey, 客户端.boundUser?.name, 客户端.boundUser?.username]
      .filter(Boolean)
      .some((值) => String(值).toLowerCase().includes(关键词)),
  );
});

const 今日日志 = computed(() =>
  日志列表.value.filter((日志) => {
    const 时间 = new Date(日志.time);
    return !Number.isNaN(时间.getTime()) && 时间.toDateString() === new Date().toDateString();
  }),
);

const 指标 = computed<指标项[]>(() => {
  const 客户端 = 客户端列表.value;
  const 启用中 = 客户端.filter((项) => 项.status === "active").length;
  const 异常请求 = 日志列表.value.filter((日志) => Number(日志.resultCode) >= 400).length;
  const 密钥临近到期 = 客户端.filter((项) => {
    const 天数 = 距今天数(项.expiresAt);
    return 天数 !== null && 天数 >= 0 && 天数 <= 90;
  }).length;
  return [
    {
      label: "客户端总数",
      value: String(客户端.length),
      unit: "个",
      note: "已登记的 OpenAPI 客户端",
    },
    {
      label: "启用中",
      value: String(启用中),
      unit: "个",
      note: `停用 ${客户端.length - 启用中} 个`,
    },
    {
      label: "今日调用",
      value: String(今日日志.value.length),
      unit: "次",
      note: 日志列表.value.length ? `已记录 ${日志列表.value.length} 条日志` : "暂无调用日志",
    },
    { label: "平均响应", value: "—", unit: "ms", note: "调用日志未记录耗时" },
    { label: "异常请求", value: String(异常请求), unit: "次", note: "结果码 ≥ 400" },
    { label: "密钥剩余", value: String(密钥临近到期), unit: "个", note: "90 天内到期" },
  ];
});

onMounted(() => void 加载());

async function 加载() {
  加载中.value = true;
  错误.value = "";
  try {
    const [客户端结果, 日志结果, 用户结果] = await Promise.all([
      查询开放接口客户端(),
      查询开放接口日志(100).catch(() => []),
      查询阶段9列表("users", { pageSize: 200 }).catch(() => null),
    ]);
    客户端列表.value = 客户端结果;
    日志列表.value = 日志结果;
    用户候选.value = 用户结果?.数据 || [];
  } catch (异常) {
    错误.value = 异常 instanceof Error ? 异常.message : "开放接口数据加载失败。";
  } finally {
    加载中.value = false;
  }
}

async function 刷新客户端() {
  客户端列表.value = await 查询开放接口客户端();
}

function 切换展开(客户端: 开放接口客户端) {
  展开编号.value = 展开编号.value === 客户端.id ? "" : 客户端.id;
}

function 结果文本(日志: 开放接口日志): string {
  return Number(日志.resultCode) >= 400 ? String(日志.resultCode) : "成功";
}

function 用户字段(row: 阶段9记录, 键: string): string {
  const 值 = row.原始数据?.[键];
  return typeof 值 === "string" ? 值 : "";
}

function 用户显示(row: 阶段9记录): string {
  const 账号 = row.负责人 || 用户字段(row, "username") || row.编号;
  const 角色代码 = 用户字段(row, "role");
  const 角色 = 角色名称[角色代码] || 角色代码 || row.类型;
  return `${row.标题 || row.负责人 || row.编号} / ${账号} / ${角色}`;
}

function 重置表单() {
  表单.name = "";
  表单.boundUserId = "";
  表单.status = "active";
  表单.expiresAt = "";
  表单.ipWhitelistText = "";
  表单.allowedResources = ["*"];
  上次资源选择.value = ["*"];
  表单.remark = "";
  表单错误.value = "";
  编辑编号.value = "";
}

function 打开新增() {
  编辑中.value = false;
  重置表单();
  表单弹窗.value = true;
}

function 打开编辑(客户端: 开放接口客户端) {
  编辑中.value = true;
  编辑编号.value = 客户端.id;
  表单.name = 客户端.name || "";
  表单.boundUserId = 客户端.boundUserId || "";
  表单.status = 客户端.status || "active";
  表单.expiresAt = 客户端.expiresAt ? String(客户端.expiresAt).slice(0, 10) : "";
  表单.ipWhitelistText = (客户端.ipWhitelist || []).join("\n");
  表单.allowedResources = (客户端.allowedResources || ["*"]).filter(Boolean);
  if (!表单.allowedResources.length) 表单.allowedResources = ["*"];
  上次资源选择.value = [...表单.allowedResources];
  表单.remark = 客户端.remark || "";
  表单错误.value = "";
  表单弹窗.value = true;
}

function 关闭表单() {
  表单弹窗.value = false;
  重置表单();
}

function 同步资源选择(值: string[]) {
  表单.allowedResources = 同步资源勾选(上次资源选择.value, Array.isArray(值) ? 值 : []);
  上次资源选择.value = [...表单.allowedResources];
  if (表单.allowedResources.length) 表单错误.value = "";
}

function 构建载荷() {
  const 资源 = 表单.allowedResources.includes("*") ? ["*"] : 表单.allowedResources.filter(Boolean);
  return {
    name: 表单.name.trim(),
    boundUserId: 表单.boundUserId,
    status: 表单.status,
    expiresAt: 表单.expiresAt || "",
    ipWhitelist: 表单.ipWhitelistText
      .split(/\r?\n|,/)
      .map((项) => 项.trim())
      .filter(Boolean),
    allowedResources: 资源.length ? 资源 : ["*"],
    remark: 表单.remark.trim(),
  };
}

async function 保存() {
  表单错误.value = "";
  if (!表单.name.trim()) {
    表单错误.value = "请填写 Client 名称。";
    return;
  }
  if (!表单.boundUserId) {
    表单错误.value = "请选择绑定 CRM 用户。";
    return;
  }
  if (!表单.allowedResources.length) {
    表单错误.value = "请至少选择一个授权资源。";
    return;
  }
  提交中.value = true;
  try {
    if (编辑中.value) {
      await 更新开放接口客户端(编辑编号.value, 构建载荷());
      ElMessage.success("Client 已保存。");
    } else {
      密钥结果.value = await 创建开放接口客户端(构建载荷());
      密钥弹窗.value = true;
      ElMessage.success("Client 已创建，请立即保存 AppSecret。");
    }
    关闭表单();
    await 刷新客户端();
  } catch (异常) {
    表单错误.value = 异常 instanceof Error ? 异常.message : "保存 OpenAPI Client 失败。";
  } finally {
    提交中.value = false;
  }
}

async function 重置密钥(客户端: 开放接口客户端) {
  try {
    await ElMessageBox.confirm(
      `确认重置“${客户端.name}”的 AppSecret 吗？旧密钥会立即失效，新密钥只展示一次。`,
      "重置密钥",
      { type: "warning", confirmButtonText: "确认重置", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  try {
    密钥结果.value = await 重置开放接口密钥(客户端.id);
    密钥弹窗.value = true;
    await 刷新客户端();
    ElMessage.success("AppSecret 已重置。");
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "重置 AppSecret 失败。");
  }
}

async function 删除客户端(客户端: 开放接口客户端) {
  try {
    await ElMessageBox.confirm(
      `确认删除“${客户端.name}”吗？删除后该 AppKey 立即失效且不可恢复，历史调用日志会保留。`,
      "删除 Client",
      { type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  try {
    await 删除开放接口客户端(客户端.id);
    客户端列表.value = 客户端列表.value.filter((项) => 项.id !== 客户端.id);
    if (展开编号.value === 客户端.id) 展开编号.value = "";
    ElMessage.success("Client 已删除。");
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "删除 OpenAPI Client 失败。");
  }
}

async function 复制文本(值: string) {
  const 文本值 = String(值 || "");
  if (!文本值) return;
  try {
    await navigator.clipboard.writeText(文本值);
    ElMessage.success("已复制。");
  } catch {
    window.prompt("请手动复制以下内容", 文本值);
  }
}
</script>

<template>
  <div class="vui war-artboard war-artboard-flow 开放接口页">
    <WarKpis :items="指标" :加载中="加载中" />

    <section class="panel">
      <header class="panel-head">
        <div>
          <h2>客户端列表</h2>
          <p>密钥只允许在创建或重置时展示一次，本页不回显密钥明文。</p>
        </div>
        <div class="button-row">
          <button
            class="btn btn-default btn-sm"
            type="button"
            :disabled="加载中"
            @click="刷新客户端"
          >
            {{ 加载中 ? "刷新中..." : "刷新" }}
          </button>
          <button class="btn btn-primary btn-sm" type="button" @click="打开新增">
            新增 Client
          </button>
        </div>
      </header>
      <div class="panel-body flush">
        <div class="toolbar">
          <div class="filters">
            <div class="field search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input v-model="搜索词" placeholder="搜索客户端名称、AppKey 或绑定用户" />
            </div>
          </div>
          <div class="button-row">
            <span class="war-count">共 {{ 过滤后客户端.length }} 个客户端</span>
          </div>
        </div>

        <div v-if="加载中" class="war-empty">正在加载开放接口数据…</div>
        <div v-else-if="错误" class="war-empty">{{ 错误 }}</div>
        <div v-else class="table-wrap">
          <table class="data-table 客户端表">
            <thead>
              <tr>
                <th>客户端</th>
                <th>绑定用户</th>
                <th>授权资源</th>
                <th>来源白名单</th>
                <th>状态</th>
                <th>到期时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="客户端 in 过滤后客户端" :key="客户端.id">
                <tr @click="切换展开(客户端)">
                  <td>
                    <span class="record-title">{{ 文本(客户端.name, "未命名客户端") }}</span>
                  </td>
                  <td>{{ 文本(客户端.boundUser?.name, 客户端.boundUser?.username, "—") }}</td>
                  <td>{{ 授权文本(客户端) }}</td>
                  <td>{{ 白名单文本(客户端) }}</td>
                  <td>
                    <span class="status" :class="客户端.status === 'active' ? 'green' : 'gray'">
                      {{ 状态文本(客户端) }}
                    </span>
                  </td>
                  <td>{{ 客户端.expiresAt ? 日期时间文本(客户端.expiresAt) : "未设置" }}</td>
                  <td>
                    <span class="table-actions">
                      <button type="button" class="link" @click.stop="切换展开(客户端)">
                        {{ 展开编号 === 客户端.id ? "收起" : "查看" }}
                      </button>
                      <button type="button" class="link" @click.stop="打开编辑(客户端)">
                        编辑
                      </button>
                      <button type="button" class="link" @click.stop="重置密钥(客户端)">
                        重置密钥
                      </button>
                      <button type="button" class="link danger" @click.stop="删除客户端(客户端)">
                        删除
                      </button>
                    </span>
                  </td>
                </tr>
                <tr v-if="展开编号 === 客户端.id" :key="`${客户端.id}-详情`" class="客户端详情行">
                  <td colspan="7">
                    <div class="info-grid">
                      <div class="info-item">
                        <span>AppKey</span><strong>{{ 文本(客户端.appKey, "—") }}</strong>
                      </div>
                      <div class="info-item">
                        <span>需重签密钥</span
                        ><strong>{{ 客户端.secretResetRequired ? "是" : "否" }}</strong>
                      </div>
                      <div class="info-item">
                        <span>授权资源</span><strong>{{ 授权文本(客户端) }}</strong>
                      </div>
                      <div class="info-item">
                        <span>IP 白名单</span><strong>{{ 白名单文本(客户端) }}</strong>
                      </div>
                    </div>
                    <p class="war-note">{{ 文本(客户端.remark, "无备注。") }}</p>
                  </td>
                </tr>
              </template>
              <tr v-if="!过滤后客户端.length">
                <td colspan="7" class="war-empty">没有符合条件的客户端。</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <el-dialog
      v-model="表单弹窗"
      :title="编辑中 ? '编辑 OpenAPI Client' : '新增 OpenAPI Client'"
      width="640px"
      class="openapi-dialog"
      append-to-body
      @closed="重置表单"
    >
      <el-form label-position="top">
        <el-form-item label="Client 名称" required>
          <el-input v-model="表单.name" maxlength="80" placeholder="如 AI-agent-prod" />
        </el-form-item>
        <el-form-item label="绑定 CRM 用户" required>
          <el-select
            v-model="表单.boundUserId"
            filterable
            placeholder="请选择绑定用户"
            style="width: 100%"
          >
            <el-option
              v-for="用户 in 用户候选"
              :key="用户.id"
              :label="用户显示(用户)"
              :value="用户.id"
            />
          </el-select>
          <div class="openapi-hint">
            绑定用户决定接口可见的数据范围；需要独立的 API 账号时，请先在“组织与账号”中创建用户。
          </div>
        </el-form-item>
        <div class="openapi-form-row">
          <el-form-item label="状态">
            <el-select v-model="表单.status" style="width: 100%">
              <el-option label="启用" value="active" />
              <el-option label="停用" value="disabled" />
            </el-select>
          </el-form-item>
          <el-form-item label="有效期">
            <el-date-picker
              v-model="表单.expiresAt"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="留空表示长期有效"
              style="width: 100%"
            />
          </el-form-item>
        </div>
        <el-form-item label="IP 白名单">
          <el-input
            v-model="表单.ipWhitelistText"
            type="textarea"
            :rows="3"
            placeholder="一行一个 IP；为空表示不限制"
          />
        </el-form-item>
        <el-form-item label="资源范围">
          <el-checkbox-group
            v-model="表单.allowedResources"
            class="openapi-resource-grid"
            @change="同步资源选择"
          >
            <el-checkbox v-for="项 in 资源选项" :key="项.value" :value="项.value">
              {{ 项.label }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item label="备注">
          <el-input
            v-model="表单.remark"
            type="textarea"
            :rows="2"
            placeholder="记录对接方、用途和环境"
          />
        </el-form-item>
        <el-alert v-if="表单错误" :title="表单错误" type="error" :closable="false" show-icon />
      </el-form>
      <template #footer>
        <el-button @click="关闭表单">取消</el-button>
        <el-button type="primary" :loading="提交中" @click="保存">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="密钥弹窗"
      title="请立即保存 AppKey 与 AppSecret"
      width="560px"
      append-to-body
    >
      <el-alert
        title="AppSecret 只在本次创建或重置后展示一次，关闭后无法再次查看。"
        type="warning"
        :closable="false"
        show-icon
      />
      <div class="openapi-secret-row">
        <span>AppKey</span>
        <code>{{ 密钥结果.appKey }}</code>
        <el-button size="small" @click="复制文本(密钥结果.appKey)">复制</el-button>
      </div>
      <div class="openapi-secret-row">
        <span>AppSecret</span>
        <code>{{ 密钥结果.appSecret }}</code>
        <el-button size="small" @click="复制文本(密钥结果.appSecret)">复制</el-button>
      </div>
      <template #footer>
        <el-button type="primary" @click="密钥弹窗 = false">我已保存</el-button>
      </template>
    </el-dialog>

    <section class="panel">
      <header class="panel-head">
        <div>
          <h2>调用日志</h2>
          <p>定位 401、403、404 和数据范围问题。</p>
        </div>
      </header>
      <div class="panel-body flush">
        <div v-if="加载中" class="war-empty">正在加载调用日志…</div>
        <div v-else-if="!日志列表.length" class="war-empty">暂无调用日志。</div>
        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>客户端</th>
                <th>资源</th>
                <th>结果</th>
                <th>来源 IP</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="日志 in 日志列表.slice(0, 20)" :key="日志.id">
                <td>{{ 日期时间文本(日志.time) }}</td>
                <td>{{ 文本(日志.clientName, "—") }}</td>
                <td>{{ 文本(日志.method, "GET") }} {{ 文本(日志.path, "—") }}</td>
                <td>
                  <span class="status" :class="Number(日志.resultCode) >= 400 ? 'red' : 'green'">
                    {{ 结果文本(日志) }}
                  </span>
                </td>
                <td>{{ 文本(日志.ip, "—") }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.客户端表 tbody tr {
  cursor: pointer;
}

.客户端详情行 {
  cursor: default;
}

.客户端详情行 td {
  padding: 12px 13px;
  background: #f8fbff;
}

.客户端详情行 .war-note {
  margin: 10px 0 0;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.6;
}

.war-count {
  color: var(--text-3);
  font-size: 11px;
  font-weight: 700;
}

.war-empty {
  display: grid;
  place-items: center;
  min-height: 80px;
  padding: 16px;
  color: var(--text-3);
  font-size: 11px;
}

.link.danger {
  color: #c0392b;
}

.openapi-hint {
  margin-top: 6px;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.6;
}

.openapi-form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.openapi-resource-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 12px;
}

.openapi-secret-row {
  display: grid;
  grid-template-columns: 70px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: #f8fbff;
}

.openapi-secret-row span {
  color: var(--text-3);
  font-size: 11px;
  font-weight: 700;
}

.openapi-secret-row code {
  overflow-wrap: anywhere;
  font-size: 11px;
}

@media (max-width: 720px) {
  .openapi-form-row,
  .openapi-resource-grid {
    grid-template-columns: 1fr;
  }
}
</style>

<style>
.openapi-dialog {
  display: flex;
  flex-direction: column;
  max-height: 92vh;
  margin-top: 4vh !important;
}

.openapi-dialog .el-dialog__body {
  flex: 1;
  overflow-y: auto;
}
</style>
