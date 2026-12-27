/** 语言枚举 (Language) */
export enum Language {
  EN = 'EN', // 英文
  ZH = 'ZH'  // 中文
}

/** 货币代码 (Currency) */
export enum Currency {
  MYR = 'MYR', // 马币
  SGD = 'SGD', // 新币
  USD = 'USD'  // 美元
}

/** 交易记录类型 (Transaction Type) */
export enum TransactionType {
  INCOME = 'INCOME',   // 收入
  EXPENSE = 'EXPENSE'  // 支出
}

/** 用户个人档案接口 (User Profile) */
export interface UserProfile {
  gender: 'male' | 'female'; // 性别
  age: number;               // 年龄
  height: number;            // 身高 (cm)
  weight: number;            // 体重 (kg)
  activityLevel?: number;    // 活动量系数 (用于计算卡路里消耗)
}

/** 消息通知接口 (Notification) */
export interface Notification {
  id: string;
  type: 'success' | 'error' | 'info'; // 通知类型
  message: string;                   // 通知消息内容
}

/** 财务交易记录接口 (Transaction) */
export interface Transaction {
  id: string;
  date: string;               // 日期 YYYY-MM-DD
  amount: number;             // 金额
  currency: Currency;         // 货币类型
  type: TransactionType;      // 收入或支出
  category: string;           // 消费分类
  remark?: string;            // 备注
  remark2?: string;           // 备注 2
  calories?: number;          // 卡路里（仅限食物类支出）
  fatG?: number;              // 脂肪（克）
  proteinG?: number;          // 蛋白质（克）
  carbsG?: number;            // 碳水（克）
  sodiumMg?: number;          // 钠（毫克）
  images?: string[];          // 图片数据（Base64 格式，不保存到云端数据库）
  encryptedData?: string;     // 端到端加密后的乱码数据
  _decryptionFailed?: boolean;// 解密是否失败标识
  recurrence?: 'MONTHLY' | 'WEEKLY' | 'YEARLY' | null; // 重复类型
  recurrenceId?: string;      // 关联重复交易的 ID
  recurrenceCount?: number;   // 剩余重复次数
  tax?: number;               // 税额（如股息税）
}

/** 交易快捷方式接口 (Transaction Shortcut) */
export interface TransactionShortcut {
  id: string;
  name: string;               // 快捷方式名称（如 "午餐"、"工资"）
  type: TransactionType;      // 收入或支出
  amount?: number;            // 预设金额（可选）
  currency: Currency;         // 货币类型
  category: string;           // 预设分类
  remark?: string;            // 预设备注
  remark2?: string;           // 预设备注 2
  calories?: number;          // 预设卡路里
  fatG?: number;              // 预设脂肪（克）
  proteinG?: number;          // 预设蛋白质（克）
  carbsG?: number;            // 预设碳水（克）
  sodiumMg?: number;          // 预设钠（毫克）
  icon?: string;              // 图标（emoji 或图标名）
}

/** 用户设置接口 (User Settings) */
/** 自定义分类的图标/颜色（可选），按 类型 → 分类名 存放 */
export interface CategoryStyle {
  icon?: string;   // emoji
  color?: string;  // #RRGGBB
}

export type CategoryStyles = Partial<Record<TransactionType, Record<string, CategoryStyle>>>;

export interface UserSettings {
  customExpenseCategories: string[];
  customIncomeCategories: string[];
  transactionShortcuts: TransactionShortcut[];
  categoryStyles?: CategoryStyles;
}

/** 股票市场类型 (Stock Market) */
export enum StockMarket {
  US = 'US', // 美股
  MY = 'MY', // 马股
  SG = 'SG'  // 新加坡股
}

/** 股票操作类型 (Stock Action) */
export enum StockAction {
  BUY = 'BUY',           // 买入
  SELL = 'SELL',         // 卖出
  DIVIDEND = 'DIVIDEND'  // 分红 (派息)
}

/** 股票交易记录详细接口 (Stock Transaction) */
export interface StockTransaction {
  id: string;
  symbol: string;             // 股票代码
  market: StockMarket;        // 所属市场
  action: StockAction;        // 操作类型
  date: string;               // 交易日期
  quantity: number;           // 股数 (分红时为 0)
  pricePerShare: number;      // 每股单价 (分红时为 0)
  costBasis?: number;         // 买入成本价 (卖出时记录)
  currency: Currency;         // 交易货币
  totalAmount: number;        // 总金额 (股数 * 单价 或 总派息额)
  fees?: number;              // 交易税费
  tax?: number;               // 分红专属税额
  excludeFromHoldings?: boolean; // 是否排除在持仓计算之外 (仅记录，不扣除库存)
  encryptedData?: string;     // 加密后的数据
  _decryptionFailed?: boolean;// 解密失败标识
}

