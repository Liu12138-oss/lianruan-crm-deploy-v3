import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 排版锁地址 = resolve(process.cwd(), "src/styles/war-typography-lock.css");

describe("新 UI 全站字号锁", () => {
  it("只允许 24/18/25/12px 四档字号", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");
    const 字号集 = new Set(
      [...样式.matchAll(/font-size:\s*(\d+)px\s*!important/g)].map((匹配) => 匹配[1]),
    );

    expect([...字号集].sort()).toEqual(["12", "18", "24", "25"]);
  });

  it("一级导航按正文 12px、加粗和 4px 间距统一", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");

    expect(样式).toMatch(
      /\.v2-桌面布局 \.v2-顶部业务导航 \.v2-一级导航 \{[\s\S]*?gap: 4px !important;/,
    );
    expect(样式).toMatch(
      /\.v2-桌面布局 \.v2-顶部业务导航 \.v2-一级导航项 span[\s\S]*?font-size: 12px !important;[\s\S]*?font-weight: 700 !important;/,
    );
  });

  it("403/404/维护/会话失效页使用 24px 一级标题和 12px 其余文字", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");

    expect(样式).toMatch(/\.状态页,\n\.状态页 \*,[\s\S]*?font-family: var\(--font\) !important;/);
    expect(样式).toMatch(/\.状态页,\n\.状态页 \* \{[\s\S]*?font-size: 12px !important;/);
    expect(样式).toMatch(/\.状态页 h1 \{[\s\S]*?font-size: 24px !important;/);
    expect(样式).toMatch(/\.状态页 \.主按钮 \{[\s\S]*?font-weight: 700 !important;/);
  });

  it("根容器与强调文字归入 12px 和 700 两档", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");

    expect(样式).toContain("#app {\n  font-size: 12px !important;\n}");
    expect(样式).toContain(
      "body {\n  font-family: var(--font) !important;\n  font-size: 12px !important;\n}",
    );
    expect(样式).not.toMatch(/font-weight: 800/);
  });

  it("Teleport 到 body 的通知面板同样使用 12px 正文和 18px 标题", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");

    expect(样式).toMatch(/\.notif-panel,\n\.notif-panel \*,[\s\S]*?font-size: 12px !important;/);
    expect(样式).toMatch(/\.notif-panel__header strong,[\s\S]*?font-size: 18px !important;/);
    expect(样式).toMatch(/\.notif-panel \.ni-title,[\s\S]*?font-weight: 700 !important;/);
    expect(样式).toMatch(/\.notif-toast,\n\.notif-toast \*,[\s\S]*?font-size: 12px !important;/);
    expect(样式).toMatch(/\.notif-toast__head strong,[\s\S]*?font-size: 18px !important;/);
    expect(样式).toContain(".v2-桌面布局 .v2-顶部业务导航 .notif-count,");
  });

  it("二级导航条同样归入 12px 正文口径", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");

    expect(样式).toMatch(
      /\.v2-二级导航条,\n\.v2-二级导航条 \*,[\s\S]*?font-size: 12px !important;/,
    );
  });

  it("1920px 以下压缩顶栏留白但不缩小字号", async () => {
    const 样式 = await readFile(排版锁地址, "utf8");

    expect(样式).toMatch(
      /@media \(max-width: 1919px\) \{[\s\S]*?\.v2-桌面布局 \.v2-顶部业务导航 \{[\s\S]*?grid-template-columns: 174px minmax\(0, 1fr\) auto !important;/,
    );
    expect(样式).toMatch(
      /@media \(max-width: 1500px\) \{[\s\S]*?grid-template-columns: 34px minmax\(0, 1fr\) auto !important;[\s\S]*?\.v2-导航品牌文字 \{[\s\S]*?display: none !important;/,
    );
    expect(样式).toMatch(
      /@media \(max-width: 1319px\) \{[\s\S]*?grid-template-columns: 44px minmax\(0, 1fr\) auto !important;/,
    );
  });
});
