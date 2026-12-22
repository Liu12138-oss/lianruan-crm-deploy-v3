<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";

import { 修改当前密码 } from "../api/auth-client.js";
import type { 阶段9记录 } from "../api/business-client.js";
import { 查询未读消息数, 查询统一消息列表, 标记统一消息已读 } from "../api/message-client.js";

defineProps<{
  用户名: string;
}>();

const 路由 = useRoute();
const 通知打开 = ref(false);
const 通知列表 = ref<阶段9记录[]>([]);
const 通知加载中 = ref(false);
const 未读数量 = ref(0);
const 新消息提醒 = ref<{
  类型: "登录未读" | "新消息";
  数量: number;
  最新: 阶段9记录 | null;
} | null>(null);
const 修改密码打开 = ref(false);
const 密码提交中 = ref(false);
const 密码错误 = ref("");
const 密码表单 = reactive({
  oldPassword: "",
  newPassword: "",
  confirmPassword: "",
});

const 当前是管理端 = computed(() => 路由.path.startsWith("/admin"));
const 未读徽标文本 = computed(() => (未读数量.value > 99 ? "99+" : String(未读数量.value)));
const 通知按钮标题 = computed(() =>
  未读数量.value > 0 ? `通知（${未读数量.value} 条未读）` : "通知",
);

function 登录提醒存储键(): string {
  return 当前是管理端.value
    ? "lianruan_notification_login_prompted_admin"
    : "lianruan_notification_login_prompted_partner";
}

function 应显示登录未读提醒(未读数: number): boolean {
  if (未读数 <= 0) return false;
  try {
    return window.localStorage.getItem(登录提醒存储键()) !== "1";
  } catch {
    return true;
  }
}

function 标记登录未读提醒已展示(): void {
  try {
    window.localStorage.setItem(登录提醒存储键(), "1");
  } catch {
    // 浏览器禁用本地存储时忽略防重复标记，不影响提醒本身。
  }
}

const 已提示消息编号 = new Set<string>();
let 初始同步完成 = false;
let 刷新中 = false;
let 未读轮询定时器 = 0;
let 提醒自动关闭定时器 = 0;

function 消息编号(item: 阶段9记录): string {
  return String(item.id || item.编号 || "");
}

function 是未读(item: 阶段9记录): boolean {
  return item.状态 === "unread" || item.状态名称 === "未读";
}

function 记录已提示(列表: 阶段9记录[]): void {
  for (const item of 列表) {
    const 编号 = 消息编号(item);
    if (编号) 已提示消息编号.add(编号);
  }
  if (已提示消息编号.size > 500) {
    const 保留 = [...已提示消息编号].slice(-300);
    已提示消息编号.clear();
    for (const 编号 of 保留) 已提示消息编号.add(编号);
  }
}

async function 切换通知() {
  通知打开.value = !通知打开.value;
  收起新消息提醒();
  if (通知打开.value) await 刷新通知列表();
}

async function 刷新通知列表() {
  if (通知加载中.value) return;
  通知加载中.value = true;
  try {
    const [计数结果, 列表结果] = await Promise.all([
      查询未读消息数(),
      查询统一消息列表({ limit: 20 }),
    ]);
    未读数量.value = 计数结果.unreadCount;
    通知列表.value = 列表结果.数据;
    记录已提示(通知列表.value);
    初始同步完成 = true;
  } catch {
    // 刷新失败保留上次列表，避免打开面板时突然清空。
  } finally {
    通知加载中.value = false;
  }
}

async function 初始化通知() {
  if (刷新中) return;
  刷新中 = true;
  try {
    const [计数结果, 列表结果] = await Promise.all([
      查询未读消息数(),
      查询统一消息列表({ limit: 20 }),
    ]);
    未读数量.value = 计数结果.unreadCount;
    通知列表.value = 列表结果.数据;
    记录已提示(通知列表.value);
    初始同步完成 = true;
    尝试显示登录未读提醒(计数结果.unreadCount, 列表结果.数据);
  } catch {
    // 初始化失败保持静默，后续轮询会继续尝试。
  } finally {
    刷新中 = false;
  }
}

async function 刷新未读(允许弹窗 = true) {
  if (刷新中 || document.hidden) return;
  刷新中 = true;
  try {
    const { unreadCount } = await 查询未读消息数();
    const 上次未读 = 未读数量.value;
    未读数量.value = unreadCount;
    if (!初始同步完成) {
      if (!通知列表.value.length) {
        const 列表结果 = await 查询统一消息列表({ limit: 20 });
        通知列表.value = 列表结果.数据;
      }
      记录已提示(通知列表.value);
      初始同步完成 = true;
      尝试显示登录未读提醒(unreadCount, 通知列表.value);
      return;
    }
    if (unreadCount <= 上次未读) return;
    if (通知打开.value) {
      const 列表结果 = await 查询统一消息列表({ limit: 20 });
      通知列表.value = 列表结果.数据;
      记录已提示(通知列表.value);
      return;
    }
    if (!允许弹窗) return;
    const 列表结果 = await 查询统一消息列表({ limit: 20 });
    通知列表.value = 列表结果.数据;
    const 新消息 = 通知列表.value.filter(
      (item) => 是未读(item) && !已提示消息编号.has(消息编号(item)),
    );
    记录已提示(通知列表.value);
    if (新消息.length) {
      显示提醒卡({ 类型: "新消息", 数量: 新消息.length, 最新: 新消息[0] ?? null });
    }
  } catch {
    // 未读轮询失败静默处理，不打断用户当前操作。
  } finally {
    刷新中 = false;
  }
}

