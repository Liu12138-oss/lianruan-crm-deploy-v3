import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  事件目录,
  创建结构化日志器,
  创建错误响应,
  判断健康状态,
  到期数据源目录,
  应用错误,
  生成收益核算表PDF,
  生成正式报价单PDF,
  生成订单预审采购内容,
} from "../src/index.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("共享响应结构", () => {
  it("能够生成中文错误响应", () => {
    const 响应 = 创建错误响应({
      error: new 应用错误("V3_TEST", "测试错误"),
      requestId: "req-test",
      build: { 版本: "1", 提交: "abc", 构建时间: "2026-07-23T00:00:00.000Z" },
    });

    expect(响应.success).toBe(false);
    expect(响应.error.message).toBe("测试错误");
  });

  it("能够根据依赖状态判断整体健康状态", () => {
    expect(判断健康状态([])).toBe("ok");
    expect(
      判断健康状态([{ name: "redis", status: "skipped", message: "跳过", checkedAt: "now" }]),
    ).toBe("degraded");
    expect(
      判断健康状态([{ name: "redis", status: "failed", message: "失败", checkedAt: "now" }]),
    ).toBe("failed");
  });

  it("能够输出统一结构化日志并隐藏敏感字段", () => {
    const 输出 = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const logger = 创建结构化日志器({
      service: "api",
      appEnv: "test",
      minLevel: "info",
      defaultFields: { buildVersion: "测试版本" },
    });

    logger.info("接口请求完成", {
      event: "api.request.completed",
      requestId: "req-test",
      password: "明文密码",
      passwordLength: 4,
      passwordFingerprint: "abc123",
      nested: { token: "访问令牌", keep: "保留字段" },
    });

    const 日志 = JSON.parse(String(输出.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(日志.level).toBe("info");
    expect(日志.service).toBe("api");
    expect(日志.event).toBe("api.request.completed");
    expect(日志.password).toBe("***已隐藏***");
    expect(日志.passwordLength).toBe(4);
    expect(日志.passwordFingerprint).toBe("abc123");
    expect((日志.nested as Record<string, unknown>).token).toBe("***已隐藏***");
    expect((日志.nested as Record<string, unknown>).keep).toBe("保留字段");
  });

  it("能够按最小级别过滤日志", () => {
    const 输出 = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const logger = 创建结构化日志器({ service: "worker", appEnv: "test", minLevel: "warn" });

    logger.info("低级别日志不会输出");

    expect(输出).not.toHaveBeenCalled();
  });

  it("能够写入文件并按大小压缩轮转", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const 目录 = await fs.mkdtemp(path.join(os.tmpdir(), "lianruan-log-test-"));
    try {
      const logger = 创建结构化日志器({
        service: "api",
        appEnv: "test",
        minLevel: "info",
        file: {
          enabled: true,
          dir: 目录,
          fileName: "api.log",
          maxBytes: 900,
          maxFiles: 2,
          compressRotated: true,
        },
      });

      for (let index = 0; index < 8; index += 1) {
        logger.info("日志轮转测试", {
          event: "logger.rotation.test",
          index,
          payload: "x".repeat(420),
        });
      }
      await logger.flush();

      const 文件列表 = await fs.readdir(目录);
      const 压缩备份 = 文件列表.filter((文件名) => 文件名.endsWith(".log.gz"));
      expect(文件列表).toContain("api.log");
      expect(压缩备份.length).toBeGreaterThan(0);
      expect(压缩备份.length).toBeLessThanOrEqual(2);
    } finally {
      await fs.rm(目录, { recursive: true, force: true });
    }
  });
});

