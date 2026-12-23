// @vitest-environment happy-dom

import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import type { 快捷筛选组 } from "../src/components/war/types.js";
import WarLayout from "../src/components/war/WarLayout.vue";
import WarQuickFilter from "../src/components/war/WarQuickFilter.vue";

const 测试组: 快捷筛选组[] = [
  {
    键: "阶段",
    标签: "阶段",
    类型: "选项",
    选项: [
      { 标签: "全部", 值: "all" },
      { 标签: "已确认", 值: "confirmed" },
    ],
  },
  {
    键: "时间",
    标签: "创建时间",
    类型: "选项",
    选项: [
      { 标签: "全部", 值: "all" },
      { 标签: "本月", 值: "thisMonth" },
      { 标签: "自定义时间段", 值: "custom" },
    ],
    自定义日期: true,
    自定义开始键: "时间开始",
    自定义结束键: "时间结束",
  },
  {
    键: "条件",
    标签: "其他条件",
    类型: "字段",
    字段: [
      {
        键: "区域",
        标签: "所属区域",
        选项: [
          { 标签: "全部区域", 值: "全部区域" },
          { 标签: "江苏区", 值: "江苏区" },
        ],
      },
    ],
  },
];

describe("快捷筛选组件", () => {
  it("点选胶囊和下拉框时向页面抛出更新事件", async () => {
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: 测试组,
        值: { 阶段: "all", 时间: "all", 条件: "all", 区域: "全部区域" },
      },
    });

    const 已确认 = 包装.findAll("button").find((按钮) => 按钮.text() === "已确认");
    expect(已确认).toBeDefined();
    await 已确认?.trigger("click");
    expect(包装.emitted("更新")?.at(-1)).toEqual(["阶段", "confirmed"]);

    await 包装.find("select").setValue("江苏区");
    expect(包装.emitted("更新")?.at(-1)).toEqual(["区域", "江苏区"]);
  });

  it("选择自定义时间段后显示日期输入框，并正确展示已选条件", () => {
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: 测试组,
        值: {
          阶段: "confirmed",
          时间: "custom",
          时间开始: "2026-12-01",
          时间结束: "2026-12-22",
          区域: "江苏区",
        },
      },
    });

    expect(包装.findAll('input[type="date"]')).toHaveLength(2);
    expect(包装.text()).toContain("已选 3 项条件");
    expect(包装.text()).toContain("阶段已确认");
    expect(包装.text()).toContain("创建时间2026-12-01 至 2026-12-22");
    expect(包装.text()).toContain("所属区域江苏区");
  });

  it("支持重置和收起展开", async () => {
    const 包装 = mount(WarQuickFilter, {
      props: { 组: 测试组, 值: { 阶段: "confirmed", 时间: "all", 区域: "全部区域" } },
    });

    const 重置按钮 = 包装.findAll("button").find((按钮) => 按钮.text() === "重置");
    await 重置按钮?.trigger("click");
    expect(包装.emitted("重置")).toHaveLength(1);

    const 收起按钮 = 包装.findAll("button").find((按钮) => 按钮.text() === "收起");
    await 收起按钮?.trigger("click");
    expect(包装.find(".快捷筛选主体").attributes("style") || "").toContain("display: none");
  });

  it("搜索框位于快捷筛选头部并抛出搜索词更新", async () => {
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: 测试组,
        值: { 阶段: "all", 时间: "all", 区域: "全部区域" },
        搜索词: "",
        搜索占位: "搜索名称或编号",
      },
    });

    const 搜索框 = 包装.find('input[type="search"]');
    expect(搜索框.exists()).toBe(true);
    expect(搜索框.attributes("placeholder")).toBe("搜索名称或编号");
    await 搜索框.setValue("星微科技");
    expect(包装.emitted("update:搜索词")?.at(-1)).toEqual(["星微科技"]);

    const 收起按钮 = 包装.findAll("button").find((按钮) => 按钮.text() === "收起");
    await 收起按钮?.trigger("click");
    expect(包装.find(".快捷搜索").exists()).toBe(true);
  });

  it("搜索词计入已选条件并显示在筛选摘要", () => {
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: 测试组,
        值: { 阶段: "all", 时间: "all", 区域: "全部区域" },
        搜索词: "星微科技",
        搜索占位: "搜索名称或编号",
      },
    });

    expect(包装.text()).toContain("已选 1 项条件");
    expect(包装.text()).toContain("搜索星微科技");
  });

  it("列表页签位于快捷筛选头部并可点击切换", async () => {
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: 测试组,
        值: { 阶段: "all", 时间: "all", 区域: "全部区域" },
        页签: ["全部", "重点商机", "停滞风险"],
        当前页签: "全部",
      },
    });

    const 页签 = 包装.findAll(".快捷视图按钮");
    expect(页签.map((按钮) => 按钮.text())).toEqual(["全部", "重点商机", "停滞风险"]);
    expect(包装.find(".快捷视图按钮.激活").text()).toBe("全部");
    await 页签[1]?.trigger("click");
    expect(包装.emitted("切换页签")?.at(-1)).toEqual(["重点商机"]);
  });

  it("更多条件分组默认收起，展开后可以继续更新筛选值", async () => {
    const 含更多组: 快捷筛选组[] = [
      ...测试组,
      {
        键: "隐藏条件",
        标签: "隐藏筛选",
        类型: "选项",
        更多条件: true,
        选项: [
          { 标签: "全部", 值: "all" },
          { 标签: "江苏区", 值: "江苏区" },
        ],
      },
    ];
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: 含更多组,
        值: { 阶段: "all", 时间: "all", 区域: "全部区域", 隐藏条件: "all" },
      },
    });

    expect(包装.findAll(".快捷筛选主体 > .快捷筛选行")).toHaveLength(3);
    const 更多按钮 = 包装.findAll("button").find((按钮) => 按钮.text().includes("更多条件"));
    expect(更多按钮).toBeDefined();
    await 更多按钮?.trigger("click");
    expect(包装.find(".快捷筛选更多浮层").exists()).toBe(true);
    expect(包装.find(".快捷筛选更多浮层").text()).toContain("隐藏筛选");

    const 江苏选项 = 包装
      .findAll(".快捷筛选更多浮层 button")
      .find((按钮) => 按钮.text() === "江苏区");
    await 江苏选项?.trigger("click");
    expect(包装.emitted("更新")?.at(-1)).toEqual(["隐藏条件", "江苏区"]);
  });

  it("整行筛选组独占一行，不被两列布局拆分", () => {
    const 包装 = mount(WarQuickFilter, {
      props: {
        组: [{ ...测试组[0]!, 整行: true }, 测试组[1]!, 测试组[2]!],
        值: { 阶段: "all", 时间: "all", 区域: "全部区域" },
      },
    });

    expect(包装.findAll(".快捷筛选主体 > .快捷筛选行.整行")).toHaveLength(1);
    expect(包装.findAll(".快捷筛选主体 > .快捷筛选行.左列")).toHaveLength(1);
    expect(包装.findAll(".快捷筛选主体 > .快捷筛选行.右列")).toHaveLength(1);
  });

  it("WarLayout 默认显示搜索，传入显示搜索为 false 时隐藏", () => {
    const 默认布局 = mount(WarLayout, { props: { listTitle: "测试列表" } });
    expect(默认布局.find(".war-search").exists()).toBe(true);

    const 隐藏布局 = mount(WarLayout, {
      props: { listTitle: "测试列表", 显示搜索: false },
    });
    expect(隐藏布局.find(".war-search").exists()).toBe(false);
  });

  it("WarLayout 仅列表模式只保留标题与数量", () => {
    const 仅列表布局 = mount(WarLayout, {
      props: {
        listTitle: "测试列表",
        listCount: "12",
        显示搜索: true,
        仅列表: true,
        tabs: ["全部", "重点"],
        区域列表: ["江苏区"],
        层级列表: ["一级渠道"],
        排序选项: ["创建时间新→旧"],
      },
      slots: { "list-tools": "<button class='slot-tool'>工具</button>" },
    });

    expect(仅列表布局.find(".war-title-row").text()).toContain("测试列表");
    expect(仅列表布局.find(".count-badge").text()).toBe("12");
    expect(仅列表布局.find(".war-search").exists()).toBe(false);
    expect(仅列表布局.find(".war-tabs").exists()).toBe(false);
    expect(仅列表布局.find(".war-region").exists()).toBe(false);
    expect(仅列表布局.find(".slot-tool").exists()).toBe(false);
  });
});