function 显示提醒卡(数据: NonNullable<typeof 新消息提醒.value>): void {
  新消息提醒.value = 数据;
  window.clearTimeout(提醒自动关闭定时器);
  提醒自动关闭定时器 = window.setTimeout(() => {
    新消息提醒.value = null;
  }, 12_000);
}

function 尝试显示登录未读提醒(未读数: number, 列表: 阶段9记录[]): void {
  if (!应显示登录未读提醒(未读数)) return;
  const 最新 = 列表.find(是未读) || 列表[0] || null;
  显示提醒卡({ 类型: "登录未读", 数量: 未读数, 最新 });
  标记登录未读提醒已展示();
}

function 收起新消息提醒(): void {
  window.clearTimeout(提醒自动关闭定时器);
  新消息提醒.value = null;
}

async function 查看新消息提醒(): Promise<void> {
  收起新消息提醒();
  通知打开.value = true;
  await 刷新通知列表();
}

function 处理页面可见性(): void {
  if (document.visibilityState === "visible") void 刷新未读(true);
}

function 处理窗口聚焦(): void {
  void 刷新未读(true);
}

async function 全部已读() {
  try {
    await 标记统一消息已读();
    通知列表.value = 通知列表.value.map((item) => ({
      ...item,
      状态: "read",
      状态名称: "已读",
    }));
    未读数量.value = 0;
    收起新消息提醒();
    ElMessage.success("通知已全部标记为已读。");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "通知标记失败。");
  }
}

async function 标记单条已读(item: 阶段9记录) {
  if (!是未读(item)) return;
  if (!item.id) {
    ElMessage.error("通知编号缺失，请刷新后重试。");
    return;
  }
  try {
    // 单条已读必须写回服务端；只改前端状态会在刷新后被未读数据覆盖。
    await 标记统一消息已读(item.id);
    item.状态 = "read";
    item.状态名称 = "已读";
    未读数量.value = Math.max(0, 未读数量.value - 1);
    已提示消息编号.add(消息编号(item));
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "通知标记失败。");
  }
}

function 打开修改密码弹窗() {
  密码表单.oldPassword = "";
  密码表单.newPassword = "";
  密码表单.confirmPassword = "";
  密码错误.value = "";
  修改密码打开.value = true;
}

function 关闭修改密码弹窗() {
  修改密码打开.value = false;
}

async function 提交修改密码() {
  密码错误.value = "";
  if (!密码表单.oldPassword) {
    密码错误.value = "请输入当前密码";
    return;
  }
  if (!密码表单.newPassword) {
    密码错误.value = "请输入新密码";
    return;
  }
  if (密码表单.newPassword.length < 6) {
    密码错误.value = "新密码长度不能少于6位";
    return;
  }
  if (密码表单.newPassword !== 密码表单.confirmPassword) {
    密码错误.value = "两次输入的新密码不一致";
    return;
  }

  密码提交中.value = true;
  try {
    await 修改当前密码({
      oldPassword: 密码表单.oldPassword,
      newPassword: 密码表单.newPassword,
    });
    ElMessage.success("密码已修改，请使用新密码重新登录。");
    修改密码打开.value = false;
    window.setTimeout(() => {
      window.location.replace("/login?passwordChanged=1");
    }, 300);
  } catch (error) {
    密码错误.value = error instanceof Error ? error.message : "密码修改失败，请稍后重试。";
  } finally {
    密码提交中.value = false;
  }
}

function 通知描述(item: 阶段9记录 | null) {
  if (!item) return "请打开通知中心查看未读消息。";
  const raw = item.原始数据 || {};
  return String(
    raw.desc || raw.description || raw.message || raw.body || item.负责人 || "暂无通知详情",
  );
}

