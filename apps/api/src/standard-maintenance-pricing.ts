export const 标准维保服务标识 = "FEAT-MOD-MAINTENANCE-01-01";
export const 标准维保默认月数 = 12;
export const 标准维保默认费率 = 15;

export interface 标准维保产品标识 {
  v2SourceId?: string | null;
  业务编码?: string | null;
  额外标识?: string | null;
}

export interface 标准维保计费基数 {
  模块编码: string | null;
  功能标识: Array<string | null | undefined>;
  标准金额: number;
  区域金额: number;
  当前金额: number;
  一级金额: number;
  二级金额: number;
}

export interface 标准维保费率配置 {
  模块费率: Map<string, number>;
  功能费率: Map<string, number>;
  默认费率: number;
}

export interface 标准维保金额 {
  月数: number;
  标准: number;
  区域: number;
  当前: number;
  一级: number;
  二级: number;
  标准单价: number;
  区域单价: number;
  当前单价: number;
  一级单价: number;
  二级单价: number;
}

const 两位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 100) / 100;

export function 是标准维保服务(标识: 标准维保产品标识): boolean {
  return [标识.v2SourceId, 标识.业务编码, 标识.额外标识]
    .map((值) => String(值 ?? "").trim())
    .includes(标准维保服务标识);
}

function 读取费率列表(值: unknown): Map<string, number> {
  const 结果 = new Map<string, number>();
  if (!Array.isArray(值)) return 结果;
  for (const 项 of 值) {
    if (!项 || typeof 项 !== "object" || Array.isArray(项)) continue;
    const 记录 = 项 as Record<string, unknown>;
    const 标识 = String(记录.moduleId ?? 记录.featureId ?? "").trim();
    const 原始费率 = 记录.rate;
    if (!标识 || 原始费率 === null || 原始费率 === undefined || 原始费率 === "") continue;
    const 费率 = Number(原始费率);
    if (Number.isFinite(费率) && 费率 >= 0) 结果.set(标识, 费率);
  }
  return 结果;
}

export function 解析标准维保费率配置(extraJson: Record<string, unknown> | null): 标准维保费率配置 {
  const 扩展 = extraJson || {};
  const 默认费率原始 = Number(扩展.defaultMaintenanceRate);
  return {
    模块费率: 读取费率列表(扩展.maintenanceModuleRates),
    功能费率: 读取费率列表(扩展.maintenanceFeatureOverrides),
    默认费率: Number.isFinite(默认费率原始) && 默认费率原始 >= 0 ? 默认费率原始 : 标准维保默认费率,
  };
}

function 读取计费费率(项: 标准维保计费基数, 配置: 标准维保费率配置): number {
  for (const 标识 of 项.功能标识) {
    const 键 = String(标识 ?? "").trim();
    if (键 && 配置.功能费率.has(键)) return 配置.功能费率.get(键) as number;
  }
  const 模块编码 = String(项.模块编码 ?? "").trim();
  if (模块编码 && 配置.模块费率.has(模块编码)) return 配置.模块费率.get(模块编码) as number;
  return 配置.默认费率;
}

export function 计算标准维保金额(
  基数: 标准维保计费基数[],
  配置: 标准维保费率配置,
  月数输入: number,
): 标准维保金额 {
  const 月数 = Number.isFinite(月数输入) && 月数输入 > 0 ? Math.trunc(月数输入) : 标准维保默认月数;
  let 标准年费 = 0;
  let 区域年费 = 0;
  let 当前年费 = 0;
  let 一级年费 = 0;
  let 二级年费 = 0;
  for (const 项 of 基数) {
    const 费率 = 读取计费费率(项, 配置) / 100;
    标准年费 += 项.标准金额 * 费率;
    区域年费 += 项.区域金额 * 费率;
    当前年费 += 项.当前金额 * 费率;
    一级年费 += 项.一级金额 * 费率;
    二级年费 += 项.二级金额 * 费率;
  }
  const 金额 = (年费: number): number => 两位小数((年费 * 月数) / 标准维保默认月数);
  const 标准 = 金额(标准年费);
  const 区域 = 金额(区域年费);
  const 当前 = 金额(当前年费);
  const 一级 = 金额(一级年费);
  const 二级 = 金额(二级年费);
  const 单价 = (总额: number): number => 两位小数(总额 / 月数);
  return {
    月数,
    标准,
    区域,
    当前,
    一级,
    二级,
    标准单价: 单价(标准),
    区域单价: 单价(区域),
    当前单价: 单价(当前),
    一级单价: 单价(一级),
    二级单价: 单价(二级),
  };
}
