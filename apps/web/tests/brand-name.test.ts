import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("新 UI 系统名称", () => {
  it("管理端、渠道端和登录页统一显示联软CRM系统", async () => {
    const [管理端, 渠道端, 登录页, 页面入口] = await Promise.all([
      读取("src/layouts/AdminLayout.vue"),
      读取("src/layouts/PartnerLayout.vue"),
      读取("src/pages/LoginPage.vue"),
      读取("index.html"),
    ]);

    expect(管理端).toContain("aria-label=\"联软CRM系统\"");
    expect(管理端).toContain("<strong>联软CRM系统</strong>");
    expect(管理端).not.toContain("<strong>联软渠道管理平台</strong>");
    expect(渠道端).toContain("aria-label=\"联软CRM系统\"");
    expect(渠道端).toContain("<strong>联软CRM系统</strong>");
    expect(渠道端).not.toContain("<strong>联软渠道管理平台</strong>");
    expect(登录页).toContain("<h1>联软CRM系统</h1>");
    expect(页面入口).toContain("<title>联软CRM系统</title>");
  });
});
