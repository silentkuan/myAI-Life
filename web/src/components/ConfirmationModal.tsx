import React from 'react';
import { AlertTriangle, HelpCircle, Loader2 } from 'lucide-react';
import { TRANSLATIONS } from '../constants';
import { useAppContext } from '../AppContext';

// 定义确认模态框的属性接口
interface ConfirmationModalProps {
    isOpen: boolean;        // 是否打开
    title: string;         // 标题内容
    message: string;       // 详细消息
    onConfirm: () => void; // 确定按钮回调
    onCancel: () => void;  // 取消按钮回调
    isDestructive?: boolean; // 是否是破坏性操作（如删除），如果是，按钮会显示红色
    confirmLabel?: string;   // 确定按钮的文字
    cancelLabel?: string;    // 取消按钮的文字
    isLoading?: boolean;     // 是否正在加载中（禁用点击并显示加载图）
}

/** 通用的确认对话框组件 */
const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
    isOpen,
    title,
    message,
    onConfirm,
    onCancel,
    isDestructive = false,
    confirmLabel,
    cancelLabel,
    isLoading = false
}) => {
    const { language } = useAppContext();
    const t = TRANSLATIONS[language];

    // 如果没有打开，直接不渲染
    if (!isOpen) return null;

    return (
        // 半透明背景覆盖全屏
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 animate-fade-in backdrop-blur-sm">
            {/* 对话框主体 */}
            <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6 transform transition-all scale-100 animate-fade-in-up">
                <div className="flex items-center gap-3 mb-4">
                    {/* 图标：红色表示警告，蓝色表示普通确认 */}
                    <div className={`p-3 rounded-full ${isDestructive ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'}`}>
                        {isDestructive ? <AlertTriangle size={24} /> : <HelpCircle size={24} />}
                    </div>
                    <h3 className="text-lg font-bold text-gray-800">{title || t.confirm_title}</h3>
                </div>

                <p className="text-gray-600 mb-8 leading-relaxed">{message || '...'}</p>

                {/* 按钮区域 */}
                <div className="flex gap-3">
                    {/* 取消按钮 */}
                    <button
                        onClick={onCancel}
                        disabled={isLoading}
                        className="flex-1 py-3 text-gray-700 bg-gray-100 rounded-xl hover:bg-gray-200 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {cancelLabel || t.cancel}
                    </button>
                    {/* 确定按钮 */}
                    <button
                        onClick={onConfirm}
                        disabled={isLoading}
                        className={`flex-1 py-3 text-white rounded-xl font-bold shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-2 ${isDestructive
                                ? 'bg-red-600 hover:bg-red-700 shadow-red-200'
                                : 'bg-blue-600 hover:bg-blue-700 shadow-blue-200'
                            } disabled:opacity-70 disabled:cursor-not-allowed`}
                    >
                        {isLoading && <Loader2 size={18} className="animate-spin" />}
                        {confirmLabel || t.confirm}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ConfirmationModal;