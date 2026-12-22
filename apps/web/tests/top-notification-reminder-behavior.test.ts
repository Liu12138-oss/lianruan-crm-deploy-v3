import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 测试状态 = vi.hoisted(() => ({
  路径: "/admin/dashboard",
  查询未读消息数: vi.fn(),
  查询统一消息列表: vi.fn(),
  标记统一消息已读: vi.fn(),
}));

vi.mock("vue-router", async (importOriginal) => {
  const 原始 = await importOriginal<typeof import("vue-router")>();
  return { ...原始, useRoute: () => ({ path: 测试状态.路径 }) };
});

vi.mock("../src/api/message-client.js", () => ({
  查询未读消息数: 测试状态.查询未读消息数,
  查询统一消息列表: 测试状态.查询统一消息列表,
  标记统一消息已读: 测试状态.标记统一消息已读,
}));

vi.mock("element-plus", () => ({
  ElMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import type { 阶段9记录 } from "../src/api/business-client.js";
import V2TopActions from "../src/components/V2TopActions.vue";

const 路由桩 = {
  props: ["to"],
  template: '<a :href="to"><slot /></a>',
};

function 创建消息(id: string, 标题: string, 未读 = true): 阶段9记录 {
  return {
    id,
    编号: id,
    类型: "通知",
    标题,
    客户名称: "",
    渠道名称: "",
    负责人: "",
    区域: "",
    状态: 未读 ? "unread" : "read",
    状态名称: 未读 ? "未读" : "已读",
    金额: 0,
    创建时间: "2026-12-15T10:00:00.000Z",
    更新时间: "2026-12-15T10:00:00.000Z",
    原始数据: { desc: `${标题}的详情` },
  } as 阶段9记录;
}

function 挂载组件() {
  return mount(V2TopActions, {
    props: { 用户名: "测试账号" },
    global: {
      stubs: {
        Teleport: true,
        RouterLink: 路由桩,
      },
    },
  });
}

describe("顶栏通知组件行为", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    测试状态.路径 = "/admin/dashboard";
    测试状态.查询未读消息数.mockReset();
    测试状态.查询统一消息列表.mockReset();
    测试状态.标记统一消息已读.mockReset();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("登录后存在未读消息时弹出未读提醒，同一登录会话不重复，重新登录再次提醒", async () => {
    const 旧消息 = [创建消息("m1", "已有审批待办"), 创建消息("m2", "已有业务提醒")];
    测试状态.查询未读消息数.mockResolvedValue({ unreadCount: 2 });
    测试状态.查询统一消息列表.mockResolvedValue({ 数据: 旧消息, 下一页游标: null });
    const 包装 = 挂载组件();
    await flushPromises();

    expect(包装.find(".notif-count").text()).toBe("2");
    expect(包装.find(".notif-toast").exists()).toBe(true);
    expect(包装.find(".notif-toast").text()).toContain("未读消息提醒");
    expect(包装.find(".notif-toast").text()).toContain("共 2 条未读");
    expect(包装.find(".notif-toast").text()).toContain("已有审批待办");
    expect(window.localStorage.getItem("lianruan_notification_login_prompted_admin")).toBe("1");
    包装.unmount();

    const 刷新包装 = 挂载组件();
    await flushPromises();
    expect(刷新包装.find(".notif-count").text()).toBe("2");
    expect(刷新包装.find(".notif-toast").exists()).toBe(false);
    刷新包装.unmount();

    window.localStorage.removeItem("lianruan_notification_login_prompted_admin");
    const 重新登录包装 = 挂载组件();
    await flushPromises();
    expect(重新登录包装.find(".notif-toast").exists()).toBe(true);
    expect(重新登录包装.find(".notif-toast").text()).toContain("未读消息提醒");
    重新登录包装.unmount();
  });

  it("登录后没有未读消息时不弹提醒，也不写入登录提醒标记", async () => {
    测试状态.查询未读消息数.mockResolvedValue({ unreadCount: 0 });
    测试状态.查询统一消息列表.mockResolvedValue({ 数据: [], 下一页游标: null });
    const 包装 = 挂载组件();
    await flushPromises();

    expect(包装.find(".notif-count").exists()).toBe(false);
    expect(包装.find(".notif-toast").exists()).toBe(false);
    expect(window.localStorage.getItem("lianruan_notification_login_prompted_admin")).toBeNull();
    包装.unmount();
  });

  it("30 秒轮询发现新消息后显示提醒卡，点击查看打开通知面板", async () => {
    window.localStorage.setItem("lianruan_notification_login_prompted_admin", "1");
    const 旧消息 = [创建消息("m1", "已有审批待办")];
    const 新消息 = 创建消息("m2", "新的审批待办");
    测试状态.查询未读消息数.mockResolvedValueOnce({ unreadCount: 1 }).mockResolvedValue({
      unreadCount: 2,
    });
    测试状态.查询统一消息列表
      .mockResolvedValueOnce({ 数据: 旧消息, 下一页游标: null })
      .mockResolvedValue({ 数据: [新消息, ...旧消息], 下一页游标: null });
    const 包装 = 挂载组件();
    await flushPromises();
    expect(包装.find(".notif-count").text()).toBe("1");

    await vi.advanceTimersByTimeAsync(30_000);
    await flushPromises();

    expect(包装.find(".notif-count").text()).toBe("2");
    expect(包装.find(".notif-toast").exists()).toBe(true);
    expect(包装.find(".notif-toast").text()).toContain("新消息提醒");
    expect(包装.find(".notif-toast").text()).toContain("新的审批待办");

    await 包装.find(".notif-toast__action").trigger("click");
    await flushPromises();
    expect(包装.find(".notif-toast").exists()).toBe(false);
    expect(包装.find(".notif-panel").classes()).toContain("open");
    expect(包装.find(".notif-panel").text()).toContain("查看全部");

    包装.unmount();
  });

  it("同一消息不重复弹出，关闭提醒卡后再次聚焦也不会重复提示", async () => {
    window.localStorage.setItem("lianruan_notification_login_prompted_admin", "1");
    const 旧消息 = [创建消息("m1", "已有审批待办")];
    const 新消息 = 创建消息("m2", "新的审批待办");
    测试状态.查询未读消息数.mockResolvedValueOnce({ unreadCount: 1 }).mockResolvedValue({
      unreadCount: 2,
    });
    测试状态.查询统一消息列表
      .mockResolvedValueOnce({ 数据: 旧消息, 下一页游标: null })
      .mockResolvedValue({ 数据: [新消息, ...旧消息], 下一页游标: null });
    const 包装 = 挂载组件();
    await flushPromises();

    await vi.advanceTimersByTimeAsync(30_000);
    await flushPromises();
    expect(包装.find(".notif-toast").exists()).toBe(true);
    await 包装.find(".notif-toast__close").trigger("click");
    expect(包装.find(".notif-toast").exists()).toBe(false);

    window.dispatchEvent(new Event("focus"));
    await flushPromises();
    expect(包装.find(".notif-toast").exists()).toBe(false);
    expect(包装.find(".notif-count").text()).toBe("2");
    包装.unmount();
  });

  it("未读超过 99 时徽标显示 99+，并保留管理端消息中心入口", async () => {
    window.localStorage.setItem("lianruan_notification_login_prompted_admin", "1");
    测试状态.查询未读消息数.mockResolvedValue({ unreadCount: 120 });
    测试状态.查询统一消息列表.mockResolvedValue({ 数据: [], 下一页游标: null });
    const 包装 = 挂载组件();
    await flushPromises();

    expect(包装.find(".notif-count").text()).toBe("99+");
    await 包装.find(".v2-通知铃铛").trigger("click");
    await flushPromises();
    expect(包装.find(".notif-panel").classes()).toContain("open");
    expect(包装.find(".notif-panel__all").attributes("href")).toBe("/admin/notifications");
    包装.unmount();
  });
});
