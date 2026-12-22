<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";

import {
  保存内部Crm区管映射,
  保存内部Crm集成账号,
  type 内部Crm区管映射项,
  type 内部Crm同步概览,
  type 内部Crm同步记录项,
  type 内部Crm目录用户,
  更新内部Crm同步状态,
  请求刷新内部Crm用户目录,
  读取内部Crm同步概览,
  读取内部Crm用户目录,
  重试内部Crm同步记录,
} from "../../api/internal-crm-sync-client.js";
import { 日期时间文本 } from "../../shared/format/business-format.js";
import {
  type 内部Crm映射草稿行 as 映射行,
  可以填入唯一候选,
  唯一内部Crm候选,
  映射有未保存变更,
} from "./internal-crm-mapping-draft.js";

const 加载中 = ref(true);
const 操作中 = ref(false);
const 错误 = ref("");
const 概览 = ref<内部Crm同步概览 | null>(null);
const 映射行列表 = ref<映射行[]>([]);
const 筛选 = reactive({ entityType: "", statusCode: "", keyword: "", page: 1, pageSize: 20 });
const 目录筛选 = reactive({ keyword: "", page: 1, pageSize: 20 });
const 目录数据 = ref<内部Crm目录用户[]>([]);
const 目录分页 = ref({ 页码: 1, 每页: 20, 总数: 0 });
const 目录加载中 = ref(false);
const 目录同步中 = ref(false);
const 凭据表单 = reactive({ username: "", password: "", confirmPassword: "" });
let 凭据表单已初始化 = false;

const 暂停中 = computed(() => Boolean(概览.value?.运行状态.paused));
const 同步开关文本 = computed(() => {
  if (!概览.value?.运行条件.businessSyncEnabled) return "未启用";
  return 暂停中.value ? "已关闭" : "已开启";
});
const 凭据状态 = computed(() => 概览.value?.凭据状态 || null);
const 凭据可编辑 = computed(() => Boolean(凭据状态.value?.credentialEditable));
const 凭据来源文本 = computed(() => {
  if (凭据状态.value?.source === "database") return "页面配置";
  if (凭据状态.value?.source === "environment") return "环境变量";
  return "未配置";
});

const 同步运行状态文本 = computed(() => {
  if (!概览.value?.运行条件.workerEnabled) return "任务进程未启动";
  if (!概览.value.运行条件.businessSyncEnabled) return "仅用户目录同步";
  if (暂停中.value) return "业务同步已暂停";
  return "运行中";
});

const 运行提示 = computed(() => {
  const 条件 = 概览.value?.运行条件;
  if (!条件) return [];
  const 提示: string[] = [];
  if (!条件.workerEnabled) 提示.push("内部 CRM 同步任务进程未启用。");
  if (!条件.baseUrlConfigured) 提示.push("未配置内部 CRM 地址。");
  if (!条件.accountConfigured || !条件.passwordConfigured)
    提示.push("未配置内部 CRM 集成账号或密码。");
  return 提示;
});

const 总页数 = computed(() => {
  const 分页 = 概览.value?.记录.分页;
  return Math.max(1, Math.ceil(Number(分页?.总数 || 0) / Number(分页?.每页 || 20)));
});

const 目录总页数 = computed(() =>
  Math.max(1, Math.ceil(Number(目录分页.value.总数 || 0) / Number(目录分页.value.每页 || 20))),
);

const 已匹配区管数 = computed(
  () => 映射行列表.value.filter((项) => Boolean(项.internalCrmUserId)).length,
);

const 唯一匹配数 = computed(() => 映射行列表.value.filter((项) => 可以填入唯一候选(项)).length);
const 待保存映射数 = computed(() => 映射行列表.value.filter((项) => 映射有未保存变更(项)).length);

onMounted(() => void 加载());

async function 加载(): Promise<void> {
  加载中.value = true;
  错误.value = "";
  try {
    const [概览结果, 目录结果] = await Promise.all([
      读取内部Crm同步概览(筛选),
      读取内部Crm用户目录(目录筛选),
    ]);
    概览.value = 概览结果;
    映射行列表.value = 概览结果.区管映射.map((映射) => 构造映射行(映射));
    目录数据.value = 目录结果.数据;
    目录分页.value = 目录结果.分页;
    if (!凭据表单已初始化) {
      凭据表单.username = 概览结果.凭据状态.username;
      凭据表单已初始化 = true;
    }
  } catch (异常) {
    错误.value = 异常 instanceof Error ? 异常.message : "内部 CRM 同步记录加载失败。";
  } finally {
    加载中.value = false;
  }
}

async function 加载目录(): Promise<void> {
  目录加载中.value = true;
  try {
    const 结果 = await 读取内部Crm用户目录(目录筛选);
    目录数据.value = 结果.数据;
    目录分页.value = 结果.分页;
    if (概览.value) 概览.value.目录状态 = 结果.状态;
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "内部 CRM 用户目录加载失败。");
  } finally {
    目录加载中.value = false;
  }
}

