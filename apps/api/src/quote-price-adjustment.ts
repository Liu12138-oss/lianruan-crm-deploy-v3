import { 应用错误 } from "@lianruan/shared";

export type 报价调价模式 = "ratio" | "primary" | "secondary";

export interface 报价调价请求 {
  mode: 报价调价模式;
  rate?: number;
  reason: string;
}

export interface 报价调价明细项 {
  名称?: string;
  数量: number;
  单价: number;
  小计: number;
  itemTypeCode?: string;
  categoryCode?: string;
  productTypeCode?: string;
  extraJson?: Record<string, unknown>;
}

/** 每个明细对应的标准价、一级渠道价、二级渠道价，由报价取价引擎按同一区域计算。 */
export interface 报价调价参考项 {
  standardUnitPrice: number;
  primaryUnitPrice: number;
  secondaryUnitPrice: number;
}

export interface 报价调价操作人 {
  username: string;
  displayName: string;
  roleCode: string;
  regionName: string;
}

export interface 报价调价信息 {
  可调整: boolean;
  不可调整原因: string;
  已调整: boolean;
  模式: "none" | 报价调价模式;
  调整系数: number;
  规则金额: number;
  原价金额: number;
  区域覆盖金额: number;
  下限金额: number;
  上限金额: number;
  一级渠道金额: number;
  二级渠道金额: number;
  维保金额: number;
  调整后金额: number;
  优惠金额: number;
  区域优惠金额: number;
  相对原价折扣: number | null;
  相对区域折扣: number | null;
  当前规则原价折扣: number | null;
  当前规则区域折扣: number | null;
  一级原价折扣: number | null;
  一级区域折扣: number | null;
  二级原价折扣: number | null;
  二级区域折扣: number | null;
  一级配置比例: number | null;
  二级配置比例: number | null;
  原因: string;
  操作人: string;
  操作人角色: string;
  操作时间: string;
}

export interface 报价调价结果 {
  信息: 报价调价信息;
  总额: number;
}

interface 报价调价基数 {
  规则金额: number;
  原价金额: number;
  区域覆盖金额: number;
  一级渠道金额: number;
  二级渠道金额: number;
  维保金额: number;
  下限金额: number;
  上限金额: number;
  可调整: boolean;
  不可调整原因: string;
  可调整序号: number[];
}

const 两位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 100) / 100;
const 四位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 10000) / 10000;

/** 与报价业务一致：维保服务以产品类型和分类编码共同识别，不能只看名称。 */
export function 是维保调价明细(项: 报价调价明细项): boolean {
  return (
    项.itemTypeCode === "service" ||
    项.categoryCode === "CAT-MAINTENANCE" ||
    项.productTypeCode === "service"
  );
}

/** 解析前端调价参数；未传、空对象或 mode=none 均表示不调整。 */
export function 解析报价价格调整(输入: Record<string, unknown>): 报价调价请求 | null {
  const 原始 = 输入.priceAdjustment ?? 输入.价格调整;
  if (!原始 || typeof 原始 !== "object" || Array.isArray(原始)) return null;
  const 记录 = 原始 as Record<string, unknown>;
  const 模式文本 = String(记录.mode ?? 记录.模式 ?? "")
    .trim()
    .toLowerCase();
  if (!模式文本 || ["none", "base", "rule", "无", "不调整"].includes(模式文本)) return null;
  const 模式: 报价调价模式 | null =
    模式文本 === "ratio" || 模式文本 === "比例" || 模式文本 === "系数"
      ? "ratio"
      : 模式文本 === "primary" || 模式文本 === "一级" || 模式文本 === "一级渠道价"
        ? "primary"
        : 模式文本 === "secondary" || 模式文本 === "二级" || 模式文本 === "二级渠道价"
          ? "secondary"
          : null;
  if (!模式) {
    throw new 应用错误(
      "V3_QUOTE_PRICE_ADJUST_MODE_INVALID",
      "报价折扣调整方式不正确，请选择按比例、一级渠道价或二级渠道价。",
      400,
    );
  }
  const 原始系数 = 记录.rate ?? 记录.系数;
  const 系数 = 原始系数 === undefined || 原始系数 === null ? NaN : Number(原始系数);
  if (模式 === "ratio" && (!Number.isFinite(系数) || 系数 <= 0)) {
    throw new 应用错误(
      "V3_QUOTE_PRICE_ADJUST_RATE_INVALID",
      "报价折扣系数必须是大于 0 的数字。",
      400,
    );
  }
  return {
    mode: 模式,
    ...(模式 === "ratio" ? { rate: 系数 } : {}),
    reason: String(记录.reason ?? 记录.原因 ?? "").trim(),
  };
}

