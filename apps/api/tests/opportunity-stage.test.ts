import { describe, expect, it } from "vitest";

import { 校验商机阶段推进, 规范商机阶段 } from "../src/opportunity-stage.js";

describe("商机阶段状态机", () => {
  it("统一历史编码并允许相邻阶段推进", () => {
    expect(规范商机阶段("registered")).toBe("customer_contact");
    expect(规范商机阶段("70")).toBe("project_approval");
    expect(规范商机阶段("negotiation")).toBe("tender");
    expect(校验商机阶段推进("registered", "budget").目标阶段).toBe("demand_discovery");
    expect(校验商机阶段推进("70", "negotiation").目标阶段).toBe("tender");
  });

  it("允许跳级和回退到任意标准阶段", () => {
    expect(校验商机阶段推进("budget", "testing").目标阶段).toBe("poc_trial");
    expect(校验商机阶段推进("won", "budget").目标阶段).toBe("demand_discovery");
    expect(校验商机阶段推进("lost", "design").目标阶段).toBe("customer_solution");
    expect(校验商机阶段推进("cancelled", "registered").目标阶段).toBe("customer_contact");
  });

  it("允许从任意进行中阶段进入输单或项目取消", () => {
    expect(校验商机阶段推进("testing", "lost").目标阶段).toBe("lost");
    expect(校验商机阶段推进("design", "cancelled").目标阶段).toBe("cancelled");
  });

  it("无法识别的阶段必须拒绝，不能默认落到客户建联", () => {
    expect(() => 校验商机阶段推进("registered", "unknown-stage")).toThrowError(/无法识别/);
  });
});
