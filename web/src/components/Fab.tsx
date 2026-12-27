
import React from 'react';
import { Plus } from 'lucide-react';

/**
 * FAB (Floating Action Button) 悬浮动作按钮的参数接口
 * onClick: 点击按钮时触发的回调函数
 * ariaLabel: 为辅助设备提供的按钮描述标签
 */
interface FabProps {
  onClick: () => void;
  ariaLabel: string;
}

/**
 * Fab 组件：桌面端固定在屏幕右下角的圆形加号按钮（手机上由底部导航的「+」代替）
 */
const Fab: React.FC<FabProps> = ({ onClick, ariaLabel }) => {
  return (
    <button
      onClick={onClick}
      aria-label={ariaLabel}
      // 样式说明：
      // fixed: 固定在一处；bottom/right: 确定位置；z-40: 浮在上方
      // bg-blue-600: 蓝色背景；w-14 h-14 rounded-full: 正圆形按钮
      // shadow: 阴影效果；transition: 点击或悬停时的缩放动画
      className="hidden md:flex fixed bottom-8 right-8 z-40 bg-blue-600 hover:bg-blue-700 text-white w-14 h-14 rounded-full items-center justify-center shadow-lg hover:shadow-xl transform transition-all hover:scale-105 active:scale-95 animate-fade-in-up"
    >
      {/* 居中显示的加号图标 */}
      <Plus size={28} strokeWidth={2.5} />
    </button>
  );
};

export default Fab;
    