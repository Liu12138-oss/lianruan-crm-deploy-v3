<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import {
  保存渠道成员,
  更新渠道成员状态,
  查询渠道成员,
  type 渠道成员记录,
  重置渠道成员密码,
} from "../../api/business-client.js";
import {
  查询成员证书,
  查询证书模板,
  延期证书,
  撤销证书,
  删除成员证书,
  颁发证书,
  type 成员证书,
  type 证书模板,
} from "../../api/organization-client.js";
import { 联系电话错误 } from "../../shared/format/phone.js";
import { 日期文本 } from "../../shared/format/business-format.js";
import {
  发证状态文本,
  等级文本,
  证书体系文本,
} from "../certificate/certification-catalog.js";
import { useSessionStore } from "../../stores/session.js";
import { 是超级管理员 } from "../../shared/permission/role.js";
import CertificateEditDialog from "../certificate/CertificateEditDialog.vue";

const 路由 = useRoute();
const 路由器 = useRouter();
const 会话 = useSessionStore();
const 加载中 = ref(false);
const 提交中 = ref(false);
const 错误 = ref("");
const 搜索词 = ref("");
const 当前状态 = ref("");
const 成员列表 = ref<渠道成员记录[]>([]);
const 编辑中 = ref<渠道成员记录 | null>(null);
const 弹窗打开 = ref(false);
const 证书弹窗打开 = ref(false);
const 证书成员 = ref<渠道成员记录 | null>(null);
const 成员证书列表 = ref<成员证书[]>([]);
const 证书模板列表 = ref<证书模板[]>([]);
const 证书加载中 = ref(false);
const 证书提交中 = ref(false);
const 证书编辑可见 = ref(false);
const 编辑证书对象 = ref<成员证书 | null>(null);
const 新证书表单 = reactive({ certificationTemplateId: "", expiresOn: "" });

const 表单 = reactive({
  name: "",
  username: "",
  phone: "",
  email: "",
  role: "销售",
  businessRoleCode: "channel_sales",
  password: "123456",
});

const 渠道端模式 = computed(() => 路由.path.startsWith("/partner"));
const 页面用户 = computed<Record<string, unknown>>(() => {
  if (!渠道端模式.value || typeof window === "undefined") return {};
  for (const 键 of ["partner_user_info", "partner_api_user", "api_user"]) {
    try {
      const 原文 = window.localStorage.getItem(键);
      if (!原文) continue;
      const 解析值 = JSON.parse(原文) as Record<string, unknown>;
      const 用户 = (解析值.user as Record<string, unknown> | undefined) || 解析值;
      if (Object.keys(用户).length) return 用户;
    } catch {
      // 单个页面会话损坏时继续尝试下一份兼容存储，避免误判为未绑定渠道。
    }
  }
  return {};
});
const 是渠道企业管理员 = computed(() => {
  if (!渠道端模式.value) return true;
  const 角色 = String(页面用户.value.role || "").toLowerCase();
  const 角色名 = String(页面用户.value.roleName || "");
  const 角色列表 = Array.isArray(页面用户.value.roles)
    ? 页面用户.value.roles.map((项) => String(项).toLowerCase())
    : [];
  return (
    角色 === "partner_admin" ||
    角色列表.includes("partner_admin") ||
    ["渠道管理员", "企业管理员", "渠道企业管理员"].some((名称) => 角色名.includes(名称))
  );
});
const 渠道编号 = computed(() =>
  渠道端模式.value ? String(页面用户.value.partnerId || "") : String(路由.params.id || ""),
);
const 返回路径 = computed(() => (渠道端模式.value ? "/partner/partners" : "/admin/partners"));
const 返回文案 = computed(() => (渠道端模式.value ? "返回渠道关系" : "返回渠道商列表"));
const 渠道名称 = computed(() => 成员列表.value[0]?.partnerName || 渠道编号.value);
const 正常成员数 = computed(() => 成员列表.value.filter((item) => item.status === "active").length);
const 待审批成员数 = computed(
  () => 成员列表.value.filter((item) => item.status === "pending").length,
);
const 停用成员数 = computed(
  () => 成员列表.value.filter((item) => !["active", "pending"].includes(item.status)).length,
);
const 过滤后成员 = computed(() => {
  const 词 = 搜索词.value.trim().toLowerCase();
  return 成员列表.value.filter((item) => {
    if (当前状态.value && item.status !== 当前状态.value) return false;
    if (!词) return true;
    return [item.name, item.username, item.phone, item.email, item.role].some((value) =>
      String(value || "")
        .toLowerCase()
        .includes(词),
    );
  });
});

