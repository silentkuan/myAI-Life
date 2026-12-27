
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';
import { Currency, BankAccount, BankBalanceRecord } from '../types';
import { Landmark, Plus, Trash2, Save, X, ChevronLeft, ChevronRight, TrendingUp, TrendingDown, Calendar, LineChart as LineChartIcon, BarChart3, ChevronUp, ChevronDown, Lock, Loader2, Info, Search, Calculator, CheckSquare, Square, Pencil, Filter } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import ConfirmationModal from '../components/ConfirmationModal';
import DrillDownModal, { DrillDownItem } from '../components/DrillDownModal';
import CalculatorModal from '../components/CalculatorModal';
import Fab from '../components/Fab';
import FloatingDelete from '../components/FloatingDelete';
import { useQuickAdd } from '../utils/useQuickAdd';

const BankPage: React.FC = () => {
    // 从全局上下文中获取银行业务相关的数据和操作方法
    const {
        bankAccounts, bankRecords, addBankAccount, deleteBankAccount, deleteBankAccounts, updateBankBalance, getBankBalance,
        language, baseCurrency, convertAmount, isPrivacyKeySet, showNotification
    } = useAppContext();
    const t = TRANSLATIONS[language]; // 当前语言的翻译对象

    // 状态管理
    const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7)); // 当前选中的月份 (YYYY-MM)
    const [isModalOpen, setIsModalOpen] = useState(false); // 控制添加银行账号模态框
    const [isSubmitting, setIsSubmitting] = useState(false); // 提交保存状态
    const [isDeleting, setIsDeleting] = useState(false); // 删除状态

    // 报表选定的月份范围 (默认最近6个月)
    const [startMonth, setStartMonth] = useState(() => {
        const d = new Date();
        d.setMonth(d.getMonth() - 6);
        return d.toISOString().slice(0, 7);
    });
    // 设置结束月份的状态管理，默认为当前月份
    const [endMonth, setEndMonth] = useState(new Date().toISOString().slice(0, 7));
    
    const [showReports, setShowReports] = useState(true); // 是否显示趋势图表

    // Multi-term bank search state — searches bank name and type
    const [searchTerms, setSearchTerms] = useState<string[]>(() => {
        const saved = localStorage.getItem('bank_search_terms');
        return saved ? JSON.parse(saved) : [];
    });
    const [searchInput, setSearchInput] = useState('');
    const [searchMode, setSearchMode] = useState<'AND' | 'OR'>(() =>
        (localStorage.getItem('bank_search_mode') as 'AND' | 'OR') || 'OR'
    );
    const searchInputRef = useRef<HTMLInputElement>(null);

    // Account type multi-select filter
    const [filterBankTypes, setFilterBankTypes] = useState<string[]>(() => {
        const saved = localStorage.getItem('bank_types');
        return saved ? JSON.parse(saved) : [];
    });
    const [showBankTypeFilter, setShowBankTypeFilter] = useState(false);

    // 多选货币过滤状态
    const [filterCurrencies, setFilterCurrencies] = useState<Currency[]>(() => {
        const saved = localStorage.getItem('bank_currencies');
        return saved ? JSON.parse(saved) : [];
    });

    useEffect(() => { localStorage.setItem('bank_search_terms', JSON.stringify(searchTerms)); }, [searchTerms]);
    useEffect(() => { localStorage.setItem('bank_search_mode', searchMode); }, [searchMode]);
    useEffect(() => { localStorage.setItem('bank_types', JSON.stringify(filterBankTypes)); }, [filterBankTypes]);
    useEffect(() => { localStorage.setItem('bank_currencies', JSON.stringify(filterCurrencies)); }, [filterCurrencies]);

    const addSearchTerm = (term: string) => {
        const trimmed = term.trim().toLowerCase();
        if (trimmed && !searchTerms.map(t => t.toLowerCase()).includes(trimmed)) {
            setSearchTerms(prev => [...prev, term.trim()]);
        }
        setSearchInput('');
    };

    const removeSearchTerm = (index: number) => {
        setSearchTerms(prev => prev.filter((_, i) => i !== index));
    };

    const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            addSearchTerm(searchInput);
        } else if (e.key === 'Backspace' && searchInput === '' && searchTerms.length > 0) {
            setSearchTerms(prev => prev.slice(0, -1));
        }
    };
    const [showCurrencyFilter, setShowCurrencyFilter] = useState(false);

    // 批量删除选中的 ID 集合
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [draggingBankId, setDraggingBankId] = useState<string | null>(null);

    // 钻取弹出框配置 (用于查看余额组合或增长构成)
    const [drillDownConfig, setDrillDownConfig] = useState<{
        isOpen: boolean;
        title: string;
        items: DrillDownItem[];
        total: number;
        unit: string;
    }>({ isOpen: false, title: '', items: [], total: 0, unit: '' });

    // 计算器状态 (type 决定是给模态框输入初始值还是直接更新列表项)
    const [calcState, setCalcState] = useState<{ isOpen: boolean, targetId: string | null, type: 'modal_input' | 'list_update', initialValue: string }>({
        isOpen: false, targetId: null, type: 'modal_input', initialValue: ''
    });

    // 新增银行账号的临时表单数据
    const [bankName, setBankName] = useState('');
    const [bankType, setBankType] = useState('Savings');
    const [bankCurrency, setBankCurrency] = useState<Currency>(baseCurrency);
    const [initialBalance, setInitialBalance] = useState('');

    // 通用确认模态框配置
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        isDestructive: false,
        confirmLabel: 'Confirm',
        isLoading: false
    });

    // 打开添加账号的模态框并重置表单
    // 手机底部导航的「+」
    useQuickAdd(() => openAddModal());

    const openAddModal = () => {
        setBankName('');
        setBankType('Savings');
        setBankCurrency(baseCurrency);
        setInitialBalance('');
        setIsModalOpen(true);
    };

    // 保存前的确认处理
    const handleSaveSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setConfirmModal({
            isOpen: true,
            title: t.add_bank,
            message: t.confirm_add_bank,
            onConfirm: processSave,
            isDestructive: false,
            confirmLabel: t.save,
            isLoading: false
        });
    };

    // 实际执行保存逻辑
    const processSave = async () => {
        setIsSubmitting(true);
        try {
            const bankId = Date.now().toString();

            // 查找当前最大的 order 以便追加到最后
            const maxOrder = Math.max(...bankAccounts.map(b => b.order || 0), -1);

            const newBank: BankAccount = {
                id: bankId,
                name: bankName,
                type: bankType,
                currency: bankCurrency,
                order: maxOrder + 1
            };

            await addBankAccount(newBank); // 调用全局方法保存账号

            // 如果设置了初始余额，则更新对应月份的余额记录
            if (initialBalance !== '') {
                const bal = parseFloat(initialBalance);
                if (!isNaN(bal)) {
                    await updateBankBalance({
                        id: `${bankId}-${selectedMonth}`,
                        bankId: bankId,
                        month: selectedMonth,
                        balance: bal
                    });
                }
            }

            setIsModalOpen(false);
            setConfirmModal(prev => ({ ...prev, isOpen: false }));
        } catch (e) {
            showNotification('error', t.error_save_bank);
        } finally {
            setIsSubmitting(false);
        }
    };

    const autoScrollDuringDrag = (clientY: number) => {
        const edge = 96;
        const maxSpeed = 28;
        if (clientY > window.innerHeight - edge) {
            window.scrollBy({ top: Math.ceil(((clientY - (window.innerHeight - edge)) / edge) * maxSpeed) });
        } else if (clientY < edge) {
            window.scrollBy({ top: -Math.ceil(((edge - clientY) / edge) * maxSpeed) });
        }
    };

    // 通过拖拽调整银行账号排序顺序
    const handleDropBank = async (targetId: string) => {
        if (!draggingBankId || draggingBankId === targetId || !isPrivacyKeySet) return;
        const currentList = filteredBanks;
        const fromIndex = currentList.findIndex(b => b.id === draggingBankId);
        const toIndex = currentList.findIndex(b => b.id === targetId);
        if (fromIndex === -1 || toIndex === -1) return;

        const reordered = [...currentList];
        const [moved] = reordered.splice(fromIndex, 1);
        reordered.splice(toIndex, 0, moved);

        await Promise.all(reordered.map((bank, order) => addBankAccount({ ...bank, order })));
    };

    // 删除单个账号的逻辑
    const handleDeleteBank = (id: string) => {
        if (!isPrivacyKeySet) return; // 必须解锁才能操作
        setConfirmModal({
            isOpen: true,
            title: t.delete,
            message: t.delete_bank_confirm,
            onConfirm: async () => {
                setIsDeleting(true);
                try {
                    await deleteBankAccount(id);
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                } finally {
                    setIsDeleting(false);
                }
            },
            isDestructive: true,
            confirmLabel: t.delete,
            isLoading: false
        });
    };

    // 批量删除处理
    const handleBulkDelete = () => {
        if (selectedIds.size === 0 || !isPrivacyKeySet) return;
        setConfirmModal({
            isOpen: true,
            title: t.delete_multiple_banks_title,
            message: t.delete_multiple_banks_msg,
            onConfirm: async () => {
                setIsDeleting(true);
                try {
                    await deleteBankAccounts(Array.from(selectedIds)); // 调用批量删除方法
                    setSelectedIds(new Set()); // 清空选择
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                } finally {
                    setIsDeleting(false);
                }
            },
            isDestructive: true,
            confirmLabel: `${t.delete} ${selectedIds.size}`,
            isLoading: false
        });
    };

    // 切换单个项目的选择状态 (用于批量删除)
    const toggleSelection = (id: string) => {
        const newSet = new Set(selectedIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedIds(newSet);
    };

    // 切换货币过滤项
    const toggleCurrencyFilter = (curr: Currency) => {
        setFilterCurrencies(prev => {
            if (prev.includes(curr)) return prev.filter(c => c !== curr);
            return [...prev, curr];
        });
    };

    // 更新特定银行在选定月份的余额记录
    const handleBalanceChange = async (bankId: string, amountStr: string) => {
        if (!isPrivacyKeySet) return;
        const balance = parseFloat(amountStr);
        if (isNaN(balance)) return;

        const record: BankBalanceRecord = {
            id: `${bankId}-${selectedMonth}`,
            bankId,
            month: selectedMonth,
            balance
        };
        await updateBankBalance(record);
    };

    // 打开计算器并记录回填目标
    const handleOpenCalculator = (type: 'modal_input' | 'list_update', targetId: string | null, value: string | number) => {
        setCalcState({
            isOpen: true,
            targetId,
            type,
            initialValue: value ? String(value) : '0'
        });
    };

    // 计算器确认后的回填处理
    const handleCalculatorConfirm = (val: string) => {
        if (calcState.type === 'modal_input') {
            setInitialBalance(val); // 回填至新增弹窗的输入框
        } else if (calcState.type === 'list_update' && calcState.targetId) {
            handleBalanceChange(calcState.targetId, val); // 直接触发余额更新
        }
    };

    // 切换选定的月份 (delta 为月偏移量)
    const changeMonth = (delta: number) => {
        const date = new Date(selectedMonth + '-01');
        date.setMonth(date.getMonth() + delta);
        setSelectedMonth(date.toISOString().slice(0, 7));
    };

    // 根据搜索关键词和货币过滤条件生成的银行列表
    const filteredBanks = useMemo(() => {
        return bankAccounts
            .filter(bank => {
                const searchableText = `${bank.name || ''} ${bank.type || ''}`.toLowerCase();
                const matchesSearch = searchTerms.length === 0 || (
                    searchMode === 'AND'
                        ? searchTerms.every(term => searchableText.includes(term.toLowerCase()))
                        : searchTerms.some(term => searchableText.includes(term.toLowerCase()))
                );
                const matchesType = filterBankTypes.length === 0 || filterBankTypes.includes(bank.type);
                const matchesCurrency = filterCurrencies.length === 0 || filterCurrencies.includes(bank.currency);
                return matchesSearch && matchesType && matchesCurrency;
            })
            .sort((a, b) => (a.order || 0) - (b.order || 0));
    }, [bankAccounts, searchTerms, searchMode, filterBankTypes, filterCurrencies]);

    // 计算过滤后银行在选定月份的总余额 (统一转换至 baseCurrency)
    const currentTotal = filteredBanks.reduce((sum, bank) => {
        const val = getBankBalance(bank.id, selectedMonth);
        return sum + convertAmount(val, bank.currency, baseCurrency);
    }, 0);

    const getPreviousMonth = (monthStr: string) => {
        const date = new Date(monthStr + '-01');
        date.setMonth(date.getMonth() - 1);
        return date.toISOString().slice(0, 7);
    };
    const prevMonth = getPreviousMonth(selectedMonth);

    // 计算上月总计，用以计算月增长
    const prevTotal = filteredBanks.reduce((sum, bank) => {
        const val = getBankBalance(bank.id, prevMonth);
        return sum + convertAmount(val, bank.currency, baseCurrency);
    }, 0);

    const growth = currentTotal - prevTotal;

    // 为线图准备趋势数据
    const chartData = useMemo(() => {
        const data: any[] = [];
        let curr = new Date(startMonth + '-01');
        const end = new Date(endMonth + '-01');

        if (curr > end) return [];

        while (curr <= end) {
            const m = curr.toISOString().slice(0, 7);
            let total = 0;
            // 累加每个月份所有银行的转换后值
            filteredBanks.forEach(bank => {
                const val = getBankBalance(bank.id, m);
                total += convertAmount(val, bank.currency, baseCurrency);
            });

            data.push({
                month: m,
                total: total
            });
            curr.setMonth(curr.getMonth() + 1);
        }
        return data;
    }, [filteredBanks, bankRecords, startMonth, endMonth, baseCurrency, convertAmount, getBankBalance]);

    // 处理余额详情查看 (DrillDown)
    const handleBalanceDrillDown = () => {
        const items: DrillDownItem[] = filteredBanks.map(bank => {
            const val = getBankBalance(bank.id, selectedMonth);
            return {
                id: bank.id,
                label: bank.name || 'Unknown',
                subLabel: bank.type,
                amount: convertAmount(val, bank.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: val,
                originalCurrency: bank.currency,
                type: 'neutral' as const
            };
        }).sort((a, b) => b.amount - a.amount);

        setDrillDownConfig({
            isOpen: true,
            title: `Bank Balances (${selectedMonth})`,
            items,
            total: currentTotal,
            unit: baseCurrency
        });
    };

    // 处理增长详情查看 (查看各账号贡献的月度增长)
    const handleGrowthDrillDown = () => {
        const items: DrillDownItem[] = filteredBanks.map(bank => {
            const curr = getBankBalance(bank.id, selectedMonth);
            const prev = getBankBalance(bank.id, prevMonth);
            const diff = curr - prev;
            return {
                id: bank.id,
                label: bank.name || 'Unknown',
                subLabel: 'Monthly Change',
                amount: convertAmount(diff, bank.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: diff,
                originalCurrency: bank.currency,
                type: (diff >= 0 ? 'positive' : 'negative') as 'positive' | 'negative'
            };
        }).sort((a, b) => b.amount - a.amount);

        setDrillDownConfig({
            isOpen: true,
            title: `Monthly Growth (${selectedMonth})`,
            items,
            total: growth,
            unit: baseCurrency
        });
    };

    return (
        <div className="space-y-6 pb-24 md:pb-0">
            {/* 钻取模态框：用于点击总余额或增长时查看各银行的具体组成 */}
            <DrillDownModal isOpen={drillDownConfig.isOpen} onClose={() => setDrillDownConfig(prev => ({ ...prev, isOpen: false }))} title={drillDownConfig.title} items={drillDownConfig.items} unit={drillDownConfig.unit} total={drillDownConfig.total} />
            
            {/* 计算器模态框：用于输入或更新金额时的计算处理 */}
            <CalculatorModal isOpen={calcState.isOpen} onClose={() => setCalcState(prev => ({ ...prev, isOpen: false }))} onConfirm={handleCalculatorConfirm} initialValue={calcState.initialValue} title="Calculator" />
            
            {/* 确认模态框：用于执行关键操作（如保存或删除）前的确认 */}
            <ConfirmationModal isOpen={confirmModal.isOpen} title={confirmModal.title} message={confirmModal.message} onConfirm={confirmModal.onConfirm} onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))} isDestructive={confirmModal.isDestructive} confirmLabel={confirmModal.confirmLabel} isLoading={isSubmitting || isDeleting} />

            {/* 顶部标题栏与过滤工具栏 */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
                        <Landmark className="text-blue-600" /> {t.banks}
                    </h2>
                    <p className="text-gray-500 text-sm">{t.track_monthly_balances}</p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto items-center">
                    {/* Multi-term bank search chips — searches name and type */}
                    <div
                        className="relative flex flex-wrap items-center gap-1.5 min-h-[38px] w-full sm:w-56 pl-9 pr-3 py-1.5 rounded-xl border border-gray-200 bg-white focus-within:ring-2 focus-within:ring-blue-500 cursor-text"
                        onClick={() => searchInputRef.current?.focus()}
                    >
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
                        {searchTerms.map((term, i) => (
                            <span key={i} className="flex items-center gap-1 bg-blue-100 text-blue-700 text-xs font-semibold px-2 py-0.5 rounded-full">
                                {term}
                                <button onClick={() => removeSearchTerm(i)} className="hover:text-blue-900 leading-none"><X size={11} /></button>
                            </span>
                        ))}
                        <input
                            ref={searchInputRef}
                            type="text"
                            placeholder={searchTerms.length === 0 ? t.search_banks : ''}
                            value={searchInput}
                            onChange={e => setSearchInput(e.target.value)}
                            onKeyDown={handleSearchKeyDown}
                            onBlur={() => { if (searchInput.trim()) addSearchTerm(searchInput); }}
                            className="flex-1 min-w-[80px] bg-transparent text-sm outline-none"
                        />
                        {searchTerms.length > 1 && (
                            <button
                                onClick={e => { e.stopPropagation(); setSearchMode(prev => prev === 'AND' ? 'OR' : 'AND'); }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase transition-colors border ${searchMode === 'AND' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-500 border-gray-200'}`}
                            >
                                {searchMode}
                            </button>
                        )}
                    </div>

                    {/* Account type multi-select filter */}
                    <div className="relative w-full sm:w-36">
                        <button onClick={() => setShowBankTypeFilter(!showBankTypeFilter)} className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white flex justify-between items-center text-gray-700">
                            <span>{filterBankTypes.length === 0 ? t.all_account_types : `${filterBankTypes.length} ${t.selected}`}</span><ChevronDown size={14} />
                        </button>
                        {showBankTypeFilter && (
                            <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 p-2 space-y-1">
                                {['Savings', 'Current', 'Credit Card', 'E-Wallet', 'Investment'].map(type => (
                                    <div key={type} onClick={() => setFilterBankTypes(prev => prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type])} className="flex items-center gap-2 p-2 hover:bg-gray-50 cursor-pointer rounded text-sm">
                                        {filterBankTypes.includes(type) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}{type}
                                    </div>
                                ))}
                            </div>
                        )}
                        {showBankTypeFilter && <div className="fixed inset-0 z-10" onClick={() => setShowBankTypeFilter(false)}></div>}
                    </div>

                    {/* 多选货币过滤 */}
                    <div className="relative w-full sm:w-36">
                        <button onClick={() => setShowCurrencyFilter(!showCurrencyFilter)} className="w-full px-3 py-2 rounded-xl border border-gray-200 text-sm bg-white flex justify-between items-center text-gray-700">
                            <span>{filterCurrencies.length === 0 ? t.all_currencies : `${filterCurrencies.length} ${t.selected}`}</span><ChevronDown size={14} />
                        </button>
                        {showCurrencyFilter && (
                            <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 p-2 space-y-1">
                                {Object.values(Currency).map(c => (
                                    <div key={String(c)} onClick={() => toggleCurrencyFilter(c)} className="flex items-center gap-2 p-2 hover:bg-gray-50 cursor-pointer rounded text-sm">
                                        {filterCurrencies.includes(c) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}{c}
                                    </div>
                                ))}
                            </div>
                        )}
                        {showCurrencyFilter && <div className="fixed inset-0 z-10" onClick={() => setShowCurrencyFilter(false)}></div>}
                    </div>

                    {/* 趋势图显示切换按钮 */}
                    <button
                        onClick={() => setShowReports(!showReports)}
                        className={`px-4 py-2 rounded-xl flex items-center gap-2 font-medium transition-colors border flex-1 justify-center sm:flex-none ${showReports ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                    >
                        <BarChart3 size={20} /> <span className="hidden sm:inline">{t.trend}</span>
                        {showReports ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                </div>
            </div>

            {/* 趋势统计区域：显示折线图 */}
            {showReports && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 animate-fade-in">
                    <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={chartData}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                                <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                                <YAxis tick={{ fontSize: 10 }} />
                                <Tooltip formatter={(val) => `${baseCurrency} ${typeof val === 'number' ? val.toLocaleString(undefined, { minimumFractionDigits: 2 }) : val}`} />
                                <Line type="monotone" dataKey="total" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )}

            {/* 月份选择与资产概览卡片 */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-col md:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <button onClick={() => changeMonth(-1)} className="p-2 hover:bg-gray-100 rounded-lg"><ChevronLeft size={20} /></button>
                    <input
                        type="month"
                        value={selectedMonth}
                        onChange={(e) => setSelectedMonth(e.target.value)}
                        className="font-bold text-lg text-gray-800 bg-transparent border-none outline-none"
                    />
                    <button onClick={() => changeMonth(1)} className="p-2 hover:bg-gray-100 rounded-lg"><ChevronRight size={20} /></button>
                </div>

                {/* 汇总统计信息：总余额与月增长 */}
                <div className="flex gap-6 items-center">
                    <div>
                        <div className="text-xs text-gray-400 uppercase tracking-wider flex items-center gap-1">
                            {t.total_balance}
                            <Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleBalanceDrillDown} />
                        </div>
                        <div className="text-xl font-bold text-blue-900">{baseCurrency} {currentTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                    </div>
                    <div className="hidden sm:block h-8 w-px bg-gray-200"></div>
                    <div>
                        <div className="text-xs text-gray-400 uppercase tracking-wider flex items-center gap-1">
                            {t.month_growth}
                            <Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleGrowthDrillDown} />
                        </div>
                        <div className={`text-lg font-bold flex items-center gap-1 ${growth >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                            {growth >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                            {baseCurrency} {Math.abs(growth).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </div>
                    </div>
                </div>
            </div>

            {/* 银行卡片列表网格 */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" data-auto-scroll="true">
                {filteredBanks.map((bank) => {
                    const currentBal = getBankBalance(bank.id, selectedMonth); // 获取当前账号在所选月份的余额
                    const prevBal = getBankBalance(bank.id, prevMonth); // 获取上月余额
                    const diff = currentBal - prevBal; // 计算月度差异
                    const isLocked = !bank.name || !isPrivacyKeySet; // 隐私模式判断

                    return (
                        <div
                            key={bank.id}
                            draggable={isPrivacyKeySet}
                            onDragStart={(e) => {
                                if (!isPrivacyKeySet) return;
                                e.stopPropagation();
                                setDraggingBankId(bank.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', bank.id);
                            }}
                            onDragOver={(e) => {
                                if (!isPrivacyKeySet) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                autoScrollDuringDrag(e.clientY);
                            }}
                            onDrop={async (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                await handleDropBank(bank.id);
                                setDraggingBankId(null);
                            }}
                            onDragEnd={() => setDraggingBankId(null)}
                            className={`bg-white rounded-2xl shadow-sm border border-gray-100 p-5 relative group select-none transition-all ${isPrivacyKeySet ? 'cursor-grab active:cursor-grabbing' : ''} ${draggingBankId === bank.id ? 'opacity-50 ring-2 ring-blue-300' : ''}`}
                        >
                            {/* 复选框：用于批量操作 */}
                            <div className="absolute left-3 top-3" onClick={e => e.stopPropagation()}>
                                {isPrivacyKeySet && (
                                    <button onClick={() => toggleSelection(bank.id)}>
                                        {selectedIds.has(bank.id) ? <CheckSquare size={20} className="text-blue-600" /> : <Square size={20} className="text-gray-300" />}
                                    </button>
                                )}
                            </div>

                            {isPrivacyKeySet && (
                                <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10 text-[10px] font-medium text-gray-400">
                                    Drag
                                </div>
                            )}

                            {/* 银行名称、类型及操作区域 */}
                            <div className="flex justify-between items-start mb-4 pl-8">
                                <div>
                                    <h3 className="font-bold text-lg text-gray-800">{!bank.name ? <span className="flex items-center gap-2 text-gray-400"><Lock size={16} /> Encrypted Bank</span> : bank.name}</h3>
                                    <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{!bank.name ? 'Locked' : bank.type}</span>
                                </div>

                                <div className="flex items-center gap-3 pr-6">
                                    <span className="font-bold text-gray-400 text-sm">{bank.currency}</span>
                                    {isPrivacyKeySet && (
                                        <button
                                            onClick={() => handleDeleteBank(bank.id)}
                                            className="bg-red-50 text-red-500 p-2 rounded-lg hover:bg-red-100 transition-colors"
                                            title={t.delete}
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    )}
                                </div>
                            </div>

                                {/* 余额录入区 */}
                            <div className="space-y-3">
                                <div>
                                    <label className="block text-xs font-semibold text-gray-400 mb-1">{t.current_balance} ({selectedMonth})</label>
                                    <div className="relative">
                                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">{bank.currency === 'MYR' ? 'RM' : bank.currency === 'USD' ? '$' : 'S$'}</span>
                                        <input
                                            key={`${bank.id}-${currentBal}`}
                                            type="number"
                                            step="0.01"
                                            disabled={isLocked}
                                            defaultValue={currentBal === 0 ? '' : currentBal}
                                            onBlur={(e) => handleBalanceChange(bank.id, e.target.value)}
                                            className={`w-full pl-10 pr-9 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-gray-800 ${isLocked ? 'cursor-not-allowed opacity-50' : ''}`}
                                            placeholder={isLocked ? "Locked" : "0.00"}
                                        />
                                        {/* 调出内置计算器辅助输入 */}
                                        {!isLocked && (
                                            <button
                                                onClick={() => handleOpenCalculator('list_update', bank.id, currentBal)}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"
                                            >
                                                <Calculator size={16} />
                                            </button>
                                        )}
                                    </div>
                                    {bank.currency !== baseCurrency && !isLocked && (
                                        <div className="mt-1.5 flex items-center justify-between px-1">
                                            <span className="text-[10px] text-gray-400 font-medium italic">
                                                ≈ {baseCurrency} {convertAmount(currentBal, bank.currency, baseCurrency).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </span>
                                            {diff !== 0 && (
                                                <span className={`text-[10px] italic ${diff >= 0 ? 'text-green-500/70' : 'text-red-500/70'}`}>
                                                    ({diff > 0 ? '+' : ''}{convertAmount(diff, bank.currency, baseCurrency).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* 上期详情与当前增长指示 */}
                                <div className="flex justify-between items-center text-sm pt-2 border-t border-gray-50">
                                    <div className="text-gray-400">
                                        <span className="text-xs mr-1">{t.prev_month}:</span>
                                        {prevBal.toLocaleString()}
                                    </div>
                                    <div className={`font-medium ${diff >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                                        {diff > 0 ? '+' : ''}{diff.toLocaleString()}
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* 新增银行悬浮按钮 */}
            {isPrivacyKeySet && selectedIds.size === 0 && (
                <Fab onClick={openAddModal} ariaLabel={t.add_bank} />
            )}

            {/* 批量删除浮动栏 */}
            {selectedIds.size > 0 && isPrivacyKeySet && (
                <FloatingDelete
                    count={selectedIds.size}
                    onClick={handleBulkDelete}
                    onClear={() => setSelectedIds(new Set())}
                />
            )}

            {/* 新增银行账号的弹窗表单 */}
            {isModalOpen && isPrivacyKeySet && (
                <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl animate-fade-in-up">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-lg font-bold">{t.add_bank}</h3>
                            <button onClick={() => setIsModalOpen(false)}><X size={20} className="text-gray-400" /></button>
                        </div>
                        <form onSubmit={handleSaveSubmit} className="space-y-4">
                            {/* 名称录入 */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t.bank_name}</label>
                                <input
                                    type="text"
                                    value={bankName}
                                    onChange={(e) => setBankName(e.target.value)}
                                    className="w-full border rounded-lg p-2"
                                    placeholder="e.g. Maybank"
                                    required
                                />
                            </div>
                            {/* 账户类型选择 */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t.bank_type}</label>
                                <select
                                    value={bankType}
                                    onChange={(e) => setBankType(e.target.value)}
                                    className="w-full border rounded-lg p-2 bg-white"
                                >
                                    <option value="Savings">{t.bank_type_savings}</option>
                                    <option value="Current">{t.bank_type_current}</option>
                                    <option value="Credit Card">{t.bank_type_credit_card}</option>
                                    <option value="E-Wallet">{t.bank_type_e_wallet}</option>
                                    <option value="Investment">{t.bank_type_investment}</option>
                                </select>
                            </div>
                            {/* 货币选择 */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t.currency}</label>
                                <select
                                    value={bankCurrency}
                                    onChange={(e) => setBankCurrency(e.target.value as Currency)}
                                    className="w-full border rounded-lg p-2 bg-white"
                                >
                                    {Object.values(Currency).map((c) => <option key={c as string} value={c}>{c as string}</option>)}
                                </select>
                            </div>

                            {/* 初始余额设置 */}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">{t.current_balance} ({selectedMonth})</label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={initialBalance}
                                        onChange={(e) => setInitialBalance(e.target.value)}
                                        className="w-full border rounded-lg p-2 font-bold pr-9"
                                        placeholder="0.00"
                                    />
                                    <button type="button" onClick={() => handleOpenCalculator('modal_input', null, initialBalance)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"><Calculator size={16} /></button>
                                </div>
                            </div>

                            {/* 保存按钮 */}
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="w-full bg-blue-600 text-white py-2 rounded-lg font-bold hover:bg-blue-700 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                            >
                                {isSubmitting && <Loader2 size={18} className="animate-spin" />}
                                {t.save}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default BankPage;
