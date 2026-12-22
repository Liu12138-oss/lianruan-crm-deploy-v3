import { describe, expect, it } from "vitest";

import {
  是标准维保服务,
  标准维保默认月数,
  解析标准维保费率配置,
  计算标准维保金额,
} from "../src/standard-maintenance-pricing.js";

describe("标准维保服务计价", () => {
  it("按模块费率、功能覆盖率和维保月数计算各层级金额", () => {
    const 配置 = 解析标准维保费率配置({
      maintenanceModuleRates: [
        { moduleId: "MOD-LEP-01", rate: 15 },
        { moduleId: "MOD-LEP-03", rate: 15 },
      ],
      maintenanceFeatureOverrides: [{ featureId: "FEAT-MOD-LEP-03-01", rate: 25 }],
    });
    const 结果 = 计算标准维保金额(
      [
        {
          模块编码: "MOD-LEP-01",
          功能标识: ["FEAT-LEP-01-01"],
          标准金额: 50000,
          区域金额: 30000,
          当前金额: 30000,
          一级金额: 4500,
          二级金额: 6600,
        },
        {
          模块编码: "MOD-LEP-03",
          功能标识: ["FEAT-MOD-LEP-03-01"],
          标准金额: 4000,
          区域金额: 1200,
          当前金额: 1000,
          一级金额: 4000,
          二级金额: 5000,
        },
      ],
      配置,
      12,
    );

    expect(结果).toMatchObject({
      月数: 12,
      标准: 8500,
      区域: 4800,
      当前: 4750,
      一级: 1675,
      二级: 2240,
      当前单价: 395.83,
    });
  });

  it("未指定有效月数时默认按 12 个月计算", () => {
    const 结果 = 计算标准维保金额(
      [
        {
          模块编码: "MOD-LEP-01",
          功能标识: [],
          标准金额: 1200,
          区域金额: 1200,
          当前金额: 1200,
          一级金额: 1200,
          二级金额: 1200,
        },
      ],
      解析标准维保费率配置({ maintenanceModuleRates: [{ moduleId: "MOD-LEP-01", rate: 15 }] }),
      0,
    );

    expect(结果.月数).toBe(标准维保默认月数);
    expect(结果.当前).toBe(180);
  });

  it("识别标准维保服务兼容 V2 标识和业务编码", () => {
    expect(是标准维保服务({ v2SourceId: "FEAT-MOD-MAINTENANCE-01-01" })).toBe(true);
    expect(是标准维保服务({ 业务编码: "FEAT-MOD-MAINTENANCE-01-01" })).toBe(true);
    expect(是标准维保服务({ 额外标识: "FEAT-MOD-MAINTENANCE-01-01" })).toBe(true);
    expect(是标准维保服务({ 业务编码: "MAINT-ONSITE-1" })).toBe(false);
  });
});