function 实体名称(类型: string): string {
  return 类型 === "customer" ? "最终客户" : 类型 === "opportunity" ? "商机" : 类型;
}

function 状态名称(代码: string): string {
  return (
    {
      pending: "排队中",
      processing: "同步中",
      succeeded: "已送达",
      failed: "同步失败",
      manual: "待人工处理",
    }[代码] ||
    代码 ||
    "未知"
  );
}

function 内部状态名称(代码: string): string {
  return (
    {
      pending_submit: "待发起",
      applying: "待内部审批",
      approved: "内部已通过",
      rejected: "内部已驳回",
      created: "内部已创建",
    }[代码] || 代码
  );
}

function 尝试状态名称(代码: string): string {
  return (
    {
      succeeded: "成功",
      failed: "失败",
      manual: "转人工",
    }[代码] ||
    代码 ||
    "未知"
  );
}

function 构造映射行(项: 内部Crm区管映射项): 映射行 {
  return {
    ...项,
    选中候选编号: "",
    草稿: {
      internalCrmUserId: 项.internalCrmUserId,
      internalCrmUsername: 项.internalCrmUsername,
      internalCrmDepartmentId: 项.internalCrmDepartmentId,
      statusCode: 项.statusCode === "disabled" ? "disabled" : "active",
    },
  };
}

function 应用最新映射(项: 映射行, 最新映射: 内部Crm区管映射项): void {
  const 最新行 = 构造映射行(最新映射);
  项.internalCrmUserId = 最新行.internalCrmUserId;
  项.internalCrmUsername = 最新行.internalCrmUsername;
  项.internalCrmDepartmentId = 最新行.internalCrmDepartmentId;
  项.statusCode = 最新行.statusCode;
  项.草稿 = 最新行.草稿;
  项.internalCrmDirectoryUser =
    项.internalCrmCandidates?.find(
      (候选) => 候选.internalCrmUserId === 项.草稿.internalCrmUserId,
    ) || null;
}

function 填入候选(项: 映射行): void {
  const 候选 = 项.internalCrmCandidates?.find((用户) => 用户.internalCrmUserId === 项.选中候选编号);
  if (!候选) {
    ElMessage.warning("请先选择一个同名候选。");
    return;
  }
  项.草稿.internalCrmUserId = 候选.internalCrmUserId;
  项.草稿.internalCrmUsername = 候选.displayName;
  项.草稿.internalCrmDepartmentId = 候选.departmentId;
  项.internalCrmDirectoryUser = 候选;
  ElMessage.info("已填入候选信息，请核对后点击保存。");
}

function 默认值文本(值: Record<string, unknown>): string {
  const 项 = Object.entries(值 || {});
  return 项.length ? 项.map(([键, 内容]) => `${键}=${String(内容)}`).join("；") : "无";
}

async function 保存映射(项: 映射行): Promise<void> {
  if (!项.草稿.internalCrmUserId.trim()) {
    ElMessage.warning("请输入内部 CRM 用户编号。");
    return;
  }
  操作中.value = true;
  try {
    const 结果 = await 保存内部Crm区管映射(项.userId, 项.草稿);
    const 最新映射 = 结果.items.find((映射) => 映射.userId === 项.userId);
    if (最新映射) 应用最新映射(项, 最新映射);
    ElMessage.success("区管内部 CRM 映射已保存。");
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "映射保存失败。");
  } finally {
    操作中.value = false;
  }
}

async function 保存集成账号(): Promise<void> {
  if (!概览.value) return;
  if (!凭据可编辑.value) {
    ElMessage.warning("部署层未配置内部 CRM 凭据加密密钥，当前不能在页面保存账号。");
    return;
  }
  const 用户名 = 凭据表单.username.trim();
  if (!用户名) {
    ElMessage.warning("请输入内部 CRM 集成账号。");
    return;
  }
  if (凭据表单.password !== 凭据表单.confirmPassword) {
    ElMessage.warning("两次输入的密码不一致。");
    return;
  }
  const 可沿用现有密码 =
    概览.value.凭据状态.source === "database" &&
    概览.value.凭据状态.passwordConfigured &&
    !概览.value.凭据状态.needsReconfigure;
  if (!凭据表单.password && !可沿用现有密码) {
    ElMessage.warning("请填写内部 CRM 集成密码。");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `保存后将使用内部 CRM 账号“${用户名}”，任务进程会在数秒内自动切换，是否继续？`,
      "保存内部 CRM 集成账号",
      {
        type: "warning",
        confirmButtonText: "保存账号",
        cancelButtonText: "取消",
      },
    );
  } catch {
    return;
  }
  操作中.value = true;
  try {
    const 结果 = await 保存内部Crm集成账号({
      username: 用户名,
      ...(凭据表单.password ? { password: 凭据表单.password } : {}),
    });
    概览.value.凭据状态 = 结果.凭据状态;
    概览.value.运行条件 = {
      ...概览.value.运行条件,
      accountConfigured: Boolean(结果.凭据状态.username),
      passwordConfigured: 结果.凭据状态.passwordConfigured,
      credentialSource: 结果.凭据状态.source,
      credentialEditable: 结果.凭据状态.credentialEditable,
      credentialError: 结果.凭据状态.credentialError,
    };
    凭据表单.username = 结果.凭据状态.username;
    凭据表单.password = "";
    凭据表单.confirmPassword = "";
    凭据表单已初始化 = true;
    ElMessage.success("账号已保存；请点击“手动同步内部 CRM 用户”更新区管候选。");
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "保存内部 CRM 集成账号失败。");
  } finally {
    操作中.value = false;
  }
}