onMounted(() => void 加载成员());

async function 加载成员() {
  if (!是渠道企业管理员.value) {
    错误.value = "仅渠道企业管理员可以维护成员账号。";
    return;
  }
  if (!渠道编号.value) {
    错误.value = 渠道端模式.value ? "当前账号未绑定渠道商。" : "缺少渠道商编号。";
    return;
  }
  加载中.value = true;
  错误.value = "";
  try {
    成员列表.value = await 查询渠道成员(渠道编号.value);
  } catch (error) {
    错误.value = error instanceof Error ? error.message : "渠道成员加载失败。";
  } finally {
    加载中.value = false;
  }
}

function 打开新增成员() {
  编辑中.value = null;
  表单.name = "";
  表单.username = "";
  表单.phone = "";
  表单.email = "";
  表单.role = "销售";
  表单.businessRoleCode = "channel_sales";
  表单.password = "123456";
  弹窗打开.value = true;
}

function 打开编辑成员(成员: 渠道成员记录) {
  编辑中.value = 成员;
  表单.name = 成员.name;
  表单.username = 成员.username;
  表单.phone = 成员.phone;
  表单.email = 成员.email;
  表单.role = 成员.staffRole || 成员.role || "销售";
  // 企业管理员必须按账号角色回填，不能沿用历史销售业务角色，否则保存时会被降级为普通员工。
  表单.businessRoleCode =
    成员.accountRole === "partner_admin"
      ? "partner_admin"
      : 成员.businessRoleCode || "channel_sales";
  表单.password = "123456";
  弹窗打开.value = true;
}

async function 保存成员() {
  if (!表单.name.trim() || !表单.username.trim()) {
    ElMessage.warning("姓名和登录账号不能为空。");
    return;
  }
  const 电话错误 = 联系电话错误(表单.phone);
  if (电话错误) {
    ElMessage.warning(电话错误);
    return;
  }
  提交中.value = true;
  try {
    const 原状态 = 编辑中.value?.status || "";
    await 保存渠道成员(
      渠道编号.value,
      {
        name: 表单.name.trim(),
        username: 表单.username.trim(),
        phone: 表单.phone.trim(),
        email: 表单.email.trim(),
        role: 表单.role,
        staffRole: 表单.role,
        accountRole: 表单.businessRoleCode === "partner_admin" ? "partner_admin" : "staff",
        businessRoleCode: 表单.businessRoleCode,
        ...(编辑中.value ? {} : { password: 表单.password }),
      },
      编辑中.value?.id || "",
    );
    弹窗打开.value = false;
    if (渠道端模式.value) {
      ElMessage.success(
        编辑中.value ? "成员资料已保存并重新提交审批。" : "成员已提交审批，等待区管初审。",
      );
    } else if (会话.user?.roles?.includes("region_manager")) {
      ElMessage.success(
        编辑中.value && ["pending", "rejected"].includes(原状态)
          ? "成员资料已保存并重新提交审批。"
          : 编辑中.value
            ? "成员资料已保存。"
            : "成员已提交审批，等待超管终审。",
      );
    } else {
      ElMessage.success(编辑中.value ? "成员资料已保存。" : "成员已创建。");
    }
    await 加载成员();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "成员保存失败。");
  } finally {
    提交中.value = false;
  }
}

const 可维护证书 = computed(() => !渠道端模式.value);
const 是超管 = computed(() => 是超级管理员(会话.user));

function 成员角色文本(成员: 渠道成员记录): string {
  const 业务角色 = String(成员.businessRoleCode || "").toLowerCase();
  if (业务角色 === "partner_admin" || 成员.accountRole === "partner_admin") return "企业管理员";
  if (业务角色 === "channel_technical") return "技术成员";
  if (业务角色 === "channel_sales") return "销售成员";
  const 角色 = String(成员.staffRole || 成员.role || "").trim();
  const 映射: Record<string, string> = {
    staff: "销售成员",
    partner_admin: "企业管理员",
    channel_sales: "销售成员",
    channel_technical: "技术成员",
    sales: "销售成员",
    technical: "技术成员",
  };
  if (!角色) return "成员";
  return 映射[角色.toLowerCase()] || (/^[a-z_]+$/i.test(角色) ? "成员" : 角色);
}