/** 读取报价上已保存的调价参数；渠道端编辑报价时据此自动保留内部折扣。 */
export function 读取已存报价调价请求(调价: Record<string, unknown>): 报价调价请求 | null {
  const 模式 = String(调价.模式 ?? 调价.mode ?? "")
    .trim()
    .toLowerCase();
  const 原因 = String(调价.原因 ?? 调价.reason ?? "").trim();
  if (["primary", "一级", "一级渠道价"].includes(模式)) return { mode: "primary", reason: 原因 };
  if (["secondary", "二级", "二级渠道价"].includes(模式))
    return { mode: "secondary", reason: 原因 };
  if (["ratio", "比例", "系数"].includes(模式)) {
    const 系数 = Number(调价.调整系数 ?? 调价.rate);
    if (!Number.isFinite(系数) || 系数 <= 0) return null;
    return { mode: "ratio", rate: 系数, reason: 原因 };
  }
  return null;
}

/** 折扣只允许内部管理角色调整；区管必须与报价区域一致，超管和管理员可跨区域。 */
export function 校验报价调价权限(操作人: 报价调价操作人 | null, 报价区域: string): void {
  if (!操作人) {
    throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再调整报价折扣。", 401);
  }
  if (["partner_admin", "staff"].includes(操作人.roleCode)) {
    throw new 应用错误("V3_QUOTE_PRICE_ADJUST_FORBIDDEN", "渠道用户无权调整报价折扣。", 403);
  }
  if (["superadmin", "admin"].includes(操作人.roleCode)) return;
  if (操作人.roleCode !== "region_manager") {
    throw new 应用错误("V3_QUOTE_PRICE_ADJUST_FORBIDDEN", "当前角色无权调整报价折扣。", 403);
  }
  if (!报价区域.trim() || 报价区域.trim() !== 操作人.regionName.trim()) {
    throw new 应用错误(
      "V3_QUOTE_PRICE_ADJUST_REGION_FORBIDDEN",
      "区管只能调整本人所属区域的报价折扣。",
      403,
    );
  }
}

/**
 * 计算报价调价基数。一级/二级参考价缺失时回退到当前规则单价，避免异常配置被当成 0 元。
 * 维保明细只计入维保金额，不进入可调区间和比例分摊。
 */
export function 计算报价调价基数(
  明细: 报价调价明细项[],
  参考: 报价调价参考项[],
  历史保留金额 = 0,
): 报价调价基数 {
  let 规则金额 = 0;
  let 原价金额 = 0;
  let 区域覆盖金额 = 0;
  let 一级渠道金额 = 0;
  let 二级渠道金额 = 0;
  let 维保金额 = 0;
  const 可调整序号: number[] = [];
  for (const [序号, 项] of 明细.entries()) {
    const 数量 = Number(项.数量) || 0;
    const 小计 = Number(项.小计) || 0;
    if (是维保调价明细(项)) {
      维保金额 += 小计;
      continue;
    }
    const 参考项 = 参考[序号];
    const 标准单价 = Math.max(Number(参考项?.standardUnitPrice) || 0, 0);
    const 一级单价 = Math.max(Number(参考项?.primaryUnitPrice) || 0, 0);
    const 二级单价 = Math.max(Number(参考项?.secondaryUnitPrice) || 0, 0);
    const 回退单价 = Math.max(Number(项.单价) || 0, 0);
    const 定价明细 =
      项.extraJson?.pricingBreakdown && typeof 项.extraJson.pricingBreakdown === "object"
        ? (项.extraJson.pricingBreakdown as Record<string, unknown>)
        : {};
    const 区域覆盖单价原始 = Number(定价明细.区域覆盖单价 ?? 定价明细.regionUnitPrice);
    const 区域覆盖单价 =
      Number.isFinite(区域覆盖单价原始) && 区域覆盖单价原始 > 0
        ? 区域覆盖单价原始
        : 标准单价 > 0
          ? 标准单价
          : 回退单价;
    规则金额 += 小计;
    原价金额 += (标准单价 > 0 ? 标准单价 : 回退单价) * 数量;
    区域覆盖金额 += 区域覆盖单价 * 数量;
    一级渠道金额 += (一级单价 > 0 ? 一级单价 : 回退单价) * 数量;
    二级渠道金额 += (二级单价 > 0 ? 二级单价 : 回退单价) * 数量;
    if (小计 > 0 && 数量 > 0) 可调整序号.push(序号);
  }
  规则金额 = 两位小数(规则金额);
  原价金额 = 两位小数(原价金额);
  区域覆盖金额 = 两位小数(区域覆盖金额);
  一级渠道金额 = 两位小数(一级渠道金额);
  二级渠道金额 = 两位小数(二级渠道金额);
  维保金额 = 两位小数(维保金额);
  const 下限金额 = 两位小数(Math.min(一级渠道金额, 区域覆盖金额));
  // 渠道折扣的真实基准是区域覆盖价；标准原价仅用于内部比价参考。
  // 新报价上限固定为区域覆盖价。编辑存量报价时，调用方传入其已保存金额，
  // 仅用于保留历史标准原价口径，且不得超过原价金额。
  const 历史保留上限 = Math.min(
    Math.max(Number(历史保留金额) || 0, 0),
    Math.max(原价金额, 区域覆盖金额),
  );
  const 上限金额 = 两位小数(Math.max(区域覆盖金额, 历史保留上限, 下限金额));
  const 有折扣空间 = 可调整序号.length > 0 && 上限金额 - 下限金额 > 0.005;
  const 不可调整原因 = !可调整序号.length
    ? "本报价仅包含维保服务，不参与折扣。"
    : !有折扣空间
      ? "当前区域渠道价与区域覆盖价一致，没有可调整空间。"
      : "";
  return {
    规则金额,
    原价金额,
    区域覆盖金额,
    一级渠道金额,
    二级渠道金额,
    维保金额,
    下限金额,
    上限金额,
    可调整: 有折扣空间,
    不可调整原因,
    可调整序号,
  };
}