function 填入唯一匹配(): void {
  let 填入数 = 0;
  let 冲突数 = 0;
  for (const 项 of 映射行列表.value) {
    const 候选 = 唯一内部Crm候选(项);
    if (!候选) continue;
    const 当前编号 = 项.草稿.internalCrmUserId.trim();
    if (当前编号 && 当前编号 !== 候选.internalCrmUserId) {
      冲突数 += 1;
      continue;
    }
    if (
      当前编号 === 候选.internalCrmUserId &&
      项.草稿.internalCrmUsername === 候选.displayName &&
      项.草稿.internalCrmDepartmentId === 候选.departmentId
    ) {
      continue;
    }
    项.草稿.internalCrmUserId = 候选.internalCrmUserId;
    项.草稿.internalCrmUsername = 候选.displayName;
    项.草稿.internalCrmDepartmentId = 候选.departmentId;
    项.internalCrmDirectoryUser = 候选;
    填入数 += 1;
  }
  const 未匹配数 = 映射行列表.value.filter((项) => !项.internalCrmCandidates?.length).length;
  if (填入数) {
    ElMessage.success(
      `已填入 ${填入数} 个唯一匹配候选，请核对后点击“保存全部映射”。${未匹配数 ? `另有 ${未匹配数} 个区管未匹配。` : ""}${冲突数 ? ` ${冲突数} 个区管已有不同手工映射，未覆盖。` : ""}`,
    );
  } else if (冲突数) {
    ElMessage.warning(`没有可填入的唯一候选；${冲突数} 个区管已有不同手工映射，未覆盖。`);
  } else if (未匹配数) {
    ElMessage.warning("没有可填入的唯一匹配候选，请先手动同步内部 CRM 用户或手工填写。");
  } else {
    ElMessage.info("当前没有需要填入的新候选。");
  }
}

