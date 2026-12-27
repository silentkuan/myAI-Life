// 健康页共用的小组件和文字
import React from 'react';
import { Language } from '../../types';
import type { Status, Tone, RangeStatus } from '../../utils/healthAnalytics';

export const tr = (language: Language, zh: string, en: string) => (language === Language.ZH ? zh : en);
export const lbl = (language: Language, l: { zh: string; en: string }) => (language === Language.ZH ? l.zh : l.en);

export const Card: React.FC<{ title?: React.ReactNode; icon?: React.ReactNode; action?: React.ReactNode; className?: string; children: React.ReactNode }> =
  ({ title, icon, action, className = '', children }) => (
    <div className={`bg-white p-5 md:p-6 rounded-2xl shadow-sm border border-gray-100 ${className}`}>
      {(title || action) && (
        <div className="flex justify-between items-center gap-2 mb-4">
          <h3 className="text-base md:text-lg font-bold text-gray-800 flex items-center gap-2 min-w-0">{icon}<span className="min-w-0">{title}</span></h3>
          {action && <div className="shrink-0 whitespace-nowrap">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );

const STATUS_STYLE: Record<Status, string> = {
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  low: 'bg-amber-50 text-amber-700 border-amber-200',
  high: 'bg-red-50 text-red-700 border-red-200',
  no_target: 'bg-gray-50 text-gray-500 border-gray-200',
  no_data: 'bg-gray-50 text-gray-400 border-gray-200',
};

export const statusLabel = (language: Language, status: Status, kind: 'min' | 'max' | 'range') => {
  switch (status) {
    case 'ok': return tr(language, kind === 'max' ? '未超标' : '达标', kind === 'max' ? 'Within limit' : 'On target');
    case 'low': return tr(language, '不足', 'Too low');
    case 'high': return tr(language, '超标', 'Too high');
    case 'no_data': return tr(language, '没有记录', 'Not logged');
    default: return tr(language, '无目标', 'No target');
  }
};

export const StatusPill: React.FC<{ status: Status; children: React.ReactNode }> = ({ status, children }) => (
  <span className={`inline-flex items-center shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${STATUS_STYLE[status]}`}>{children}</span>
);

export const TONE_TEXT: Record<Tone, string> = {
  good: 'text-emerald-600',
  bad: 'text-red-600',
  neutral: 'text-gray-500',
};

export const TONE_BADGE: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  bad: 'bg-red-50 text-red-700 border-red-200',
  neutral: 'bg-gray-50 text-gray-600 border-gray-200',
};

export const rangeLabel = (language: Language, s: RangeStatus) =>
  s === 'below' ? tr(language, '偏低', 'Low') : s === 'above' ? tr(language, '偏高', 'High') : s === 'within' ? tr(language, '正常', 'Optimal') : '';

export const Delta: React.FC<{ change: number; tone: Tone; unit?: string; decimals?: number }> = ({ change, tone, unit = '', decimals = 1 }) => {
  if (Math.abs(change) < 1e-9) return <span className="text-gray-400 text-xs font-medium">±0{unit}</span>;
  return (
    <span className={`text-xs font-bold whitespace-nowrap ${TONE_TEXT[tone]}`}>
      {change > 0 ? '▲' : '▼'} {Math.abs(change).toFixed(decimals)}{unit}
    </span>
  );
};

// 横向范围条：灰底 = 全尺度，绿色 = 目标 / 参考范围，竖线 = 当前值
export const RangeBar: React.FC<{ value: number | null; min?: number; max?: number; scaleMax?: number; color?: string }> =
  ({ value, min, max, scaleMax, color = '#10b981' }) => {
    const top = scaleMax ?? (Math.max(value ?? 0, max ?? min ?? 0) * 1.3 || 1);
    const pct = (n: number) => `${Math.max(0, Math.min(100, (n / top) * 100))}%`;
    const lo = min ?? 0;
    const hi = max ?? top;
    return (
      <div className="relative h-2.5 bg-gray-100 rounded-full overflow-visible">
        <div className="absolute h-full rounded-full opacity-30" style={{ left: pct(lo), width: `calc(${pct(hi)} - ${pct(lo)})`, background: color }} />
        {value !== null && (
          <div className="absolute -top-1 h-[18px] w-1 rounded-full bg-gray-800 shadow" style={{ left: `calc(${pct(value)} - 2px)` }} />
        )}
      </div>
    );
  };

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; hint: string }> = ({ icon, title, hint }) => (
  <div className="text-center py-10 px-4">
    <div className="w-14 h-14 rounded-full bg-gray-50 text-gray-400 flex items-center justify-center mx-auto mb-3">{icon}</div>
    <div className="font-bold text-gray-700">{title}</div>
    <div className="text-sm text-gray-400 mt-1 max-w-md mx-auto">{hint}</div>
  </div>
);

export const Stat: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode; accent?: string }> = ({ label, value, sub, accent = 'text-gray-800' }) => (
  <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
    <div className="text-[11px] text-gray-500 font-medium">{label}</div>
    <div className={`text-xl font-bold mt-0.5 ${accent}`}>{value}</div>
    {sub && <div className="text-[11px] text-gray-400 mt-0.5">{sub}</div>}
  </div>
);

export const tooltipStyle = { borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', fontSize: 12 };

export const shortDate = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

// recharts 3 的 ReferenceArea 类型没有列出 fill，但会照常传给 SVG
export const AREA_STYLE = { fill: '#10b981', fillOpacity: 0.1 } as any;