function 产品摘要(证书: 成员证书): string {
  return (证书.products || []).map((产品) => 产品.name).filter(Boolean).join("、") || "未绑定产品";
}

async function 打开证书维护(成员: 渠道成员记录): Promise<void> {
  证书成员.value = 成员;
  新证书表单.certificationTemplateId = "";
  新证书表单.expiresOn = "";
  证书弹窗打开.value = true;
  await 加载成员证书();
}

async function 加载成员证书(): Promise<void> {
  const userId = 证书成员.value?.accountUserId;
  if (!userId) {
    ElMessage.warning("当前成员没有可维护的账号编号，请刷新后重试。");
    return;
  }
  证书加载中.value = true;
  try {
    const [模板结果, 证书结果] = await Promise.all([
      查询证书模板(),
      查询成员证书({ userId }),
    ]);
    证书模板列表.value = 模板结果.items.filter((模板) => 模板.statusCode !== "disabled");
    成员证书列表.value = 证书结果.items;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "读取成员证书失败。");
  } finally {
    证书加载中.value = false;
  }
}

async function 授予成员证书(): Promise<void> {
  const userId = 证书成员.value?.accountUserId;
  if (!userId || !新证书表单.certificationTemplateId) {
    ElMessage.warning("请选择证书模板。");
    return;
  }
  证书提交中.value = true;
  try {
    await 颁发证书(userId, {
      certificationTemplateId: 新证书表单.certificationTemplateId,
      ...(新证书表单.expiresOn ? { expiresOn: 新证书表单.expiresOn } : {}),
    });
    ElMessage.success("证书已授予。");
    新证书表单.certificationTemplateId = "";
    新证书表单.expiresOn = "";
    await 加载成员证书();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "证书授予失败。");
  } finally {
    证书提交中.value = false;
  }
}

async function 调整证书期限(证书: 成员证书): Promise<void> {
  const 目标日期 = window.prompt(
    `请输入「${证书.templateName}」新的到期日（YYYY-MM-DD）`,
    证书.expiresOn || "",
  );
  if (!目标日期) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(目标日期)) {
    ElMessage.warning("到期日格式应为 YYYY-MM-DD。");
    return;
  }
  try {
    await 延期证书(
      证书.id,
      { expiresOn: 目标日期, rowVersion: 证书.rowVersion },
      { rowVersion: 证书.rowVersion, 幂等键: `cert-extend-${Date.now()}` },
    );
    ElMessage.success("证书期限已调整。");
    await 加载成员证书();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "调整证书期限失败。");
  }
}

function 打开编辑证书(证书: 成员证书): void {
  编辑证书对象.value = 证书;
  证书编辑可见.value = true;
}

async function 删除员工证书(证书: 成员证书): Promise<void> {
  if (!是超管.value) return;
  const 原因 = window.prompt(`确认删除「${证书.templateName}」证书，请填写删除原因`, "删除错误证书记录");
  if (!原因) return;
  if (!window.confirm("删除后不可恢复，确认删除该员工的证书记录？")) return;
  try {
    await 删除成员证书(
      证书.id,
      { reason: 原因, rowVersion: 证书.rowVersion },
      { 幂等键: `cert-delete-${Date.now()}` },
    );
    ElMessage.success("证书已删除。");
    await 加载成员证书();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "删除证书失败。");
  }
}

async function 撤销成员证书(证书: 成员证书): Promise<void> {
  const 原因 = window.prompt(`确认撤销「${证书.templateName}」证书，请填写原因`, "区管撤销");
  if (!原因) return;
  try {
    await 撤销证书(
      证书.id,
      { reason: 原因, rowVersion: 证书.rowVersion },
      { rowVersion: 证书.rowVersion, 幂等键: `cert-revoke-${Date.now()}` },
    );
    ElMessage.success("证书已撤销。");
    await 加载成员证书();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "撤销证书失败。");
  }
}

