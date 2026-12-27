import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import { Transaction, StockTransaction, Language, TransactionType, StockAction, StockPosition, Currency, ExchangeRates, BankAccount, BankBalanceRecord, UserProfile, Notification, TransactionShortcut, UserSettings, CategoryStyles, PriceQuote, DividendQuote, DataStatus } from './types';
import { firebaseService } from './services/firebaseService';
import { normalizeMarket } from './utils/market';
import { auth, googleProvider } from './firebaseConfig';
import { Theme, loadTheme, saveTheme } from './utils/theme';
import { signInWithPopup, signOut, onAuthStateChanged, User, createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile, updatePassword } from 'firebase/auth';
import { fetchLiveRates, checkRecentDividends } from './services/geminiService';
import { encryptionService } from './services/encryptionService';
import { accountService, clearPreviousUser, Account, AccountApiError } from './services/accountService';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, TRANSLATIONS } from './constants';

/** 本地缓存的股价（含多来源核对信息） */
type StoredStockPrice = {
  price: number;
  lastUpdated: string;
  status?: DataStatus;
  asOf?: string;
  note?: string;
  sources?: { source: string; price: number; url?: string }[];
};

type DismissedDividend = { symbol: string; date: string };

const DAY_MS = 86400000;

/** 
 * AppContext 应用核心状态管理中心：
 * 负责处理用户认证、金融数据持久化、汇率转换、股票计算、定期任务(重复记账/股息提醒)等。
 */
interface AppContextType {
  user: User | null;
  userProfile: UserProfile | null;
  updateUserProfileData: (data: UserProfile) => Promise<void>;

  loading: boolean;
  // Membership. null = could not be checked (the server still enforces it on every request)
  account: Account | null;
  accountChecked: boolean;
  refreshAccount: () => Promise<void>;
  /** Claude features on this server run on the owner's plan; members use their own AI through MCP */
  hasClaude: boolean;
  // True until the signed-in user's records and saved prices have arrived
  dataLoading: boolean;

  login: () => Promise<void>;
  registerWithEmail: (email: string, pass: string, name: string) => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUserProfile: (name: string, photoURL?: string) => Promise<void>;
  updateUserPassword: (password: string) => Promise<void>;

  language: Language;
  setLanguage: (lang: Language) => void;

  theme: Theme;
  toggleTheme: () => void;

  baseCurrency: Currency;
  setBaseCurrency: (c: Currency) => void;
  exchangeRates: ExchangeRates;
  ratesMeta: RatesMeta | null;
  ratesLoading: boolean;
  ratesError: boolean;
  refreshRates: () => Promise<void>;
  convertAmount: (amount: number, from: Currency, to: Currency) => number;

  transactions: Transaction[];
  addTransaction: (t: Transaction) => Promise<void>;
  editTransaction: (t: Transaction) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  deleteTransactions: (ids: string[]) => Promise<void>;

  stockTransactions: StockTransaction[];
  addStockTransaction: (t: StockTransaction) => Promise<void>;
  editStockTransaction: (t: StockTransaction) => Promise<void>;
  deleteStockTransaction: (id: string) => Promise<void>;
  deleteStockTransactions: (ids: string[]) => Promise<void>;
  deleteStockPosition: (symbol: string) => Promise<void>;

  stockPositions: StockPosition[];
  stockPrices: Record<string, StoredStockPrice>;
  updateStockCurrentPrice: (symbol: string, price: number, quote?: PriceQuote) => void;

  detectedDividends: DividendQuote[];
  checkForDividends: (force?: boolean) => Promise<void>;
  clearDetectedDividend: (symbol: string, date: string) => void;
  clearAllDetectedDividends: () => void;

  bankAccounts: BankAccount[];
  bankRecords: BankBalanceRecord[];
  addBankAccount: (account: BankAccount) => Promise<void>;
  deleteBankAccount: (id: string) => Promise<void>;
  deleteBankAccounts: (ids: string[]) => Promise<void>;
  updateBankBalance: (record: BankBalanceRecord) => Promise<void>;
  getBankBalance: (bankId: string, month: string) => number;

  isPrivacyKeySet: boolean;
  savePrivacyKey: (key: string) => Promise<boolean>;
  removePrivacyKey: () => void;

  notification: Notification | null;
  showNotification: (type: 'success' | 'error' | 'info', message: string) => void;
  hideNotification: () => void;

  // Custom Categories (separated for expense and income)
  customExpenseCategories: string[];
  customIncomeCategories: string[];
  addCustomExpenseCategory: (category: string) => void;
  addCustomIncomeCategory: (category: string) => void;
  deleteCustomExpenseCategory: (category: string) => void;
  deleteCustomIncomeCategory: (category: string) => void;
  categoryStyles: CategoryStyles;
  getCategoryIcon: (category: string, type?: TransactionType) => string | undefined;

