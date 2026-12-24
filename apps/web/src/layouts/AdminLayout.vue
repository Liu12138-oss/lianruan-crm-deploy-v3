<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";

import V2BatchActions from "../components/V2BatchActions.vue";
import V2TopActions from "../components/V2TopActions.vue";
import InactivityOverdueReminder from "../components/InactivityOverdueReminder.vue";
import QuickQuoteDialog from "../features/quote/QuickQuoteDialog.vue";
import { 当前页面主操作状态, 触发当前页面主操作 } from "../shared/actions/current-page-action.js";
import { 当前列表导出状态, 触发当前列表导出 } from "../shared/export/current-list-export.js";
import {
  判断子项激活,
  判断导航激活,
  取当前一级导航,
  可见管理端顶部导航,
} from "../shared/navigation/admin-navigation.js";
import { 判断平台角色 } from "../shared/permission/role.js";
import { useSessionStore } from "../stores/session.js";

interface 顶栏动作实例 {
  打开修改密码弹窗: () => void;
}

const 路由 = useRoute();
const 会话 = useSessionStore();
const 顶栏动作 = ref<顶栏动作实例 | null>(null);
/** 悬停或点击展开的一级菜单简称，空串表示未展开。 */
const 展开菜单 = ref("");
const 快速报价打开 = ref(false);

const 用户简称 = computed(() => (会话.用户名 || "用户").slice(0, 1));
const 导航项 = computed(() => 可见管理端顶部导航(会话.user));
const 二级菜单 = computed(() => 取当前一级导航(路由.path, 导航项.value));
const 页面主操作 = computed(() => 当前页面主操作状态().value);
const 模块主操作 = computed(() => {
  const 路径 = 路由.path;
  if (路径 === "/admin/registration/new") return { 文案: "新建客户" };
  if (路径.startsWith("/admin/registration"))
    return { 文案: "新建客户", 目标: "/admin/registration/new" };
  if (路径 === "/admin/leads/new" || 路径.startsWith("/admin/leads/"))
    return { 文案: "新建线索" };
  if (路径.startsWith("/admin/leads"))
    return { 文案: "新建线索", 目标: "/admin/leads/new" };
  if (路径 === "/admin/opportunity/new") return { 文案: "新建商机" };
  if (路径.startsWith("/admin/opportunity"))
    return { 文案: "新建商机", 目标: "/admin/opportunity/new" };
  if (路径 === "/admin/quote/new") return { 文案: "新建报价" };
  if (路径.startsWith("/admin/quote")) return { 文案: "新建报价", 目标: "/admin/quote/new" };
  if (路径.startsWith("/admin/order")) return { 文案: "新建订单" };
  if (路径.startsWith("/admin/products")) return { 文案: "新建产品" };
  if (路径.startsWith("/admin/partners")) return { 文案: "新建渠道商" };
  return { 文案: "新建" };
});
/** 客户、商机与渠道列表同时提供批量导入入口；放在顶栏可避免必须先选中一条记录才能看到。 */
const 模块导入操作 = computed(() => {
  const 路径 = 路由.path;
  if (路径 === "/admin/registration" || 路径 === "/admin/registration/import")
    return { 文案: "批量导入", 目标: "/admin/registration/import" };
  if (路径 === "/admin/opportunity" || 路径 === "/admin/opportunity/import")
    return { 文案: "批量导入", 目标: "/admin/opportunity/import" };
  if (路径 === "/admin/partners" || 路径 === "/admin/partners/import")
    return { 文案: "批量导入", 目标: "/admin/partners/import" };
  if (路径 === "/admin/leads")
    return { 文案: "批量导入", 目标: "/admin/leads?import=1" };
  return null;
});
/** 列表页挂载后才具备导出能力；其余页面保留同一槽位并置灰，避免顶栏宽度跳动。 */
const 可批量导出 = computed(() => 当前列表导出状态().value !== null);
const 角色名称 = computed(() => {
  const 角色 = 判断平台角色(会话.user);
  if (角色 === "superadmin") return "超级管理员";
  if (角色 === "region_manager") return "区域管理员";
  return 会话.角色名 || "平台用户";
});
function 修改密码() {
  顶栏动作.value?.打开修改密码弹窗();
}

async function 批量导出当前列表() {
  if (!可批量导出.value) return;
  try {
    await 触发当前列表导出();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "批量导出失败，请稍后重试。");
  }
}

async function 执行页面主操作() {
  await 触发当前页面主操作();
}

