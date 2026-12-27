// 导入 Firebase 配置和各种 Firestore 操作方法
import { auth } from '../firebaseConfig';
import { db, collection, getDocs, doc, deleteDoc, query, setDoc, writeBatch, getDoc, limit, onSnapshot, Unsubscribe } from './dbClient';
import { Transaction, StockTransaction, BankAccount, BankBalanceRecord, TransactionType, StockAction, Currency, UserProfile, UserSettings } from '../types';

import { encryptionService } from './encryptionService';

// Per-user documents under users/{uid}/marketData (stored encrypted like everything else)
type MarketDataDoc = 'stockPrices' | 'dismissedDividends' | 'inflationItems' | 'inflationCheck';

// 定义在本地存储（LocalStorage）中备份数据的 Key 名，用于用户未登录时使用
const LS_TRANSACTIONS = 'transactions';
const LS_STOCKS = 'stockTransactions';
const LS_BANKS = 'bankAccounts';
const LS_BANK_RECORDS = 'bankRecords';
const LS_USER_PROFILE = 'userProfile';

// 核心功能：在保存数据前，如果有开启隐私密钥，则将敏感字段加密
export const preparePayload = (data: any, alwaysVisibleKeys: string[]) => {
  // 复制一份数据，避免修改原始对象
  const cleanData = { ...data };

  // 1. 确保图片数据永远不会保存到数据库（节省带宽和存储）
  if (cleanData.images) {
    delete cleanData.images;
  }
  // 删除用于前端逻辑的特殊字段
  delete cleanData._decryptionFailed;

  // 如果没有配置隐私密钥，直接返回普通数据
  if (!encryptionService.isConfigured()) return cleanData;

  const visible: any = {};   // 存放不需要加密的公开字段（如 ID、日期等用于排序的字段）
  const sensitive: any = {}; // 存放需要加密的私密字段

  // 遍历数据，将字段分类
  Object.keys(cleanData).forEach(key => {
    if (alwaysVisibleKeys.includes(key)) {
      visible[key] = cleanData[key];
    } else {
      sensitive[key] = cleanData[key];
    }
  });

  // 调用加密服务
  const encrypted = encryptionService.encrypt(sensitive);

  // 重要：如果开启了隐私密钥但加密失败，直接报错，防止泄露明文
  if (!encrypted) {
    throw new Error("Encryption failed. Data was not saved to protect your privacy. Please check your Privacy Key settings.");
  }

  // 返回：公开字段 + 加密后的数据块
  return { ...visible, encryptedData: encrypted };
};

// 核心功能：在读取数据后，如果数据是加密的，尝试用密钥解密
const settingsFromData = (data: Partial<UserSettings>): UserSettings => ({
  customExpenseCategories: data.customExpenseCategories || [],
  customIncomeCategories: data.customIncomeCategories || [],
  transactionShortcuts: data.transactionShortcuts || [],
  categoryStyles: data.categoryStyles || {},
});

export const parsePayload = (docData: any): any => {
  if (docData.encryptedData) {
    // 尝试解密
    const decrypted = encryptionService.decrypt(docData.encryptedData);
    if (decrypted) {
      // 解密成功：将解密出的敏感数据合并回对象中
      const { encryptedData, ...visible } = docData;
      return { ...visible, ...decrypted };
    } else {
      // 解密失败（通常是密钥不对）：返回带有锁定标识的默认显示内容
      const { encryptedData, ...visible } = docData;
      return {
        ...visible,
        _decryptionFailed: true,

        // 设置这些默认值，防止页面渲染时因为拿不到金额等字段而崩溃
        remark: "🔒 Encrypted Data",
        category: "Locked",
        name: "Locked Item",

        date: visible.date || '1970-01-01',
        type: visible.type || TransactionType.EXPENSE,
        amount: 0,
        currency: visible.currency || Currency.MYR,

        symbol: visible.symbol || 'LOCKED',
        action: visible.action || StockAction.BUY,
        quantity: 0,
        pricePerShare: 0,
        totalAmount: 0,
        costBasis: 0,
        fees: 0,

        balance: 0,
        tax: 0,
        calories: 0
      };
    }
  }
  // 如果数据本身没加密，直接返回（或者补充缺失的默认字段）
  return {
    ...docData,
    costBasis: docData.costBasis || 0,
    fees: docData.fees || 0
  };
};

