import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';
import { StockTransaction, StockAction, StockMarket, Currency, StockPosition, DataStatus, Language, PriceQuote } from '../types';
import { formatDateWithWeekday } from '../utils/dateUtils';
import { chartColor } from '../utils/chartColors';
// 导入 AI 服务：分析股票交易截图、获取最新股价、搜索股票代码
import { analyzeStockScreenshot, getLatestStockPrices, getStockPricesWithClaude, searchStockSymbols } from '../services/geminiService';
import { Plus, Camera, Loader2, X, Trash2, RefreshCw, ChevronRight, Gift, Search, Pencil, Clock, TrendingUp, TrendingDown, Lock, PieChart as PieChartIcon, Calendar, Info, LineChart, Banknote, Filter, DollarSign, Calculator, Wand2, ArrowUpDown, ArrowUp, ArrowDown, CheckSquare, Square, Image as ImageIcon, Layers, Coins, ChevronDown, ChevronLeft, ChevronsLeft, ChevronsRight, History, RefreshCcw } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import ConfirmationModal from '../components/ConfirmationModal';
import DrillDownModal, { DrillDownItem } from '../components/DrillDownModal';
import CalculatorModal from '../components/CalculatorModal';

// 股价核对状态的显示样式
const PRICE_STATUS_STYLE: Record<DataStatus, { dot: string; icon: string; key: string }> = {
    confirmed: { dot: 'bg-green-500', icon: '✅', key: 'price_confirmed' },
    claude_verified: { dot: 'bg-violet-500', icon: '🤖', key: 'price_claude_verified' },
    unconfirmed: { dot: 'bg-amber-500', icon: '⚠️', key: 'price_unconfirmed' },
    not_found: { dot: 'bg-gray-300', icon: '⚠️', key: 'price_unconfirmed' },
    manual: { dot: 'bg-blue-500', icon: '✍️', key: 'price_manual' },
};

// 成交时间，按浏览器本地时区显示，例如 "10/16 16:59"
const formatAsOf = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
};

// 悬停提示：核对状态 + 各来源价格 + 说明
const describePrice = (pos: StockPosition, t: Record<string, string>) => {
    const style = pos.priceStatus ? PRICE_STATUS_STYLE[pos.priceStatus] : null;
    const lines = [style ? `${style.icon} ${t[style.key]}` : t.price_unchecked];
    if (pos.priceSources?.length) lines.push(`${t.price_sources}: ${pos.priceSources.map(s => `${s.source} ${s.price}`).join(' · ')}`);
    if (pos.priceNote) lines.push(pos.priceNote);
    return lines.join('\n');
};
import Fab from '../components/Fab';
import FloatingDelete from '../components/FloatingDelete';
import StockPriceSheet from '../components/StockPriceSheet';
import StockLookbackPanel from '../components/invest/StockLookbackPanel';
import InvestmentPlanPanel from '../components/invest/InvestmentPlanPanel';
import { useSearchParams } from 'react-router-dom';
import { useQuickAdd } from '../utils/useQuickAdd';


/** 股票页面：支持 股票组合追踪、买卖记录管理、AI 截图识别与股息自动提醒 */
/** 股票投资组合页面：管理买卖记录、自动计算持仓、AI 截图识别及股息提醒 */
// 持仓排序。金额类先换算成基础货币再比较
type HoldingSortKey = 'recentBuy' | 'totalReturn' | 'totalReturnPct' | 'dividends' | 'unrealized' | 'unrealizedPct' | 'price' | 'marketValue' | 'cost' | 'symbol' | 'custom';
const HOLDING_SORTS: { key: HoldingSortKey; zh: string; en: string; dir: 'asc' | 'desc' }[] = [
    { key: 'recentBuy', zh: '最近购买', en: 'Most recent buy', dir: 'desc' },
    { key: 'totalReturn', zh: '总回报（含股息）', en: 'Total return incl. dividends', dir: 'desc' },
    { key: 'totalReturnPct', zh: '总回报 %（含股息）', en: 'Total return % incl. dividends', dir: 'desc' },
    { key: 'dividends', zh: '总股息', en: 'Total dividends', dir: 'desc' },
    { key: 'unrealized', zh: '总回报（不含股息）', en: 'Total return excl. dividends', dir: 'desc' },
    { key: 'unrealizedPct', zh: '总回报 %（不含股息）', en: 'Total return % excl. dividends', dir: 'desc' },
    { key: 'price', zh: '现价', en: 'Current price', dir: 'desc' },
    { key: 'marketValue', zh: '市值', en: 'Market value', dir: 'desc' },
    { key: 'cost', zh: '买入成本', en: 'Cost', dir: 'desc' },
    { key: 'symbol', zh: '代码 A–Z', en: 'Symbol A–Z', dir: 'asc' },
    { key: 'custom', zh: '自定义（拖拽）', en: 'Custom (drag)', dir: 'asc' },
];