  // Transaction Shortcuts
  transactionShortcuts: TransactionShortcut[];
  addShortcut: (shortcut: Omit<TransactionShortcut, 'id'>) => void;
  updateShortcut: (id: string, shortcut: Partial<TransactionShortcut>) => void;
  deleteShortcut: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export interface RatesMeta {
  asOf: string;
  source: string;
  stale: boolean;
  base: string;
}

interface AppProviderProps {
  children: ReactNode;
}

export const AppProvider: React.FC<AppProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [account, setAccount] = useState<Account | null>(null);
  const [accountChecked, setAccountChecked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(true);
  const [notification, setNotification] = useState<Notification | null>(null);

  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('language');
    if (saved === Language.EN || saved === Language.ZH) return saved;
    return navigator.language?.toLowerCase().startsWith('zh') ? Language.ZH : Language.EN;
  });
  const setLanguage = (l: Language) => {
    setLanguageState(l);
    localStorage.setItem('language', l);
  };

  const [theme, setTheme] = useState<Theme>(loadTheme);
  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    saveTheme(next);
  };

  const [baseCurrency, setBaseCurrencyState] = useState<Currency>(() => {
    const saved = localStorage.getItem('baseCurrency');
    return (saved as Currency) || Currency.MYR;
  });

  // 设置基础货币并保存到本地
  const setBaseCurrency = (c: Currency) => {
    setBaseCurrencyState(c);
    localStorage.setItem('baseCurrency', c);
  };

  const [exchangeRates, setExchangeRates] = useState<ExchangeRates>(() => {
    const saved = localStorage.getItem('exchangeRates');
    return saved ? JSON.parse(saved) : { [Currency.MYR]: 1, [Currency.USD]: 0.22, [Currency.SGD]: 0.30 };
  });
  // 当前汇率的来源和时间；null 表示还没拿到过真实汇率
  const [ratesMeta, setRatesMeta] = useState<RatesMeta | null>(() => {
    try { return JSON.parse(localStorage.getItem('exchangeRatesMeta') || 'null'); } catch { return null; }
  });
  const ratesMetaRef = useRef(ratesMeta);
  ratesMetaRef.current = ratesMeta;
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState(false);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [stockTransactions, setStockTransactions] = useState<StockTransaction[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bankRecords, setBankRecords] = useState<BankBalanceRecord[]>([]);

  const [stockPrices, setStockPrices] = useState<Record<string, StoredStockPrice>>(() => {
    const saved = localStorage.getItem('stockPrices');
    return saved ? JSON.parse(saved) : {};
  });

  const [stockPositions, setStockPositions] = useState<StockPosition[]>([]);
  const [detectedDividends, setDetectedDividends] = useState<DividendQuote[]>([]);
  // 用户按过「忽略」的股息，同步到数据库，各设备共用
  const [dismissedDividends, setDismissedDividends] = useState<DismissedDividend[]>(() => {
    try { return JSON.parse(localStorage.getItem('dismissedDividends') || '[]'); } catch { return []; }
  });
  const priceSaveTimer = useRef<number | undefined>(undefined);

  const [isPrivacyKeySet, setIsPrivacyKeySet] = useState(false);

  // Custom Expense Categories
  const [customExpenseCategories, setCustomExpenseCategories] = useState<string[]>(() => {
    const saved = localStorage.getItem('customExpenseCategories');
    return saved ? JSON.parse(saved) : [];
  });

  // Custom Income Categories
  const [customIncomeCategories, setCustomIncomeCategories] = useState<string[]>(() => {
    const saved = localStorage.getItem('customIncomeCategories');
    return saved ? JSON.parse(saved) : [];
  });

  // Transaction Shortcuts
  const [transactionShortcuts, setTransactionShortcuts] = useState<TransactionShortcut[]>(() => {
    const saved = localStorage.getItem('transactionShortcuts');
    return saved ? JSON.parse(saved) : [];
  });

  const [categoryStyles, setCategoryStyles] = useState<CategoryStyles>({});

  // 设置（分类、快捷键、分类图标）整份保存；没给的部分用目前的值，不会把别处（如 MCP）加的字段丢掉
  const saveSettings = (changes: Partial<UserSettings>) => {
    const next: UserSettings = {
      customExpenseCategories,
      customIncomeCategories,
      transactionShortcuts,
      categoryStyles,
      ...changes,
    };
    if (user) {
      firebaseService.saveUserSettings(user.uid, next);
    } else {
      localStorage.setItem('customExpenseCategories', JSON.stringify(next.customExpenseCategories));
      localStorage.setItem('customIncomeCategories', JSON.stringify(next.customIncomeCategories));
      localStorage.setItem('transactionShortcuts', JSON.stringify(next.transactionShortcuts));
    }
  };

  const applySettings = (settings: UserSettings) => {
    setCustomExpenseCategories(settings.customExpenseCategories);
    setCustomIncomeCategories(settings.customIncomeCategories);
    setTransactionShortcuts(settings.transactionShortcuts);
    setCategoryStyles(settings.categoryStyles || {});
  };

  const getCategoryIcon = (category: string, type?: TransactionType): string | undefined => {
    const types = type ? [type] : [TransactionType.EXPENSE, TransactionType.INCOME];
    for (const t of types) {
      const icon = categoryStyles[t]?.[category]?.icon;
      if (icon) return icon;
    }
    return undefined;
  };

  // Add custom expense category
  const addCustomExpenseCategory = (category: string) => {
    if (!category) return;
    if (EXPENSE_CATEGORIES.includes(category) || customExpenseCategories.includes(category)) return;
    const updated = [...customExpenseCategories, category];
    setCustomExpenseCategories(updated);
    saveSettings({ customExpenseCategories: updated });
  };

  // Add custom income category
  const addCustomIncomeCategory = (category: string) => {
    if (!category) return;
    if (INCOME_CATEGORIES.includes(category) || customIncomeCategories.includes(category)) return;
    const updated = [...customIncomeCategories, category];
    setCustomIncomeCategories(updated);
    saveSettings({ customIncomeCategories: updated });
  };

  // Delete custom expense category
  const deleteCustomExpenseCategory = (category: string) => {
    const updated = customExpenseCategories.filter(c => c !== category);
    setCustomExpenseCategories(updated);
    saveSettings({ customExpenseCategories: updated });
  };

  // Delete custom income category
  const deleteCustomIncomeCategory = (category: string) => {
    const updated = customIncomeCategories.filter(c => c !== category);
    setCustomIncomeCategories(updated);
    saveSettings({ customIncomeCategories: updated });
  };

  // Add shortcut
  const addShortcut = (shortcut: Omit<TransactionShortcut, 'id'>) => {
    const newShortcut: TransactionShortcut = {
      ...shortcut,
      id: Date.now().toString()
    };
    const updated = [...transactionShortcuts, newShortcut];
    setTransactionShortcuts(updated);
    saveSettings({ transactionShortcuts: updated });
  };

  // Update shortcut
  const updateShortcut = (id: string, updates: Partial<TransactionShortcut>) => {
    const updated = transactionShortcuts.map(s => s.id === id ? { ...s, ...updates } : s);
    setTransactionShortcuts(updated);
    saveSettings({ transactionShortcuts: updated });
  };

  // Delete shortcut
  const deleteShortcut = (id: string) => {
    const updated = transactionShortcuts.filter(s => s.id !== id);
    setTransactionShortcuts(updated);
    saveSettings({ transactionShortcuts: updated });
  };

  // 设置有变动（包括 MCP 新增/改名/删除分类）时马上更新选单
  const signedInSettingsUid = user?.uid;
  useEffect(() => {
    if (!signedInSettingsUid || !isPrivacyKeySet) return;
    return firebaseService.subscribeUserSettings(signedInSettingsUid, applySettings);
  }, [signedInSettingsUid, isPrivacyKeySet]);

  useEffect(() => {
    setIsPrivacyKeySet(encryptionService.isConfigured());
  }, []);

  // 保存隐私密钥并尝试重新加载数据（解密先前无法访问的数据）
  // 密钥先拿云端已有的加密记录核对，对不上就拒绝，避免用错密钥进去后看到空数据、再写入解不开的记录
  const savePrivacyKey = async (key: string): Promise<boolean> => {
    if (user) {
      const check = await firebaseService.checkPrivacyKey(user.uid, key);
      if (check === 'wrong') return false;
      encryptionService.setKey(key);
      // First key of a new account: store the (empty) settings right away, so every other device can check the key against them
      if (check === 'no_data') {
        await firebaseService.createFirstSettings(user.uid);
      }
    }
    encryptionService.setKey(key);
    setIsPrivacyKeySet(true);
    if (user) loadData(user.uid);
    return true;
  };

  // 移除隐私密钥，数据将变回加密锁定状态
  const removePrivacyKey = () => {
    encryptionService.setKey('');
    setIsPrivacyKeySet(false);
    if (user) loadData(user.uid);
  };

  // 显示全局通知弹窗，3秒后自动消失
  const showNotification = (type: 'success' | 'error' | 'info', message: string) => {
    setNotification({ id: Date.now().toString(), type, message });
    setTimeout(() => {
      setNotification(null);
    }, 3000);
  };

  const hideNotification = () => setNotification(null);

  // Is this login a member? A known member's data starts loading at once; the check then only confirms it
  const checkAccount = async (uid: string) => {
    const cached = accountService.cached(uid);
    const startNow = cached?.member === true;
    if (startNow) {
      setAccount(cached);
      setAccountChecked(true);
      loadData(uid);
    }
    let latest: Account | null = cached;
    try {
      latest = await accountService.me(uid);
    } catch (e) {
      console.error('Account check failed', e);
      if (e instanceof AccountApiError && e.status === 401) latest = null;
    }
    if (auth.currentUser?.uid !== uid) return;
    setAccount(latest);
    setAccountChecked(true);
    if (!startNow && (!latest || latest.member)) loadData(uid);
  };

  const refreshAccount = async () => {
    if (!user) return;
    const latest = await accountService.me(user.uid);
    const joined = latest.member && !account?.member;
    setAccount(latest);
    if (joined) loadData(user.uid);
  };

  const hasClaude = account?.owner === true;

  // 监听 Firebase 用户登录状态，并在变更时加载数据
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser && clearPreviousUser(currentUser.uid)) {
        // Someone else used this browser before: start clean, without their key and cached data
        window.location.reload();
        return;
      }
      setUser(currentUser);
      if (currentUser) {
        void checkAccount(currentUser.uid);
      } else {
        setAccount(null);
        setAccountChecked(false);
        // 未登录：清空当前状态，回退到 LocalStorage 模式
        setTransactions([]);
        setStockTransactions([]);
        setBankAccounts([]);
        setBankRecords([]);
        setUserProfile(null);
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  /** 
   * 核心逻辑：自动定期记账系统 (checkRecurringTransactions)
   * 
   * 目的：当用户打开应用时，自动检查是否有“按月重复”的开支（如房租、Spotify订阅）在本月还没记账。
   * 如果发现缺失，系统会自动生成本月的账单，省去手动录入的麻烦。
   */
  const checkRecurringTransactions = async (txs: Transaction[], userId: string | null) => {
    // 日期一律用「YYYY-MM-DD」字符串按本地日期处理。
    // 以前用 new Date(...).toISOString() 转回字符串，在新加坡（UTC+8）会变成前一天，
    // 每个月往前漂一天，漂过月初时还会在同一个月多生成一笔。
    const pad = (n: number) => String(n).padStart(2, '0');
    const today = new Date();
    const thisYear = today.getFullYear();
    const thisMonth = today.getMonth() + 1;           // 1–12
    const currentYm = `${thisYear}-${pad(thisMonth)}`;

    // 按 recurrenceId 把每月重复的流水分组（例如房租系列）
    const recurringGroups: Record<string, Transaction[]> = {};
    txs.forEach(tx => {
      if (tx.recurrenceId && tx.recurrence === 'MONTHLY') {
        if (!recurringGroups[tx.recurrenceId]) recurringGroups[tx.recurrenceId] = [];
        recurringGroups[tx.recurrenceId].push(tx);
      }
    });
    // 每个系列的扣费日：用户最初建立的那一笔（id 等于 recurrenceId）的日期，找不到就用最早一笔
    const anchorDay: Record<string, number> = {};
    txs.forEach(tx => {
      if (!tx.recurrenceId) return;
      const day = Number(tx.date.slice(8, 10));
      if (tx.id === tx.recurrenceId) anchorDay[tx.recurrenceId] = day;
    });

    const newTransactions: Transaction[] = [];

    Object.entries(recurringGroups).forEach(([id, group]) => {
      // 这一系列最后一次记账（字符串比较即可，格式是 YYYY-MM-DD）
      const latest = group.reduce((prev, curr) => (curr.date > prev.date ? curr : prev));

      // 剩余次数已归零就不再生成
      if (latest.recurrenceCount !== undefined && latest.recurrenceCount <= 0) return;

      // 本月已经有一笔就跳过
      if (latest.date.slice(0, 7) >= currentYm) return;

      // 本月扣费日：同一个「几号」，月份不够长就用月底（例如 31 号 → 2 月 28 号）
      const earliest = group.reduce((prev, curr) => (curr.date < prev.date ? curr : prev));
      const day = anchorDay[id] ?? Number(earliest.date.slice(8, 10));
      const lastDay = new Date(thisYear, thisMonth, 0).getDate();
      const date = `${currentYm}-${pad(Math.min(day, lastDay))}`;

      const newCount = latest.recurrenceCount !== undefined ? latest.recurrenceCount - 1 : undefined;
      const isFinished = newCount !== undefined && newCount <= 0;

      newTransactions.push({
        ...latest, // 复制分类、金额、备注等
        id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
        date,
        recurrence: isFinished ? null : 'MONTHLY',
        recurrenceId: id,
        recurrenceCount: newCount,
      });
    });

    // 11. 持久化处理：如果有新生成的账单，则统一保存
    if (newTransactions.length > 0) {
      for (const tx of newTransactions) {
        // 保存到 Firebase（会自动处理加密）
        await firebaseService.addTransaction(userId, tx);
      }
      // 更新内存中的状态，让 UI 立即显示新生成的记录
      setTransactions(prev => [...newTransactions, ...prev]);
      // 给用户发一个通知，告知系统已自动帮他记账了
      showNotification('info', `Generated ${newTransactions.length} recurring transactions.`);
    }
  };

  // 核心功能：统一拉取该用户的所有金融数据
  const loadData = async (userId: string | null) => {
    setDataLoading(true);
    try {
      await loadAllData(userId);
    } finally {
      setDataLoading(false);
    }
  };

  const loadAllData = async (userId: string | null) => {
    const [txs, stxs, banks, recs, profile, settings] = await Promise.all([
      firebaseService.getTransactions(userId),
      firebaseService.getStockTransactions(userId),
      firebaseService.getBankAccounts(userId),
      firebaseService.getBankBalanceRecords(userId),
      firebaseService.getUserProfile(userId),
      firebaseService.getUserSettings(userId)
    ]);

    setTransactions(txs);
    setStockTransactions(stxs);
    setBankAccounts(banks);
    setBankRecords(recs);
    setUserProfile(profile);

    applySettings(settings);

    // 股价和忽略的股息以数据库为准；同一只股票取较新的那份
    const [remotePrices, remoteDismissed] = await Promise.all([
      firebaseService.getMarketData<Record<string, StoredStockPrice>>(userId, 'stockPrices'),
      firebaseService.getMarketData<DismissedDividend[]>(userId, 'dismissedDividends'),
    ]);
    if (remotePrices) {
      setStockPrices(prev => {
        const merged = { ...prev };
        Object.entries(remotePrices).forEach(([sym, entry]) => {
          if (!merged[sym] || (entry.lastUpdated || '') > (merged[sym].lastUpdated || '')) merged[sym] = entry;
        });
        localStorage.setItem('stockPrices', JSON.stringify(merged));
        return merged;
      });
    }
    if (remoteDismissed) {
      setDismissedDividends(prev => {
        const merged = [...remoteDismissed];
        prev.forEach(d => { if (!merged.some(m => m.symbol === d.symbol && m.date === d.date)) merged.push(d); });
        localStorage.setItem('dismissedDividends', JSON.stringify(merged));
        return merged;
      });
    }

    // 加载完成后，检查是否需要生成新的重复账单
    const validTxs = txs.filter(t => !t._decryptionFailed);
    if (validTxs.length > 0) {
      checkRecurringTransactions(validTxs, userId);
    }
  };

  // 更新用户资料（如年龄、体重等，用于计算卡路里）
  const updateUserProfileData = async (data: UserProfile) => {
    await firebaseService.saveUserProfile(user?.uid || null, data);
    setUserProfile(data);
    showNotification('success', 'Profile updated successfully!');
  };

  // 汇率：打开 App、切换货币时立即抓最新；开着时每 30 分钟，或切回这个分页且超过 10 分钟时再抓。
  // 抓不到真实汇率时保留上一次的，并标记 ratesError，不会用写死的旧汇率覆盖。
  const refreshRates = useCallback(async () => {
    const targets = Object.values(Currency).filter(c => c !== baseCurrency);
    setRatesLoading(true);
    try {
      const live = await fetchLiveRates(baseCurrency, targets);
      if (!live) {
        setRatesError(true);
        return;
      }
      const newRates = { ...live.rates, [baseCurrency]: 1 };
      const meta = { asOf: live.asOf, source: live.source, stale: live.stale, base: baseCurrency };
      setExchangeRates(newRates);
      setRatesMeta(meta);
      setRatesError(live.stale);
      localStorage.setItem('exchangeRates', JSON.stringify(newRates));
      localStorage.setItem('exchangeRatesMeta', JSON.stringify(meta));
    } finally {
      setRatesLoading(false);
    }
  }, [baseCurrency]);

  // 后端要登录凭证，所以登录后才开始抓（以 uid 为准，改个人资料不会重抓）
  const signedInUid = user?.uid;
  useEffect(() => {
    if (!signedInUid) return;
    refreshRates();
    const timer = setInterval(refreshRates, 30 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const last = ratesMetaRef.current?.asOf ? Date.parse(ratesMetaRef.current.asOf) : 0;
      if (Date.now() - last > 10 * 60 * 1000) refreshRates();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [refreshRates, signedInUid]);

  // 核心计算逻辑：根据所有买卖记录，实时计算当前的股票持仓数量和平均成本
  useEffect(() => {
    const positions: Record<string, StockPosition> = {};
    // 将流水按时间排序，确保计算顺序正确
    const sortedTxs = [...stockTransactions].sort((a, b) => {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      if (dateA !== dateB) return dateA - dateB;
      // 同一天的交易，先算买入，再算卖出
      if (a.action === StockAction.BUY && b.action !== StockAction.BUY) return -1;
      if (b.action === StockAction.BUY && a.action !== StockAction.BUY) return 1;
      return a.id.localeCompare(b.id);
    });

    sortedTxs.forEach(tx => {
      if (tx._decryptionFailed) return; // 跳过解密失败的记录
      if (!positions[tx.symbol]) {
        const cached = stockPrices[tx.symbol];
        positions[tx.symbol] = {
          symbol: tx.symbol,
          market: normalizeMarket(tx.market),
          quantity: 0,
          averageCost: 0,
          currentPrice: cached ? cached.price : 0,
          lastUpdated: cached ? cached.lastUpdated : undefined,
          priceStatus: cached?.status,
          priceAsOf: cached?.asOf,
          priceNote: cached?.note,
          priceSources: cached?.sources,
          currency: tx.currency
        };
      }
      const pos = positions[tx.symbol];
      if (tx.action === StockAction.BUY) {
        // 计算加权平均成本：(原总成本 + 新成本) / 新总数量
        const totalCost = (pos.averageCost * pos.quantity) + tx.totalAmount;
        pos.quantity += tx.quantity;
        pos.averageCost = pos.quantity > 0 ? totalCost / pos.quantity : 0;
      } else if (tx.action === StockAction.SELL) {
        // 卖出减少库存 (除非标记为仅记录)
        if (!tx.excludeFromHoldings) {
          pos.quantity -= tx.quantity;
          if (pos.quantity < 0) pos.quantity = 0;
        }
      }
    });

    // 仅显示当前仍有库存的股票
    setStockPositions(Object.values(positions).filter(p => p.quantity > 0));
  }, [stockTransactions, stockPrices]);

  /**
   * 股息自动检测任务：
   * 基于用户当前的股票持仓，调用 AI 搜索这些公司最近的派息公告。
   */
  // 这笔派息是否已经记录过。股息通常在派息日（到账）才记，会比除权日晚几个星期：
  // 有派息日就看「除权日前 3 天 ~ 派息日后 21 天」；没有就放宽到除权日后 45 天，
  // 但金额要接近 股数 × 每股股息 ×（1 − 税率），免得把月月派息的下一期当成这一期
  const isDividendLogged = (d: DividendQuote) => {
    const ex = new Date(d.date).getTime();
    const end = d.payDate ? new Date(d.payDate).getTime() + 21 * DAY_MS : ex + 45 * DAY_MS;
    const qty = stockPositions.find(p => p.symbol === d.symbol)?.quantity || 0;
    const expectedNet = qty * d.amount * (1 - (d.taxRate || 0));
    return stockTransactions.some(tx => {
      if (tx._decryptionFailed || tx.symbol !== d.symbol || tx.action !== StockAction.DIVIDEND) return false;
      const t = new Date(tx.date).getTime();
      if (t < ex - 3 * DAY_MS || t > end) return false;
      if (d.payDate || expectedNet <= 0) return true;
      return Math.abs(tx.totalAmount - expectedNet) <= expectedNet * 0.3;
    });
  };

  const checkForDividends = async (force: boolean = false) => {
    if (stockPositions.length === 0) return;
    const lastCheckStr = localStorage.getItem('lastDividendCheck');
    const lastCheckDate = lastCheckStr ? new Date(lastCheckStr) : new Date(0);
    const now = new Date();

    // 每月自动检查一次（年份或月份不同则视为新月份），或通过按钮手动强制检查
    const isNewMonth =
      lastCheckDate.getFullYear() < now.getFullYear() ||
      lastCheckDate.getMonth() < now.getMonth();

    if (force || isNewMonth) {
      try {
        const held = stockPositions.filter(p => p.quantity > 0);
        const { dividends: divs, claudeOk } = await checkRecentDividends(held, hasClaude);
        // Claude didn't take part: the result is the website check alone. Only one notice shows at a
        // time, so this rides along with the result message instead of being its own notice.
        const claudeNote = !claudeOk ? ` ${(TRANSLATIONS[language] as any).dividend_claude_unavailable}` : '';

        if (divs.length > 0) {
          // 过滤掉已手动记录 或 已被用户无视的股息
          const newDivs = divs.filter(d => {
            const wasDismissed = dismissedDividends.some(dis =>
              dis.symbol === d.symbol &&
              Math.abs(new Date(dis.date).getTime() - new Date(d.date).getTime()) <= 3 * DAY_MS
            );
            return !isDividendLogged(d) && !wasDismissed;
          });

          setDetectedDividends(newDivs);
          if (newDivs.length > 0) {
            showNotification('info', `Found ${newDivs.length} new dividends.${claudeNote}`);
          } else if (force) {
            showNotification('info', `${(TRANSLATIONS[language] as any).no_dividends_found}${claudeNote}`);
          }
        } else if (force) {
          showNotification('info', `${(TRANSLATIONS[language] as any).no_dividends_found}${claudeNote}`);
        }
        localStorage.setItem('lastDividendCheck', now.toISOString());
      } catch (e) {
        console.error("Failed to check dividends", e);
        if (force) showNotification('error', (TRANSLATIONS[language] as any).dividend_check_failed);
      }
    }
  };

  useEffect(() => {
    if (stockPositions.length > 0) {
      const t = setTimeout(() => checkForDividends(false), 5000);
      return () => clearTimeout(t);
    }
  }, [stockPositions.length]);

  const handleAuthError = (error: any) => {
    console.error("Auth failed", error);
    if (error.code === 'auth/unauthorized-domain') {
      alert("Domain unauthorized. Check Firebase Console.");
    } else if (error.code !== 'auth/popup-closed-by-user') {
      showNotification('error', error.message);
    }
  };

  // 用户认证：Google 一键登录
  const login = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: any) {
      handleAuthError(error);
    }
  };

  // 用户认证：邮箱注册
  const registerWithEmail = async (email: string, pass: string, name: string) => {
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, pass);
      if (userCredential.user && name) {
        await updateProfile(userCredential.user, { displayName: name });
        setUser({ ...userCredential.user, displayName: name });
      }
    } catch (error: any) {
      handleAuthError(error);
      throw error;
    }
  };

  // 用户认证：邮箱登录
  const loginWithEmail = async (email: string, pass: string) => {
    try {
      await signInWithEmailAndPassword(auth, email, pass);
    } catch (error: any) {
      handleAuthError(error);
      throw error;
    }
  };

  // 用户认证：登出
  const logout = async () => {
    try {
      await signOut(auth);
      setUser(null);
      setTransactions([]);
      setStockTransactions([]);
      setBankAccounts([]);
      setBankRecords([]);
    } catch (error) {
      console.error("Sign out error", error);
    }
  };

  const updateUserProfile = async (name: string, photoURL?: string) => {
    if (!user) return;
    try {
      await updateProfile(user, { displayName: name, photoURL });
      setUser({ ...user, displayName: name, photoURL: photoURL || null });
    } catch (e) {
      console.error(e);
      throw e;
    }
  };

  const updateUserPassword = async (password: string) => {
    if (!user) return;
    try {
      await updatePassword(user, password);
    } catch (e) {
      console.error(e);
      throw e;
    }
  };

  // 汇率转换核心函数：将金额从 'from' 币种转换为 'to' 币种
  const convertAmount = (amount: number, from: Currency, to: Currency): number => {
    if (from === to) return amount;
    const rateFrom = exchangeRates[from] || 1;
    const rateTo = exchangeRates[to] || 1;
    // 先转换为基础货币（1 unit），再转换为目标货币
    const valueInBase = amount / rateFrom;
    return valueInBase * rateTo;
  };

  // --- 常规流水 (Transactions) 操作 ---

  /**
   * 新增交易记录
   * 1. 调用 firebaseService 将数据保存到云端（如果用户已登录，保存前会自动加密）。
   * 2. 更新本地 transactions 状态，将新记录添加到列表顶部，实现 UI 实时更新。
   * 3. 弹出操作成功的通知。
   */
  const addTransaction = async (t: Transaction) => {
    // 保存到数据库，saved 是返回的包含 ID 的记录对象
    const saved = await firebaseService.addTransaction(user?.uid || null, t);
    // 更新本地状态：通过解构赋值将新记录放在最前面
    setTransactions(prev => [saved, ...prev]);
    showNotification('success', 'Transaction added');
  };

  /**
   * 编辑/更新现有交易记录
   * 1. 调用 firebaseService 更新云端或本地存储中的对应数据。
   * 2. 遍历本地 transactions 数组，找到匹配的 ID 并用更新后的对象替换，保持 UI 同步。
   * 3. 弹出更新成功的通知。
   */
  const editTransaction = async (updatedTx: Transaction) => {
    // 在数据库中更新记录内容
    await firebaseService.updateTransaction(user?.uid || null, updatedTx);
    // 更新本地状态：使用 map 函数精准替换被编辑的那一项
    setTransactions(prev => prev.map(t => t.id === updatedTx.id ? updatedTx : t));
    showNotification('success', 'Transaction updated');
  };

  /**
   * 删除单条交易记录
   * 1. 调用 firebaseService 从数据库中移除指定 ID 的文档。
   * 2. 从本地 transactions 数组中过滤掉该记录，从而在界面上立即移除。
   * 3. 弹出删除成功的通知。
   */
  const deleteTransaction = async (id: string) => {
    // 从数据库中彻底删除
    await firebaseService.deleteTransaction(user?.uid || null, id);
    // 更新本地状态：保留所有 ID 不等于目标 ID 的记录
    setTransactions(prev => prev.filter(t => t.id !== id));
    showNotification('success', 'Transaction deleted');
  };

  /**
   * 批量删除交易记录（用于多选删除功能）
   * 1. 调用 firebaseService 的批量删除接口，一次性移除多个文档。
   * 2. 同时从本地数组中过滤掉所有包含在 ids 列表中的项。
   * 3. 弹出提示，告知用户具体删除了多少项。
   */
  const deleteTransactions = async (ids: string[]) => {
    // 批量执行数据库删除操作
    await firebaseService.deleteMultipleTransactions(user?.uid || null, ids);
    // 更新本地状态：过滤掉所有被删除的 ID
    setTransactions(prev => prev.filter(t => !ids.includes(t.id)));
    showNotification('success', `${ids.length} Transactions deleted`);
  };

  // --- 股票交易 (Stock Transactions) 操作 ---
  const addStockTransaction = async (t: StockTransaction) => {
    const saved = await firebaseService.addStockTransaction(user?.uid || null, t);
    setStockTransactions(prev => [saved, ...prev]);

    // 如果记录的是“股息”，则自动在常规流水中增加一条收入，确保收支平衡表准确
    if (t.action === StockAction.DIVIDEND) {
      const dividendTx: Transaction = {
        id: `div-${t.id}`,
        date: t.date,
        amount: t.totalAmount,
        currency: t.currency,
        type: TransactionType.INCOME,
        category: 'Dividend',
        remark: `Dividend from ${t.symbol} (Paid: ${t.date})`,
        tax: t.tax
      };
      const savedDiv = await firebaseService.addTransaction(user?.uid || null, dividendTx);
      setTransactions(prev => [savedDiv, ...prev]);
    }
    showNotification('success', 'Stock record added');
  };

  const editStockTransaction = async (updatedTx: StockTransaction) => {
    await firebaseService.updateStockTransaction(user?.uid || null, updatedTx);
    setStockTransactions(prev => prev.map(t => t.id === updatedTx.id ? updatedTx : t));

    const dividendId = `div-${updatedTx.id}`;
    if (updatedTx.action === StockAction.DIVIDEND) {
      const dividendTx: Transaction = {
        id: dividendId,
        date: updatedTx.date,
        amount: updatedTx.totalAmount,
        currency: updatedTx.currency,
        type: TransactionType.INCOME,
        category: 'Dividend',
        remark: `Dividend from ${updatedTx.symbol} (Paid: ${updatedTx.date})`,
        tax: updatedTx.tax
      };
      const exists = transactions.some(t => t.id === dividendId);
      if (exists) {
        await firebaseService.updateTransaction(user?.uid || null, dividendTx);
        setTransactions(prev => prev.map(t => t.id === dividendId ? dividendTx : t));
      } else {
        const savedDiv = await firebaseService.addTransaction(user?.uid || null, dividendTx);
        setTransactions(prev => [savedDiv, ...prev]);
      }
    } else {
      const exists = transactions.some(t => t.id === dividendId);
      if (exists) {
        await firebaseService.deleteTransaction(user?.uid || null, dividendId);
        setTransactions(prev => prev.filter(t => t.id !== dividendId));
      }
    }
    showNotification('success', 'Stock record updated');
  };

  const deleteStockTransaction = async (id: string) => {
    await firebaseService.deleteStockTransaction(user?.uid || null, id);
    setStockTransactions(prev => prev.filter(t => t.id !== id));
    deleteTransaction(`div-${id}`);
  };

  const deleteStockTransactions = async (ids: string[]) => {
    await firebaseService.deleteMultipleStockTransactions(user?.uid || null, ids);
    const dividendIdsToDelete = ids.map(id => `div-${id}`);
    setStockTransactions(prev => prev.filter(t => !ids.includes(t.id)));
    await firebaseService.deleteMultipleTransactions(user?.uid || null, dividendIdsToDelete);
    setTransactions(prev => prev.filter(t => !dividendIdsToDelete.includes(t.id)));
    showNotification('success', `${ids.length} Stock records deleted`);
  };

  const deleteStockPosition = async (symbol: string) => {
    const txs = stockTransactions.filter(t => t.symbol === symbol);
    const idsToDelete = txs.map(tx => tx.id);
    await deleteStockTransactions(idsToDelete);
  };

  const updateStockCurrentPrice = (symbol: string, price: number, quote?: PriceQuote) => {
    setStockPrices(prev => {
      const entry: StoredStockPrice = { price, lastUpdated: new Date().toISOString() };
      if (quote) {
        entry.status = quote.status;
        entry.asOf = quote.asOf || undefined;
        entry.note = quote.note;
        entry.sources = quote.sources;
      }
      const next = { ...prev, [symbol]: entry };
      localStorage.setItem('stockPrices', JSON.stringify(next));
      // 一次刷新会连续更新多只股票，合并成一次写入
      window.clearTimeout(priceSaveTimer.current);
      priceSaveTimer.current = window.setTimeout(() => {
        if (user) firebaseService.saveMarketData(user.uid, 'stockPrices', next).catch(e => console.error('Failed to save stock prices', e));
      }, 1500);
      return next;
    });
  };

  const clearDetectedDividend = (symbol: string, date: string) => {
    setDetectedDividends(prev => prev.filter(d => !(d.symbol === symbol && d.date === date)));
    // 记下这笔股息，以后检查时不再提醒（数据库 + 本地）
    setDismissedDividends(prev => {
      if (prev.some(d => d.symbol === symbol && d.date === date)) return prev;
      const next = [...prev, { symbol, date }];
      localStorage.setItem('dismissedDividends', JSON.stringify(next));
      if (user) firebaseService.saveMarketData(user.uid, 'dismissedDividends', next).catch(e => console.error('Failed to save dismissed dividends', e));
      return next;
    });
  };

  const clearAllDetectedDividends = () => {
    setDetectedDividends([]);
  };

  // --- 银行账户 (Bank Accounts) 操作 ---
  const addBankAccount = async (account: BankAccount) => {
    await firebaseService.addBankAccount(user?.uid || null, account);
    let isUpdate = false;
    setBankAccounts(prev => {
      const idx = prev.findIndex(b => b.id === account.id);
      if (idx !== -1) {
        // 更新现有账户
        isUpdate = true;
        const updated = [...prev];
        updated[idx] = account;
        return updated;
      }
      // 新增账户
      return [...prev, account];
    });
    showNotification('success', isUpdate ? 'Bank account updated' : 'Bank account added');
  };

  const deleteBankAccount = async (id: string) => {
    await firebaseService.deleteBankAccount(user?.uid || null, id);
    setBankAccounts(prev => prev.filter(b => b.id !== id));
    showNotification('success', 'Bank account deleted');
  };

  const deleteBankAccounts = async (ids: string[]) => {
    await firebaseService.deleteMultipleBankAccounts(user?.uid || null, ids);
    setBankAccounts(prev => prev.filter(b => !ids.includes(b.id)));
    showNotification('success', `${ids.length} Bank accounts deleted`);
  };

  // 更新某月的银行余额快照
  const updateBankBalance = async (record: BankBalanceRecord) => {
    await firebaseService.updateBankBalanceRecord(user?.uid || null, record);
    setBankRecords(prev => {
      const filtered = prev.filter(r => !(r.bankId === record.bankId && r.month === record.month));
      return [...filtered, record];
    });
    showNotification('success', 'Balance updated');
  };

  const getBankBalance = (bankId: string, month: string): number => {
    const rec = bankRecords.find(r => r.bankId === bankId && r.month === month);
    return rec ? rec.balance : 0;
  };

  return (
    <AppContext.Provider value={{
      user, userProfile, updateUserProfileData,
      loading, dataLoading,
      login, registerWithEmail, loginWithEmail, logout,
      updateUserProfile, updateUserPassword,
      account, accountChecked, refreshAccount, hasClaude,
      language, setLanguage,
      theme, toggleTheme,
      baseCurrency, setBaseCurrency,
      exchangeRates, ratesMeta, ratesLoading, ratesError, refreshRates, convertAmount,
      transactions, addTransaction, editTransaction, deleteTransaction, deleteTransactions,
      stockTransactions, addStockTransaction, editStockTransaction, deleteStockTransaction, deleteStockTransactions, deleteStockPosition,
      stockPositions, stockPrices, updateStockCurrentPrice,
      detectedDividends, checkForDividends, clearDetectedDividend, clearAllDetectedDividends,
      bankAccounts, bankRecords, addBankAccount, deleteBankAccount, deleteBankAccounts, updateBankBalance, getBankBalance,
      isPrivacyKeySet, savePrivacyKey, removePrivacyKey,
      notification, showNotification, hideNotification,
      customExpenseCategories, customIncomeCategories, categoryStyles, getCategoryIcon,
      addCustomExpenseCategory, addCustomIncomeCategory,
      deleteCustomExpenseCategory, deleteCustomIncomeCategory,
      transactionShortcuts, addShortcut, updateShortcut, deleteShortcut
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useAppContext must be used within AppProvider');
  return context;
};