async function 切换成员状态(成员: 渠道成员记录) {
  const 目标状态 = 成员.status === "active" ? "disabled" : "active";
  const 动作 = 目标状态 === "active" ? "启用" : "停用";
  if (!window.confirm(`确认${动作}成员“${成员.name}”吗？`)) return;
  try {
    await 更新渠道成员状态(渠道编号.value, 成员.id, 目标状态);
    ElMessage.success(`成员已${动作}。`);
    await 加载成员();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : `成员${动作}失败。`);
  }
}

async function 重置密码(成员: 渠道成员记录) {
  if (!window.confirm(`确认将成员“${成员.name}”的密码重置为 123456 吗？`)) return;
  try {
    await 重置渠道成员密码(渠道编号.value, 成员.id);
    ElMessage.success("密码已重置为 123456。");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "密码重置失败。");
  }
}

function 状态名称(成员: 渠道成员记录): string {
  if (成员.status === "pending") {
    if (成员.approvalStage === "region_review") return "待区管初审";
    if (成员.approvalStage === "superadmin_review") return "待超管终审";
    return 成员.approvalStageName || "待审批";
  }
  return (
    { active: "正常", disabled: "已停用", rejected: "已驳回" }[成员.status] || 成员.status || "—"
  );
}

function 状态类(status: string): string {
  if (status === "active") return "正常";
  if (status === "pending") return "待审批";
  return "停用";
}

function 可切换状态(成员: 渠道成员记录): boolean {
  return !["pending", "rejected"].includes(成员.status);
}
</script>