const StockPage: React.FC = () => {
    const {
        stockTransactions, addStockTransaction, editStockTransaction, deleteStockTransaction, deleteStockTransactions, deleteStockPosition,
        stockPositions, updateStockCurrentPrice, convertAmount,
        language, baseCurrency,
        detectedDividends, checkForDividends, clearDetectedDividend, clearAllDetectedDividends, isPrivacyKeySet, showNotification, hasClaude
    } = useAppContext();
    const t = TRANSLATIONS[language];

    const [searchParams] = useSearchParams();
    const [activeTab, setActiveTab] = useState<'portfolio' | 'transactions' | 'plan' | 'lookback'>(searchParams.get('tab') === 'plan' ? 'plan' : 'portfolio');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [analyzingStock, setAnalyzingStock] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

    const [isDetailSelecting, setIsDetailSelecting] = useState(false);
    const [selectedDetailIds, setSelectedDetailIds] = useState<Set<string>>(new Set());

    // Multi-term symbol search state — chips stored as uppercase to match stock symbols
    const [searchTerms, setSearchTerms] = useState<string[]>(() => {
        const saved = localStorage.getItem('stock_symbol_terms');
        return saved ? JSON.parse(saved) : [];
    });
    const [searchInput, setSearchInput] = useState('');
    const [searchMode, setSearchMode] = useState<'AND' | 'OR'>(() =>
        (localStorage.getItem('stock_symbol_mode') as 'AND' | 'OR') || 'OR'
    );
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [startDate, setStartDate] = useState(() => localStorage.getItem('stock_start') || '');
    const [endDate, setEndDate] = useState(() => localStorage.getItem('stock_end') || '');

    // Extra date ranges for multi-period filtering (always OR)
    const [extraDateRanges, setExtraDateRanges] = useState<{ id: string; start: string; end: string }[]>(() => {
        const saved = localStorage.getItem('stock_extra_ranges');
        return saved ? JSON.parse(saved) : [];
    });

    // Multi-select Filters
    const [filterActions, setFilterActions] = useState<StockAction[]>(() => {
        const saved = localStorage.getItem('stock_actions');
        return saved ? JSON.parse(saved) : [];
    });
    const [filterMarkets, setFilterMarkets] = useState<StockMarket[]>(() => {
        const saved = localStorage.getItem('stock_markets');
        return saved ? JSON.parse(saved) : [];
    });
    const [filterCurrencies, setFilterCurrencies] = useState<Currency[]>(() => {
        const saved = localStorage.getItem('stock_currencies');
        return saved ? JSON.parse(saved) : [];
    });

    // The filter card takes a lot of room on a phone, so it starts collapsed there
    const [filtersOpen, setFiltersOpen] = useState(() => window.innerWidth >= 768);
    const activeFilterCount = searchTerms.length + filterActions.length + filterMarkets.length + filterCurrencies.length;

    const [showActionFilter, setShowActionFilter] = useState(false);
    const [showMarketFilter, setShowMarketFilter] = useState(false);
    const [showCurrencyFilter, setShowCurrencyFilter] = useState(false);

    // Custom Order for Portfolio
    const [customOrder, setCustomOrder] = useState<string[]>(() => {
        const saved = localStorage.getItem('stock_custom_order');
        return saved ? JSON.parse(saved) : [];
    });
    const [draggingStockSymbol, setDraggingStockSymbol] = useState<string | null>(null);
    const [holdingSort, setHoldingSort] = useState<{ key: HoldingSortKey; dir: 'asc' | 'desc' }>(() => {
        try {
            const saved = JSON.parse(localStorage.getItem('stock_holding_sort') || 'null');
            if (saved && HOLDING_SORTS.some(o => o.key === saved.key)) return saved;
        } catch { /* 读不到就用默认 */ }
        return { key: 'recentBuy', dir: 'desc' };
    });

    useEffect(() => { localStorage.setItem('stock_symbol_terms', JSON.stringify(searchTerms)); }, [searchTerms]);
    useEffect(() => { localStorage.setItem('stock_symbol_mode', searchMode); }, [searchMode]);
    useEffect(() => { localStorage.setItem('stock_start', startDate); }, [startDate]);
    useEffect(() => { localStorage.setItem('stock_end', endDate); }, [endDate]);
    useEffect(() => { localStorage.setItem('stock_extra_ranges', JSON.stringify(extraDateRanges)); }, [extraDateRanges]);
    useEffect(() => { localStorage.setItem('stock_actions', JSON.stringify(filterActions)); }, [filterActions]);
    useEffect(() => { localStorage.setItem('stock_markets', JSON.stringify(filterMarkets)); }, [filterMarkets]);
    useEffect(() => { localStorage.setItem('stock_currencies', JSON.stringify(filterCurrencies)); }, [filterCurrencies]);
    useEffect(() => { localStorage.setItem('stock_custom_order', JSON.stringify(customOrder)); }, [customOrder]);
    useEffect(() => { localStorage.setItem('stock_holding_sort', JSON.stringify(holdingSort)); }, [holdingSort]);

    const [sortConfig, setSortConfig] = useState<{ key: keyof StockTransaction; direction: 'asc' | 'desc' }>({
        key: 'date',
        direction: 'desc',
    });

    const [editingId, setEditingId] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [drillDownConfig, setDrillDownConfig] = useState<{
        isOpen: boolean;
        title: string;
        items: DrillDownItem[];
        total: number;
        unit: string;
    }>({ isOpen: false, title: '', items: [], total: 0, unit: '' });

    const [calcState, setCalcState] = useState<{ isOpen: boolean, field: string | null, initialValue: string }>({
        isOpen: false, field: null, initialValue: ''
    });

    const [selectedStock, setSelectedStock] = useState<StockPosition | null>(null);

    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        isDestructive: false,
        confirmLabel: t.delete,
        isLoading: false
    });

    const [detectedTransactions, setDetectedTransactions] = useState<any[]>([]);
    const [showImportModal, setShowImportModal] = useState(false);
    const [importingIndex, setImportingIndex] = useState<number | null>(null);

    const [refreshingPrices, setRefreshingPrices] = useState(false);
    // 第二阶段：网站的价格已经显示，Claude 还在核对（约 30 秒）
    const [claudeCheckingPrices, setClaudeCheckingPrices] = useState(false);
    // 点股价打开的面板：单独刷新或自己填价格
    const [priceSheetSymbol, setPriceSheetSymbol] = useState<string | null>(null);
    const [checkingDividends, setCheckingDividends] = useState(false);

    const [symbol, setSymbol] = useState('');
    const [symbolSuggestions, setSymbolSuggestions] = useState<{ symbol: string, name: string, market: string }[]>([]);
    const [isSearchingSymbol, setIsSearchingSymbol] = useState(false);

    const [market, setMarket] = useState<StockMarket>(StockMarket.US);
    const [action, setAction] = useState<StockAction>(StockAction.BUY);
    const [currency, setCurrency] = useState<Currency>(Currency.USD);
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [quantity, setQuantity] = useState('');
    const [price, setPrice] = useState('');
    const [costBasis, setCostBasis] = useState('');
    const [fees, setFees] = useState('');
    const [tax, setTax] = useState('');

    const [previewImages, setPreviewImages] = useState<string[]>([]);
    const [aiHint, setAiHint] = useState('');
    const [excludeFromHoldings, setExcludeFromHoldings] = useState(false);

    useEffect(() => {
        const delayDebounceFn = setTimeout(async () => {
            if (symbol.length > 1 && !editingId) {
                setIsSearchingSymbol(true);
                const results = await searchStockSymbols(symbol);
                setSymbolSuggestions(results);
                setIsSearchingSymbol(false);
            } else {
                setSymbolSuggestions([]);
            }
        }, 800);
        return () => clearTimeout(delayDebounceFn);
    }, [symbol, editingId]);

    useEffect(() => {
        if (selectedStock) {
            const updated = stockPositions.find(p => p.symbol === selectedStock.symbol);
            if (updated) setSelectedStock(updated);
        }
    }, [stockPositions]);

    // Filtering Logic Helpers
    const toggleFilter = <T extends string>(item: T, setter: React.Dispatch<React.SetStateAction<T[]>>) => {
        setter(prev => prev.includes(item) ? prev.filter(x => x !== item) : [...prev, item]);
    };

    const [showTimeMachine, setShowTimeMachine] = useState(false);
    const [jumpValue, setJumpValue] = useState('1');
    const [jumpUnit, setJumpUnit] = useState<'month' | 'year'>('month');

    const setDateRange = (type: 'today' | 'month' | 'year') => {
        const now = new Date();
        if (type === 'today') {
            const today = now.toLocaleDateString('en-CA');
            setStartDate(today);
            setEndDate(today);
        } else if (type === 'month') {
            const start = new Date(now.getFullYear(), now.getMonth(), 1);
            const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
            setStartDate(start.toLocaleDateString('en-CA'));
            setEndDate(end.toLocaleDateString('en-CA'));
        } else if (type === 'year') {
            const start = new Date(now.getFullYear(), 0, 1);
            const end = new Date(now.getFullYear(), 11, 31);
            setStartDate(start.toLocaleDateString('en-CA'));
            setEndDate(end.toLocaleDateString('en-CA'));
        }
    };

    const adjustRange = (unit: 'month' | 'year', delta: number) => {
        const currentRef = startDate ? new Date(startDate) : new Date();
        if (unit === 'month') {
            const newStart = new Date(currentRef.getFullYear(), currentRef.getMonth() + delta, 1);
            const newEnd = new Date(newStart.getFullYear(), newStart.getMonth() + 1, 0);
            setStartDate(newStart.toLocaleDateString('en-CA'));
            setEndDate(newEnd.toLocaleDateString('en-CA'));
        } else {
            const newStart = new Date(currentRef.getFullYear() + delta, 0, 1);
            const newEnd = new Date(newStart.getFullYear(), 11, 31);
            setStartDate(newStart.toLocaleDateString('en-CA'));
            setEndDate(newEnd.toLocaleDateString('en-CA'));
        }
    };

    const jumpBack = () => {
        const val = parseInt(jumpValue);
        if (isNaN(val)) return;
        const now = new Date();
        if (jumpUnit === 'month') {
            const targetDate = new Date(now.getFullYear(), now.getMonth() - val, 1);
            const targetEnd = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0);
            setStartDate(targetDate.toLocaleDateString('en-CA'));
            setEndDate(targetEnd.toLocaleDateString('en-CA'));
        } else {
            const targetDate = new Date(now.getFullYear() - val, 0, 1);
            const targetEnd = new Date(targetDate.getFullYear(), 11, 31);
            setStartDate(targetDate.toLocaleDateString('en-CA'));
            setEndDate(targetEnd.toLocaleDateString('en-CA'));
        }
        setShowTimeMachine(false);
    };

    const handleClearFilters = () => {
        setSearchTerms([]);
        setSearchInput('');
        setSearchMode('OR');
        setStartDate('');
        setEndDate('');
        setExtraDateRanges([]);
        setFilterActions([]);
        setFilterMarkets([]);
        setFilterCurrencies([]);
    };

    // Add current searchInput as an uppercase symbol chip
    const addSearchTerm = (term: string) => {
        const upper = term.trim().toUpperCase();
        if (upper && !searchTerms.includes(upper)) {
            setSearchTerms(prev => [...prev, upper]);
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

    const addExtraDateRange = () => {
        if (!startDate && !endDate) return;
        setExtraDateRanges(prev => [...prev, { id: Date.now().toString(), start: startDate, end: endDate }]);
    };

    // Filtered Data for Calculations
    const filteredStockTransactions = useMemo<StockTransaction[]>(() => {
        return stockTransactions.filter(tx => {
            // Multi-term symbol search
            const matchSearch = searchTerms.length === 0 || (
                searchMode === 'AND'
                    ? searchTerms.every(term => tx.symbol.includes(term))
                    : searchTerms.some(term => tx.symbol.includes(term))
            );
            // Multi-period date filter (always OR)
            const primaryMatch = (!startDate || tx.date >= startDate) && (!endDate || tx.date <= endDate);
            const matchDate = extraDateRanges.length === 0
                ? primaryMatch
                : primaryMatch || extraDateRanges.some(r =>
                    (!r.start || tx.date >= r.start) && (!r.end || tx.date <= r.end)
                );
            const matchAction = filterActions.length === 0 || filterActions.includes(tx.action);
            const matchMarket = filterMarkets.length === 0 || filterMarkets.includes(tx.market);
            const matchCurrency = filterCurrencies.length === 0 || filterCurrencies.includes(tx.currency);
            return matchSearch && matchDate && matchAction && matchMarket && matchCurrency;
        });
    }, [stockTransactions, searchTerms, searchMode, startDate, endDate, extraDateRanges, filterActions, filterMarkets, filterCurrencies]);

    const filteredStockPositions = useMemo(() => {
        // Filter positions based on Market/Currency/Search
        return stockPositions.filter(pos => {
            const matchSearch = searchTerms.length === 0 || (
                searchMode === 'AND'
                    ? searchTerms.every(term => pos.symbol.includes(term))
                    : searchTerms.some(term => pos.symbol.includes(term))
            );
            const matchMarket = filterMarkets.length === 0 || filterMarkets.includes(pos.market);
            const matchCurrency = filterCurrencies.length === 0 || filterCurrencies.includes(pos.currency);
            return matchSearch && matchMarket && matchCurrency;
        });
    }, [stockPositions, searchTerms, searchMode, filterMarkets, filterCurrencies]);

    const autoScrollDuringDrag = (clientY: number) => {
        const edge = 96;
        const maxSpeed = 28;
        if (clientY > window.innerHeight - edge) {
            window.scrollBy({ top: Math.ceil(((clientY - (window.innerHeight - edge)) / edge) * maxSpeed) });
        } else if (clientY < edge) {
            window.scrollBy({ top: -Math.ceil(((edge - clientY) / edge) * maxSpeed) });
        }
    };

    const handleDropStock = (targetSymbol: string) => {
        if (!draggingStockSymbol || draggingStockSymbol === targetSymbol) return;
        const currentList = sortedStockPositions.map(p => p.symbol);
        const fromIndex = currentList.indexOf(draggingStockSymbol);
        const toIndex = currentList.indexOf(targetSymbol);
        if (fromIndex === -1 || toIndex === -1) return;

        const newList = [...currentList];
        const [moved] = newList.splice(fromIndex, 1);
        newList.splice(toIndex, 0, moved);
        setCustomOrder(newList);
        // 拖动后以拖完的顺序为准
        setHoldingSort({ key: 'custom', dir: 'asc' });
    };

    // 排序用的数值，金额都换算成基础货币
    const holdingMetrics = useMemo(() => {
        const lastBuy: Record<string, string> = {};
        const divs: Record<string, number> = {};
        for (const tx of stockTransactions) {
            if (tx._decryptionFailed) continue;
            if (tx.action === StockAction.BUY && (!lastBuy[tx.symbol] || tx.date > lastBuy[tx.symbol])) lastBuy[tx.symbol] = tx.date;
            if (tx.action === StockAction.DIVIDEND) divs[tx.symbol] = (divs[tx.symbol] || 0) + tx.totalAmount;
        }
        const out: Record<string, { lastBuy: string; dividends: number; marketValue: number; cost: number; price: number; unrealized: number; unrealizedPct: number; totalReturn: number; totalReturnPct: number }> = {};
        for (const pos of stockPositions) {
            const toBase = (v: number) => convertAmount(v, pos.currency, baseCurrency);
            const mv = pos.quantity * pos.currentPrice;
            const cost = pos.quantity * pos.averageCost;
            const d = divs[pos.symbol] || 0;
            out[pos.symbol] = {
                lastBuy: lastBuy[pos.symbol] || '',
                dividends: toBase(d),
                marketValue: toBase(mv),
                cost: toBase(cost),
                price: toBase(pos.currentPrice),
                unrealized: toBase(mv - cost),
                unrealizedPct: cost > 0 ? ((mv - cost) / cost) * 100 : 0,
                totalReturn: toBase(mv + d - cost),
                totalReturnPct: cost > 0 ? ((mv + d - cost) / cost) * 100 : 0,
            };
        }
        return out;
    }, [stockTransactions, stockPositions, convertAmount, baseCurrency]);

    const sortedStockPositions = useMemo(() => {
        const { key, dir } = holdingSort;
        if (key === 'custom') {
            if (customOrder.length === 0) return filteredStockPositions;
            return [...filteredStockPositions].sort((a, b) => {
                const idxA = customOrder.indexOf(a.symbol);
                const idxB = customOrder.indexOf(b.symbol);
                if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                if (idxA !== -1) return -1;
                if (idxB !== -1) return 1;
                return a.symbol.localeCompare(b.symbol);
            });
        }
        const sign = dir === 'asc' ? 1 : -1;
        return [...filteredStockPositions].sort((a, b) => {
            let cmp: number;
            if (key === 'symbol') cmp = a.symbol.localeCompare(b.symbol);
            else if (key === 'recentBuy') cmp = (holdingMetrics[a.symbol]?.lastBuy || '').localeCompare(holdingMetrics[b.symbol]?.lastBuy || '');
            else cmp = (holdingMetrics[a.symbol]?.[key] ?? 0) - (holdingMetrics[b.symbol]?.[key] ?? 0);
            return cmp * sign || a.symbol.localeCompare(b.symbol);
        });
    }, [filteredStockPositions, customOrder, holdingSort, holdingMetrics]);

    useEffect(() => {
        if (action === StockAction.SELL && symbol && !editingId) {
            const pos = stockPositions.find(p => p.symbol === symbol.toUpperCase());
            if (pos) {
                setCostBasis(pos.averageCost.toFixed(3));
                setCurrency(pos.currency);
                setMarket(pos.market);
            }
        }
    }, [symbol, action, stockPositions, editingId]);

    const currentHolding = useMemo(() => {
        if (!symbol) return null;
        return stockPositions.find(p => p.symbol === symbol.toUpperCase());
    }, [symbol, stockPositions]);

    const handleOpenCalculator = (field: string, value: string) => {
        setCalcState({ isOpen: true, field, initialValue: value || '0' });
    };

    const handleCalculatorConfirm = (val: string) => {
        switch (calcState.field) {
            case 'quantity': setQuantity(val); break;
            case 'price': setPrice(val); break;
            case 'fees': setFees(val); break;
            case 'tax': setTax(val); break;
            case 'costBasis': setCostBasis(val); break;
        }
    };

    const investmentData = useMemo(() => {
        let realizedPL = 0;
        let totalDividends = 0;
        const sellTransactions: DrillDownItem[] = [];
        const dividendItems: DrillDownItem[] = [];
        const investedItems: DrillDownItem[] = [];

        stockTransactions.forEach(tx => {
            if (tx._decryptionFailed) return;
            const amount = convertAmount(tx.totalAmount, tx.currency, baseCurrency);

            if (tx.action === StockAction.BUY) {
                investedItems.push({ id: tx.id, label: tx.symbol, subLabel: `Buy ${tx.quantity}`, amount: amount, currency: baseCurrency, originalAmount: tx.totalAmount, originalCurrency: tx.currency, type: 'neutral' });
            } else if (tx.action === StockAction.SELL && tx.costBasis) {
                const profit = (tx.pricePerShare - tx.costBasis) * tx.quantity - (tx.fees || 0) - (tx.tax || 0);
                const convertedProfit = convertAmount(profit, tx.currency, baseCurrency);
                realizedPL += convertedProfit;

                sellTransactions.push({
                    id: tx.id,
                    label: `${tx.symbol} (Sold)`,
                    subLabel: `Profit (Qty: ${tx.quantity})`,
                    date: formatDateWithWeekday(tx.date, language),
                    amount: convertedProfit,
                    currency: baseCurrency,
                    originalAmount: profit,
                    originalCurrency: tx.currency,
                    type: profit >= 0 ? 'positive' as const : 'negative' as const
                });
            } else if (tx.action === StockAction.DIVIDEND) {
                totalDividends += amount;
                dividendItems.push({
                    id: tx.id,
                    label: `${tx.symbol} Dividend`,
                    date: formatDateWithWeekday(tx.date, language),
                    amount: amount,
                    currency: baseCurrency,
                    originalAmount: tx.totalAmount,
                    originalCurrency: tx.currency,
                    type: 'positive' as const
                });
            }
        });

        let currentPortfolioValue = 0;
        let unrealizedPL = 0;
        let costOfCurrentHoldings = 0;
        const unrealizedItems: DrillDownItem[] = [];
        const currentValItems: DrillDownItem[] = [];

        stockPositions.forEach(pos => {
            const val = convertAmount(pos.quantity * pos.currentPrice, pos.currency, baseCurrency);
            const cost = convertAmount(pos.quantity * pos.averageCost, pos.currency, baseCurrency);
            const pl = val - cost;

            currentPortfolioValue += val;
            unrealizedPL += pl;
            costOfCurrentHoldings += cost;

            const originalPL = (pos.currentPrice - pos.averageCost) * pos.quantity;
            unrealizedItems.push({
                id: pos.symbol,
                label: `${pos.symbol} (Unrealized)`,
                subLabel: `Holdings: ${pos.quantity}`,
                amount: pl,
                currency: baseCurrency,
                originalAmount: originalPL,
                originalCurrency: pos.currency,
                type: pl >= 0 ? 'positive' as const : 'negative' as const
            });
            currentValItems.push({
                id: pos.symbol,
                label: pos.symbol,
                subLabel: `Value`,
                amount: val,
                currency: baseCurrency,
                originalAmount: pos.quantity * pos.currentPrice,
                originalCurrency: pos.currency,
                type: 'positive' as const
            });
        });

        const totalEarnings = realizedPL + unrealizedPL + totalDividends;

        // 持仓总回报：每只现有持仓的 市值 + 该股已收股息 − 买入成本，再加总
        const heldSymbols = new Set(stockPositions.map(p => p.symbol));
        const dividendsOfHoldings = stockTransactions
            .filter(tx => !tx._decryptionFailed && tx.action === StockAction.DIVIDEND && heldSymbols.has(tx.symbol))
            .reduce((sum, tx) => sum + convertAmount(tx.totalAmount, tx.currency, baseCurrency), 0);
        const holdingsTotalReturn = currentPortfolioValue + dividendsOfHoldings - costOfCurrentHoldings;

        return {
            totalEarnings,
            holdingsTotalReturn,
            dividendsOfHoldings,
            realizedPL,
            unrealizedPL,
            totalDividends,
            costOfCurrentHoldings,
            currentPortfolioValue,
            dividendItems: dividendItems.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
            unrealizedItems: unrealizedItems.sort((a, b) => b.amount - a.amount),
            sellTransactions: sellTransactions.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
            currentValItems: currentValItems.sort((a, b) => b.amount - a.amount)
        };
    }, [stockTransactions, stockPositions, baseCurrency, convertAmount]);

    // Derived Summary Data specifically for Transactions Report
    const filteredSummary = useMemo(() => {
        let realized = 0;
        let dividends = 0;

        // Calculate Realized P/L and Dividends from filtered transactions
        filteredStockTransactions.forEach(tx => {
            if (tx._decryptionFailed) return;
            if (tx.action === StockAction.SELL && tx.costBasis) {
                const profit = (tx.pricePerShare - tx.costBasis) * tx.quantity - (tx.fees || 0) - (tx.tax || 0);
                realized += convertAmount(profit, tx.currency, baseCurrency);
            } else if (tx.action === StockAction.DIVIDEND) {
                dividends += convertAmount(tx.totalAmount, tx.currency, baseCurrency);
            }
        });

        // Calculate holding metrics from filtered positions
        // Note: Positions are filtered by Symbol/Market/Currency but generally not Date.
        // So Invested Cost represents current holdings matching criteria.
        let cost = 0;
        let value = 0;

        filteredStockPositions.forEach(pos => {
            cost += convertAmount(pos.averageCost * pos.quantity, pos.currency, baseCurrency);
            value += convertAmount(pos.currentPrice * pos.quantity, pos.currency, baseCurrency);
        });

        const unrealized = value - cost;

        return { realized, dividends, cost, value, unrealized };
    }, [filteredStockTransactions, filteredStockPositions, baseCurrency, convertAmount]);

    const allocationData = useMemo(() => {
        return filteredStockPositions.map(pos => ({ name: pos.symbol, value: convertAmount(pos.quantity * pos.currentPrice, pos.currency, baseCurrency) })).sort((a, b) => b.value - a.value);
    }, [filteredStockPositions, baseCurrency, convertAmount]);

    const displayTransactions = useMemo<StockTransaction[]>(() => {
        // Apply Sort
        if (sortConfig.key) {
            return [...filteredStockTransactions].sort((a, b) => {
                let valA = a[sortConfig.key];
                let valB = b[sortConfig.key];
                if (valA === undefined) valA = '';
                if (valB === undefined) valB = '';
                if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
                if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
                return 0;
            });
        }
        return filteredStockTransactions;
    }, [filteredStockTransactions, sortConfig]);

    const handleSort = (key: keyof StockTransaction) => {
        setSortConfig((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }));
    };

    const selectSuggestion = (s: { symbol: string, name: string, market: string }) => {
        setSymbol(s.symbol);
        setMarket((s.market as StockMarket) || StockMarket.US);
        setSymbolSuggestions([]);
    };

    // 把一批报价写进持仓。新价格一律套用（只有一个来源也比停在旧价好），只有两种情况保留原价：
    // Claude 说网站的价格都差很多（disputed，可能对应错公司），或是每天自动刷新遇到手动输入的价格
    const applyQuotes = (quotes: Record<string, PriceQuote>, auto = false) => {
        let confirmed = 0;
        let review = 0;
        Object.values(quotes).forEach(q => {
            const existing = stockPositions.find(p => p.symbol === q.symbol);
            if (auto && existing?.priceStatus === 'manual') return;
            if (q.disputed && existing && existing.currentPrice > 0) {
                updateStockCurrentPrice(q.symbol, existing.currentPrice, { ...q, price: existing.currentPrice, asOf: existing.priceAsOf });
            } else {
                updateStockCurrentPrice(q.symbol, q.price, q);
            }
            if (q.status === 'unconfirmed') review++; else confirmed++;
        });
        return { confirmed, review };
    };

    // 自己填的价格：每天自动刷新不会盖掉，按刷新（全部或这一只）才会改回网站的价格
    const setManualPrice = (symbol: string, price: number) => {
        const now = new Date().toISOString();
        updateStockCurrentPrice(symbol, price, { symbol, price, status: 'manual', source: 'manual', sources: [{ source: 'manual', price }], asOf: now });
        showNotification('success', t.manual_price_saved.replace('{symbol}', symbol));
    };

    // withClaude：手动按 Refresh 时，网站的价格先显示，再让 Claude 一次核对全部持仓。
    // 每天自动刷新只用网站，不占 Claude 额度。
    const fetchPricesForSymbols = async (symbols: string[], withClaude = false, auto = false) => {
        const positions = symbols.map(sym => ({ symbol: sym, market: stockPositions.find(p => p.symbol === sym)?.market }));
        setRefreshingPrices(true);
        // Stocks no website returned a price for, named in the message instead of blaming Claude
        let notFound: string[] = [];
        try {
            const quotes = await getLatestStockPrices(positions);
            const { confirmed, review } = applyQuotes(quotes, auto);
            notFound = symbols.filter(s => !quotes[s]);
            if (!withClaude) {
                if (review === 0 && notFound.length === 0) showNotification('success', t.prices_all_confirmed);
                else if (confirmed + review === 0) showNotification('info', t.prices_not_found.replace('{symbols}', notFound.join(', ')));
                else showNotification('info', t.prices_need_review.replace('{confirmed}', String(confirmed)).replace('{review}', String(review)).replace('{missing}', String(notFound.length)));
            }
        } catch (e) {
            console.error(e);
            showNotification('error', "Failed to refresh prices.");
        } finally {
            setRefreshingPrices(false);
        }
        if (!withClaude || !hasClaude) return;

        setClaudeCheckingPrices(true);
        try {
            const { quotes, claudeOk } = await getStockPricesWithClaude(positions);
            // Without an answer the website prices from the first step simply stay
            if (Object.keys(quotes).length === 0) {
                showNotification('info', notFound.length === symbols.length
                    ? t.prices_not_found.replace('{symbols}', notFound.join(', '))
                    : t.claude_check_unavailable);
                return;
            }
            // Claude failed or timed out: these are plain website prices, applied the original way
            const { confirmed, review } = applyQuotes(quotes);
            const missing = symbols.length - Object.keys(quotes).length;
            if (!claudeOk) showNotification('info', t.claude_check_unavailable);
            else if (review === 0 && missing === 0) showNotification('success', t.prices_claude_confirmed);
            else showNotification('info', t.prices_need_review.replace('{confirmed}', String(confirmed)).replace('{review}', String(review)).replace('{missing}', String(missing)));
        } finally {
            setClaudeCheckingPrices(false);
        }
    };

    useEffect(() => {
        const lastFetchStr = localStorage.getItem('lastStockPriceFetch');
        const lastFetchDate = lastFetchStr ? new Date(lastFetchStr) : new Date(0);
        const now = new Date();
        const diffHours = (now.getTime() - lastFetchDate.getTime()) / (1000 * 60 * 60);

        const symbolsToFetch = stockPositions.filter(p => p.quantity > 0).map(p => p.symbol);
        
        // 超过 24 小时没有更新且有持仓时自动触发
        if (symbolsToFetch.length > 0 && !refreshingPrices && diffHours > 24) {
            const timer = window.setTimeout(() => {
                fetchPricesForSymbols(symbolsToFetch, false, true);
                localStorage.setItem('lastStockPriceFetch', new Date().toISOString());
            }, 1000);
            return () => clearTimeout(timer);
        }
    }, [stockPositions.length]);

    const handleEarningsClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: "Total Lifetime Earnings",
            total: investmentData.totalEarnings,
            items: [...investmentData.dividendItems, ...investmentData.unrealizedItems, ...investmentData.sellTransactions].sort((a, b) => b.amount - a.amount),
            unit: baseCurrency
        });
    };

    const handleRealizedClick = () => setDrillDownConfig({ isOpen: true, title: t.realized_pl_drilldown, total: investmentData.realizedPL, items: investmentData.sellTransactions, unit: baseCurrency });
    const handleUnrealizedClick = () => setDrillDownConfig({ isOpen: true, title: t.unrealized_pl_drilldown, total: investmentData.unrealizedPL, items: investmentData.unrealizedItems, unit: baseCurrency });
    const handleDividendsClick = () => setDrillDownConfig({ isOpen: true, title: t.dividend_history, total: investmentData.totalDividends, items: investmentData.dividendItems, unit: baseCurrency });
    const handleAllocationClick = () => {
        const items: DrillDownItem[] = filteredStockPositions.map(pos => ({
            id: pos.symbol,
            label: pos.symbol,
            subLabel: `${t.quantity}: ${pos.quantity}`,
            amount: convertAmount(pos.quantity * pos.currentPrice, pos.currency, baseCurrency),
            currency: baseCurrency,
            originalAmount: pos.quantity * pos.currentPrice,
            originalCurrency: pos.currency,
            type: 'positive' as const
        })).sort((a, b) => b.amount - a.amount);
        const total = items.reduce((acc, i) => acc + i.amount, 0);
        setDrillDownConfig({ isOpen: true, title: t.portfolio_allocation, items, total, unit: baseCurrency });
    };

    // 手机底部导航的「+」
    useQuickAdd(() => { resetForm(); setIsModalOpen(true); });

    const resetForm = () => {
        setSymbol('');
        setMarket(StockMarket.US);
        setAction(StockAction.BUY);
        setCurrency(Currency.USD);
        setDate(new Date().toISOString().split('T')[0]);
        setQuantity('');
        setPrice('');
        setCostBasis('');
        setFees('');
        setTax('');
        setEditingId(null);
        setSymbolSuggestions([]);
        setPreviewImages([]);
        setAiHint('');
        setExcludeFromHoldings(false);
    };

    const handleEdit = (tx: StockTransaction) => {
        if (!isPrivacyKeySet || tx._decryptionFailed) return;
        setEditingId(tx.id);
        setSymbol(tx.symbol);
        setMarket(tx.market);
        setAction(tx.action);
        setCurrency(tx.currency);
        setDate(tx.date);
        setQuantity(tx.quantity > 0 ? tx.quantity.toString() : '');
        if (tx.action === StockAction.DIVIDEND) {
            const totalPayout = tx.totalAmount + (tx.tax || 0);
            setPrice(totalPayout.toString());
            setTax(tx.tax ? tx.tax.toString() : '');
            setFees('');
            setCostBasis('');
        } else {
            setPrice(tx.pricePerShare.toString());
            setCostBasis(tx.costBasis ? tx.costBasis.toString() : '');
            setFees(tx.fees ? tx.fees.toString() : '');
            setTax(tx.tax ? tx.tax.toString() : '');
        }
        setExcludeFromHoldings(tx.excludeFromHoldings || false);
        setIsModalOpen(true);
    };

    const handleDeleteClick = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        if (!isPrivacyKeySet) return;
        setConfirmModal({
            isOpen: true,
            title: t.confirm_title,
            message: t.confirm_delete_message,
            onConfirm: async () => {
                setIsDeleting(true);
                try {
                    await deleteStockTransaction(id);
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    if (isModalOpen && editingId === id) setIsModalOpen(false);
                } finally {
                    setIsDeleting(false);
                }
            },
            isDestructive: true,
            confirmLabel: t.delete,
            isLoading: false
        });
    };

    const toggleSelection = (id: string) => {
        const newSet = new Set(selectedIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedIds(newSet);
    };

    const toggleAll = () => {
        if (selectedIds.size === filteredStockTransactions.length) setSelectedIds(new Set());
        else setSelectedIds(new Set(filteredStockTransactions.map(t => t.id)));
    };

    const handleBulkDelete = () => {
        if (selectedIds.size === 0 || !isPrivacyKeySet) return;
        setConfirmModal({
            isOpen: true,
            title: t.delete_multiple_transactions_title,
            message: t.delete_multiple_transactions_msg,
            onConfirm: async () => {
                setIsDeleting(true);
                try {
                    await deleteStockTransactions(Array.from(selectedIds));
                    setSelectedIds(new Set());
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

    const handleDeletePositionClick = (symbol: string) => {
        if (!isPrivacyKeySet) return;
        setConfirmModal({
            isOpen: true,
            title: t.delete_position,
            message: t.confirm_delete_position_msg,
            onConfirm: async () => {
                setIsDeleting(true);
                try {
                    await deleteStockPosition(symbol);
                    setSelectedStock(null);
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

    const stockHistory = useMemo(() => {
        if (!selectedStock) return [];
        return stockTransactions.filter(tx => tx.symbol === selectedStock.symbol).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }, [stockTransactions, selectedStock]);

    const toggleDetailSelection = (id: string) => {
        const newSet = new Set(selectedDetailIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedDetailIds(newSet);
    };

    const toggleAllDetail = () => {
        if (selectedDetailIds.size === stockHistory.length) setSelectedDetailIds(new Set());
        else setSelectedDetailIds(new Set(stockHistory.map(t => t.id)));
    };

    const handleBulkDeleteDetail = () => {
        if (selectedDetailIds.size === 0 || !isPrivacyKeySet) return;
        setConfirmModal({
            isOpen: true,
            title: t.delete_multiple_transactions_title,
            message: t.delete_multiple_transactions_msg,
            onConfirm: async () => {
                setIsDeleting(true);
                try {
                    await deleteStockTransactions(Array.from(selectedDetailIds));
                    setSelectedDetailIds(new Set());
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    if (stockHistory.length === selectedDetailIds.size) setSelectedStock(null);
                } finally {
                    setIsDeleting(false);
                }
            },
            isDestructive: true,
            confirmLabel: `${t.delete} ${selectedDetailIds.size}`,
            isLoading: false
        });
    };

    const handleFileChangeForPreview = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const files = Array.from(e.target.files);
            files.forEach(file => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64 = reader.result as string;
                    setPreviewImages(prev => [...prev, base64]);
                };
                reader.readAsDataURL(file as Blob);
            });
        }
    };

    const removeImagePreview = (index: number) => {
        setPreviewImages(prev => prev.filter((_, i) => i !== index));
    };

    const handleAnalyzeStockClick = async () => {
        if (previewImages.length === 0) {
            alert("Please upload at least one screenshot to analyze.");
            return;
        }

        setAnalyzingStock(true);
        try {
            const result = await analyzeStockScreenshot(previewImages, aiHint);

            if (result && result.transactions && result.transactions.length > 0) {
                setDetectedTransactions(result.transactions);
                setIsModalOpen(false);
                setShowImportModal(true);
                setPreviewImages([]);
                showNotification('success', 'Analysis complete');
            } else {
                showNotification('error', "AI could not detect any clear stock transactions.");
            }
        } catch (error: any) {
            console.error("AI Stock Analysis failed", error);
            showNotification('error', `Analysis failed: ${error.message || 'Unknown error'}`);
        } finally {
            setAnalyzingStock(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };


    const handleImport = async (index: number) => {
        setImportingIndex(index);
        try {
            const tx: any = detectedTransactions[index];
            const qty = Number(tx.quantity as any);
            const priceVal = Number(tx.price as any);
            const rawAction = (tx.action || '').toUpperCase();
            let mappedAction = StockAction.BUY;
            if (rawAction.includes('SELL') || rawAction.includes('SHORT')) mappedAction = StockAction.SELL;
            else if (rawAction.includes('DIV')) mappedAction = StockAction.DIVIDEND;

            await addStockTransaction({
                id: Date.now().toString() + index,
                symbol: String(tx.symbol).toUpperCase(),
                market: (tx.market_guess as StockMarket) || StockMarket.US,
                action: mappedAction,
                date: (tx.date as string) || new Date().toISOString().split('T')[0],
                quantity: qty,
                pricePerShare: priceVal,
                currency: (tx.currency as Currency) || Currency.USD,
                totalAmount: mappedAction === StockAction.DIVIDEND ? (qty * priceVal) : (qty * priceVal),
                tax: Number(tx.tax) || 0,
                fees: Number(tx.fees) || 0,
                costBasis: mappedAction === StockAction.SELL && tx.avgPrice ? Number(tx.avgPrice) : undefined
            });
            setDetectedTransactions(prev => prev.filter((_, i) => i !== index));
            if (detectedTransactions.length <= 1) setShowImportModal(false);
            fetchPricesForSymbols([String(tx.symbol).toUpperCase()]);
        } finally {
            setImportingIndex(null);
        }
    };

    const handleFormSubmitClick = (e: React.FormEvent) => {
        e.preventDefault();
        setConfirmModal({
            isOpen: true,
            title: t.confirm_details,
            message: t.confirm_save_changes,
            onConfirm: () => {
                processSubmit();
            },
            isDestructive: false,
            confirmLabel: t.save,
            isLoading: false
        });
    };

    const processSubmit = async () => {
        setIsSubmitting(true);
        try {
            const qty = parseFloat(quantity) || 0;
            const p = parseFloat(price) || 0;
            const feesAmt = parseFloat(fees) || 0;
            const taxAmt = parseFloat(tax) || 0;
            const costBasisAmt = parseFloat(costBasis) || 0;
            const sym = symbol.toUpperCase();
            let total = 0;
            if (action === StockAction.DIVIDEND) total = p - taxAmt;
            else total = qty * p;

            const newTx: StockTransaction = {
                id: editingId || Date.now().toString(),
                symbol: sym,
                market,
                action,
                date,
                quantity: action === StockAction.DIVIDEND ? 0 : qty,
                pricePerShare: action === StockAction.DIVIDEND ? 0 : p,
                currency,
                totalAmount: total,
                fees: feesAmt,
                tax: taxAmt,
                excludeFromHoldings: action === StockAction.SELL ? excludeFromHoldings : false,
                costBasis: action === StockAction.SELL ? costBasisAmt : undefined
            };

            if (editingId) {
                await editStockTransaction(newTx);
            } else {
                await addStockTransaction(newTx);
                fetchPricesForSymbols([sym]);
            }
            setIsModalOpen(false);
            setConfirmModal(prev => ({ ...prev, isOpen: false }));
            resetForm();
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRefreshAll = () => {
        const symbols = stockPositions.map(p => p.symbol);
        if (symbols.length > 0) fetchPricesForSymbols(symbols, true);
    };

    const handleCheckDividends = async () => {
        setCheckingDividends(true);
        await checkForDividends(true);
        setCheckingDividends(false);
    };

    const acceptDividend = (div: { symbol: string, amount: number, date: string, taxRate?: number }) => {
        setSymbol(div.symbol);
        setAction(StockAction.DIVIDEND);
        setDate(div.date);
        const pos = stockPositions.find(p => p.symbol === div.symbol);
        let totalPayout = 0;
        let estimatedTax = 0;
        if (pos) {
            const qty = pos.quantity;
            totalPayout = qty * div.amount;
            const rate = div.taxRate !== undefined ? div.taxRate : (pos.market === StockMarket.US ? 0.30 : 0);
            estimatedTax = totalPayout * rate;
            setCurrency(pos.currency);
            setMarket(pos.market);
        } else {
            totalPayout = div.amount;
            setCurrency(Currency.USD);
            setMarket(StockMarket.US);
        }
        setPrice(totalPayout.toFixed(2));
        setTax(estimatedTax > 0 ? estimatedTax.toFixed(2) : '');
        clearDetectedDividend(div.symbol, div.date);
        setIsModalOpen(true);
    };

    const handleDismissOne = (div: { symbol: string, date: string }) => {
        setConfirmModal({
            isOpen: true,
            title: t.confirm_dismiss,
            message: t.confirm_dismiss_msg,
            onConfirm: () => {
                clearDetectedDividend(div.symbol, div.date);
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
            },
            isDestructive: true,
            confirmLabel: t.dismiss,
            isLoading: false
        });
    };

    const handleDismissAll = () => {
        setConfirmModal({
            isOpen: true,
            title: t.confirm_dismiss_all,
            message: t.confirm_dismiss_all_msg,
            onConfirm: () => {
                clearAllDetectedDividends();
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
            },
            isDestructive: true,
            confirmLabel: t.dismiss_all,
            isLoading: false
        });
    }

    const sellPreview = useMemo(() => {
        if (action !== StockAction.SELL) return null;
        const q = parseFloat(quantity) || 0;
        const p = parseFloat(price) || 0;
        const c = parseFloat(costBasis) || 0;
        const f = parseFloat(fees) || 0;
        const t = parseFloat(tax) || 0;
        const proceeds = q * p;
        const cost = q * c;
        const netProfit = proceeds - cost - f - t;
        const pos = stockPositions.find(pos => pos.symbol === symbol.toUpperCase());
        const available = pos ? pos.quantity : 0;
        const remaining = available - q;
        const isInvalid = !editingId && remaining < 0;
        return { proceeds, cost, netProfit, available, remaining, isInvalid };
    }, [action, quantity, price, costBasis, fees, tax, symbol, stockPositions, editingId]);

    const renderSortIcon = (key: keyof StockTransaction) => {
        if (sortConfig.key !== key) return <ArrowUpDown size={14} className="ml-1 text-gray-300" />;
        return sortConfig.direction === 'asc' ? <ArrowUp size={14} className="ml-1 text-blue-500" /> : <ArrowDown size={14} className="ml-1 text-blue-500" />;
    };

    const handleCostClick = () => {
        const items: DrillDownItem[] = filteredStockPositions.map(pos => ({
            id: pos.symbol,
            label: pos.symbol,
            subLabel: `Cost of ${pos.quantity} units`,
            amount: convertAmount(pos.averageCost * pos.quantity, pos.currency, baseCurrency),
            currency: baseCurrency,
            type: 'neutral' as const
        })).sort((a, b) => b.amount - a.amount);

        setDrillDownConfig({
            isOpen: true,
            title: "Total Invested (Cost of Current Holdings)",
            items,
            total: investmentData.costOfCurrentHoldings,
            unit: baseCurrency
        });
    };

    const handleValueClick = () => {
        const items: DrillDownItem[] = filteredStockPositions.map(pos => ({
            id: pos.symbol,
            label: pos.symbol,
            subLabel: `Value of ${pos.quantity} units`,
            amount: convertAmount(pos.currentPrice * pos.quantity, pos.currency, baseCurrency),
            currency: baseCurrency,
            type: 'positive' as const
        })).sort((a, b) => b.amount - a.amount);

        setDrillDownConfig({
            isOpen: true,
            title: "Current Portfolio Value",
            items,
            total: investmentData.currentPortfolioValue,
            unit: baseCurrency
        });
    };

    const openStockDetails = (pos: StockPosition) => {
        setSelectedStock(pos);
        setSelectedDetailIds(new Set());
        setIsDetailSelecting(false);
    };

    const openSellModal = (pos: StockPosition) => {
        resetForm();
        setSymbol(pos.symbol);
        setAction(StockAction.SELL);
        setMarket(pos.market);
        setCurrency(pos.currency);
        setCostBasis(pos.averageCost.toFixed(3));
        setSelectedStock(null);
        setIsModalOpen(true);
    };

    return (
        <div className="space-y-6 pb-24 md:pb-0">
            <DrillDownModal isOpen={drillDownConfig.isOpen} onClose={() => setDrillDownConfig(prev => ({ ...prev, isOpen: false }))} title={drillDownConfig.title} items={drillDownConfig.items} unit={drillDownConfig.unit} total={drillDownConfig.total} />
            <CalculatorModal isOpen={calcState.isOpen} onClose={() => setCalcState(prev => ({ ...prev, isOpen: false }))} onConfirm={handleCalculatorConfirm} initialValue={calcState.initialValue} title="Calculator" />
            {(() => {
                const pos = priceSheetSymbol ? stockPositions.find(p => p.symbol === priceSheetSymbol) : null;
                if (!pos) return null;
                const style = pos.priceStatus ? PRICE_STATUS_STYLE[pos.priceStatus] : null;
                const tt = t as unknown as Record<string, string>;
                return (
                    <StockPriceSheet pos={pos} t={tt}
                        statusLabel={style ? `${style.icon} ${tt[style.key]}` : tt.price_unchecked}
                        asOfLabel={formatAsOf(pos.priceAsOf)}
                        refreshing={refreshingPrices || claudeCheckingPrices}
                        onRefresh={() => fetchPricesForSymbols([pos.symbol], true)}
                        onSaveManual={price => { setManualPrice(pos.symbol, price); setPriceSheetSymbol(null); }}
                        onClose={() => setPriceSheetSymbol(null)} />
                );
            })()}
            <ConfirmationModal isOpen={confirmModal.isOpen} title={confirmModal.title} message={confirmModal.message} onConfirm={confirmModal.onConfirm} onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))} isDestructive={confirmModal.isDestructive} confirmLabel={confirmModal.confirmLabel} isLoading={isSubmitting || isDeleting} />

            <div className="flex flex-col gap-4">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div>
                        <h2 className="text-2xl font-bold text-gray-800">{t.stock_portfolio}</h2>
                        <div className="flex gap-4 mt-1 text-sm text-gray-500"><span className="flex items-center text-green-600 font-medium">Base Currency: {baseCurrency}</span></div>
                    </div>

                    <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                        <button onClick={() => { setActiveTab('portfolio'); setSelectedIds(new Set()); }} className={`px-4 py-2 rounded-lg font-medium transition-colors border flex-1 sm:flex-none ${activeTab === 'portfolio' ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{t.portfolio}</button>
                        <button onClick={() => { setActiveTab('transactions'); setSelectedIds(new Set()); }} className={`px-4 py-2 rounded-lg font-medium transition-colors border flex-1 sm:flex-none ${activeTab === 'transactions' ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{t.transactions}</button>
                        <button onClick={() => { setActiveTab('plan'); setSelectedIds(new Set()); }} className={`px-4 py-2 rounded-lg font-medium transition-colors border flex-1 sm:flex-none ${activeTab === 'plan' ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{t.ip_tab}</button>
                        <button onClick={() => { setActiveTab('lookback'); setSelectedIds(new Set()); }} className={`px-4 py-2 rounded-lg font-medium transition-colors border flex-1 sm:flex-none ${activeTab === 'lookback' ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{t.lb_tab}</button>
                    </div>
                </div>

                {/* Multi-Select Filters */}
                {activeTab !== 'plan' && activeTab !== 'lookback' && (
                <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-4">
                    <button type="button" onClick={() => setFiltersOpen(open => !open)} aria-expanded={filtersOpen} className="w-full flex items-center gap-2 text-sm font-bold text-gray-700">
                        <Filter size={16} className="text-indigo-600" /> {t.filter_stocks}
                        {activeFilterCount > 0 && <span className="bg-indigo-100 text-indigo-700 text-xs font-semibold px-2 py-0.5 rounded-full">{activeFilterCount}</span>}
                        <ChevronDown size={16} className={`ml-auto text-gray-400 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {filtersOpen && (<>

                    {/* Row 1: Multi-term symbol chip search — chips are stored as uppercase */}
                    <div className="flex items-center gap-2">
                        <div
                            className="relative flex-1 flex flex-wrap items-center gap-1.5 min-h-[42px] pl-9 pr-3 py-1.5 rounded-xl border border-gray-200 bg-gray-50 focus-within:ring-2 focus-within:ring-indigo-500 cursor-text"
                            onClick={() => searchInputRef.current?.focus()}
                        >
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
                            {searchTerms.map((term, i) => (
                                <span key={i} className="flex items-center gap-1 bg-indigo-100 text-indigo-700 text-xs font-semibold px-2 py-0.5 rounded-full uppercase">
                                    {term}
                                    <button onClick={() => removeSearchTerm(i)} className="hover:text-indigo-900 leading-none"><X size={11} /></button>
                                </span>
                            ))}
                            <input
                                ref={searchInputRef}
                                type="text"
                                placeholder={searchTerms.length === 0 ? t.search_symbol_placeholder : ''}
                                value={searchInput}
                                onChange={e => setSearchInput(e.target.value.toUpperCase())}
                                onKeyDown={handleSearchKeyDown}
                                onBlur={() => { if (searchInput.trim()) addSearchTerm(searchInput); }}
                                className="flex-1 min-w-[100px] bg-transparent text-sm outline-none uppercase"
                            />
                        </div>
                        {searchTerms.length > 1 && (
                            <button
                                onClick={() => setSearchMode(prev => prev === 'AND' ? 'OR' : 'AND')}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-black uppercase transition-colors border flex-shrink-0 ${searchMode === 'AND' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-200 hover:bg-indigo-50'}`}
                                title={searchMode === 'AND' ? t.search_mode_and : t.search_mode_or}
                            >
                                {searchMode}
                            </button>
                        )}
                    </div>

                    {/* Date Navigation (Only for Transactions Tab) - Responsive Layout */}
                    {activeTab === 'transactions' && (
                        <>
                        <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-2">
                            {/* Row 1 (Mobile): Navigation + Refresh */}
                            <div className="flex items-center justify-between md:justify-start gap-2 w-full md:w-auto">
                                <div className="flex flex-1 md:flex-none items-center justify-center gap-1 bg-white border border-gray-200 p-1 rounded-xl shadow-sm overflow-x-auto">
                                    <div className="flex border-r border-gray-100 pr-1 mr-1 flex-shrink-0">
                                        <button onClick={() => adjustRange('year', -1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-indigo-600 rounded-lg transition-colors" title={t.prev_year_btn}><ChevronsLeft size={16} /></button>
                                        <button onClick={() => adjustRange('month', -1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-indigo-600 rounded-lg transition-colors" title={t.prev_month_btn}><ChevronLeft size={16} /></button>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="bg-transparent text-[10px] md:text-xs font-bold text-gray-700 outline-none w-20 md:w-28" />
                                        <span className="text-gray-300">-</span>
                                        <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="bg-transparent text-[10px] md:text-xs font-bold text-gray-700 outline-none w-20 md:w-28" />
                                    </div>
                                    <div className="flex border-l border-gray-100 pl-1 ml-1 flex-shrink-0">
                                        <button onClick={() => adjustRange('month', 1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-indigo-600 rounded-lg transition-colors" title={t.next_month_btn}><ChevronRight size={16} /></button>
                                        <button onClick={() => adjustRange('year', 1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-indigo-600 rounded-lg transition-colors" title={t.next_year_btn}><ChevronsRight size={16} /></button>
                                    </div>
                                </div>

                                <button onClick={() => setDateRange('month')} className="p-2 bg-white border border-gray-200 text-gray-400 hover:text-indigo-600 hover:border-indigo-200 rounded-xl transition-all shadow-sm flex-shrink-0" title="Reset to Current Month">
                                    <RefreshCcw size={16} />
                                </button>
                            </div>

                            {/* Row 2 (Mobile): Quick Actions + Time Machine */}
                            <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 no-scrollbar w-full md:w-auto">
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                    <button onClick={() => setDateRange('today')} className="px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-100 rounded-lg transition-all shadow-sm">{t.today}</button>
                                    <button onClick={() => setDateRange('month')} className="px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-100 rounded-lg transition-all shadow-sm">{t.this_month}</button>
                                    <button onClick={() => setDateRange('year')} className="px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-100 rounded-lg transition-all shadow-sm">{t.this_year}</button>
                                </div>

                                <div className="w-px h-6 bg-gray-200 mx-1 flex-shrink-0 hidden md:block"></div>

                                <div className="flex items-center gap-2 bg-gray-50/50 px-2 py-1.5 rounded-xl border border-dashed border-gray-300 flex-shrink-0 ml-auto md:ml-0">
                                    <History size={14} className="text-gray-400" />
                                    <input type="number" value={jumpValue} onChange={e => setJumpValue(e.target.value)} className="w-6 bg-transparent text-center font-bold text-gray-700 outline-none text-xs" min="1" />
                                    <select value={jumpUnit} onChange={e => setJumpUnit(e.target.value as any)} className="bg-transparent text-[10px] font-bold text-gray-500 outline-none cursor-pointer">
                                        <option value="month">mo</option>
                                        <option value="year">yr</option>
                                    </select>
                                    <button onClick={jumpBack} className="bg-gray-800 text-white px-2 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-black transition-all active:scale-95 ml-1">Go</button>
                                </div>
                            </div>
                        </div>

                        {/* Extra date range chips for multi-period filtering */}
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                onClick={addExtraDateRange}
                                disabled={!startDate && !endDate}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-dashed border-indigo-300 text-indigo-500 hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                                <Plus size={12} /> {t.add_date_range}
                            </button>
                            {extraDateRanges.map(r => (
                                <span key={r.id} className="flex items-center gap-1 bg-indigo-50 text-indigo-700 text-xs font-medium px-2 py-0.5 rounded-full border border-indigo-100">
                                    {r.start || '…'} – {r.end || '…'}
                                    <button onClick={() => setExtraDateRanges(prev => prev.filter(x => x.id !== r.id))} className="hover:text-indigo-900 leading-none ml-0.5"><X size={11} /></button>
                                </span>
                            ))}
                        </div>
                        </>
                    )}

                    {/* Row 3: Dropdown Filters */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-3 border-t border-gray-100">
                        {activeTab === 'transactions' && (
                            <div className="lg:col-span-2 relative">
                                <button onClick={() => setShowActionFilter(!showActionFilter)} className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-gray-50 flex justify-between items-center text-gray-700">
                                    <span>{filterActions.length === 0 ? "All Actions" : `${filterActions.length} Selected`}</span><ChevronDown size={14} />
                                </button>
                                {showActionFilter && (
                                    <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 p-2 space-y-1">
                                        {Object.values(StockAction).map(a => (
                                            <div key={String(a)} onClick={() => toggleFilter(a, setFilterActions)} className="flex items-center gap-2 p-2 hover:bg-gray-50 cursor-pointer rounded text-sm">
                                                {filterActions.includes(a) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}{a}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Market Filter */}
                        <div className="lg:col-span-2 relative">
                            <button onClick={() => setShowMarketFilter(!showMarketFilter)} className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-gray-50 flex justify-between items-center text-gray-700">
                                <span>{filterMarkets.length === 0 ? "All Markets" : `${filterMarkets.length} Selected`}</span><ChevronDown size={14} />
                            </button>
                            {showMarketFilter && (
                                <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 p-2 space-y-1">
                                    {Object.values(StockMarket).map(m => (
                                        <div key={String(m)} onClick={() => toggleFilter(m, setFilterMarkets)} className="flex items-center gap-2 p-2 hover:bg-gray-50 cursor-pointer rounded text-sm">
                                            {filterMarkets.includes(m) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}{m}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Currency Filter */}
                        <div className="lg:col-span-2 relative">
                            <button onClick={() => setShowCurrencyFilter(!showCurrencyFilter)} className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-gray-50 flex justify-between items-center text-gray-700">
                                <span>{filterCurrencies.length === 0 ? "All Currencies" : `${filterCurrencies.length} Selected`}</span><ChevronDown size={14} />
                            </button>
                            {showCurrencyFilter && (
                                <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 p-2 space-y-1">
                                    {Object.values(Currency).map(c => (
                                        <div key={String(c)} onClick={() => toggleFilter(c, setFilterCurrencies)} className="flex items-center gap-2 p-2 hover:bg-gray-50 cursor-pointer rounded text-sm">
                                            {filterCurrencies.includes(c) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}{c}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="lg:col-span-1"><button onClick={handleClearFilters} className="w-full h-full flex items-center justify-center gap-1 text-xs font-bold text-red-500 bg-red-50 hover:bg-red-100 rounded-lg transition-colors py-2 lg:py-0 border border-red-100" title="Reset Filters"><X size={14} /> Clear</button></div>
                    </div>
                    </>)}
                </div>
                )}
            </div>

            {activeTab === 'plan' && <InvestmentPlanPanel />}
            {activeTab === 'lookback' && <StockLookbackPanel />}

            {detectedDividends.length > 0 && isPrivacyKeySet && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col gap-4 animate-fade-in relative z-0">
                    <div className="flex justify-between items-start"><div className="flex items-start gap-3"><div className="bg-amber-100 p-2 rounded-lg text-amber-600"><Gift size={20} /></div><div><h4 className="font-bold text-amber-900">Detected Dividends</h4><p className="text-sm text-amber-700">AI found {detectedDividends.length} potential dividends.</p></div></div><button onClick={handleDismissAll} className="text-amber-700 hover:text-amber-900 text-xs font-bold bg-amber-100 hover:bg-amber-200 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"><X size={14} /> {t.dismiss_all}</button></div><div className="flex gap-3 overflow-x-auto pb-2 pt-4 px-1">{detectedDividends.map((div, i) => (<div key={i} className="flex-shrink-0 relative group"><button onClick={() => acceptDividend(div)} className="bg-amber-600 text-white text-xs px-4 py-2 rounded-lg hover:bg-amber-700 transition-colors flex flex-col items-start min-w-[140px] shadow-sm relative overflow-hidden"><span className="font-bold text-sm mb-1">{div.symbol}</span><div className="flex justify-between w-full opacity-90 text-[10px]"><span>Per Share: {div.amount}</span></div><span className="opacity-75 text-[10px]">{div.date}</span>{div.status && (<span title={[div.note, ...(div.sources || []).map(s => `${s.source}: ${s.amount} (${s.date})`)].filter(Boolean).join('\n')} className="text-[10px] mt-0.5">{PRICE_STATUS_STYLE[div.status].icon} {div.sources?.length || 0} {t.price_sources}</span>)}</button><button onClick={(e) => { e.stopPropagation(); handleDismissOne(div); }} className="absolute -top-3 -right-3 bg-white text-gray-400 border border-gray-200 rounded-full p-1.5 shadow-md z-20 hover:text-red-500 hover:border-red-300 hover:bg-red-50 hover:scale-110 transition-all" title={t.dismiss}><X size={16} strokeWidth={2.5} /></button></div>))}</div>
                </div>
            )}

            {activeTab === 'portfolio' && (
                <div className="bg-gradient-to-r from-gray-900 to-gray-800 rounded-2xl p-6 text-white shadow-xl flex flex-col gap-6">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-gray-700 pb-4">
                        <div className="flex items-center gap-4">
                            <div className="bg-white/10 p-3 rounded-full"><TrendingUp size={24} className="text-blue-300" /></div>
                            <div>
                                <div className="text-gray-400 text-xs uppercase tracking-wider mb-1 flex items-center gap-1">
                                    {t.total_earnings}<Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleEarningsClick} />
                                </div>
                                <div className="flex items-baseline gap-2">
                                    <div className="text-2xl font-bold">{baseCurrency} {investmentData.totalEarnings.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                    {investmentData.costOfCurrentHoldings > 0 && (
                                        <div className={`text-sm font-medium ${investmentData.totalEarnings >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                            ({investmentData.totalEarnings >= 0 ? '+' : ''}
                                            {((investmentData.totalEarnings / investmentData.costOfCurrentHoldings) * 100).toFixed(2)}%)
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            {([
                                { busy: refreshingPrices || claudeCheckingPrices, onClick: handleRefreshAll, Icon: RefreshCw, label: t.refresh_prices, busyLabel: claudeCheckingPrices ? t.claude_checking : t.refreshing_prices },
                                { busy: checkingDividends, onClick: handleCheckDividends, Icon: Gift, label: t.check_dividends, busyLabel: t.checking_dividends },
                            ]).map(({ busy, onClick, Icon, label, busyLabel }) => (
                                <button key={label} onClick={onClick} disabled={busy} aria-busy={busy} className={`flex items-center gap-2 text-xs text-white px-3 py-2 rounded-lg transition-colors disabled:cursor-wait ${busy ? 'bg-white/10 ring-1 ring-inset ring-white/30' : 'bg-white/20 hover:bg-white/30'}`}>
                                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />}
                                    {/* both labels share one cell so the width doesn't jump */}
                                    <span className="grid">
                                        <span className={`col-start-1 row-start-1 ${busy ? 'invisible' : ''}`}>{label}</span>
                                        <span className={`col-start-1 row-start-1 ${busy ? '' : 'invisible'}`}>{busyLabel}</span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
                        <div className="bg-white/5 p-3 rounded-xl border border-gray-700">
                            <div className="text-gray-400 text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1">{t.portfolio_cost}<Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleCostClick} /></div>
                            <div className="text-lg font-bold text-white">{baseCurrency} {investmentData.costOfCurrentHoldings.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                        </div>
                        <div className="bg-white/5 p-3 rounded-xl border border-gray-700">
                            <div className="text-gray-400 text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1">{t.portfolio_value}<Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleValueClick} /></div>
                            <div className="text-lg font-bold text-blue-400">{baseCurrency} {investmentData.currentPortfolioValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                        </div>
                        <div className="bg-white/5 p-3 rounded-xl border border-gray-700">
                            <div className="text-gray-400 text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1"><Banknote size={12} /> Realized P/L<Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleRealizedClick} /></div>
                            <div className={`flex flex-col`}>
                                <div className={`text-lg font-bold ${investmentData.realizedPL >= 0 ? 'text-green-400' : 'text-red-400'}`}>{investmentData.realizedPL >= 0 ? '+' : ''}{baseCurrency} {investmentData.realizedPL.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                {investmentData.costOfCurrentHoldings > 0 && (
                                    <div className={`text-[10px] ${investmentData.realizedPL >= 0 ? 'text-green-400/70' : 'text-red-400/70'}`}>
                                        {investmentData.realizedPL >= 0 ? '+' : ''}{((investmentData.realizedPL / investmentData.costOfCurrentHoldings) * 100).toFixed(2)}%
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="bg-white/5 p-3 rounded-xl border border-gray-700">
                            <div className="text-gray-400 text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1"><LineChart size={12} /> Unrealized P/L<Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleUnrealizedClick} /></div>
                            <div className={`flex flex-col`}>
                                <div className={`text-lg font-bold ${investmentData.unrealizedPL >= 0 ? 'text-blue-400' : 'text-red-400'}`}>{investmentData.unrealizedPL >= 0 ? '+' : ''}{baseCurrency} {investmentData.unrealizedPL.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                {investmentData.costOfCurrentHoldings > 0 && (
                                    <div className={`text-[10px] ${investmentData.unrealizedPL >= 0 ? 'text-blue-400/70' : 'text-red-400/70'}`}>
                                        {investmentData.unrealizedPL >= 0 ? '+' : ''}{((investmentData.unrealizedPL / investmentData.costOfCurrentHoldings) * 100).toFixed(2)}%
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className={`p-3 rounded-xl border ${investmentData.holdingsTotalReturn >= 0 ? 'bg-emerald-500/10 border-emerald-500/40' : 'bg-red-500/10 border-red-500/40'}`}
                            title={language === Language.ZH ? '现有持仓：市值 + 已收股息 − 买入成本' : 'Current holdings: market value + dividends received − cost'}>
                            <div className="text-gray-300 text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1"><TrendingUp size={12} /> {language === Language.ZH ? '持仓总回报（含股息）' : 'Holdings total return'}</div>
                            <div className="flex flex-col">
                                <div className={`text-lg font-bold ${investmentData.holdingsTotalReturn >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{investmentData.holdingsTotalReturn >= 0 ? '+' : ''}{baseCurrency} {investmentData.holdingsTotalReturn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                {investmentData.costOfCurrentHoldings > 0 && (
                                    <div className={`text-[10px] ${investmentData.holdingsTotalReturn >= 0 ? 'text-emerald-400/70' : 'text-red-400/70'}`}>
                                        {investmentData.holdingsTotalReturn >= 0 ? '+' : ''}{((investmentData.holdingsTotalReturn / investmentData.costOfCurrentHoldings) * 100).toFixed(2)}% · {language === Language.ZH ? '市值+股息−成本' : 'value + divs − cost'}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="bg-white/5 p-3 rounded-xl border border-gray-700">
                            <div className="text-gray-400 text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1"><Gift size={12} /> {t.dividend_earnings}<Info className="w-3 h-3 cursor-pointer opacity-50 hover:opacity-100" onClick={handleDividendsClick} /></div>
                            <div className={`flex flex-col`}>
                                <div className="text-lg font-bold text-yellow-400">+{baseCurrency} {investmentData.totalDividends.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                {investmentData.costOfCurrentHoldings > 0 && (
                                    <div className="text-[10px] text-yellow-400/70">
                                        +{((investmentData.totalDividends / investmentData.costOfCurrentHoldings) * 100).toFixed(2)}%
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'portfolio' && stockPositions.length > 0 && (
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                    <div className="flex justify-between items-center mb-4"><h3 className="font-bold text-gray-800 flex items-center gap-2"><PieChartIcon size={20} /> {t.portfolio_allocation}</h3><Info className="w-4 h-4 text-gray-400 cursor-pointer hover:text-blue-600" onClick={handleAllocationClick} /></div>
                    <div className="h-64"><ResponsiveContainer width="100%" height="100%" minWidth={0}><PieChart><Pie data={allocationData} innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">{allocationData.map((entry, index) => <Cell key={`cell-${index}`} fill={chartColor(index)} />)}</Pie><Tooltip formatter={(val: number) => `${baseCurrency} ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} /><Legend /></PieChart></ResponsiveContainer></div>
                </div>
            )}

            {activeTab === 'portfolio' && filteredStockPositions.length > 1 && (
                <div className="flex items-center gap-2 pt-2">
                    <span className="text-sm font-bold text-gray-500 flex items-center gap-1 shrink-0"><ArrowUpDown size={14} />{language === Language.ZH ? '排序' : 'Sort'}</span>
                    <select
                        value={holdingSort.key}
                        onChange={e => {
                            const opt = HOLDING_SORTS.find(o => o.key === e.target.value)!;
                            setHoldingSort({ key: opt.key, dir: opt.dir });
                        }}
                        className="min-w-0 flex-1 sm:flex-none bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium text-gray-700 shadow-sm outline-none focus:border-indigo-300 cursor-pointer"
                    >
                        {HOLDING_SORTS.map(o => <option key={o.key} value={o.key}>{language === Language.ZH ? o.zh : o.en}</option>)}
                    </select>
                    {holdingSort.key !== 'custom' && (
                        <button
                            onClick={() => setHoldingSort(s => ({ ...s, dir: s.dir === 'asc' ? 'desc' : 'asc' }))}
                            className="shrink-0 flex items-center gap-1 bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium text-gray-600 shadow-sm hover:text-indigo-600 hover:border-indigo-200"
                            title={language === Language.ZH ? '切换升序 / 降序' : 'Toggle ascending / descending'}
                        >
                            {holdingSort.dir === 'desc' ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
                            {holdingSort.key === 'recentBuy'
                                ? (holdingSort.dir === 'desc' ? (language === Language.ZH ? '新→旧' : 'Newest') : (language === Language.ZH ? '旧→新' : 'Oldest'))
                                : holdingSort.key === 'symbol'
                                    ? (holdingSort.dir === 'asc' ? 'A→Z' : 'Z→A')
                                    : (holdingSort.dir === 'desc' ? (language === Language.ZH ? '高→低' : 'High→low') : (language === Language.ZH ? '低→高' : 'Low→high'))}
                        </button>
                    )}
                </div>
            )}

            {activeTab === 'portfolio' && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-2" data-auto-scroll="true">
                    {sortedStockPositions.map((pos) => {
                        const marketValue = pos.quantity * pos.currentPrice;
                        const costBasis = pos.quantity * pos.averageCost;
                        const pl = marketValue - costBasis;
                        const plPercent = costBasis > 0 ? (pl / costBasis) * 100 : 0;
                        const totalDivs = stockTransactions.filter(t => t.symbol === pos.symbol && t.action === StockAction.DIVIDEND && !t._decryptionFailed).reduce((sum, t) => sum + t.totalAmount, 0);
                        // 总回报：市值 + 已收股息（税后）− 现有持仓的买入成本
                        const totalReturn = marketValue + totalDivs - costBasis;
                        const totalReturnPct = costBasis > 0 ? (totalReturn / costBasis) * 100 : 0;
                        return (
                            <div
                                key={pos.symbol}
                                draggable
                                onDragStart={(e) => {
                                    e.stopPropagation();
                                    setDraggingStockSymbol(pos.symbol);
                                    e.dataTransfer.effectAllowed = 'move';
                                    e.dataTransfer.setData('text/plain', pos.symbol);
                                }}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                    autoScrollDuringDrag(e.clientY);
                                }}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleDropStock(pos.symbol);
                                    setDraggingStockSymbol(null);
                                }}
                                onDragEnd={() => setDraggingStockSymbol(null)}
                                onClick={() => openStockDetails(pos)}
                                className={`bg-white p-6 rounded-2xl shadow-sm border border-gray-100 relative group animate-fade-in cursor-grab select-none hover:shadow-md transition-all active:cursor-grabbing ${draggingStockSymbol === pos.symbol ? 'opacity-50 ring-2 ring-indigo-300' : ''}`}
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <div>
                                        <h3 className="text-xl font-bold text-gray-800 flex items-center gap-1">{pos.symbol} <ChevronRight size={16} className="text-gray-400 group-hover:text-indigo-600" /></h3>
                                        <div className="flex gap-2 mt-1"><span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{pos.market}</span><span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{pos.currency}</span></div>
                                    </div>
                                    <button type="button" className="text-right rounded-lg -m-1 p-1 active:bg-gray-100"
                                        onClick={(e) => { e.stopPropagation(); setPriceSheetSymbol(pos.symbol); }}
                                        onDragStart={(e) => e.preventDefault()}>
                                        <div className="text-sm text-gray-500 flex items-center justify-end gap-1">{t.price}<Pencil size={11} className="text-gray-400" /></div>
                                        <div className="font-bold flex flex-col items-end gap-0.5">
                                            <div className={`flex items-center gap-1 ${refreshingPrices ? 'animate-pulse text-gray-400' : ''}`}>
                                                {pos.currentPrice > 0 ? (
                                                    <>
                                                        {Number(pos.currentPrice).toFixed(2)}
                                                        <div title={describePrice(pos, t as unknown as Record<string, string>)} className={`w-2 h-2 rounded-full ${pos.priceStatus ? PRICE_STATUS_STYLE[pos.priceStatus].dot : 'bg-gray-300'} ${pos.priceStatus === 'confirmed' ? 'animate-pulse' : ''}`}></div>
                                                    </>
                                                ) : <span className="text-gray-400">-</span>}
                                            </div>
                                            {pos.currentPrice > 0 && pos.currency !== baseCurrency && (
                                                <div className="text-[10px] text-blue-600 font-medium leading-none">
                                                    ≈ {baseCurrency} {convertAmount(pos.currentPrice, pos.currency, baseCurrency).toFixed(2)}
                                                </div>
                                            )}
                                            {pos.currentPrice > 0 && pos.priceStatus && (
                                                <div title={describePrice(pos, t as unknown as Record<string, string>)} className={`text-[10px] font-medium leading-none ${pos.priceStatus === 'unconfirmed' ? 'text-amber-600' : 'text-gray-400'}`}>
                                                    {PRICE_STATUS_STYLE[pos.priceStatus].icon} {formatAsOf(pos.priceAsOf)}{pos.priceSources?.length ? ` · ${pos.priceSources.length} ${t.price_sources}` : ''}
                                                </div>
                                            )}
                                        </div>
                                    </button>
                                </div>
                                <div className="grid grid-cols-2 gap-4 my-4 py-3 border-t border-b border-gray-50">
                                    <div>
                                        <div className="text-xs text-gray-400">{t.quantity}</div>
                                        <div className="font-semibold">{pos.quantity}</div>
                                    </div>
                                    <div className="text-right">
                                        <div className="text-[10px] uppercase font-bold text-gray-400 mb-0.5">{t.avg_cost}</div>
                                        <div className="flex flex-col items-end">
                                            <div className="font-bold text-lg text-gray-800 leading-none">{Number(pos.averageCost).toFixed(2)}</div>
                                            {pos.averageCost > 0 && pos.currency !== baseCurrency && (
                                                <div className="text-[10px] text-blue-600 font-bold mt-1">
                                                    ≈ {baseCurrency} {convertAmount(pos.averageCost, pos.currency, baseCurrency).toFixed(2)}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                               
                                {totalDivs > 0 && (
                                    <div className="mb-3 flex justify-between items-center bg-amber-50/50 px-4 py-2.5 rounded-2xl border border-amber-100/50 hover:bg-amber-100/40 transition-colors">
                                        <div className="flex flex-col">
                                            <span className="text-[11px] font-bold text-amber-500 flex items-center gap-1.5">{t.dividend}</span>
                                            <span className="text-xs font-bold text-amber-700/80 mt-0.5">{t.dividends_earned}</span>
                                        </div>
                                        <div className="flex flex-col items-end">
                                            <span className="text-sm font-bold text-green-700">{totalDivs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            {pos.currency !== baseCurrency && (
                                                <div className="text-[10px] text-indigo-500 font-bold mt-1.5">
                                                    <span className="opacity-50">≈</span> {baseCurrency} {convertAmount(totalDivs, pos.currency, baseCurrency).toFixed(2)}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                                <div className={`flex justify-between items-end p-3 rounded-xl border ${pl >= 0 ? 'bg-green-50/50 border-green-100' : 'bg-red-50/50 border-red-100'}`}>
                                    <div>
                                        <div className="text-xs text-gray-400 mb-0.5">Market Value</div>
                                        <div className="font-bold text-lg text-gray-800">{pos.currency} {marketValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                        {pos.currency !== baseCurrency && (
                                            <div className="text-xs text-blue-600 font-bold">
                                                ≈ {baseCurrency} {convertAmount(marketValue, pos.currency, baseCurrency).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </div>
                                        )}
                                        <div className="mt-1 flex flex-col">
                                            <div className="text-[10px] text-gray-400">Cost: {pos.currency} {costBasis.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                            {pos.currency !== baseCurrency && (
                                                <div className="text-xs text-indigo-600 font-bold mt-1.5 flex items-center gap-1">
                                                    <span className="opacity-50">≈</span> {baseCurrency} {convertAmount(marketValue, pos.currency, baseCurrency).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </div>
                                            )}
                                        </div>

                                        <div className="mt-5 space-y-2">
                                            <div className="flex items-baseline gap-2">
                                                <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider w-20">{t.invest_cost}:</span>
                                                <span className="text-sm font-bold text-gray-700">{pos.currency} {costBasis.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                            {pos.currency !== baseCurrency && (
                                                <div className="text-[10px] text-indigo-500/70 font-bold pl-[88px] -mt-1">
                                                    <span className="opacity-50">≈</span> {baseCurrency} {convertAmount(costBasis, pos.currency, baseCurrency).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-col items-end justify-between text-right">
                                        <div className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black shadow-sm ${pl >= 0 ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}`}>
                                            {pl >= 0 ? <TrendingUp size={12} strokeWidth={3} /> : <TrendingDown size={12} strokeWidth={3} />}
                                            {pl >= 0 ? '+' : ''}{Number(plPercent).toFixed(2)}%
                                        </div>
                                        
                                        <div className="flex flex-col items-end">
                                            <div className={`font-black text-xl leading-none ${pl >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                {pl >= 0 ? '+' : ''}{Number(pl).toFixed(2)}
                                            </div>
                                            {pos.currency !== baseCurrency && (
                                                <div className="text-[10px] text-gray-400 font-bold mt-1.5">
                                                    <span className="opacity-50">≈</span> {convertAmount(pl, pos.currency, baseCurrency).toFixed(2)}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                <div className={`mt-2 flex justify-between items-center px-3 py-2 rounded-xl border ${totalReturn >= 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}
                                    title={language === Language.ZH ? '市值 + 已收股息（税后）− 买入成本' : 'Market value + dividends received (after tax) − cost'}>
                                    <div>
                                        <div className={`text-xs font-bold ${totalReturn >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                                            {language === Language.ZH ? (totalReturn >= 0 ? '总回报（含股息）赚' : '总回报（含股息）亏') : (totalReturn >= 0 ? 'Total return incl. dividends' : 'Total loss incl. dividends')}
                                        </div>
                                        <div className="text-[10px] text-gray-500">{language === Language.ZH ? '市值 + 股息 − 买入成本' : 'Value + dividends − cost'}</div>
                                    </div>
                                    <div className={`text-right ${totalReturn >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                                        <div className="font-bold text-base">{totalReturn >= 0 ? '+' : ''}{totalReturn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs font-semibold">({totalReturn >= 0 ? '+' : ''}{totalReturnPct.toFixed(2)}%)</span></div>
                                        {pos.currency !== baseCurrency && (
                                            <div className="text-[10px] text-blue-600 font-medium">≈ {baseCurrency} {convertAmount(totalReturn, pos.currency, baseCurrency).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                        )}
                                    </div>
                                </div>
                                {pos.lastUpdated && (
                                    <div className="text-right mt-2 text-[10px] text-gray-300">{t.last_updated}: {new Date(pos.lastUpdated).toLocaleTimeString()}</div>
                                )}

                                <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity text-[10px] font-medium text-gray-400">
                                    Drag
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {activeTab === 'transactions' && (
                <div className="space-y-4">
                    {/* Report Summary Card based on Filters */}
                    <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 grid grid-cols-2 md:grid-cols-5 gap-4">
                        <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex flex-col justify-center">
                            <span className="text-[10px] uppercase text-gray-500 font-bold mb-1 flex items-center gap-1"><Layers size={10} /> Invested Cost</span>
                            <span className="font-bold text-gray-800 text-sm">{baseCurrency} {filteredSummary.cost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex flex-col justify-center">
                            <span className="text-[10px] uppercase text-gray-500 font-bold mb-1 flex items-center gap-1"><TrendingUp size={10} /> Current Value</span>
                            <span className="font-bold text-blue-600 text-sm">{baseCurrency} {filteredSummary.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex flex-col justify-center">
                            <span className="text-[10px] uppercase text-gray-500 font-bold mb-1 flex items-center gap-1"><LineChart size={10} /> Unrealized P/L</span>
                            <span className={`font-bold text-sm ${filteredSummary.unrealized >= 0 ? 'text-green-600' : 'text-red-500'}`}>{filteredSummary.unrealized >= 0 ? '+' : ''}{baseCurrency} {filteredSummary.unrealized.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex flex-col justify-center">
                            <span className="text-[10px] uppercase text-gray-500 font-bold mb-1 flex items-center gap-1"><Banknote size={10} /> Realized P/L</span>
                            <span className={`font-bold text-sm ${filteredSummary.realized >= 0 ? 'text-green-600' : 'text-red-500'}`}>{filteredSummary.realized >= 0 ? '+' : ''}{baseCurrency} {filteredSummary.realized.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex flex-col justify-center">
                            <span className="text-[10px] uppercase text-gray-500 font-bold mb-1 flex items-center gap-1"><Coins size={10} /> Dividends</span>
                            <span className="font-bold text-yellow-600 text-sm">{baseCurrency} {filteredSummary.dividends.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        {displayTransactions.length === 0 ? <div className="p-8 text-center text-gray-400">{t.no_data}</div> : (
                            <>
                                <div className="md:hidden">
                                    <div className="p-2 border-b border-gray-100 bg-gray-50 flex items-center">
                                        <button onClick={toggleAll} className="flex items-center gap-2 text-xs font-bold text-gray-600 px-2 py-1">
                                            {selectedIds.size === displayTransactions.length && displayTransactions.length > 0 ? <CheckSquare size={18} className="text-indigo-600" /> : <Square size={18} className="text-gray-400" />} Select All
                                        </button>
                                    </div>
                                    {displayTransactions.map(tx => {
                                        let txProfit: number | null = null;
                                        if (tx.action === StockAction.SELL && tx.costBasis) txProfit = tx.totalAmount - (tx.costBasis * tx.quantity) - (tx.fees || 0) - (tx.tax || 0);
                                        return (
                                            <div key={tx.id} onClick={() => handleEdit(tx)} className={`p-4 border-b border-gray-100 flex items-start gap-3 transition-colors ${selectedIds.has(tx.id) ? 'bg-indigo-50' : 'bg-white'}`}>
                                                <div onClick={(e) => { e.stopPropagation(); toggleSelection(tx.id); }} className="pt-1">
                                                    {selectedIds.has(tx.id) ? <CheckSquare size={20} className="text-indigo-600" /> : <Square size={20} className="text-gray-300" />}
                                                </div>
                                                <div className="flex-1">
                                                    <div className="flex justify-between items-start mb-1">
                                                        <div className="font-bold text-gray-800">{tx.symbol}</div>
                                                        <div className="text-xs text-gray-500">{formatDateWithWeekday(tx.date, language)}</div>
                                                    </div>
                                                    <div className="flex justify-between items-center mb-1">
                                                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${tx.action === StockAction.BUY ? 'bg-blue-100 text-blue-700' : tx.action === StockAction.SELL ? 'bg-green-100 text-green-700' : 'bg-purple-100 text-purple-700'}`}>{tx.action}</span>
                                                        <div className="text-right">
                                                            <div className="font-bold text-sm text-gray-900">{tx.currency} {tx.totalAmount.toFixed(2)}</div>
                                                            {tx.currency !== baseCurrency && (
                                                                <div className="text-[10px] text-blue-600 font-medium">≈ {baseCurrency} {convertAmount(tx.totalAmount, tx.currency, baseCurrency).toFixed(2)}</div>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex justify-between items-center text-xs text-gray-600 mt-1">
                                                        <div>{tx.quantity > 0 ? `${tx.quantity} @ ${tx.pricePerShare.toFixed(2)}` : 'Dividend Payout'}</div>
                                                        {txProfit !== null ? (<span className={txProfit >= 0 ? 'text-green-600 font-bold' : 'text-red-500 font-bold'}>{txProfit >= 0 ? '+' : ''}{txProfit.toFixed(2)}</span>) : <span>-</span>}
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>

                                <div className="hidden md:block overflow-x-auto">
                                    <table className="w-full text-left border-collapse min-w-[600px]">
                                        <thead className="bg-gray-50 text-gray-500 text-sm uppercase">
                                            <tr>
                                                <th className="p-4 w-10"><button onClick={toggleAll} className="flex items-center">{selectedIds.size === displayTransactions.length && displayTransactions.length > 0 ? <CheckSquare size={18} className="text-indigo-600" /> : <Square size={18} className="text-gray-400" />}</button></th>
                                                <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => handleSort('date')}><div className="flex items-center gap-1">{t.date} {renderSortIcon('date')}</div></th>
                                                <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => handleSort('symbol')}><div className="flex items-center gap-1">{t.symbol} {renderSortIcon('symbol')}</div></th>
                                                <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => handleSort('action')}><div className="flex items-center gap-1">{t.action} {renderSortIcon('action')}</div></th>
                                                <th className="p-4 text-right cursor-pointer hover:bg-gray-100" onClick={() => handleSort('quantity')}><div className="flex items-center justify-end gap-1">{t.quantity} {renderSortIcon('quantity')}</div></th>
                                                <th className="p-4 text-right cursor-pointer hover:bg-gray-100" onClick={() => handleSort('pricePerShare')}><div className="flex items-center justify-end gap-1">{t.price} {renderSortIcon('pricePerShare')}</div></th>
                                                <th className="p-4 text-right cursor-pointer hover:bg-gray-100" onClick={() => handleSort('totalAmount')}><div className="flex items-center justify-end gap-1">{t.total} {renderSortIcon('totalAmount')}</div></th>
                                                <th className="p-4 text-right">{t.profit_loss}</th>
                                                <th className="p-4 text-center">{t.actions}</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {displayTransactions.map(tx => {
                                                let txProfit: number | null = null;
                                                if (tx.action === StockAction.SELL && tx.costBasis) txProfit = tx.totalAmount - (tx.costBasis * tx.quantity) - (tx.fees || 0) - (tx.tax || 0);
                                                return (
                                                    <tr key={tx.id} onClick={() => handleEdit(tx)} className={`hover:bg-gray-50 cursor-pointer group ${selectedIds.has(tx.id) ? 'bg-indigo-50' : ''} ${tx._decryptionFailed ? 'opacity-50' : ''}`}>
                                                        <td className="p-4" onClick={e => e.stopPropagation()}><button onClick={() => toggleSelection(tx.id)}>{selectedIds.has(tx.id) ? <CheckSquare size={18} className="text-indigo-600" /> : <Square size={18} className="text-gray-300" />}</button></td>
                                                        <td className="p-4 text-sm text-gray-600">{formatDateWithWeekday(tx.date, language)}</td>
                                                        <td className="p-4 font-bold text-gray-800">{tx.symbol}</td>
                                                        <td className="p-4"><span className={`text-xs font-bold px-2 py-1 rounded ${tx.action === StockAction.BUY ? 'bg-blue-100 text-blue-700' : tx.action === StockAction.SELL ? 'bg-green-100 text-green-700' : 'bg-purple-100 text-purple-700'}`}>{tx.action}</span></td>
                                                        <td className="p-4 text-right">{tx.quantity > 0 ? tx.quantity : '-'}</td>
                                                        <td className="p-4 text-right">{tx.pricePerShare > 0 ? Number(tx.pricePerShare).toFixed(2) : '-'}</td>
                                                        <td className="p-4 text-right font-medium">
                                                            {tx._decryptionFailed ? (
                                                                <Lock size={14} className="ml-auto text-gray-400" />
                                                            ) : (
                                                                <div className="flex flex-col items-end">
                                                                    <div className="text-gray-900">{tx.currency} {Number(tx.totalAmount).toFixed(2)}</div>
                                                                    {tx.currency !== baseCurrency && (
                                                                        <div className="text-[10px] text-blue-600 font-medium">≈ {baseCurrency} {convertAmount(tx.totalAmount, tx.currency, baseCurrency).toFixed(2)}</div>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="p-4 text-right text-sm">{txProfit !== null ? (<span className={txProfit >= 0 ? 'text-green-600 font-bold' : 'text-red-500 font-bold'}>{txProfit >= 0 ? '+' : ''}{Number(txProfit).toFixed(2)}</span>) : <span className="text-gray-300">-</span>}</td>
                                                        <td className="p-4 text-center"><div className="flex justify-center gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">{isPrivacyKeySet && !tx._decryptionFailed && (<><button onClick={(e) => { e.stopPropagation(); handleEdit(tx); }} className="text-blue-600 p-1 hover:bg-blue-50 rounded"><Pencil size={16} /></button><button onClick={(e) => handleDeleteClick(e, tx.id)} className="text-red-600 p-1 hover:bg-red-50 rounded"><Trash2 size={16} /></button></>)}</div></td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {isPrivacyKeySet && selectedIds.size === 0 && (
                <Fab onClick={() => { resetForm(); setIsModalOpen(true); }} ariaLabel={t.add_stock} />
            )}

            {selectedIds.size > 0 && isPrivacyKeySet && (
                <FloatingDelete
                    count={selectedIds.size}
                    onClick={handleBulkDelete}
                    onClear={() => setSelectedIds(new Set())}
                />
            )}

            {/* Import Modal */}
            {showImportModal && detectedTransactions.length > 0 && (
                <div className="fixed inset-0 bg-black/50 z-[90] flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl">
                        <h3 className="text-lg font-bold mb-4 flex items-center gap-2">{t.import_detected} <span className="bg-blue-100 text-blue-700 text-xs px-2 py-1 rounded-full">{detectedTransactions.length}</span></h3>
                        <div className="max-h-[60vh] overflow-y-auto space-y-3">
                            {detectedTransactions.map((tx, idx) => (
                                <div key={idx} className="bg-gray-50 p-3 rounded-lg border border-gray-200 flex justify-between items-center">
                                    <div>
                                        <div className="font-bold text-gray-800">{tx.symbol} <span className="text-xs font-normal text-gray-500">({formatDateWithWeekday(tx.date, language)})</span></div>
                                        <div className="text-xs text-gray-600">{tx.action} - {tx.quantity} @ {tx.price}</div>
                                        {tx.avgPrice && <div className="text-[10px] text-indigo-600 font-medium">{t.average_price}: {tx.avgPrice}</div>}
                                    </div>
                                    <div className="flex gap-2">
                                        <button onClick={() => setDetectedTransactions(prev => prev.filter((_, i) => i !== idx))} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={16} /></button>
                                        <button onClick={() => handleImport(idx)} disabled={importingIndex === idx} className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-blue-700 flex items-center gap-1">{importingIndex === idx && <Loader2 size={12} className="animate-spin" />} {t.import}</button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="mt-4 flex justify-end">
                            <button onClick={() => setShowImportModal(false)} className="text-gray-500 hover:text-gray-700 font-medium">{t.cancel}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Add/Edit Stock Modal */}
            {isModalOpen && isPrivacyKeySet && (
                <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl animate-fade-in-up">
                        <div className="p-6 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white z-10">
                            <h3 className="text-xl font-bold">{editingId ? t.edit : t.add_stock}</h3>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
                        </div>

                        <form onSubmit={handleFormSubmitClick} className="p-6 space-y-4">
                            {!editingId && hasClaude && (
                                <div className="bg-indigo-50 rounded-xl p-4 border border-indigo-100 mb-4">
                                    <label className="block text-sm font-bold text-indigo-900 mb-2">{t.upload_screenshot}</label>
                                    {previewImages.length > 0 && (
                                        <div className="flex gap-2 mb-3 overflow-x-auto pb-2">
                                            {previewImages.map((img, idx) => (
                                                <div key={idx} className="relative flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden border border-gray-200 group">
                                                    <img src={img} alt={`Preview ${idx}`} className="w-full h-full object-cover" />
                                                    <button type="button" onClick={() => removeImagePreview(idx)} className="absolute top-0 right-0 bg-red-500 text-white p-0.5 rounded-bl-lg hover:bg-red-600 z-10"><X size={12} /></button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <div className="flex gap-2">
                                        <button type="button" onClick={() => fileInputRef.current?.click()} className="flex-1 border-2 border-dashed border-indigo-300 rounded-xl p-3 flex flex-col items-center justify-center text-indigo-500 hover:bg-indigo-50 hover:border-indigo-500 transition-colors bg-white/50"><Camera size={20} className="mb-1" /><span className="text-xs font-medium">{t.upload_photo}</span></button>
                                        <input type="file" ref={fileInputRef} onChange={handleFileChangeForPreview} accept="image/*" multiple className="hidden" />
                                    </div>
                                    {previewImages.length > 0 && (
                                        <div className="mt-3 animate-fade-in space-y-2">
                                            <div>
                                                <label className="block text-xs font-semibold text-indigo-800 mb-1">{t.ai_hint_label}</label>
                                                <textarea value={aiHint} onChange={(e) => setAiHint(e.target.value)} className="w-full rounded-lg border-indigo-200 border p-2 text-sm focus:ring-2 focus:ring-indigo-400 outline-none h-16 resize-none" placeholder="Context for AI..." />
                                            </div>
                                            <button type="button" onClick={handleAnalyzeStockClick} disabled={analyzingStock} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50">{analyzingStock ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} {analyzingStock ? t.analyzing : t.analyze_button}</button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{t.symbol}</label>
                                    <div className="relative">
                                        <input type="text" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-full rounded-lg border-gray-300 border p-2 uppercase font-bold" placeholder="AAPL" required />
                                        {isSearchingSymbol && <div className="absolute right-2 top-1/2 -translate-y-1/2"><Loader2 size={16} className="animate-spin text-gray-400" /></div>}
                                        {symbolSuggestions.length > 0 && (
                                            <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 max-h-40 overflow-y-auto">
                                                {symbolSuggestions.map(s => (
                                                    <div key={s.symbol} onClick={() => selectSuggestion(s)} className="p-2 hover:bg-gray-50 cursor-pointer text-sm">
                                                        <div className="font-bold">{s.symbol}</div><div className="text-xs text-gray-500">{s.name} ({s.market})</div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.market}</label><select value={market} onChange={(e) => setMarket(e.target.value as StockMarket)} className="w-full rounded-lg border-gray-300 border p-2 bg-white">{Object.values(StockMarket).map(m => <option key={m} value={m}>{m}</option>)}</select></div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.action}</label><select value={action} onChange={(e) => setAction(e.target.value as StockAction)} className="w-full rounded-lg border-gray-300 border p-2 bg-white">{Object.values(StockAction).map(a => <option key={a} value={a}>{a}</option>)}</select></div>
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.date}</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2" required /></div>
                            </div>

                            {/* Sell Logic UI */}
                            {action === StockAction.SELL && (
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-200 mb-2">
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-gray-500 uppercase">Your Holding</span>
                                        {currentHolding && <span className="text-xs font-bold bg-blue-100 text-blue-700 px-2 py-0.5 rounded">Available: {currentHolding.quantity}</span>}
                                    </div>
                                    {currentHolding ? (
                                        <div className="flex gap-4 text-sm">
                                            <div><div className="text-xs text-gray-400">Avg Cost</div><div className="font-medium">{currentHolding.averageCost.toFixed(2)}</div></div>
                                            <div><div className="text-xs text-gray-400">Current Price</div><div className="font-medium">{currentHolding.currentPrice > 0 ? currentHolding.currentPrice.toFixed(2) : '-'}</div></div>
                                        </div>
                                    ) : <div className="text-xs text-red-500 font-medium">You don't own this stock yet.</div>}

                                    <div className="mt-3 pt-3 border-t border-dotted border-gray-200">
                                        <label className="flex items-center gap-3 cursor-pointer group">
                                            <div
                                                onClick={() => setExcludeFromHoldings(!excludeFromHoldings)}
                                                className={`w-10 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ${excludeFromHoldings ? 'bg-indigo-600' : 'bg-gray-300'}`}
                                            >
                                                <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ${excludeFromHoldings ? 'translate-x-4' : ''}`}></div>
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-sm font-bold text-gray-700">{(t as any).record_only}</span>
                                                <span className="text-[10px] text-gray-500 leading-tight">{(t as any).record_only_desc}</span>
                                            </div>
                                        </label>
                                    </div>
                                </div>
                            )}

                            <div className="flex gap-3">
                                <div className="w-24"><label className="block text-sm font-medium text-gray-700 mb-1">{t.currency}</label><select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className="w-full rounded-lg border-gray-300 border p-2 bg-white">{Object.values(Currency).map((c) => <option key={c as string} value={c}>{c as string}</option>)}</select></div>

                                {action !== StockAction.DIVIDEND && (
                                    <div className="flex-1"><label className="block text-sm font-medium text-gray-700 mb-1">{t.quantity}</label><div className="relative"><input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`w-full rounded-lg border-gray-300 border p-2 font-bold pr-9 ${sellPreview?.isInvalid ? 'border-red-500 bg-red-50' : ''}`} placeholder="0" required /><button type="button" onClick={() => handleOpenCalculator('quantity', quantity)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"><Calculator size={16} /></button></div>{action === StockAction.SELL && !editingId && currentHolding && (<button type="button" onClick={() => setQuantity(currentHolding.quantity.toString())} className="text-[10px] font-bold text-blue-600 hover:underline mt-1 ml-1">MAX: {currentHolding.quantity}</button>)}</div>
                                )}
                            </div>

                            <div className="flex gap-3">
                                <div className="flex-1">
                                    <label className="block text-sm font-medium text-gray-700 mb-1">{action === StockAction.DIVIDEND ? 'Total Payout' : t.price}</label>
                                    <div className="relative">
                                        <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 font-bold pr-9" placeholder="0.00" required />
                                        <button type="button" onClick={() => handleOpenCalculator('price', price)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"><Calculator size={16} /></button>
                                    </div>
                                    {action === StockAction.SELL && currentHolding && currentHolding.currentPrice > 0 && (
                                        <button type="button" onClick={() => setPrice(currentHolding.currentPrice.toString())} className="text-[10px] font-bold text-blue-600 hover:underline mt-1 ml-1">Use Current: {currentHolding.currentPrice}</button>
                                    )}
                                </div>
                            </div>

                            {action === StockAction.SELL && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Original Buy Price (Cost Basis)</label>
                                    <div className="relative"><input type="number" step="0.01" value={costBasis} onChange={(e) => setCostBasis(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 pr-9" placeholder="0.00" /><button type="button" onClick={() => handleOpenCalculator('costBasis', costBasis)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"><Calculator size={16} /></button></div>
                                    <p className="text-[10px] text-gray-400 mt-1">Used to calculate Realized P/L</p>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-4">
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">Fees</label><div className="relative"><input type="number" step="0.01" value={fees} onChange={(e) => setFees(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 pr-9" placeholder="0.00" /><button type="button" onClick={() => handleOpenCalculator('fees', fees)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"><Calculator size={16} /></button></div></div>
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">{action === StockAction.DIVIDEND ? 'Tax (Withholding)' : 'Tax'}</label><div className="relative"><input type="number" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 pr-9" placeholder="0.00" /><button type="button" onClick={() => handleOpenCalculator('tax', tax)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600"><Calculator size={16} /></button></div></div>
                            </div>

                            {/* Live Sell Summary */}
                            {sellPreview && (
                                <div className={`p-4 rounded-xl border border-gray-200 bg-gray-50 text-sm space-y-2 animate-fade-in ${sellPreview.isInvalid ? 'opacity-50 pointer-events-none' : ''}`}>
                                    <div className="flex justify-between"><span>Proceeds:</span><span className="font-bold">{currency} {sellPreview.proceeds.toFixed(2)}</span></div>
                                    <div className="flex justify-between text-gray-500"><span>Cost Basis:</span><span>- {currency} {sellPreview.cost.toFixed(2)}</span></div>
                                    <div className="flex justify-between text-gray-500"><span>Fees & Tax:</span><span>- {currency} {(parseFloat(fees) || 0 + parseFloat(tax) || 0).toFixed(2)}</span></div>
                                    <div className="border-t border-gray-200 pt-2 flex justify-between items-center"><span className="font-bold text-gray-700">Net Profit:</span><span className={`font-bold text-lg ${sellPreview.netProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{sellPreview.netProfit >= 0 ? '+' : ''}{currency} {sellPreview.netProfit.toFixed(2)}</span></div>
                                </div>
                            )}

                            <div className="pt-4 flex gap-3">
                                <button type="button" onClick={() => setIsModalOpen(false)} disabled={isSubmitting} className="flex-1 py-3 text-gray-700 bg-gray-100 rounded-xl hover:bg-gray-200 font-medium disabled:opacity-50">{t.cancel}</button>

                                {editingId && (
                                    <button
                                        type="button"
                                        onClick={(e) => handleDeleteClick(e, editingId)}
                                        disabled={isSubmitting}
                                        className="px-4 py-3 bg-red-100 text-red-600 rounded-xl hover:bg-red-200 font-medium disabled:opacity-50 flex items-center justify-center"
                                        title="Delete this record"
                                    >
                                        <Trash2 size={20} />
                                    </button>
                                )}

                                <button
                                    type="submit"
                                    disabled={isSubmitting || (sellPreview?.isInvalid ?? false)}
                                    className="flex-1 py-3 text-white bg-blue-600 rounded-xl hover:bg-blue-700 font-medium shadow-lg shadow-blue-200 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                                >
                                    {isSubmitting && <Loader2 size={18} className="animate-spin" />} {t.save}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Stock Details Modal */}
            {selectedStock && (
                <div className="fixed inset-0 bg-black/60 z-[90] flex items-center justify-center p-4" onClick={() => setSelectedStock(null)}>
                    <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl animate-fade-in-up" onClick={e => e.stopPropagation()}>
                        <div className="p-6 bg-gray-50 border-b border-gray-100 flex justify-between items-start">
                            <div>
                                <div className="flex items-center gap-3">
                                    <h2 className="text-2xl font-bold text-gray-800">{selectedStock.symbol}</h2>
                                    {isPrivacyKeySet && (
                                        <button
                                            onClick={() => handleDeletePositionClick(selectedStock.symbol)}
                                            className="text-red-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded-lg transition-colors"
                                            title="Delete Entire Position"
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    )}
                                </div>
                                <div className="flex gap-2 text-sm text-gray-500 mt-1"><span>{selectedStock.market}</span><span>•</span><span>{selectedStock.currency}</span></div>
                            </div>
                            <div className="flex flex-col items-end gap-2">
                                <button onClick={() => setSelectedStock(null)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
                                {isPrivacyKeySet && (
                                    <button onClick={() => openSellModal(selectedStock)} className="bg-green-600 hover:bg-green-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg shadow-sm flex items-center gap-1">
                                        <DollarSign size={14} /> {t.sell_position}
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="p-6 overflow-y-auto">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
                                <div className="bg-blue-50 p-3 rounded-xl border border-blue-100">
                                    <div className="text-[10px] uppercase text-blue-500 font-bold mb-1">{t.holdings}</div>
                                    <div className="text-xl font-bold text-blue-900">{selectedStock.quantity}</div>
                                </div>
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-200">
                                    <div className="text-[10px] uppercase text-gray-500 font-bold mb-1">{t.avg_price}</div>
                                    <div className="text-xl font-bold text-gray-800">{selectedStock.averageCost.toFixed(2)}</div>
                                </div>
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-200">
                                    <div className="text-[10px] uppercase text-gray-500 font-bold mb-1">{t.current_price}</div>
                                    <div className="text-xl font-bold text-gray-800">{selectedStock.currentPrice.toFixed(2)}</div>
                                </div>
                                <div className={`p-3 rounded-xl border ${selectedStock.currentPrice >= selectedStock.averageCost ? 'bg-green-50 border-green-100' : 'bg-red-50 border-red-100'}`}>
                                    <div className={`text-[10px] uppercase font-bold mb-1 ${selectedStock.currentPrice >= selectedStock.averageCost ? 'text-green-600' : 'text-red-500'}`}>{t.unrealized_pl}</div>
                                    <div className={`text-xl font-bold ${selectedStock.currentPrice >= selectedStock.averageCost ? 'text-green-700' : 'text-red-700'}`}>
                                        {Number((selectedStock.currentPrice - selectedStock.averageCost) * selectedStock.quantity).toFixed(2)}
                                    </div>
                                </div>
                            </div>

                            {/* Performance Summary */}
                            <div className="mb-6 bg-gray-50 rounded-xl p-4 border border-gray-100">
                                <h4 className="text-xs font-bold text-gray-500 uppercase mb-3 flex items-center gap-1"><LineChart size={14} /> {t.performance_summary}</h4>
                                <div className="grid grid-cols-3 gap-4 text-center">
                                    <div>
                                        <div className="text-xs text-gray-400 mb-1">{t.total_sold}</div>
                                        <div className="font-bold text-gray-700">
                                            {Number(stockTransactions
                                                .filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.SELL)
                                                .reduce((acc, t) => acc + t.totalAmount, 0)).toFixed(2)}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-gray-400 mb-1">{t.total_dividends}</div>
                                        <div className="font-bold text-yellow-600">
                                            {Number(stockTransactions
                                                .filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.DIVIDEND)
                                                .reduce((acc, t) => acc + t.totalAmount, 0)).toFixed(2)}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-gray-400 mb-1">{t.net_lifetime_pl}</div>
                                        <div className={`font-bold ${(investmentData.currentValItems.find(i => i.id === selectedStock.symbol)?.amount || 0) +
                                            stockTransactions.filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.SELL).reduce((acc, t) => acc + t.totalAmount, 0) +
                                            stockTransactions.filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.DIVIDEND).reduce((acc, t) => acc + t.totalAmount, 0) -
                                            stockTransactions.filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.BUY).reduce((acc, t) => acc + t.totalAmount, 0)
                                            >= 0 ? 'text-green-600' : 'text-red-600'
                                            }`}>
                                            {(
                                                (investmentData.currentValItems.find(i => i.id === selectedStock.symbol)?.amount || 0) +
                                                stockTransactions.filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.SELL).reduce((acc, t) => acc + t.totalAmount, 0) +
                                                stockTransactions.filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.DIVIDEND).reduce((acc, t) => acc + t.totalAmount, 0) -
                                                stockTransactions.filter(t => t.symbol === selectedStock.symbol && t.action === StockAction.BUY).reduce((acc, t) => acc + t.totalAmount, 0)
                                            ).toFixed(2)}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 mb-4">
                                <Clock size={18} className="text-gray-400" />
                                <h3 className="font-bold text-gray-800">{t.transaction_history}</h3>
                            </div>

                            {/* Mobile Cards for History */}
                            <div className="md:hidden space-y-3">
                                {selectedDetailIds.size > 0 && (
                                    <div className="bg-red-50 p-2 rounded-lg flex justify-between items-center mb-2">
                                        <span className="text-xs font-bold text-red-700">{selectedDetailIds.size} {t.selected}</span>
                                        <button onClick={handleBulkDeleteDetail} className="text-xs bg-red-600 text-white px-3 py-1 rounded font-bold">{t.delete}</button>
                                    </div>
                                )}
                                <div className="flex justify-end mb-2">
                                    <button onClick={toggleAllDetail} className="text-xs font-bold text-gray-500 flex items-center gap-1">
                                        {selectedDetailIds.size === stockHistory.length ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} />} {t.select_all}
                                    </button>
                                </div>
                                {stockHistory.map(tx => {
                                    let txProfit: number | null = null;
                                    if (tx.action === StockAction.SELL && tx.costBasis) txProfit = tx.totalAmount - (tx.costBasis * tx.quantity) - (tx.fees || 0) - (tx.tax || 0);
                                    return (
                                        <div key={tx.id} onClick={() => handleEdit(tx)} className={`p-4 border border-gray-100 rounded-xl flex items-start gap-3 ${selectedDetailIds.has(tx.id) ? 'bg-blue-50 border-blue-200' : 'bg-white'}`}>
                                            <div onClick={(e) => { e.stopPropagation(); toggleDetailSelection(tx.id); }} className="pt-1">
                                                {selectedDetailIds.has(tx.id) ? <CheckSquare size={18} className="text-blue-600" /> : <Square size={18} className="text-gray-300" />}
                                            </div>
                                            <div className="flex-1">
                                                <div className="flex justify-between mb-1">
                                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${tx.action === StockAction.BUY ? 'bg-blue-100 text-blue-700' : tx.action === StockAction.SELL ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>{tx.action}</span>
                                                    <span className="text-xs text-gray-500">{formatDateWithWeekday(tx.date, language)}</span>
                                                </div>
                                                <div className="flex justify-between items-center mb-1">
                                                    <span className="text-sm font-medium text-gray-700">{tx.quantity > 0 ? `${tx.quantity} units` : 'Dividend'}</span>
                                                    <div className="text-right">
                                                        <span className="font-bold text-gray-900">{tx.currency} {tx.totalAmount.toFixed(2)}</span>
                                                        {tx.currency !== baseCurrency && (
                                                            <div className="text-[10px] text-blue-600 font-medium">≈ {baseCurrency} {convertAmount(tx.totalAmount, tx.currency, baseCurrency).toFixed(2)}</div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex justify-between items-center text-xs text-gray-500">
                                                    <span>Price: {tx.pricePerShare.toFixed(2)}</span>
                                                    {txProfit !== null && <span className={txProfit >= 0 ? 'text-green-600 font-bold' : 'text-red-500 font-bold'}>P/L: {txProfit >= 0 ? '+' : ''}{txProfit.toFixed(2)}</span>}
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>

                            {/* Desktop Table for History */}
                            <div className="hidden md:block overflow-x-auto rounded-xl border border-gray-100">
                                <table className="w-full text-sm text-left">
                                    <thead className="bg-gray-50 text-gray-500 uppercase text-xs">
                                        <tr>
                                            <th className="p-3 w-8"><button onClick={toggleAllDetail}>{selectedDetailIds.size === stockHistory.length ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} />}</button></th>
                                            <th className="p-3">{t.date}</th>
                                            <th className="p-3">{t.action}</th>
                                            <th className="p-3 text-right">{t.quantity}</th>
                                            <th className="p-3 text-right">{t.price}</th>
                                            <th className="p-3 text-right">{t.total}</th>
                                            <th className="p-3 text-right">{t.profit_loss}</th>
                                            <th className="p-3 text-center">{t.actions}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {stockHistory.map((tx) => {
                                            let txProfit: number | null = null;
                                            if (tx.action === StockAction.SELL && tx.costBasis) txProfit = tx.totalAmount - (tx.costBasis * tx.quantity) - (tx.fees || 0) - (tx.tax || 0);
                                            return (
                                                <tr key={tx.id} onClick={() => handleEdit(tx)} className={`hover:bg-gray-50 cursor-pointer ${selectedDetailIds.has(tx.id) ? 'bg-blue-50' : ''}`}>
                                                    <td className="p-3" onClick={e => e.stopPropagation()}><button onClick={() => toggleDetailSelection(tx.id)}>{selectedDetailIds.has(tx.id) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}</button></td>
                                                    <td className="p-3 text-gray-600">{formatDateWithWeekday(tx.date, language)}</td>
                                                    <td className="p-3"><span className={`px-2 py-1 rounded text-[10px] font-bold ${tx.action === StockAction.BUY ? 'bg-blue-100 text-blue-700' : tx.action === StockAction.SELL ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>{tx.action}</span></td>
                                                    <td className="p-3 text-right font-medium">{tx.quantity > 0 ? tx.quantity : '-'}</td>
                                                    <td className="p-3 text-right">{tx.pricePerShare.toFixed(2)}</td>
                                                    <td className="p-3 text-right">
                                                        <div className="flex flex-col items-end">
                                                            <div className="font-medium text-gray-900">{tx.currency} {tx.totalAmount.toFixed(2)}</div>
                                                            {tx.currency !== baseCurrency && (
                                                                <div className="text-[10px] text-blue-600 font-medium whitespace-nowrap">
                                                                    ≈ {baseCurrency} {convertAmount(tx.totalAmount, tx.currency, baseCurrency).toFixed(2)}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className={`p-3 text-right font-bold ${txProfit !== null ? (txProfit >= 0 ? 'text-green-600' : 'text-red-500') : 'text-gray-300'}`}>{txProfit !== null ? `${txProfit >= 0 ? '+' : ''}${txProfit.toFixed(2)}` : '-'}</td>
                                                    <td className="p-3 text-center flex justify-center gap-2">
                                                        {isPrivacyKeySet && (
                                                            <>
                                                                <button onClick={(e) => { e.stopPropagation(); handleEdit(tx); }} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded"><Pencil size={14} /></button>
                                                                <button onClick={(e) => handleDeleteClick(e, tx.id)} className="text-red-500 hover:bg-red-50 p-1.5 rounded"><Trash2 size={14} /></button>
                                                            </>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StockPage;
