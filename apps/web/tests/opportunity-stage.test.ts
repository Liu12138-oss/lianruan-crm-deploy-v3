import { describe, expect, it } from "vitest";

import {
  商机七阶段,
  商机阶段文案,
  商机阶段进度,
  商机阶段展示文案,
  商机默认隐藏状态,
  是有效商机,
  映射商机阶段,
} from "../src/shared/stages/opportunity-stage.js";

describe("商机七阶段映射", () => {
  it("只保留七个主推进阶段", () => {
    expect(商机七阶段.map((阶段) => 阶段.名称)).toEqual([
      "客户建联（10%）",
      "需求挖掘（20%-30%）",
      "客户方案（40%）",
      "POC 试用（50%）",
      "立项推进（60%-70%）",
      "招投标（80%-90%）",
      "成单（100%）",
    ]);
  });

  it("兼容旧十阶段代码并保持提交阶段兼容", () => {
    expect(映射商机阶段("contacted")).toBe("customer_contact");
    expect(映射商机阶段("registered")).toBe("customer_contact");
    expect(映射商机阶段("quoted")).toBe("demand_discovery");
    expect(映射商机阶段("budget")).toBe("demand_discovery");
    expect(映射商机阶段("design")).toBe("customer_solution");
    expect(映射商机阶段("testing")).toBe("poc_trial");
    expect(映射商机阶段("negotiation")).toBe("tender");
    expect(映射商机阶段("70% 招投标/商务谈判")).toBe("project_approval");
    expect(映射商机阶段("招投标（80%-90%）")).toBe("tender");
    expect(映射商机阶段("negotiation", "active", "谈判")).toBe("project_approval");
    expect(映射商机阶段("won")).toBe("won");
    expect(商机七阶段.map((阶段) => 阶段.提交阶段)).toEqual([
      "registered",
      "budget",
      "design",
      "testing",
      "negotiation",
      "negotiation",
      "won",
    ]);
  });

  it("按进度识别新阶段并区分终止状态", () => {
    expect(映射商机阶段("60%")).toBe("project_approval");
    expect(映射商机阶段("85%")).toBe("tender");
    expect(映射商机阶段("lost")).toBe("lost");
    expect(映射商机阶段("项目取消")).toBe("cancelled");
    expect(商机阶段文案("project_approval")).toBe("立项推进（60%-70%）");
    expect(商机阶段进度("demand_discovery")).toBe("20%-30%");
  });

  it("订单退回后的明确谈判阶段优先展示，不被历史招投标兼容规则覆盖", () => {
    expect(商机阶段展示文案("project_approval", "谈判")).toBe("谈判");
    expect(商机阶段展示文案("tender", "招投标（80%-90%）")).toBe("招投标（80%-90%）");
  });

  it("工作台和商机作战共用默认隐藏状态", () => {
    expect([...商机默认隐藏状态]).toEqual(["pending", "lost", "cancelled", "rejected", "archived"]);
  });
});

describe("有效商机口径", () => {
  it("审批通过且未输单、未取消、未归档的商机为有效商机", () => {
    expect(
      是有效商机({
        状态: "active",
        原始数据: { stage: "registered", approvalStatus: "approved" },
      }),
    ).toBe(true);
    expect(
      是有效商机({
        状态: "won",
        状态名称: "已赢单",
        原始数据: { stage: "won", approvalStatus: "approved" },
      }),
    ).toBe(true);
  });

  it("排除未审批通过、输单、取消和归档商机", () => {
    expect(
      是有效商机({
        状态: "active",
        原始数据: { stage: "registered", approvalStatus: "pending" },
      }),
    ).toBe(false);
    expect(
      是有效商机({
        状态: "active",
        原始数据: { stage: "registered", approvalStatus: "rejected" },
      }),
    ).toBe(false);
    expect(
      是有效商机({
        状态: "lost",
        原始数据: { stage: "lost", approvalStatus: "approved" },
      }),
    ).toBe(false);
    expect(
      是有效商机({
        状态: "active",
        状态名称: "输单",
        原始数据: { stage: "registered", approvalStatus: "approved" },
      }),
    ).toBe(false);
    expect(
      是有效商机({
        状态: "cancelled",
        原始数据: { stage: "cancelled", approvalStatus: "approved" },
      }),
    ).toBe(false);
    expect(
      是有效商机({
        状态: "archived",
        原始数据: { stage: "registered", approvalStatus: "approved" },
      }),
    ).toBe(false);
    expect(
      是有效商机({
        状态: "active",
        状态名称: "已归档",
        原始数据: { stage: "registered", approvalStatus: "approved" },
      }),
    ).toBe(false);
  });

  it("历史数据缺少审批状态时按已通过处理", () => {
    expect(
      是有效商机({
        状态: "active",
        原始数据: { stage: "registered" },
      }),
    ).toBe(true);
  });
});
