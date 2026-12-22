import { describe, expect, it } from "vitest";

import { 有效商机条件 } from "../src/opportunity-stage.js";
import { 商机进行中条件, 识别渠道网络层级 } from "../src/situation-awareness.js";

describe("态势感知渠道层级识别", () => {
  it("只把正式一级和二级层级纳入对应层级", () => {
    expect(识别渠道网络层级("primary")).toBe("primary");
    expect(识别渠道网络层级("secondary")).toBe("secondary");
  });

  it("未分级和空值不会回退成一级", () => {
    expect(识别渠道网络层级("none")).toBe("unclassified");
    expect(识别渠道网络层级("")).toBe("unclassified");
    expect(识别渠道网络层级(null)).toBe("unclassified");
    expect(识别渠道网络层级("unknown")).toBe("unclassified");
  });
});

describe("态势感知进行中商机口径", () => {
  it("有效商机要求审批通过且未输单、取消、归档", () => {
    const 条件 = 有效商机条件();
    expect(条件).toContain("COALESCE(to_jsonb(o)->>'approval_status_code', 'approved') = 'approved'");
    expect(条件).toContain("NOT IN ('pending', 'lost', 'cancelled', 'rejected', 'archived')");
    expect(条件).toContain("COALESCE(o.stage_code, '') NOT IN ('lost', 'cancelled', 'archived')");
    expect(条件).toContain("输单|丢单|取消|归档|lost|cancel|archived");
  });

  it("与工作台、商机作战一致，进行中商机必须是有效商机且未成单", () => {
    const 条件 = 商机进行中条件();
    expect(条件).toContain(有效商机条件("o").trim());
    expect(条件).not.toContain("o.status_code = 'active'");
    expect(条件).toContain("COALESCE(o.status_code, '') NOT IN ('won')");
    expect(条件).toContain("COALESCE(o.stage_code, '') NOT IN ('won')");
    expect(条件).toContain("赢单|成交|成单|won|100");
  });
});
