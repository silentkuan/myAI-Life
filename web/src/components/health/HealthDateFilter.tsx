import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RefreshCcw, History } from 'lucide-react';
import { Language } from '../../types';
import { localToday, addDays } from '../../utils/healthAnalytics';
import { tr } from './healthUi';

export interface DateRange {
  start: string;
  end: string;
}

const STORAGE_KEY = 'healthDateRange';

export const defaultRange = (): DateRange => ({ start: addDays(localToday(), -29), end: localToday() });

export const loadRange = (): DateRange => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.start && saved?.end) return saved;
  } catch { /* 读不到就用默认 */ }
  return defaultRange();
};

export const saveRange = (r: DateRange) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(r)); } catch { /* 隐私模式下可能写不进去 */ }
};

const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const monthRange = (y: number, m: number): DateRange => ({ start: ymd(new Date(y, m, 1)), end: ymd(new Date(y, m + 1, 0)) });

const btn = 'px-2.5 py-1.5 bg-white border border-gray-200 text-[10px] font-black uppercase text-gray-600 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-100 rounded-lg transition-all shadow-sm whitespace-nowrap';
const btnActive = 'px-2.5 py-1.5 bg-blue-600 border border-blue-600 text-[10px] font-black uppercase text-white rounded-lg shadow-sm whitespace-nowrap';

