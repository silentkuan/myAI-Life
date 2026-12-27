import React, { useState } from 'react';
import { X, Plus, Trash2, Tag } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, TRANSLATIONS } from '../constants';
import { TransactionType } from '../types';

interface CategoryManagerProps {
    isOpen: boolean;
    onClose: () => void;
}

const CategoryManager: React.FC<CategoryManagerProps> = ({ isOpen, onClose }) => {
    const {
        customExpenseCategories,
        customIncomeCategories,
        addCustomExpenseCategory,
        addCustomIncomeCategory,
        deleteCustomExpenseCategory,
        deleteCustomIncomeCategory,
        categoryStyles,
        language
    } = useAppContext();

    const t = TRANSLATIONS[language];
    const [activeTab, setActiveTab] = useState<TransactionType>(TransactionType.EXPENSE);
    const [newCategory, setNewCategory] = useState('');

    if (!isOpen) return null;

    const handleAdd = () => {
        if (!newCategory.trim()) return;
        if (activeTab === TransactionType.EXPENSE) {
            addCustomExpenseCategory(newCategory.trim());
        } else {
            addCustomIncomeCategory(newCategory.trim());
        }
        setNewCategory('');
    };

    const handleDelete = (category: string) => {
        if (activeTab === TransactionType.EXPENSE) {
            deleteCustomExpenseCategory(category);
        } else {
            deleteCustomIncomeCategory(category);
        }
    };

    const isExpense = activeTab === TransactionType.EXPENSE;
    const defaultCategories = isExpense ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
    const customCategories = isExpense ? customExpenseCategories : customIncomeCategories;
    const styles = categoryStyles[activeTab] || {};

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[110] p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-gray-100">
                    <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
                        <Tag className="text-blue-600" size={24} />
                        Manage Categories
                    </h2>
                    <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg transition-colors">
                        <X size={24} className="text-gray-400" />
                    </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6">
                    {/* Tabs */}
                    <div className="flex gap-2 mb-6">
                        <button
                            onClick={() => setActiveTab(TransactionType.EXPENSE)}
                            className={`flex-1 px-4 py-2.5 rounded-lg font-bold transition-all ${isExpense
                                    ? 'bg-red-600 text-white shadow-md'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                }`}
                        >
                            💸 {t.expense}
                        </button>
                        <button
                            onClick={() => setActiveTab(TransactionType.INCOME)}
                            className={`flex-1 px-4 py-2.5 rounded-lg font-bold transition-all ${!isExpense
                                    ? 'bg-green-600 text-white shadow-md'
                                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                }`}
                        >
                            💰 {t.income}
                        </button>
                    </div>

                    {/* Add New Category */}
                    <div className="mb-6">
                        <label className="block text-sm font-bold text-gray-700 mb-2">Add New Category</label>
                        <div className="flex gap-2">
                            <input
                                type="text"
                                value={newCategory}
                                onChange={(e) => setNewCategory(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
                                placeholder={`Enter ${isExpense ? 'expense' : 'income'} category name...`}
                                className="flex-1 min-w-0 px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                            <button
                                onClick={handleAdd}
                                disabled={!newCategory.trim()}
                                className="shrink-0 px-4 sm:px-6 py-2.5 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-2"
                            >
                                <Plus size={18} /> Add
                            </button>
                        </div>
                    </div>

                    {/* Default Categories */}
                    <div className="mb-6">
                        <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide mb-3">Default Categories</h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {defaultCategories.map((cat) => (
                                <div
                                    key={cat}
                                    className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm font-medium text-gray-700"
                                >
                                    {cat}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Custom Categories */}
                    {customCategories.length > 0 && (
                        <div>
                            <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide mb-3">Custom Categories</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {customCategories.map((cat) => (
                                    <div
                                        key={cat}
                                        className="flex items-center justify-between px-4 py-2 bg-blue-50 border border-blue-200 rounded-lg"
                                    >
                                        <span className="flex items-center gap-2 text-sm font-medium text-blue-900">
                                            {styles[cat]?.color && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: styles[cat]?.color }} />}
                                            {styles[cat]?.icon && <span aria-hidden>{styles[cat]?.icon}</span>}
                                            {cat}
                                        </span>
                                        <button
                                            onClick={() => handleDelete(cat)}
                                            className="p-1 hover:bg-red-100 rounded transition-colors"
                                        >
                                            <Trash2 size={16} className="text-red-600" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {customCategories.length === 0 && (
                        <div className="text-center py-8 text-gray-400">
                            <Tag size={48} className="mx-auto mb-2 opacity-50" />
                            <p className="text-sm">No custom categories yet. Add one above!</p>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="p-6 border-t border-gray-100 bg-gray-50">
                    <button
                        onClick={onClose}
                        className="w-full px-6 py-3 bg-gray-800 text-white rounded-lg font-bold hover:bg-black transition-all"
                    >
                        Done
                    </button>
                </div>
            </div>
        </div>
    );
};

export default CategoryManager;