describe("统一提醒变量目录", () => {
  it("全部业务事件与到期提醒均声明渠道商和提报人变量", () => {
    const 业务事件 = 事件目录.filter((事件) => 事件.code.startsWith("crm."));
    expect(业务事件.length).toBeGreaterThan(0);
    for (const 事件 of 业务事件) {
      expect(事件.variables.map((变量) => 变量.name)).toEqual(
        expect.arrayContaining(["partner_name", "submitter_name"]),
      );
    }
    for (const 数据源 of 到期数据源目录) {
      expect(数据源.variables.map((变量) => 变量.name)).toEqual(
        expect.arrayContaining(["partner_name", "submitter_name"]),
      );
    }
  });

  it("订单确认提醒使用订单名称，并登记两类超管审核待办事件", () => {
    const 订单确认 = 事件目录.find((事件) => 事件.code === "crm.order.confirmed");
    expect(订单确认?.variables.map((变量) => 变量.name)).toEqual(
      expect.arrayContaining(["business_no", "order_name", "partner_name", "submitter_name"]),
    );
    expect(事件目录.map((事件) => 事件.code)).toEqual(
      expect.arrayContaining(["iam.account.approval.pending", "channel.partner.approval.pending"]),
    );
  });

  it("客户与商机未跟进数据源登记为未跟进类型并声明升级变量", () => {
    const 客户未跟进 = 到期数据源目录.find((数据源) => 数据源.code === "registration_inactivity");
    const 商机未跟进 = 到期数据源目录.find((数据源) => 数据源.code === "opportunity_inactivity");

    expect(客户未跟进).toMatchObject({
      reminderType: "inactivity",
      reminderCode: "crm.registration.inactivity",
      aggregateType: "registration",
    });
    expect(商机未跟进).toMatchObject({
      reminderType: "inactivity",
      reminderCode: "crm.opportunity.inactivity",
      aggregateType: "opportunity",
    });
    for (const 数据源 of [客户未跟进, 商机未跟进]) {
      expect(数据源?.variables.map((变量) => 变量.name)).toEqual(
        expect.arrayContaining([
          "customer_name",
          "partner_name",
          "submitter_name",
          "business_no",
          "last_progress_date",
          "inactive_days",
          "threshold_days",
        ]),
      );
    }
    expect(商机未跟进?.variables.map((变量) => 变量.name)).toContain("expected_amount");
  });
});

