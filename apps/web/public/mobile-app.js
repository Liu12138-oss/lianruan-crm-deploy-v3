/*
 * 联软渠道管理平台移动端
 * 说明：登录态由既有 api-client.js 维护；所有移动端业务请求统一走受保护的 /api/mobile 接口。
 */
(function () {
  'use strict';

  const { createApp, ref, reactive, computed, onMounted, watch } = Vue;
  const APP_PREFIX = window.APP_PREFIX || '';
  const PARTNER_ROLES = ['staff', 'partner_admin'];
  const ADMIN_ROLES = ['admin', 'superadmin'];
  const EMM_H5_SSO_ISAIDS = Object.freeze({
    partner: 'QdCRMguanlyuan123',
    admin: 'QdCRMguanlyuan123'
  });
  const EMM_H5_SSO_TIMEOUT_MS = 8000;
  const SINGLE_SIGN_ON_PATH = '/login/singlesignonlogin/login.do';
  const SINGLE_SIGN_ON_TOKEN_KEYS = ['token', 'sso_token', 'ssotoken'];
  const STATUS_TEXT = {
    pending: '待审核', reviewing: '审核中', approved: '已通过', rejected: '已驳回',
    active: '已生效', inactive: '已停用', draft: '草稿', sent: '已发送',
    pending_primary_confirm: '待一级确认', primary_confirmed: '一级已确认',
    primary_rejected: '一级已驳回', pending_superadmin_confirm: '待超管确认',
    confirmed: '已确认', converted: '已转订单', processing: '处理中', shipped: '已发货',
    completed: '已完成', cancelled: '已取消', contacted: '已联系', registered: '已报备',
    quoted: '已报价', budget: '明确预算', design: '方案设计', testing: '产品测试',
    negotiation: '商务谈判', won: '已赢单', lost: '已输单'
  };
  const STAGE_OPTIONS = [
    { value: 'contacted', label: '已联系' }, { value: 'registered', label: '已报备' },
    { value: 'quoted', label: '已报价' }, { value: 'budget', label: '明确预算' },
    { value: 'design', label: '方案设计' }, { value: 'testing', label: '产品测试' },
    { value: 'negotiation', label: '商务谈判' }, { value: 'won', label: '已赢单' },
    { value: 'lost', label: '已输单' }
  ];
  const REGISTRATION_STATUS_OPTIONS = [
    { value: 'pending', label: '待审核' }, { value: 'reviewing', label: '审核中' },
    { value: 'approved', label: '已通过' }, { value: 'rejected', label: '已驳回' }
  ];
  const FOLLOW_UP_TYPE_OPTIONS = ['电话', '拜访', '会议', '演示', '邮件', '其他'];

  function readScope() {
    return new URLSearchParams(window.location.search).get('scope') || '';
  }

  function readSingleSignOnTokenFromUrl() {
    const hash = window.location.hash || '';
    const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
    const queryList = [hashQuery, window.location.search.replace(/^\?/, '')].filter(Boolean);
    for (const queryText of queryList) {
      const params = new URLSearchParams(queryText);
      for (const key of SINGLE_SIGN_ON_TOKEN_KEYS) {
        const value = (params.get(key) || '').trim();
        if (value) return value;
      }
    }
    return '';
  }

  function parseEmmPayload(data) {
    if (!data) return {};
    if (typeof data === 'string') return JSON.parse(data);
    return data;
  }

  function readErrorMessage(value, fallback = '操作失败，请稍后重试。') {
    if (!value) return fallback;
    if (value instanceof Error) return readErrorMessage(value.message, fallback);
    if (typeof value === 'string') {
      const text = value.trim();
      return text && text !== '[object Object]' ? text : fallback;
    }
    if (typeof value === 'object') {
      return (
        readErrorMessage(value.message, '') ||
        readErrorMessage(value.error, '') ||
        readErrorMessage(value.msg, '') ||
        readErrorMessage(value.detail, '') ||
        fallback
      );
    }
    const text = String(value || '').trim();
    return text && text !== '[object Object]' ? text : fallback;
  }

  function normalizeMobileRecord(record) {
    if (!record || typeof record !== 'object' || !record.原始数据) return record;
    const raw = record.原始数据 && typeof record.原始数据 === 'object' ? record.原始数据 : {};
    return {
      ...raw,
      id: raw.id || record.编号 || record.id,
      uuid: record.id,
      code: record.编号,
      name: raw.name || raw.opportunityName || record.标题,
      targetName: raw.targetName || raw.name || record.客户名称 || record.标题,
      type: raw.type || raw.targetType || record.类型,
      customer: raw.customer || raw.customerName || record.客户名称,
      customerName: raw.customerName || raw.customer || record.客户名称,
      partnerName: raw.partnerName || record.渠道名称,
      assignedStaffName: raw.assignedStaffName || record.负责人,
      ownerName: raw.ownerName || record.负责人,
      region: raw.region || record.区域,
      status: record.状态,
      statusName: record.状态名称,
      amount: raw.amount ?? record.金额,
      total: raw.total ?? record.金额,
      createdAt: raw.createdAt || record.创建时间,
      updatedAt: raw.updatedAt || record.更新时间
    };
  }

  function normalizeMobileResult(result) {
    const list = result?.data;
    if (!Array.isArray(list?.数据) || !list?.分页) {
      return { ...result, data: normalizeMobileRecord(list) };
    }
    const page = Number(list.分页.页码) || 1;
    const pageSize = Number(list.分页.每页) || 20;
    const total = Number(list.分页.总数) || 0;
    return {
      ...result,
      data: list.数据.map(normalizeMobileRecord),
      page,
      pageSize,
      total,
      hasMore: page * pageSize < total
    };
  }

  function translateSingleSignOnError(message) {
    return readErrorMessage(message, '单点登录失败，请稍后重试。');
  }

  function normalizeSingleSignOnResult(result) {
    const mobileSession = result?.data?.mobileSession;
    if (mobileSession?.token && mobileSession?.user) {
      return {
        success: true,
        user: mobileSession.user,
        token: mobileSession.token
      };
    }
    return result || {};
  }

  function mobileSessionKey(key) {
    return `${APP_PREFIX}mobile_${key}`;
  }

  const LOGIN_PROMPT_KEYS = [
    'lianruan_notification_login_prompted_admin',
    'lianruan_notification_login_prompted_partner',
    'lianruan_overdue_login_prompted_admin',
    'lianruan_overdue_login_prompted_partner'
  ];

  function overdueLoginPromptedKey(scopeValue) {
    return `lianruan_overdue_login_prompted_${scopeValue === 'partner' ? 'partner' : 'admin'}`;
  }

  function clearLoginPromptMarkers() {
    try {
      LOGIN_PROMPT_KEYS.forEach(key => localStorage.removeItem(key));
    } catch (error) {
      // 浏览器禁用本地存储时忽略标记清理，不阻塞登录。
    }
  }

  function readSession() {
    try {
      const raw = localStorage.getItem(mobileSessionKey('api_user'));
      if (raw) return JSON.parse(raw);
    } catch (error) {
      console.warn('读取移动端登录态失败：', error);
    }
    return null;
  }

  function readAuthToken() {
    const session = readSession();
    return session?.token || '';
  }

  /**
   * 移动端统一请求封装。
   * 不携带 userId、partnerId、region、operatorId 等权限过滤参数，服务端以 Bearer 令牌确定可见数据范围。
   */
  async function mobileRequest(path, options = {}) {
    const token = readAuthToken();
    if (!token) {
      window.dispatchEvent(new CustomEvent('mobile-auth-expired'));
      throw new Error('登录状态已失效，请重新登录');
    }
    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
    const requestOptions = { method: options.method || 'GET', headers, cache: 'no-store', credentials: 'include' };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      requestOptions.body = JSON.stringify(options.body);
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(requestOptions.method.toUpperCase())) {
      headers['Idempotency-Key'] = options.idempotencyKey || createIdempotencyKey();
    }

    let response;
    try {
      response = await fetch(`${window.API_BASE}/mobile${path}`, requestOptions);
    } catch (error) {
      throw new Error('网络连接失败，请检查网络后重试');
    }

    let result = null;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error(`服务响应异常（${response.status}）`);
    }
    if (!response.ok || result?.success === false) {
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent('mobile-auth-expired'));
        throw new Error('登录状态已失效，请重新登录');
      }
      const message = readErrorMessage(result?.error || result?.message, `请求失败（${response.status}）`);
      throw new Error(message);
    }
    return normalizeMobileResult(result);
  }
  window.mobileRequest = mobileRequest;

  function createIdempotencyKey() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  /** 产品目录沿用桌面端 V2 兼容接口，保证模块、套餐、硬件和价格口径完全一致。 */
  async function catalogRequest(path) {
    let response;
    try {
      response = await fetch(`${window.API_BASE}/v2${path}`, {
        headers: { Accept: 'application/json' },
        credentials: 'include',
        cache: 'no-store'
      });
    } catch (error) {
      throw new Error('产品目录连接失败，请检查网络后重试');
    }
    let result = null;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error(`产品目录响应异常（${response.status}）`);
    }
    if (!response.ok || result?.success === false) {
      throw new Error(readErrorMessage(result?.error || result?.message, `产品目录请求失败（${response.status}）`));
    }
    return result?.data;
  }

  function statusText(value) {
    return STATUS_TEXT[value] || value || '—';
  }

  function recordStatusText(item) {
    return item?.statusName || statusText(item?.status || item?.stage);
  }

  function statusClass(value) {
    if (['approved', 'active', 'confirmed', 'completed', 'won'].includes(value)) return 'status-success';
    if (['rejected', 'cancelled', 'lost'].includes(value)) return 'status-danger';
    if (['pending', 'reviewing', 'draft', 'contacted', 'registered'].includes(value)) return 'status-pending';
    return 'status-neutral';
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return text.replace('T', ' ').replace(/(\.\d+)?Z$/, '').slice(0, 16);
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).formatToParts(date).filter(part => part.type !== 'literal').map(part => [part.type, part.value])
    );
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function formatAmount(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '—';
    return `¥${amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
  }

  function recordName(item) {
    return item?.name || item?.customerName || item?.customer || item?.targetName || item?.id || '未命名记录';
  }

  function itemAmount(item, type) {
    if (type === 'registration') return undefined;
    return item?.amount ?? item?.total ?? item?.totalAmount ?? item?.estimatedAmt;
  }

  function detailRows(item, type) {
    const rowsByType = {
      registration: [
        ['编号', item.id], ['状态', recordStatusText(item)], ['客户名称', recordName(item)],
        ['统一社会信用代码', item.creditCode], ['所属行业', item.industry], ['联系人', item.contact],
        ['联系电话', item.phone], ['所在城市', item.city], ['所属区域', item.region],
        ['渠道商', item.partnerName || item.assignedPartnerName], ['审核意见', item.remark], ['提交时间', formatDateTime(item.createdAt)],
        ['需求说明', item.notes]
      ],
      opportunity: [
        ['编号', item.id], ['阶段', recordStatusText(item)], ['商机名称', recordName(item)],
        ['客户名称', item.customer || item.customerName], ['关联报备', item.regId], ['预计金额', formatAmount(item.amount)],
        ['预计终端数', item.endpoints], ['预计成交日期', formatDate(item.expectedClose)], ['所属区域', item.region],
        ['负责人', item.assignedStaffName || item.owner || item.createdByName], ['渠道商', item.partnerName || item.assignedPartnerName],
        ['创建时间', formatDateTime(item.createdAt)], ['跟进说明', item.notes]
      ],
      quote: [
        ['报价单号', item.id], ['状态', recordStatusText(item)], ['客户名称', item.customerName || item.customer],
        ['关联报备', item.regId], ['报价金额', formatAmount(item.total ?? item.amount)], ['终端数量', item.endpoints],
        ['渠道商', item.partnerName], ['转订单编号', item.convertedOrderId], ['创建时间', formatDateTime(item.createdAt)],
        ['产品', Array.isArray(item.products) ? item.products.join('、') : item.products]
      ],
      order: [
        ['订单号', item.id], ['状态', recordStatusText(item)], ['客户名称', item.customerName || item.customer],
        ['关联报价', item.quoteId], ['订单金额', formatAmount(item.total ?? item.amount)], ['渠道商', item.partnerName],
        ['下单时间', formatDateTime(item.createdAt)], ['收货地址', item.deliveryAddr || item.deliveryAddress],
        ['联系人', item.deliveryContactName || item.contacts], ['联系电话', item.deliveryContactPhone],
        ['发票抬头', item.invoiceTitle], ['订单备注', item.remark]
      ],
      partner: [
        ['渠道商编号', item.id], ['状态', recordStatusText(item)], ['渠道商名称', recordName(item)],
        ['合作级别', item.level], ['渠道层级', item.partnerLevel], ['所属区域', item.region], ['所在城市', item.city],
        ['联系人', item.contact], ['联系电话', item.phone], ['电子邮箱', item.email], ['审核意见', item.remark], ['加入日期', formatDate(item.joinDate)]
      ]
    };
    return (rowsByType[type] || []).map(([label, value]) => ({ label, value: value === 0 ? '0' : (value || '—') }));
  }

  /** 商机详情历史同时兼容服务端新字段 followups 与旧页面字段 followUps。 */
  function followUpList(item) {
    const list = item?.followups ?? item?.followUps;
    return Array.isArray(list) ? list : [];
  }

  const EmptyState = {
    props: { text: { type: String, default: '暂无数据' } },
    template: '<div class="empty-state"><span>◌</span><p>{{ text }}</p></div>'
  };

  const FormHeading = {
    props: { title: String, text: String },
    template: '<div class="form-heading"><h1>{{ title }}</h1><p>{{ text }}</p></div>'
  };

  const RecordList = {
    components: { EmptyState },
    props: { items: { type: Array, default: () => [] }, type: String, emptyText: String, hasMore: Boolean, loadingMore: Boolean },
    emits: ['open', 'load-more'],
    components: { EmptyState },
    methods: { recordName, statusText, recordStatusText, statusClass, formatDate, formatDateTime, formatAmount, itemAmount },
    template: `
      <div v-if="items.length" class="card-list">
        <button v-for="item in items" :key="item.id" class="record-card" type="button" @click="$emit('open', item)">
          <div class="record-card__top"><span class="record-card__status" :class="statusClass(item.status || item.stage)">{{ recordStatusText(item) }}</span><small>{{ item.id }}</small></div>
          <strong>{{ recordName(item) }}</strong>
          <p>{{ item.partnerName || item.contact || item.createdByName || '—' }}</p>
          <div class="record-card__bottom"><span>{{ formatDateTime(item.createdAt || item.joinDate) }}</span><b v-if="itemAmount(item, type) !== undefined">{{ formatAmount(itemAmount(item, type)) }}</b></div>
        </button>
      </div>
      <empty-state v-else :text="emptyText"></empty-state>
      <button v-if="hasMore && items.length" class="load-more" type="button" :disabled="loadingMore" @click="$emit('load-more')">{{ loadingMore ? '正在加载…' : '加载更多' }}</button>`
  };

  const DetailCard = {
    props: { item: { type: Object, required: true }, type: { type: String, required: true } },
    methods: { detailRows, followUpList, statusText, formatDateTime },
    template: `
      <article class="detail-card">
        <div class="detail-card__title"><h1>{{ item.name || item.customerName || item.customer || item.id }}</h1><span>{{ item.id }}</span></div>
        <dl class="detail-list"><div v-for="row in detailRows(item, type)" :key="row.label"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div></dl>
        <section v-if="type === 'opportunity' && followUpList(item).length" class="detail-timeline"><h2>跟进记录</h2><div v-for="followUp in followUpList(item)" :key="followUp.id || followUp.createdAt || followUp.date"><b>{{ followUp.type || followUp.method || '跟进' }}</b><p>{{ followUp.content || followUp.followup || '—' }}</p><small>{{ followUp.user || followUp.createdByName || '—' }} · {{ formatDateTime(followUp.date || followUp.createdAt) }}<template v-if="followUp.stage"> · 阶段 {{ statusText(followUp.stage) }}</template></small></div></section>
      </article>`
  };

  const ReviewList = {
    components: { EmptyState },
    props: { items: { type: Array, default: () => [] }, kind: String, emptyText: String, hasMore: Boolean, loadingMore: Boolean },
    emits: ['review', 'load-more'],
    components: { EmptyState },
    methods: { recordName, formatDate, formatDateTime },
    template: `
      <div v-if="items.length" class="card-list review-list">
        <button v-for="item in items" :key="item.id" class="record-card" type="button" @click="$emit('review', item)">
          <div class="record-card__top"><span class="record-card__status status-pending">待审核</span><small>{{ item.id }}</small></div>
          <strong>{{ recordName(item) }}</strong>
          <p>{{ item.partnerName || item.createdByName || item.region || item.type || '—' }}</p>
          <div class="record-card__bottom"><span>{{ formatDateTime(item.createdAt) }}</span><b>处理 ›</b></div>
        </button>
      </div>
      <empty-state v-else :text="emptyText"></empty-state>
      <button v-if="hasMore && items.length" class="load-more" type="button" :disabled="loadingMore" @click="$emit('load-more')">{{ loadingMore ? '正在加载…' : '加载更多' }}</button>`
  };

  createApp({
    components: { EmptyState, FormHeading, RecordList, DetailCard, ReviewList },
    setup() {
      const scope = ref(readScope());
      const ready = ref(false);
      const user = ref(null);
      const path = ref('');
      const submitting = ref(false);
      const loginError = ref('');
      const formError = ref('');
      const toast = reactive({ message: '', type: 'success' });
      let toastTimer = null;
      let singleSignOnPaused = false;
      const loginForm = reactive({ username: '', password: '' });
      const ssoState = reactive({ processing: false, message: '', attempted: false });
      const filters = reactive({ keyword: '', opportunityStage: '', registrationStatus: '' });
      const businessType = ref('registration');
      const opportunities = ref([]);
      const registrations = ref([]);
      const quotes = ref([]);
      const orders = ref([]);
      const partners = ref([]);
      const pendingApprovals = ref([]);
      const reviewRegistrations = ref([]);
      const reviewPartners = ref([]);
      const reviewAccounts = ref([]);
      const loading = reactive({ registrations: false, opportunities: false, quotes: false, orders: false, partners: false, pendingApprovals: false });
      const collectionRequestId = reactive({ registrations: 0, opportunities: 0, quotes: 0, orders: 0, partners: 0, pendingApprovals: 0 });
      const reviewLoading = reactive({ registrations: false, partners: false, pendingApprovals: false });
      const pageMeta = reactive({
        registrations: { page: 1, pageSize: 20, total: 0, hasMore: false },
        opportunities: { page: 1, pageSize: 20, total: 0, hasMore: false },
        quotes: { page: 1, pageSize: 20, total: 0, hasMore: false },
        orders: { page: 1, pageSize: 20, total: 0, hasMore: false },
        partners: { page: 1, pageSize: 20, total: 0, hasMore: false },
        pendingApprovals: { page: 1, pageSize: 20, total: 0, hasMore: false }
      });
      const reviewPageMeta = reactive({
        registrations: { page: 1, pageSize: 20, total: 0, hasMore: false },
        partners: { page: 1, pageSize: 20, total: 0, hasMore: false },
        pendingApprovals: { page: 1, pageSize: 20, total: 0, hasMore: false }
      });
      const reviewRequestId = reactive({ registrations: 0, partners: 0, pendingApprovals: 0 });
      const detailItems = reactive({ registration: null, opportunity: null, quote: null, order: null, partner: null });
      const detailLoading = reactive({ registration: false, opportunity: false, quote: false, order: false, partner: false });
      const detailError = reactive({ registration: '', opportunity: '', quote: '', order: '', partner: '' });
      const detailRequestId = reactive({ registration: 0, opportunity: 0, quote: 0, order: 0, partner: 0 });
      const reviewDialog = reactive({ visible: false, kind: '', item: null, title: '', action: 'approve', remark: '', error: '' });
      const registrationForm = reactive({ customer: '', creditCode: '', industry: '', contact: '', phone: '', city: '', notes: '' });
      const opportunityForm = reactive({ regId: '', name: '', customer: '', stage: 'contacted', amount: null, endpoints: null, expectedClose: '', notes: '' });
      const followUpTypeOptions = FOLLOW_UP_TYPE_OPTIONS;
      const followUpForm = reactive({ type: '电话', stage: 'contacted', content: '' });
      const quoteOrderForm = reactive({ deliveryContactName: '', deliveryContactPhone: '', deliveryAddress: '', invoiceTitle: '', remark: '' });
      const quoteCreateForm = reactive({ opportunityId: '', endpoints: 100, productIds: [], note: '' });
      const quoteProducts = ref([]);
      const quotePreview = ref(null);
      const quoteFormError = ref('');
      const quoteFormLoading = ref(false);
      const orderAction = reactive({ visible: false, key: '', title: '', reason: '', returnTarget: 'secondary', amount: 0, error: '' });
      const detailFormError = reactive({ followUp: '', convertOrder: '' });
      const registrationPicker = reactive({ keyword: '', items: [], selected: null, open: false, page: 1, pageSize: 10, total: 0, hasMore: false, loading: false, requestId: 0 });
      const companyPicker = reactive({ items: [], open: false, loading: false, filled: false, selectedName: '', filledCreditCode: '', filledIndustry: '', filledCity: '', requestId: 0 });
      const quickQuote = reactive({
        visible: false,
        tab: '软件模块',
        search: '',
        endpoints: 120,
        categoryId: '',
        tree: [],
        packages: [],
        hardware: [],
        selected: {},
        quantityDrafts: {},
        loading: false,
        calculating: false,
        error: '',
        result: null
      });
      let quickQuoteTimer = null;
      let quickQuoteRequestId = 0;

      const isPartnerScope = computed(() => scope.value === 'partner');
      const isAdminScope = computed(() => scope.value === 'admin');
      const isSuperAdmin = computed(() => user.value?.role === 'superadmin');
      const isPartnerUser = computed(() => PARTNER_ROLES.includes(user.value?.role));
      const isAdminUser = computed(() => ADMIN_ROLES.includes(user.value?.role));
      const roleName = computed(() => ({ staff: '渠道员工', partner_admin: '渠道管理员', admin: '区域管理员', superadmin: '超级管理员' }[user.value?.role] || '用户'));
      const stageOptions = STAGE_OPTIONS;
      const registrationStatusOptions = REGISTRATION_STATUS_OPTIONS;
      const industries = ['金融', '制造', '政府/央企', '教育', '医疗', '互联网', '零售', '其他'];
      const businessTabs = [
        { value: 'registration', label: '报备' }, { value: 'opportunity', label: '商机' },
        { value: 'quote', label: '报价' }, { value: 'order', label: '订单' }
      ];

      const navigation = computed(() => isPartnerScope.value ? [
        { path: '/partner/home', label: '工作台', icon: '⌂' }, { path: '/partner/opportunities', label: '商机', icon: '◉' },
        { path: '/partner/registrations', label: '客户', icon: '＋' }, { path: '/partner/quotes', label: '报价', icon: '¥' },
        { path: 'quick-quote', label: '快速报价', icon: '⚡', action: 'quick-quote' },
        { path: '/me', label: '我的', icon: '◌' }
      ] : [
        { path: '/admin/home', label: '工作台', icon: '⌂' }, { path: '/admin/reviews', label: '审核', icon: '✓' },
        { path: '/admin/business', label: '业务', icon: '◉' }, { path: '/admin/partners', label: '渠道', icon: '◇' },
        { path: 'quick-quote', label: '快速报价', icon: '⚡', action: 'quick-quote' },
        { path: '/me', label: '我的', icon: '◌' }
      ]);

      const page = computed(() => {
        const current = path.value;
        if (current.endsWith('/home')) return 'home';
        if (current === '/partner/notifications' || current === '/admin/notifications') return 'notifications';
        if (current === '/partner/opportunities') return 'opportunities';
        if (current === '/partner/opportunities/new') return 'opportunity-new';
        if (current.startsWith('/partner/opportunities/')) return 'opportunity-detail';
        if (current === '/partner/registrations') return 'registrations';
        if (current === '/partner/registrations/new') return 'registration-new';
        if (current.startsWith('/partner/registrations/')) return 'registration-detail';
        if (current === '/partner/quotes') return 'quotes';
        if (current === '/partner/quotes/new') return 'quote-new';
        if (current.startsWith('/partner/quotes/')) return 'quote-detail';
        if (current === '/partner/orders') return 'orders';
        if (current.startsWith('/partner/orders/')) return 'order-detail';
        if (current === '/admin/reviews') return 'reviews';
        if (current === '/admin/business') return 'business';
        if (current.startsWith('/admin/business/')) return 'business-detail';
        if (current === '/admin/partners') return 'partners';
        if (current.startsWith('/admin/partners/')) return 'partner-detail';
        if (current === '/me') return 'me';
        return 'unknown';
      });

      const pageTitle = computed(() => ({
        home: '工作台', opportunities: '商机', 'opportunity-new': '新建商机', 'opportunity-detail': '商机详情',
        registrations: '客户报备', 'registration-new': '新建报备', 'registration-detail': '报备详情',
        quotes: '报价单', 'quote-new': '新建报价', 'quote-detail': '报价详情', orders: '订单', 'order-detail': '订单详情',
        reviews: '审核中心', business: '业务查询', 'business-detail': '业务详情', partners: '渠道商', notifications: '消息提醒',
        'partner-detail': '渠道商详情', me: '我的'
      }[page.value] || '移动端'));
      const showNavigation = computed(() => ['home', 'opportunities', 'registrations', 'quotes', 'reviews', 'business', 'partners', 'notifications', 'me'].includes(page.value));
      const showBack = computed(() => !['home', 'opportunities', 'registrations', 'quotes', 'reviews', 'business', 'partners', 'me'].includes(page.value));
      const pendingRegistrations = computed(() => registrations.value.filter(item => ['pending', 'reviewing'].includes(item.status)));
      const pendingRegistrationCount = computed(() => pendingRegistrations.value.length);
      const pendingPartners = computed(() => partners.value.filter(item => item.status === 'pending'));
      const pendingAccounts = computed(() => pendingApprovals.value.filter(item => ['staff', 'partner_admin'].includes(item.type) && item.status === 'pending'));
      const reviewPendingAccounts = computed(() => reviewAccounts.value.filter(item => ['staff', 'partner_admin'].includes(item.type) && item.status === 'pending'));
      const pendingApprovalCount = computed(() => pendingPartners.value.length + pendingAccounts.value.length);
      const messageItems = ref([]);
      const messageUnreadCount = ref(0);
      const messageLoading = ref(false);
      const messageError = ref('');
      const overdueReminder = reactive({ visible: false, loading: false, total: 0, registrationCount: 0, opportunityCount: 0, items: [] });
      const messageClient = window.createMessageClient?.({ getToken: readAuthToken });
      const keyword = computed(() => filters.keyword.trim().toLowerCase());
      const matchKeyword = (item) => {
        if (!keyword.value) return true;
        return [item.id, item.name, item.customer, item.customerName, item.partnerName, item.contact, item.targetName]
          .some(value => String(value || '').toLowerCase().includes(keyword.value));
      };
      const filteredOpportunities = computed(() => opportunities.value.filter(item => matchKeyword(item) && (!filters.opportunityStage || item.stage === filters.opportunityStage)));
      const filteredRegistrations = computed(() => registrations.value.filter(item => matchKeyword(item) && (!filters.registrationStatus || item.status === filters.registrationStatus)));
      const filteredQuotes = computed(() => quotes.value.filter(matchKeyword));
      const filteredOrders = computed(() => orders.value.filter(matchKeyword));
      const filteredPartners = computed(() => partners.value.filter(matchKeyword));
      const businessItems = computed(() => ({ registration: registrations.value, opportunity: opportunities.value, quote: quotes.value, order: orders.value }[businessType.value] || []).filter(matchKeyword));
      const businessCollectionKey = computed(() => ({ registration: 'registrations', opportunity: 'opportunities', quote: 'quotes', order: 'orders' }[businessType.value]));
      const businessPageMeta = computed(() => ({ ...pageMeta[businessCollectionKey.value], loading: loading[businessCollectionKey.value] }));
      const selectedId = computed(() => decodeURIComponent(path.value.split('/').pop() || ''));
      const selectedOpportunity = computed(() => detailItems.opportunity);
      const selectedRegistration = computed(() => detailItems.registration);
      const selectedQuote = computed(() => detailItems.quote);
      const selectedOrder = computed(() => detailItems.order);
      const selectedPartner = computed(() => detailItems.partner);
      const canAddFollowUp = computed(() => Boolean(isPartnerUser.value && selectedOpportunity.value));
      const quoteOpportunityOptions = computed(() => opportunities.value.filter(item => !['lost', 'won'].includes(item.status)));
      const quickQuoteSelectedList = computed(() => Object.values(quickQuote.selected));
      const quickQuoteSelectedKeys = computed(() => new Set(Object.keys(quickQuote.selected)));
      const quickQuoteCurrentCategory = computed(() => (
        quickQuote.tree.find(category => category.id === quickQuote.categoryId) || quickQuote.tree[0] || null
      ));
      const quickQuoteModules = computed(() => {
        const term = quickQuote.search.trim().toLowerCase();
        if (term) {
          return quickQuote.tree.flatMap(category => (category.modules || []).flatMap(module => {
            const features = (module.features || []).filter(feature =>
              [feature.name, feature.productCode, module.name, category.name]
                .join(' ')
                .toLowerCase()
                .includes(term)
            );
            return features.length
              ? [{ ...module, categoryName: category.name, features }]
              : [];
          }));
        }
        const category = quickQuoteCurrentCategory.value;
        return category
          ? (category.modules || []).map(module => ({ ...module, categoryName: category.name, features: module.features || [] }))
          : [];
      });
      const quickQuotePackages = computed(() => {
        const term = quickQuote.search.trim().toLowerCase();
        if (!term) return quickQuote.packages;
        return quickQuote.packages.filter(item => [item.name, item.code, item.desc].join(' ').toLowerCase().includes(term));
      });
      const quickQuoteHardware = computed(() => {
        const term = quickQuote.search.trim().toLowerCase();
        if (!term) return quickQuote.hardware;
        return quickQuote.hardware.filter(item => [item.name, item.model, item.desc].join(' ').toLowerCase().includes(term));
      });
      const quickQuotePriceBasis = computed(() => {
        const context = quickQuote.result?.定价上下文;
        if (!context) return '选择产品和数量后展示参考价';
        return `${context.区域 || '全国默认价'} · ${context.渠道层级名称 || '无分销等级'}`;
      });
      const quickQuoteHasReference = computed(() => Boolean(quickQuote.result?.渠道价格参考));
      const selectedOrderStatus = computed(() => selectedOrder.value?.status || '');
      const availableOrderActions = computed(() => {
        const status = selectedOrderStatus.value;
        const role = user.value?.role;
        if (role === 'partner_admin' && ['pending', 'pending_primary_confirm'].includes(status)) {
          return [
            { key: 'primary_confirm', label: '一级确认', primary: true },
            { key: 'primary_reject', label: '一级驳回', danger: true }
          ];
        }
        if (role === 'admin' && status === 'primary_confirmed') {
          return [
            { key: 'region_confirm', label: '区管确认', primary: true },
            { key: 'region_return', label: '区管退回', danger: true },
            { key: 'region_price_adjust', label: '区管调价' }
          ];
        }
        if (role === 'superadmin' && status === 'pending_superadmin_confirm') {
          return [
            { key: 'superadmin_confirm', label: '超管确认', primary: true },
            { key: 'superadmin_return', label: '超管退回', danger: true }
          ];
        }
        if (isAdminUser.value && ['confirmed', 'processing'].includes(status)) {
          return [{ key: 'ship', label: '确认发货', primary: true }, { key: 'cancel', label: '取消订单', danger: true }];
        }
        if (isAdminUser.value && status === 'shipped') {
          return [{ key: 'complete', label: '完成订单', primary: true }];
        }
        return [];
      });
      const canConvertSelectedQuote = computed(() => Boolean(
        isPartnerUser.value &&
        selectedQuote.value &&
        selectedQuote.value.status === 'confirmed' &&
        !selectedQuote.value.convertedOrderId
      ));
      const selectedQuoteConvertedText = computed(() => {
        if (!selectedQuote.value) return '';
        if (selectedQuote.value.status === 'converted' || selectedQuote.value.convertedOrderId) {
          return selectedQuote.value.convertedOrderId
            ? `该报价已转为订单：${selectedQuote.value.convertedOrderId}`
            : '该报价已转为订单，不能重复转单。';
        }
        return '';
      });
      const businessDetailType = computed(() => path.value.split('/')[3] || 'registration');
      const selectedBusinessItem = computed(() => detailItems[businessDetailType.value] || null);
      const reviewDialogRows = computed(() => {
        if (!reviewDialog.item) return [];
        const type = reviewDialog.kind === 'registration' ? 'registration' : reviewDialog.kind === 'partner' ? 'partner' : 'account';
        if (type === 'account') return [
          { label: '申请编号', value: reviewDialog.item.id || '—' }, { label: '账号类型', value: reviewDialog.item.type || '—' },
          { label: '申请对象', value: reviewDialog.item.targetName || reviewDialog.item.targetId || '—' }, { label: '所属区域', value: reviewDialog.item.region || '—' },
          { label: '申请时间', value: formatDateTime(reviewDialog.item.createdAt) }
        ];
        return detailRows(reviewDialog.item, type).slice(0, 10);
      });

      function flash(message, type = 'success') {
        toast.message = readErrorMessage(message, type === 'error' ? '操作失败，请稍后重试。' : '操作成功');
        toast.type = type;
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => { toast.message = ''; }, 2600);
      }

      function defaultHome() {
        return isPartnerScope.value ? '/partner/home' : '/admin/home';
      }

      function redirectRouteKey() {
        return `${APP_PREFIX}mobile_redirect_route`;
      }

      function normalizeHash() {
        return (window.location.hash || '').replace(/^#/, '').split('?')[0] || '';
      }

      function isSingleSignOnPath(nextPath) {
        return nextPath === SINGLE_SIGN_ON_PATH;
      }

      function isLoginPath(nextPath) {
        return nextPath === '/login';
      }

      function shouldStartSingleSignOn(nextPath) {
        return !singleSignOnPaused && (isLoginPath(nextPath) || isSingleSignOnPath(nextPath));
      }

      function buildCleanSearch() {
        const params = new URLSearchParams(window.location.search);
        SINGLE_SIGN_ON_TOKEN_KEYS.forEach(key => params.delete(key));
        const query = params.toString();
        return query ? `?${query}` : '';
      }

      function isAllowedPath(nextPath) {
        if (nextPath === '/me') return true;
        if (isPartnerUser.value) return nextPath.startsWith('/partner/');
        if (isAdminUser.value) return nextPath.startsWith('/admin/');
        return false;
      }

      function invalidateAsyncViews() {
        Object.keys(collectionRequestId).forEach(key => {
          collectionRequestId[key] += 1;
          loading[key] = false;
        });
        Object.keys(detailRequestId).forEach(key => {
          detailRequestId[key] += 1;
          detailLoading[key] = false;
        });
        registrationPicker.requestId += 1;
        registrationPicker.loading = false;
      }

      function syncRoute() {
        const nextPath = normalizeHash();
        const previousPage = page.value;
        if (path.value && path.value !== nextPath) invalidateAsyncViews();
        path.value = nextPath;
        if (!scope.value) return;
        if (shouldStartSingleSignOn(path.value)) {
          if (user.value) {
            clearMobileSession();
            user.value = null;
          }
          startSingleSignOn();
          return;
        }
        if (!user.value) {
          if (path.value !== '/login') {
            sessionStorage.setItem(redirectRouteKey(), path.value);
            go('/login', true);
          }
          return;
        }
        if (path.value === '/login' || !isAllowedPath(path.value)) {
          go(defaultHome(), true);
          return;
        }
        if (page.value === 'registration-new') restoreDraft('registration');
        if (page.value === 'opportunity-new') restoreDraft('opportunity');
        if (previousPage === page.value && detailRouteInfo()) loadDetail();
      }

      function go(nextPath, replace = false) {
        if (!nextPath) return;
        const nextHash = `#${nextPath}`;
        if (replace) {
          history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
          syncRoute();
          return;
        }
        if (window.location.hash === nextHash) {
          syncRoute();
        } else {
          window.location.hash = nextPath;
        }
      }

      function chooseScope(nextScope) {
        window.location.href = `mobile.html?scope=${nextScope}#/login`;
      }

      function backToScope() {
        window.location.href = 'mobile.html';
      }

      function goBack() {
        const backMap = {
          'opportunity-new': '/partner/opportunities', 'opportunity-detail': '/partner/opportunities',
          'registration-new': '/partner/registrations', 'registration-detail': '/partner/registrations',
          'quote-new': '/partner/quotes', 'quote-detail': '/partner/quotes', 'order-detail': '/partner/orders',
          'business-detail': '/admin/business', 'partner-detail': '/admin/partners'
        };
        go(backMap[page.value] || defaultHome());
      }

      function activateNavigation(item) {
        if (item?.action === 'quick-quote') {
          void openQuickQuote();
          return;
        }
        go(item?.path);
      }

      function isNavActive(item) {
        if (item?.action === 'quick-quote') return false;
        if (item.path.endsWith('/home')) return page.value === 'home';
        if (item.path === '/partner/opportunities') return page.value.startsWith('opportunity');
        if (item.path === '/partner/registrations') return page.value.startsWith('registration');
        if (item.path === '/partner/quotes') return page.value.startsWith('quote');
        if (item.path === '/admin/business') return page.value === 'business' || page.value === 'business-detail';
        if (item.path === '/admin/partners') return page.value === 'partners' || page.value === 'partner-detail';
        return path.value === item.path;
      }

      async function loadMessages() {
        if (!messageClient || !user.value) return;
        messageLoading.value = true;
        messageError.value = '';
        try {
          const [list, unread] = await Promise.all([messageClient.list({ limit: 20 }), messageClient.unreadCount()]);
          messageItems.value = list.items;
          messageUnreadCount.value = unread;
        } catch (error) {
          messageItems.value = [];
          messageUnreadCount.value = 0;
          messageError.value = error.message || '消息服务暂时不可用，请稍后重试。';
        } finally {
          messageLoading.value = false;
        }
      }

      async function checkOverdueReminder() {
        if (!user.value || !messageClient?.overdueInactivity || overdueReminder.loading) return;
        const storageKey = overdueLoginPromptedKey(scope.value);
        try {
          if (localStorage.getItem(storageKey) === '1') return;
        } catch (error) {
          // 本地存储不可用时继续尝试提醒。
        }
        overdueReminder.loading = true;
        try {
          const result = await messageClient.overdueInactivity(20);
          const total = Math.max(0, Number(result?.total) || 0);
          try {
            localStorage.setItem(storageKey, '1');
          } catch (error) {
            // 标记写入失败不影响本次提醒展示。
          }
          if (!total) return;
          Object.assign(overdueReminder, {
            visible: true,
            total,
            registrationCount: Math.max(0, Number(result?.registrationCount) || 0),
            opportunityCount: Math.max(0, Number(result?.opportunityCount) || 0),
            items: Array.isArray(result?.items) ? result.items : []
          });
        } catch (error) {
          // 登录提醒失败不阻塞移动端登录；不写标记，下次登录继续尝试。
        } finally {
          overdueReminder.loading = false;
        }
      }

      function closeOverdueReminder() {
        overdueReminder.visible = false;
      }

      function openOverdueReminderItem(item) {
        const id = item?.aggregateId ? encodeURIComponent(item.aggregateId) : '';
        if (!id) return;
        const type = item?.aggregateType === 'opportunity' ? 'opportunity' : 'registration';
        const target = isPartnerScope.value
          ? (type === 'opportunity' ? `/partner/opportunities/${id}` : `/partner/registrations/${id}`)
          : `/admin/business/${type}/${id}`;
        closeOverdueReminder();
        go(target);
      }

      async function markAllMessagesRead() {
        try {
          await messageClient?.markAllRead();
          messageItems.value.forEach(item => { item.statusCode = 'read'; });
          messageUnreadCount.value = 0;
        } catch (error) {
          messageError.value = error.message || '标记已读失败，请稍后重试。';
        }
      }

      async function openMessage(item) {
        try {
          if (item.statusCode === 'unread') await messageClient?.markRead(item.id);
          item.statusCode = 'read';
          messageUnreadCount.value = Math.max(0, messageUnreadCount.value - 1);
          const target = window.resolveMessageTarget?.(item, {
            scope: isPartnerScope.value ? 'partner' : 'admin',
            device: 'mobile'
          });
          if (!target) throw new Error('该记录不存在、已失效或当前账号无权访问。');
          go(target);
        } catch (error) {
          messageError.value = error.message || '该记录不存在、已失效或当前账号无权访问。';
        }
      }

      const collectionEndpoints = {
        registrations: '/registrations', opportunities: '/opportunities', quotes: '/quotes', orders: '/orders',
        partners: '/partners', pendingApprovals: '/pending-approvals'
      };

      function activeCollectionKey() {
        if (page.value === 'opportunities') return 'opportunities';
        if (page.value === 'registrations' || page.value === 'reviews') return 'registrations';
        if (page.value === 'quotes') return 'quotes';
        if (page.value === 'orders') return 'orders';
        if (page.value === 'business') return businessCollectionKey.value;
        if (page.value === 'partners') return 'partners';
        return '';
      }

      function collectionQuery(key, append) {
        const meta = pageMeta[key];
        const query = new URLSearchParams({ page: String(append ? meta.page + 1 : 1), pageSize: String(meta.pageSize) });
        if (page.value === 'reviews' && key === 'registrations') query.set('status', 'pending');
        if (page.value === 'reviews' && key === 'partners') query.set('status', 'pending');
        if (activeCollectionKey() === key) {
          if (filters.keyword.trim()) query.set('keyword', filters.keyword.trim());
          if (key === 'registrations' && filters.registrationStatus && page.value !== 'reviews') query.set('status', filters.registrationStatus);
          if (key === 'opportunities' && filters.opportunityStage) query.set('status', filters.opportunityStage);
        }
        return query.toString();
      }

      async function fetchCollection(key, endpoint = collectionEndpoints[key], append = false) {
        const requestId = ++collectionRequestId[key];
        loading[key] = true;
        try {
          const query = collectionQuery(key, append);
          const result = await mobileRequest(`${endpoint}?${query}`);
          if (requestId !== collectionRequestId[key]) return;
          const data = Array.isArray(result.data) ? result.data : [];
          const nextData = append ? (value => value.concat(data)) : (() => data);
          if (key === 'registrations') registrations.value = nextData(registrations.value);
          if (key === 'opportunities') opportunities.value = nextData(opportunities.value);
          if (key === 'quotes') quotes.value = nextData(quotes.value);
          if (key === 'orders') orders.value = nextData(orders.value);
          if (key === 'partners') partners.value = nextData(partners.value);
          if (key === 'pendingApprovals') pendingApprovals.value = nextData(pendingApprovals.value);
          Object.assign(pageMeta[key], {
            page: Number(result.page) || (append ? pageMeta[key].page + 1 : 1),
            pageSize: Number(result.pageSize) || pageMeta[key].pageSize,
            total: Number(result.total) || 0,
            hasMore: Boolean(result.hasMore)
          });
        } finally {
          if (requestId === collectionRequestId[key]) loading[key] = false;
        }
      }

      function detailRouteInfo() {
        if (page.value === 'registration-detail') return { type: 'registration', endpoint: '/registrations' };
        if (page.value === 'opportunity-detail') return { type: 'opportunity', endpoint: '/opportunities' };
        if (page.value === 'quote-detail') return { type: 'quote', endpoint: '/quotes' };
        if (page.value === 'order-detail') return { type: 'order', endpoint: '/orders' };
        if (page.value === 'partner-detail') return { type: 'partner', endpoint: '/partners' };
        if (page.value === 'business-detail') {
          const routeInfo = {
            registration: { type: 'registration', endpoint: '/registrations' },
            opportunity: { type: 'opportunity', endpoint: '/opportunities' },
            quote: { type: 'quote', endpoint: '/quotes' },
            order: { type: 'order', endpoint: '/orders' }
          };
          return routeInfo[businessDetailType.value] || null;
        }
        return null;
      }

      async function loadDetail() {
        const routeInfo = detailRouteInfo();
        const id = selectedId.value;
        if (!routeInfo || !id || !user.value) return;
        const { type, endpoint } = routeInfo;
        const requestId = ++detailRequestId[type];
        detailLoading[type] = true;
        detailError[type] = '';
        detailItems[type] = null;
        try {
          const result = await mobileRequest(`${endpoint}/${encodeURIComponent(id)}`);
          if (requestId !== detailRequestId[type]) return;
          detailItems[type] = result.data || null;
          if (type === 'opportunity') {
            Object.assign(followUpForm, { type: '电话', stage: detailItems[type]?.stage || 'contacted', content: '' });
            detailFormError.followUp = '';
          }
          if (type === 'quote') {
            Object.assign(quoteOrderForm, { deliveryContactName: '', deliveryContactPhone: '', deliveryAddress: '', invoiceTitle: '', remark: '' });
            detailFormError.convertOrder = '';
          }
          if (type === 'order') {
            orderAction.visible = false;
            orderAction.error = '';
          }
        } catch (error) {
          if (requestId !== detailRequestId[type]) return;
          detailError[type] = error.message || '详情加载失败';
        } finally {
          if (requestId === detailRequestId[type]) detailLoading[type] = false;
        }
      }

      function detailMessage(type) {
        if (detailLoading[type]) return '正在加载详情…';
        return detailError[type] || '记录不存在或无访问权限';
      }

      async function loadApprovedRegistrations(append = false) {
        const keyword = registrationPicker.keyword.trim();
        if (!append && keyword.length < 2) {
          Object.assign(registrationPicker, { items: [], open: false, page: 1, total: 0, hasMore: false, loading: false });
          return;
        }
        const requestId = ++registrationPicker.requestId;
        const query = new URLSearchParams({
          status: 'approved',
          page: String(append ? registrationPicker.page + 1 : 1),
          pageSize: String(registrationPicker.pageSize)
        });
        query.set('keyword', keyword);
        registrationPicker.loading = true;
        try {
          const result = await mobileRequest(`/registrations?${query}`);
          if (requestId !== registrationPicker.requestId) return;
          const data = Array.isArray(result.data) ? result.data : [];
          registrationPicker.items = append ? registrationPicker.items.concat(data) : data;
          registrationPicker.page = Number(result.page) || (append ? registrationPicker.page + 1 : 1);
          registrationPicker.pageSize = Number(result.pageSize) || registrationPicker.pageSize;
          registrationPicker.total = Number(result.total) || 0;
          registrationPicker.hasMore = Boolean(result.hasMore);
          registrationPicker.selected = registrationPicker.items.find(item => item.id === opportunityForm.regId) || registrationPicker.selected;
          registrationPicker.open = true;
        } catch (error) {
          if (requestId === registrationPicker.requestId) formError.value = error.message || '已审批报备加载失败';
        } finally {
          if (requestId === registrationPicker.requestId) registrationPicker.loading = false;
        }
      }

      async function loadMoreApprovedRegistrations() {
        if (!registrationPicker.hasMore || registrationPicker.loading) return;
        await loadApprovedRegistrations(true);
      }

      function openOpportunityRegistrationPicker() {
        if (registrationPicker.keyword.trim().length >= 2 && !registrationPicker.selected) loadApprovedRegistrations();
      }

      function hideOpportunityRegistrationPicker() {
        window.setTimeout(() => { registrationPicker.open = false; }, 160);
      }

      async function selectOpportunityRegistration(registration) {
        if (!registration?.id) return;
        registrationPicker.selected = registration;
        registrationPicker.keyword = recordName(registration);
        registrationPicker.open = false;
        opportunityForm.regId = registration.id;
        await fillOpportunityFromRegistration();
      }

      async function loadMore(key) {
        if (!key || !pageMeta[key]?.hasMore || loading[key]) return;
        try {
          await fetchCollection(key, collectionEndpoints[key], true);
        } catch (error) {
          flash(error.message || '加载更多失败，请稍后重试', 'error');
        }
      }

      async function fetchReviewCollection(key, append = false) {
        const meta = reviewPageMeta[key];
        const requestId = ++reviewRequestId[key];
        const query = new URLSearchParams({ page: String(append ? meta.page + 1 : 1), pageSize: String(meta.pageSize) });
        if (key === 'registrations' || key === 'partners') query.set('status', 'pending');
        const endpoint = collectionEndpoints[key];
        reviewLoading[key] = true;
        try {
          const result = await mobileRequest(`${endpoint}?${query}`);
          if (requestId !== reviewRequestId[key]) return;
          const data = Array.isArray(result.data) ? result.data : [];
          if (key === 'registrations') reviewRegistrations.value = append ? reviewRegistrations.value.concat(data) : data;
          if (key === 'partners') reviewPartners.value = append ? reviewPartners.value.concat(data) : data;
          if (key === 'pendingApprovals') reviewAccounts.value = append ? reviewAccounts.value.concat(data) : data;
          Object.assign(meta, {
            page: Number(result.page) || (append ? meta.page + 1 : 1),
            pageSize: Number(result.pageSize) || meta.pageSize,
            total: Number(result.total) || 0,
            hasMore: Boolean(result.hasMore)
          });
        } finally {
          if (requestId === reviewRequestId[key]) reviewLoading[key] = false;
        }
      }

      async function loadMoreReview(key) {
        if (!key || !reviewPageMeta[key]?.hasMore || reviewLoading[key]) return;
        try {
          await fetchReviewCollection(key, true);
        } catch (error) {
          flash(error.message || '加载更多失败，请稍后重试', 'error');
        }
      }

      async function reloadActiveCollection() {
        const key = activeCollectionKey();
        if (!key) return;
        try {
          await fetchCollection(key);
        } catch (error) {
          flash(error.message || '筛选加载失败，请稍后重试', 'error');
        }
      }

      function normalizeQuoteProduct(item) {
        return {
          id: item?.id || item?.uuid || '',
          name: item?.name || item?.['名称'] || item?.['标题'] || '未命名产品',
          type: item?.type || item?.['类型'] || '',
          desc: item?.description || item?.desc || item?.['说明'] || ''
        };
      }

      /** 移动端新建报价只加载可报价的产品目录，不展示内部成本、渠道等级价或价格规则。 */
      async function loadQuoteFormData() {
        if (quoteFormLoading.value) return;
        quoteFormLoading.value = true;
        quoteFormError.value = '';
        try {
          const [opportunityResult, productResult] = await Promise.all([
            mobileRequest('/opportunities?page=1&pageSize=200'),
            mobileRequest('/products?page=1&pageSize=500')
          ]);
          opportunities.value = Array.isArray(opportunityResult.data) ? opportunityResult.data : [];
          quoteProducts.value = (Array.isArray(productResult.data) ? productResult.data : [])
            .map(normalizeQuoteProduct)
            .filter(product => product.id && !String(product.type).includes('硬件'));
          const validProductIds = new Set(quoteProducts.value.map(product => product.id));
          quoteCreateForm.productIds = quoteCreateForm.productIds.filter(id => validProductIds.has(id));
          const availableOpportunities = quoteOpportunityOptions.value;
          if (!quoteCreateForm.opportunityId && availableOpportunities.length) {
            quoteCreateForm.opportunityId = availableOpportunities[0].id;
            const endpoints = Number(availableOpportunities[0].endpoints);
            if (Number.isInteger(endpoints) && endpoints > 0) quoteCreateForm.endpoints = endpoints;
          }
        } catch (error) {
          quoteFormError.value = error.message || '报价数据加载失败，请稍后重试';
        } finally {
          quoteFormLoading.value = false;
        }
      }

      function quickQuoteReadInteger(value, fallback = 1) {
        const number = Number(value);
        return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
      }

      function quickQuoteKey(type, id) {
        return `${type}:${id}`;
      }

      function quickQuoteEndpointPriced(unit) {
        return /端点|终端|点/.test(String(unit || ''));
      }

      async function loadQuickQuoteCatalog() {
        if (quickQuote.loading || (quickQuote.tree.length || quickQuote.packages.length || quickQuote.hardware.length)) return;
        quickQuote.loading = true;
        quickQuote.error = '';
        try {
          const [treeResult, packageResult, hardwareResult] = await Promise.allSettled([
            catalogRequest('/product-tree'),
            catalogRequest('/packages'),
            catalogRequest('/hardware')
          ]);
          if (treeResult.status === 'fulfilled') quickQuote.tree = Array.isArray(treeResult.value) ? treeResult.value : [];
          if (packageResult.status === 'fulfilled') quickQuote.packages = Array.isArray(packageResult.value) ? packageResult.value : [];
          if (hardwareResult.status === 'fulfilled') quickQuote.hardware = Array.isArray(hardwareResult.value) ? hardwareResult.value : [];
          if ([treeResult, packageResult, hardwareResult].every(result => result.status === 'rejected')) {
            quickQuote.error = '产品目录加载失败，请稍后重试';
          }
          quickQuote.categoryId = quickQuote.categoryId || quickQuote.tree[0]?.id || '';
        } catch (error) {
          quickQuote.error = error.message || '产品目录加载失败，请稍后重试';
        } finally {
          quickQuote.loading = false;
        }
      }

      async function openQuickQuote() {
        quickQuote.visible = true;
        await loadQuickQuoteCatalog();
      }

      function closeQuickQuote() {
        quickQuote.visible = false;
        window.clearTimeout(quickQuoteTimer);
        Object.values(quickQuote.selected).forEach(item => {
          if (quickQuote.quantityDrafts[item.key] !== undefined) normalizeQuickQuoteQuantity(item);
        });
      }

      function toggleQuickQuoteFeature(feature) {
        if (!feature?.id) return;
        const key = quickQuoteKey('软件', feature.id);
        if (quickQuote.selected[key]) {
          delete quickQuote.selected[key];
          delete quickQuote.quantityDrafts[key];
          return;
        }
        delete quickQuote.quantityDrafts[key];
        quickQuote.selected[key] = {
          key,
          id: feature.id,
          name: feature.name || '未命名功能',
          type: '软件',
          unit: feature.unit || '套',
          endpointPriced: quickQuoteEndpointPriced(feature.unit),
          quantity: null
        };
      }

      function toggleQuickQuotePackage(item) {
        if (!item?.id) return;
        const key = quickQuoteKey('套餐', item.id);
        if (quickQuote.selected[key]) {
          delete quickQuote.selected[key];
          delete quickQuote.quantityDrafts[key];
          return;
        }
        delete quickQuote.quantityDrafts[key];
        quickQuote.selected[key] = {
          key,
          id: item.id,
          name: item.name || '未命名套餐',
          type: '套餐',
          unit: '套',
          endpointPriced: false,
          quantity: null
        };
      }

      function toggleQuickQuoteHardware(item) {
        if (!item?.id) return;
        const key = quickQuoteKey('硬件', item.id);
        if (quickQuote.selected[key]) {
          delete quickQuote.selected[key];
          delete quickQuote.quantityDrafts[key];
          return;
        }
        delete quickQuote.quantityDrafts[key];
        quickQuote.selected[key] = {
          key,
          id: item.id,
          name: item.name || item.model || '未命名硬件',
          type: '硬件',
          unit: item.unit || '台',
          endpointPriced: false,
          quantity: 1
        };
      }

      function quickQuoteFeatureSelected(feature) {
        return quickQuoteSelectedKeys.value.has(quickQuoteKey('软件', feature?.id));
      }

      function quickQuotePackageSelected(item) {
        return quickQuoteSelectedKeys.value.has(quickQuoteKey('套餐', item?.id));
      }

      function quickQuoteHardwareSelected(item) {
        return quickQuoteSelectedKeys.value.has(quickQuoteKey('硬件', item?.id));
      }

      function quickQuoteModuleSelectedCount(module) {
        return (module?.features || []).filter(quickQuoteFeatureSelected).length;
      }

      function toggleQuickQuoteModule(module) {
        const features = module?.features || [];
        const allSelected = features.length > 0 && quickQuoteModuleSelectedCount(module) === features.length;
        features.forEach(feature => {
          const selected = quickQuoteFeatureSelected(feature);
          if (allSelected && selected) toggleQuickQuoteFeature(feature);
          else if (!allSelected && !selected) toggleQuickQuoteFeature(feature);
        });
      }

      function quickQuoteQuantityValue(item) {
        const draft = quickQuote.quantityDrafts[item.key];
        if (draft !== undefined) return draft;
        return item.quantity ?? (item.endpointPriced ? quickQuote.endpoints : 1);
      }

      function updateQuickQuoteQuantity(item, event) {
        const raw = String(event.target.value ?? '');
        quickQuote.quantityDrafts[item.key] = raw;
        if (!raw.trim()) {
          item.quantity = null;
          return;
        }
        const value = Number(raw);
        if (!Number.isFinite(value) || value <= 0) {
          item.quantity = null;
          return;
        }
        item.quantity = Math.floor(value);
        quickQuote.quantityDrafts[item.key] = String(item.quantity);
      }

      function normalizeQuickQuoteQuantity(item) {
        delete quickQuote.quantityDrafts[item.key];
        if (item.quantity === null && !item.endpointPriced) item.quantity = 1;
      }

      function removeQuickQuoteItem(item) {
        if (!item?.key) return;
        delete quickQuote.selected[item.key];
        delete quickQuote.quantityDrafts[item.key];
      }

      function clearQuickQuoteSelection() {
        Object.keys(quickQuote.selected).forEach(key => { delete quickQuote.selected[key]; });
        Object.keys(quickQuote.quantityDrafts).forEach(key => { delete quickQuote.quantityDrafts[key]; });
        quickQuote.result = null;
        quickQuote.error = '';
      }

      function quickQuotePayload() {
        const selected = quickQuoteSelectedList.value;
        const packageMap = new Map(quickQuote.packages.map(item => [item.id, item]));
        const selectedPackages = selected
          .filter(item => item.type === '套餐')
          .map(item => packageMap.get(item.id))
          .filter(Boolean);
        const zeroPricePackages = selectedPackages.filter(item => !Number(item.priceFixed));
        const fixedPricePackageIds = selectedPackages
          .filter(item => Number(item.priceFixed) > 0)
          .map(item => item.id);
        const packageFeatureIds = zeroPricePackages.flatMap(item => item.featureIds || []);
        const productIds = [...new Set([
          ...selected.filter(item => item.type === '软件').map(item => item.id),
          ...fixedPricePackageIds,
          ...packageFeatureIds
        ])];
        const hardwareQuantities = new Map(
          selected
            .filter(item => item.type === '硬件')
            .map(item => [item.id, quickQuoteReadInteger(item.quantity, 1)])
        );
        zeroPricePackages.forEach(item => {
          (item.hardwareIds || []).forEach(hardwareId => {
            if (!hardwareQuantities.has(hardwareId)) hardwareQuantities.set(hardwareId, 1);
          });
        });
        const itemQuantities = Object.fromEntries(
          selected
            .filter(item => item.type === '软件' && item.quantity !== null)
            .map(item => [item.id, quickQuoteReadInteger(item.quantity, 1)])
        );
        return {
          endpoints: quickQuoteReadInteger(quickQuote.endpoints, 1),
          productIds,
          hardwareItems: [...hardwareQuantities].map(([productId, quantity]) => ({ productId, quantity })),
          itemQuantities
        };
      }

      async function calculateQuickQuote() {
        if (!quickQuoteSelectedList.value.length) {
          quickQuote.result = null;
          quickQuote.error = '';
          quickQuote.calculating = false;
          return;
        }
        const requestId = ++quickQuoteRequestId;
        quickQuote.calculating = true;
        quickQuote.error = '';
        try {
          const response = await mobileRequest('/quotes/quick-preview', {
            method: 'POST',
            body: quickQuotePayload()
          });
          if (requestId !== quickQuoteRequestId) return;
          quickQuote.result = response?.data || null;
        } catch (error) {
          if (requestId !== quickQuoteRequestId) return;
          quickQuote.result = null;
          quickQuote.error = error.message || '快速报价试算失败，请稍后重试';
        } finally {
          if (requestId === quickQuoteRequestId) quickQuote.calculating = false;
        }
      }

      function scheduleQuickQuotePreview() {
        if (!quickQuote.visible) return;
        window.clearTimeout(quickQuoteTimer);
        quickQuoteTimer = window.setTimeout(() => { void calculateQuickQuote(); }, 300);
      }

      function toggleQuoteProduct(productId) {
        const current = quoteCreateForm.productIds;
        quoteCreateForm.productIds = current.includes(productId)
          ? current.filter(id => id !== productId)
          : [...current, productId];
        quotePreview.value = null;
      }

      function quoteRequestPayload() {
        const opportunityId = String(quoteCreateForm.opportunityId || '').trim();
        const endpoints = Number(quoteCreateForm.endpoints);
        if (!opportunityId) throw new Error('请选择关联商机');
        if (!Number.isInteger(endpoints) || endpoints < 1 || endpoints > 100000000) {
          throw new Error('端点数量必须是 1 至 100000000 之间的整数');
        }
        if (!quoteCreateForm.productIds.length) throw new Error('请至少选择一个产品模块');
        return {
          opportunityId,
          endpoints,
          productIds: [...quoteCreateForm.productIds],
          quoteMode: '自定义报价',
          notes: quoteCreateForm.note.trim()
        };
      }

      async function previewNewQuote() {
        quoteFormError.value = '';
        try {
          const payload = quoteRequestPayload();
          submitting.value = true;
          quotePreview.value = await mobileRequest('/quotes/workload-preview', { method: 'POST', body: payload });
        } catch (error) {
          quoteFormError.value = error.message || '报价试算失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      async function submitNewQuote() {
        quoteFormError.value = '';
        try {
          const payload = quoteRequestPayload();
          submitting.value = true;
          const result = await mobileRequest('/quotes', { method: 'POST', body: payload });
          const quoteId = result.data?.id;
          Object.assign(quoteCreateForm, { opportunityId: '', endpoints: 100, productIds: [], note: '' });
          quotePreview.value = null;
          await fetchCollection('quotes', '/quotes');
          flash('报价单已创建');
          if (quoteId) go(`/partner/quotes/${encodeURIComponent(quoteId)}`);
        } catch (error) {
          quoteFormError.value = error.message || '报价单创建失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      function openOrderAction(action) {
        Object.assign(orderAction, {
          visible: true,
          key: action.key,
          title: action.label,
          reason: '',
          returnTarget: action.key === 'superadmin_return' ? 'region' : 'secondary',
          amount: Number(selectedOrder.value?.total ?? selectedOrder.value?.amount ?? 0),
          error: ''
        });
      }

      function closeOrderAction() {
        Object.assign(orderAction, { visible: false, key: '', title: '', reason: '', returnTarget: 'secondary', amount: 0, error: '' });
      }

      async function submitOrderAction() {
        if (!selectedOrder.value?.id || !orderAction.key || submitting.value) return;
        orderAction.error = '';
        const requiresReason = ['primary_reject', 'region_return', 'region_price_adjust', 'superadmin_return', 'cancel'].includes(orderAction.key);
        if (requiresReason && !orderAction.reason.trim()) {
          orderAction.error = '请填写业务原因';
          return;
        }
        if (orderAction.reason.length > 500) {
          orderAction.error = '业务原因不能超过 500 个字符';
          return;
        }
        if (orderAction.key === 'region_price_adjust' && !(Number(orderAction.amount) > 0)) {
          orderAction.error = '调价金额必须大于 0';
          return;
        }
        const actionPayload = {
          primary_confirm: { status: 'confirmed', action: 'primary_confirm' },
          primary_reject: { status: 'returned_to_secondary', action: 'primary_return', returnTarget: 'secondary' },
          region_confirm: { status: 'pending_superadmin_confirm', action: 'region_confirm' },
          region_return: { status: `returned_to_${orderAction.returnTarget}`, action: 'return', returnTarget: orderAction.returnTarget },
          region_price_adjust: { status: 'pending_superadmin_confirm', action: 'price_adjust', amount: Number(orderAction.amount), total: Number(orderAction.amount) },
          superadmin_confirm: { status: 'confirmed', action: 'superadmin_confirm' },
          superadmin_return: { status: `returned_to_${orderAction.returnTarget}`, action: 'return', returnTarget: orderAction.returnTarget },
          ship: { status: 'shipped', action: 'fulfillment' },
          complete: { status: 'completed', action: 'fulfillment' },
          cancel: { status: 'cancelled', action: 'cancel' }
        }[orderAction.key];
        if (!actionPayload) {
          orderAction.error = '当前订单动作不受支持，请刷新后重试';
          return;
        }
        submitting.value = true;
        try {
          await mobileRequest(`/orders/${encodeURIComponent(selectedOrder.value.id)}/status`, {
            method: 'PUT',
            body: { ...actionPayload, reason: orderAction.reason.trim() }
          });
          closeOrderAction();
          await Promise.all([loadDetail(), fetchCollection('orders', '/orders')]);
          flash('订单动作已提交，审批状态已刷新');
        } catch (error) {
          orderAction.error = error.message || '订单动作提交失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      async function reloadForRoute() {
        if (!user.value) return;
        if (page.value === 'notifications') {
          await loadMessages();
          return;
        }
        if (detailRouteInfo()) {
          await loadDetail();
          return;
        }
        if (page.value === 'opportunity-new') {
          await loadApprovedRegistrations();
          return;
        }
        if (page.value === 'quote-new') {
          await loadQuoteFormData();
          return;
        }
        if (page.value === 'home') {
          await Promise.all([loadPageData(), loadMessages()]);
          return;
        }
        if (page.value !== 'reviews') {
          await reloadActiveCollection();
          return;
        }
        const tasks = [fetchReviewCollection('registrations')];
        if (isSuperAdmin.value) tasks.push(fetchReviewCollection('partners'), fetchReviewCollection('pendingApprovals'));
        const results = await Promise.allSettled(tasks);
        const failure = results.find(result => result.status === 'rejected');
        if (failure) flash(failure.reason?.message || '待审核数据加载失败，请稍后重试', 'error');
      }

      async function loadPageData() {
        if (!user.value) return;
        if (detailRouteInfo()) {
          await loadDetail();
          return;
        }
        if (page.value === 'reviews') {
          await reloadForRoute();
          return;
        }
        const tasks = [
          fetchCollection('registrations'), fetchCollection('opportunities'), fetchCollection('quotes'), fetchCollection('orders')
        ];
        if (isAdminUser.value) tasks.push(fetchCollection('partners'));
        if (isSuperAdmin.value) tasks.push(fetchCollection('pendingApprovals'));
        const results = await Promise.allSettled(tasks);
        const failure = results.find(result => result.status === 'rejected');
        if (failure) {
          const message = failure.reason?.message || '业务数据加载失败';
          flash(message, 'error');
          if (/登录状态|无权|未登录|令牌/.test(message)) logout(false);
        }
      }

      function persistMobileSession(loginResult, nextUser) {
        localStorage.setItem(mobileSessionKey('auth_token'), loginResult.token);
        localStorage.setItem(mobileSessionKey('user_info'), JSON.stringify(nextUser));
        localStorage.setItem(mobileSessionKey('api_user'), JSON.stringify({ user: nextUser, token: loginResult.token }));
      }

      function scopeByRole(role) {
        if (PARTNER_ROLES.includes(role)) return 'partner';
        if (ADMIN_ROLES.includes(role)) return 'admin';
        return '';
      }

      function homeByScope(nextScope) {
        return nextScope === 'partner' ? '/partner/home' : '/admin/home';
      }

      function persistMobileSessionForScope(loginResult, nextUser, nextScope) {
        const prefix = nextScope === 'partner' ? 'partner_' : 'admin_';
        const storageKey = key => `${prefix}mobile_${key}`;
        localStorage.setItem(storageKey('auth_token'), loginResult.token);
        localStorage.setItem(storageKey('user_info'), JSON.stringify(nextUser));
        localStorage.setItem(storageKey('api_user'), JSON.stringify({ user: nextUser, token: loginResult.token }));
      }

      function redirectToMatchedScope(loginResult, nextUser) {
        const nextScope = scopeByRole(nextUser.role);
        if (!nextScope || nextScope === scope.value) return false;
        clearMobileSession();
        persistMobileSessionForScope(loginResult, nextUser, nextScope);
        window.location.assign(`mobile.html?scope=${nextScope}#${homeByScope(nextScope)}`);
        return true;
      }

      function clearMobileSession() {
        clearLoginPromptMarkers();
        localStorage.removeItem(mobileSessionKey('auth_token'));
        localStorage.removeItem(mobileSessionKey('user_info'));
        localStorage.removeItem(mobileSessionKey('api_user'));
      }

      function emmSsoIsaid() {
        return isPartnerScope.value ? EMM_H5_SSO_ISAIDS.partner : EMM_H5_SSO_ISAIDS.admin;
      }

      function replaceCleanRoute(nextPath) {
        history.replaceState(null, '', `${window.location.pathname}${buildCleanSearch()}#${nextPath}`);
        syncRoute();
      }

      function requestEmmSingleSignOnToken() {
        return new Promise((resolve, reject) => {
          if (!window.JQAPI || typeof window.JQAPI.getSSOToken !== 'function') {
            reject(new Error('当前环境未检测到 EMM 单点登录能力'));
            return;
          }

          let done = false;
          const timer = window.setTimeout(() => {
            if (done) return;
            done = true;
            reject(new Error('未能从 EMM 获取单点登录凭证，请确认当前页面在 EMM 客户端中打开'));
          }, EMM_H5_SSO_TIMEOUT_MS);

          function finish(callback) {
            return function (data) {
              if (done) return;
              done = true;
              window.clearTimeout(timer);
              callback(data);
            };
          }

          window.JQAPI.getSSOToken(
            { ISAID: emmSsoIsaid() },
            finish(data => {
              try {
                const payload = parseEmmPayload(data);
                const ssoToken = String(payload?.SSOToken?.token || payload?.SSOToken?.ltpatoken || '').trim();
                if (!ssoToken) {
                  reject(new Error('EMM 返回缺少单点登录凭证'));
                  return;
                }
                resolve(ssoToken);
              } catch (error) {
                reject(new Error('EMM 单点登录返回格式异常'));
              }
            }),
            finish(data => {
              let message = 'EMM 单点登录失败，请稍后重试';
              try {
                const payload = parseEmmPayload(data);
                message = payload.msg || message;
              } catch (error) {
                if (data) message = String(data);
              }
              reject(new Error(message));
            })
          );
        });
      }

      async function readSingleSignOnToken() {
        const tokenFromUrl = readSingleSignOnTokenFromUrl();
        if (tokenFromUrl) return tokenFromUrl;
        ssoState.message = `正在通过 EMM 获取${isPartnerScope.value ? '渠道用户与企业管理员' : '管理员'}单点登录凭证…`;
        return requestEmmSingleSignOnToken();
      }

      async function startSingleSignOn() {
        if (ssoState.processing || ssoState.attempted) return;
        ssoState.attempted = true;
        ssoState.processing = true;
        submitting.value = true;
        loginError.value = '';
        ssoState.message = '正在验证单点登录信息，请稍候…';

        try {
          const ssoToken = await readSingleSignOnToken();
          const allowedRoles = isPartnerScope.value ? PARTNER_ROLES : ADMIN_ROLES;
          let response;
          try {
            response = await fetch('/api/auth/sso/iam/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                token: ssoToken,
                entry: isPartnerScope.value ? 'partner' : 'admin',
                clientType: 'mobile'
              })
            });
          } catch (error) {
            throw new Error('单点登录请求失败，请检查手机网络、后端接口地址或 HTTPS 配置。');
          }

          let result = null;
          try {
            result = await response.json();
          } catch (error) {
            throw new Error(`单点登录响应异常（${response.status}）`);
          }
          if (!response.ok || result?.success === false) {
            throw new Error(translateSingleSignOnError(result?.error || result?.message || `单点登录失败（${response.status}）`));
          }

          result = normalizeSingleSignOnResult(result);
          const nextUser = { ...(result.user || {}), _storagePrefix: APP_PREFIX };
          if (!allowedRoles.includes(nextUser.role)) {
            if (redirectToMatchedScope(result, nextUser)) return;
            throw new Error(isPartnerScope.value ? '该账号应使用厂商管理入口登录' : '该账号应使用渠道伙伴入口登录');
          }

          clearLoginPromptMarkers();
          persistMobileSession(result, nextUser);
          user.value = nextUser;
          singleSignOnPaused = false;
          ssoState.message = '单点登录成功，正在进入移动端…';
          sessionStorage.removeItem(redirectRouteKey());
          replaceCleanRoute(defaultHome());
          await reloadForRoute();
          void checkOverdueReminder();
        } catch (error) {
          clearMobileSession();
          loginError.value = translateSingleSignOnError(error.message);
          replaceCleanRoute('/login');
        } finally {
          ssoState.processing = false;
          submitting.value = false;
        }
      }

      async function login() {
        if (ssoState.processing) return;
        loginError.value = '';
        if (!loginForm.username || !loginForm.password) {
          loginError.value = '请输入账号和密码';
          return;
        }
        submitting.value = true;
        try {
          const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ username: loginForm.username, password: loginForm.password })
          });
          const rawResult = await response.json();
          if (!response.ok || rawResult?.success === false) throw new Error(readErrorMessage(rawResult?.error, '登录失败，请稍后重试'));
          const result = normalizeSingleSignOnResult(rawResult);
          const nextUser = { ...(result.user || {}), _storagePrefix: APP_PREFIX };
          const allowedRoles = isPartnerScope.value ? PARTNER_ROLES : ADMIN_ROLES;
          if (!allowedRoles.includes(nextUser.role)) {
            if (redirectToMatchedScope(result, nextUser)) return;
            clearMobileSession();
            loginError.value = isPartnerScope.value ? '该账号应使用厂商管理入口登录' : '该账号应使用渠道伙伴入口登录';
            return;
          }
          clearLoginPromptMarkers();
          persistMobileSession(result, nextUser);
          user.value = nextUser;
          singleSignOnPaused = false;
          loginForm.password = '';
          const redirectRoute = sessionStorage.getItem(redirectRouteKey());
          sessionStorage.removeItem(redirectRouteKey());
          go(redirectRoute && isAllowedPath(redirectRoute) ? redirectRoute : defaultHome(), true);
          await reloadForRoute();
          void checkOverdueReminder();
        } catch (error) {
          loginError.value = error.message || '登录失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      async function restoreLogin() {
        const session = readSession();
        let nextSession = null;
        if (session?.user && session?.token) {
          // 本地缓存只用于恢复界面，必须由服务端校验签名和有效期，禁止仅凭 localStorage 进入业务页。
          try {
            const response = await fetch(`${window.API_BASE}/mobile/registrations?page=1&pageSize=1`, {
              headers: { Accept: 'application/json', Authorization: `Bearer ${session.token}` },
              credentials: 'include',
              cache: 'no-store'
            });
            if (response.ok) nextSession = session;
          } catch (error) {
            nextSession = null;
          }
          if (!nextSession) clearMobileSession();
        }
        if (!nextSession) {
          try {
            const response = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
            const result = await response.json();
            if (!response.ok || result?.success === false) return;
            const normalized = normalizeSingleSignOnResult(result);
            if (!normalized?.user || !normalized?.token) return;
            nextSession = normalized;
            persistMobileSession(normalized, normalized.user);
          } catch (error) {
            return;
          }
        }
        const nextUser = { ...nextSession.user, _storagePrefix: APP_PREFIX };
        const allowedRoles = isPartnerScope.value ? PARTNER_ROLES : ADMIN_ROLES;
        if (!allowedRoles.includes(nextUser.role)) {
          clearMobileSession();
          return;
        }
        user.value = nextUser;
      }

      function resetRegistrationForm() {
        delete registrationForm.project;
        delete registrationForm.estimatedAmt;
        Object.assign(registrationForm, { customer: '', creditCode: '', industry: '', contact: '', phone: '', city: '', notes: '' });
        Object.assign(companyPicker, { items: [], open: false, loading: false, filled: false, selectedName: '', filledCreditCode: '', filledIndustry: '', filledCity: '', requestId: companyPicker.requestId + 1 });
      }

      function resetOpportunityForm() {
        Object.assign(opportunityForm, { regId: '', name: '', customer: '', stage: 'contacted', amount: null, endpoints: null, expectedClose: '', notes: '' });
        Object.assign(registrationPicker, { keyword: '', items: [], selected: null, open: false, page: 1, pageSize: 10, total: 0, hasMore: false, loading: false });
      }

      function draftKey(type) {
        return `${APP_PREFIX}mobile_${type}_draft`;
      }

      function restoreDraft(type) {
        const form = type === 'registration' ? registrationForm : opportunityForm;
        try {
          const raw = sessionStorage.getItem(draftKey(type));
          if (!raw) return;
          const draft = JSON.parse(raw);
          if (draft && typeof draft === 'object') {
            if (type === 'registration') {
              Object.assign(form, {
                customer: draft.customer || '',
                creditCode: draft.creditCode || '',
                industry: draft.industry || '',
                contact: draft.contact || '',
                phone: draft.phone || '',
                city: draft.city || '',
                notes: draft.notes || ''
              });
            } else {
              Object.assign(form, draft);
            }
          }
        } catch (error) {
          sessionStorage.removeItem(draftKey(type));
        }
      }

      function saveDraft(type) {
        const form = type === 'registration' ? registrationForm : opportunityForm;
        try {
          sessionStorage.setItem(draftKey(type), JSON.stringify(form));
          flash('草稿已保存到本次会话');
        } catch (error) {
          flash('草稿保存失败，请检查浏览器存储权限', 'error');
        }
      }

      function clearDraft(type, silent = false) {
        sessionStorage.removeItem(draftKey(type));
        if (type === 'registration') resetRegistrationForm();
        else resetOpportunityForm();
        if (!silent) flash('草稿已清除');
      }

      function validPhone(value) {
        return /^[+\d][\d\s-]{5,20}$/.test(String(value || '').trim());
      }

      function matchMobileIndustry(value) {
        const source = String(value || '');
        const rules = [
          ['金融', '金融'], ['银行', '金融'], ['保险', '金融'], ['证券', '金融'],
          ['制造', '制造'], ['加工', '制造'], ['生产', '制造'],
          ['政府', '政府/央企'], ['机关', '政府/央企'], ['国有', '政府/央企'],
          ['医疗', '医疗'], ['医院', '医疗'], ['卫生', '医疗'],
          ['教育', '教育'], ['学校', '教育'], ['大学', '教育'],
          ['信息', '互联网'], ['软件', '互联网'], ['科技', '互联网'], ['网络', '互联网'],
          ['零售', '零售'], ['商业', '零售'], ['贸易', '零售']
        ];
        const matched = rules.find(([keyword]) => source.includes(keyword));
        return matched ? matched[1] : '';
      }

      function openRegistrationCompanyPicker() {
        if (registrationForm.customer.trim().length >= 2 && registrationForm.customer.trim() !== companyPicker.selectedName) searchRegistrationCompany();
      }

      function hideRegistrationCompanyPicker() {
        window.setTimeout(() => { companyPicker.open = false; }, 160);
      }

      async function searchRegistrationCompany() {
        const keyword = registrationForm.customer.trim();
        if (keyword.length < 2 || keyword === companyPicker.selectedName) return;
        const requestId = ++companyPicker.requestId;
        companyPicker.loading = true;
        try {
          const result = await mobileRequest(`/company-search?keyword=${encodeURIComponent(keyword)}`);
          if (requestId !== companyPicker.requestId) return;
          companyPicker.items = Array.isArray(result.data) ? result.data : [];
          companyPicker.open = true;
        } catch (error) {
          if (requestId === companyPicker.requestId) {
            companyPicker.items = [];
            companyPicker.open = true;
          }
        } finally {
          if (requestId === companyPicker.requestId) companyPicker.loading = false;
        }
      }

      function selectRegistrationCompany(company) {
        const customer = String(company?.name || company?.customer || '').trim();
        if (!customer) return;
        const creditCode = String(company.creditCode || '').trim();
        const industry = matchMobileIndustry(company.industry);
        const city = String(company.city || company.address || '').trim();
        registrationForm.customer = customer;
        if (creditCode) registrationForm.creditCode = creditCode;
        if (industry) registrationForm.industry = industry;
        if (city) registrationForm.city = city;
        companyPicker.selectedName = customer;
        companyPicker.filledCreditCode = creditCode;
        companyPicker.filledIndustry = industry;
        companyPicker.filledCity = city;
        companyPicker.filled = true;
        companyPicker.open = false;
      }

      async function submitRegistration() {
        formError.value = '';
        if (!validPhone(registrationForm.phone)) {
          formError.value = '请输入正确的联系电话';
          return;
        }
        submitting.value = true;
        try {
          const result = await mobileRequest('/registrations', {
            method: 'POST',
            body: {
              customer: registrationForm.customer,
              creditCode: registrationForm.creditCode,
              industry: registrationForm.industry,
              contact: registrationForm.contact,
              phone: registrationForm.phone,
              city: registrationForm.city,
              notes: registrationForm.notes
            }
          });
          clearDraft('registration', true);
          await fetchCollection('registrations', '/registrations');
          flash('客户报备已提交，等待厂商审核');
          go(`/partner/registrations/${result.data?.id || ''}`);
        } catch (error) {
          formError.value = error.message || '提交失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      async function fillOpportunityFromRegistration() {
        let registration = registrationPicker.items.find(item => item.id === opportunityForm.regId) || null;
        if (!registration && opportunityForm.regId) {
          try {
            const result = await mobileRequest(`/registrations/${encodeURIComponent(opportunityForm.regId)}`);
            if (result.data?.status === 'approved') registration = result.data;
          } catch (error) {
            formError.value = error.message || '关联报备读取失败';
            return;
          }
        }
        if (!registration) return;
        registrationPicker.selected = registration;
        opportunityForm.customer = recordName(registration);
        opportunityForm.name = opportunityForm.name || `${recordName(registration)}项目`;
        opportunityForm.notes = opportunityForm.notes || registration.notes || '';
      }

      async function submitOpportunity() {
        formError.value = '';
        let registration = registrationPicker.selected?.id === opportunityForm.regId ? registrationPicker.selected : null;
        if (!registration && opportunityForm.regId) {
          try {
            const result = await mobileRequest(`/registrations/${encodeURIComponent(opportunityForm.regId)}`);
            if (result.data?.status === 'approved') registration = result.data;
          } catch (error) {
            formError.value = error.message || '关联报备读取失败';
            return;
          }
        }
        if (!registration) {
          formError.value = '请选择已审批通过的客户报备';
          return;
        }
        submitting.value = true;
        try {
          const result = await mobileRequest('/opportunities', { method: 'POST', body: { ...opportunityForm } });
          clearDraft('opportunity', true);
          await fetchCollection('opportunities', '/opportunities');
          flash('商机已提交');
          go(`/partner/opportunities/${result.data?.id || ''}`);
        } catch (error) {
          formError.value = error.message || '提交失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      async function submitFollowUp() {
        detailFormError.followUp = '';
        const content = followUpForm.content.trim();
        if (!selectedOpportunity.value?.id) return;
        if (!content) {
          detailFormError.followUp = '请填写跟进内容';
          return;
        }
        if (content.length > 500) {
          detailFormError.followUp = '跟进内容不能超过500字';
          return;
        }
        if (!stageOptions.some(item => item.value === followUpForm.stage)) {
          detailFormError.followUp = '请选择正确的商机阶段';
          return;
        }
        submitting.value = true;
        try {
          await mobileRequest(`/opportunities/${encodeURIComponent(selectedOpportunity.value.id)}/follow-ups`, {
            method: 'POST',
            body: {
              ...followUpForm,
              content,
              changeReason: followUpForm.stage !== selectedOpportunity.value.stage
                ? `记录跟进并推进到${statusText(followUpForm.stage)}`
                : '记录跟进'
            }
          });
          Object.assign(followUpForm, { type: '电话', stage: selectedOpportunity.value?.stage || 'contacted', content: '' });
          await loadDetail();
          await fetchCollection('opportunities', '/opportunities');
          flash('商机跟进已记录');
        } catch (error) {
          detailFormError.followUp = error.message || '跟进提交失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      async function submitQuoteConvertOrder() {
        detailFormError.convertOrder = '';
        if (!selectedQuote.value?.id) return;
        if (!quoteOrderForm.deliveryContactName.trim() || !quoteOrderForm.deliveryContactPhone.trim() || !quoteOrderForm.deliveryAddress.trim()) {
          detailFormError.convertOrder = '交付联系人、联系电话和交付地址不能为空';
          return;
        }
        if (!validPhone(quoteOrderForm.deliveryContactPhone)) {
          detailFormError.convertOrder = '请输入正确的联系电话';
          return;
        }
        if (quoteOrderForm.deliveryAddress.trim().length > 240) {
          detailFormError.convertOrder = '交付地址不能超过240字';
          return;
        }
        if (!window.confirm('确认将该已确认报价转为订单吗？')) return;
        submitting.value = true;
        try {
          const result = await mobileRequest(`/quotes/${encodeURIComponent(selectedQuote.value.id)}/convert-order`, {
            method: 'POST',
            body: {
              deliveryContactName: quoteOrderForm.deliveryContactName.trim(),
              deliveryContactPhone: quoteOrderForm.deliveryContactPhone.trim(),
              deliveryAddress: quoteOrderForm.deliveryAddress.trim(),
              invoiceTitle: quoteOrderForm.invoiceTitle.trim(),
              remark: quoteOrderForm.remark.trim()
            }
          });
          Object.assign(quoteOrderForm, { deliveryContactName: '', deliveryContactPhone: '', deliveryAddress: '', invoiceTitle: '', remark: '' });
          await Promise.all([fetchCollection('quotes', '/quotes'), fetchCollection('orders', '/orders')]);
          const orderId = result.data?.id;
          flash('已转为订单，请等待下一步审批');
          if (orderId) go(`/partner/orders/${encodeURIComponent(orderId)}`);
          else await loadDetail();
        } catch (error) {
          detailFormError.convertOrder = error.message || '转订单失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      function openPartnerDetail(type, item) {
        const routeMap = { opportunities: 'opportunities', registrations: 'registrations', quotes: 'quotes', orders: 'orders' };
        go(`/partner/${routeMap[type]}/${encodeURIComponent(item.id)}`);
      }

      function openBusinessDetail(item) {
        go(`/admin/business/${businessType.value}/${encodeURIComponent(item.id)}`);
      }

      function openAdminPartner(item) {
        go(`/admin/partners/${encodeURIComponent(item.id)}`);
      }

      function openReview(kind, item) {
        reviewDialog.visible = true;
        reviewDialog.kind = kind;
        reviewDialog.item = item;
        reviewDialog.title = kind === 'registration' ? '审核客户报备' : kind === 'partner' ? '审核渠道商申请' : '审核账号申请';
        reviewDialog.action = 'approve';
        reviewDialog.remark = '';
        reviewDialog.error = '';
      }

      function openRegistrationReview(item) { openReview('registration', item); }
      function openPartnerReview(item) { openReview('partner', item); }
      function openAccountReview(item) { openReview('account', item); }
      function closeReview() { Object.assign(reviewDialog, { visible: false, kind: '', item: null, title: '', action: 'approve', remark: '', error: '' }); }
      function prepareReject() { reviewDialog.action = 'reject'; reviewDialog.error = ''; }

      async function approveReview() {
        reviewDialog.error = '';
        if (!reviewDialog.item) return;
        if (reviewDialog.action === 'reject' && !reviewDialog.remark.trim()) {
          reviewDialog.error = '请填写驳回原因';
          return;
        }
        const actionName = reviewDialog.action === 'approve' ? '通过' : '驳回';
        if (!window.confirm(`确认${actionName}“${recordName(reviewDialog.item)}”吗？`)) return;
        submitting.value = true;
        try {
          if (reviewDialog.kind === 'registration') {
            await mobileRequest(`/registrations/${encodeURIComponent(reviewDialog.item.id)}/status`, {
              method: 'PUT', body: { status: reviewDialog.action === 'approve' ? 'approved' : 'rejected', remark: reviewDialog.remark.trim() }
            });
          } else if (reviewDialog.kind === 'partner') {
            await mobileRequest(`/partners/${encodeURIComponent(reviewDialog.item.id)}/status`, {
              method: 'PUT', body: { status: reviewDialog.action === 'approve' ? 'active' : 'rejected', remark: reviewDialog.remark.trim() }
            });
          } else {
            const approvalId = reviewDialog.item.approvalId || reviewDialog.item.id;
            await mobileRequest(`/pending-approvals/${encodeURIComponent(approvalId)}`, {
              method: 'PUT', body: { action: reviewDialog.action, remark: reviewDialog.remark.trim() }
            });
          }
          closeReview();
          await reloadForRoute();
          flash(`已${actionName}`);
        } catch (error) {
          reviewDialog.error = error.message || '审核处理失败，请稍后重试';
        } finally {
          submitting.value = false;
        }
      }

      function logout(showMessage = true) {
        singleSignOnPaused = true;
        ssoState.attempted = true;
        // 令牌撤销不阻塞本地退出；即使网络不可用也不能保留本地业务页面访问入口。
        window.fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
        mobileRequest('/logout', { method: 'POST' }).catch(() => {});
        clearMobileSession();
        user.value = null;
        opportunities.value = [];
        registrations.value = [];
        quotes.value = [];
        orders.value = [];
        partners.value = [];
        pendingApprovals.value = [];
        reviewRegistrations.value = [];
        reviewPartners.value = [];
        reviewAccounts.value = [];
        quickQuote.visible = false;
        overdueReminder.visible = false;
        Object.values(pageMeta).forEach(meta => Object.assign(meta, { page: 1, pageSize: 20, total: 0, hasMore: false }));
        Object.values(reviewPageMeta).forEach(meta => Object.assign(meta, { page: 1, pageSize: 20, total: 0, hasMore: false }));
        if (showMessage) flash('已退出登录');
        window.location.href = '/login';
      }

      let registrationPickerTimer = null;
      let companyPickerTimer = null;
      watch(() => [filters.keyword, filters.opportunityStage, filters.registrationStatus, businessType.value], reloadActiveCollection);
      watch(() => [quickQuote.selected, quickQuote.endpoints], scheduleQuickQuotePreview, { deep: true });
      watch(page, reloadForRoute);
      watch(() => registrationPicker.keyword, () => {
        if (page.value !== 'opportunity-new') return;
        const keyword = registrationPicker.keyword.trim();
        if (registrationPicker.selected && keyword === recordName(registrationPicker.selected)) return;
        registrationPicker.selected = null;
        opportunityForm.regId = '';
        registrationPicker.open = false;
        window.clearTimeout(registrationPickerTimer);
        if (keyword.length < 2) {
          Object.assign(registrationPicker, { items: [], page: 1, total: 0, hasMore: false, loading: false });
          return;
        }
        registrationPickerTimer = window.setTimeout(() => { loadApprovedRegistrations(); }, 250);
      });
      watch(() => registrationForm.customer, () => {
        if (page.value !== 'registration-new') return;
        const keyword = registrationForm.customer.trim();
        if (keyword === companyPicker.selectedName) return;
        if (companyPicker.filled) {
          if (registrationForm.creditCode === companyPicker.filledCreditCode) registrationForm.creditCode = '';
          if (registrationForm.industry === companyPicker.filledIndustry) registrationForm.industry = '';
          if (registrationForm.city === companyPicker.filledCity) registrationForm.city = '';
        }
        companyPicker.selectedName = '';
        companyPicker.filledCreditCode = '';
        companyPicker.filledIndustry = '';
        companyPicker.filledCity = '';
        companyPicker.filled = false;
        companyPicker.open = false;
        window.clearTimeout(companyPickerTimer);
        if (keyword.length < 2) {
          companyPicker.items = [];
          return;
        }
        companyPickerTimer = window.setTimeout(() => { searchRegistrationCompany(); }, 300);
      });

      onMounted(async () => {
        if (!scope.value) {
          ready.value = true;
          return;
        }
        await restoreLogin();
        ready.value = true;
        syncRoute();
        if (page.value === 'registration-new') restoreDraft('registration');
        if (page.value === 'opportunity-new') restoreDraft('opportunity');
        if (user.value) await reloadForRoute();
        void checkOverdueReminder();
      });

      window.addEventListener('hashchange', syncRoute);
      window.addEventListener('mobile-auth-expired', () => {
        if (user.value) logout(false);
      });

      return {
        scope, ready, user, submitting, loginError, formError, toast, loginForm, ssoState, filters, businessType,
        opportunities, registrations, quotes, orders, partners, pendingApprovals, reviewRegistrations, reviewPartners, reviewPendingAccounts,
        pageMeta, loading, reviewPageMeta, reviewLoading, reviewDialog, registrationForm, opportunityForm, followUpTypeOptions, followUpForm, quoteOrderForm, detailFormError, companyPicker,
        quoteCreateForm, quoteProducts, quotePreview, quoteFormError, quoteFormLoading, quoteOpportunityOptions, orderAction, availableOrderActions,
        quickQuote, quickQuoteSelectedList, quickQuoteSelectedKeys, quickQuoteCurrentCategory, quickQuoteModules, quickQuotePackages,
        quickQuoteHardware, quickQuotePriceBasis, quickQuoteHasReference,
        isPartnerScope, isAdminScope, isSuperAdmin, roleName, stageOptions, registrationStatusOptions, industries, businessTabs,
        navigation, page, pageTitle, showNavigation, showBack, pendingRegistrations, pendingRegistrationCount, messageItems, messageUnreadCount, messageLoading, messageError,
        overdueReminder, closeOverdueReminder, openOverdueReminderItem,
        pendingPartners, pendingAccounts, pendingApprovalCount, filteredOpportunities, filteredRegistrations, filteredQuotes,
        filteredOrders, filteredPartners, businessItems, businessCollectionKey, businessPageMeta, selectedOpportunity, selectedRegistration, selectedQuote, selectedOrder,
        selectedPartner, canAddFollowUp, canConvertSelectedQuote, selectedQuoteConvertedText, businessDetailType, selectedBusinessItem, reviewDialogRows,
        chooseScope, backToScope, go, goBack, activateNavigation, isNavActive, loadPageData, loadMessages, markAllMessagesRead, openMessage, loadMore, loadMoreReview, loadMoreApprovedRegistrations, login, logout,
        submitRegistration, submitOpportunity, fillOpportunityFromRegistration, openOpportunityRegistrationPicker, hideOpportunityRegistrationPicker, selectOpportunityRegistration,
        submitFollowUp, submitQuoteConvertOrder, toggleQuoteProduct, previewNewQuote, submitNewQuote, openOrderAction, closeOrderAction, submitOrderAction,
        openRegistrationCompanyPicker, hideRegistrationCompanyPicker, selectRegistrationCompany, openPartnerDetail, openBusinessDetail, openAdminPartner,
        openRegistrationReview, openPartnerReview, openAccountReview, closeReview, prepareReject, approveReview,
        openQuickQuote, closeQuickQuote, toggleQuickQuoteFeature, toggleQuickQuotePackage, toggleQuickQuoteHardware, quickQuoteFeatureSelected,
        quickQuotePackageSelected, quickQuoteHardwareSelected, quickQuoteModuleSelectedCount, toggleQuickQuoteModule, quickQuoteQuantityValue,
        updateQuickQuoteQuantity, normalizeQuickQuoteQuantity, removeQuickQuoteItem, clearQuickQuoteSelection,
        registrationPicker, detailMessage, saveDraft, clearDraft, statusClass, stageText: statusText, recordName, formatDate, formatDateTime, formatAmount
      };
    }
  }).mount('#mobileApp');
})();
