import React from 'react';
import { X, TrendingUp, TrendingDown, Minus } from 'lucide-react';

/** 
 * 单条明细项的接口定义
 */
export interface DrillDownItem {
  id: string;      // 唯一标识符
  label: string;   // 主标题（如：购买午餐）
  subLabel?: string; // 副标题（如：餐饮分类）
  date?: string;    // 日期字符串
  amount: number;  // 数值/金额
  currency: string; // 显示单位（如：MYR, kcal）
  secondaryAmount?: number; // 第二数值（如：投入成本）
  secondaryLabel?: string;  // 第二數值的標籤
  secondaryOriginalAmount?: number; // 第二數值的原始金額
  secondaryOriginalCurrency?: string; // 第二數值的原始幣種
  originalAmount?: number; // 原始数值（可选，跨币种显示）
  originalCurrency?: string; // 原始币种（可选，跨币种显示）
  type: 'positive' | 'negative' | 'neutral'; // 类型：正向、负向或中立
}

/**
 * 弹窗组件的 Props 接口定义
 */
interface DrillDownModalProps {
  isOpen: boolean;      // 弹窗是否开启
  onClose: () => void;  // 关闭弹窗的回调
  title: string;        // 弹窗标题
  items: DrillDownItem[]; // 要显示的明细项数组
  total: number;        // 总计数值
  unit?: string;        // 全局单位（默认为空字符串）
  /** 自定义数值格式化函数（可选） */
  valueFormatter?: (value: number, unit?: string) => React.ReactNode;
  /** 点击具体项的回调（可选） */
  onItemClick?: (item: DrillDownItem) => void;
}

/**
 * DrillDownModal 组件：用于展示从汇总数据中“钻取”出来的详细列表
 */
const DrillDownModal: React.FC<DrillDownModalProps> = ({ 
  isOpen, onClose, title, items, total, unit = '', valueFormatter, onItemClick 
}) => {
  // 如果弹窗状态为关闭，则不渲染任何内容
  if (!isOpen) return null;

  // 默认的数值格式化逻辑（如果没有提供自定义格式化函数）
  // 效果：单位 + 千分位数字（保留两位小数）
  const format = valueFormatter || ((val, u) => `${u} ${val.toLocaleString(undefined, {minimumFractionDigits: 2})}`);

  return (
    // 背景遮罩：半透明黑色
    <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 animate-fade-in backdrop-blur-sm">
        
        {/* 弹窗主体容器 */}
        <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            
            {/* 顶部标题栏：包含标题、总计和关闭按钮 */}
            <div className="p-5 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                <div>
                    <h3 className="text-lg font-bold text-gray-800">{title}</h3>
                    <p className="text-sm text-gray-500 font-medium">
                        Total: <span className={total >= 0 ? 'text-green-600' : 'text-red-600'}>
                            {format(total, unit)}
                        </span>
                    </p>
                </div>
                <button onClick={onClose} className="p-2 hover:bg-gray-200 rounded-full transition-colors">
                    <X size={20} className="text-gray-500"/>
                </button>
            </div>
            
            {/* 列表内容区：可竖向滚动 */}
            <div className="overflow-y-auto p-4 space-y-2 flex-1">
                {items.length === 0 ? (
                    // 空状态显示
                    <div className="text-center text-gray-400 py-8">No records found.</div>
                ) : (
                    // 循环渲染每一项明细
                    items.map((item) => (
                        <div 
                            key={item.id} 
                            onClick={() => onItemClick && onItemClick(item)}
                            className={`flex justify-between items-center p-3 border border-gray-50 rounded-xl transition-colors ${
                                onItemClick ? 'cursor-pointer hover:bg-blue-50 active:bg-blue-100' : 'hover:bg-gray-50'
                            }`}
                        >
                            {/* 左侧：图标 + 文字信息 */}
                            <div className="flex items-center gap-3">
                                {/* 根据 type 显示不同的图标背景颜色和图标 */}
                                <div className={`p-2 rounded-full ${
                                    item.type === 'positive' ? 'bg-green-100 text-green-600' : 
                                    item.type === 'negative' ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-600'
                                }`}>
                                    {item.type === 'positive' ? <TrendingUp size={16}/> : 
                                     item.type === 'negative' ? <TrendingDown size={16}/> : <Minus size={16}/>}
                                </div>
                                <div>
                                    <div className="font-bold text-sm text-gray-800">{item.label}</div>
                                    <div className="text-xs text-gray-400 flex gap-2">
                                        {item.date && <span>{item.date}</span>}
                                        {item.subLabel && <span>• {item.subLabel}</span>}
                                    </div>
                                </div>
                            </div>
                            
                            {/* 右侧：数值金额 */}
                            <div className="text-right">
                                <div className={`font-bold text-sm ${item.amount >= 0 ? 'text-gray-800' : 'text-red-500'}`}>
                                    {format(item.amount, item.currency)}
                                </div>
                                {item.originalCurrency && item.originalCurrency !== item.currency && item.originalAmount !== undefined && (
                                    <div className="text-[10px] text-gray-400 font-medium">
                                        ≈ {item.originalCurrency} {item.originalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </div>
                                )}
                                {item.secondaryAmount !== undefined && (
                                    <div className="text-[10px] text-gray-400 font-medium mt-0.5 leading-none">
                                        {item.secondaryLabel || 'Cost'}: {item.currency} {item.secondaryAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        {item.secondaryOriginalCurrency && item.secondaryOriginalCurrency !== item.currency && item.secondaryOriginalAmount !== undefined && (
                                            <span className="ml-1 opacity-80">
                                                (≈ {item.secondaryOriginalCurrency} {item.secondaryOriginalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })})
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    </div>
  );
};

export default DrillDownModal;