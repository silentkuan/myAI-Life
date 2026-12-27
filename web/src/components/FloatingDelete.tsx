import React from 'react';
import { Trash2, X } from 'lucide-react';

/**
 * FloatingDeleteProps 接口定义
 * @property {number} count - 当前选中的项目数量
 * @property {() => void} onClick - 点击删除按钮时触发的回调函数
 * @property {() => void} onClear - 点击取消按钮时触发的回调函数
 */
interface FloatingDeleteProps {
  count: number; // 当前选中的项目数量
  onClick: () => void; // 删除按钮的点击事件回调
  onClear: () => void; // 取消按钮的点击事件回调
}

/**
 * FloatingDelete 组件
 * 一个固定在页面右下角的浮动操作按钮组，包含：
 * 1. 取消按钮（清除当前选择）
 * 2. 删除按钮（删除选中的项目）
 */
const FloatingDelete: React.FC<FloatingDeleteProps> = ({ count, onClick, onClear }) => {
  return (
    <div 
      className="fixed bottom-24 right-4 md:bottom-10 md:right-10 z-[120] flex flex-col items-end gap-3 animate-fade-in-up"
    >
      {/* 取消按钮 */}
      <button 
        onClick={onClear}
        className="bg-white text-gray-500 p-3 rounded-full shadow-lg border border-gray-100 hover:bg-gray-50 transition-colors"
        title="Cancel Selection"
      >
        <X size={20}/>
      </button>

      {/* 删除按钮 */}
      <button
        onClick={onClick}
        className="bg-red-600 hover:bg-red-700 text-white px-5 py-4 rounded-full shadow-xl hover:shadow-2xl hover:scale-105 active:scale-95 transition-all flex items-center gap-2 font-bold"
      >
        <Trash2 size={24} />
        {/* 根据屏幕尺寸显示不同的文本 */}
        <span className="hidden md:inline">Delete ({count})</span>
        <span className="md:hidden">({count})</span>
      </button>
    </div>
  );
};

export default FloatingDelete;