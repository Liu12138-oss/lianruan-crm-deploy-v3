import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 管理员脚本地址 = resolve(process.cwd(), "public/admin-app.js");
const 管理员页面地址 = resolve(process.cwd(), "public/admin.html");

describe("正式管理员业务事件外发页面", () => {
  it("仅超级管理员显示入口并注册独立内部路由", async () => {
    const 脚本 = await readFile(管理员脚本地址, "utf8");

    expect(脚本).toContain(
      `v-if="isSuperAdmin" :class="{active:$route.path==='/webhook-integration'}" @click="go('/webhook-integration')"`,
    );
    expect(脚本).toContain("业务事件外发");
    expect(脚本).toContain("'/webhook-integration': '业务事件外发'");
    expect(脚本).toContain("{ path: 'webhook-integration', component: WebhookIntegration }");
    expect(脚本).toContain(
      "if (to.path === '/webhook-integration' && store.user?.role !== 'superadmin') return '/dashboard';",
    );
  });

  it("使用不附加 operatorId 的独立请求函数访问严格白名单接口", async () => {
    const 脚本 = await readFile(管理员脚本地址, "utf8");

    expect(脚本).toContain("async function webhookAdminRequest(method, endpoint, body = null)");
    expect(脚本).toContain("window.fetch(`/api/integrations/webhooks${endpoint}`");
    expect(脚本).toContain("webhookAdminRequest('GET', '/overview')");
    expect(脚本).toContain(
      "webhookAdminRequest('PUT', '/state', { enabled: 启用, confirm: true })",
    );
    expect(脚本).not.toContain("apiRequest('GET', '/integrations/webhooks");
  });

  it("页面覆盖事件勾选、多目标维护、试发、投递查询和风险提示", async () => {
    const 脚本 = await readFile(管理员脚本地址, "utf8");

    expect(脚本).toContain("推送内容勾选");
    expect(脚本).toContain("保存勾选");
    expect(脚本).toContain("新增目标");
    expect(脚本).toContain("编辑目标时密钥留空表示保持原密钥");
    expect(脚本).toContain("发起试发");
    expect(脚本).toContain("投递记录");
    expect(脚本).toContain("HTTP 明文风险");
    expect(脚本).toContain("历史事件不补发");
    expect(脚本).toContain("目标密钥只写不回显");
    expect(脚本).toContain("window.confirm");
  });

  it("管理员页面加载最新脚本版本", async () => {
    const 页面 = await readFile(管理员页面地址, "utf8");

    expect(页面).toContain('<script src="admin-app.js?v=170"></script>');
  });
});
