
import React, { useState, useMemo, useRef } from 'react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';
import { TransactionType, Currency, StockAction, Transaction } from '../types';
import { ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, AreaChart, Area } from 'recharts';
import { ArrowUpRight, ArrowDownRight, TrendingUp, TrendingDown, Coins, Briefcase, Landmark, Info, LineChart, Banknote, RefreshCcw, Layers, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, History, Scale } from 'lucide-react';
import DrillDownModal, { DrillDownItem } from '../components/DrillDownModal';
import { formatDateWithWeekday } from '../utils/dateUtils';
import { chartTheme, sortForPie } from '../utils/chartColors';
import { useCountUp } from '../utils/useCountUp';
import CategoryDonut from '../components/dashboard/CategoryDonut';
import ChartTooltip from '../components/dashboard/ChartTooltip';
import HealthSummaryCard from '../components/health/HealthSummaryCard';
import InvestPlanCard from '../components/invest/InvestPlanCard';
import RemindersCard from '../components/reminders/RemindersCard';
import InflationCard from '../components/inflation/InflationCard';
import { PrivacyMaskProvider, usePrivacyMask, MaskBar, MASK } from '../components/privacy/PrivacyMask';


const TREND_MONTHS = 12;

const formatMoney = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatCompact = (value: number) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
const formatPercent = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;

/** 大数字：第一次出现时从 0 滚动到实际金额 */
const HeroAmount: React.FC<{ value: number, currency: string, masked?: boolean, onReveal?: () => void }> = ({ value, currency, masked, onReveal }) => {
    const [whole, cents] = formatMoney(useCountUp(value)).split(/(?=[.,]\d{2}$)/);
    if (masked) {
        return (
            <button onClick={onReveal} className="mt-1 flex items-baseline gap-2 tabular">
                <span className="text-base md:text-lg font-semibold text-gray-500">{currency}</span>
                <span className="text-4xl md:text-6xl font-bold tracking-tight text-gray-900">{MASK}</span>
            </button>
        );
    }
    return (
        <div className="mt-1 flex items-baseline gap-2 tabular" aria-label={`${currency} ${formatMoney(value)}`}>
            <span className="text-base md:text-lg font-semibold text-gray-500">{currency}</span>
            <span className="text-4xl md:text-6xl font-bold tracking-tight text-gray-900">
                {whole}<span className="text-2xl md:text-3xl text-gray-400">{cents}</span>
            </span>
        </div>
    );
};

interface StatTileProps {
    icon: React.ReactNode;
    label: string;
    value: string;
    note?: string;
    hint?: string;
    loading: boolean;
    onClick: () => void;
    className?: string;
    highlight?: boolean;
}

/** 可点击的数字卡片：点开看明细 */
const StatTile: React.FC<StatTileProps> = ({ icon, label, value, note, hint, loading, onClick, className = '', highlight }) => (
    <button
        onClick={onClick}
        className={`group flex flex-col text-left p-4 md:p-5 rounded-3xl transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.99] ${highlight ? 'accent-gradient text-white shadow-lg shadow-blue-500/25' : 'glass'} ${className}`}
    >
        <div className={`flex items-center gap-2 text-xs font-medium ${highlight ? 'text-white/80' : 'text-gray-500'}`}>
            {icon}
            <span className="line-clamp-2 leading-snug">{label}</span>
            <Info size={14} className={`ml-auto shrink-0 opacity-60 group-hover:opacity-100 ${highlight ? '' : 'text-gray-400'}`} />
        </div>
        {loading
            ? <div className="skeleton h-7 w-3/4 mt-3" />
            : <div className={`mt-2 font-bold tabular break-words ${highlight ? 'text-2xl md:text-3xl' : 'text-base sm:text-lg md:text-xl text-gray-900'}`}>{value}</div>}
        {(note || hint) && (
            <div className={`mt-1 text-xs ${highlight ? 'text-white/80' : 'text-gray-500'}`}>
                {!loading && note && <span className="block font-semibold tabular">{note}</span>}
                {hint && <span className="block">{hint}</span>}
            </div>
        )}
    </button>
);