function 构建调价信息(
  基数: 报价调价基数,
  请求: 报价调价请求 | null,
  操作人: 报价调价操作人 | null,
  调整后金额: number,
  已调整: boolean,
): 报价调价信息 {
  const 调整系数 = 基数.规则金额 > 0 ? 四位小数((调整后金额 / 基数.规则金额) * 100) : 100;
  const 原价折扣 = (金额: number): number | null =>
    基数.原价金额 > 0 ? 四位小数((金额 / 基数.原价金额) * 100) : null;
  const 区域折扣 = (金额: number): number | null =>
    基数.区域覆盖金额 > 0 ? 四位小数((金额 / 基数.区域覆盖金额) * 100) : null;
  return {
    可调整: 基数.可调整,
    不可调整原因: 基数.不可调整原因,
    已调整,
    模式: 请求?.mode ?? "none",
    调整系数,
    规则金额: 基数.规则金额,
    原价金额: 基数.原价金额,
    区域覆盖金额: 基数.区域覆盖金额,
    下限金额: 基数.下限金额,
    上限金额: 基数.上限金额,
    一级渠道金额: 基数.一级渠道金额,
    二级渠道金额: 基数.二级渠道金额,
    维保金额: 基数.维保金额,
    调整后金额,
    // 旧字段保留给历史报价与接口兼容；新页面统一展示区域覆盖价基准。
    优惠金额: 两位小数(Math.max(0, 基数.原价金额 - 调整后金额)),
    区域优惠金额: 两位小数(Math.max(0, 基数.区域覆盖金额 - 调整后金额)),
    相对原价折扣: 原价折扣(调整后金额),
    相对区域折扣: 区域折扣(调整后金额),
    当前规则原价折扣: 原价折扣(基数.规则金额),
    当前规则区域折扣: 区域折扣(基数.规则金额),
    一级原价折扣: 原价折扣(基数.一级渠道金额),
    一级区域折扣: 区域折扣(基数.一级渠道金额),
    二级原价折扣: 原价折扣(基数.二级渠道金额),
    二级区域折扣: 区域折扣(基数.二级渠道金额),
    一级配置比例: 区域折扣(基数.一级渠道金额),
    二级配置比例: 区域折扣(基数.二级渠道金额),
    原因: 请求?.reason || "",
    操作人: 操作人?.displayName || 操作人?.username || "",
    操作人角色: 操作人?.roleCode || "",
    操作时间: new Date().toISOString(),
  };
}

/**
 * 应用本次调价并分摊到非维保明细。
 * 先按原小计比例分摊，再把分币尾差补到最后一行，保证明细合计与报价总额严格一致。
 */
