// 训练子页共用的标签和底部弹出面板（手机上从底部滑出，桌面置中）
import React from 'react';
import { X } from 'lucide-react';
import { Language } from '../../../types';
import type { WorkoutSource } from '../../../healthTypes';
import { tr } from '../healthUi';

export const MUSCLE_LABELS: Record<string, { zh: string; en: string }> = {
  chest: { zh: '胸', en: 'Chest' }, back: { zh: '背', en: 'Back' }, shoulders: { zh: '肩', en: 'Shoulders' },
  arms: { zh: '手臂', en: 'Arms' }, legs: { zh: '腿', en: 'Legs' }, glutes: { zh: '臀', en: 'Glutes' },
  core: { zh: '核心', en: 'Core' }, full_body: { zh: '全身', en: 'Full body' }, cardio: { zh: '有氧', en: 'Cardio' },
};

const SOURCE_STYLE: Record<WorkoutSource, { zh: string; en: string; cls: string }> = {
  'coach-log': { zh: '教练记录', en: 'Coach', cls: 'bg-indigo-50 text-indigo-700 border-indigo-100' },
  'apple-watch-screenshot': { zh: 'Watch', en: 'Watch', cls: 'bg-gray-900 text-white border-gray-900' },
  manual: { zh: '手动', en: 'Manual', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
};

export const SourceBadge: React.FC<{ source: WorkoutSource; language: Language }> = ({ source, language }) => {
  const s = SOURCE_STYLE[source] ?? SOURCE_STYLE.manual;
  return <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${s.cls}`}>{tr(language, s.zh, s.en)}</span>;
};

export const Sheet: React.FC<{ title: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }> =
  ({ title, onClose, children, footer }) => (
    <div className="fixed inset-0 bg-black/60 z-[80] flex items-end sm:items-center justify-center sm:p-4 backdrop-blur-sm" style={{ margin: 0 }} onClick={onClose}>
      <div className="bg-white w-full max-w-2xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-gray-100">
          <div className="font-bold text-gray-800 min-w-0">{title}</div>
          <button onClick={onClose} className="p-2 -m-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full shrink-0" aria-label="Close"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto p-4 space-y-4">{children}</div>
        {footer && <div className="p-4 border-t border-gray-100">{footer}</div>}
      </div>
    </div>
  );

/** 子页内的分段切换 */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-1 bg-gray-100 p-1 rounded-xl" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(o => (
        <button key={o.id} onClick={() => onChange(o.id)}
          className={`px-1 py-1.5 rounded-lg text-xs sm:text-sm font-bold truncate transition-all ${value === o.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
