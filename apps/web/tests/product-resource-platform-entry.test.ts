import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("产品资源平台入口", () => {
  it.each([
    ["管理端", "src/layouts/AdminLayout.vue"],
    ["渠道端", "src/layouts/PartnerLayout.vue"],
  ])("%s入口位于批量操作右侧，并使用新窗口打开", async (_名称, 路径) => {
    const 布局 = await 读取(路径);
    const 批量位置 = 布局.indexOf("<V2BatchActions");
    const 入口位置 = 布局.indexOf("v2-产品资源平台入口");

    expect(批量位置).toBeGreaterThan(-1);
    expect(入口位置).toBeGreaterThan(批量位置);
    expect(布局).toContain('href="http://10.19.62.188"');
    expect(布局).toContain('target="_blank"');
    expect(布局).toContain('rel="noopener noreferrer"');
    expect(布局).toContain("产品资源平台");
  });

  it("四个顶部操作槽使用统一收紧后的固定尺寸", async () => {
    const 样式 = await 读取("src/styles/theme.css");

    expect(样式).toContain("min-height: 30px;");
    expect(样式).toContain("width: 88px;");
    expect(样式).toContain("width: 84px;");
    expect(样式).toContain("width: 78px;");
  });
});
