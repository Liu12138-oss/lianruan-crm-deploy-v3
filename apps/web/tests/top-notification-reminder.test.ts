import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(process.cwd(), 路径), "utf8");
}

describe("顶栏通知与页面提醒", () => {
  it("未读数接口返回顶栏数字，超过 99 显示 99+", async () => {
    const [客户端, 组件] = await Promise.all([
      读取("src/api/message-client.ts"),
      读取("src/components/V2TopActions.vue"),
    ]);
    expect(客户端).toContain("/api/messages/notifications/unread-count");
    expect(客户端).toContain("查询未读消息数");
    expect(组件).toContain("未读徽标文本");
    expect(组件).toContain('未读数量.value > 99 ? "99+"');
    expect(组件).toContain("notif-count");
  });

  it("桌面端每 30 秒刷新未读，窗口焦点和页面恢复时立即刷新", async () => {
    const 组件 = await 读取("src/components/V2TopActions.vue");
    expect(组件).toContain("30_000");
    expect(组件).toContain("visibilitychange");
    expect(组件).toContain('window.addEventListener("focus"');
    expect(组件).toContain("onBeforeUnmount");
  });

  it("登录后有未读即提醒，之后新消息也显示非阻塞提醒卡并避免重复提示", async () => {
    const 组件 = await 读取("src/components/V2TopActions.vue");
    expect(组件).toContain("未读消息提醒");
    expect(组件).toContain("lianruan_notification_login_prompted");
    expect(组件).toContain("应显示登录未读提醒");
    expect(组件).toContain("新消息提醒");
    expect(组件).toContain("已提示消息编号");
    expect(组件).toContain("查看新消息提醒");
    expect(组件).toContain("收起新消息提醒");
    expect(组件).toContain("12_000");
  });

  it("新登录和退出会话会清理登录提醒标记，保证重新登录再次提醒", async () => {
    const 认证客户端 = await 读取("src/api/auth-client.ts");
    expect(认证客户端).toContain("清理登录未读提醒标记");
    expect(认证客户端).toContain('"lianruan_notification_login_prompted_admin"');
    expect(认证客户端).toContain('"lianruan_notification_login_prompted_partner"');
  });

  it("管理端和渠道端统一使用顶栏通知入口，不再重复渲染消息中心铃铛", async () => {
    const [管理布局, 渠道布局, 样式] = await Promise.all([
      读取("src/layouts/AdminLayout.vue"),
      读取("src/layouts/PartnerLayout.vue"),
      读取("src/styles/theme.css"),
    ]);
    expect(管理布局).not.toContain('to="/admin/notifications" title="消息中心"');
    expect(管理布局).toContain("<V2TopActions");
    expect(渠道布局).toContain("<V2TopActions");
    expect(样式).toContain(".notif-toast");
    expect(样式).toContain(".notif-count");
  });
});