export function 应用报价价格调整(
  明细: 报价调价明细项[],
  参考: 报价调价参考项[],
  请求: 报价调价请求 | null,
  操作人: 报价调价操作人 | null,
  报价区域: string,
  选项: { 要求原因?: boolean; 跳过权限校验?: boolean; 历史保留金额?: number } = {},
): 报价调价结果 {
  const 基数 = 计算报价调价基数(明细, 参考, 选项.历史保留金额);
  if (!请求) {
    return {
      信息: 构建调价信息(基数, null, 操作人, 基数.规则金额, false),
      总额: 两位小数(基数.规则金额 + 基数.维保金额),
    };
  }
  if (!选项.跳过权限校验) 校验报价调价权限(操作人, 报价区域);
  if (!基数.可调整) {
    throw new 应用错误(
      "V3_QUOTE_PRICE_ADJUST_UNAVAILABLE",
      基数.不可调整原因 || "当前报价没有可调整空间。",
      409,
    );
  }
  const 目标金额 = (() => {
    if (请求.mode === "primary") return 基数.下限金额;
    if (请求.mode === "secondary") {
      return Math.min(Math.max(基数.二级渠道金额, 基数.下限金额), 基数.上限金额);
    }
    return 两位小数((基数.规则金额 * Number(请求.rate || 0)) / 100);
  })();
  if (目标金额 < 基数.下限金额 - 0.01) {
    throw new 应用错误(
      "V3_QUOTE_PRICE_ADJUST_BELOW_FLOOR",
      `调整后金额不能低于区域一级渠道价 ¥ ${基数.下限金额.toFixed(2)}。`,
      400,
    );
  }
  if (目标金额 > 基数.上限金额 + 0.01) {
    throw new 应用错误(
      "V3_QUOTE_PRICE_ADJUST_ABOVE_CEILING",
      `调整后金额不能高于可调上限 ¥ ${基数.上限金额.toFixed(2)}。`,
      400,
    );
  }
  const 已调整 = Math.abs(目标金额 - 基数.规则金额) > 0.005;
  if (已调整 && 选项.要求原因 && !请求.reason.trim()) {
    throw new 应用错误("V3_QUOTE_PRICE_ADJUST_REASON_REQUIRED", "调整报价折扣必须填写原因。", 400);
  }
  if (已调整) {
    const 系数 = 基数.规则金额 > 0 ? 目标金额 / 基数.规则金额 : 1;
    let 已分摊 = 0;
    for (const [序号, 项] of 明细.entries()) {
      if (!基数.可调整序号.includes(序号)) continue;
      const 原小计 = Number(项.小计) || 0;
      const 原单价 = Number(项.单价) || 0;
      const 调整后小计 = 两位小数(原小计 * 系数);
      const 数量 = Number(项.数量) || 0;
      const 调整后单价 = 数量 > 0 ? 两位小数(调整后小计 / 数量) : 0;
      const 单行系数 = 原小计 > 0 ? 四位小数(调整后小计 / 原小计) : 1;
      项.单价 = 调整后单价;
      项.小计 = 调整后小计;
      项.extraJson = {
        ...(项.extraJson || {}),
        priceAdjustment: {
          mode: 请求.mode,
          rate: 请求.rate ?? null,
          reason: 请求.reason,
          ruleUnitPrice: 两位小数(原单价),
          ruleLineAmount: 原小计,
          adjustedUnitPrice: 调整后单价,
          adjustedLineAmount: 调整后小计,
          discountRate: 单行系数,
        },
      };
      已分摊 += 调整后小计;
    }
    const 尾差 = 两位小数(目标金额 - 已分摊);
    if (Math.abs(尾差) > 0.001) {
      const 最后序号 = 基数.可调整序号.at(-1);
      if (最后序号 !== undefined) {
        const 项 = 明细[最后序号];
        if (项) {
          const 调整后小计 = 两位小数(Number(项.小计) + 尾差);
          const 数量 = Number(项.数量) || 0;
          const 调整后单价 = 数量 > 0 ? 两位小数(调整后小计 / 数量) : 0;
          const 原小计 =
            Number(
              (项.extraJson?.priceAdjustment as Record<string, unknown> | undefined)
                ?.ruleLineAmount,
            ) || 0;
          const 单行系数 = 原小计 > 0 ? 四位小数(调整后小计 / 原小计) : 1;
          项.单价 = 调整后单价;
          项.小计 = 调整后小计;
          项.extraJson = {
            ...(项.extraJson || {}),
            priceAdjustment: {
              mode: 请求.mode,
              rate: 请求.rate ?? null,
              reason: 请求.reason,
              ruleUnitPrice:
                Number(
                  (项.extraJson?.priceAdjustment as Record<string, unknown> | undefined)
                    ?.ruleUnitPrice,
                ) || 0,
              ruleLineAmount: 原小计,
              adjustedUnitPrice: 调整后单价,
              adjustedLineAmount: 调整后小计,
              discountRate: 单行系数,
            },
          };
        }
      }
    }
  }
  return {
    信息: 构建调价信息(基数, 请求, 操作人, 目标金额, 已调整),
    总额: 两位小数(目标金额 + 基数.维保金额),
  };
}
