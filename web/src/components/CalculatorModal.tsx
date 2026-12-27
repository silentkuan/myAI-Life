import React, { useState, useEffect } from 'react';
import { X, Delete, Check, Calculator, Equal } from 'lucide-react';

// 计算器弹窗的参数接口定义
interface CalculatorModalProps {
  isOpen: boolean;          // 是否显示弹窗
  onClose: () => void;      // 关闭弹窗的回调函数
  onConfirm: (val: string) => void; // 确认结果的回调函数，传入计算结果
  initialValue?: string;    // 初始值（可选）
  title?: string;           // 弹窗标题（可选）
}

/** 
 * 计算器组件：提供基本的四则运算功能
 * 支持连续计算、清除、删除、小数点等功能
 */
const CalculatorModal: React.FC<CalculatorModalProps> = ({ isOpen, onClose, onConfirm, initialValue = '0', title = 'Calculator' }) => {
  const [expression, setExpression] = useState('0'); // 当前输入的表达式（显示在屏幕上）
  const [result, setResult] = useState<string | null>(null); // 计算结果（如果已按下等号）

  // 当弹窗打开时，重置状态并设置初始值
  useEffect(() => {
    if (isOpen) {
      setExpression(initialValue && initialValue !== '' ? initialValue : '0');
      setResult(null);
    }
  }, [isOpen, initialValue]);

  /**
   * 处理按钮按下事件
   * @param val - 按下的按钮值（数字或运算符）
   */
  const handlePress = (val: string) => {
    if (result !== null) {
        // 如果已有计算结果：
        if (['+', '-', '*', '/'].includes(val)) {
            // 按下运算符 → 继续用结果进行计算
            setExpression(result + val);
        } else {
            // 按下数字 → 开始新的计算
            setExpression(val);
        }
        setResult(null); // 清除结果状态
    } else {
        // 正常输入：如果当前是 '0' 且按下的不是运算符/小数点，则替换；否则追加
        setExpression(prev => (prev === '0' && !['.','+','-','*','/'].includes(val)) ? val : prev + val);
    }
  };

  /**
   * 执行计算
   * 使用 Function 构造函数安全地计算数学表达式
   */
  const calculate = () => {
    try {
        // 清理表达式：只保留数字和运算符，防止注入攻击
        const safeExpr = expression.replace(/[^0-9+\-*/.]/g, '');
        
        // 使用 Function 构造函数计算表达式
        // eslint-disable-next-line no-new-func
        const res = new Function('return ' + safeExpr)();
        
        // 检查结果是否有效（不是 Infinity 或 NaN）
        if (!isFinite(res)) throw new Error("Invalid");

        // 四舍五入到 4 位小数，避免浮点数精度问题
        const resStr = String(Math.round(res * 10000) / 10000);
        setResult(resStr);      // 保存结果
        setExpression(resStr);  // 显示结果
    } catch {
        // 计算出错：显示 "Error" 提示
        setExpression('Error');
        setTimeout(() => {
            // 1 秒后自动重置
            setExpression('0');
            setResult(null);
        }, 1000);
    }
  };

  /**
   * 确认并使用计算结果
   * 如果有未完成的计算，先执行计算再返回结果
   */
  const handleConfirm = () => {
      let finalVal = expression;
      
      // 如果表达式包含运算符且还没按等号，先自动计算
      if (['+', '-', '*', '/'].some(op => expression.includes(op)) && result === null) {
          try {
            const safeExpr = expression.replace(/[^0-9+\-*/.]/g, '');
            // eslint-disable-next-line no-new-func
            const res = new Function('return ' + safeExpr)();
            if (isFinite(res)) {
                finalVal = String(Math.round(res * 10000) / 10000);
            }
          } catch {}
      } else if (result !== null) {
          // 如果已有结果，直接使用
          finalVal = result;
      }
      
      // 错误处理：如果是 Error，重置为 0
      if (finalVal === 'Error') finalVal = '0';
      
      // 调用父组件的确认回调，传入最终结果
      onConfirm(finalVal);
      onClose();
  };

  /**
   * 删除最后一个字符（退格键功能）
   */
  const handleBackspace = () => {
      if (expression === 'Error') {
          setExpression('0');
          return;
      }
      // 如果长度大于 1，删除最后一个字符；否则重置为 '0'
      setExpression(prev => prev.length > 1 ? prev.slice(0, -1) : '0');
      setResult(null);
  };

  /**
   * 清除所有内容（C 按钮）
   */
  const handleClear = () => {
      setExpression('0');
      setResult(null);
  };

  // 如果弹窗未打开，不渲染任何内容
  if (!isOpen) return null;

  return (
    // 背景遮罩层
    <div className="fixed inset-0 bg-black/60 z-[150] flex items-center justify-center p-4 animate-fade-in backdrop-blur-sm">
        {/* 计算器主体 */}
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[320px] overflow-hidden transform transition-all animate-fade-in-up">
            
            {/* 标题栏 */}
            <div className="bg-gray-50 p-3 border-b flex justify-between items-center">
                <h3 className="font-bold text-gray-700 flex items-center gap-2">
                    <Calculator size={18} className="text-blue-600"/> {title}
                </h3>
                <button onClick={onClose} className="p-1 hover:bg-gray-200 rounded-full transition-colors">
                    <X size={20} className="text-gray-400"/>
                </button>
            </div>
            
            {/* 显示屏：显示当前表达式 */}
            <div className="bg-gray-100 p-4 text-right border-b border-gray-200">
                <div className="text-3xl font-mono font-bold text-gray-800 break-all min-h-[40px]">
                    {expression}
                </div>
            </div>

            {/* 按键区：4x4 网格布局 */}
            <div className="grid grid-cols-4 gap-1 p-2 bg-gray-200 select-none">
                {/* 第一行：清除(C)、退格、除号 */}
                <button onClick={handleClear} className="col-span-2 p-3 bg-red-100 text-red-600 font-bold rounded hover:bg-red-200 transition-colors active:scale-95">C</button>
                <button onClick={handleBackspace} className="p-3 bg-gray-300 text-gray-700 font-bold rounded hover:bg-gray-400 flex items-center justify-center transition-colors active:scale-95">
                    <Delete size={20}/>
                </button>
                <button onClick={() => handlePress('/')} className="p-3 bg-blue-100 text-blue-600 font-bold rounded hover:bg-blue-200 transition-colors active:scale-95">÷</button>

                {/* 第二行：7、8、9、乘号 */}
                {['7','8','9'].map(n => <button key={n} onClick={() => handlePress(n)} className="p-3 bg-white font-bold rounded hover:bg-gray-50 text-lg shadow-sm transition-colors active:scale-95">{n}</button>)}
                <button onClick={() => handlePress('*')} className="p-3 bg-blue-100 text-blue-600 font-bold rounded hover:bg-blue-200 transition-colors active:scale-95">×</button>

                {/* 第三行：4、5、6、减号 */}
                {['4','5','6'].map(n => <button key={n} onClick={() => handlePress(n)} className="p-3 bg-white font-bold rounded hover:bg-gray-50 text-lg shadow-sm transition-colors active:scale-95">{n}</button>)}
                <button onClick={() => handlePress('-')} className="p-3 bg-blue-100 text-blue-600 font-bold rounded hover:bg-blue-200 transition-colors active:scale-95">-</button>

                {/* 第四行：1、2、3、加号 */}
                {['1','2','3'].map(n => <button key={n} onClick={() => handlePress(n)} className="p-3 bg-white font-bold rounded hover:bg-gray-50 text-lg shadow-sm transition-colors active:scale-95">{n}</button>)}
                <button onClick={() => handlePress('+')} className="p-3 bg-blue-100 text-blue-600 font-bold rounded hover:bg-blue-200 transition-colors active:scale-95">+</button>

                {/* 第五行：0、小数点、等号 */}
                <button onClick={() => handlePress('0')} className="col-span-2 p-3 bg-white font-bold rounded hover:bg-gray-50 text-lg shadow-sm transition-colors active:scale-95">0</button>
                <button onClick={() => handlePress('.')} className="p-3 bg-white font-bold rounded hover:bg-gray-50 text-lg shadow-sm transition-colors active:scale-95">.</button>
                <button onClick={calculate} className="p-3 bg-blue-600 text-white font-bold rounded hover:bg-blue-700 shadow-sm transition-colors active:scale-95 flex items-center justify-center">
                    <Equal size={20}/>
                </button>
            </div>
            
            {/* 底部：使用结果按钮 */}
            <div className="p-2 bg-gray-200">
                <button onClick={handleConfirm} className="w-full bg-green-600 text-white font-bold py-3 rounded-lg hover:bg-green-700 flex items-center justify-center gap-2 shadow-md transition-all hover:shadow-lg active:scale-95">
                    <Check size={20}/> Use Result
                </button>
            </div>
        </div>
    </div>
  );
};

export default CalculatorModal;