<template>
  <section class="成员页">
    <header class="成员页头">
      <div>
        <button class="返回按钮" type="button" @click="路由器.push(返回路径)">
          ← {{ 返回文案 }}
        </button>
        <span class="页面标签">渠道成员维护</span>
        <h1>{{ 渠道名称 }}</h1>
        <p v-if="渠道端模式">维护本企业员工账号；新建和重新提交后先由区管初审，再由超管终审。</p>
        <p v-else>维护企业管理员、销售和技术成员，支持新增、编辑、启停和密码重置。</p>
      </div>
      <div v-if="是渠道企业管理员" class="页头动作">
        <RouterLink
          v-if="!渠道端模式"
          class="次要按钮"
          :to="`/admin/partners/${encodeURIComponent(渠道编号)}/profile`"
        >
          核心档案
        </RouterLink>
        <button class="主按钮" type="button" @click="打开新增成员">+ 新增成员</button>
      </div>
    </header>

    <div v-if="错误" class="错误提示">{{ 错误 }}</div>
    <div class="指标条">
      <article>
        <span>成员总数</span><strong>{{ 成员列表.length }}</strong
        ><small>含企业管理员</small>
      </article>
      <article>
        <span>正常成员</span><strong>{{ 正常成员数 }}</strong
        ><small>可登录参与业务</small>
      </article>
      <article>
        <span>待审批</span><strong>{{ 待审批成员数 }}</strong
        ><small>需完成账号审批</small>
      </article>
      <article>
        <span>停用成员</span><strong>{{ 停用成员数 }}</strong
        ><small>保留历史业务关系</small>
      </article>
    </div>

    <section class="成员面板">
      <div class="成员工具栏">
        <div class="搜索框">
          <span>⌕</span>
          <input v-model="搜索词" placeholder="搜索姓名、账号、电话、邮箱或角色" />
        </div>
        <select v-model="当前状态">
          <option value="">全部状态</option>
          <option value="active">正常</option>
          <option value="pending">待审批</option>
          <option value="disabled">已停用</option>
          <option value="rejected">已驳回</option>
        </select>
        <button class="次要按钮" type="button" @click="加载成员">刷新</button>
      </div>

      <div v-if="加载中" class="加载态">正在加载渠道成员...</div>
      <div v-else class="表格容器">
        <table>
          <thead>
            <tr>
              <th>成员</th>
              <th>登录账号</th>
              <th>联系方式</th>
              <th>成员角色</th>
              <th>账号状态</th>
              <th>所属渠道</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="成员 in 过滤后成员" :key="成员.id">
              <td>
                <div class="成员身份">
                  <span>{{ 成员.name.slice(0, 1) }}</span>
                  <strong>{{ 成员.name }}</strong>
                </div>
              </td>
              <td>{{ 成员.username }}</td>
              <td>
                <strong>{{ 成员.phone || "—" }}</strong
                ><small>{{ 成员.email || "未填写邮箱" }}</small>
              </td>
              <td>{{ 成员角色文本(成员) }}</td>
              <td>
                <span class="状态标签" :class="状态类(成员.status)">{{ 状态名称(成员) }}</span>
                <small v-if="成员.status === 'rejected' && 成员.reviewRemark" class="驳回原因">
                  驳回原因：{{ 成员.reviewRemark }}
                </small>
              </td>
              <td>{{ 成员.partnerName || 渠道名称 }}</td>
              <td>
                <div class="行操作">
                  <button type="button" @click="打开编辑成员(成员)">编辑</button>
                  <button v-if="可维护证书" type="button" @click="打开证书维护(成员)">证书</button>
                  <button v-if="可切换状态(成员)" type="button" @click="切换成员状态(成员)">
                    {{ 成员.status === "active" ? "停用" : "启用" }}
                  </button>
                  <button type="button" @click="重置密码(成员)">重置密码</button>
                </div>
              </td>
            </tr>
            <tr v-if="!过滤后成员.length">
              <td colspan="7"><div class="空态">当前筛选条件下没有成员。</div></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div v-if="弹窗打开" class="弹窗遮罩" @click.self="弹窗打开 = false">
      <section class="成员弹窗">
        <header>
          <div>
            <h2>{{ 编辑中 ? "编辑渠道成员" : "新增渠道成员" }}</h2>
            <p>账号权限和成员职责由成员角色控制。</p>
          </div>
          <button type="button" @click="弹窗打开 = false">×</button>
        </header>
        <div class="弹窗表单">
          <label><span>姓名 *</span><input v-model="表单.name" /></label>
          <label
            ><span>登录账号 *</span><input v-model="表单.username" :disabled="Boolean(编辑中)"
          /></label>
          <label><span>联系电话</span><input v-model="表单.phone" /></label>
          <label><span>邮箱</span><input v-model="表单.email" /></label>
          <label>
            <span>成员职责</span>
            <select v-model="表单.businessRoleCode">
              <option value="channel_sales">销售成员</option>
              <option value="channel_technical">技术成员</option>
              <option v-if="!渠道端模式" value="partner_admin">企业管理员</option>
            </select>
          </label>
          <label><span>岗位名称</span><input v-model="表单.role" /></label>
          <label v-if="!编辑中" class="全宽"
            ><span>初始密码</span><input v-model="表单.password"
          /></label>
        </div>
        <footer>
          <button class="次要按钮" type="button" @click="弹窗打开 = false">取消</button>
          <button class="主按钮" type="button" :disabled="提交中" @click="保存成员">
            {{ 提交中 ? "保存中..." : "保存成员" }}
          </button>
        </footer>
      </section>
    </div>

    <div v-if="证书弹窗打开" class="弹窗遮罩" @click.self="证书弹窗打开 = false">
      <section class="成员弹窗 证书维护弹窗">
        <header>
          <div>
            <h2>证书维护 · {{ 证书成员?.name }}</h2>
            <p>区管/超管可授予证书并调整期限；售前、售后、产品等分类由证书模板决定。</p>
          </div>
          <button type="button" @click="证书弹窗打开 = false">×</button>
        </header>
        <div class="弹窗表单">
          <div class="证书授予行">
            <label
              ><span>新增证书</span>
              <select v-model="新证书表单.certificationTemplateId">
                <option value="">请选择证书模板</option>
                <option v-for="模板 in 证书模板列表" :key="模板.id" :value="模板.id">
                  {{ 模板.templateName }}（{{ 等级文本(模板.certificationLevel) }}）
                </option>
              </select>
            </label>
            <label
              ><span>到期日期</span><input v-model="新证书表单.expiresOn" type="date" placeholder="可留空"
            /></label>
            <button
              class="主按钮"
              type="button"
              :disabled="证书提交中 || !新证书表单.certificationTemplateId"
              @click="授予成员证书"
            >
              {{ 证书提交中 ? "处理中..." : "授予" }}
            </button>
          </div>
          <div v-if="证书加载中" class="空态 证书空态">正在读取证书...</div>
          <div v-else-if="成员证书列表.length" class="证书清单">
            <article v-for="证书 in 成员证书列表" :key="证书.id" class="证书条目">
              <div>
                <strong>{{ 证书.templateName }}</strong>
                <span class="证书分类">{{ 证书体系文本(证书) }}</span>
                <p>{{ 产品摘要(证书) }}</p>
                <p class="证书编号">证书编号：{{ 证书.certificateNo || "待发证" }}</p>
                <small
                  >颁发 {{ 日期文本(证书.issuedOn) }} · 到期
                  {{ 证书.expiresOn ? 日期文本(证书.expiresOn) : "长期有效" }} ·
                  {{ 发证状态文本(证书.issueStatusCode) }} ·
                  {{ 证书.statusCode === "active" ? "有效" : 证书.statusCode === "revoked" ? "已撤销" : 证书.statusCode === "pending" ? "待发证" : "已过期" }}
                  <template v-if="证书.examWrittenScore != null || 证书.examInterviewScore != null">
                    · 笔试 {{ 证书.examWrittenScore ?? "—" }} / 面试
                    {{ 证书.examInterviewScore ?? "—" }}
                  </template>
                  <template v-if="证书.issueBatch"> · {{ 证书.issueBatch }}</template>
                </small
                >
              </div>
              <div class="证书操作">
                <button v-if="证书.statusCode !== 'revoked'" type="button" @click="打开编辑证书(证书)">
                  编辑
                </button>
                <template v-if="证书.statusCode === 'active'">
                  <button type="button" @click="调整证书期限(证书)">调整期限</button>
                  <button type="button" class="危险" @click="撤销成员证书(证书)">撤销</button>
                </template>
                <button v-if="是超管" type="button" class="危险" @click="删除员工证书(证书)">
                  删除
                </button>
              </div>
            </article>
          </div>
          <div v-else class="空态 证书空态">该成员暂无证书。</div>
        </div>
        <footer>
          <button class="次要按钮" type="button" @click="证书弹窗打开 = false">关闭</button>
        </footer>
      </section>
    </div>

    <CertificateEditDialog
      v-model:可见="证书编辑可见"
      :证书="编辑证书对象"
      :模板列表="证书模板列表"
      @已保存="加载成员证书"
    />
  </section>
