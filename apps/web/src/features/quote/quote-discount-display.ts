const 两位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 100) / 100;
const 四位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 10000) / 10000;
const 八位小数 = (值: number): number => Math.round((值 + Number.EPSILON) * 100000000) / 100000000;

/** 用户侧统一以标准原价为 100%，金额换算成折扣百分比。 */
export function 计算原价折扣(金额: number, 原价金额: number): number | null {
  if (!Number.isFinite(金额) || !Number.isFinite(原价金额) || 原价金额 <= 0) return null;
  return 四位小数((金额 / 原价金额) * 100);
}

/** 标准原价折扣转换成服务端仍使用的“相对当前规则价”系数。 */
export function 原价折扣转规则系数(原价折扣: number, 原价金额: number, 规则金额: number): number {
  if (
    !Number.isFinite(原价折扣) ||
    !Number.isFinite(原价金额) ||
    !Number.isFinite(规则金额) ||
    原价金额 <= 0 ||
    规则金额 <= 0
  ) {
    return 100;
  }
  return 四位小数((原价金额 * 原价折扣) / 规则金额);
}

export function 计算原价折扣目标金额(原价折扣: number, 原价金额: number): number {
  if (!Number.isFinite(原价折扣) || !Number.isFinite(原价金额) || 原价金额 <= 0) return 0;
  return 两位小数((原价金额 * 原价折扣) / 100);
}

/** 折扣换算金额会受分币取整影响，最终金额必须夹取到真实可调区间内。 */
export function 限制调价目标金额(目标金额: number, 下限金额: number, 原价金额: number): number {
  if (!Number.isFinite(目标金额) || !Number.isFinite(下限金额) || !Number.isFinite(原价金额)) {
    return 0;
  }
  const 上限 = Math.max(原价金额, 0);
  const 下限 = Math.min(Math.max(下限金额, 0), 上限);
  return 两位小数(Math.min(Math.max(目标金额, 下限), 上限));
}

/** 服务端仍以规则价为 100% 校验，前端按最终金额反算，避免折扣四舍五入造成越界。 */
export function 计算规则价调整系数(目标金额: number, 规则金额: number): number {
  if (!Number.isFinite(目标金额) || !Number.isFinite(规则金额) || 规则金额 <= 0) return 100;
  return 八位小数((目标金额 / 规则金额) * 100);
}

/** 展示产品真实配置比例时，统一使用区域覆盖价作为分母。 */
export function 计算配置比例(金额: number, 区域覆盖金额: number): number | null {
  if (!Number.isFinite(金额) || !Number.isFinite(区域覆盖金额) || 区域覆盖金额 <= 0) return null;
  return 四位小数((金额 / 区域覆盖金额) * 100);
}

export interface 区域折扣上限信息 {
  区域覆盖金额: number;
  规则金额: number;
  已调整?: boolean;
  调整后金额?: number;
  上限金额?: number;
}

/**
 * 页面可调折扣上限统一以区域覆盖价为 100%。
 * 存量报价若按历史标准原价口径保存，当前金额会高于区域覆盖价；此时放宽到可保留金额，
 * 仅用于保证原报价能够继续编辑和保存，新报价仍严格限制在 100%。
 */
export function 计算可调区域折扣上限(信息?: 区域折扣上限信息 | null): number {
  if (!信息 || !Number.isFinite(信息.区域覆盖金额) || 信息.区域覆盖金额 <= 0) return 100;
  const 当前保留金额 = Math.max(
    Number(信息.规则金额) || 0,
    信息.已调整 ? Number(信息.调整后金额) || 0 : 0,
  );
  if (当前保留金额 <= 信息.区域覆盖金额 + 0.01) return 100;
  const 上限金额 = Math.max(Number(信息.上限金额) || 0, 当前保留金额, 信息.区域覆盖金额);
  return 计算配置比例(上限金额, 信息.区域覆盖金额) ?? 100;
}

/** 金额上限直接取已保存金额，避免百分比四舍五入导致历史报价少几分钱。 */
export function 计算可调区域折扣上限金额(信息?: 区域折扣上限信息 | null): number {
  if (!信息 || !Number.isFinite(信息.区域覆盖金额) || 信息.区域覆盖金额 <= 0) return 0;
  if (计算可调区域折扣上限(信息) <= 100.01) return 信息.区域覆盖金额;
  return Math.max(
    Number(信息.上限金额) || 0,
    Number(信息.已调整 ? 信息.调整后金额 : 0) || 0,
    Number(信息.规则金额) || 0,
    信息.区域覆盖金额,
  );
}
