export interface 内部Crm客户端配置 {
  baseUrl: string;
  username: string;
  password: string;
  timeoutMs?: number;
}

export interface 内部Crm地区映射 {
  countryId: string;
  provinceId: string;
  cityId: string;
  districtId: string;
  usedDefault: boolean;
}

export interface 内部Crm客户状态 {
  id: string;
  approveStatus: string;
}

export interface 内部Crm目录用户 {
  internalCrmUserId: string;
  displayName: string;
  email: string;
  departmentId: string;
  departmentName: string;
  statusCode: string;
  usable: boolean;
}

interface 内部Crm基础目录用户 {
  internalCrmUserId: string;
  displayName: string;
  email: string;
  statusCode: string;
  usable: boolean;
}

interface 内部Crm部门节点 {
  id: string;
  name: string;
  depth: number;
}

export interface 内部Crm查找结果 {
  foundId: string;
  lookupCompleted: boolean;
}

export class 内部Crm错误 extends Error {
  public readonly code: string;
  public readonly httpStatus: number | null;
  public readonly retryable: boolean;
  public readonly uncertain: boolean;
  public readonly safeMessage: string;

  public constructor(参数: {
    code: string;
    message: string;
    httpStatus?: number | null;
    retryable?: boolean;
    uncertain?: boolean;
  }) {
    super(参数.message);
    this.name = "内部Crm错误";
    this.code = 参数.code;
    this.httpStatus = 参数.httpStatus ?? null;
    this.retryable = 参数.retryable ?? false;
    this.uncertain = 参数.uncertain ?? false;
    this.safeMessage = 参数.message;
  }
}

const 省份列表: Array<{ id: number; name: string }> = [
  { id: 1, name: "北京" },
  { id: 2, name: "天津" },
  { id: 3, name: "河北" },
  { id: 4, name: "山西" },
  { id: 5, name: "内蒙古" },
  { id: 6, name: "辽宁" },
  { id: 7, name: "吉林" },
  { id: 8, name: "黑龙江" },
  { id: 9, name: "上海" },
  { id: 10, name: "江苏" },
  { id: 11, name: "浙江" },
  { id: 12, name: "安徽" },
  { id: 13, name: "福建" },
  { id: 14, name: "江西" },
  { id: 15, name: "山东" },
  { id: 16, name: "河南" },
  { id: 17, name: "湖北" },
  { id: 18, name: "湖南" },
  { id: 19, name: "广东" },
  { id: 20, name: "广西" },
  { id: 21, name: "海南" },
  { id: 22, name: "重庆" },
  { id: 23, name: "四川" },
  { id: 24, name: "贵州" },
  { id: 25, name: "云南" },
  { id: 26, name: "西藏" },
  { id: 27, name: "陕西" },
  { id: 28, name: "甘肃" },
  { id: 29, name: "青海" },
  { id: 30, name: "宁夏" },
  { id: 31, name: "新疆" },
  { id: 32, name: "台湾" },
  { id: 33, name: "香港" },
  { id: 34, name: "澳门" },
];

export class 内部Crm客户端 {
  private readonly baseUrl: string;
  private readonly username: string;
  private readonly password: string;
  private readonly timeoutMs: number;
  private 会话Cookie = new Map<string, string>();
  private csrfToken = "";
  private 已登录 = false;
  private 会话建立中: Promise<void> | null = null;
  private 地区目录: Map<string, { provinceId: number; cityId: number; cityName: string }> | null =
    null;
  private 区县缓存 = new Map<number, string>();

  public constructor(参数: 内部Crm客户端配置) {
    this.baseUrl = 参数.baseUrl.replace(/\/+$/, "");
    this.username = 参数.username;
    this.password = 参数.password;
    this.timeoutMs = Math.min(60_000, Math.max(5_000, 参数.timeoutMs || 30_000));
  }

