/**
 * 登录用户名格式校验：与 IAM、UniSDP 管理端账号匹配使用同一登录名。
 * 服务端仍会再次校验，本函数用于在页面上提前给出明确提示。
 */
export function 登录用户名错误(值: unknown): string {
  const 名称 = String(值 ?? "").trim();
  if (!名称) return "请输入登录用户名。";
  if (名称.length < 3 || 名称.length > 64) return "登录用户名长度必须为 3 至 64 位。";
  if (!/^[A-Za-z0-9._@-]+$/.test(名称)) return "登录用户名仅支持字母、数字及 . _ - @。";
  return "";
}
