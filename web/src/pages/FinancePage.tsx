import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS, EXPENSE_CATEGORIES, INCOME_CATEGORIES, CHART_COLORS } from '../constants';
import { TransactionType, Transaction, Currency } from '../types';
import { formatDateWithWeekday } from '../utils/dateUtils';
import { chartColor, sortForPie } from '../utils/chartColors';
import { analyzeReceiptOrFood } from '../services/geminiService';
import { Plus, Camera, Loader2, Search, X, Trash2, Wand2, Pencil, Eye, Calendar, CalendarCheck, BarChart3, ChevronDown, PieChart as PieChartIcon, Lock, Filter, Info, Calculator, ArrowUpDown, ArrowUp, ArrowDown, Repeat, CheckSquare, Square, Infinity, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, History, Clock, RefreshCcw, Zap } from 'lucide-react';
import { PrivacyMaskProvider, usePrivacyMask, MaskBar } from '../components/privacy/PrivacyMask';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend } from 'recharts';
import ConfirmationModal from '../components/ConfirmationModal';
import DrillDownModal, { DrillDownItem } from '../components/DrillDownModal';
import CalculatorModal from '../components/CalculatorModal';
import CategoryManager from '../components/CategoryManager';
import ShortcutBar from '../components/ShortcutBar';
import Fab from '../components/Fab';
import FloatingDelete from '../components/FloatingDelete';
import { useQuickAdd } from '../utils/useQuickAdd';