/** 股票持仓汇总 (Stock Position) */
export interface StockPosition {
  symbol: string;             // 股票代码
  market: StockMarket;        // 市场
  quantity: number;           // 持有总股数
  averageCost: number;        // 平均成本价
  currentPrice: number;       // 当前市价
  currency: Currency;         // 货币
  lastUpdated?: string;       // 最后更新时间
  priceStatus?: DataStatus;   // 价格核对状态
  priceAsOf?: string;         // 价格成交时间 (ISO)
  priceNote?: string;         // 核对说明
  priceSources?: { source: string; price: number }[];
}

/** 行情核对状态：多来源一致 / Claude 核实 / 未能确认 / 查不到 */
export type DataStatus = 'confirmed' | 'claude_verified' | 'unconfirmed' | 'not_found' | 'manual';

/** 后端返回的已核对股价 */
export interface PriceQuote {
  symbol: string;
  price: number;
  status?: DataStatus;        // 旧版后端不回传，视为未核对
  source?: string;
  sources: { source: string; price: number; url?: string }[];
  asOf?: string | null;
  note?: string;
  disputed?: boolean;         // Claude 查到的价格跟所有网站都差很多（可能对应错公司）
}

/** 后端返回的已核对股息 */
export interface DividendQuote {
  symbol: string;
  amount: number;
  date: string;
  taxRate?: number;
  status?: DataStatus;
  sources?: { source: string; amount: number; date: string; url?: string }[];
  note?: string;
  payDate?: string;           // 派息日，只有 Claude 查到时才有
}

/** 银行/钱包账户接口 (Bank Account) */
export interface BankAccount {
  id: string;
  name: string;               // 账户名称 (如: Maybank, Cash)
  type: string;               // 账户类型 (如: Savings, E-Wallet)
  currency: Currency;         // 默认货币
  encryptedData?: string;     // 加密数据
  order?: number;             // 排列顺序
}

/** 银行月度余额快照 (Bank Balance Record) */
export interface BankBalanceRecord {
  id: string;                 // 复合 ID: 银行ID + 月份
  bankId: string;             // 所属银行 ID
  month: string;              // 月份 YYYY-MM
  balance: number;            // 该月期末余额
  encryptedData?: string;     // 加密数据
}

/** AI 费用分析结果格式 (Gemini AI Response) */
export interface GemniExpenseAnalysis {
  amount: number;
  currency: Currency;
  category: string;
  date: string;
  item_name: string;
  is_food: boolean;
  calories?: number;
  fatG?: number;
  proteinG?: number;
  carbsG?: number;
  sodiumMg?: number;
  remark_suggestion: string;
}

/** AI 股票截图分析结果格式 */
export interface GeminiStockAnalysis {
  transactions: {
    symbol: string;
    action: 'BUY' | 'SELL' | 'DIVIDEND';
    quantity: number;
    price: number;
    avgPrice?: number;
    fees?: number;
    tax?: number;
    currency?: Currency;
    date: string;
    market_guess: 'US' | 'MY' | 'SG';
  }[];
}

/** 汇率映射表 */
export interface ExchangeRates {
  [key: string]: number; // 格式: { "USD": 0.22, "MYR": 1 }
}

// ===== Meal record types shared with Finance =====
export interface MealRecord {
  id: string;
  date: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'drink';
  description: string;
  imageUrl?: string;
  calories: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  sodiumMg: number;
  recordedAt: string;
}

// ─── Inflation card (personal inflation vs investment return) ───────────────

/** One official price index: month (YYYY-MM) → index level */
export interface CpiSeries { label: string; points: Record<string, number> }

/** Official CPI from SingStat (sg, keyed by series number) and DOSM (my, keyed by division) */
export interface CpiData {
  sg: Record<string, CpiSeries> | null;
  my: Record<string, CpiSeries> | null;
  fetchedAt: number;
  stale?: boolean;
  snapshot?: boolean;          // bundled copy, used when the server could not be reached
}

/** Daily USD-based exchange rates (date → SGD and MYR per 1 USD) */
export interface FxHistory { base: 'USD'; source: string; rates: Record<string, { SGD: number; MYR: number }> }

/** Claude's grouping of food remarks: remark → the item it is, and whether its price is comparable */
export interface InflationItemMap { items: Record<string, { item: string; comparable: boolean }>; updatedAt: string }

/** Last time Claude read the official headline inflation and whether it matched ours */
export interface InflationCheck {
  at: string;
  status: 'ok' | 'mismatch' | 'unavailable';
  sg?: { month: string; claude: number; ours: number | null; url?: string };
  my?: { month: string; claude: number; ours: number | null; url?: string };
}