  public async 创建客户(表单: URLSearchParams): Promise<{ id: string; approveStatus: string }> {
    const json = await this.提交表单("/api/customers", 表单);
    const 数据 = 读取响应对象(json);
    const id = 文本值(数据.id);
    if (!id) {
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_CUSTOMER_ID_MISSING",
        message: "内部 CRM 返回成功但缺少客户编号。",
        retryable: false,
      });
    }
    return { id, approveStatus: 文本值(数据.approve_status) };
  }

  public async 创建商机(表单: URLSearchParams): Promise<{ id: string; approveStatus: string }> {
    const json = await this.提交表单("/api/opportunities", 表单);
    const 数据 = 读取响应对象(json);
    const id = 文本值(数据.id);
    if (!id) {
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_OPPORTUNITY_ID_MISSING",
        message: "内部 CRM 返回成功但缺少商机编号。",
        retryable: false,
      });
    }
    return { id, approveStatus: 文本值(数据.approve_status) };
  }

  public async 查询客户状态(内部客户编号: string): Promise<内部Crm客户状态 | null> {
    const json = await this.获取Json(`/api/customers/${encodeURIComponent(内部客户编号)}`);
    const 数据 =
      json && typeof json === "object" && !Array.isArray(json)
        ? ((json as Record<string, unknown>).data as Record<string, unknown> | undefined) ||
          (json as Record<string, unknown>)
        : null;
    if (!数据 || !文本值(数据.id)) return null;
    return { id: 文本值(数据.id), approveStatus: 文本值(数据.approve_status) };
  }

  public async 查找客户(
    客户名称: string,
    同步标记: string,
    统一社会信用代码 = "",
  ): Promise<内部Crm查找结果> {
    const query = new URLSearchParams({
      q: 客户名称,
      keyword: 客户名称,
      page: "1",
      per_page: "50",
    });
    const 路径列表 = [
      `/api/customers?${query.toString()}`,
      `/api/customers/selector?${query.toString()}`,
    ];
    let lookupCompleted = false;
    for (const path of 路径列表) {
      let json: unknown;
      try {
        json = await this.获取Json(path);
      } catch (错误) {
        if (可忽略的探测错误(错误)) {
          continue;
        }
        throw 错误;
      }
      lookupCompleted = true;
      const 列表 = 提取记录列表(json, [
        "customers",
        "models",
        "items",
        "records",
        "results",
        "rows",
      ]);
      let 存在无法核验的同名记录 = false;
      const 命中 = 列表.find((项) => {
        const 名称 = 文本值(项.name ?? 项.customer_name ?? 项.customerName);
        if (名称 !== 客户名称) return false;
        const 备注 = 读取备注(项);
        if (备注.includes(同步标记)) return true;
        const 候选信用代码 = 读取信用代码(项);
        if (统一社会信用代码.trim() && 候选信用代码) {
          return 候选信用代码 === 统一社会信用代码.trim();
        }
        if (!包含备注字段(项) && !候选信用代码) 存在无法核验的同名记录 = true;
        return false;
      });
      if (命中) return { foundId: 文本值(命中.id), lookupCompleted: true };
      if (存在无法核验的同名记录) lookupCompleted = false;
    }
    return { foundId: "", lookupCompleted };
  }

  public async 查找商机(
    商机名称: string,
    内部客户编号: string,
    同步标记: string,
  ): Promise<内部Crm查找结果> {
    const query = new URLSearchParams({
      q: 商机名称,
      keyword: 商机名称,
      page: "1",
      per_page: "50",
    });
    const 路径列表 = [
      `/api/opportunities?${query.toString()}`,
      `/api/opportunities/selector?${query.toString()}`,
    ];
    let lookupCompleted = false;
    for (const path of 路径列表) {
      let json: unknown;
      try {
        json = await this.获取Json(path);
      } catch (错误) {
        if (可忽略的探测错误(错误)) {
          continue;
        }
        throw 错误;
      }
      lookupCompleted = true;
      const 列表 = 提取记录列表(json, [
        "opportunities",
        "models",
        "items",
        "records",
        "results",
        "rows",
      ]);
      const 命中 = 列表.find((项) => {
        const 名称 = 文本值(项.title ?? 项.name ?? 项.opportunity_name);
        if (名称 !== 商机名称) return false;
        const 客户编号 = 读取关联客户编号(项);
        if (客户编号 !== 内部客户编号) return false;
        if (读取备注(项).includes(同步标记)) return true;
        // 部分列表接口不返回备注字段；此时按“商机名称 + 内部客户编号”作为对账键。
        return !包含备注字段(项);
      });
      if (命中) return { foundId: 文本值(命中.id), lookupCompleted: true };
    }
    return { foundId: "", lookupCompleted };
  }

  /**
   * 拉取内部 CRM 用户目录，只保留区管映射需要的编号、姓名、邮箱和部门。
   * 内部 CRM 列表接口可能返回手机号、OTP 密钥等敏感字段，这里立即丢弃，不缓存、不记录日志。
   */
  public async 读取用户目录(): Promise<内部Crm目录用户[]> {
    const 用户列表 = await this.读取全部用户();
    if (!用户列表.length) return [];
    const 部门列表 = await this.读取部门树();
    const 用户部门映射 = await this.读取用户部门映射(部门列表);
    return 用户列表.map((用户) => {
      const 部门 = 用户部门映射.get(用户.internalCrmUserId);
      return {
        ...用户,
        departmentId: 部门?.id || "",
        departmentName: 部门?.name || "",
      };
    });
  }

  public async 解析地区(城市名称: string): Promise<内部Crm地区映射> {
    const 城市 = this.规范化城市名(城市名称);
    if (!城市) {
      return {
        countryId: "4",
        provinceId: "9",
        cityId: "73",
        districtId: "721",
        usedDefault: true,
      };
    }
    await this.确保地区目录();
    const 命中 = this.地区目录?.get(城市);
    if (!命中) {
      return {
        countryId: "4",
        provinceId: "9",
        cityId: "73",
        districtId: "721",
        usedDefault: true,
      };
    }
    let 区县 = this.区县缓存.get(命中.cityId) || "";
    if (!区县) {
      try {
        const 区县列表 = await this.获取Json(`/api/districts?city_id=${命中.cityId}`);
        const 区县记录 = 提取记录列表(区县列表, ["districts", "models", "items", "records"]);
        if (区县记录[0]) {
          区县 = 文本值(区县记录[0].id);
          if (区县) this.区县缓存.set(命中.cityId, 区县);
        }
      } catch {
        区县 = "";
      }
    }
    if (!区县) {
      return {
        countryId: "4",
        provinceId: "9",
        cityId: "73",
        districtId: "721",
        usedDefault: true,
      };
    }
    return {
      countryId: "4",
      provinceId: String(命中.provinceId),
      cityId: String(命中.cityId),
      districtId: 区县,
      usedDefault: false,
    };
  }

  private async 提交表单(path: string, 表单: URLSearchParams): Promise<unknown> {
    await this.确保会话();
    const 执行 = async () =>
      this.发起请求(path, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
          "X-CSRF-Token": this.csrfToken,
          Referer: `${this.baseUrl}/customers`,
          Origin: this.baseUrl,
        },
        body: 表单.toString(),
      });
    let response = await 执行();
    if (this.会话已失效(response)) {
      this.清空会话();
      await this.确保会话();
      response = await 执行();
    }
    const text = await response.text();
    const json = this.解析响应Json(response.status, text);
    if (response.status < 200 || response.status >= 300) {
      throw this.构建Api错误(response.status, json);
    }
    const code =
      json && typeof json === "object" ? (json as Record<string, unknown>).code : undefined;
    if (code !== undefined && String(code) !== "0") {
      throw this.构建Api错误(response.status, json);
    }
    return json;
  }

  private async 获取Json(path: string): Promise<unknown> {
    await this.确保会话();
    let response = await this.发起请求(path, {
      method: "GET",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    });
    if (this.会话已失效(response)) {
      this.清空会话();
      await this.确保会话();
      response = await this.发起请求(path, {
        method: "GET",
        headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
      });
    }
    const text = await response.text();
    if (response.status < 200 || response.status >= 300) {
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      throw this.构建Api错误(response.status, json);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_RESPONSE_NOT_JSON",
        message: "内部 CRM 返回的不是 JSON 数据。",
        httpStatus: response.status,
        retryable: false,
      });
    }
  }

  private async 确保会话(): Promise<void> {
    if (this.已登录 && this.csrfToken) return;
    if (!this.会话建立中) {
      this.会话建立中 = this.建立会话().finally(() => {
        this.会话建立中 = null;
      });
    }
    await this.会话建立中;
  }

  private async 建立会话(): Promise<void> {
    this.清空会话();
    const 登录页 = await this.发起请求("/users/sign_in", {
      method: "GET",
      headers: { Accept: "text/html" },
    });
    const 登录页内容 = await 登录页.text();
    const 登录令牌 = 提取登录令牌(登录页内容);
    if (!登录令牌) {
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_LOGIN_FORM_INVALID",
        message: "内部 CRM 登录页结构异常，未找到登录令牌。",
        httpStatus: 登录页.status,
        retryable: false,
      });
    }
    const 登录表单 = new URLSearchParams({
      utf8: "✓",
      authenticity_token: 登录令牌,
      "user[login]": this.username,
      "user[password]": this.password,
      commit: "登录",
    });
    const 登录响应 = await this.发起请求("/users/sign_in", {
      method: "POST",
      headers: {
        Accept: "text/html",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        Referer: `${this.baseUrl}/users/sign_in`,
        Origin: this.baseUrl,
      },
      body: 登录表单.toString(),
      redirect: "manual",
    });
    await 登录响应.text();
    const 登录位置 = 登录响应.headers.get("location") || "";
    if (登录响应.status >= 400 || (登录位置 && 登录位置.includes("/users/sign_in"))) {
      this.清空会话();
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_LOGIN_FAILED",
        message: "内部 CRM 集成账号登录失败，请检查账号、密码和账号状态。",
        httpStatus: 登录响应.status,
        retryable: false,
      });
    }
    const 客户页 = await this.发起请求("/customers", {
      method: "GET",
      headers: { Accept: "text/html" },
      redirect: "manual",
    });
    const 客户页位置 = 客户页.headers.get("location") || "";
    const 客户页内容 = await 客户页.text();
    if (客户页.status >= 400 || 客户页位置.includes("/users/sign_in")) {
      this.清空会话();
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_SESSION_NOT_READY",
        message: "内部 CRM 登录后未能进入业务页面，请检查账号权限。",
        httpStatus: 客户页.status,
        retryable: false,
      });
    }
    this.csrfToken = 提取Csrf令牌(客户页内容);
    if (!this.csrfToken) {
      this.清空会话();
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_CSRF_MISSING",
        message: "内部 CRM 登录成功但未获取到 CSRF 令牌。",
        retryable: false,
      });
    }
    this.已登录 = true;
  }

  private async 读取全部用户(): Promise<内部Crm基础目录用户[]> {
    const 用户表 = new Map<string, 内部Crm基础目录用户>();
    const 每页数量 = 200;
    let 当前页 = 1;
    let 总页数 = 1;
    while (当前页 <= Math.min(100, 总页数)) {
      const json = await this.获取Json(`/api/users?page=${当前页}&per_page=${每页数量}`);
      const 分页 = 解析分页结果(json, ["users", "models", "items", "records", "rows", "data"]);
      if (分页.totalPages > 0) {
        总页数 = Math.min(100, 分页.totalPages);
      } else if (分页.items.length < 每页数量) {
        总页数 = 当前页;
      } else {
        总页数 = 当前页 + 1;
      }
      let 新增数量 = 0;
      for (const 项 of 分页.items) {
        const 用户编号 = 文本值(项.id);
        if (!用户编号 || 用户表.has(用户编号)) continue;
        const 姓名 = 文本值(项.name ?? 项.display_name ?? 项.username) || 文本值(项.email);
        if (!姓名) continue;
        const 状态码 = 文本值(项.status) || (文本值(项.deleted_at) ? "deleted" : "visible");
        const 可用 =
          项.usable !== false &&
          状态码 !== "hidden" &&
          状态码 !== "deleted" &&
          !文本值(项.deleted_at);
        用户表.set(用户编号, {
          internalCrmUserId: 用户编号,
          displayName: 姓名,
          email: 文本值(项.email),
          statusCode: 状态码,
          usable: 可用,
        });
        新增数量 += 1;
      }
      if (!分页.items.length || 新增数量 === 0) break;
      当前页 += 1;
    }
    return Array.from(用户表.values());
  }

  private async 读取部门树(): Promise<内部Crm部门节点[]> {
    const json = await this.获取Json("/api/departments/tree?page=1&per_page=500");
    const 根节点 = 提取记录列表(json, [
      "departments",
      "models",
      "items",
      "records",
      "rows",
      "data",
    ]);
    const 结果: 内部Crm部门节点[] = [];
    const 遍历 = (节点列表: Record<string, unknown>[], 层级: number): void => {
      for (const 节点 of 节点列表) {
        const 编号 = 文本值(节点.id);
        const 名称 = 文本值(节点.name);
        if (编号 && 名称 && 节点.is_delete_department !== true) {
          结果.push({ id: 编号, name: 名称, depth: 层级 });
        }
        const 子节点 = Array.isArray(节点.children)
          ? 节点.children.filter(
              (项): 项 is Record<string, unknown> =>
                Boolean(项) && typeof 项 === "object" && !Array.isArray(项),
            )
          : [];
        if (子节点.length) 遍历(子节点, 层级 + 1);
      }
    };
    遍历(根节点, 1);
    return 结果;
  }

  private async 读取用户部门映射(
    部门列表: 内部Crm部门节点[],
  ): Promise<Map<string, 内部Crm部门节点>> {
    const 映射 = new Map<string, 内部Crm部门节点>();
    let 失败数量 = 0;
    const 最大失败数量 = Math.max(3, Math.ceil(部门列表.length * 0.05));
    for (const 部门 of 部门列表) {
      try {
        const json = await this.获取Json(
          `/api/departments/${encodeURIComponent(部门.id)}/users?page=1&per_page=500`,
        );
        const 用户列表 = 提取记录列表(json, [
          "users",
          "models",
          "items",
          "records",
          "rows",
          "data",
        ]);
        for (const 用户 of 用户列表) {
          const 用户编号 = 文本值(用户.id);
          if (!用户编号) continue;
          const 既有 = 映射.get(用户编号);
          if (!既有 || 部门.depth > 既有.depth) 映射.set(用户编号, 部门);
        }
      } catch (错误) {
        if (错误 instanceof 内部Crm错误 && [401, 403].includes(错误.httpStatus || 0)) {
          throw 错误;
        }
        if (错误 instanceof 内部Crm错误 && [400, 404, 405].includes(错误.httpStatus || 0)) {
          continue;
        }
        失败数量 += 1;
        if (失败数量 >= 最大失败数量) {
          throw new 内部Crm错误({
            code: "INTERNAL_CRM_DIRECTORY_DEPARTMENT_FAILED",
            message: "内部 CRM 部门用户读取连续失败，已保留现有用户目录。",
            retryable: true,
          });
        }
      }
    }
    return 映射;
  }

  private 清空会话(): void {
    this.已登录 = false;
    this.csrfToken = "";
    this.会话Cookie.clear();
  }

  private async 发起请求(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers || {});
    if (this.会话Cookie.size) {
      headers.set(
        "Cookie",
        Array.from(this.会话Cookie.entries())
          .map(([name, value]) => `${name}=${value}`)
          .join("; "),
      );
    }
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        redirect: init.redirect || "manual",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      this.吸收Cookie(response);
      return response;
    } catch (错误) {
      const 超时 =
        错误 instanceof Error && (错误.name === "TimeoutError" || 错误.name === "AbortError");
      throw new 内部Crm错误({
        code: 超时 ? "INTERNAL_CRM_TIMEOUT" : "INTERNAL_CRM_NETWORK_ERROR",
        message: 超时 ? "内部 CRM 请求超时。" : "无法连接内部 CRM 测试服务。",
        retryable: true,
        uncertain: true,
      });
    }
  }

  private 吸收Cookie(response: Response): void {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const values =
      typeof headers.getSetCookie === "function"
        ? headers.getSetCookie()
        : [response.headers.get("set-cookie") || ""].filter(Boolean);
    for (const value of values) {
      const 第一段 = value.split(";")[0]?.trim();
      const 等号 = 第一段?.indexOf("=") ?? -1;
      if (!第一段 || 等号 <= 0) continue;
      const name = 第一段.slice(0, 等号).trim();
      const 内容 = 第一段.slice(等号 + 1).trim();
      if (name) this.会话Cookie.set(name, 内容);
    }
  }

  private 会话已失效(response: Response): boolean {
    if ([401, 403].includes(response.status)) return true;
    const location = response.headers.get("location") || "";
    return response.status >= 300 && response.status < 400 && location.includes("/users/sign_in");
  }

  private 解析响应Json(status: number, text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      throw new 内部Crm错误({
        code: "INTERNAL_CRM_RESPONSE_INVALID",
        message:
          status >= 200 && status < 300 ? "内部 CRM 返回内容无法解析。" : "内部 CRM 接口返回异常。",
        httpStatus: status,
        retryable: status >= 500,
      });
    }
  }

  private 构建Api错误(status: number, json: unknown): 内部Crm错误 {
    const 记录 =
      json && typeof json === "object" && !Array.isArray(json)
        ? (json as Record<string, unknown>)
        : {};
    const message =
      文本值(记录.message) || 文本值(记录.error) || `内部 CRM 接口调用失败（HTTP ${status}）。`;
    return new 内部Crm错误({
      code: `INTERNAL_CRM_HTTP_${status}`,
      message: message.slice(0, 240),
      httpStatus: status,
      retryable: status >= 500 || status === 408 || status === 429,
      uncertain: status >= 500,
    });
  }

  private async 确保地区目录(): Promise<void> {
    if (this.地区目录) return;
    const 目录 = new Map<string, { provinceId: number; cityId: number; cityName: string }>();
    for (let i = 0; i < 省份列表.length; i += 4) {
      const 批次 = 省份列表.slice(i, i + 4);
      await Promise.all(
        批次.map(async (省份) => {
          try {
            const 城市列表 = await this.获取Json(`/api/cities?province_id=${省份.id}`);
            const 城市记录列表 = 提取记录列表(城市列表, ["cities", "models", "items", "records"]);
            for (const 记录 of 城市记录列表) {
              const 城市编号 = Number(记录.id);
              const 城市名称 = 文本值(记录.name);
              if (!城市编号 || !城市名称) continue;
              目录.set(规范化地区名称(城市名称), {
                provinceId: 省份.id,
                cityId: 城市编号,
                cityName: 城市名称,
              });
            }
          } catch {
            // 单个省份目录读取失败不阻断其他地区映射，具体客户再按默认地区降级。
          }
        }),
      );
    }
    this.地区目录 = 目录;
  }

  private 规范化城市名(名称: string): string {
    return 规范化地区名称(名称);
  }
}