const FinancePage: React.FC = () => {
    const { masked, m, requestReveal } = usePrivacyMask();
    const { transactions, addTransaction, editTransaction, deleteTransaction, deleteTransactions, language, baseCurrency, convertAmount, isPrivacyKeySet, hasClaude, showNotification, customExpenseCategories, customIncomeCategories, addShortcut, getCategoryIcon } = useAppContext();
    const t = TRANSLATIONS[language];

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

    // Defaults to current month
    // Multi-term search state — terms are stored as chips, searchInput is the live typed text
    const [searchTerms, setSearchTerms] = useState<string[]>(() => {
        const saved = localStorage.getItem('fin_search_terms');
        return saved ? JSON.parse(saved) : [];
    });
    const [searchInput, setSearchInput] = useState('');
    const [searchMode, setSearchMode] = useState<'AND' | 'OR'>(() =>
        (localStorage.getItem('fin_search_mode') as 'AND' | 'OR') || 'OR'
    );
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [startDate, setStartDate] = useState(() => {
        const saved = localStorage.getItem('fin_start');
        if (saved) return saved;
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('en-CA');
    });
    const [endDate, setEndDate] = useState(() => {
        const saved = localStorage.getItem('fin_end');
        if (saved) return saved;
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString('en-CA');
    });
    const [filterType, setFilterType] = useState<'ALL' | TransactionType>(() => (localStorage.getItem('fin_type') as any) || 'ALL');

    // Multi-Select Category
    const [filterCategories, setFilterCategories] = useState<string[]>(() => {
        const saved = localStorage.getItem('fin_cats');
        return saved ? JSON.parse(saved) : [];
    });
    const [showCategoryFilter, setShowCategoryFilter] = useState(false);

    // Extra date ranges for multi-period filtering (always OR — union of ranges)
    const [extraDateRanges, setExtraDateRanges] = useState<{ id: string; start: string; end: string }[]>(() => {
        const saved = localStorage.getItem('fin_extra_ranges');
        return saved ? JSON.parse(saved) : [];
    });

    useEffect(() => { localStorage.setItem('fin_search_terms', JSON.stringify(searchTerms)); }, [searchTerms]);
    useEffect(() => { localStorage.setItem('fin_search_mode', searchMode); }, [searchMode]);
    useEffect(() => { localStorage.setItem('fin_start', startDate); }, [startDate]);
    useEffect(() => { localStorage.setItem('fin_end', endDate); }, [endDate]);
    useEffect(() => { localStorage.setItem('fin_type', filterType); }, [filterType]);
    useEffect(() => { localStorage.setItem('fin_cats', JSON.stringify(filterCategories)); }, [filterCategories]);
    useEffect(() => { localStorage.setItem('fin_extra_ranges', JSON.stringify(extraDateRanges)); }, [extraDateRanges]);

    const [sortConfig, setSortConfig] = useState<{ key: keyof Transaction; direction: 'asc' | 'desc' }>({
        key: 'date',
        direction: 'desc',
    });

    const [editingId, setEditingId] = useState<string | null>(null);

    const [showReports, setShowReports] = useState(false);

    const [drillDownConfig, setDrillDownConfigRaw] = useState<{
        isOpen: boolean;
        title: string;
        items: DrillDownItem[];
        total: number;
        unit: string;
    }>({ isOpen: false, title: '', items: [], total: 0, unit: '' });
    // Income is hidden until the key is typed; spending stays visible. Breakdowns of income ask for the key.
    const spendingDrill = useRef(false);
    const setDrillDownConfig: typeof setDrillDownConfigRaw = value => {
        const allowed = spendingDrill.current;
        spendingDrill.current = false;
        if (masked && !allowed && typeof value !== 'function' && value.isOpen) requestReveal();
        else setDrillDownConfigRaw(value);
    };

    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        isDestructive: false,
        confirmLabel: t.delete,
        isLoading: false
    });

    const [calcState, setCalcState] = useState<{ isOpen: boolean, field: 'amount' | null, initialValue: string }>({
        isOpen: false, field: null, initialValue: ''
    });

    const [viewImage, setViewImage] = useState<string | null>(null);
    const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);

    const [type, setType] = useState<TransactionType>(TransactionType.EXPENSE);
    const [currency, setCurrency] = useState<Currency>(baseCurrency);
    const [amount, setAmount] = useState<string>('');
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
    const [remark, setRemark] = useState('');
    const [remark2, setRemark2] = useState('');

    // Recurring State
    const [isRecurring, setIsRecurring] = useState(false);
    const [recurrenceId, setRecurrenceId] = useState<string | undefined>(undefined);
    const [recurrenceEnd, setRecurrenceEnd] = useState<'forever' | 'count'>('forever');
    const [recurrenceCountVal, setRecurrenceCountVal] = useState<string>('');

    const [previewImages, setPreviewImages] = useState<string[]>([]);
    const [aiHint, setAiHint] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);

    const availableCategories = useMemo<string[]>(() => {
        const allExpense = [...EXPENSE_CATEGORIES, ...customExpenseCategories];
        const allIncome = [...INCOME_CATEGORIES, ...customIncomeCategories];

        if (filterType === 'ALL') return [...allExpense, ...allIncome];
        return filterType === TransactionType.EXPENSE ? allExpense : allIncome;
    }, [filterType, customExpenseCategories, customIncomeCategories]);

    // 手机底部导航的「+」
    useQuickAdd(() => { resetForm(); setIsModalOpen(true); });

    const resetForm = () => {
        setType(TransactionType.EXPENSE);
        setAmount('');
        setCurrency(baseCurrency);
        setDate(new Date().toISOString().split('T')[0]);
        setCategory(EXPENSE_CATEGORIES[0]);
        setRemark('');
        setRemark2('');
        setIsRecurring(false);
        setRecurrenceEnd('forever');
        setRecurrenceCountVal('');
        setRecurrenceId(undefined);
        setPreviewImages([]);
        setAiHint('');
        setEditingId(null);
    };

    const [showTimeMachine, setShowTimeMachine] = useState(false);
    const [jumpValue, setJumpValue] = useState('1');
    const [jumpUnit, setJumpUnit] = useState<'month' | 'year'>('month');

    // Shortcut Naming Modal State
    const [isShortcutNameModalOpen, setIsShortcutNameModalOpen] = useState(false);
    const [newShortcutName, setNewShortcutName] = useState('');

    const handleShortcutClick = (shortcut: any) => {
        resetForm();
        setType(shortcut.type);
        setCurrency(shortcut.currency);
        setCategory(shortcut.category);
        if (shortcut.amount !== undefined) setAmount(shortcut.amount.toString());
        if (shortcut.remark) setRemark(shortcut.remark);
        if (shortcut.remark2) setRemark2(shortcut.remark2);
        setIsModalOpen(true);
    };

    const handleSaveAsShortcut = () => {
        if (!category) return;
        setNewShortcutName(category); // Default name is category
        setIsShortcutNameModalOpen(true);
    };

    const confirmSaveShortcut = () => {
        if (!newShortcutName.trim()) return;

        addShortcut({
            name: newShortcutName.trim(),
            type,
            category,
            amount: amount !== '' ? parseFloat(amount) : undefined,
            currency,
            remark,
            remark2,
            icon: type === TransactionType.EXPENSE ? '💸' : '💰'
        });
        showNotification('success', t.success_save_shortcut);
        setIsShortcutNameModalOpen(false);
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

    const handleClearFilters = () => {
        setSearchTerms([]);
        setSearchInput('');
        setSearchMode('OR');
        setDateRange('month'); // Reset to current month
        setExtraDateRanges([]);
        setFilterType('ALL');
        setFilterCategories([]);
    };

    // Add current searchInput text as a chip
    const addSearchTerm = (term: string) => {
        const trimmed = term.trim().toLowerCase();
        if (trimmed && !searchTerms.includes(trimmed)) {
            setSearchTerms(prev => [...prev, trimmed]);
        }
        setSearchInput('');
    };

    // Remove a chip by index
    const removeSearchTerm = (index: number) => {
        setSearchTerms(prev => prev.filter((_, i) => i !== index));
    };

    // Handle keyboard events in the search chip input
    const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            addSearchTerm(searchInput);
        } else if (e.key === 'Backspace' && searchInput === '' && searchTerms.length > 0) {
            setSearchTerms(prev => prev.slice(0, -1));
        }
    };

    // Save the current primary date range as an extra range chip
    const addExtraDateRange = () => {
        if (!startDate && !endDate) return;
        const newRange = { id: Date.now().toString(), start: startDate, end: endDate };
        setExtraDateRanges(prev => [...prev, newRange]);
    };

    const toggleCategoryFilter = (cat: string) => {
        setFilterCategories(prev => {
            if (prev.includes(cat)) return prev.filter(c => c !== cat);
            return [...prev, cat];
        });
    };

    const handleSort = (key: keyof Transaction) => {
        setSortConfig((current) => ({
            key,
            direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
        }));
    };

    const handleOpenCalculator = (field: 'amount', value: string) => {
        setCalcState({
            isOpen: true,
            field,
            initialValue: value || '0'
        });
    };

    const handleCalculatorConfirm = (val: string) => {
        if (calcState.field === 'amount') setAmount(val);
    };

    const handleEdit = (tx: Transaction) => {
        if (!isPrivacyKeySet) return;
        // The edit form shows the amount
        if (masked && tx.type === TransactionType.INCOME) { requestReveal(); return; }

        setEditingId(tx.id);
        setType(tx.type);
        setAmount(tx.amount.toString());
        setCurrency(tx.currency);
        setDate(tx.date);
        setCategory(tx.category);
        setRemark(tx.remark || '');
        setRemark2(tx.remark2 || '');

        setIsRecurring(!!tx.recurrence);
        setRecurrenceId(tx.recurrenceId);
        if (tx.recurrenceCount !== undefined && tx.recurrenceCount !== null) {
            setRecurrenceEnd('count');
            setRecurrenceCountVal(tx.recurrenceCount.toString());
        } else {
            setRecurrenceEnd('forever');
            setRecurrenceCountVal('');
        }

        setPreviewImages([]);
        setAiHint('');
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
                    await deleteTransaction(id);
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
        if (newSet.has(id)) {
            newSet.delete(id);
        } else {
            newSet.add(id);
        }
        setSelectedIds(newSet);
    };

    const toggleAll = () => {
        if (selectedIds.size === filteredTransactions.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(filteredTransactions.map(t => t.id)));
        }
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
                    await deleteTransactions(Array.from(selectedIds));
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

    /** Scroll to today's date group; if no data for today, scroll to the nearest previous day with data */
    const handleScrollToToday = useCallback(() => {
        const today = new Date().toLocaleDateString('en-CA');

        // Helper: find nearest rendered date <= target and scroll to it
        const scrollToNearest = (target: string) => {
            const allGroups = Array.from(document.querySelectorAll('[id^="date-group-"]'));
            const dates = allGroups
                .map(el => el.id.replace('date-group-', ''))
                .sort((a, b) => b.localeCompare(a));
            const nearest = dates.find(d => d <= target);
            if (nearest) {
                document.getElementById(`date-group-${nearest}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                showNotification('info', t.scrolled_to_nearest);
            } else {
                showNotification('info', t.no_transactions_today);
            }
        };

        const el = document.getElementById(`date-group-${today}`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }

        // Check if today is outside the current filter range
        if (today < startDate || today > endDate) {
            const now = new Date();
            const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('en-CA');
            const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString('en-CA');
            setStartDate(monthStart);
            setEndDate(monthEnd);
            requestAnimationFrame(() => {
                setTimeout(() => {
                    const el2 = document.getElementById(`date-group-${today}`);
                    if (el2) {
                        el2.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    } else {
                        scrollToNearest(today);
                    }
                }, 100);
            });
            return;
        }

        // Today is in range but no transactions — scroll to nearest previous day with data
        scrollToNearest(today);
    }, [startDate, endDate, t.no_transactions_today, t.scrolled_to_nearest, showNotification]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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

    const removeImage = (index: number) => {
        setPreviewImages(prev => prev.filter((_, i) => i !== index));
    };

    const handleAnalyze = async () => {
        if (previewImages.length === 0) return;

        setLoading(true);
        try {
            const result = await analyzeReceiptOrFood(previewImages, aiHint);

            if (result && result.amount !== undefined) {
                setAmount(result.amount.toString());
                if (result.date) setDate(result.date);
                if (result.currency) setCurrency(result.currency);
                setRemark(result.remark_suggestion || result.item_name);
                if (result.is_food) {
                    setCategory('Food');
                } else {
                    const foundCat = EXPENSE_CATEGORIES.find(c => c.toLowerCase() === result.category.toLowerCase());
                    if (foundCat) setCategory(foundCat);
                    else setCategory(result.category);
                }
                setPreviewImages([]);
                showNotification('success', 'Analysis complete!');
            } else {
                showNotification('error', "AI could not analyze the image.");
            }
        } catch (error) {
            console.error("AI Analysis failed", error);
            showNotification('error', "Analysis failed.");
        } finally {
            setLoading(false);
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
            let recCount: number | undefined = undefined;
            if (isRecurring && recurrenceEnd === 'count' && recurrenceCountVal) {
                recCount = parseInt(recurrenceCountVal);
            }

            // Calories now live in the health tab. Keep any nutrition an older record already has
            // so editing the expense doesn't erase it.
            const original = editingId ? transactions.find(t => t.id === editingId) : undefined;
            const newTx: Transaction = {
                id: editingId || Date.now().toString(),
                type,
                amount: parseFloat(amount),
                currency,
                date,
                category,
                remark,
                calories: original?.calories,
                proteinG: original?.proteinG,
                fatG: original?.fatG,
                carbsG: original?.carbsG,
                sodiumMg: original?.sodiumMg,
                remark2,
                recurrence: isRecurring ? 'MONTHLY' : null,
                recurrenceId: isRecurring ? (recurrenceId || Date.now().toString()) : undefined,
                recurrenceCount: recCount
            };

            if (editingId) {
                await editTransaction(newTx);
            } else {
                await addTransaction(newTx);
            }

            setIsModalOpen(false);
            setConfirmModal(prev => ({ ...prev, isOpen: false }));
            resetForm();
        } finally {
            setIsSubmitting(false);
        }
    };

    const filteredTransactions = useMemo(() => {
        let result = transactions.filter(tx => {
            // Multi-term search: match against remark + category text
            const searchableText = `${tx.remark || ''} ${tx.remark2 || ''} ${tx.category}`.toLowerCase();
            const matchesSearch = searchTerms.length === 0 || (
                searchMode === 'AND'
                    ? searchTerms.every(term => searchableText.includes(term))
                    : searchTerms.some(term => searchableText.includes(term))
            );

            // Multi-period date filter: primary range OR any extra range chip (always OR)
            const primaryMatch = (!startDate || tx.date >= startDate) && (!endDate || tx.date <= endDate);
            const matchesDate = extraDateRanges.length === 0
                ? primaryMatch
                : primaryMatch || extraDateRanges.some(r =>
                    (!r.start || tx.date >= r.start) && (!r.end || tx.date <= r.end)
                );

            const matchesType = filterType === 'ALL' || tx.type === filterType;
            const matchesCategory = filterCategories.length === 0 || filterCategories.includes(tx.category);

            return matchesSearch && matchesDate && matchesType && matchesCategory;
        });

        if (sortConfig.key) {
            result.sort((a, b) => {
                let valA = a[sortConfig.key];
                let valB = b[sortConfig.key];

                if (valA === undefined || valA === null) valA = '';
                if (valB === undefined || valB === null) valB = '';

                if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
                if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
                return 0;
            });
        }

        return result;
    }, [transactions, searchTerms, searchMode, startDate, endDate, extraDateRanges, filterType, filterCategories, sortConfig]);

    const groupedTransactions = useMemo(() => {
        const groups: Record<string, { income: number, expense: number, txs: Transaction[] }> = {};

        filteredTransactions.forEach(tx => {
            if (!groups[tx.date]) groups[tx.date] = { income: 0, expense: 0, txs: [] };

            const val = convertAmount(tx.amount, tx.currency, baseCurrency);

            if (tx.type === TransactionType.INCOME) groups[tx.date].income += val;
            else groups[tx.date].expense += val;

            groups[tx.date].txs.push(tx);
        });

        return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
    }, [filteredTransactions, baseCurrency, convertAmount]);

    const summaryData = useMemo(() => {
        let income = 0;
        let expense = 0;
        filteredTransactions.forEach(tx => {
            const val = convertAmount(tx.amount, tx.currency, baseCurrency);
            if (tx.type === TransactionType.INCOME) income += val;
            else expense += val;
        });
        return { income, expense, balance: income - expense };
    }, [filteredTransactions, baseCurrency, convertAmount]);

    const reportsData = useMemo(() => {
        if (!showReports) return null;

        const incomeMap: Record<string, number> = {};
        const expenseMap: Record<string, number> = {};
        const dailyMap: Record<string, { income: number, expense: number }> = {};

        filteredTransactions.forEach(tx => {
            if (tx._decryptionFailed) return;

            const val = convertAmount(tx.amount, tx.currency, baseCurrency);
            if (!dailyMap[tx.date]) dailyMap[tx.date] = { income: 0, expense: 0 };

            if (tx.type === TransactionType.INCOME) {
                incomeMap[tx.category] = (incomeMap[tx.category] || 0) + val;
                dailyMap[tx.date].income += val;
            } else {
                expenseMap[tx.category] = (expenseMap[tx.category] || 0) + val;
                dailyMap[tx.date].expense += val;
            }
        });

        const incomeChart = sortForPie(Object.keys(incomeMap).map(k => ({ name: k, value: incomeMap[k] })));
        const expenseChart = sortForPie(Object.keys(expenseMap).map(k => ({ name: k, value: expenseMap[k] })));
        const dailyChart = Object.keys(dailyMap).sort().map(k => ({
            date: k,
            income: dailyMap[k].income,
            expense: dailyMap[k].expense
        }));

        return { incomeChart, expenseChart, dailyChart };
    }, [filteredTransactions, baseCurrency, convertAmount, showReports]);

    // Report popup: lock page scroll, Esc closes (unless a drill-down is open on top)
    useEffect(() => {
        if (!showReports) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !drillDownConfig.isOpen) setShowReports(false); };
        window.addEventListener('keydown', onKey);
        return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
    }, [showReports, drillDownConfig.isOpen]);

    const handlePieClick = (data: any, type: TransactionType) => {
        spendingDrill.current = type === TransactionType.EXPENSE;
        // slice click gives the data entry, legend click gives { value: name, payload: entry }
        const category = data?.payload?.name ?? data?.name ?? data?.value;
        if (!category) return;
        const items = filteredTransactions
            .filter(t => t.type === type && t.category === category)
            .map(tx => ({
                id: tx.id,
                label: tx.remark || category,
                subLabel: tx.remark2 || '',
                date: formatDateWithWeekday(tx.date, language),
                amount: convertAmount(tx.amount, tx.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: tx.amount,
                originalCurrency: tx.currency,
                type: type === TransactionType.INCOME ? 'positive' as const : 'negative' as const
            })).sort((a, b) => b.amount - a.amount);

        setDrillDownConfig({
            isOpen: true,
            title: `${category} ${type === TransactionType.INCOME ? t.income : t.expense}`,
            items,
            total: items.reduce((sum, i) => sum + i.amount, 0),
            unit: baseCurrency
        });
    };

    const handleShowAllType = (type: TransactionType) => {
        spendingDrill.current = type === TransactionType.EXPENSE;
        const items = filteredTransactions
            .filter(t => t.type === type)
            .map(tx => ({
                id: tx.id,
                label: tx.category,
                subLabel: [tx.remark, tx.remark2].filter(Boolean).join(' / '),
                date: formatDateWithWeekday(tx.date, language),
                amount: convertAmount(tx.amount, tx.currency, baseCurrency),
                currency: baseCurrency,
                originalAmount: tx.amount,
                originalCurrency: tx.currency,
                type: type === TransactionType.INCOME ? 'positive' as const : 'negative' as const
            })).sort((a, b) => a.date.localeCompare(b.date));

        const total = items.reduce((acc, item) => acc + item.amount, 0);

        setDrillDownConfig({
            isOpen: true,
            title: `${t.all} ${type === TransactionType.INCOME ? t.income : t.expense}`,
            items,
            total,
            unit: baseCurrency
        });
    };

    const handleShowDailyTrend = () => {
        const items: DrillDownItem[] = [];
        const dailyMap: Record<string, number> = {};

        filteredTransactions.forEach(tx => {
            const val = convertAmount(tx.amount, tx.currency, baseCurrency);
            const net = tx.type === TransactionType.INCOME ? val : -val;
            dailyMap[tx.date] = (dailyMap[tx.date] || 0) + net;
        });

        Object.keys(dailyMap).sort().forEach(date => {
            items.push({
                id: date,
                label: formatDateWithWeekday(date, language),
                subLabel: t.net_daily_flow,
                amount: dailyMap[date],
                currency: baseCurrency,
                type: dailyMap[date] >= 0 ? 'positive' as const : 'negative' as const
            });
        });

        const total = items.reduce((acc, i) => acc + i.amount, 0);

        setDrillDownConfig({
            isOpen: true,
            title: t.daily_net_trend,
            items,
            total,
            unit: baseCurrency
        });
    };

    const renderSortIcon = (key: keyof Transaction) => {
        if (sortConfig.key !== key) return <ArrowUpDown size={14} className="ml-1 text-gray-300" />;
        return sortConfig.direction === 'asc' ? <ArrowUp size={14} className="ml-1 text-blue-500" /> : <ArrowDown size={14} className="ml-1 text-blue-500" />;
    };

    return (
        <div className="space-y-6 pb-24 md:pb-0">
            <MaskBar />
            <DrillDownModal
                isOpen={drillDownConfig.isOpen}
                onClose={() => setDrillDownConfig(prev => ({ ...prev, isOpen: false }))}
                title={drillDownConfig.title}
                items={drillDownConfig.items}
                unit={drillDownConfig.unit}
                total={drillDownConfig.total}
            />

            <CalculatorModal
                isOpen={calcState.isOpen}
                onClose={() => setCalcState(prev => ({ ...prev, isOpen: false }))}
                onConfirm={handleCalculatorConfirm}
                initialValue={calcState.initialValue}
                title="Amount Calculator"
            />

            {/* Header and Filters */}
            <div className="flex flex-col gap-4">
                <h2 className="text-2xl font-bold text-gray-800">{t.income_expense}</h2>

                {/* Shortcuts */}
                <ShortcutBar onShortcutClick={handleShortcutClick} />

                <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-4">
                    <div className="flex items-center gap-2 text-sm font-bold text-gray-700">
                        <Filter size={16} className="text-blue-600" /> {t.filter_transactions}
                    </div>

                    {/* Row 1: Multi-term tag-chip search — press Enter or comma to add a chip */}
                    <div className="flex items-center gap-2">
                        <div
                            className="relative flex-1 flex flex-wrap items-center gap-1.5 min-h-[42px] pl-9 pr-3 py-1.5 rounded-xl border border-gray-200 bg-gray-50 focus-within:ring-2 focus-within:ring-blue-500 cursor-text"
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
                                placeholder={searchTerms.length === 0 ? t.search_transactions : ''}
                                value={searchInput}
                                onChange={e => setSearchInput(e.target.value)}
                                onKeyDown={handleSearchKeyDown}
                                onBlur={() => { if (searchInput.trim()) addSearchTerm(searchInput); }}
                                className="flex-1 min-w-[100px] bg-transparent text-sm outline-none"
                            />
                        </div>
                        {searchTerms.length > 1 && (
                            <button
                                onClick={() => setSearchMode(prev => prev === 'AND' ? 'OR' : 'AND')}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-black uppercase transition-colors border flex-shrink-0 ${searchMode === 'AND' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:bg-blue-50'}`}
                                title={searchMode === 'AND' ? t.search_mode_and : t.search_mode_or}
                            >
                                {searchMode}
                            </button>
                        )}
                    </div>

                    {/* Date Navigation - Responsive Layout */}
                    <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-2">
                        {/* Row 1 (Mobile): Navigation + Refresh */}
                        <div className="flex items-center justify-between md:justify-start gap-2 w-full md:w-auto">
                            <div className="flex flex-1 md:flex-none items-center justify-center gap-1 bg-white border border-gray-200 p-1 rounded-xl shadow-sm overflow-x-auto">
                                <div className="flex border-r border-gray-100 pr-1 mr-1 flex-shrink-0">
                                    <button onClick={() => adjustRange('year', -1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg transition-colors" title={t.prev_year_btn}><ChevronsLeft size={16} /></button>
                                    <button onClick={() => adjustRange('month', -1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg transition-colors" title={t.prev_month_btn}><ChevronLeft size={16} /></button>
                                </div>
                                <div className="flex items-center gap-1">
                                    <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="bg-transparent text-[10px] md:text-xs font-bold text-gray-700 outline-none w-20 md:w-28" />
                                    <span className="text-gray-300">-</span>
                                    <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="bg-transparent text-[10px] md:text-xs font-bold text-gray-700 outline-none w-20 md:w-28" />
                                </div>
                                <div className="flex border-l border-gray-100 pl-1 ml-1 flex-shrink-0">
                                    <button onClick={() => adjustRange('month', 1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg transition-colors" title={t.next_month_btn}><ChevronRight size={16} /></button>
                                    <button onClick={() => adjustRange('year', 1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg transition-colors" title={t.next_year_btn}><ChevronsRight size={16} /></button>
                                </div>
                            </div>

                            <button onClick={handleClearFilters} className="p-2 bg-white border border-gray-200 text-gray-400 hover:text-blue-600 hover:border-blue-200 rounded-xl transition-all shadow-sm flex-shrink-0" title={t.clear_filters}>
                                <RefreshCcw size={16} />
                            </button>
                        </div>

                        {/* Row 2 (Mobile): Quick Actions + Time Machine */}
                        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 no-scrollbar w-full md:w-auto">
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                <button onClick={() => setDateRange('today')} className="px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-100 rounded-lg transition-all shadow-sm">{t.today}</button>
                                <button onClick={() => setDateRange('month')} className="px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-100 rounded-lg transition-all shadow-sm">{t.this_month}</button>
                                <button onClick={() => setDateRange('year')} className="px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-100 rounded-lg transition-all shadow-sm">{t.this_year}</button>
                            </div>

                            <div className="w-px h-6 bg-gray-200 mx-1 flex-shrink-0 hidden md:block"></div>

                            <div className="flex items-center gap-2 bg-gray-50/50 px-2 py-1.5 rounded-xl border border-dashed border-gray-300 flex-shrink-0 ml-auto md:ml-0">
                                <History size={14} className="text-gray-400" />
                                <input type="number" value={jumpValue} onChange={e => setJumpValue(e.target.value)} className="w-6 bg-transparent text-center font-bold text-gray-700 outline-none text-xs" min="1" />
                                <select value={jumpUnit} onChange={e => setJumpUnit(e.target.value as any)} className="bg-transparent text-[10px] font-bold text-gray-500 outline-none cursor-pointer">
                                    <option value="month">{t.month_short}</option>
                                    <option value="year">{t.year_short}</option>
                                </select>
                                <button onClick={jumpBack} className="bg-gray-800 text-white px-2 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-black transition-all active:scale-95 ml-1">{t.go}</button>
                            </div>
                        </div>
                    </div>

                    {/* Extra date range chips — each represents an additional OR period */}
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            onClick={addExtraDateRange}
                            disabled={!startDate && !endDate}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-dashed border-blue-300 text-blue-500 hover:bg-blue-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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

                    {/* Row 3: Type & Category Filters */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-3 border-t border-gray-100">

                        <div className="lg:col-span-2">
                            <select
                                value={filterType as string}
                                onChange={(e) => { setFilterType(e.target.value as any); setFilterCategories([]); }}
                                className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-gray-50 focus:ring-2 focus:ring-blue-500 outline-none cursor-pointer"
                            >
                                <option value="ALL">{t.all_types}</option>
                                <option value={TransactionType.INCOME}>{t.income_only}</option>
                                <option value={TransactionType.EXPENSE}>{t.expense_only}</option>
                            </select>
                        </div>

                        {/* Multi-Select Category Filter */}
                        <div className="lg:col-span-2 relative">
                            <button onClick={() => setShowCategoryFilter(!showCategoryFilter)} className="w-full p-2 rounded-lg border border-gray-200 text-sm bg-gray-50 flex justify-between items-center text-gray-700 truncate">
                                <span className="truncate">{filterCategories.length === 0 ? t.all_categories : `${filterCategories.length} ${t.selected}`}</span><ChevronDown size={14} />
                            </button>
                            {showCategoryFilter && (
                                <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 shadow-lg rounded-lg mt-1 z-20 p-2 space-y-1 max-h-60 overflow-y-auto">
                                    {availableCategories.map(c => (
                                        <div key={c} onClick={() => toggleCategoryFilter(c)} className="flex items-center gap-2 p-2 hover:bg-gray-50 cursor-pointer rounded text-sm">
                                            {filterCategories.includes(c) ? <CheckSquare size={16} className="text-blue-600" /> : <Square size={16} className="text-gray-300" />}
                                            <span className="truncate">{c}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {showCategoryFilter && <div className="fixed inset-0 z-10" onClick={() => setShowCategoryFilter(false)}></div>}
                        </div>

                        <div className="lg:col-span-1">
                            <button
                                onClick={handleClearFilters}
                                className="w-full h-full flex items-center justify-center gap-1 text-xs font-bold text-red-500 bg-red-50 hover:bg-red-100 rounded-lg transition-colors py-2 lg:py-0 border border-red-100"
                                title={t.reset_to_default}
                            >
                                <X size={14} /> {t.reset}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {showReports && reportsData && (
                <div className="fixed inset-0 bg-black/60 z-[80] flex items-end sm:items-center justify-center sm:p-4 animate-fade-in backdrop-blur-sm" style={{ margin: 0 }} onClick={() => setShowReports(false)}>
                <div className="bg-white w-full max-w-4xl max-h-[92vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col animate-fade-in-up" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
                    <div className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b border-gray-100">
                        <h3 className="font-bold text-gray-800 flex flex-wrap items-center gap-2">
                            <PieChartIcon size={20} />
                            {t.financial_analysis}
                            <span className="text-xs font-normal text-gray-500 bg-gray-100 px-2 py-1 rounded-full">
                                {(startDate || t.all_time)} {t.to} {(endDate || t.now)}
                            </span>
                        </h3>
                        <button onClick={() => setShowReports(false)} className="p-2 -m-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors flex-shrink-0" aria-label="Close">
                            <X size={20} />
                        </button>
                    </div>
                    <div className="overflow-y-auto p-4 sm:p-6">

                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                        <div className="bg-green-50 p-4 rounded-2xl border border-green-100 flex items-center justify-between">
                            <div>
                                <p className="text-xs font-bold text-green-700 uppercase tracking-wider mb-1">{t.total_income}</p>
                                <p className="text-xl font-bold text-green-800">{baseCurrency} {m(summaryData.income.toLocaleString(undefined, { minimumFractionDigits: 2 }))}</p>
                            </div>
                        </div>
                        <div className="bg-red-50 p-4 rounded-2xl border border-red-100 flex items-center justify-between">
                            <div>
                                <p className="text-xs font-bold text-red-700 uppercase tracking-wider mb-1">{t.total_expense}</p>
                                <p className="text-xl font-bold text-red-800">{baseCurrency} {summaryData.expense.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                            </div>
                        </div>
                        <div className={`p-4 rounded-2xl border flex items-center justify-between ${summaryData.balance >= 0 ? 'bg-blue-50 border-blue-100' : 'bg-orange-50 border-orange-100'}`}>
                            <div>
                                <p className={`text-xs font-bold uppercase tracking-wider mb-1 ${summaryData.balance >= 0 ? 'text-blue-700' : 'text-orange-700'}`}>{t.net_worth}</p>
                                <p className={`text-xl font-bold ${summaryData.balance >= 0 ? 'text-blue-800' : 'text-orange-800'}`}>{baseCurrency} {m(summaryData.balance.toLocaleString(undefined, { minimumFractionDigits: 2 }))}</p>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
                        <div className="h-72">
                            <div className="flex justify-between items-center mb-2 px-2">
                                <h4 className="text-sm font-semibold text-gray-500 text-center flex-1">{t.expense_by_category}</h4>
                                <Info className="w-4 h-4 text-gray-400 cursor-pointer hover:text-blue-600" onClick={() => handleShowAllType(TransactionType.EXPENSE)} />
                            </div>
                            {reportsData.expenseChart.length > 0 ? (
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={reportsData.expenseChart}
                                            innerRadius={50}
                                            outerRadius={70}
                                            paddingAngle={3}
                                            dataKey="value"
                                            onClick={(data) => handlePieClick(data, TransactionType.EXPENSE)}
                                        >
                                            {reportsData.expenseChart.map((entry, index) => <Cell key={`cell-${index}`} fill={chartColor(index)} />)}
                                        </Pie>
                                        <Tooltip formatter={(val: number) => `${baseCurrency} ${val.toFixed(2)}`} />
                                        <Legend layout="vertical" align="right" verticalAlign="middle" onClick={(d) => handlePieClick(d, TransactionType.EXPENSE)} wrapperStyle={{ maxHeight: '200px', overflowY: 'auto', fontSize: '10px', cursor: 'pointer' }} />
                                    </PieChart>
                                </ResponsiveContainer>
                            ) : <div className="h-full flex items-center justify-center text-gray-400">{t.no_data}</div>}
                        </div>
                        <div className="h-72">
                            <div className="flex justify-between items-center mb-2 px-2">
                                <h4 className="text-sm font-semibold text-gray-500 text-center flex-1">{t.income_by_category}</h4>
                                <Info className="w-4 h-4 text-gray-400 cursor-pointer hover:text-blue-600" onClick={() => handleShowAllType(TransactionType.INCOME)} />
                            </div>
                            {reportsData.incomeChart.length > 0 ? (
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={reportsData.incomeChart}
                                            innerRadius={50}
                                            outerRadius={70}
                                            paddingAngle={3}
                                            dataKey="value"
                                            onClick={(data) => handlePieClick(data, TransactionType.INCOME)}
                                        >
                                            {reportsData.incomeChart.map((entry, index) => <Cell key={`cell-${index}`} fill={chartColor(index)} />)}
                                        </Pie>
                                        <Tooltip formatter={(val: number) => `${baseCurrency} ${m(val.toFixed(2))}`} />
                                        <Legend layout="vertical" align="right" verticalAlign="middle" onClick={(d) => handlePieClick(d, TransactionType.INCOME)} wrapperStyle={{ maxHeight: '200px', overflowY: 'auto', fontSize: '10px', cursor: 'pointer' }} />
                                    </PieChart>
                                </ResponsiveContainer>
                            ) : <div className="h-full flex items-center justify-center text-gray-400">{t.no_data}</div>}
                        </div>
                    </div>
                    <div className="h-64">
                        <div className="flex justify-between items-center mb-2">
                            <h4 className="text-sm font-semibold text-gray-500">{t.daily_net_trend}</h4>
                            <Info className="w-4 h-4 text-gray-400 cursor-pointer hover:text-blue-600" onClick={handleShowDailyTrend} />
                        </div>
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={reportsData.dailyChart}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => m(String(v))} />
                                <Tooltip cursor={{ fill: '#f9fafb' }} contentStyle={{ borderRadius: '8px' }} formatter={(v: number) => m(String(v))} />
                                <Legend />
                                <Bar dataKey="income" name={t.buy} fill="#10b981" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="expense" name={t.sell} fill="#ef4444" radius={[4, 4, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    </div>
                </div>
                </div>
            )}

            {/* Transaction List (Grouped by Date) */}
            <div className="space-y-4">
                {groupedTransactions.length === 0 ? (
                    <div className="bg-white rounded-2xl p-8 text-center text-gray-400 shadow-sm border border-gray-100">{t.no_data}</div>
                ) : (
                    groupedTransactions.map(([dateKey, dayData]) => {
                        const isToday = dateKey === new Date().toISOString().split('T')[0];
                        return (
                            <div
                                key={dateKey}
                                id={`date-group-${dateKey}`}
                                className={`bg-white rounded-2xl shadow-sm overflow-hidden transition-all ${
                                    isToday
                                        ? 'border-2 border-blue-400 ring-2 ring-blue-100'
                                        : 'border border-gray-100'
                                }`}
                            >
                                {/* Date Header */}
                                <div className="bg-gray-50 p-3 flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-gray-100 gap-2">
                                <div className="flex items-center gap-3">
                                    <span className="font-bold text-gray-800">{formatDateWithWeekday(dateKey, language)}</span>
                                </div>
                                <div className="flex gap-4 text-xs font-medium text-gray-500">
                                    <span className="flex items-center gap-1"><ArrowDown size={12} className="text-red-500" /> {t.exp_label}: {baseCurrency} {dayData.expense.toFixed(2)}</span>
                                    <span className="flex items-center gap-1"><ArrowUp size={12} className="text-green-500" /> {t.inc_label}: {baseCurrency} {m(dayData.income.toFixed(2))}</span>
                                </div>
                            </div>

                            {/* Transactions for this date */}
                            <div>
                                {/* Mobile Cards */}
                                <div className="md:hidden">
                                    {dayData.txs.map(tx => (
                                        <div
                                            key={tx.id}
                                            className={`p-4 border-b border-gray-100 flex items-start gap-3 transition-colors last:border-0 ${selectedIds.has(tx.id) ? 'bg-blue-50' : 'bg-white'}`}
                                            onClick={() => handleEdit(tx)}
                                        >
                                            <div onClick={(e) => { e.stopPropagation(); toggleSelection(tx.id); }} className="pt-1">
                                                {selectedIds.has(tx.id) ? <CheckSquare size={20} className="text-blue-600" /> : <Square size={20} className="text-gray-300" />}
                                            </div>
                                            <div className="flex-1">
                                                <div className="flex justify-between items-start mb-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${tx.type === TransactionType.INCOME ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                            {tx.category}
                                                        </span>
                                                        {tx.recurrence && (
                                                            <span title={t.recurring}>
                                                                <Repeat size={12} className="text-indigo-500" />
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-right">
                                                        <div className={`font-bold ${tx.type === TransactionType.INCOME ? 'text-green-600' : 'text-gray-800'}`}>
                                                            {tx.type === TransactionType.INCOME ? '+' : '-'}{tx.currency} {tx.type === TransactionType.INCOME ? m(tx.amount.toFixed(2)) : tx.amount.toFixed(2)}
                                                        </div>
                                                        {tx.currency !== baseCurrency && (
                                                            <div className="text-[10px] text-gray-400">
                                                                ≈ {baseCurrency} {tx.type === TransactionType.INCOME ? m(convertAmount(tx.amount, tx.currency, baseCurrency).toFixed(2)) : convertAmount(tx.amount, tx.currency, baseCurrency).toFixed(2)}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex justify-between items-center">
                                                    <span className="text-sm text-gray-700 font-medium">
                                                        {[tx.remark, tx.remark2].filter(Boolean).join(' / ')}
                                                    </span>
                                                    <div className="flex items-center gap-2">
                                                        {isPrivacyKeySet && !tx._decryptionFailed && (
                                                            <button onClick={(e) => handleDeleteClick(e, tx.id)} className="text-red-400 hover:text-red-600 p-1" title={t.delete_transaction}><Trash2 size={16} /></button>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* Desktop Rows */}
                                <div className="hidden md:block">
                                    {dayData.txs.map(tx => (
                                        <div
                                            key={tx.id}
                                            onClick={() => handleEdit(tx)}
                                            className={`flex items-center p-3 hover:bg-gray-50 cursor-pointer transition-colors border-b border-gray-100 last:border-0 ${selectedIds.has(tx.id) ? 'bg-blue-50' : ''} ${tx._decryptionFailed ? 'opacity-50' : ''}`}
                                        >
                                            <div className="w-10 flex-shrink-0" onClick={e => e.stopPropagation()}>
                                                <button onClick={() => toggleSelection(tx.id)}>
                                                    {selectedIds.has(tx.id) ? <CheckSquare size={18} className="text-blue-600" /> : <Square size={18} className="text-gray-300" />}
                                                </button>
                                            </div>
                                            <div className="w-32 flex-shrink-0 flex items-center gap-2">
                                                <span className={`px-2 py-1 rounded-md text-xs font-medium ${tx._decryptionFailed ? 'bg-gray-200 text-gray-600' : tx.type === TransactionType.INCOME ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                    {tx.category}
                                                </span>
                                                {tx.recurrence && (
                                                    <span title={t.recurring}>
                                                        <Repeat size={14} className="text-indigo-500" />
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex-1 text-gray-800 flex items-center gap-2 text-sm font-medium">
                                                {tx._decryptionFailed ? <Lock size={14} className="text-gray-400" /> : null}
                                                {[tx.remark, tx.remark2].filter(Boolean).join(' / ')}
                                            </div>
                                            <div className="w-32 text-right">
                                                <div className={`font-bold ${tx.type === TransactionType.INCOME ? 'text-green-600' : 'text-gray-800'}`}>
                                                    {tx.type === TransactionType.INCOME ? '+' : '-'}{tx.currency} {tx.type === TransactionType.INCOME ? m(tx.amount.toFixed(2)) : tx.amount.toFixed(2)}
                                                </div>
                                                {tx.currency !== baseCurrency && (
                                                    <div className="text-[10px] text-gray-400">
                                                        ≈ {baseCurrency} {tx.type === TransactionType.INCOME ? m(convertAmount(tx.amount, tx.currency, baseCurrency).toFixed(2)) : convertAmount(tx.amount, tx.currency, baseCurrency).toFixed(2)}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="w-20 flex justify-end gap-2 opacity-0 group-hover:opacity-100">
                                                {isPrivacyKeySet && !tx._decryptionFailed && (
                                                    <>
                                                        <button onClick={(e) => { e.stopPropagation(); handleEdit(tx); }} className="text-blue-600 p-1 hover:bg-white rounded" title={t.edit}><Pencil size={16} /></button>
                                                        <button onClick={(e) => handleDeleteClick(e, tx.id)} className="text-red-600 p-1 hover:bg-white rounded" title={t.delete_transaction}><Trash2 size={16} /></button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    );
                })
            )}
        </div>

            {isPrivacyKeySet && selectedIds.size === 0 && (
                <>
                    {/* Reports FAB */}
                    <button
                        onClick={() => setShowReports(true)}
                        aria-label={t.reports}
                        title={t.reports}
                        className="fixed bottom-24 right-[4.5rem] md:bottom-40 md:right-8 z-20 md:z-40 bg-white border-2 border-indigo-200 hover:border-indigo-400 text-indigo-600 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:shadow-xl transform transition-all hover:scale-105 active:scale-95"
                    >
                        <BarChart3 size={22} />
                    </button>
                    {/* Scroll-to-today FAB */}
                    <button
                        onClick={handleScrollToToday}
                        aria-label="Scroll to today"
                        className="fixed bottom-24 right-4 md:bottom-24 md:right-8 z-20 md:z-40 bg-white border-2 border-blue-200 hover:border-blue-400 text-blue-600 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:shadow-xl transform transition-all hover:scale-105 active:scale-95"
                    >
                        <CalendarCheck size={22} />
                    </button>
                    <Fab onClick={() => { resetForm(); setIsModalOpen(true); }} ariaLabel={t.add_transaction} />
                </>
            )}

            {selectedIds.size > 0 && isPrivacyKeySet && (
                <FloatingDelete
                    count={selectedIds.size}
                    onClick={handleBulkDelete}
                    onClear={() => setSelectedIds(new Set())}
                />
            )}

            {/* Image Viewer Modal */}
            {viewImage && (
                <div className="fixed inset-0 bg-black/90 z-[90] flex items-center justify-center p-4" onClick={() => setViewImage(null)}>
                    <img src={viewImage} alt="Receipt" className="max-w-full max-h-full rounded-lg" />
                    <button onClick={() => setViewImage(null)} className="absolute top-4 right-4 text-white hover:text-gray-300">
                        <X size={32} />
                    </button>
                </div>
            )}

            <ConfirmationModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                isDestructive={confirmModal.isDestructive}
                confirmLabel={confirmModal.confirmLabel}
                isLoading={isSubmitting || isDeleting}
            />

            {/* Add/Edit Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/50 z-[80] flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl animate-fade-in-up">
                        <div className="p-6 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white z-10">
                            <h3 className="text-xl font-bold">{editingId ? t.edit : t.add_transaction}</h3>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
                        </div>

                        <form onSubmit={handleFormSubmitClick} className="p-6 space-y-4">
                            {hasClaude && <div className="bg-blue-50 rounded-xl p-4 border border-blue-100">
                                <label className="block text-sm font-bold text-blue-900 mb-2">{t.scan_receipt}</label>
                                {previewImages.length > 0 && (
                                    <div className="flex gap-2 mb-3 overflow-x-auto pb-2">
                                        {previewImages.map((img, idx) => (
                                            <div key={idx} className="relative flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden border border-gray-200 group">
                                                <img src={img} alt={`Preview ${idx}`} className="w-full h-full object-cover" />
                                                <button type="button" onClick={() => setViewImage(img)} className="absolute inset-0 bg-black/20 hidden group-hover:flex items-center justify-center text-white"><Eye size={16} /></button>
                                                <button type="button" onClick={() => removeImage(idx)} className="absolute top-0 right-0 bg-red-500 text-white p-0.5 rounded-bl-lg hover:bg-red-600 z-10"><X size={12} /></button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                <div className="flex gap-2">
                                    <button type="button" onClick={() => fileInputRef.current?.click()} className="flex-1 border-2 border-dashed border-blue-300 rounded-xl p-3 flex flex-col items-center justify-center text-blue-500 hover:bg-blue-50 hover:border-blue-500 transition-colors bg-white/50"><Camera size={20} className="mb-1" /><span className="text-xs font-medium">{t.upload_photo}</span></button>
                                    <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" multiple className="hidden" />
                                </div>
                                {previewImages.length > 0 && (
                                    <div className="mt-3 animate-fade-in">
                                        <label className="block text-xs font-semibold text-blue-800 mb-1">{t.ai_hint_label}</label>
                                        <div className="flex gap-2">
                                            <input type="text" value={aiHint} onChange={(e) => setAiHint(e.target.value)} className="flex-1 rounded-lg border-blue-200 border p-2 text-sm focus:ring-2 focus:ring-blue-400 outline-none" placeholder={t.ai_hint_placeholder} />
                                            <button type="button" onClick={handleAnalyze} disabled={loading} className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1 disabled:opacity-50">{loading ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} {loading ? t.analyzing : t.analyze_button}</button>
                                        </div>
                                    </div>
                                )}
                            </div>}
                            <div className="grid grid-cols-2 gap-4">
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.type}</label><select value={type} onChange={(e) => setType(e.target.value as TransactionType)} className="w-full rounded-lg border-gray-300 border p-2 bg-white"><option value={TransactionType.EXPENSE}>{t.expense}</option><option value={TransactionType.INCOME}>{t.income}</option></select></div>
                                <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.date}</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2" required /></div>
                            </div>
                            <div className="flex gap-3">
                                <div className="w-24"><label className="block text-sm font-medium text-gray-700 mb-1">{t.currency}</label><select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className="w-full rounded-lg border-gray-300 border p-2 bg-white">{Object.values(Currency).map((c) => <option key={c as string} value={c}>{c as string}</option>)}</select></div>
                                <div className="flex-1"><label className="block text-sm font-medium text-gray-700 mb-1">{t.amount}</label><div className="relative"><input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 font-bold text-lg pr-10" placeholder="0.00" required /><button type="button" onClick={() => handleOpenCalculator('amount', amount)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-blue-600 transition-colors"><Calculator size={20} /></button></div></div>
                            </div>

                            <div>
                                <div className="flex justify-between items-center mb-1">
                                    <label className="block text-sm font-medium text-gray-700">{t.category}</label>
                                    <button
                                        type="button"
                                        onClick={() => setIsCategoryManagerOpen(true)}
                                        className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                                    >
                                        <Pencil size={12} /> {t.manage}
                                    </button>
                                </div>
                                <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 bg-white">
                                    {availableCategories.map(cat => (<option key={cat} value={cat}>{[getCategoryIcon(cat, type), cat].filter(Boolean).join(' ')}</option>))}
                                </select>
                            </div>

                            <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.remark}</label><textarea value={remark} onChange={(e) => setRemark(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 h-20" placeholder="Lunch at McD..." /></div>
                            <div><label className="block text-sm font-medium text-gray-700 mb-1">{t.remark2}</label><textarea value={remark2} onChange={(e) => setRemark2(e.target.value)} className="w-full rounded-lg border-gray-300 border p-2 h-20" placeholder="Additional details..." /></div>

                            {/* Updated Recurring UI */}
                            <div className="bg-indigo-50 p-3 rounded-lg border border-indigo-100 space-y-3">
                                <div className="flex items-center gap-2">
                                    <input type="checkbox" id="isRecurring" checked={isRecurring} onChange={(e) => setIsRecurring(e.target.checked)} className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 border-gray-300" />
                                    <label htmlFor="isRecurring" className="text-sm font-bold text-indigo-900 flex items-center gap-1">
                                        <Repeat size={14} /> {t.repeat_monthly}
                                    </label>
                                </div>
                                {isRecurring && (
                                    <div className="pl-6 space-y-2 animate-fade-in">
                                        <div className="flex items-center gap-4">
                                            <label className="flex items-center gap-2 text-sm text-indigo-800 cursor-pointer">
                                                <input type="radio" name="recurrenceType" checked={recurrenceEnd === 'forever'} onChange={() => setRecurrenceEnd('forever')} className="text-indigo-600" />
                                                <span>{t.indefinitely} <Infinity size={12} className="inline ml-1" /></span>
                                            </label>
                                            <label className="flex items-center gap-2 text-sm text-indigo-800 cursor-pointer">
                                                <input type="radio" name="recurrenceType" checked={recurrenceEnd === 'count'} onChange={() => setRecurrenceEnd('count')} className="text-indigo-600" />
                                                <span>{t.set_limit}</span>
                                            </label>
                                        </div>
                                        {recurrenceEnd === 'count' && (
                                            <div className="flex items-center gap-2">
                                                <input type="number" value={recurrenceCountVal} onChange={(e) => setRecurrenceCountVal(e.target.value)} className="w-20 rounded border border-indigo-300 p-1 text-sm" placeholder={t.times} min="1" />
                                                <span className="text-xs text-indigo-600">{t.times_left}</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="pt-4 flex gap-3">
                                <button type="button" onClick={() => setIsModalOpen(false)} disabled={isSubmitting} className="flex-1 py-3 text-gray-700 bg-gray-100 rounded-xl hover:bg-gray-200 font-medium disabled:opacity-50">{t.cancel}</button>

                                {editingId && (
                                    <button
                                        type="button"
                                        onClick={(e) => handleDeleteClick(e, editingId)}
                                        disabled={isSubmitting}
                                        className="px-4 py-3 bg-red-100 text-red-600 rounded-xl hover:bg-red-200 font-medium disabled:opacity-50 flex items-center justify-center"
                                        title="Delete this transaction"
                                    >
                                        <Trash2 size={20} />
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={handleSaveAsShortcut}
                                    className="px-4 py-3 bg-yellow-100 text-yellow-700 rounded-xl hover:bg-yellow-200 font-medium flex items-center justify-center"
                                    title={t.save_as_shortcut}
                                >
                                    <Zap size={20} />
                                </button>

                                <button type="submit" disabled={isSubmitting} className="flex-1 py-3 text-white bg-blue-600 rounded-xl hover:bg-blue-700 font-medium shadow-lg shadow-blue-200 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed">{isSubmitting && <Loader2 size={18} className="animate-spin" />} {t.save}</button>
                            </div>
                        </form>
                    </div>
                </div >
            )}

            <CategoryManager isOpen={isCategoryManagerOpen} onClose={() => setIsCategoryManagerOpen(false)} />

            {/* Shortcut Naming Modal */}
            {isShortcutNameModalOpen && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100] p-4">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden animate-fade-in-up">
                        <div className="p-6">
                            <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                                <Zap className="text-yellow-500" size={20} />
                                {t.name_your_shortcut}
                            </h3>
                            <input
                                type="text"
                                value={newShortcutName}
                                onChange={(e) => setNewShortcutName(e.target.value)}
                                placeholder={t.shortcut_placeholder}
                                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-medium"
                                autoFocus
                            />
                            <div className="flex gap-3 mt-6">
                                <button
                                    onClick={() => setIsShortcutNameModalOpen(false)}
                                    className="flex-1 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 transition-colors"
                                >
                                    {t.cancel}
                                </button>
                                <button
                                    onClick={confirmSaveShortcut}
                                    disabled={!newShortcutName.trim()}
                                    className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-colors disabled:opacity-50"
                                >
                                    {t.save}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div >
    );
};

// The unlock lives with the page: leaving it hides the amounts again
const FinancePageWithMask: React.FC = () => <PrivacyMaskProvider><FinancePage /></PrivacyMaskProvider>;

export default FinancePageWithMask;