function 通知时间(item: 阶段9记录) {
  const raw = item.原始数据 || {};
  const value = String(raw.time || item.创建时间 || "");
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

onMounted(() => {
  void 初始化通知();
  未读轮询定时器 = window.setInterval(() => void 刷新未读(true), 30_000);
  document.addEventListener("visibilitychange", 处理页面可见性);
  window.addEventListener("focus", 处理窗口聚焦);
});

onBeforeUnmount(() => {
  window.clearInterval(未读轮询定时器);
  收起新消息提醒();
  document.removeEventListener("visibilitychange", 处理页面可见性);
  window.removeEventListener("focus", 处理窗口聚焦);
});

defineExpose({ 打开修改密码弹窗 });
</script>

<template>
  <div class="v2-顶部动作">
    <button
      type="button"
      class="v2-通知铃铛"
      :title="通知按钮标题"
      :aria-label="通知按钮标题"
      @click="切换通知"
    >
      🔔
      <span v-if="未读数量" class="notif-count">{{ 未读徽标文本 }}</span>
    </button>
    <button type="button" title="帮助">❓</button>
    <span>{{ 用户名.slice(0, 6) }}{{ 用户名.length > 6 ? "…" : "" }}</span>
  </div>

  <Teleport to="body">
    <aside class="notif-panel" :class="{ open: 通知打开 }" aria-label="通知中心">
      <header class="notif-panel__header">
        <strong>
          通知中心
          <span v-if="未读数量" class="notif-panel__unread">未读 {{ 未读数量 }}</span>
        </strong>
        <div class="notif-panel__actions">
          <button type="button" @click="全部已读">全部已读</button>
          <RouterLink
            v-if="当前是管理端"
            class="notif-panel__all"
            to="/admin/notifications"
            @click="通知打开 = false"
          >
            查看全部
          </RouterLink>
        </div>
      </header>
      <div class="notif-panel__body">
        <div v-if="通知加载中 && !通知列表.length" class="notif-empty">通知加载中...</div>
        <template v-else>
          <button
            v-for="item in 通知列表"
            :key="item.id"
            class="notif-item"
            :class="{ unread: item.状态 === 'unread' || item.状态名称 === '未读' }"
            type="button"
            @click="标记单条已读(item)"
          >
            <span class="ni-title">{{ item.标题 }}</span>
            <span class="ni-desc">{{ 通知描述(item) }}</span>
            <span class="ni-time">{{ 通知时间(item) }}</span>
          </button>
        </template>
        <div v-if="!通知加载中 && !通知列表.length" class="notif-empty">暂无通知</div>
      </div>
    </aside>
    <button
      v-if="通知打开"
      class="notif-mask"
      type="button"
      aria-label="关闭通知中心"
      @click="通知打开 = false"
    ></button>

    <aside v-if="新消息提醒" class="notif-toast" role="status" aria-live="polite">
      <header class="notif-toast__head">
        <strong>
          {{ 新消息提醒.类型 === "登录未读" ? "未读消息提醒" : "新消息提醒" }}
          <span class="notif-toast__count">
            {{
              新消息提醒.类型 === "登录未读"
                ? `共 ${新消息提醒.数量} 条未读`
                : `${新消息提醒.数量} 条`
            }}
          </span>
        </strong>
        <button
          type="button"
          class="notif-toast__close"
          title="关闭新消息提醒"
          aria-label="关闭新消息提醒"
          @click="收起新消息提醒"
        >
          ×
        </button>
      </header>
      <button
        v-if="新消息提醒.最新"
        type="button"
        class="notif-toast__body"
        @click="查看新消息提醒"
      >
        <strong>{{ 新消息提醒.最新.标题 || "您有新的消息" }}</strong>
        <p>{{ 通知描述(新消息提醒.最新) }}</p>
      </button>
      <p v-else class="notif-toast__empty">请打开通知中心查看未读消息。</p>
      <footer class="notif-toast__foot">
        <button type="button" class="notif-toast__action" @click="查看新消息提醒">查看消息</button>
      </footer>
    </aside>

    <div v-if="修改密码打开" class="modal-overlay" @click.self="关闭修改密码弹窗">
      <section class="modal v2-password-modal">
        <header class="modal-header">
          <h2 class="modal-title">修改密码</h2>
          <button class="modal-close" type="button" @click="关闭修改密码弹窗">×</button>
        </header>
        <div class="modal-body">
          <div class="form-grid v2-password-form">
            <label class="form-item full">
              <span class="form-label">当前密码</span>
              <input
                v-model="密码表单.oldPassword"
                class="form-control"
                placeholder="请输入当前密码"
                type="password"
              />
            </label>
            <label class="form-item full">
              <span class="form-label">新密码</span>
              <input
                v-model="密码表单.newPassword"
                class="form-control"
                placeholder="请输入新密码（至少6位）"
                type="password"
              />
            </label>
            <label class="form-item full">
              <span class="form-label">确认新密码</span>
              <input
                v-model="密码表单.confirmPassword"
                class="form-control"
                placeholder="请再次输入新密码"
                type="password"
              />
            </label>
            <p v-if="密码错误" class="v2-password-error">{{ 密码错误 }}</p>
          </div>
        </div>
        <footer class="modal-footer">
          <button class="btn btn-default" type="button" @click="关闭修改密码弹窗">取消</button>
          <button
            class="btn btn-primary"
            type="button"
            :disabled="密码提交中"
            @click="提交修改密码"
          >
            {{ 密码提交中 ? "提交中..." : "确认修改" }}
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>
