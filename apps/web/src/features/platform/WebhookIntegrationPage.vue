<script setup lang="ts">
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, reactive, ref } from "vue";

import {
  type Webhook投递列表,
  type Webhook投递摘要,
  type Webhook投递筛选,
  type Webhook投递详情,
  type Webhook概览,
  type Webhook目标保存输入,
  type Webhook目标状态动作,
  type Webhook目标配置,
  type Webhook试发结果,
  保存Webhook事件设置,
  切换Webhook目标状态,
  创建Webhook试发,
  新增Webhook目标,
  更新Webhook全局开关,
  查询Webhook投递,
  查询Webhook投递详情,
  查询Webhook试发,
  编辑Webhook目标,
  读取Webhook概览,
} from "../../api/webhook-client.js";
import { 文本, 日期时间文本 } from "../../shared/format/business-format.js";

interface 试发展示状态 extends Partial<Webhook试发结果> {
  statusCode: string;
  resultSummary: string;
  httpStatus: number | null;
  轮询中: boolean;
}

const 加载中 = ref(true);
const 刷新中 = ref(false);
const 操作中 = ref(false);
const 页面错误 = ref("");
const 概览 = ref<Webhook概览 | null>(null);
const 事件草稿 = ref<Webhook概览["events"]>([]);
const 试发结果 = reactive<Record<string, 试发展示状态>>({});

const 投递筛选 = reactive({
  eventId: "",
  targetId: "",
  eventCode: "",
  statusCode: "",
  from: "",
  to: "",
});
const 投递结果 = ref<Webhook投递列表>({ items: [], total: 0, page: 1, pageSize: 20 });
const 投递加载中 = ref(false);
const 投递错误 = ref("");

const 投递详情打开 = ref(false);
const 投递详情加载中 = ref(false);
const 投递详情错误 = ref("");
const 投递详情 = ref<Webhook投递详情 | null>(null);

const 目标弹窗打开 = ref(false);
const 目标编辑中 = ref(false);
const 目标保存中 = ref(false);
const 目标表单错误 = ref("");
const 目标表单 = reactive({
  targetId: "",
  targetName: "",
  protocol: "https" as "http" | "https",
  ip: "",
  port: 443,
  path: "/",
  secret: "",
  rowVersion: 0,
});

const 投递总页数 = computed(() => {
  const 每页 = Number(投递结果.value.pageSize || 20);
  return Math.max(1, Math.ceil(Number(投递结果.value.total || 0) / 每页));
});

const 就绪提示 = computed(() => {
  const 提示: string[] = [];
  const 状态 = 概览.value?.readiness;
  if (!状态?.workerEnabled) {
    提示.push("Webhook 任务进程当前未启用；试发会排队，但在任务进程启动前不会执行。");
  }
  if (!状态?.encryptionKeyConfigured) {
    提示.push("目标密钥加密密钥尚未配置，新增、编辑和试发操作暂不可用。");
  }
  if (状态?.httpPlaintextRisk) {
    提示.push("存在 HTTP 投递目标：请求体在内网为明文传输，请确认接收方网络边界。");
  }
  提示.push("历史事件不补发：启用开关、事件类型或目标后，只处理生效时间之后发生的业务事件。");
  提示.push("推送内容始终使用业务对象最新值，不发送字段旧值，也不发送任何附件。");
  return 提示;
});

const 可配置密钥 = computed(() => 概览.value?.readiness.encryptionKeyConfigured !== false);

const 事件已调整 = computed(() => {
  const 原始事件 = 概览.value?.events || [];
  return 事件草稿.value.some(
    (事件) => 原始事件.find((项) => 项.eventCode === 事件.eventCode)?.enabled !== 事件.enabled,
  );
});

onMounted(() => void 加载全部());

function 应用概览(数据: Webhook概览): void {
  概览.value = 数据;
  事件草稿.value = (数据.events || []).map((事件) => ({ ...事件 }));
}

async function 加载全部(): Promise<void> {
  刷新中.value = true;
  页面错误.value = "";
  try {
    应用概览(await 读取Webhook概览());
  } catch (异常) {
    页面错误.value = 异常 instanceof Error ? 异常.message : "业务事件外发配置加载失败。";
  }
  await 加载投递(投递结果.value.page || 1);
  刷新中.value = false;
  加载中.value = false;
}

async function 刷新概览(): Promise<void> {
  应用概览(await 读取Webhook概览());
}

async function 执行概览操作(操作: () => Promise<unknown>, 成功提示: string): Promise<void> {
  操作中.value = true;
  页面错误.value = "";
  try {
    await 操作();
    await 刷新概览();
    ElMessage.success(成功提示);
  } catch (异常) {
    页面错误.value = 异常 instanceof Error ? 异常.message : "操作失败，请稍后重试。";
  } finally {
    操作中.value = false;
  }
}