</template>

<style scoped>
.成员页 {
  display: grid;
  min-width: 0;
  width: 100%;
  gap: 18px;
  color: #172b4d;
  overflow-x: hidden;
}
.成员弹窗.证书维护弹窗 {
  width: min(900px, 94vw);
}
.证书授予行 {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) 180px auto;
  align-items: end;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid #e6edf5;
  grid-column: 1 / -1;
}
.证书清单 {
  display: grid;
  gap: 8px;
  max-height: 440px;
  overflow-y: auto;
  grid-column: 1 / -1;
}
.证书空态 {
  grid-column: 1 / -1;
}
.证书条目 {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid #e2ebf4;
  border-radius: 8px;
  background: #fbfdff;
}
.证书条目 strong {
  color: #22384f;
}
.证书条目 p,
.证书条目 small {
  margin: 4px 0 0;
  color: #71869b;
  font-size: 12px;
}
.证书分类 {
  margin-left: 8px;
  padding: 2px 7px;
  border-radius: 999px;
  background: #edf4ff;
  color: #2f69ed;
  font-size: 12px;
}
.证书操作 {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.证书操作 button {
  border: 0;
  background: transparent;
  color: #2f69ed;
  cursor: pointer;
}
.证书操作 button.危险 {
  color: #d64545;
}
@media (max-width: 720px) {
  .证书授予行 {
    grid-template-columns: 1fr;
  }
  .证书条目 {
    flex-direction: column;
  }
}
.成员页头 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 22px 24px;
  border: 1px solid #dce7f3;
  border-radius: 12px;
  background: linear-gradient(120deg, #fff, #f3f8ff);
}
.页面标签 {
  color: #2f69ed;
  font-size: 11px;
  font-weight: 700;
}
.成员页头 h1 {
  margin: 7px 0 5px;
  font-size: 22px;
}
.成员页头 p {
  margin: 0;
  color: #60748c;
  font-size: 11px;
}
.页头动作 {
  display: flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
}
.主按钮,
.次要按钮 {
  min-height: 38px;
  padding: 0 15px;
  border-radius: 8px;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.主按钮 {
  border: 0;
  color: #fff;
  background: #2367d1;
}
.次要按钮 {
  border: 1px solid #d2e0f0;
  color: #425b76;
  background: #fff;
}
.错误提示 {
  padding: 12px 14px;
  border: 1px solid #f0c4c4;
  border-radius: 8px;
  color: #a72f2f;
  background: #fff2f2;
}
.指标条 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.指标条 article {
  display: grid;
  gap: 5px;
  padding: 17px 18px;
  border: 1px solid #dce7f3;
  border-radius: 10px;
  background: #fff;
}
.指标条 span,
.指标条 small {
  color: #74869b;
  font-size: 11px;
}
.指标条 strong {
  font-size: 23px;
  font-variant-numeric: tabular-nums;
}
.成员面板 {
  overflow: hidden;
  border: 1px solid #dce7f3;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 8px 24px rgba(35, 69, 115, 0.05);
}
.成员工具栏 {
  display: grid;
  grid-template-columns: minmax(280px, 1fr) 160px auto;
  gap: 10px;
  padding: 15px 16px;
  border-bottom: 1px solid #e6edf6;
  background: #f8fbff;
}
.搜索框 {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 11px;
  border: 1px solid #d5e1ee;
  border-radius: 8px;
  background: #fff;
}
.搜索框 span {
  color: #7b8da2;
}
.搜索框 input {
  flex: 1;
  min-width: 0;
  height: 38px;
  border: 0;
  outline: 0;
  font: inherit;
}
select,
input {
  width: 100%;
  min-height: 38px;
  padding: 8px 10px;
  border: 1px solid #d5e1ee;
  border-radius: 8px;
  color: #34495f;
  background: #fff;
  font: inherit;
  outline: 0;
}
.表格容器 {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  padding: 12px 14px;
  color: #667991;
  background: #f7f9fc;
  font-size: 11px;
  text-align: left;
  white-space: nowrap;
}
td {
  padding: 14px;
  border-top: 1px solid #eaf0f7;
  color: #40556c;
  font-size: 11px;
  vertical-align: middle;
}
td > small {
  display: block;
  margin-top: 4px;
  color: #8594a6;
}
.成员身份 {
  display: flex;
  align-items: center;
  gap: 10px;
}
.成员身份 > span {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: 9px;
  color: #1557d6;
  background: #eaf3ff;
  font-weight: 700;
}
.状态标签 {
  display: inline-flex;
  min-height: 24px;
  align-items: center;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.状态标签.正常 {
  color: #1c7854;
  background: #e5f7ee;
}
.状态标签.待审批 {
  color: #9a630b;
  background: #fff4da;
}
.状态标签.停用 {
  color: #697789;
  background: #edf1f5;
}
.驳回原因 {
  display: block;
  max-width: 180px;
  margin-top: 4px;
  color: #b42318;
  font-size: 10px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.行操作 {
  display: flex;
  gap: 8px;
  white-space: nowrap;
}
.行操作 button {
  padding: 0;
  border: 0;
  color: #2768cf;
  background: transparent;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.加载态,
.空态 {
  padding: 42px;
  color: #75869a;
  text-align: center;
}
.弹窗遮罩 {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(18, 33, 55, 0.42);
  backdrop-filter: blur(4px);
}
.成员弹窗 {
  width: min(680px, 96vw);
  overflow: hidden;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 24px 70px rgba(15, 32, 60, 0.24);
}
.成员弹窗 header,
.成员弹窗 footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid #e7eef6;
}
.成员弹窗 footer {
  justify-content: flex-end;
  border-top: 1px solid #e7eef6;
  border-bottom: 0;
}
.成员弹窗 h2 {
  margin: 0;
  font-size: 16px;
}
.成员弹窗 p {
  margin: 5px 0 0;
  color: #75869a;
  font-size: 11px;
}
.成员弹窗 header button {
  width: 32px;
  height: 32px;
  border: 0;
  color: #75869a;
  background: #f2f5f9;
  font-size: 20px;
  cursor: pointer;
}
.弹窗表单 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  padding: 20px;
}
.弹窗表单 label {
  display: grid;
  gap: 7px;
  color: #425970;
  font-size: 11px;
  font-weight: 700;
}
.弹窗表单 .全宽 {
  grid-column: 1 / -1;
}
</style>