export const firebaseService = {
  // 辅助函数：根据登录状态决定火狐数据库的路径
  getCollectionPath(userId: string | null, collectionName: string) {
    if (userId) {
      // 安全检查：防止代码逻辑漏洞导致访问其他用户的文件夹
      const currentUser = auth.currentUser;
      if (currentUser && currentUser.uid !== userId) {
        console.error(`SECURITY ALERT: Unauthorized access attempt. Logged in as ${currentUser.uid}, but requested data for ${userId}.`);
        throw new Error("Security Violation: You can only access your own data.");
      }
      // 返回形如 users/用户ID/transactions 的路径
      return `users/${userId}/${collectionName}`;
    }
    return null; // 如果未登录，返回空，后续逻辑将使用本地存储
  },

  // --- 用户个人资料操作 ---
  async saveUserProfile(userId: string | null, profile: UserProfile): Promise<void> {
    if (userId && db) {
      await setDoc(doc(db, `users/${userId}/profile`, 'main'), profile);
    } else {
      localStorage.setItem(LS_USER_PROFILE, JSON.stringify(profile));
    }
  },

  async getUserProfile(userId: string | null): Promise<UserProfile | null> {
    if (userId && db) {
      try {
        const docSnap = await getDoc(doc(db, `users/${userId}/profile`, 'main'));
        if (docSnap.exists()) {
          return docSnap.data() as unknown as UserProfile;
        }
      } catch (e) {
        console.error("Failed to load profile", e);
      }
      return null;
    } else {
      const saved = localStorage.getItem(LS_USER_PROFILE);
      return saved ? JSON.parse(saved) : null;
    }
  },

  // 解锁时核对隐私密钥：拿云端已有的几条加密记录试解。
  // 'ok' 能解开；'wrong' 有加密记录但一条都解不开；'no_data' 还没有加密记录（新账号，任何密钥都可用）
  async checkPrivacyKey(userId: string, key: string): Promise<'ok' | 'wrong' | 'no_data'> {
    const samples: string[] = [];
    const settingsSnap = await getDoc(doc(db, `users/${userId}/settings`, 'main'));
    const settingsCipher = settingsSnap.exists() ? settingsSnap.data().encryptedData : undefined;
    if (typeof settingsCipher === 'string') samples.push(settingsCipher);
    for (const name of ['transactions', 'stocks', 'bankAccounts']) {
      const path = this.getCollectionPath(userId, name);
      if (!path) continue;
      const snapshot = await getDocs(query(collection(db, path), limit(5)));
      snapshot.docs.forEach(d => {
        const cipher = d.data().encryptedData;
        if (typeof cipher === 'string') samples.push(cipher);
      });
    }
    if (samples.length === 0) return 'no_data';
    return samples.some(c => encryptionService.canDecrypt(c, key)) ? 'ok' : 'wrong';
  },

  // --- 交易 (Transactions) 相关的增删改查 ---
  async getTransactions(userId: string | null): Promise<Transaction[]> {
    const path = this.getCollectionPath(userId, 'transactions');
    if (path && db) {
      try {
        // 从云端拉取所有文档
        const snapshot = await getDocs(collection(db, path));
        const transactions = snapshot.docs.map(doc => {
          const raw = { id: doc.id, ...doc.data() };
          // 处理每一行数据：如果是加密的，尝试解密
          return parsePayload(raw) as Transaction;
        });
        // 按日期倒序排序（最新的在最上面）
        return transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      } catch (e: any) {
        if (e.code === 'permission-denied') {
          console.error("PERMISSION DENIED: Check Firestore Rules in Firebase Console.");
        }
        console.error("Firebase Fetch Error", e);
        return [];
      }
    } else {
      // 未登录时，从本地存储读取
      const saved = localStorage.getItem(LS_TRANSACTIONS);
      return saved ? JSON.parse(saved) : [];
    }
  },

  async addTransaction(userId: string | null, t: Transaction): Promise<Transaction> {
    const path = this.getCollectionPath(userId, 'transactions');
    if (path && db) {
      // 保存前：对数据进行加密处理（只有 id 保持明文）
      const payload = preparePayload(t, ['id']);
      await setDoc(doc(db, path, t.id), payload);
      return t;
    } else {
      // 未登录情况：保存到本地存储
      const current = await this.getTransactions(null);
      // 同时剔除图片，防止 LocalStorage 空间不足
      const { images, ...safeTx } = t;
      const updated = [safeTx, ...current];
      localStorage.setItem(LS_TRANSACTIONS, JSON.stringify(updated));
      return safeTx as Transaction;
    }
  },

  async updateTransaction(userId: string | null, t: Transaction): Promise<void> {
    const path = this.getCollectionPath(userId, 'transactions');
    if (path && db) {
      const { id, ...data } = t;
      // 更新前：同样需要对内容进行加密
      const payload = preparePayload(t, ['id']);
      await setDoc(doc(db, path, id), payload);
    } else {
      const current = await this.getTransactions(null);
      // 剔除图片数据进行保存
      const { images, ...safeTx } = t;
      const updated = current.map(curr => curr.id === t.id ? safeTx as Transaction : curr);
      localStorage.setItem(LS_TRANSACTIONS, JSON.stringify(updated));
    }
  },

  async deleteTransaction(userId: string | null, id: string): Promise<void> {
    const path = this.getCollectionPath(userId, 'transactions');
    if (path && db) {
      await deleteDoc(doc(db, path, id));
    } else {
      const current = await this.getTransactions(null);
      const updated = current.filter(t => t.id !== id);
      localStorage.setItem(LS_TRANSACTIONS, JSON.stringify(updated));
    }
  },

  async deleteMultipleTransactions(userId: string | null, ids: string[]): Promise<void> {
    const path = this.getCollectionPath(userId, 'transactions');
    if (path && db) {
      const batch = writeBatch(db);
      ids.forEach(id => {
        batch.delete(doc(db, path, id));
      });
      await batch.commit();
    } else {
      const current = await this.getTransactions(null);
      const updated = current.filter(t => !ids.includes(t.id));
      localStorage.setItem(LS_TRANSACTIONS, JSON.stringify(updated));
    }
  },

  // --- Stocks ---
  async getStockTransactions(userId: string | null): Promise<StockTransaction[]> {
    const path = this.getCollectionPath(userId, 'stocks');
    if (path && db) {
      try {
        // Fetch all docs (cannot orderBy date on server if encrypted)
        const snapshot = await getDocs(collection(db, path));
        const txs = snapshot.docs.map(doc => {
          const raw = { id: doc.id, ...doc.data() };
          return parsePayload(raw) as StockTransaction;
        });
        // Sort client-side
        return txs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      } catch (e) {
        console.error("Firebase Stock Fetch Error", e);
        return [];
      }
    } else {
      const saved = localStorage.getItem(LS_STOCKS);
      return saved ? JSON.parse(saved) : [];
    }
  },

  async addStockTransaction(userId: string | null, t: StockTransaction): Promise<StockTransaction> {
    const path = this.getCollectionPath(userId, 'stocks');
    if (path && db) {
      // Encrypt EVERYTHING except ID
      const payload = preparePayload(t, ['id']);
      await setDoc(doc(db, path, t.id), payload);
      return t;
    } else {
      const current = await this.getStockTransactions(null);
      const updated = [t, ...current];
      localStorage.setItem(LS_STOCKS, JSON.stringify(updated));
      return t;
    }
  },

  async updateStockTransaction(userId: string | null, t: StockTransaction): Promise<void> {
    const path = this.getCollectionPath(userId, 'stocks');
    if (path && db) {
      // Encrypt EVERYTHING except ID
      const payload = preparePayload(t, ['id']);
      await setDoc(doc(db, path, t.id), payload);
    } else {
      const current = await this.getStockTransactions(null);
      const updated = current.map(curr => curr.id === t.id ? t : curr);
      localStorage.setItem(LS_STOCKS, JSON.stringify(updated));
    }
  },

  async deleteStockTransaction(userId: string | null, id: string): Promise<void> {
    const path = this.getCollectionPath(userId, 'stocks');
    if (path && db) {
      await deleteDoc(doc(db, path, id));
    } else {
      const current = await this.getStockTransactions(null);
      const updated = current.filter(t => t.id !== id);
      localStorage.setItem(LS_STOCKS, JSON.stringify(updated));
    }
  },

  async deleteMultipleStockTransactions(userId: string | null, ids: string[]): Promise<void> {
    const stockPath = this.getCollectionPath(userId, 'stocks');
    const financePath = this.getCollectionPath(userId, 'transactions');
    if (stockPath && financePath && db) {
      const batch = writeBatch(db);
      ids.forEach(id => {
        batch.delete(doc(db, stockPath, id));
        batch.delete(doc(db, financePath, `div-${id}`)); // Also delete associated dividend income
      });
      await batch.commit();
    } else {
      const currentStocks = await this.getStockTransactions(null);
      const updatedStocks = currentStocks.filter(t => !ids.includes(t.id));
      localStorage.setItem(LS_STOCKS, JSON.stringify(updatedStocks));

      const currentFinance = await this.getTransactions(null);
      const dividendIds = ids.map(id => `div-${id}`);
      const updatedFinance = currentFinance.filter(t => !dividendIds.includes(t.id));
      localStorage.setItem(LS_TRANSACTIONS, JSON.stringify(updatedFinance));
    }
  },

  // --- Bank Accounts ---
  async getBankAccounts(userId: string | null): Promise<BankAccount[]> {
    const path = this.getCollectionPath(userId, 'bankAccounts');
    if (path && db) {
      try {
        const snapshot = await getDocs(collection(db, path));
        return snapshot.docs.map(doc => {
          const raw = { id: doc.id, ...doc.data() };
          return parsePayload(raw) as BankAccount;
        });
      } catch (e) { return []; }
    } else {
      const saved = localStorage.getItem(LS_BANKS);
      return saved ? JSON.parse(saved) : [];
    }
  },

  async addBankAccount(userId: string | null, account: BankAccount): Promise<void> {
    const path = this.getCollectionPath(userId, 'bankAccounts');
    if (path && db) {
      const payload = preparePayload(account, ['id']); // Only ID visible
      await setDoc(doc(db, path, account.id), payload);
    } else {
      const current = await this.getBankAccounts(null);
      // Check if exists (edit mode) or new
      const index = current.findIndex(b => b.id === account.id);
      if (index !== -1) {
        current[index] = account;
        localStorage.setItem(LS_BANKS, JSON.stringify(current));
      } else {
        localStorage.setItem(LS_BANKS, JSON.stringify([...current, account]));
      }
    }
  },

  async deleteBankAccount(userId: string | null, id: string): Promise<void> {
    const path = this.getCollectionPath(userId, 'bankAccounts');
    if (path && db) {
      await deleteDoc(doc(db, path, id));
    } else {
      const current = await this.getBankAccounts(null);
      localStorage.setItem(LS_BANKS, JSON.stringify(current.filter(b => b.id !== id)));
    }
  },

  async deleteMultipleBankAccounts(userId: string | null, ids: string[]): Promise<void> {
    const path = this.getCollectionPath(userId, 'bankAccounts');
    if (path && db) {
      const batch = writeBatch(db);
      ids.forEach(id => {
        batch.delete(doc(db, path, id));
      });
      await batch.commit();
    } else {
      const current = await this.getBankAccounts(null);
      localStorage.setItem(LS_BANKS, JSON.stringify(current.filter(b => !ids.includes(b.id))));
    }
  },

  // --- Bank Balance Records ---
  async getBankBalanceRecords(userId: string | null): Promise<BankBalanceRecord[]> {
    const path = this.getCollectionPath(userId, 'bankRecords');
    if (path && db) {
      try {
        const snapshot = await getDocs(collection(db, path));
        return snapshot.docs.map(doc => {
          const raw = { id: doc.id, ...doc.data() };
          return parsePayload(raw) as BankBalanceRecord;
        });
      } catch (e) { return []; }
    } else {
      const saved = localStorage.getItem(LS_BANK_RECORDS);
      return saved ? JSON.parse(saved) : [];
    }
  },

  async updateBankBalanceRecord(userId: string | null, record: BankBalanceRecord): Promise<void> {
    const path = this.getCollectionPath(userId, 'bankRecords');
    if (path && db) {
      const payload = preparePayload(record, ['id']); // Only ID visible
      await setDoc(doc(db, path, record.id), payload);
    } else {
      const current = await this.getBankBalanceRecords(null);
      const filtered = current.filter(r => !(r.bankId === record.bankId && r.month === record.month));
      localStorage.setItem(LS_BANK_RECORDS, JSON.stringify([...filtered, record]));
    }
  },

  // --- User Settings (Categories & Shortcuts) ---
  // --- 行情数据（股价、已忽略的股息），存在 users/{uid}/marketData/{docId}，各设备共用 ---
  async getMarketData<T>(userId: string | null, docId: MarketDataDoc): Promise<T | null> {
    if (!userId || !db) return null;
    try {
      const snap = await getDoc(doc(db, `users/${userId}/marketData`, docId));
      if (!snap.exists()) return null;
      const data = parsePayload({ id: snap.id, ...snap.data() });
      // 密钥对不上时读不出内容，当作没有，以免拿空数据覆盖本地
      return data._decryptionFailed ? null : (data.value as T);
    } catch (e) {
      console.error(`Failed to load market data ${docId}`, e);
      return null;
    }
  },

  async saveMarketData(userId: string | null, docId: MarketDataDoc, value: unknown): Promise<void> {
    if (!userId || !db) return;
    const payload = preparePayload({ id: docId, value }, ['id']);
    await setDoc(doc(db, `users/${userId}/marketData`, docId), payload);
  },

  async saveUserSettings(userId: string | null, settings: UserSettings): Promise<void> {
    if (userId && db) {
      // Encrypt the entire settings object
      const payload = preparePayload({ ...settings, id: 'main' }, ['id']);
      await setDoc(doc(db, `users/${userId}/settings`, 'main'), payload);
    } else {
      localStorage.setItem('customExpenseCategories', JSON.stringify(settings.customExpenseCategories));
      localStorage.setItem('customIncomeCategories', JSON.stringify(settings.customIncomeCategories));
      localStorage.setItem('transactionShortcuts', JSON.stringify(settings.transactionShortcuts));
    }
  },

  /** First key of a new account: a settings record encrypted with it lets every other device check the key. Never overwrites. */
  async createFirstSettings(userId: string): Promise<void> {
    if ((await getDoc(doc(db, `users/${userId}/settings`, 'main'))).exists()) return;
    await this.saveUserSettings(userId, { customExpenseCategories: [], customIncomeCategories: [], transactionShortcuts: [] });
  },

  // Live updates of settings/main, so categories added elsewhere (e.g. through myai-life-mcp) show up at once.
  // Calls onChange only with settings that decrypted correctly.
  subscribeUserSettings(userId: string, onChange: (settings: UserSettings) => void): Unsubscribe {
    return onSnapshot(doc(db, `users/${userId}/settings`, 'main'), snap => {
      if (!snap.exists()) return;
      const data = parsePayload({ id: snap.id, ...snap.data() });
      if (data._decryptionFailed) return;
      onChange(settingsFromData(data));
    }, e => console.error('Settings listener failed', e));
  },

  async getUserSettings(userId: string | null): Promise<UserSettings> {
    const defaultSettings: UserSettings = {
      customExpenseCategories: [],
      customIncomeCategories: [],
      transactionShortcuts: []
    };

    if (userId && db) {
      try {
        const docSnap = await getDoc(doc(db, `users/${userId}/settings`, 'main'));
        if (docSnap.exists()) {
          const raw = { id: docSnap.id, ...docSnap.data() };
          const data = parsePayload(raw);
          return settingsFromData(data);
        }
      } catch (e) {
        console.error("Failed to load user settings", e);
      }
      return defaultSettings;
    } else {
      const exp = localStorage.getItem('customExpenseCategories');
      const inc = localStorage.getItem('customIncomeCategories');
      const shortcuts = localStorage.getItem('transactionShortcuts');
      return {
        customExpenseCategories: exp ? JSON.parse(exp) : [],
        customIncomeCategories: inc ? JSON.parse(inc) : [],
        transactionShortcuts: shortcuts ? JSON.parse(shortcuts) : []
      };
    }
  }
};