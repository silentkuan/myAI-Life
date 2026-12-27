import React, { useState } from 'react';
import { Plus, X, Edit2, Trash2, Zap, DollarSign } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { TransactionShortcut, TransactionType, Currency } from '../types';
import { TRANSLATIONS, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../constants';

// 定义组件的属性接口，包含一个回调函数，用于处理快捷方式点击事件
interface ShortcutBarProps {
    onShortcutClick: (shortcut: TransactionShortcut) => void;
}

const ShortcutBar: React.FC<ShortcutBarProps> = ({ onShortcutClick }) => {
    // 从全局上下文中获取状态和方法
    const {
        transactionShortcuts, // 当前的快捷方式列表
        addShortcut, // 添加快捷方式的方法
        updateShortcut, // 更新快捷方式的方法
        deleteShortcut, // 删除快捷方式的方法
        customExpenseCategories, // 用户自定义的支出分类
        customIncomeCategories, // 用户自定义的收入分类
        language, // 当前语言
        baseCurrency, // 当前基础货币
        getCategoryIcon // 分类的图标（可选）
    } = useAppContext();

    const t = TRANSLATIONS[language]; // 根据当前语言获取翻译内容
    const [isManaging, setIsManaging] = useState(false); // 是否处于管理模式
    const [editingId, setEditingId] = useState<string | null>(null); // 当前正在编辑的快捷方式 ID
    const [formData, setFormData] = useState<Omit<TransactionShortcut, 'id'>>({
        name: '', // 快捷方式名称
        type: TransactionType.EXPENSE, // 默认类型为支出
        category: '', // 分类
        currency: baseCurrency, // 默认货币为基础货币
        icon: '💰' // 默认图标
    });

    // 合并默认分类和用户自定义分类
    const allExpenseCategories = [...EXPENSE_CATEGORIES, ...customExpenseCategories];
    const allIncomeCategories = [...INCOME_CATEGORIES, ...customIncomeCategories];

    // 提交表单，处理新增或更新逻辑
    const handleSubmit = () => {
        if (!formData.name.trim() || !formData.category) return; // 如果名称或分类为空，则不提交

        if (editingId) {
            // 如果存在编辑 ID，则更新快捷方式
            updateShortcut(editingId, formData);
            setEditingId(null); // 清空编辑状态
        } else {
            // 否则新增快捷方式
            addShortcut(formData);
        }

        // 重置表单数据
        setFormData({
            name: '',
            type: TransactionType.EXPENSE,
            category: '',
            currency: baseCurrency,
            icon: '💰'
        });
    };

    // 进入编辑模式，填充表单数据
    const handleEdit = (shortcut: TransactionShortcut) => {
        setEditingId(shortcut.id); // 设置当前编辑的快捷方式 ID
        setFormData({
            name: shortcut.name,
            type: shortcut.type,
            amount: shortcut.amount,
            category: shortcut.category,
            currency: shortcut.currency,
            remark: shortcut.remark,
            remark2: shortcut.remark2,
            icon: shortcut.icon
        });
    };

    // 取消编辑，重置表单和编辑状态
    const handleCancel = () => {
        setEditingId(null);
        setFormData({
            name: '',
            type: TransactionType.EXPENSE,
            category: '',
            currency: baseCurrency,
            icon: '💰'
        });
    };

    // 常用图标集合，用于快捷方式的图标选择
    const commonIcons = ['💰', '💸', '🍔', '🚗', '🏠', '⚡', '🛒', '🎬', '💊', '📚', '💼', '🎁', '📱', '✈️', '☕'];

    return (
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
            {/* 标题和管理按钮 */}
            <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-gray-700 flex items-center gap-2">
                    <Zap size={18} className="text-yellow-600" />
                    Quick Shortcuts
                </h3>
                <button
                    onClick={() => setIsManaging(!isManaging)} // 切换管理模式
                    className="px-3 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg hover:bg-blue-700 transition-all flex items-center gap-1"
                >
                    {isManaging ? <X size={14} /> : <Edit2 size={14} />} {/* 根据状态显示不同图标 */}
                    {isManaging ? 'Done' : 'Manage'}
                </button>
            </div>

            {/* 快捷方式网格 */}
            <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
                {transactionShortcuts.length === 0 && !isManaging && (
                    <div className="text-center text-gray-400 text-sm py-4 w-full">
                        No shortcuts yet. Click "Manage" to add one!
                    </div>
                )}

                {transactionShortcuts.map((shortcut) => (
                    <div
                        key={shortcut.id}
                        className="relative flex-shrink-0"
                    >
                        <button
                            onClick={() => !isManaging && onShortcutClick(shortcut)} // 点击快捷方式时触发回调
                            disabled={isManaging} // 管理模式下禁用点击
                            className={`group flex flex-col items-center justify-center gap-1 p-3 rounded-xl border-2 transition-all ${shortcut.type === TransactionType.EXPENSE
                                ? 'bg-red-50 border-red-200 hover:bg-red-100'
                                : 'bg-green-50 border-green-200 hover:bg-green-100'
                                } ${isManaging ? 'opacity-75 cursor-default' : 'cursor-pointer active:scale-95'}`}
                            style={{ minWidth: '90px' }}
                        >
                            <span className="text-2xl">{shortcut.icon || '💰'}</span> {/* 显示图标 */}
                            <span className="text-xs font-bold text-gray-700 text-center line-clamp-1">{shortcut.name}</span> {/* 显示名称 */}
                            {shortcut.amount !== undefined && (
                                <span className="text-[10px] text-gray-500 font-medium">
                                    {shortcut.currency} {shortcut.amount}
                                </span>
                            )}
                        </button>

                        {isManaging && (
                            <div className="absolute -top-2 -right-2 flex gap-1">
                                <button
                                    onClick={() => handleEdit(shortcut)} // 编辑快捷方式
                                    className="p-1 bg-blue-600 text-white rounded-full shadow-md hover:bg-blue-700 transition-all"
                                >
                                    <Edit2 size={12} />
                                </button>
                                <button
                                    onClick={() => deleteShortcut(shortcut.id)} // 删除快捷方式
                                    className="p-1 bg-red-600 text-white rounded-full shadow-md hover:bg-red-700 transition-all"
                                >
                                    <Trash2 size={12} />
                                </button>
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {/* 添加/编辑表单 */}
            {isManaging && (
                <div className="border-t border-gray-200 pt-4 space-y-3">
                    <div className="text-sm font-bold text-gray-700 mb-2">
                        {editingId ? 'Edit Shortcut' : 'Add New Shortcut'}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-xs font-bold text-gray-600 mb-1 block">Name</label>
                            <input
                                type="text"
                                value={formData.name}
                                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                placeholder="e.g., Lunch"
                                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                        </div>

                        <div>
                            <label className="text-xs font-bold text-gray-600 mb-1 block">Type</label>
                            <select
                                value={formData.type}
                                onChange={(e) => setFormData({ ...formData, type: e.target.value as TransactionType, category: '' })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            >
                                <option value={TransactionType.EXPENSE}>{t.expense}</option>
                                <option value={TransactionType.INCOME}>{t.income}</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="text-xs font-bold text-gray-600 mb-1 block">Category</label>
                            <select
                                value={formData.category}
                                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            >
                                <option value="">Select...</option>
                                {(formData.type === TransactionType.EXPENSE ? allExpenseCategories : allIncomeCategories).map((cat) => (
                                    <option key={cat} value={cat}>{[getCategoryIcon(cat, formData.type), cat].filter(Boolean).join(' ')}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="text-xs font-bold text-gray-600 mb-1 block">Amount (Optional)</label>
                            <input
                                type="number"
                                value={formData.amount !== undefined ? formData.amount : ''}
                                onChange={(e) => setFormData({ ...formData, amount: e.target.value !== '' ? parseFloat(e.target.value) : undefined })}
                                placeholder="0.00"
                                step="0.01"
                                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-gray-600 mb-1 block">Icon</label>
                        <div className="flex gap-2 flex-wrap">
                            {commonIcons.map((icon) => (
                                <button
                                    key={icon}
                                    onClick={() => setFormData({ ...formData, icon })}
                                    className={`p-2 rounded-lg border-2 transition-all ${formData.icon === icon
                                        ? 'border-blue-600 bg-blue-50'
                                        : 'border-gray-200 hover:border-gray-300'
                                        }`}
                                >
                                    <span className="text-xl">{icon}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className="text-xs font-bold text-gray-600 mb-1 block">Remark (Optional)</label>
                        <input
                            type="text"
                            value={formData.remark || ''}
                            onChange={(e) => setFormData({ ...formData, remark: e.target.value })}
                            placeholder="Optional description"
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    <div>
                        <label className="text-xs font-bold text-gray-600 mb-1 block">Remark 2 (Optional)</label>
                        <input
                            type="text"
                            value={formData.remark2 || ''}
                            onChange={(e) => setFormData({ ...formData, remark2: e.target.value })}
                            placeholder="Additional description"
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    <div className="flex gap-2">
                        <button
                            onClick={handleSubmit}
                            disabled={!formData.name.trim() || !formData.category}
                            className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                        >
                            {editingId ? 'Update' : 'Add'} Shortcut
                        </button>
                        {editingId && (
                            <button
                                onClick={handleCancel}
                                className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg font-bold hover:bg-gray-300 transition-all"
                            >
                                Cancel
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ShortcutBar;
