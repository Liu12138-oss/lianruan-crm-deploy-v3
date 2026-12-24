import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("移动端超过30天未跟进登录提醒", () => {
  it("移动消息客户端、登录逻辑、弹窗和样式均已接入", async () => {
    const [客户端, 应用脚本, 页面, 样式] = await Promise.all([
      readFile(resolve(process.cwd(), "public/message-client.js"), "utf8"),
      readFile(resolve(process.cwd(), "public/mobile-app.js"), "utf8"),
      readFile(resolve(process.cwd(), "public/mobile.html"), "utf8"),
      readFile(resolve(process.cwd(), "public/mobile.css"), "utf8"),
    ]);

    expect(客户端).toContain("overdueInactivity");
    expect(客户端).toContain("/inactivity-overdue");
    expect(应用脚本).toContain("overdueLoginPromptedKey");
    expect(应用脚本).toContain("clearLoginPromptMarkers");
    expect(应用脚本).toContain("checkOverdueReminder");
    expect(应用脚本).toContain("lianruan_overdue_login_prompted_");
    expect(页面).toContain("超过 30 天未跟进提醒");
    expect(页面).toContain("overdueReminder.visible");
    expect(样式).toContain(".overdue-dialog");
  });
});
