import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import V2BatchActions from "../src/components/V2BatchActions.vue";

const 路由桩 = {
  props: ["to"],
  template: '<a :href="to"><slot /></a>',
};

describe("顶部批量操作", () => {
  it("没有任何批量能力时只显示一个置灰的批量按钮", () => {
    const 包装 = mount(V2BatchActions, {
      global: { stubs: { RouterLink: 路由桩 } },
    });

    const 按钮 = 包装.find("button");
    expect(按钮.text()).toContain("批量");
    expect(按钮.attributes("disabled")).toBeDefined();
    expect(包装.find("details").exists()).toBe(false);
  });

  it("批量导入与批量导出合并到一个菜单，导出可触发", async () => {
    const 包装 = mount(V2BatchActions, {
      props: { 导入目标: "/admin/registration/import", 可导出: true },
      global: { stubs: { RouterLink: 路由桩 } },
    });

    expect(包装.find("details").exists()).toBe(true);
    expect(包装.find("summary").text()).toContain("批量");
    expect(包装.text()).toContain("批量导入");
    expect(包装.text()).toContain("批量导出");

    const 导出按钮 = 包装.findAll("button").find((按钮) => 按钮.text() === "批量导出");
    expect(导出按钮?.attributes("disabled")).toBeUndefined();
    await 导出按钮?.trigger("click");
    expect(包装.emitted("导出")).toHaveLength(1);
  });

  it("仅支持导入时仍保留统一菜单，导出项置灰", () => {
    const 包装 = mount(V2BatchActions, {
      props: { 导入目标: "/admin/partners/import", 可导出: false },
      global: { stubs: { RouterLink: 路由桩 } },
    });

    const 导出按钮 = 包装.findAll("button").find((按钮) => 按钮.text() === "批量导出");
    expect(导出按钮?.attributes("disabled")).toBeDefined();
  });
});