/** 健康页日期筛选 —— 和 Dashboard / 收支页同样的操作方式 */
const HealthDateFilter: React.FC<{ range: DateRange; onChange: (r: DateRange) => void; language: Language; earliest?: string }> = ({ range, onChange, language, earliest }) => {
  const [jumpValue, setJumpValue] = useState('1');
  const [jumpUnit, setJumpUnit] = useState<'month' | 'year'>('month');
  const today = localToday();

  // 和 Dashboard 一样：以开始日期所在的月 / 年为基准，整月整年地往前往后
  const adjust = (unit: 'month' | 'year', delta: number) => {
    const ref = new Date(`${range.start}T00:00:00`);
    if (unit === 'month') onChange(monthRange(ref.getFullYear(), ref.getMonth() + delta));
    else onChange({ start: ymd(new Date(ref.getFullYear() + delta, 0, 1)), end: ymd(new Date(ref.getFullYear() + delta, 11, 31)) });
  };

  // 整段往前 / 往后移一天，长度不变；选「今天」时就是看前一天 / 后一天
  const shiftDay = (delta: number) => onChange({ start: addDays(range.start, delta), end: addDays(range.end, delta) });

  const now = new Date();
  const presets: { id: string; label: string; range: DateRange }[] = [
    { id: 'today', label: tr(language, '今天', 'Today'), range: { start: today, end: today } },
    { id: '7d', label: tr(language, '7 天', '7D'), range: { start: addDays(today, -6), end: today } },
    { id: '30d', label: tr(language, '30 天', '30D'), range: { start: addDays(today, -29), end: today } },
    { id: 'month', label: tr(language, '本月', 'Month'), range: monthRange(now.getFullYear(), now.getMonth()) },
    { id: '90d', label: tr(language, '3 个月', '3M'), range: { start: addDays(today, -89), end: today } },
    { id: 'year', label: tr(language, '今年', 'Year'), range: { start: `${now.getFullYear()}-01-01`, end: `${now.getFullYear()}-12-31` } },
    { id: 'all', label: tr(language, '全部', 'All'), range: { start: earliest && earliest < today ? earliest : addDays(today, -365), end: today } },
  ];

  const jumpBack = () => {
    const val = parseInt(jumpValue);
    if (isNaN(val)) return;
    if (jumpUnit === 'month') onChange(monthRange(now.getFullYear(), now.getMonth() - val));
    else onChange({ start: `${now.getFullYear() - val}-01-01`, end: `${now.getFullYear() - val}-12-31` });
  };

  return (
    <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-2">
      <div className="flex items-center justify-between md:justify-start gap-2 w-full md:w-auto">
        <div className="flex flex-1 md:flex-none items-center justify-center gap-1 bg-white border border-gray-200 p-1 rounded-xl shadow-sm">
          <div className="flex border-r border-gray-100 pr-1 mr-1 flex-shrink-0">
            <button onClick={() => adjust('year', -1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg" title={tr(language, '上一年', 'Previous year')}><ChevronsLeft size={16} /></button>
            <button onClick={() => adjust('month', -1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg" title={tr(language, '上个月', 'Previous month')}><ChevronLeft size={16} /></button>
          </div>
          <div className="flex items-center gap-1 min-w-0">
            <input type="date" value={range.start} max={range.end} onChange={e => e.target.value && onChange({ ...range, start: e.target.value })} className="text-[10px] md:text-xs font-bold text-gray-700 outline-none bg-transparent w-[5.6rem] md:w-28" />
            <span className="text-gray-300">-</span>
            <input type="date" value={range.end} min={range.start} onChange={e => e.target.value && onChange({ ...range, end: e.target.value })} className="text-[10px] md:text-xs font-bold text-gray-700 outline-none bg-transparent w-[5.6rem] md:w-28" />
          </div>
          <div className="flex border-l border-gray-100 pl-1 ml-1 flex-shrink-0">
            <button onClick={() => adjust('month', 1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg" title={tr(language, '下个月', 'Next month')}><ChevronRight size={16} /></button>
            <button onClick={() => adjust('year', 1)} className="p-1 hover:bg-gray-100 text-gray-400 hover:text-blue-600 rounded-lg" title={tr(language, '下一年', 'Next year')}><ChevronsRight size={16} /></button>
          </div>
        </div>
        <button onClick={() => onChange(defaultRange())} className="p-2 bg-white border border-gray-200 text-gray-400 hover:text-blue-600 hover:border-blue-200 rounded-xl shadow-sm flex-shrink-0" title={tr(language, '重置为最近 30 天', 'Reset to last 30 days')}>
          <RefreshCcw size={16} />
        </button>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 no-scrollbar w-full md:w-auto">
        <div className="flex items-center bg-white border border-gray-200 rounded-xl shadow-sm flex-shrink-0">
          <button onClick={() => shiftDay(-1)} className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-gray-100 rounded-l-xl" title={tr(language, '往前一天', 'Back one day')}><ChevronLeft size={16} /></button>
          <span className="text-[10px] font-black uppercase text-gray-600 px-0.5 whitespace-nowrap">{tr(language, '1 天', '1 day')}</span>
          <button onClick={() => shiftDay(1)} className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-gray-100 rounded-r-xl" title={tr(language, '往后一天', 'Forward one day')}><ChevronRight size={16} /></button>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {presets.map(p => (
            <button key={p.id} onClick={() => onChange(p.range)}
              className={p.range.start === range.start && p.range.end === range.end ? btnActive : btn}>{p.label}</button>
          ))}
        </div>
        <div className="flex items-center gap-2 bg-gray-50/50 px-2 py-1.5 rounded-xl border border-dashed border-gray-300 flex-shrink-0">
          <History size={14} className="text-gray-400" />
          <input type="number" value={jumpValue} onChange={e => setJumpValue(e.target.value)} className="w-6 bg-transparent text-center font-bold text-gray-700 outline-none text-xs" min="1" />
          <select value={jumpUnit} onChange={e => setJumpUnit(e.target.value as 'month' | 'year')} className="bg-transparent text-[10px] font-bold text-gray-500 outline-none cursor-pointer">
            <option value="month">mo</option>
            <option value="year">yr</option>
          </select>
          <button onClick={jumpBack} className="bg-gray-800 text-white px-2 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-black active:scale-95">Go</button>
        </div>
      </div>
    </div>
  );
};

export default HealthDateFilter;

/** 多选标签筛选（运动类型、餐别、验血类别等），没选任何一项 = 全部 */
export const ChipFilter: React.FC<{
  options: { id: string; label: string; color?: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  language: Language;
}> = ({ options, selected, onChange, language }) => (
  <div className="flex flex-wrap gap-1.5 items-center">
    <button onClick={() => onChange([])}
      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all ${selected.length === 0 ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'}`}>
      {tr(language, '全部', 'All')}
    </button>
    {options.map(o => {
      const on = selected.includes(o.id);
      return (
        <button key={o.id} onClick={() => onChange(on ? selected.filter(x => x !== o.id) : [...selected, o.id])}
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all flex items-center gap-1 ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'}`}>
          {o.color && <span className="w-2 h-2 rounded-full" style={{ background: o.color }} />}
          {o.label}
        </button>
      );
    })}
  </div>
);