function 提取登录令牌(html: string): string {
  const 匹配 = html.match(/name="authenticity_token" value="([^"]+)"/);
  return 匹配?.[1]?.replace(/&amp;/g, "&") || "";
}

function 提取Csrf令牌(html: string): string {
  const 匹配 = html.match(/<meta name="csrf-token" content="([^"]+)"/);
  return 匹配?.[1]?.replace(/&amp;/g, "&") || "";
}

function 读取响应对象(json: unknown): Record<string, unknown> {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const 记录 = json as Record<string, unknown>;
  const 数据 = 记录.data;
  return 数据 && typeof 数据 === "object" && !Array.isArray(数据)
    ? (数据 as Record<string, unknown>)
    : 记录;
}

function 文本值(值: unknown): string {
  if (值 === null || 值 === undefined) return "";
  return String(值).trim();
}

function 可忽略的探测错误(错误: unknown): boolean {
  return (
    错误 instanceof 内部Crm错误 &&
    (错误.code === "INTERNAL_CRM_RESPONSE_NOT_JSON" ||
      [400, 404, 405, 422].includes(错误.httpStatus || 0))
  );
}

function 提取记录列表(json: unknown, 首选键列表: string[]): Array<Record<string, unknown>> {
  if (Array.isArray(json)) {
    return json.filter(
      (项): 项 is Record<string, unknown> =>
        Boolean(项) && typeof 项 === "object" && !Array.isArray(项),
    );
  }
  if (!json || typeof json !== "object") return [];
  const 根 = json as Record<string, unknown>;
  const 容器列表 = [根, 根.data, 根.result].filter(
    (项): 项 is Record<string, unknown> =>
      Boolean(项) && typeof 项 === "object" && !Array.isArray(项),
  );
  for (const 容器 of 容器列表) {
    for (const 键 of [...首选键列表, "data", "list"]) {
      const 候选 = 容器[键];
      if (!Array.isArray(候选)) continue;
      return 候选.filter(
        (项): 项 is Record<string, unknown> =>
          Boolean(项) && typeof 项 === "object" && !Array.isArray(项),
      );
    }
  }
  return [];
}

