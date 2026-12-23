import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("消息规则页展示未跟进提醒", () => {
  it("合并读取定时规则并展示客户和商机未跟进类型", async () => {
    const 页面 = await readFile(
      resolve(process.cwd(), "src/features/message/MessageSettingsPage.vue"),
      "utf8",
    );

    expect(页面).toContain("reminderItems");
    expect(页面).toContain("crm.registration.inactivity");
    expect(页面).toContain("crm.opportunity.inactivity");
    expect(页面).toContain("是定时提醒");
    expect(页面).toContain('inactivity: "未跟进提醒"');
  });
});