async function 保存全部映射(): Promise<void> {
  const 待保存 = 映射行列表.value.filter((项) => 映射有未保存变更(项));
  if (!待保存.length) {
    ElMessage.info("没有需要保存的映射变更。");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将保存 ${待保存.length} 个区管的内部 CRM 映射，是否继续？`,
      "保存全部区管映射",
      {
        type: "warning",
        confirmButtonText: "保存全部",
        cancelButtonText: "取消",
      },
    );
  } catch {
    return;
  }
  操作中.value = true;
  let 成功数 = 0;
  let 首个错误 = "";
  try {
    for (const 项 of 待保存) {
      try {
        const 结果 = await 保存内部Crm区管映射(项.userId, 项.草稿);
        const 最新映射 = 结果.items.find((映射) => 映射.userId === 项.userId);
        if (最新映射) 应用最新映射(项, 最新映射);
        成功数 += 1;
      } catch (异常) {
        if (!首个错误) 首个错误 = 异常 instanceof Error ? 异常.message : "映射保存失败。";
      }
    }
    if (成功数 === 待保存.length) {
      ElMessage.success(`已保存 ${成功数} 个区管内部 CRM 映射。`);
    } else {
      ElMessage.warning(`已保存 ${成功数} 个，失败 ${待保存.length - 成功数} 个。${首个错误}`);
    }
    await 加载();
  } finally {
    操作中.value = false;
  }
}

async function 等待用户目录同步完成(原同步时间: string | null): Promise<boolean> {
  const 截止时间 = Date.now() + 120_000;
  while (Date.now() < 截止时间) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    try {
      const 结果 = await 读取内部Crm用户目录({ page: 1, pageSize: 目录筛选.pageSize });
      if (概览.value) 概览.value.目录状态 = 结果.状态;
      if (结果.状态.syncError) return false;
      if (结果.状态.syncedAt && 结果.状态.syncedAt !== 原同步时间) return true;
    } catch {
      // 轮询期间遇到瞬时接口异常时继续等待，最终由超时兜底。
    }
  }
  return false;
}

async function 刷新用户目录(): Promise<void> {
  if (!概览.value) return;
  const 原同步时间 = 概览.value.目录状态.syncedAt;
  操作中.value = true;
  目录同步中.value = true;
  try {
    const 结果 = await 请求刷新内部Crm用户目录();
    if (概览.value) 概览.value.目录状态 = 结果.状态;
    if (!概览.value?.运行条件.workerEnabled) {
      ElMessage.warning("已记录刷新请求，但内部 CRM 任务进程未启用，启动后会自动拉取。");
      return;
    }
    ElMessage.info("已提交内部 CRM 用户目录刷新请求，正在同步，请稍候…");
    const 完成 = await 等待用户目录同步完成(原同步时间);
    await 加载();
    if (!完成) {
      const 失败原因 = 概览.value?.目录状态.syncError;
      ElMessage.warning(
        失败原因
          ? `内部 CRM 用户目录同步失败：${失败原因}`
          : "内部 CRM 用户目录同步尚未完成，请稍后点击“刷新”查看结果。",
      );
      return;
    }
    ElMessage.success(
      `内部 CRM 用户目录同步完成：共 ${概览.value?.目录状态.total || 0} 个用户，已匹配 ${已匹配区管数.value} / ${映射行列表.value.length} 个区管。`,
    );
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "提交用户目录刷新失败。");
  } finally {
    操作中.value = false;
    目录同步中.value = false;
  }
}

function 查询目录(): void {
  目录筛选.page = 1;
  void 加载目录();
}

function 翻目录页(增量: number): void {
  目录筛选.page = Math.max(1, 目录筛选.page + 增量);
  void 加载目录();
}

async function 切换同步状态(): Promise<void> {
  if (!概览.value) return;
  操作中.value = true;
  try {
    if (暂停中.value) {
      await ElMessageBox.confirm(
        "恢复后任务进程将重新领取待同步记录，是否继续？",
        "恢复内部 CRM 同步",
        {
          type: "warning",
          confirmButtonText: "恢复同步",
          cancelButtonText: "取消",
        },
      );
      const 结果 = await 更新内部Crm同步状态(false, "");
      概览.value.运行状态 = 结果.运行状态;
      ElMessage.success("内部 CRM 同步已恢复。");
    } else {
      const 结果 = await ElMessageBox.prompt(
        "请输入暂停原因，便于其他管理员知悉。",
        "暂停内部 CRM 同步",
        {
          confirmButtonText: "确认暂停",
          cancelButtonText: "取消",
          inputPlaceholder: "例如：内部 CRM 维护窗口",
          inputValidator: (值) => Boolean(String(值 || "").trim()) || "请填写暂停原因。",
        },
      );
      const 响应 = await 更新内部Crm同步状态(true, String(结果.value || "").trim());
      概览.value.运行状态 = 响应.运行状态;
      ElMessage.success("内部 CRM 同步已暂停。");
    }
    await 加载();
  } catch (异常) {
    if (异常 === "cancel" || 异常 === "close") return;
    ElMessage.error(异常 instanceof Error ? 异常.message : "运行状态切换失败。");
  } finally {
    操作中.value = false;
  }
}

async function 重试(项: 内部Crm同步记录项): Promise<void> {
  操作中.value = true;
  try {
    await 重试内部Crm同步记录(项.id);
    ElMessage.success("已重新加入同步队列。");
    await 加载();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "重试失败。");
  } finally {
    操作中.value = false;
  }
}

function 查询(): void {
  筛选.page = 1;
  void 加载();
}
</script>

<template>
  <section class="internal-crm-page">
    <header class="页面头">
      <div>
        <h1>内部 CRM 同步</h1>
        <p>查看 V3 客户报备、商机向内部联软 CRM 的同步状态、内部编号、区管映射和失败补偿。</p>
      </div>
      <div class="页面操作">
        <button type="button" class="按钮" :disabled="加载中" @click="加载">刷新</button>
        <button
          type="button"
          class="按钮"
          :class="{ 危险按钮: !暂停中 }"
          :disabled="操作中 || 加载中 || !概览 || !概览.运行条件.businessSyncEnabled"
          @click="切换同步状态"
        >
          {{ 暂停中 ? "恢复同步" : "暂停同步" }}
        </button>
      </div>
    </header>

    <div v-if="暂停中" class="提示条 暂停条">
      <strong>同步任务已暂停</strong>
      <span>
        {{ 概览?.运行状态.pauseReason || "未填写暂停原因" }}
        <template v-if="概览?.运行状态.updatedAt">
          · {{ 概览?.运行状态.updatedByName || "超级管理员" }} 于
          {{ 日期时间文本(概览?.运行状态.updatedAt) }} 操作
        </template>
      </span>
    </div>
    <div v-if="运行提示.length" class="提示条">
      <strong>运行前置未满足</strong>
      <span>{{ 运行提示.join("；") }}</span>
    </div>
    <div v-if="错误" class="错误条">{{ 错误 }}</div>

    <section v-if="概览" class="卡片 开关卡片">
      <header>
        <div>
          <h2>同步开关与运行条件</h2>
          <span>页面开关只控制客户/商机业务同步；用户目录同步独立按周期运行，也可手动触发。</span>
        </div>
        <strong class="开关状态" :class="{ 已关闭: 暂停中 }">{{ 同步运行状态文本 }}</strong>
      </header>
      <div class="开关条件">
        <div>
          <span>页面同步开关（业务记录）</span><strong>{{ 同步开关文本 }}</strong>
        </div>
        <div>
          <span>任务进程</span
          ><strong>{{ 概览.运行条件.workerEnabled ? "已启用" : "未启用" }}</strong>
        </div>
        <div>
          <span>用户目录同步</span>
          <strong>{{
            概览.运行条件.workerEnabled
              ? `已启用（每 ${概览.运行条件.directorySyncIntervalHours} 小时自动）`
              : "未启用"
          }}</strong>
        </div>
        <div>
          <span>客户/商机业务同步</span>
          <strong>{{ 概览.运行条件.businessSyncEnabled ? "已启用" : "已关闭" }}</strong>
        </div>
        <div>
          <span>内部 CRM 地址</span
          ><strong>{{ 概览.运行条件.baseUrlConfigured ? "已配置" : "未配置" }}</strong>
        </div>
        <div>
          <span>集成账号</span
          ><strong>{{ 概览.运行条件.accountConfigured ? "已配置" : "未配置" }}</strong>
        </div>
        <div>
          <span>集成密码</span
          ><strong>{{ 概览.运行条件.passwordConfigured ? "已配置" : "未配置" }}</strong>
        </div>
      </div>
      <p class="说明">
        环境变量 INTERNAL_CRM_DIRECTORY_SYNC_ENABLED 启用后，任务进程会独立定时同步内部 CRM
        用户目录；INTERNAL_CRM_SYNC_ENABLED
        控制客户/商机业务记录同步。页面暂停只影响业务记录同步，不影响用户目录刷新。
      </p>
    </section>

    <section v-if="概览" class="卡片 账号卡片">
      <header>
        <div>
          <h2>内部 CRM 集成账号</h2>
          <span>
            当前来源：{{ 凭据来源文本 }}
            <template v-if="概览.凭据状态.configuredAt">
              · {{ 概览.凭据状态.configuredBy || "超级管理员" }} 于
              {{ 日期时间文本(概览.凭据状态.configuredAt) }} 修改
            </template>
          </span>
        </div>
        <strong
          class="账号状态"
          :class="{ 未配置: !概览.运行条件.accountConfigured || !概览.运行条件.passwordConfigured }"
        >
          {{
            概览.运行条件.accountConfigured && 概览.运行条件.passwordConfigured
              ? "账号已配置"
              : "账号未配置"
          }}
        </strong>
      </header>
      <div v-if="概览.凭据状态.credentialError" class="提示条">
        <strong>账号配置提示</strong><span>{{ 概览.凭据状态.credentialError }}</span>
      </div>
      <div v-if="!凭据可编辑" class="提示条">
        <strong>页面修改未启用</strong>
        <span>
          部署层未配置
          INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY，当前只能使用环境变量账号；配置加密密钥后可在页面保存账号。
        </span>
      </div>
      <div class="账号表单">
        <label>
          <span>内部 CRM 地址（部署配置）</span>
          <input :value="概览.凭据状态.baseUrl || '未配置'" readonly />
        </label>
        <label>
          <span>集成账号</span>
          <input
            v-model.trim="凭据表单.username"
            :disabled="!凭据可编辑"
            placeholder="例如 crmadmin@leagsoft.com"
            autocomplete="username"
          />
        </label>
        <label>
          <span>集成密码</span>
          <input
            v-model="凭据表单.password"
            type="password"
            :disabled="!凭据可编辑"
            :placeholder="
              概览.凭据状态.source === 'database' &&
              概览.凭据状态.passwordConfigured &&
              !概览.凭据状态.needsReconfigure
                ? '留空表示沿用页面已保存密码'
                : '请输入内部 CRM 密码'
            "
            autocomplete="new-password"
          />
        </label>
        <label>
          <span>确认密码</span>
          <input
            v-model="凭据表单.confirmPassword"
            type="password"
            :disabled="!凭据可编辑"
            placeholder="再次输入新密码"
            autocomplete="new-password"
          />
        </label>
      </div>
      <div class="账号操作">
        <button type="button" :disabled="操作中 || 加载中 || !凭据可编辑" @click="保存集成账号">
          保存集成账号
        </button>
        <span class="说明">
          密码使用部署加密密钥加密保存，页面不会回显；保存后任务进程会在数秒内自动使用新账号。
        </span>
      </div>
    </section>

    <div v-if="概览" class="统计栏">
      <div>
        <span>总数</span><strong>{{ 概览.统计.总数 }}</strong>
      </div>
      <div>
        <span>排队中</span><strong>{{ 概览.统计.排队中 }}</strong>
      </div>
      <div>
        <span>同步中</span><strong>{{ 概览.统计.同步中 }}</strong>
      </div>
      <div>
        <span>已送达</span><strong>{{ 概览.统计.已送达 }}</strong>
      </div>
      <div>
        <span>同步失败</span><strong>{{ 概览.统计.同步失败 }}</strong>
      </div>
      <div>
        <span>待人工处理</span><strong>{{ 概览.统计.待人工处理 }}</strong>
      </div>
    </div>

    <section class="卡片">
      <header>
        <div>
          <h2>内部 CRM 用户目录</h2>
          <span>
            共 {{ 概览?.目录状态.total || 0 }} 个用户，可用 {{ 概览?.目录状态.usable || 0 }} 个
            <template v-if="概览?.目录状态.syncedAt">
              · 最近同步 {{ 日期时间文本(概览?.目录状态.syncedAt || "") }}
            </template>
            <template v-else> · 尚未同步</template>
          </span>
        </div>
        <div class="目录操作">
          <button type="button" :disabled="操作中 || 加载中 || 目录同步中" @click="刷新用户目录">
            {{ 目录同步中 ? "正在同步…" : "手动同步内部 CRM 用户" }}
          </button>
        </div>
      </header>
      <div v-if="概览?.目录状态.requestedAt" class="提示条 轻提示">
        <strong>已请求刷新</strong>
        <span>任务进程将拉取最新内部 CRM 用户目录；如任务进程未启用，需先完成部署配置。</span>
      </div>
      <div v-if="概览?.目录状态.syncError" class="错误条">
        <strong>目录同步失败</strong><span>{{ 概览?.目录状态.syncError }}</span>
      </div>
      <p class="说明">
        用户目录默认每
        {{ 概览?.运行条件.directorySyncIntervalHours || 6 }} 小时自动同步一次；点击“手动同步内部 CRM
        用户”会立即拉取内部 CRM
        全部用户、部门、部门编号和可用状态，并自动执行区管匹配。只缓存区管映射所需的最少字段，不保存手机号、OTP
        密钥等敏感字段。
      </p>
      <form class="筛选" @submit.prevent="查询目录">
        <input v-model.trim="目录筛选.keyword" placeholder="姓名、内部 CRM 用户编号、邮箱或部门" />
        <button type="submit" :disabled="目录加载中">搜索用户</button>
      </form>
      <div v-if="目录加载中" class="空态">正在加载内部 CRM 用户目录…</div>
      <div v-else class="表格滚动">
        <table class="目录表">
          <thead>
            <tr>
              <th>姓名</th>
              <th>内部 CRM 用户编号</th>
              <th>邮箱</th>
              <th>部门编号</th>
              <th>部门</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="用户 in 目录数据" :key="用户.internalCrmUserId">
              <td>{{ 用户.displayName }}</td>
              <td>{{ 用户.internalCrmUserId }}</td>
              <td>{{ 用户.email || "—" }}</td>
              <td>{{ 用户.departmentId || "—" }}</td>
              <td>{{ 用户.departmentName || "—" }}</td>
              <td>{{ 用户.usable ? "可用" : "停用" }}</td>
            </tr>
            <tr v-if="!目录数据.length">
              <td colspan="6" class="空态">暂无目录数据，请先手动同步内部 CRM 用户。</td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="分页">
        <button type="button" :disabled="目录筛选.page <= 1 || 目录加载中" @click="翻目录页(-1)">
          上一页
        </button>
        <span>第 {{ 目录筛选.page }} / {{ 目录总页数 }} 页</span>
        <button
          type="button"
          :disabled="目录筛选.page >= 目录总页数 || 目录加载中"
          @click="翻目录页(1)"
        >
          下一页
        </button>
      </footer>
    </section>

    <section class="卡片">
      <header>
        <div>
          <h2>区管身份映射</h2>
          <span>
            内部 CRM 负责人和客户审批提交人按此映射写入；已匹配
            {{ 已匹配区管数 }} / {{ 映射行列表.length }}
            个区管。同步时按同邮箱优先、同姓名其次，唯一且可用的候选会自动写入空映射，不覆盖已有映射；多候选或未匹配需人工处理。
          </span>
        </div>
        <div class="映射操作">
          <button type="button" :disabled="操作中 || !唯一匹配数" @click="填入唯一匹配">
            填入唯一匹配
          </button>
          <button type="button" :disabled="操作中 || !待保存映射数" @click="保存全部映射">
            保存全部映射（{{ 待保存映射数 }}）
          </button>
        </div>
      </header>
      <div class="表格滚动">
        <table>
          <thead>
            <tr>
              <th>区管</th>
              <th>区域</th>
              <th>V3 账号</th>
              <th>内部 CRM 用户编号</th>
              <th>内部 CRM 姓名</th>
              <th>内部部门编号</th>
              <th>目录核验与同名候选</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="项 in 映射行列表" :key="项.userId">
              <td>{{ 项.displayName }}</td>
              <td>{{ 项.regionName || "—" }}</td>
              <td>{{ 项.username }}</td>
              <td><input v-model.trim="项.草稿.internalCrmUserId" placeholder="例如 2223986" /></td>
              <td><input v-model.trim="项.草稿.internalCrmUsername" placeholder="姓名或邮箱" /></td>
              <td>
                <input v-model.trim="项.草稿.internalCrmDepartmentId" placeholder="例如 5772" />
              </td>
              <td class="目录核验">
                <template v-if="项.internalCrmCandidates?.length">
                  <select v-model="项.选中候选编号">
                    <option value="">选择同名候选</option>
                    <option
                      v-for="候选 in 项.internalCrmCandidates"
                      :key="候选.internalCrmUserId"
                      :value="候选.internalCrmUserId"
                    >
                      {{ 候选.displayName }} · {{ 候选.internalCrmUserId }} ·
                      {{ 候选.departmentName || "无部门" }} · {{ 候选.email || "无邮箱" }}
                    </option>
                  </select>
                  <button
                    type="button"
                    :disabled="操作中 || !项.选中候选编号"
                    @click="填入候选(项)"
                  >
                    填入
                  </button>
                </template>
                <span v-else>未找到同名或同邮箱候选，请手工填写。</span>
                <span v-if="项.internalCrmDirectoryUser">
                  目录：{{ 项.internalCrmDirectoryUser.displayName }} ·
                  {{ 项.internalCrmDirectoryUser.departmentName || "无部门" }} ·
                  {{ 项.internalCrmDirectoryUser.usable ? "可用" : "停用" }}
                </span>
                <span v-else-if="项.草稿.internalCrmUserId"
                  >该编号不在当前目录缓存中，请核对。</span
                >
              </td>
              <td>
                <select v-model="项.草稿.statusCode">
                  <option value="active">启用</option>
                  <option value="disabled">停用</option>
                </select>
              </td>
              <td><button type="button" :disabled="操作中" @click="保存映射(项)">保存</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="卡片">
      <header>
        <div>
          <h2>同步记录</h2>
          <span>共 {{ 概览?.记录.分页.总数 || 0 }} 条</span>
        </div>
        <form class="筛选" @submit.prevent="查询">
          <select v-model="筛选.entityType">
            <option value="">全部对象</option>
            <option value="customer">最终客户</option>
            <option value="opportunity">商机</option>
          </select>
          <select v-model="筛选.statusCode">
            <option value="">全部状态</option>
            <option value="pending">排队中</option>
            <option value="processing">同步中</option>
            <option value="succeeded">已送达</option>
            <option value="failed">同步失败</option>
            <option value="manual">待人工处理</option>
          </select>
          <input v-model.trim="筛选.keyword" placeholder="客户/商机名称、业务编号或内部编号" />
          <button type="submit">查询</button>
        </form>
      </header>
      <div v-if="加载中" class="空态">正在加载同步记录…</div>
      <div v-else class="表格滚动">
        <table>
          <thead>
            <tr>
              <th>对象</th>
              <th>来源名称/编号</th>
              <th>执行区管</th>
              <th>同步状态</th>
              <th>内部编号</th>
              <th>内部状态</th>
              <th>尝试记录</th>
              <th>默认值</th>
              <th>最近错误</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="项 in 概览?.记录.数据 || []" :key="项.id">
              <td>{{ 实体名称(项.entityType) }}</td>
              <td>
                <strong>{{ 项.sourceName || "—" }}</strong
                ><span>{{ 项.sourceNo || 项.sourceId }}</span>
              </td>
              <td>{{ 项.regionManagerName || "未指定" }}</td>
              <td>{{ 状态名称(项.statusCode) }}</td>
              <td>
                <a
                  v-if="项.externalUrl"
                  :href="项.externalUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ 项.externalId }}</a
                >
                <template v-else>{{ 项.externalId || "—" }}</template>
              </td>
              <td>{{ 内部状态名称(项.externalState) || "—" }}</td>
              <td class="尝试记录">
                <span>累计 {{ 项.attemptCount }} 次</span>
                <details v-if="项.尝试?.length">
                  <summary>最近 {{ 项.尝试.length }} 次</summary>
                  <div v-for="尝试 in 项.尝试" :key="尝试.requestId" class="尝试项">
                    <strong
                      >{{ 尝试状态名称(尝试.statusCode) }} · 第 {{ 尝试.attemptNo }} 次</strong
                    >
                    <span>{{ 日期时间文本(尝试.finishedAt || 尝试.startedAt || "") }}</span>
                    <span v-if="尝试.httpStatus">HTTP {{ 尝试.httpStatus }}</span>
                    <span v-if="尝试.durationMs !== null">{{ 尝试.durationMs }} ms</span>
                    <span v-if="尝试.errorSummary">{{ 尝试.errorSummary }}</span>
                    <span v-else-if="尝试.responseSummary">{{ 尝试.responseSummary }}</span>
                  </div>
                </details>
              </td>
              <td class="默认值">{{ 默认值文本(项.defaults) }}</td>
              <td class="错误文本">
                {{ 项.lastError || "—" }}
                <span v-if="项.nextRetryAt && ['pending', 'failed'].includes(项.statusCode)">
                  下次重试：{{ 日期时间文本(项.nextRetryAt) }}
                </span>
              </td>
              <td>
                <button
                  v-if="['failed', 'manual'].includes(项.statusCode)"
                  type="button"
                  :disabled="操作中"
                  @click="重试(项)"
                >
                  重试
                </button>
                <span v-else>—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="分页">
        <button
          type="button"
          :disabled="筛选.page <= 1"
          @click="
            筛选.page -= 1;
            加载();
          "
        >
          上一页
        </button>
        <span>第 {{ 筛选.page }} / {{ 总页数 }} 页</span>
        <button
          type="button"
          :disabled="筛选.page >= 总页数"
          @click="
            筛选.page += 1;
            加载();
          "
        >
          下一页
        </button>
      </footer>
    </section>
  </section>
</template>

<style scoped>
.internal-crm-page {
  padding: 24px;
  display: grid;
  gap: 18px;
  color: #1f2937;
}
.页面头 {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
}
.页面操作 {
  display: flex;
  align-items: center;
  gap: 8px;
}
.页面头 h1 {
  margin: 0 0 6px;
  font-size: 24px;
}
.页面头 p {
  margin: 0;
  color: #64748b;
}
.提示条,
.错误条 {
  padding: 12px 16px;
  border-radius: 8px;
  background: #fff7e6;
  border: 1px solid #f5c26b;
  display: flex;
  gap: 12px;
}
.暂停条 {
  background: #fff1f2;
  border-color: #fda4af;
  color: #9f1239;
}
.轻提示 {
  background: #eff6ff;
  border-color: #93c5fd;
  color: #1e3a8a;
}
.错误条 {
  background: #fff1f2;
  border-color: #fda4af;
  color: #9f1239;
}
.开关卡片 .开关状态 {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 13px;
  color: #166534;
  background: #dcfce7;
}
.开关卡片 .开关状态.已关闭 {
  color: #9f1239;
  background: #ffe4e6;
}
.开关条件 {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
.开关条件 div {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f8fafc;
}
.开关条件 span {
  color: #64748b;
  font-size: 13px;
}
.开关条件 strong {
  font-size: 14px;
}
.账号状态 {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 13px;
  color: #166534;
  background: #dcfce7;
}
.账号状态.未配置 {
  color: #9f1239;
  background: #ffe4e6;
}
.账号表单 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.账号表单 label {
  display: grid;
  gap: 6px;
}
.账号表单 label span {
  color: #64748b;
  font-size: 13px;
}
.账号表单 input {
  width: 100%;
}
.账号操作,
.映射操作 {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.说明 {
  margin: 0;
  color: #64748b;
  font-size: 13px;
  line-height: 1.6;
}
.统计栏 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}
.统计栏 div {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  padding: 14px;
  display: grid;
  gap: 6px;
}
.统计栏 span {
  color: #64748b;
  font-size: 13px;
}
.统计栏 strong {
  font-size: 24px;
}
.卡片 {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  padding: 16px;
  display: grid;
  gap: 12px;
}
.卡片 header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}
.卡片 h2 {
  margin: 0;
  font-size: 17px;
}
.卡片 header span {
  color: #64748b;
  font-size: 13px;
}
.表格滚动 {
  overflow: auto;
}
.目录操作 {
  display: flex;
  align-items: center;
  gap: 8px;
}
table {
  width: 100%;
  border-collapse: collapse;
  min-width: 1380px;
  font-size: 13px;
}
.目录表 {
  min-width: 900px;
}
th,
td {
  text-align: left;
  padding: 9px 8px;
  border-bottom: 1px solid #eef2f7;
  vertical-align: top;
}
th {
  color: #475569;
  background: #f8fafc;
  white-space: nowrap;
}
td span {
  display: block;
  color: #64748b;
  margin-top: 2px;
}
input,
select {
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 6px 8px;
  min-width: 100px;
}
button,
.按钮 {
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 6px;
  padding: 6px 10px;
  cursor: pointer;
}
button.危险按钮 {
  border-color: #fca5a5;
  color: #b91c1c;
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.筛选 {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.默认值 {
  max-width: 230px;
  color: #475569;
}
.错误文本 {
  max-width: 260px;
  color: #b91c1c;
}
.尝试记录 {
  min-width: 150px;
}
.目录核验 {
  min-width: 240px;
}
.目录核验 select {
  width: 100%;
  margin-bottom: 6px;
}
.目录核验 button {
  margin-bottom: 4px;
}
.尝试记录 details {
  margin-top: 4px;
}
.尝试记录 summary {
  color: #2563eb;
  cursor: pointer;
}
.尝试项 {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f8fafc;
}
.尝试项 strong {
  display: block;
  color: #334155;
}
.尝试项 span {
  display: block;
  margin-top: 2px;
  color: #64748b;
  word-break: break-word;
}
.分页 {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
}
.空态 {
  padding: 28px;
  text-align: center;
  color: #64748b;
}
@media (max-width: 1100px) {
  .统计栏 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .开关条件 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .账号表单 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 700px) {
  .账号表单 {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