async function 确认操作(提示: string, 标题: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(提示, 标题, {
      type: "warning",
      confirmButtonText: "确认",
      cancelButtonText: "取消",
    });
    return true;
  } catch {
    return false;
  }
}

async function 切换全局开关(): Promise<void> {
  const 当前启用 = 概览.value?.global.enabled === true;
  const 目标状态 = 当前启用 ? "关闭" : "启用";
  const 提示 = 当前启用
    ? "关闭后不会发起新的业务投递，已建立的未完成投递会暂停。"
    : "启用后只处理此后发生的业务事件，不会补发历史数据。";
  if (!(await 确认操作(`${提示}确认${目标状态}全局业务外发？`, `${目标状态}全局外发`))) return;
  await 执行概览操作(() => 更新Webhook全局开关(!当前启用), `全局业务外发已${目标状态}。`);
}

async function 保存事件勾选(): Promise<void> {
  if (
    !(await 确认操作(
      "该设置只影响此后发生的事件，不会补发历史数据。确认保存事件类型勾选？",
      "保存推送内容",
    ))
  )
    return;
  await 执行概览操作(
    () =>
      保存Webhook事件设置(
        事件草稿.value.map((事件) => ({
          eventCode: 事件.eventCode,
          enabled: 事件.enabled === true,
        })),
      ),
    "事件类型勾选已保存。",
  );
}

function 重置目标表单(): void {
  Object.assign(目标表单, {
    targetId: "",
    targetName: "",
    protocol: "https" as const,
    ip: "",
    port: 443,
    path: "/",
    secret: "",
    rowVersion: 0,
  });
  目标编辑中.value = false;
  目标表单错误.value = "";
}

function 打开新增目标(): void {
  重置目标表单();
  目标弹窗打开.value = true;
}

function 打开编辑目标(目标: Webhook目标配置): void {
  Object.assign(目标表单, {
    targetId: 目标.targetId,
    targetName: 目标.targetName,
    protocol: 目标.protocol,
    ip: 目标.ip,
    port: 目标.port,
    path: 目标.path,
    secret: "",
    rowVersion: 目标.rowVersion,
  });
  目标编辑中.value = true;
  目标表单错误.value = "";
  目标弹窗打开.value = true;
}

function 关闭目标弹窗(): void {
  if (目标保存中.value) return;
  目标弹窗打开.value = false;
}

function 是有效IPv4(地址: string): boolean {
  const 分段 = 地址.split(".");
  return (
    分段.length === 4 &&
    分段.every((项) => /^\d{1,3}$/.test(项) && Number(项) >= 0 && Number(项) <= 255)
  );
}

