import { 应用错误 } from "@lianruan/shared";

export type 标准商机阶段 =
  | "customer_contact"
  | "demand_discovery"
  | "customer_solution"
  | "poc_trial"
  | "project_approval"
  | "tender"
  | "won"
  | "lost"
  | "cancelled";

const 阶段名称: Record<标准商机阶段, string> = {
  customer_contact: "客户建联",
  demand_discovery: "需求挖掘",
  customer_solution: "客户方案",
  poc_trial: "POC 试用",
  project_approval: "立项推进",
  tender: "招投标",
  won: "成单",
  lost: "输单",
  cancelled: "项目取消",
};

/** 对外展示统一使用当前标准阶段中文名，避免各接口分别维护一份映射。 */
export function 商机阶段名称(阶段: 标准商机阶段 | null): string {
  return 阶段 ? 阶段名称[阶段] : "";
}

/** 将历史阶段、百分比和中文阶段名统一成当前业务阶段键。 */
export function 规范商机阶段(值: unknown): 标准商机阶段 | null {
  const 文本 = String(值 ?? "")
    .trim()
    .toLowerCase();
  if (!文本) return null;
  if (/lost|输单|丢单/.test(文本)) return "lost";
  if (/cancel|项目取消|已取消/.test(文本)) return "cancelled";
  if (/won|赢单|成交|^100$/.test(文本)) return "won";
  if (/tender|bidding|negotiation|投标|招投标|^80$|^90$/.test(文本)) return "tender";
  if (/project|approval|budget_approved|立项|^60$|^65$|^70$/.test(文本)) {
    return "project_approval";
  }
  if (/testing|poc|^50$/.test(文本)) return "poc_trial";
  if (/design|方案|^40$/.test(文本)) return "customer_solution";
  if (/budget|quoted|需求|^20$|^30$/.test(文本)) return "demand_discovery";
  if (/customer_contact|registered|contacted|建联|^1$|^10$/.test(文本)) {
    return "customer_contact";
  }
  return null;
}

/**
 * 商机阶段允许在任意标准阶段之间调整，支持跳级和回退。
 * 阶段变更仍需填写变更原因并写入审计，便于追溯误操作。
 */
export function 校验商机阶段推进(
  当前阶段值: unknown,
  目标阶段值: unknown,
): { 当前阶段: 标准商机阶段; 目标阶段: 标准商机阶段 } {
  const 当前阶段 = 规范商机阶段(当前阶段值);
  const 目标阶段 = 规范商机阶段(目标阶段值);
  if (!目标阶段) {
    throw new 应用错误(
      "V3_OPPORTUNITY_STAGE_INVALID",
      "商机阶段无法识别，请选择系统提供的阶段。",
      400,
    );
  }
  if (!当前阶段) {
    throw new 应用错误(
      "V3_OPPORTUNITY_STAGE_INVALID",
      "当前商机阶段数据无法识别，请先联系管理员核对历史数据。",
      409,
    );
  }
  return { 当前阶段, 目标阶段 };
}

/** 正式落库仍沿用现有阶段编码，避免破坏报表和历史数据。 */
export function 商机阶段落库编码(阶段: 标准商机阶段): string {
  if (阶段 === "project_approval") return "70";
  if (阶段 === "tender") return "negotiation";
  if (阶段 === "customer_contact") return "registered";
  if (阶段 === "demand_discovery") return "budget";
  if (阶段 === "customer_solution") return "design";
  if (阶段 === "poc_trial") return "testing";
  return 阶段;
}

/**
 * 有效商机统一口径：区管审批通过、未输单/取消、未归档。
 * 商机作战、工作台和态势感知必须共用该条件，保证数量和金额一致。
 * 审批状态通过 to_jsonb 读取，兼容尚未执行商机审批迁移的环境；缺少该字段时按历史已通过处理。
 */
export function 有效商机条件(别名 = "o"): string {
  const 表 = 别名;
  return `
    COALESCE(to_jsonb(${表})->>'approval_status_code', 'approved') = 'approved'
    AND COALESCE(${表}.status_code, '') NOT IN ('pending', 'lost', 'cancelled', 'rejected', 'archived')
    AND COALESCE(${表}.stage_code, '') NOT IN ('lost', 'cancelled', 'archived')
    AND CONCAT_WS(' ', ${表}.status_code, ${表}.stage_code, ${表}.raw_stage_name) !~* '(输单|丢单|取消|归档|lost|cancel|archived)'
  `;
}
