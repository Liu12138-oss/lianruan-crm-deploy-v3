<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { 查询超30天未跟进提醒, type 超30天未跟进提醒 } from "../api/message-client.js";

const 路由 = useRoute();
const 路由器 = useRouter();
const 打开 = ref(false);
const 数据 = ref<超30天未跟进提醒 | null>(null);
let 已检查 = false;

const 是管理端 = computed(
  () => 路由.path.startsWith("/admin") || 路由.path.startsWith("/mobile/admin"),
);

const 登录提醒键 = computed(() =>
  是管理端.value
    ? "lianruan_overdue_login_prompted_admin"
    : "lianruan_overdue_login_prompted_partner",
);

const 客户入口 = computed(() => {
  if (路由.path.startsWith("/mobile")) {
    return 是管理端.value ? "/mobile/admin/business" : "/mobile/partner/registrations";
  }
  return 是管理端.value ? "/admin/registration" : "/partner/registration";
});

const 商机入口 = computed(() => {
  if (路由.path.startsWith("/mobile")) {
    return 是管理端.value ? "/mobile/admin/business" : "/mobile/partner/opportunities";
  }
  return 是管理端.value ? "/admin/opportunity" : "/partner/opportunity";
});

function 已在本登录会话提醒(): boolean {
  try {
    return window.localStorage.getItem(登录提醒键.value) === "1";
  } catch {
    return false;
  }
}

function 标记已提醒(): void {
  try {
    window.localStorage.setItem(登录提醒键.value, "1");
  } catch {
    // 浏览器禁用本地存储时忽略标记，不阻塞提醒展示。
  }
}

async function 检查提醒(): Promise<void> {
  if (已检查) return;
  if (已在本登录会话提醒()) {
    已检查 = true;
    return;
  }
  已检查 = true;
  try {
    const 结果 = await 查询超30天未跟进提醒(20);
    标记已提醒();
    if (结果.total > 0) {
      数据.value = 结果;
      打开.value = true;
    }
  } catch {
    // 登录提醒失败不阻塞正常登录；不写入标记，重新登录后可继续尝试。
    已检查 = false;
  }
}

function 关闭(): void {
  打开.value = false;
}

function 查看客户(): void {
  关闭();
  void 路由器.push(客户入口.value);
}

function 查看商机(): void {
  关闭();
  void 路由器.push(商机入口.value);
}

onMounted(() => {
  void 检查提醒();
});
</script>

<template>
  <Teleport to="body">
    <div v-if="打开 && 数据" class="modal-overlay" @click.self="关闭">
      <section
        class="modal modal-lg overdue-login-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="overdue-login-title"
      >
        <header class="modal-header">
          <h2 id="overdue-login-title" class="modal-title">超过 30 天未跟进提醒</h2>
          <button class="modal-close" type="button" aria-label="关闭" @click="关闭">×</button>
        </header>
        <div class="modal-body">
          <p class="overdue-login-summary">
            当前有
            <strong>{{ 数据.total }}</strong>
            条记录超过 30 天未跟进，其中客户
            <strong>{{ 数据.registrationCount }}</strong>
            条、商机
            <strong>{{ 数据.opportunityCount }}</strong>
            条。
          </p>
          <div v-if="数据.items.length" class="overdue-login-list">
            <article
              v-for="item in 数据.items"
              :key="`${item.aggregateType}-${item.aggregateId}`"
              class="overdue-login-item"
            >
              <div class="overdue-login-item__head">
                <span
                  class="overdue-login-tag"
                  :class="
                    item.aggregateType === 'registration' ? 'is-registration' : 'is-opportunity'
                  "
                >
                  {{ item.aggregateType === "registration" ? "客户" : "商机" }}
                </span>
                <strong>{{ item.customerName || "未填写客户名称" }}</strong>
                <span class="overdue-login-days">已 {{ item.inactiveDays }} 天未跟进</span>
              </div>
              <div class="overdue-login-item__meta">
                <span>编号：{{ item.businessNo || "—" }}</span>
                <span>负责人：{{ item.ownerName || "未指派" }}</span>
                <span>渠道：{{ item.partnerName || "—" }}</span>
                <span>区域：{{ item.regionName || "—" }}</span>
              </div>
            </article>
          </div>
          <p v-if="数据.total > 数据.items.length" class="overdue-login-hint">
            仅展示未跟进时间最长的前 {{ 数据.items.length }} 条，完整明细请进入对应列表查看。
          </p>
        </div>
        <footer class="modal-footer">
          <button
            v-if="数据.registrationCount > 0"
            class="btn btn-default"
            type="button"
            @click="查看客户"
          >
            查看客户（{{ 数据.registrationCount }}）
          </button>
          <button
            v-if="数据.opportunityCount > 0"
            class="btn btn-default"
            type="button"
            @click="查看商机"
          >
            查看商机（{{ 数据.opportunityCount }}）
          </button>
          <button class="btn btn-primary" type="button" @click="关闭">知道了</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.overdue-login-summary {
  margin: 0 0 14px;
  color: var(--text-secondary);
  line-height: 1.7;
}

.overdue-login-summary strong {
  margin: 0 2px;
  color: var(--danger);
}

.overdue-login-list {
  display: flex;
  max-height: 360px;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
}

.overdue-login-item {
  padding: 11px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg);
}

.overdue-login-item__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.overdue-login-item__head strong {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: var(--text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.overdue-login-tag {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  font-weight: 700;
}

.overdue-login-tag.is-registration {
  background: rgba(37, 99, 199, 0.12);
  color: var(--primary);
}

.overdue-login-tag.is-opportunity {
  background: rgba(255, 149, 0, 0.14);
  color: var(--warning);
}

.overdue-login-days {
  flex: 0 0 auto;
  color: var(--danger);
  font-weight: 700;
}

.overdue-login-item__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 7px;
  color: var(--text-tertiary);
  line-height: 1.5;
}

.overdue-login-hint {
  margin: 12px 0 0;
  color: var(--text-tertiary);
  line-height: 1.5;
}
</style>
