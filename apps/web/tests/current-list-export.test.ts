import { afterEach, describe, expect, it, vi } from "vitest";

import {
  列表CSV文本,
  当前列表导出状态,
  注册当前列表导出,
  注销当前列表导出,
  触发当前列表导出,
} from "../src/shared/export/current-list-export.js";

describe("当前列表导出", () => {
  afterEach(() => {
    const 当前 = 当前列表导出状态().value;
    if (当前) 注销当前列表导出(当前);
  });

  it("CSV 会转义逗号、引号和换行", () => {
    const 内容 = 列表CSV文本(
      ["名称", "说明"],
      [
        ["甲,乙", '含"引号"'],
        ["丙", "第一行\n第二行"],
      ],
    );
    expect(内容).toBe('名称,说明\r\n"甲,乙","含""引号"""\r\n丙,"第一行\n第二行"');
  });

  it("CSV 会阻止公式注入", () => {
    const 内容 = 列表CSV文本(["值"], [["=1+1"], ["+SUM(A1)"], ["@cmd"]]);
    expect(内容).toContain("'=1+1");
    expect(内容).toContain("'+SUM(A1)");
    expect(内容).toContain("'@cmd");
  });

  it("注册、触发和注销只影响自己的处理器", async () => {
    const 处理器 = vi.fn();
    注册当前列表导出(处理器);
    expect(当前列表导出状态().value).toBe(处理器);
    await 触发当前列表导出();
    expect(处理器).toHaveBeenCalledTimes(1);
    注销当前列表导出(vi.fn());
    expect(当前列表导出状态().value).toBe(处理器);
    注销当前列表导出(处理器);
    expect(当前列表导出状态().value).toBeNull();
  });
});