describe("正式报价单 PDF", () => {
  it("生成 A4 PDF 并内嵌中文正楷字体、使用 Times 西文、固化产品分组和金额汇总", () => {
    const 内容 = 生成正式报价单PDF({
      订单编号: "LS-2026-0001",
      报价编号: "BJ-2026-0001",
      合同对方: "渠道商甲",
      最终用户: "客户乙",
      所属区域: "南区-湖南MBU",
      明细: [
        { 名称: "终端管理许可", 数量: "200", 单价: "270", 金额: "54000", 类型: "软件产品" },
        { 名称: "实施服务", 数量: "1", 单价: "0", 金额: "0", 类型: "服务项" },
      ],
      合计金额: "54000",
      生成时间: "2026-08-27T00:00:00.000Z",
    });

    const 文本 = 内容.toString("binary");
    expect(内容.subarray(0, 8).toString("binary")).toBe("%PDF-1.7");
    expect(文本).not.toContain("/STSong-Light");
    expect(文本).not.toContain("/Helvetica");
    expect(文本).toContain("/CIDFontType2");
    expect(文本).toContain("/CIDToGIDMap /Identity");
    expect(文本).toContain("/FontFile2");
    expect(文本).toContain("/ToUnicode");
    expect(文本).toContain("/Times-Roman");
    expect(文本).toContain("/Times-Bold");
    expect(文本).toContain("xref");
    expect(文本).toContain("/MediaBox [0 0 595 842]");
    const 首字符码点 = "终".codePointAt(0)!.toString(16).padStart(4, "0").toUpperCase();
    expect(文本).toContain(`<${首字符码点}>`);
  });

  it("采购内容只输出软件产品和服务项明细", () => {
    const 内容 = 生成订单预审采购内容([
      { 名称: "终端管理许可", 数量: "200", 单价: "270", 金额: "54000", 类型: "软件产品" },
      { 名称: "硬件网关", 数量: "1", 单价: "1000", 金额: "1000", 类型: "硬件设备" },
    ]);
    expect(内容).toContain("软件产品：");
    expect(内容).toContain("授权端点数：200 点");
    expect(内容).toContain("小计：¥54,000");
    expect(内容).toContain("服务项：");
    expect(内容).not.toContain("硬件网关");
  });

  it("隐藏明细价格时只保留产品、点数和报价总额", () => {
    const 基础数据 = {
      报价编号: "BJ-2026-0002",
      合同对方: "渠道商甲",
      最终用户: "客户乙",
      所属区域: "南区-湖南MBU",
      明细: [
        {
          名称: "终端管理许可",
          数量: "200",
          单价: "270",
          金额: "54000",
          类型: "软件产品" as const,
        },
      ],
      合计金额: "54000",
      生成时间: "2026-08-27T00:00:00.000Z",
    };
    const 普通文本 = 提取PDF中文文本(生成正式报价单PDF(基础数据));
    const 渠道文本 = 提取PDF中文文本(生成正式报价单PDF({ ...基础数据, 隐藏明细价格: true }));

    expect(普通文本).toContain("单价（元）");
    expect(普通文本).toContain("小计（元）");
    expect(普通文本).toContain("产品合计");
    expect(渠道文本).toContain("终端管理许可");
    expect(渠道文本).toContain("报价总额");
    expect(渠道文本).not.toContain("单价（元）");
    expect(渠道文本).not.toContain("小计（元）");
    expect(渠道文本).not.toContain("产品合计");
  });

  it("生成订单预审收益核算表并包含收益状态、项目收益和公式版本", () => {
    const 内容 = 生成收益核算表PDF({
      订单编号: "LP-2026-0001",
      报价编号: "BJ-2026-0001",
      合同对方: "渠道商甲",
      最终用户: "客户乙",
      所属区域: "东区-江苏组",
      收益状态: "订单预审估算",
      公式版本: "weidun-v2-total-input",
      质保年限: 3,
      采购维保年限: 0,
      生成时间: "2026-11-26T00:00:00.000Z",
      产品合同额: "6630.000000",
      服务合同额: "0.000000",
      硬件内部成本: "0.000000",
      硬件年度质保成本: "0.000000",
      硬件年度维保成本: "0.000000",
      产品税费: "331.500000",
      服务税费: "0.000000",
      质保成本: "0.000000",
      采购维保成本: "0.000000",
      合同有效收入: "6298.500000",
      项目收益: "6298.500000",
      硬件明细: [],
      缺失说明: [],
    });

    expect(内容.subarray(0, 8).toString("binary")).toBe("%PDF-1.7");
    expect(内容.toString("binary")).toContain("/CIDFontType2");
    const 文本 = 提取PDF中文文本(内容);
    expect(文本).toContain("微盾产品收益核算表");
    expect(文本).toContain("项目收益");
    expect(内容.toString("latin1")).toContain("weidun-v2-total-input");
  });
});

/** 读取本文件生成的 PDF：中文使用 Identity-H 子集字体，需要借助 ToUnicode 映射还原可见文本。 */
function 提取PDF中文文本(内容: Buffer): string {
  const 原始 = 内容.toString("binary");
  const 映射 = new Map<string, string>();
  for (const 匹配 of 原始.matchAll(/<([0-9A-F]{4})> <\1> <([0-9A-F]{4})>/g)) {
    const [, 编码, Unicode] = 匹配;
    if (编码 && Unicode) 映射.set(编码, String.fromCodePoint(Number.parseInt(Unicode, 16)));
  }
  const 片段: string[] = [];
  for (const 匹配 of 原始.matchAll(/<([0-9A-F]+)> Tj/g)) {
    const 编码串 = 匹配[1];
    if (!编码串) continue;
    let 文本 = "";
    for (let 位置 = 0; 位置 < 编码串.length; 位置 += 4) {
      文本 += 映射.get(编码串.slice(位置, 位置 + 4)) || "";
    }
    if (文本) 片段.push(文本);
  }
  return 片段.join("\n");
}