async function 退出() {
  await 会话.退出系统();
  window.location.replace("/login");
}
</script>

<template>
  <main class="v2-桌面布局 v2-管理端布局 v2-顶部导航布局" :class="{ 'v2-带二级导航': !!二级菜单 }">
    <header class="v2-顶部业务导航">
      <RouterLink class="v2-导航品牌" to="/admin/dashboard" aria-label="联软CRM系统">
        <span class="v2-导航品牌标识">L</span>
        <span class="v2-导航品牌文字">
          <strong>联软CRM系统</strong>
        </span>
      </RouterLink>

      <nav class="v2-一级导航" aria-label="管理端一级导航">
        <div
          v-for="item in 导航项"
          :key="item.路径"
          class="v2-一级导航组"
          @mouseenter="展开菜单 = item.子项?.length ? item.名称 : ''"
          @mouseleave="展开菜单 = ''"
        >
          <RouterLink
            class="v2-一级导航项"
            :class="{ active: 判断导航激活(路由.path, item) }"
            :to="item.路径"
            :title="item.名称"
            @click="展开菜单 = ''"
          >
            <span>{{ item.名称 }}</span>
            <i v-if="item.子项?.length" class="v2-一级导航箭头" aria-hidden="true"></i>
          </RouterLink>
          <div v-if="item.子项?.length && 展开菜单 === item.名称" class="v2-二级导航浮层">
            <RouterLink
              v-for="子项 in item.子项"
              :key="子项.路径"
              class="v2-二级导航项"
              :class="{ active: 判断子项激活(路由.path, 子项) }"
              :to="子项.路径"
              @click="展开菜单 = ''"
            >
              <strong>{{ 子项.名称 }}</strong>
              <small>{{ 子项.描述 }}</small>
            </RouterLink>
          </div>
        </div>
      </nav>

      <div class="v2-顶部业务动作">
        <button
          class="v2-顶部主操作 v2-顶部次操作 v2-顶部操作槽 v2-快速报价入口"
          type="button"
          @click="快速报价打开 = true"
        >
          ⚡ 快速报价
        </button>
        <button
          v-if="页面主操作"
          class="v2-顶部主操作 v2-顶部操作槽"
          type="button"
          @click="执行页面主操作"
        >
          ＋ {{ 页面主操作.文案 }}
        </button>
        <RouterLink
          v-else-if="模块主操作.目标"
          class="v2-顶部主操作 v2-顶部操作槽"
          :to="模块主操作.目标"
        >
          ＋ {{ 模块主操作.文案 }}
        </RouterLink>
        <button v-else class="v2-顶部主操作 v2-顶部操作槽" type="button" disabled>
          ＋ {{ 模块主操作.文案 }}
        </button>
        <V2BatchActions
          :导入目标="模块导入操作?.目标 || null"
          :可导出="可批量导出"
          @导出="批量导出当前列表"
        />
        <a
          class="v2-顶部主操作 v2-顶部次操作 v2-顶部操作槽 v2-产品资源平台入口"
          href="http://10.19.62.188"
          target="_blank"
          rel="noopener noreferrer"
          title="产品资源平台"
        >
          产品资源平台
        </a>
        <V2TopActions ref="顶栏动作" :用户名="会话.用户名" />
        <InactivityOverdueReminder />
        <span class="v2-顶部用户">
          <span class="v2-顶部头像">{{ 用户简称 }}</span>
          <span class="v2-顶部用户文案">
            <strong>{{ 会话.用户名 }}</strong>
            <small>{{ 角色名称 }}</small>
          </span>
          <button class="v2-修改密码" type="button" title="修改密码" @click="修改密码">
            修改密码
          </button>
          <button class="v2-顶部退出" type="button" title="退出登录" @click="退出">退出</button>
        </span>
      </div>
    </header>

    <nav v-if="二级菜单?.子项?.length" class="v2-二级导航条" aria-label="管理配置二级导航">
      <span class="v2-二级导航条标题">{{ 二级菜单.名称 }}</span>
      <RouterLink
        v-for="子项 in 二级菜单.子项"
        :key="子项.路径"
        class="v2-二级导航条项"
        :class="{ active: 判断子项激活(路由.path, 子项) }"
        :to="子项.路径"
      >
        {{ 子项.名称 }}
      </RouterLink>
    </nav>

    <section class="v2-内容区">
      <main class="v2-页面内容">
        <RouterView />
      </main>
    </section>
    <QuickQuoteDialog v-model="快速报价打开" />
  </main>
</template>