function 解析分页结果(
  json: unknown,
  首选键列表: string[],
): { items: Array<Record<string, unknown>>; totalPages: number } {
  const items = 提取记录列表(json, 首选键列表);
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return { items, totalPages: 0 };
  }
  const 根 = json as Record<string, unknown>;
  const 容器列表 = [根, 根.data, 根.result].filter(
    (项): 项 is Record<string, unknown> =>
      Boolean(项) && typeof 项 === "object" && !Array.isArray(项),
  );
  for (const 容器 of 容器列表) {
    const 数值 = Number(容器.total_pages ?? 容器.totalPages ?? 容器.pages ?? 0);
    if (Number.isFinite(数值) && 数值 > 0) {
      return { items, totalPages: Math.floor(数值) };
    }
  }
  return { items, totalPages: 0 };
}

function 读取备注(项: Record<string, unknown>): string {
  return 文本值(项.note ?? 项.remark ?? 项.description);
}

function 包含备注字段(项: Record<string, unknown>): boolean {
  return ["note", "remark", "description"].some((键) =>
    Object.prototype.hasOwnProperty.call(项, 键),
  );
}

function 读取信用代码(项: Record<string, unknown>): string {
  const 自定义字段 =
    项.custom_fields && typeof 项.custom_fields === "object" && !Array.isArray(项.custom_fields)
      ? (项.custom_fields as Record<string, unknown>)
      : {};
  return 文本值(
    项.credit_code ?? 项.creditCode ?? 项.text_asset_aea81e ?? 自定义字段.text_asset_aea81e,
  );
}

function 读取关联客户编号(项: Record<string, unknown>): string {
  const 客户对象 =
    项.customer && typeof 项.customer === "object" && !Array.isArray(项.customer)
      ? (项.customer as Record<string, unknown>)
      : {};
  return 文本值(项.customer_id ?? 项.customerId ?? 客户对象.id);
}

function 规范化地区名称(名称: string): string {
  return 文本值(名称)
    .replace(/[省市区县]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}