function 校验目标表单(): string {
  if (!目标表单.targetName.trim()) return "请填写目标名称。";
  if (!是有效IPv4(目标表单.ip.trim())) return "目标地址必须是有效的 IPv4 字面量。";
  if (
    !Number.isInteger(Number(目标表单.port)) ||
    Number(目标表单.port) < 1 ||
    Number(目标表单.port) > 65535
  )
    return "端口必须是 1 至 65535 的整数。";
  if (!目标表单.path.trim().startsWith("/")) return "目标路径必须以 / 开头。";
  if (/[?#]/.test(目标表单.path)) return "目标路径不能包含查询参数或片段。";
  if (!目标编辑中.value && !目标表单.secret.trim()) return "新增目标必须填写独立 HMAC 密钥。";
  if (目标表单.secret && 目标表单.secret.trim().length < 8) return "目标密钥至少需要 8 个字符。";
  if (目标表单.secret.length > 512) return "目标密钥不能超过 512 个字符。";
  return "";
}

async function 保存目标(): Promise<void> {
  目标表单错误.value = 校验目标表单();
  if (目标表单错误.value) return;
  if (
    !(await 确认操作(
      目标编辑中.value
        ? "确认保存目标配置？如填写新密钥，将立即轮换并影响后续投递。"
        : "确认新增目标？新增后默认停用，建议先完成试发再启用。",
      目标编辑中.value ? "保存目标" : "新增目标",
    ))
  )
    return;

  const 输入: Webhook目标保存输入 = {
    targetName: 目标表单.targetName.trim(),
    protocol: 目标表单.protocol,
    ip: 目标表单.ip.trim(),
    port: Number(目标表单.port),
    path: 目标表单.path.trim(),
  };
  if (目标表单.secret.trim()) 输入.secret = 目标表单.secret.trim();
  if (目标编辑中.value) 输入.rowVersion = 目标表单.rowVersion;

  目标保存中.value = true;
  目标表单错误.value = "";
  try {
    if (目标编辑中.value) {
      await 编辑Webhook目标(目标表单.targetId, 输入);
    } else {
      await 新增Webhook目标(输入);
    }
    目标弹窗打开.value = false;
    await 刷新概览();
    ElMessage.success(目标编辑中.value ? "目标配置已保存。" : "目标已新增，请先试发再启用。");
  } catch (异常) {
    目标表单错误.value = 异常 instanceof Error ? 异常.message : "保存目标失败，请稍后重试。";
  } finally {
    目标保存中.value = false;
  }
}

async function 切换目标状态(目标: Webhook目标配置, action: Webhook目标状态动作): Promise<void> {
  const 文案 = { enable: "启用", disable: "停用", pause: "暂停", resume: "恢复" }[action];
  const 提示 =
    action === "resume"
      ? "恢复后只继续此前已建立的未完成投递，不补发暂停期间发生的事件。"
      : action === "disable"
        ? "停用后不再为后续事件建立投递事实，已建立的未完成投递会暂停。"
        : `确认${文案}目标「${目标.targetName}」？`;
  if (!(await 确认操作(提示, `${文案}目标`))) return;
  await 执行概览操作(
    () => 切换Webhook目标状态(目标.targetId, action, `超级管理员手动${文案}目标`, 目标.rowVersion),
    `目标已${文案}。`,
  );
}

async function 发起试发(目标: Webhook目标配置): Promise<void> {
  if (
    !(await 确认操作(
      `确认向「${目标.targetName}」发送合成测试事件？测试不包含真实业务数据。`,
      "发起试发",
    ))
  )
    return;
  试发结果[目标.targetId] = {
    statusCode: "queued",
    resultSummary: "试发已排队，等待任务进程执行。",
    httpStatus: null,
    轮询中: true,
  };
  try {
    const 创建结果 = await 创建Webhook试发(目标.targetId);
    for (let 次数 = 0; 次数 < 20; 次数 += 1) {
      await new Promise((完成) => window.setTimeout(完成, 1500));
      const 结果 = await 查询Webhook试发(目标.targetId, 创建结果.testId);
      const 已结束 = ["succeeded", "failed"].includes(结果.statusCode);
      试发结果[目标.targetId] = {
        ...结果,
        resultSummary: 结果.resultSummary || "试发已提交，等待接收方响应。",
        轮询中: !已结束,
      };
      if (已结束) break;
    }
  } catch (异常) {
    试发结果[目标.targetId] = {
      statusCode: "failed",
      resultSummary: 异常 instanceof Error ? 异常.message : "试发失败。",
      httpStatus: null,
      轮询中: false,
    };
  }
}

function 时间查询值(本地时间: string): string | undefined {
  if (!本地时间) return undefined;
  const 时间 = new Date(本地时间);
  return Number.isNaN(时间.getTime()) ? undefined : 时间.toISOString();
}

async function 加载投递(page = 1): Promise<void> {
  投递加载中.value = true;
  投递错误.value = "";
  try {
    const 筛选: Webhook投递筛选 = {
      page: Math.max(1, page),
      pageSize: 20,
    };
    if (投递筛选.eventId.trim()) 筛选.eventId = 投递筛选.eventId.trim();
    if (投递筛选.targetId) 筛选.targetId = 投递筛选.targetId;
    if (投递筛选.eventCode) 筛选.eventCode = 投递筛选.eventCode;
    if (投递筛选.statusCode) 筛选.statusCode = 投递筛选.statusCode;
    const 起始时间 = 时间查询值(投递筛选.from);
    const 结束时间 = 时间查询值(投递筛选.to);
    if (起始时间) 筛选.from = 起始时间;
    if (结束时间) 筛选.to = 结束时间;
    投递结果.value = await 查询Webhook投递(筛选);
  } catch (异常) {
    投递错误.value = 异常 instanceof Error ? 异常.message : "加载投递记录失败。";
  } finally {
    投递加载中.value = false;
  }
}

async function 打开投递详情(记录: Webhook投递摘要): Promise<void> {
  投递详情打开.value = true;
  投递详情加载中.value = true;
  投递详情错误.value = "";
  投递详情.value = null;
  try {
    投递详情.value = await 查询Webhook投递详情(记录.deliveryId);
  } catch (异常) {
    投递详情错误.value = 异常 instanceof Error ? 异常.message : "加载投递详情失败。";
  } finally {
    投递详情加载中.value = false;
  }
}

function 事件名称(eventCode: string): string {
  return 概览.value?.events.find((事件) => 事件.eventCode === eventCode)?.eventName || eventCode;
}

function 目标状态中文(状态: string): string {
  return { enabled: "已启用", paused: "已暂停", disabled: "已停用" }[状态] || 状态;
}

function 目标状态样式(状态: string): string {
  return { enabled: "green", paused: "amber", disabled: "gray" }[状态] || "gray";
}

function 投递状态中文(状态: string): string {
  return (
    {
      pending: "待投递",
      retry_wait: "等待重试",
      processing: "投递中",
      succeeded: "成功",
      failed: "最终失败",
      paused: "已暂停",
      queued: "已排队",
    }[状态] || 状态
  );
}

function 投递状态样式(状态: string): string {
  if (状态 === "succeeded") return "green";
  if (状态 === "failed") return "red";
  if (状态 === "retry_wait" || 状态 === "paused") return "amber";
  return "blue";
}

function 试发状态中文(状态: string): string {
  return (
    { queued: "已排队", processing: "执行中", succeeded: "成功", failed: "失败" }[状态] || 状态
  );
}
</script>

<template>
  <section class="vui war-artboard-plain 业务事件外发页">
    <header class="外发页头">
      <div>
        <span class="页面标签">管理配置</span>
        <h1>业务事件外发</h1>
        <p>向渠道项目交付平台推送客户、报备、商机和订单的最新业务档案。</p>
      </div>
      <button class="刷新按钮" type="button" :disabled="加载中 || 刷新中" @click="加载全部">
        {{ 刷新中 ? "刷新中…" : "刷新数据" }}
      </button>
    </header>

    <div class="必读提示">
      <strong>启用前必读</strong>
      <span>全链路默认关闭，历史事件不补发；只有启用之后发生的业务事件才建立投递。</span>
      <span>页面只勾选事件类型，不能逐字段选择或临时选择单条业务对象。</span>
      <span>目标密钥只写不回显；编辑目标时密钥留空表示保持原密钥。</span>
      <span>HTTP 目标在受控内网仍为明文传输；HMAC 签名和日志脱敏不会关闭。</span>
    </div>

    <div v-if="页面错误" class="页面提示 错误">{{ 页面错误 }}</div>

    <div v-if="加载中 && !概览" class="war-empty">正在加载业务事件外发配置…</div>

    <template v-else-if="概览">
      <div class="概览指标">
        <article>
          <span>全局外发</span>
          <strong :class="概览.global.enabled ? '成功文字' : '灰色文字'">
            {{ 概览.global.enabled ? "已启用" : "已关闭" }}
          </strong>
          <small>{{ 概览.global.enabled ? "允许向启用目标投递" : "不会产生新的对外投递" }}</small>
        </article>
        <article>
          <span>启用目标</span>
          <strong>{{ 概览.stats.enabledTargetCount }}</strong>
          <small>共维护 {{ 概览.targets.length }} 个目标</small>
        </article>
        <article>
          <span>待完成投递</span>
          <strong>{{ 概览.stats.pendingDeliveryCount }}</strong>
          <small>含待投递、重试、处理中和已暂停</small>
        </article>
        <article>
          <span>最终失败 / 契约错误</span>
          <strong
            >{{ 概览.stats.failedDeliveryCount }} / {{ 概览.stats.contractErrorCount }}</strong
          >
          <small>契约错误不会回退转发内部载荷</small>
        </article>
      </div>

      <div class="就绪提示">
        <span v-for="提示 in 就绪提示" :key="提示">{{ 提示 }}</span>
      </div>

      <section class="panel">
        <div class="开关面板">
          <div>
            <h2>全局业务外发开关</h2>
            <p>
              {{
                概览.global.enabled
                  ? "当前允许已勾选事件向启用目标投递。"
                  : "当前不会产生新的对外业务投递。"
              }}
            </p>
            <small v-if="概览.global.effectiveAt">
              最近启用时间：{{ 日期时间文本(概览.global.effectiveAt) }}
            </small>
          </div>
          <button
            class="btn"
            :class="概览.global.enabled ? 'btn-danger' : 'btn-primary'"
            type="button"
            :disabled="操作中"
            @click="切换全局开关"
          >
            {{ 操作中 ? "处理中…" : 概览.global.enabled ? "关闭全局外发" : "启用全局外发" }}
          </button>
        </div>
      </section>

      <section class="panel">
        <header class="panel-head">
          <div>
            <h2>推送内容勾选</h2>
            <p>仅按事件类型勾选；变更内容始终使用业务对象最新值，不发送字段旧值。</p>
          </div>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            :disabled="操作中 || !事件已调整"
            @click="保存事件勾选"
          >
            保存勾选
          </button>
        </header>
        <div class="panel-body">
          <div class="事件网格">
            <label v-for="事件 in 事件草稿" :key="事件.eventCode" class="事件卡片">
              <input v-model="事件.enabled" type="checkbox" />
              <span>
                <strong>{{ 事件.eventName }}</strong>
                <small>{{ 事件.description }}</small>
                <em>{{ 事件.eventCode }} · v{{ 事件.eventVersion }}</em>
              </span>
            </label>
          </div>
        </div>
      </section>

      <section class="panel">
        <header class="panel-head">
          <div>
            <h2>投递目标</h2>
            <p>同一事件广播给所有启用目标；每个目标独立密钥、重试、暂停和恢复。</p>
          </div>
          <button
            class="btn btn-primary btn-sm"
            type="button"
            :disabled="操作中 || !可配置密钥"
            @click="打开新增目标"
          >
            新增目标
          </button>
        </header>
        <div class="panel-body">
          <div v-if="!概览.targets.length" class="目标空态">
            尚未配置投递目标。新增后目标默认停用，可先试发再启用。
          </div>
          <article v-for="目标 in 概览.targets" :key="目标.targetId" class="目标卡片">
            <div class="目标主体">
              <div class="目标标题">
                <strong>{{ 目标.targetName }}</strong>
                <span class="status" :class="目标状态样式(目标.statusCode)">
                  {{ 目标状态中文(目标.statusCode) }}
                </span>
                <span v-if="目标.protocol === 'http'" class="status amber">HTTP 明文风险</span>
              </div>
              <code>{{ 目标.endpoint }}</code>
              <div class="目标元信息">
                <span>连续最终失败：{{ 目标.failedDeliveryCount }} 次</span>
                <span>密钥版本：v{{ 目标.secretVersion }}（不回显）</span>
                <span>最近成功：{{ 日期时间文本(目标.lastSuccessAt) }}</span>
                <span>最近失败：{{ 日期时间文本(目标.lastFailureAt) }}</span>
                <span v-if="目标.lastHttpStatus">最近 HTTP：{{ 目标.lastHttpStatus }}</span>
              </div>
              <p v-if="目标.statusReason" class="目标原因">{{ 目标.statusReason }}</p>
              <p v-if="目标.lastErrorSummary" class="目标错误">
                最近错误：{{ 目标.lastErrorSummary }}
              </p>
              <p v-if="试发结果[目标.targetId]" class="试发结果">
                试发 {{ 试发状态中文(试发结果[目标.targetId]?.statusCode || "") }}
                <span v-if="试发结果[目标.targetId]?.httpStatus">
                  · HTTP {{ 试发结果[目标.targetId]?.httpStatus }}
                </span>
                <span v-if="试发结果[目标.targetId]?.resultSummary">
                  · {{ 试发结果[目标.targetId]?.resultSummary }}
                </span>
              </p>
            </div>
            <div class="目标操作">
              <button
                class="btn btn-default btn-sm"
                type="button"
                :disabled="操作中 || !可配置密钥"
                @click="打开编辑目标(目标)"
              >
                编辑
              </button>
              <button
                class="btn btn-default btn-sm"
                type="button"
                :disabled="操作中 || !可配置密钥 || 试发结果[目标.targetId]?.轮询中"
                @click="发起试发(目标)"
              >
                {{ 试发结果[目标.targetId]?.轮询中 ? "试发中…" : "发起试发" }}
              </button>
              <button
                v-if="目标.statusCode === 'disabled'"
                class="btn btn-primary btn-sm"
                type="button"
                :disabled="操作中"
                @click="切换目标状态(目标, 'enable')"
              >
                启用
              </button>
              <button
                v-if="目标.statusCode === 'enabled'"
                class="btn btn-default btn-sm"
                type="button"
                :disabled="操作中"
                @click="切换目标状态(目标, 'pause')"
              >
                暂停
              </button>
              <button
                v-if="目标.statusCode === 'paused'"
                class="btn btn-primary btn-sm"
                type="button"
                :disabled="操作中"
                @click="切换目标状态(目标, 'resume')"
              >
                恢复
              </button>
              <button
                v-if="目标.statusCode !== 'disabled'"
                class="btn btn-danger btn-sm"
                type="button"
                :disabled="操作中"
                @click="切换目标状态(目标, 'disable')"
              >
                停用
              </button>
            </div>
          </article>
        </div>
      </section>

      <section class="panel">
        <header class="panel-head">
          <div>
            <h2>投递记录</h2>
            <p>仅展示状态与脱敏摘要；不在页面回显完整载荷、联系电话或签名。</p>
          </div>
          <button
            class="btn btn-default btn-sm"
            type="button"
            :disabled="投递加载中"
            @click="加载投递(1)"
          >
            {{ 投递加载中 ? "查询中…" : "查询" }}
          </button>
        </header>
        <div class="panel-body">
          <div class="投递筛选">
            <input v-model.trim="投递筛选.eventId" class="form-control" placeholder="事件编号" />
            <select v-model="投递筛选.targetId" class="form-control">
              <option value="">全部目标</option>
              <option v-for="目标 in 概览.targets" :key="目标.targetId" :value="目标.targetId">
                {{ 目标.targetName }}
              </option>
            </select>
            <select v-model="投递筛选.eventCode" class="form-control">
              <option value="">全部事件</option>
              <option v-for="事件 in 概览.events" :key="事件.eventCode" :value="事件.eventCode">
                {{ 事件.eventName }}
              </option>
            </select>
            <select v-model="投递筛选.statusCode" class="form-control">
              <option value="">全部状态</option>
              <option value="pending">待投递</option>
              <option value="retry_wait">等待重试</option>
              <option value="processing">投递中</option>
              <option value="succeeded">成功</option>
              <option value="failed">最终失败</option>
              <option value="paused">已暂停</option>
            </select>
            <input
              v-model="投递筛选.from"
              class="form-control"
              type="datetime-local"
              title="起始时间"
            />
            <input
              v-model="投递筛选.to"
              class="form-control"
              type="datetime-local"
              title="结束时间"
            />
          </div>

          <p v-if="投递错误" class="页面提示 错误">{{ 投递错误 }}</p>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>事件</th>
                  <th>目标</th>
                  <th>状态</th>
                  <th>尝试</th>
                  <th>创建时间</th>
                  <th>最近错误</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="记录 in 投递结果.items" :key="记录.deliveryId">
                  <td>
                    <strong>{{ 事件名称(记录.eventCode) }}</strong>
                    <small class="编号文本">{{ 记录.eventId }}</small>
                  </td>
                  <td>{{ 记录.targetName }}</td>
                  <td>
                    <span class="status" :class="投递状态样式(记录.statusCode)">
                      {{ 投递状态中文(记录.statusCode) }}
                    </span>
                  </td>
                  <td>{{ 记录.attemptCount }}</td>
                  <td>{{ 日期时间文本(记录.createdAt) }}</td>
                  <td class="错误摘要">{{ 文本(记录.lastErrorSummary, "—") }}</td>
                  <td>
                    <button class="link" type="button" @click="打开投递详情(记录)">详情</button>
                  </td>
                </tr>
                <tr v-if="!投递加载中 && !投递结果.items.length">
                  <td colspan="7" class="war-empty">暂无符合条件的投递记录。</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="分页条">
            <span>共 {{ 投递结果.total }} 条，第 {{ 投递结果.page }} / {{ 投递总页数 }} 页</span>
            <span>
              <button
                class="btn btn-default btn-sm"
                type="button"
                :disabled="投递加载中 || 投递结果.page <= 1"
                @click="加载投递(投递结果.page - 1)"
              >
                上一页
              </button>
              <button
                class="btn btn-default btn-sm"
                type="button"
                :disabled="投递加载中 || 投递结果.page >= 投递总页数"
                @click="加载投递(投递结果.page + 1)"
              >
                下一页
              </button>
            </span>
          </div>
        </div>
      </section>
    </template>

    <el-dialog
      v-model="目标弹窗打开"
      :title="目标编辑中 ? '编辑投递目标' : '新增投递目标'"
      width="620px"
      class="webhook-dialog"
      append-to-body
      :close-on-click-modal="!目标保存中"
      :close-on-press-escape="!目标保存中"
      :show-close="!目标保存中"
      @closed="重置目标表单"
    >
      <div v-if="目标表单错误" class="弹窗错误">{{ 目标表单错误 }}</div>
      <div class="目标表单">
        <label>
          <span>目标名称</span>
          <input
            v-model.trim="目标表单.targetName"
            class="form-control"
            maxlength="100"
            placeholder="例如：渠道项目交付平台"
          />
        </label>
        <div class="目标表单双列">
          <label>
            <span>协议</span>
            <select v-model="目标表单.protocol" class="form-control">
              <option value="https">HTTPS</option>
              <option value="http">HTTP（明文风险）</option>
            </select>
          </label>
          <label>
            <span>IPv4 地址</span>
            <input v-model.trim="目标表单.ip" class="form-control" placeholder="例如：10.9.86.67" />
          </label>
        </div>
        <div class="目标表单双列">
          <label>
            <span>端口</span>
            <input
              v-model.number="目标表单.port"
              class="form-control"
              type="number"
              min="1"
              max="65535"
            />
          </label>
          <label>
            <span>固定路径</span>
            <input v-model.trim="目标表单.path" class="form-control" placeholder="/webhook/crm" />
          </label>
        </div>
        <label>
          <span>{{ 目标编辑中 ? "目标密钥（留空保持原密钥）" : "目标密钥" }}</span>
          <input
            v-model="目标表单.secret"
            class="form-control"
            type="password"
            autocomplete="new-password"
            maxlength="512"
            :placeholder="目标编辑中 ? '不填写则不轮换密钥' : '请输入 8 至 512 个字符的独立密钥'"
          />
          <small>密钥只写不回显，保存后无法在页面查看。</small>
        </label>
        <p class="表单说明">
          仅允许内网 IPv4、端口和固定路径；不接受域名、查询参数、片段、重定向或忽略证书校验。多个 IP
          请分别新增目标，所有启用目标都会收到同一事件。
        </p>
      </div>
      <template #footer>
        <el-button :disabled="目标保存中" @click="关闭目标弹窗">取消</el-button>
        <el-button type="primary" :loading="目标保存中" @click="保存目标">确认保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="投递详情打开" title="投递详情" width="760px" append-to-body>
      <div v-if="投递详情加载中" class="war-empty">正在加载投递详情…</div>
      <div v-else-if="投递详情错误" class="页面提示 错误">{{ 投递详情错误 }}</div>
      <template v-else-if="投递详情">
        <div class="详情元信息">
          <div>
            <span>事件</span><strong>{{ 事件名称(投递详情.eventCode) }}</strong>
          </div>
          <div>
            <span>目标</span><strong>{{ 投递详情.targetName }}</strong>
          </div>
          <div>
            <span>状态</span>
            <strong>{{ 投递状态中文(投递详情.statusCode) }}</strong>
          </div>
          <div>
            <span>尝试次数</span><strong>{{ 投递详情.attemptCount }}</strong>
          </div>
          <div class="跨列">
            <span>事件编号</span><strong>{{ 投递详情.eventId }}</strong>
          </div>
          <div>
            <span>创建时间</span><strong>{{ 日期时间文本(投递详情.createdAt) }}</strong>
          </div>
        </div>
        <h3 class="尝试标题">尝试记录</h3>
        <div v-if="!投递详情.attempts.length" class="war-empty">尚无尝试记录。</div>
        <article v-for="尝试 in 投递详情.attempts" :key="尝试.requestId" class="尝试记录">
          <div>
            <strong>第 {{ 尝试.attemptNumber }} 次 · {{ 投递状态中文(尝试.statusCode) }}</strong>
            <span>HTTP {{ 尝试.httpStatus || "—" }} · {{ 尝试.durationMs }} 毫秒</span>
          </div>
          <p>请求编号：{{ 尝试.requestId }}</p>
          <p v-if="尝试.errorSummary" class="错误文字">错误：{{ 尝试.errorSummary }}</p>
          <p v-if="尝试.responseSummary">响应摘要：{{ 尝试.responseSummary }}</p>
          <small> {{ 日期时间文本(尝试.startedAt) }} 至 {{ 日期时间文本(尝试.finishedAt) }} </small>
        </article>
      </template>
      <template #footer>
        <el-button @click="投递详情打开 = false">关闭</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.业务事件外发页 {
  display: grid;
  align-content: start;
  gap: 14px;
  padding-top: 0 !important;
  background: transparent;
  color: #172b4d;
}

.外发页头 {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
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

.外发页头 h1 {
  margin: 6px 0 4px;
  font-size: 22px;
}

.外发页头 p,
.开关面板 p {
  margin: 0;
  color: #60748c;
  font-size: 12px;
}

.刷新按钮 {
  min-height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 8px;
  color: #fff;
  background: #2367d1;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.刷新按钮:disabled {
  opacity: 0.6;
  cursor: wait;
}

.必读提示,
.就绪提示 {
  display: grid;
  gap: 5px;
  padding: 13px 16px;
  border: 1px solid #f4df9a;
  border-radius: 10px;
  color: #7c5a00;
  background: #fffbea;
  font-size: 12px;
  line-height: 1.65;
}

.必读提示 strong {
  color: #7a4d00;
  font-size: 13px;
}

.页面提示 {
  padding: 11px 14px;
  border-radius: 8px;
  font-size: 12px;
}

.页面提示.错误 {
  border: 1px solid #f2c8c8;
  color: #b42323;
  background: #fff5f5;
}

.概览指标 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.概览指标 article {
  display: grid;
  gap: 5px;
  padding: 15px 17px;
  border: 1px solid #dce7f3;
  border-radius: 10px;
  background: #fff;
}

.概览指标 span {
  color: #6a7e94;
  font-size: 11px;
}

.概览指标 strong {
  color: #17365d;
  font-size: 22px;
}

.概览指标 small {
  color: #8a9aab;
  font-size: 10px;
}

.成功文字 {
  color: #237804 !important;
}

.灰色文字 {
  color: #7b8794 !important;
}

.开关面板 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 18px 20px;
}

.开关面板 h2 {
  margin: 0 0 5px;
  font-size: 15px;
}

.开关面板 small {
  display: block;
  margin-top: 6px;
  color: #8a9aab;
  font-size: 10px;
}

.事件网格 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

.事件卡片 {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 13px;
  border: 1px solid #e3ebf4;
  border-radius: 9px;
  background: #fbfdff;
  cursor: pointer;
}

.事件卡片 input {
  width: 16px;
  height: 16px;
  margin-top: 2px;
  accent-color: #2367d1;
}

.事件卡片 span {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.事件卡片 strong {
  color: #1f3b5f;
  font-size: 13px;
}

.事件卡片 small {
  color: #64778c;
  font-size: 11px;
  line-height: 1.55;
}

.事件卡片 em {
  color: #98a6b5;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-style: normal;
}

.目标空态 {
  padding: 28px;
  border: 1px dashed #cbd9e8;
  border-radius: 9px;
  color: #7d8fa3;
  font-size: 12px;
  text-align: center;
}

.目标卡片 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  padding: 15px 17px;
  border: 1px solid #e1eaf4;
  border-radius: 10px;
  background: #fff;
}

.目标卡片 + .目标卡片 {
  margin-top: 10px;
}

.目标主体 {
  display: grid;
  flex: 1;
  gap: 7px;
  min-width: 0;
}

.目标标题 {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.目标标题 strong {
  color: #1f3b5f;
  font-size: 14px;
}

.目标主体 code {
  overflow-wrap: anywhere;
  color: #42566d;
  font-size: 11px;
}

.目标元信息 {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  color: #6b7f94;
  font-size: 10px;
}

.目标原因,
.目标错误,
.试发结果 {
  margin: 0;
  padding: 7px 9px;
  border-radius: 7px;
  font-size: 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.目标原因 {
  color: #7c5a00;
  background: #fffbea;
}

.目标错误,
.错误文字 {
  color: #b42323 !important;
}

.目标错误 {
  background: #fff5f5;
}

.试发结果 {
  color: #0958d9;
  background: #f0f7ff;
}

.目标操作 {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  justify-content: flex-end;
  max-width: 340px;
}

.投递筛选 {
  display: grid;
  grid-template-columns: repeat(3, minmax(130px, 1fr));
  gap: 8px;
  margin-bottom: 12px;
}

.编号文本 {
  display: block;
  overflow-wrap: anywhere;
  color: #98a6b5;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9.5px;
}

.错误摘要 {
  max-width: 270px;
  overflow-wrap: anywhere;
  color: #b42323;
}

.分页条 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 11px;
  color: #6b7f94;
  font-size: 11px;
}

.分页条 > span:last-child {
  display: flex;
  gap: 7px;
}

.弹窗错误 {
  margin-bottom: 12px;
  padding: 9px 11px;
  border-radius: 7px;
  color: #b42323;
  background: #fff5f5;
  font-size: 12px;
}

.目标表单 {
  display: grid;
  gap: 12px;
}

.目标表单 label {
  display: grid;
  gap: 5px;
}

.目标表单 label > span {
  color: #42566d;
  font-size: 12px;
  font-weight: 700;
}

.目标表单 label > small,
.表单说明 {
  margin: 0;
  color: #7d8fa3;
  font-size: 10.5px;
  line-height: 1.6;
}

.目标表单双列 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.详情元信息 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

.详情元信息 > div {
  display: grid;
  gap: 4px;
  padding: 9px 11px;
  border: 1px solid #e4edf6;
  border-radius: 7px;
  background: #f8fbff;
}

.详情元信息 span {
  color: #7d8fa3;
  font-size: 10px;
}

.详情元信息 strong {
  overflow-wrap: anywhere;
  color: #1f3b5f;
  font-size: 11px;
}

.详情元信息 .跨列 {
  grid-column: 1 / -1;
}

.尝试标题 {
  margin: 17px 0 8px;
  font-size: 13px;
}

.尝试记录 {
  padding: 10px 0;
  border-top: 1px solid #e8eff7;
  font-size: 11px;
}

.尝试记录 > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.尝试记录 p {
  margin: 5px 0 0;
  overflow-wrap: anywhere;
  color: #65788c;
}

.尝试记录 small {
  display: block;
  margin-top: 5px;
  color: #96a4b3;
  font-size: 10px;
}

@media (max-width: 900px) {
  .概览指标,
  .事件网格,
  .投递筛选 {
    grid-template-columns: 1fr;
  }

  .目标卡片 {
    flex-direction: column;
  }

  .目标操作 {
    justify-content: flex-start;
    max-width: none;
  }
}
</style>

<style>
.webhook-dialog {
  display: flex;
  flex-direction: column;
  max-height: 92vh;
  margin-top: 4vh !important;
}

.webhook-dialog .el-dialog__body {
  flex: 1;
  overflow-y: auto;
}
</style>