/** 仪表板组件：核心数据可视化展示中心 */
const Dashboard: React.FC = () => {
    const { masked, requestReveal } = usePrivacyMask();
    // Income, net worth and investment amounts go through these and show *** until the key is typed;
    // spending stays visible (plain formatMoney)
    const fmtMoney = (value: number) => (masked ? MASK : formatMoney(value));
    const fmtCompact = (value: number) => (masked ? MASK : formatCompact(value));
    const { transactions, stockPositions, stockTransactions, bankAccounts, bankRecords, language, baseCurrency, convertAmount, theme, dataLoading } = useAppContext();
    const t = TRANSLATIONS[language];

    // --- 状态管理：日期筛选 ---
    const [startDate, setStartDate] = useState(() => {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        return start.toLocaleDateString('en-CA');
    });
    const [endDate, setEndDate] = useState(() => {
        const now = new Date();
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        return end.toLocaleDateString('en-CA');
    });

    const [showTimeMachine, setShowTimeMachine] = useState(false);
    const [jumpValue, setJumpValue] = useState('1');
    const [jumpUnit, setJumpUnit] = useState<'month' | 'year'>('month');

    const resetDate = () => {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        setStartDate(start.toLocaleDateString('en-CA'));
        setEndDate(end.toLocaleDateString('en-CA'));
    };

    const clearDates = () => {
        setStartDate('');
        setEndDate('');
    };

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

    const [drillDownConfig, setDrillDownConfigRaw] = useState<{
        isOpen: boolean;
        title: string;
        items: DrillDownItem[];
        total: number;
        unit: string;
        formatter?: (val: number, unit?: string) => React.ReactNode;
        onItemClick?: (item: DrillDownItem) => void;
    }>({ isOpen: false, title: '', items: [], total: 0, unit: '' });
    // Breakdowns list amounts, so opening one while hidden asks for the key — except spending breakdowns
    const spendingDrill = useRef(false);
    const setDrillDownConfig: typeof setDrillDownConfigRaw = value => {
        const allowed = spendingDrill.current;
        spendingDrill.current = false;
        if (masked && !allowed && typeof value !== 'function' && value.isOpen) requestReveal();
        else setDrillDownConfigRaw(value);
    };

    const filteredTransactions = useMemo(() => {
        return transactions.filter(tx => {
            const matchesStart = !startDate || tx.date >= startDate;
            const matchesEnd = !endDate || tx.date <= endDate;
            return matchesStart && matchesEnd;
        });
    }, [transactions, startDate, endDate]);

    const totalIncome = filteredTransactions
        .filter(t => t.type === TransactionType.INCOME)
        .reduce((sum, t) => sum + convertAmount(t.amount, t.currency, baseCurrency), 0);

    const totalExpense = filteredTransactions
        .filter(t => t.type === TransactionType.EXPENSE)
        .reduce((sum, t) => sum + convertAmount(t.amount, t.currency, baseCurrency), 0);

    const balance = totalIncome - totalExpense;

    const investmentData = useMemo(() => {
        let totalDividends = 0;
        let realizedPL = 0;

        const sellTransactions: DrillDownItem[] = [];
        const dividendItems: DrillDownItem[] = [];

        stockTransactions.forEach(tx => {
            if (tx._decryptionFailed) return;

            const amount = convertAmount(tx.totalAmount, tx.currency, baseCurrency);

            if (tx.action === StockAction.SELL && tx.costBasis) {
                const profit = (tx.pricePerShare - tx.costBasis) * tx.quantity - (tx.fees || 0) - (tx.tax || 0);
                const convertedProfit = convertAmount(profit, tx.currency, baseCurrency);
                realizedPL += convertedProfit;

                sellTransactions.push({
                    id: tx.id,
                    label: `${tx.symbol} (${t.sold})`,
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
                    label: `${tx.symbol} ${t.dividend}`,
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
        const unrealizedItems: DrillDownItem[] = [];
        const currentValItems: DrillDownItem[] = [];
        const costItems: DrillDownItem[] = [];

        stockPositions.forEach(pos => {
            const val = convertAmount(pos.quantity * pos.currentPrice, pos.currency, baseCurrency);
            const cost = convertAmount(pos.quantity * pos.averageCost, pos.currency, baseCurrency);
            const pl = val - cost;

            currentPortfolioValue += val;
            unrealizedPL += pl;

            unrealizedItems.push({
                id: pos.symbol,
                label: `${pos.symbol} (${t.unrealized})`,
                subLabel: `Holdings: ${pos.quantity}`,
                amount: pl,
                currency: baseCurrency,
                originalAmount: pos.quantity * (pos.currentPrice - pos.averageCost),
                originalCurrency: pos.currency,
                type: pl >= 0 ? 'positive' as const : 'negative' as const
            });

            currentValItems.push({
                id: pos.symbol,
                label: pos.symbol,
                subLabel: `Value (${pos.quantity} units)`,
                amount: val,
                currency: baseCurrency,
                originalAmount: pos.quantity * pos.currentPrice,
                originalCurrency: pos.currency,
                type: 'positive' as const
            });

            costItems.push({
                id: pos.symbol,
                label: pos.symbol,
                subLabel: `Cost (${pos.quantity} units)`,
                amount: cost,
                currency: baseCurrency,
                originalAmount: pos.quantity * pos.averageCost,
                originalCurrency: pos.currency,
                type: 'neutral' as const
            });
        });

        const costOfCurrentHoldings = stockPositions.reduce((acc, pos) => acc + convertAmount(pos.quantity * pos.averageCost, pos.currency, baseCurrency), 0);

        const totalEarnings = realizedPL + unrealizedPL + totalDividends;

        return {
            totalEarnings,
            realizedPL,
            unrealizedPL,
            totalDividends,
            currentPortfolioValue,
            costOfCurrentHoldings,
            dividendItems: dividendItems.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
            unrealizedItems: unrealizedItems.sort((a, b) => b.amount - a.amount),
            sellTransactions: sellTransactions.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
            currentValItems: currentValItems.sort((a, b) => b.amount - a.amount),
            costItems: costItems.sort((a, b) => b.amount - a.amount)
        };
    }, [stockTransactions, stockPositions, baseCurrency, convertAmount]);

    const investmentReturnPercentages = useMemo(() => {
        const denominator = investmentData.costOfCurrentHoldings;
        const toPercentage = (value: number) => {
            if (denominator <= 0) return null;
            return (value / denominator) * 100;
        };

        return {
            totalEarnings: toPercentage(investmentData.totalEarnings),
            realizedPL: toPercentage(investmentData.realizedPL),
            unrealizedPL: toPercentage(investmentData.unrealizedPL),
            totalDividends: toPercentage(investmentData.totalDividends)
        };
    }, [investmentData]);

    // --- 数据计算：银行资产 ---
    const bankTotal = useMemo(() => {
        const targetMonth = endDate ? endDate.slice(0, 7) : new Date().toISOString().slice(0, 7);

        return bankAccounts.reduce((sum, bank) => {
            const relevantRecords = bankRecords
                .filter(r => r.bankId === bank.id && r.month <= targetMonth)
                .sort((a, b) => b.month.localeCompare(a.month));

            const val = relevantRecords.length > 0 ? relevantRecords[0].balance : 0;
            return sum + convertAmount(val, bank.currency, baseCurrency);
        }, 0);
    }, [bankAccounts, bankRecords, endDate, baseCurrency, convertAmount]);

    const totalAssetsCost = bankTotal + investmentData.costOfCurrentHoldings;
    const totalAssetsMarket = bankTotal + investmentData.currentPortfolioValue;

    const expenseData = useMemo(() => {
        const map: Record<string, number> = {};
        filteredTransactions
            .filter(t => t.type === TransactionType.EXPENSE)
            .forEach(t => {
                const amt = convertAmount(t.amount, t.currency, baseCurrency);
                map[t.category] = (map[t.category] || 0) + amt;
            });
        return sortForPie(Object.keys(map).map(k => ({ name: k, value: map[k] })));
    }, [filteredTransactions, baseCurrency, convertAmount]);

    const incomeData = useMemo(() => {
        const map: Record<string, number> = {};
        filteredTransactions
            .filter(t => t.type === TransactionType.INCOME)
            .forEach(t => {
                const amt = convertAmount(t.amount, t.currency, baseCurrency);
                map[t.category] = (map[t.category] || 0) + amt;
            });
        return sortForPie(Object.keys(map).map(k => ({ name: k, value: map[k] })));
    }, [filteredTransactions, baseCurrency, convertAmount]);

    // Monthly Income vs Expense Trend
    const monthlyTrendData = useMemo<any[]>(() => {
        const data: Record<string, { month: string, income: number, expense: number }> = {};

        // Get last 6 months range
        const end = new Date();
        const start = new Date();
        start.setMonth(start.getMonth() - 5);

        let curr = new Date(start);
        while (curr <= end) {
            const m = curr.toISOString().slice(0, 7);
            data[m] = { month: m, income: 0, expense: 0 };
            curr.setMonth(curr.getMonth() + 1);
        }

        transactions.forEach(tx => {
            const m = tx.date.slice(0, 7);
            if (data[m]) {
                const amt = convertAmount(tx.amount, tx.currency, baseCurrency);
                if (tx.type === TransactionType.INCOME) data[m].income += amt;
                else data[m].expense += amt;
            }
        });

        return Object.values(data).sort((a, b) => a.month.localeCompare(b.month));
    }, [transactions, baseCurrency, convertAmount]);

    const stockPerformanceData = useMemo<{ symbol: string, pl: number, currency: Currency }[]>(() => {
        return stockPositions.map(pos => {
            const marketValue = pos.quantity * pos.currentPrice;
            const costBasis = pos.quantity * pos.averageCost;
            const pl = marketValue - costBasis;
            const plVal = convertAmount(pl, pos.currency, baseCurrency);
            return {
                symbol: pos.symbol,
                pl: plVal,
                currency: pos.currency
            };
        }).sort((a, b) => b.pl - a.pl);
    }, [stockPositions, baseCurrency, convertAmount]);

    // 最近 12 个月的净资产走势：每月记录的银行余额 + 当时持股的投入成本。
    // 过去的股价没有保存，所以股票按成本算，不是当时的市值。
    const netWorthTrend = useMemo(() => {
        const sortedTxs = stockTransactions
            .filter(tx => !tx._decryptionFailed && tx.action !== StockAction.DIVIDEND)
            .sort((a, b) => a.date.localeCompare(b.date) || (a.action === b.action ? 0 : a.action === StockAction.BUY ? -1 : 1));
        const holdings: Record<string, { quantity: number, averageCost: number, currency: Currency }> = {};
        let nextTx = 0;

        const points: { month: string, label: string, value: number }[] = [];
        const now = new Date();
        for (let back = TREND_MONTHS - 1; back >= 0; back--) {
            const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
            const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

            // 把这个月底之前的买卖都算进去（和持仓的加权平均成本算法一致）
            while (nextTx < sortedTxs.length && sortedTxs[nextTx].date.slice(0, 7) <= month) {
                const tx = sortedTxs[nextTx++];
                const h = holdings[tx.symbol] ?? (holdings[tx.symbol] = { quantity: 0, averageCost: 0, currency: tx.currency });
                if (tx.action === StockAction.BUY) {
                    const totalCost = h.averageCost * h.quantity + tx.totalAmount;
                    h.quantity += tx.quantity;
                    h.averageCost = h.quantity > 0 ? totalCost / h.quantity : 0;
                } else if (!tx.excludeFromHoldings) {
                    h.quantity = Math.max(0, h.quantity - tx.quantity);
                }
            }
            const invested = Object.values(holdings).reduce((sum, h) => sum + convertAmount(h.quantity * h.averageCost, h.currency, baseCurrency), 0);

            const banks = bankAccounts.reduce((sum, bank) => {
                const latest = bankRecords
                    .filter(r => r.bankId === bank.id && r.month <= month)
                    .sort((a, b) => b.month.localeCompare(a.month))[0];
                return sum + convertAmount(latest ? latest.balance : 0, bank.currency, baseCurrency);
            }, 0);

            points.push({ month, label: month.slice(2).replace('-', '/'), value: banks + invested });
        }
        // 还没有任何记录的月份不画，免得从 0 突然跳上来
        const firstWithData = points.findIndex(p => p.value > 0);
        return firstWithData === -1 ? [] : points.slice(firstWithData);
    }, [stockTransactions, bankAccounts, bankRecords, baseCurrency, convertAmount]);

    const trendChange = netWorthTrend.length >= 2 && netWorthTrend[0].value > 0
        ? ((netWorthTrend[netWorthTrend.length - 1].value - netWorthTrend[0].value) / netWorthTrend[0].value) * 100
        : null;
    const trendValues = netWorthTrend.map(p => p.value);
    const trendPadding = (Math.max(...trendValues, 0) - Math.min(...trendValues, 0)) * 0.15 || 1;

    const colors = chartTheme(theme);
    const withCurrency = (value: number) => `${baseCurrency} ${fmtMoney(value)}`;
    const largestMove = Math.max(...stockPerformanceData.map(s => Math.abs(s.pl)), 0);

    const handleCashFlowClick = () => {
        const items: DrillDownItem[] = filteredTransactions.map(tx => ({
            id: tx.id,
            label: tx.category,
            subLabel: tx.remark || t.no_remark,
            date: formatDateWithWeekday(tx.date, language),
            amount: convertAmount(tx.amount, tx.currency, baseCurrency),
            currency: baseCurrency,
            originalAmount: tx.amount,
            originalCurrency: tx.currency,
            type: tx.type === TransactionType.INCOME ? 'positive' as const : 'negative' as const
        })).sort((a, b) => b.date.localeCompare(a.date));

        setDrillDownConfig({
            isOpen: true,
            title: t.cash_flow_breakdown,
            items,
            total: balance,
            unit: baseCurrency
        });
    };

    const handleBankAssetsClick = () => {
        const targetMonth = endDate ? endDate.slice(0, 7) : new Date().toISOString().slice(0, 7);
        const items: DrillDownItem[] = bankAccounts.map(bank => {
            const relevantRecords = bankRecords
                .filter(r => r.bankId === bank.id && r.month <= targetMonth)
                .sort((a, b) => b.month.localeCompare(a.month));
            const val = relevantRecords.length > 0 ? relevantRecords[0].balance : 0;
            return {
                id: bank.id,
                label: bank.name || 'Unknown Bank',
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
            title: t.bank_assets_breakdown,
            items,
            total: bankTotal,
            unit: baseCurrency
        });
    };

    const handlePieChartClick = (type: TransactionType) => {
        spendingDrill.current = type === TransactionType.EXPENSE;
        const items = filteredTransactions
            .filter(t => t.type === type)
            .map(tx => ({
                id: tx.id,
                label: tx.category,
                subLabel: tx.remark || '',
                date: formatDateWithWeekday(tx.date, language),
                amount: convertAmount(tx.amount, tx.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: tx.amount,
                originalCurrency: tx.currency,
                type: type === TransactionType.INCOME ? 'positive' as const : 'negative' as const
            })).sort((a, b) => a.date.localeCompare(b.date));

        setDrillDownConfig({
            isOpen: true,
            title: `${type === TransactionType.INCOME ? t.total_income : t.total_expense} · ${t.dash_breakdown}`,
            items,
            total: type === TransactionType.INCOME ? totalIncome : totalExpense,
            unit: baseCurrency
        });
    };

    // 点击饼图某个分类：显示该分类在所选期间的每一笔（和 Finance 页一致）
    const handleCategorySliceClick = (data: any, type: TransactionType) => {
        const category = data?.name ?? data?.payload?.name ?? data?.value;
        if (!category) return;
        const items = filteredTransactions
            .filter(t => t.type === type && t.category === category)
            .map(tx => ({
                id: tx.id,
                label: tx.remark || category,
                date: formatDateWithWeekday(tx.date, language),
                amount: convertAmount(tx.amount, tx.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: tx.amount,
                originalCurrency: tx.currency,
                type: type === TransactionType.INCOME ? 'positive' as const : 'negative' as const
            })).sort((a, b) => b.amount - a.amount);

        setDrillDownConfig({
            isOpen: true,
            title: `${category} · ${type === TransactionType.INCOME ? t.income : t.expense}`,
            items,
            total: items.reduce((sum, i) => sum + i.amount, 0),
            unit: baseCurrency
        });
    };

    const handleStockPerformanceClick = () => {
        const items = stockPerformanceData.map(s => {
            const pos = stockPositions.find(p => p.symbol === s.symbol);
            const originalPl = pos ? pos.quantity * (pos.currentPrice - pos.averageCost) : 0;
            return {
                id: s.symbol,
                label: s.symbol,
                subLabel: t.unrealized_pl,
                amount: s.pl,
                currency: baseCurrency,
                originalAmount: originalPl,
                originalCurrency: s.currency,
                type: s.pl >= 0 ? 'positive' as const : 'negative' as const
            };
        });

        const total = items.reduce((acc, i) => acc + i.amount, 0);

        setDrillDownConfig({
            isOpen: true,
            title: t.unrealized_pl_holdings,
            items,
            total,
            unit: baseCurrency
        });
    };

    const handleEarningsClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: t.total_lifetime_earnings_title,
            total: investmentData.totalEarnings,
            items: [
                ...investmentData.dividendItems,
                ...investmentData.unrealizedItems,
                ...investmentData.sellTransactions
            ].sort((a, b) => b.amount - a.amount),
            unit: baseCurrency
        });
    };

    const handleRealizedPLClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: t.realized_pl_details_title,
            total: investmentData.realizedPL,
            items: investmentData.sellTransactions,
            unit: baseCurrency
        });
    };

    const handleUnrealizedPLClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: t.unrealized_pl_details_title,
            total: investmentData.unrealizedPL,
            items: investmentData.unrealizedItems,
            unit: baseCurrency
        });
    };

    const handleDividendsClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: t.dividend_history_title,
            total: investmentData.totalDividends,
            items: investmentData.dividendItems,
            unit: baseCurrency
        });
    };

    const handleCostClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: t.total_invested_holdings_title,
            total: investmentData.costOfCurrentHoldings,
            items: investmentData.costItems,
            unit: baseCurrency
        });
    };

    const handleValueClick = () => {
        setDrillDownConfig({
            isOpen: true,
            title: t.current_portfolio_value_title,
            total: investmentData.currentPortfolioValue,
            items: investmentData.currentValItems,
            unit: baseCurrency
        });
    };

    const handleTotalAssetsClick = () => {
        const bankItems = bankAccounts.map(bank => {
            const targetMonth = endDate ? endDate.slice(0, 7) : new Date().toISOString().slice(0, 7);
            const relevantRecords = bankRecords
                .filter(r => r.bankId === bank.id && r.month <= targetMonth)
                .sort((a, b) => b.month.localeCompare(a.month));
            const val = relevantRecords.length > 0 ? relevantRecords[0].balance : 0;
            return {
                id: bank.id,
                label: bank.name || 'Unknown Bank',
                subLabel: t.bank_assets,
                amount: convertAmount(val, bank.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: val,
                originalCurrency: bank.currency,
                type: 'neutral' as const
            };
        });

        const stockItems = stockPositions.map(pos => ({
            id: pos.symbol,
            label: pos.symbol,
            subLabel: t.total_investment_value,
            amount: convertAmount(pos.quantity * pos.currentPrice, pos.currency, baseCurrency),
            currency: baseCurrency,
            originalAmount: pos.quantity * pos.currentPrice,
            originalCurrency: pos.currency,
            secondaryAmount: convertAmount(pos.quantity * pos.averageCost, pos.currency, baseCurrency),
            secondaryLabel: t.portfolio_cost,
            secondaryOriginalAmount: pos.quantity * pos.averageCost,
            secondaryOriginalCurrency: pos.currency,
            type: 'positive' as const
        }));

        setDrillDownConfig({
            isOpen: true,
            title: t.total_assets_combined_title,
            items: [...bankItems, ...stockItems].sort((a, b) => b.amount - a.amount),
            total: totalAssetsMarket,
            unit: baseCurrency
        });
    };

    const openMonthDetails = (month: string) => {
        const items: DrillDownItem[] = transactions
            .filter(tx => tx.date.startsWith(month))
            .map(tx => ({
                        id: tx.id,
                        label: tx.category,
                        subLabel: tx.remark || '',
                        date: formatDateWithWeekday(tx.date, language),
                        amount: convertAmount(tx.amount, tx.currency, baseCurrency),
                        currency: baseCurrency,
                        originalAmount: tx.amount,
                        originalCurrency: tx.currency,
                        type: tx.type === TransactionType.INCOME ? 'positive' as const : 'negative' as const
                    })).sort((a, b) => a.date.localeCompare(b.date));

        const totalNet = items.reduce((acc, item) => item.type === 'positive' ? acc + item.amount : acc - item.amount, 0);

        setDrillDownConfig({
            isOpen: true,
            title: `${t.transactions_for} ${month}`,
            items,
            total: totalNet,
            unit: baseCurrency
        });
    };

    const handleMonthlyTrendClick = (data: any) => {
        if (!data || !data.activePayload || !data.activePayload[0]) return;
        const month = data.activePayload[0].payload.month;
        openMonthDetails(month);
    };

    const handleMonthlyTrendInfoClick = () => {
        const items: DrillDownItem[] = monthlyTrendData.map(d => ({
            id: d.month,
            label: d.month,
            subLabel: `${t.income}: ${baseCurrency} ${d.income.toLocaleString(undefined, { minimumFractionDigits: 2 })} • ${t.total_expense}: ${baseCurrency} ${d.expense.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
            amount: d.income - d.expense,
            currency: baseCurrency,
            type: (d.income - d.expense) >= 0 ? 'positive' as const : 'negative' as const
        })).reverse(); // Most recent first

        const totalNet = items.reduce((acc, item) => acc + item.amount, 0);

        setDrillDownConfig({
            isOpen: true,
            title: t.monthly_trend_summary_title,
            items,
            total: totalNet,
            unit: baseCurrency,
            onItemClick: (item) => openMonthDetails(item.id)
        });
    };

    const dateButton = 'p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors';
    const rangeButton = 'whitespace-nowrap px-3 py-1.5 rounded-full border hairline text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors';
    const axisTick = { fontSize: 11, fill: 'rgb(var(--c-gray-500))' };

    return (
        <div className="space-y-4 md:space-y-6 animate-fade-in max-w-7xl mx-auto">
            <DrillDownModal
                isOpen={drillDownConfig.isOpen}
                onClose={() => setDrillDownConfig(prev => ({ ...prev, isOpen: false, formatter: undefined, onItemClick: undefined }))}
                title={drillDownConfig.title}
                items={drillDownConfig.items}
                unit={drillDownConfig.unit}
                total={drillDownConfig.total}
                valueFormatter={drillDownConfig.formatter}
                onItemClick={drillDownConfig.onItemClick}
            />

            <MaskBar />

            {/* 净资产：最重要的数字放最上面 */}
            <section className="glass relative overflow-hidden p-5 md:p-8">
                <div aria-hidden className="absolute -top-28 -right-20 w-80 h-80 rounded-full accent-gradient opacity-25 blur-3xl pointer-events-none" />
                <div className="relative grid grid-cols-1 lg:grid-cols-5 gap-6 lg:gap-8 lg:items-end">
                    <div className="lg:col-span-2">
                        <button onClick={handleTotalAssetsClick} className="flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-900 transition-colors">
                            {t.net_worth} <Info size={14} />
                        </button>
                        {dataLoading
                            ? <div className="skeleton h-12 md:h-16 w-64 max-w-full mt-2" />
                            : <HeroAmount value={totalAssetsMarket} currency={baseCurrency} masked={masked} onReveal={requestReveal} />}
                        <p className="text-xs text-gray-500 mt-2">{t.dash_hero_caption} · {t.as_of} {endDate || t.now}</p>

                        <div className="mt-5 grid grid-cols-2 gap-3">
                            <button onClick={handleBankAssetsClick} className="text-left rounded-2xl border hairline p-3 hover:bg-gray-100 transition-colors">
                                <span className="flex items-center gap-1.5 text-xs text-gray-500"><Landmark size={14} /> {t.dash_banks}</span>
                                {dataLoading
                                    ? <span className="skeleton block h-5 w-24 mt-1.5" />
                                    : <span className="block mt-1 text-sm md:text-base font-semibold text-gray-900 tabular">{fmtMoney(bankTotal)}</span>}
                            </button>
                            <button onClick={handleValueClick} className="text-left rounded-2xl border hairline p-3 hover:bg-gray-100 transition-colors">
                                <span className="flex items-center gap-1.5 text-xs text-gray-500"><TrendingUp size={14} /> {t.dash_investments}</span>
                                {dataLoading
                                    ? <span className="skeleton block h-5 w-24 mt-1.5" />
                                    : <span className="block mt-1 text-sm md:text-base font-semibold text-gray-900 tabular">{fmtMoney(investmentData.currentPortfolioValue)}</span>}
                            </button>
                        </div>
                    </div>

                    <div className="lg:col-span-3 min-w-0">
                        <div className="flex items-baseline justify-between gap-3 mb-1">
                            <h3 className="text-sm font-medium text-gray-600">{t.dash_trend_title}</h3>
                            {!dataLoading && trendChange !== null && (
                                <span className="flex items-center gap-1 text-sm font-semibold text-gray-900 tabular">
                                    {trendChange >= 0
                                        ? <ArrowUpRight size={16} style={{ color: colors.positive }} />
                                        : <ArrowDownRight size={16} style={{ color: colors.negative }} />}
                                    {formatPercent(trendChange)}
                                </span>
                            )}
                        </div>
                        {dataLoading ? (
                            <div className="skeleton h-40 md:h-48" />
                        ) : netWorthTrend.length < 2 ? (
                            <div className="h-40 md:h-48 flex items-center justify-center text-center text-sm text-gray-400 px-6">{t.dash_trend_empty}</div>
                        ) : (
                            <div className="h-40 md:h-48">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={netWorthTrend} margin={{ top: 8, right: 12, left: 12, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor={colors.accent} stopOpacity={0.45} />
                                                <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={28} />
                                        <YAxis hide domain={[Math.min(...trendValues) - trendPadding, Math.max(...trendValues) + trendPadding]} />
                                        <Tooltip content={<ChartTooltip formatValue={withCurrency} />} cursor={{ stroke: 'rgb(var(--c-gray-400))', strokeDasharray: '3 3' }} />
                                        <Area type="monotone" dataKey="value" name={t.net_worth} stroke={colors.accent} strokeWidth={2} fill="url(#netWorthFill)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--solid)' }} animationDuration={900} />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                        <p className="text-[11px] text-gray-400 mt-1">{t.dash_trend_note}</p>
                    </div>
                </div>
            </section>

            {/* Date reminders (same lines Claude adds to its replies) */}
            <RemindersCard />

            {/* Monthly investment plan reminder */}
            <InvestPlanCard />

            {/* 期间选择：决定下面「本期」的数字和上面银行余额的月份 */}
            <section className="glass p-3 flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex items-center gap-2">
                    <div className="flex flex-1 lg:flex-none items-center justify-between gap-1">
                        <div className="flex">
                            <button onClick={() => adjustRange('year', -1)} className={`${dateButton} hidden sm:block`} title={t.prev_year_btn} aria-label={t.prev_year_btn}><ChevronsLeft size={16} /></button>
                            <button onClick={() => adjustRange('month', -1)} className={dateButton} title={t.prev_month_btn} aria-label={t.prev_month_btn}><ChevronLeft size={16} /></button>
                        </div>
                        <div className="flex items-center gap-1">
                            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="!bg-transparent text-xs font-semibold text-gray-700 outline-none w-[6.25rem] sm:w-[6.5rem] min-w-0" />
                            <span className="text-gray-400">–</span>
                            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="!bg-transparent text-xs font-semibold text-gray-700 outline-none w-[6.25rem] sm:w-[6.5rem] min-w-0" />
                        </div>
                        <div className="flex">
                            <button onClick={() => adjustRange('month', 1)} className={dateButton} title={t.next_month_btn} aria-label={t.next_month_btn}><ChevronRight size={16} /></button>
                            <button onClick={() => adjustRange('year', 1)} className={`${dateButton} hidden sm:block`} title={t.next_year_btn} aria-label={t.next_year_btn}><ChevronsRight size={16} /></button>
                        </div>
                    </div>
                    <button onClick={resetDate} className={dateButton} title={t.reset} aria-label={t.reset}><RefreshCcw size={16} /></button>
                </div>

                <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                    <button onClick={() => setDateRange('today')} className={rangeButton}>{t.today}</button>
                    <button onClick={() => setDateRange('month')} className={rangeButton}>{t.this_month}</button>
                    <button onClick={() => setDateRange('year')} className={rangeButton}>{t.this_year}</button>
                    <div className="flex items-center gap-1.5 shrink-0 ml-auto lg:ml-2 sm:pl-3 sm:border-l hairline">
                        <History size={14} className="text-gray-400" />
                        <input type="number" value={jumpValue} onChange={e => setJumpValue(e.target.value)} className="!bg-transparent w-8 text-center font-semibold text-gray-700 outline-none text-xs" min="1" />
                        <select value={jumpUnit} onChange={e => setJumpUnit(e.target.value === 'year' ? 'year' : 'month')} className="!bg-transparent text-xs font-semibold text-gray-600 outline-none cursor-pointer">
                            <option value="month">{t.months}</option>
                            <option value="year">{t.years}</option>
                        </select>
                        <button onClick={jumpBack} className="px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-600 text-xs font-bold hover:bg-blue-500/25 transition-colors">{t.go}</button>
                    </div>
                </div>
            </section>

            {/* 本期收支 */}
            <section className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
                <StatTile
                    icon={<ArrowUpRight size={14} style={{ color: colors.positive }} />}
                    label={t.total_income}
                    value={withCurrency(totalIncome)}
                    loading={dataLoading}
                    onClick={() => handlePieChartClick(TransactionType.INCOME)}
                />
                <StatTile
                    icon={<ArrowDownRight size={14} style={{ color: colors.negative }} />}
                    label={t.total_expense}
                    value={`${baseCurrency} ${formatMoney(totalExpense)}`}
                    loading={dataLoading}
                    onClick={() => handlePieChartClick(TransactionType.EXPENSE)}
                />
                <StatTile
                    icon={<Scale size={14} />}
                    label={t.total_balance}
                    value={withCurrency(balance)}
                    hint={t.cash_flow_selected_period}
                    loading={dataLoading}
                    onClick={handleCashFlowClick}
                    className="col-span-2 lg:col-span-1"
                />
            </section>

            {/* 投资表现（累计） */}
            <section>
                <h3 className="text-base font-bold text-gray-900 mb-3 flex items-center gap-2"><Briefcase size={18} /> {t.lifetime_investment_performance}</h3>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                    <StatTile
                        highlight
                        icon={<TrendingUp size={14} />}
                        label={t.total_earnings}
                        value={withCurrency(investmentData.totalEarnings)}
                        note={investmentReturnPercentages.totalEarnings !== null ? formatPercent(investmentReturnPercentages.totalEarnings) : undefined}
                        hint={investmentReturnPercentages.totalEarnings !== null ? t.dash_vs_cost : undefined}
                        loading={dataLoading}
                        onClick={handleEarningsClick}
                        className="col-span-2 lg:row-span-2 justify-center"
                    />
                    <StatTile
                        icon={<Layers size={14} />}
                        label={t.portfolio_cost}
                        value={fmtMoney(investmentData.costOfCurrentHoldings)}
                        hint={t.total_invested_capital}
                        loading={dataLoading}
                        onClick={handleCostClick}
                    />
                    <StatTile
                        icon={<Banknote size={14} />}
                        label={t.realized_pl}
                        value={fmtMoney(investmentData.realizedPL)}
                        note={investmentReturnPercentages.realizedPL !== null ? formatPercent(investmentReturnPercentages.realizedPL) : undefined}
                        hint={t.net_profit_from_sales}
                        loading={dataLoading}
                        onClick={handleRealizedPLClick}
                    />
                    <StatTile
                        icon={investmentData.unrealizedPL >= 0 ? <LineChart size={14} /> : <TrendingDown size={14} />}
                        label={t.unrealized_pl}
                        value={fmtMoney(investmentData.unrealizedPL)}
                        note={investmentReturnPercentages.unrealizedPL !== null ? formatPercent(investmentReturnPercentages.unrealizedPL) : undefined}
                        hint={t.paper_gains}
                        loading={dataLoading}
                        onClick={handleUnrealizedPLClick}
                    />
                    <StatTile
                        icon={<Coins size={14} />}
                        label={t.dividend_earnings}
                        value={fmtMoney(investmentData.totalDividends)}
                        note={investmentReturnPercentages.totalDividends !== null ? formatPercent(investmentReturnPercentages.totalDividends) : undefined}
                        hint={t.cash_received}
                        loading={dataLoading}
                        onClick={handleDividendsClick}
                    />
                </div>
            </section>

            {/* 投资有没有跑赢自己的通膨 */}
            <InflationCard />

            {/* 开销 / 收入的分类占比 */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
                {([
                    { type: TransactionType.EXPENSE, title: t.expense_by_category, data: expenseData, total: totalExpense },
                    { type: TransactionType.INCOME, title: t.income_by_category, data: incomeData, total: totalIncome },
                ]).map(chart => (
                    <div key={chart.type} className="glass p-5 md:p-6">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="font-bold text-gray-900">{chart.title}</h3>
                            <button onClick={() => handlePieChartClick(chart.type)} aria-label={t.dash_breakdown} title={t.dash_breakdown} className="p-1 text-gray-400 hover:text-gray-900 transition-colors"><Info size={16} /></button>
                        </div>
                        {dataLoading ? <div className="skeleton h-44" /> : (
                            <CategoryDonut
                                data={chart.data}
                                total={chart.total}
                                totalLabel={t.dash_total}
                                otherLabel={t.dash_other}
                                emptyLabel={t.dash_no_data}
                                colors={colors.categories}
                                otherColor={colors.other}
                                formatValue={chart.type === TransactionType.EXPENSE ? formatMoney : fmtMoney}
                                onSelect={category => category ? handleCategorySliceClick({ name: category }, chart.type) : handlePieChartClick(chart.type)}
                            />
                        )}
                    </div>
                ))}
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
                {/* 最近 6 个月的收入和开销 */}
                <div className="glass p-5 md:p-6 lg:col-span-2">
                    <div className="flex justify-between items-center mb-4 gap-3">
                        <h3 className="font-bold text-gray-900">{t.dash_cash_flow}</h3>
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-400 hidden sm:inline">{t.click_bars_for_details}</span>
                            <button onClick={handleMonthlyTrendInfoClick} aria-label={t.dash_breakdown} title={t.dash_breakdown} className="p-1 text-gray-400 hover:text-gray-900 transition-colors"><Info size={16} /></button>
                        </div>
                    </div>
                    {dataLoading ? <div className="skeleton h-56" /> : (
                        <div className="h-56">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={monthlyTrendData} onClick={handleMonthlyTrendClick} barGap={2} barCategoryGap="30%" margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                                    <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                                    <XAxis dataKey="month" tickFormatter={(month: string) => month.slice(2).replace('-', '/')} axisLine={false} tickLine={false} tick={axisTick} />
                                    <YAxis width={44} axisLine={false} tickLine={false} tick={axisTick} tickFormatter={fmtCompact} />
                                    <Tooltip cursor={{ fill: 'var(--chart-grid)' }} content={<ChartTooltip formatValue={withCurrency} />} />
                                    <Legend iconType="circle" iconSize={8} formatter={(value: string) => <span className="text-xs text-gray-600">{value}</span>} />
                                    <Bar dataKey="income" name={t.income} fill={colors.positive} radius={[4, 4, 0, 0]} maxBarSize={16} cursor="pointer" animationDuration={700} />
                                    <Bar dataKey="expense" name={t.expense} fill={colors.negative} radius={[4, 4, 0, 0]} maxBarSize={16} cursor="pointer" animationDuration={700} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </div>

                {/* 每只持股的账面盈亏：往右是赚，往左是亏 */}
                <div className="glass p-5 md:p-6">
                    <div className="flex justify-between items-center mb-1">
                        <h3 className="font-bold text-gray-900">{t.stock_performance}</h3>
                        <button onClick={handleStockPerformanceClick} aria-label={t.dash_breakdown} title={t.dash_breakdown} className="p-1 text-gray-400 hover:text-gray-900 transition-colors"><Info size={16} /></button>
                    </div>
                    <p className="text-xs text-gray-500 mb-4">{t.unrealized_pl_holdings} · {baseCurrency}</p>
                    {dataLoading ? <div className="skeleton h-56" /> : stockPerformanceData.length === 0 ? (
                        <div className="h-44 flex items-center justify-center text-sm text-gray-400">{t.no_data}</div>
                    ) : (
                        <ul className="space-y-2.5 max-h-[22rem] overflow-y-auto pr-1">
                            {stockPerformanceData.map(stock => {
                                const share = largestMove > 0 ? (Math.abs(stock.pl) / largestMove) * 50 : 0;
                                return (
                                    <li key={stock.symbol} className="grid grid-cols-[4.5rem_1fr_5.5rem] items-center gap-2 text-sm" title={`${stock.symbol}: ${stock.pl >= 0 ? '+' : ''}${withCurrency(stock.pl)}`}>
                                        <span className="font-semibold text-gray-800 truncate">{stock.symbol}</span>
                                        <span className="relative h-2 rounded-full bg-gray-100">
                                            <span className="absolute inset-y-0 left-1/2 w-px bg-gray-300" />
                                            <span
                                                className="absolute inset-y-0 rounded-full"
                                                style={stock.pl >= 0
                                                    ? { left: '50%', width: `${share}%`, backgroundColor: colors.positive }
                                                    : { right: '50%', width: `${share}%`, backgroundColor: colors.negative }}
                                            />
                                        </span>
                                        <span className="text-right font-medium text-gray-800 tabular">{stock.pl >= 0 ? '+' : ''}{fmtMoney(stock.pl)}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            </section>

            {/* Health summary — details live in the health tab */}
            <HealthSummaryCard start={startDate} end={endDate} />
        </div>
    );
};

// The unlock lives with the page: leaving the dashboard hides the amounts again
const DashboardPage: React.FC = () => <PrivacyMaskProvider><Dashboard /></PrivacyMaskProvider>;

export default DashboardPage;
