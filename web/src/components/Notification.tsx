import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { Notification as NotificationType } from '../types';

interface NotificationProps {
  notification: NotificationType; // 通知对象，包含类型和消息
  onClose: () => void;            // 关闭按钮的点击事件
}

/** 通知组件：在页面右上角弹出 成功、错误 或 信息 提示 */
const Notification: React.FC<NotificationProps> = ({ notification, onClose }) => {
  const { type, message } = notification;

  // 根据通知类型对应不同的 Tailwind CSS 样式
  const styles = {
    success: 'bg-green-50 border-green-200 text-green-800',
    error: 'bg-red-50 border-red-200 text-red-800',
    info: 'bg-blue-50 border-blue-200 text-blue-800',
  };

  // 根据通知类型对应不同的图标
  const icons = {
    success: <CheckCircle2 className="w-5 h-5 text-green-600" />,
    error: <AlertCircle className="w-5 h-5 text-red-600" />,
    info: <Info className="w-5 h-5 text-blue-600" />,
  };

  return (
    // 使用 fixed 定位到屏幕右上角，z-index 设为最高
    <div className={`fixed top-4 right-4 z-[150] flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg animate-fade-in-down ${styles[type]} max-w-sm`}>
      {/* 渲染图标 */}
      {icons[type]}
      {/* 渲染文字内容 */}
      <p className="text-sm font-medium pr-2">{message}</p>
      {/* 关闭按钮 */}
      <button onClick={onClose} className="p-1 hover:bg-black/5 rounded-full transition-colors">
        <X size={16} />
      </button>
    </div>
  );
};

export default Notification;