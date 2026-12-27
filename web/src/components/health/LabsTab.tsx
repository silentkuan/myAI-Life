import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine } from 'recharts';
import { FlaskConical, ChevronDown, ChevronUp, Info } from 'lucide-react';
import { Language } from '../../types';
import type { LabReport, HealthProfile } from '../../healthTypes';
import { labSeries, LabSeries, LAB_CATEGORIES, LAB_CATEGORY_ORDER, changeTone, formatNum } from '../../utils/healthAnalytics';
import { Card, tr, lbl, Delta, EmptyState, RangeBar, tooltipStyle, shortDate, AREA_STYLE } from './healthUi';
import { ChipFilter } from './HealthDateFilter';

// 数值往哪个方向是好的
const LOWER_IS_BETTER = new Set(['TC', 'LDL', 'TG', 'NON_HDL', 'TC_HDL_RATIO', 'FBG', 'HBA1C', 'ALT', 'AST', 'GGT', 'URIC', 'CRP', 'SBP', 'DBP']);
const HIGHER_IS_BETTER = new Set(['HDL', 'EGFR', 'VITD']);
const better = (code: string) => (LOWER_IS_BETTER.has(code) ? 'down' : HIGHER_IS_BETTER.has(code) ? 'up' : 'none') as 'up' | 'down' | 'none';

const LIPID_ORDER = ['TC', 'LDL', 'HDL', 'TG', 'NON_HDL', 'TC_HDL_RATIO'];

const FLAG_STYLE: Record<string, string> = {
  high: 'bg-red-50 text-red-700 border-red-200',
  low: 'bg-amber-50 text-amber-700 border-amber-200',
  borderline: 'bg-amber-50 text-amber-700 border-amber-200',
  normal: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const flagLabel = (language: Language, flag?: string) =>
  flag === 'high' ? tr(language, '偏高', 'High') : flag === 'low' ? tr(language, '偏低', 'Low')
    : flag === 'borderline' ? tr(language, '临界', 'Borderline') : flag === 'normal' ? tr(language, '正常', 'Normal') : '';

// The report's own wording wins (e.g. "<5.2", ">=1.0"); otherwise built from the numbers
const refText = (s: LabSeries) => s.refText ? s.refText :
  s.refLow !== undefined && s.refHigh !== undefined ? `${s.refLow}–${s.refHigh}`
    : s.refHigh !== undefined ? `< ${s.refHigh}` : s.refLow !== undefined ? `> ${s.refLow}` : '';

const SeriesRow: React.FC<{ s: LabSeries; language: Language; target?: number }> = ({ s, language, target }) => {
  const [open, setOpen] = useState(false);
  const latest = s.points[s.points.length - 1];
  // Text-only results (Non-Reactive, Negative) have no number: no range bar, delta or chart
  const numeric = s.points.filter((p): p is typeof p & { value: number } => typeof p.value === 'number');
  const latestValue = latest.value;
  const prevPoint = s.points[s.points.length - 2];
  const prevValue = prevPoint?.value;
  const scaleMax = Math.max(latestValue ?? 0, s.refHigh ?? 0, target ?? 0) * 1.3 || 1;
  const decimals = (latestValue ?? 0) < 10 ? 2 : 1;
  const canChart = numeric.length > 1;
  return (
    <div className="py-3">
      <button onClick={() => setOpen(o => !o)} className="w-full text-left grid grid-cols-12 gap-x-3 gap-y-1.5 items-center">
        <div className="col-span-7 sm:col-span-4">
          <div className="text-sm font-bold text-gray-700">{s.name}</div>
          <div className="text-[11px] text-gray-400">{s.code}{refText(s) ? ` · ${tr(language, '参考', 'Ref')} ${refText(s)}` : ''}</div>
        </div>
        <div className="col-span-5 sm:col-span-2 text-right sm:text-left">
          {latestValue !== undefined ? (
            <>
              <span className="text-base font-bold text-gray-800">{formatNum(latestValue, decimals)}</span>
              <span className="text-xs text-gray-400 ml-1">{s.unit}</span>
              {latest.resultText && <div className="text-xs font-bold text-gray-700">{latest.resultText}</div>}
            </>
          ) : (
            <span className="text-sm font-bold text-gray-800">{latest.resultText}</span>
          )}
          {latest.altValue !== undefined && <div className="text-[11px] text-gray-400">{formatNum(latest.altValue, 1)} {latest.altUnit}</div>}
        </div>
        <div className="col-span-12 sm:col-span-3">
          {latestValue !== undefined && <RangeBar value={latestValue} min={s.refLow} max={s.refHigh} scaleMax={scaleMax} />}
        </div>
        <div className="col-span-12 sm:col-span-3 flex items-center justify-start sm:justify-end gap-2">
          {latestValue !== undefined && prevValue !== undefined && <Delta change={latestValue - prevValue} tone={changeTone(latestValue - prevValue, better(s.code))} decimals={decimals} />}
          {latest.flag && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${FLAG_STYLE[latest.flag] ?? FLAG_STYLE.normal}`}>{flagLabel(language, latest.flag)}</span>}
          {canChart && (open ? <ChevronUp size={14} className="text-gray-400" /> : <ChevronDown size={14} className="text-gray-400" />)}
        </div>
      </button>
      {open && canChart && (
        <div className="h-40 mt-3">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={numeric} margin={{ top: 5, right: 16, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} domain={['auto', 'auto']} />
              {(s.refLow !== undefined || s.refHigh !== undefined) && <ReferenceArea y1={s.refLow ?? 0} y2={s.refHigh ?? scaleMax} {...AREA_STYLE} />}
              {target !== undefined && <ReferenceLine y={target} stroke="#6366f1" strokeDasharray="6 4" />}
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v} ${s.unit}`, s.name]} />
              <Line isAnimationActive={false} type="monotone" dataKey="value" stroke="#2563eb" strokeWidth={2} dot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

const LabsTab: React.FC<{ labs: LabReport[]; profile: HealthProfile; language: Language; range: { start: string; end: string } }> = ({ labs: all, profile, language, range }) => {
  const [categories, setCategories] = useState<string[]>([]);
  const labs = useMemo(() => all.filter(r => r.date >= range.start && r.date <= range.end).sort((a, b) => b.date.localeCompare(a.date)), [all, range]);
  const allSeries = useMemo(() => labSeries(labs), [labs]);
  const series = useMemo(() => allSeries.filter(s => !categories.length || categories.includes(s.category || 'other')), [allSeries, categories]);
  const categoriesPresent = useMemo(() => LAB_CATEGORY_ORDER.filter(c => allSeries.some(s => (s.category || 'other') === c)), [allSeries]);

  if (all.length && !labs.length) {
    const latestDate = [...all].sort((a, b) => b.date.localeCompare(a.date))[0].date;
    return (
      <Card>
        <EmptyState icon={<FlaskConical size={28} />} title={tr(language, '这段时间没有验血报告', 'No lab reports in this period')}
          hint={tr(language, `最近一份是 ${latestDate}。验血通常几个月一次，可以点「全部」或把日期范围拉长。`, `Latest report was on ${latestDate}. Tests are usually months apart — choose "All" or widen the range.`)} />
      </Card>
    );
  }

  if (!labs.length) {
    return (
      <Card>
        <EmptyState icon={<FlaskConical size={28} />} title={tr(language, '还没有验血报告', 'No lab reports yet')}
          hint={tr(language, '把验血报告的照片或 PDF 发给 AI，它会读出每个项目、数值和参考范围并记录。降胆固醇需要血脂数据（总胆固醇、LDL、HDL、甘油三酯）。',
            'Send a photo or PDF of your blood test to the AI and it will record each item with its reference range. Lowering cholesterol needs lipid data (TC, LDL, HDL, TG).')} />
      </Card>
    );
  }

  const latest = labs[0];
  const abnormal = latest.items.filter(i => i.flag && i.flag !== 'normal');
  const lipids = LIPID_ORDER.map(code => series.find(s => s.code === code)).filter((s): s is LabSeries => !!s);
  const targetFor = (code: string) => (code === 'LDL' ? profile.targetLdl : code === 'TC' ? profile.targetTotalCholesterol : undefined);
  const grouped = LAB_CATEGORY_ORDER
    .map(cat => ({ cat, items: series.filter(s => (s.category || 'other') === cat && !(cat === 'lipid' && LIPID_ORDER.includes(s.code))) }))
    .filter(g => g.items.length);

  return (
    <div className="space-y-6">
      <ChipFilter language={language} selected={categories} onChange={setCategories}
        options={categoriesPresent.map(c => ({ id: c, label: lbl(language, LAB_CATEGORIES[c] ?? LAB_CATEGORIES.other) }))} />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="text-xs text-gray-500">{tr(language, '最新报告', 'Latest report')}</div>
          <div className="text-xl font-bold text-gray-800">{latest.date}</div>
          <div className="text-xs text-gray-400">{[latest.provider, latest.fasting ? tr(language, '空腹', 'Fasting') : null].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="text-xs text-gray-500">{tr(language, '异常项目', 'Out of range')}</div>
          <div className={`text-xl font-bold ${abnormal.length ? 'text-red-600' : 'text-emerald-600'}`}>{abnormal.length} / {latest.items.length}</div>
          <div className="text-xs text-gray-400 truncate">{abnormal.map(i => i.name).join('、') || tr(language, '全部正常', 'All normal')}</div>
        </div>
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
          <div className="text-xs text-gray-500">{tr(language, '报告数量', 'Reports')}</div>
          <div className="text-xl font-bold text-gray-800">{labs.length}</div>
          <div className="text-xs text-gray-400">{labs.length > 1 ? `${labs[labs.length - 1].date} → ${latest.date}` : tr(language, '再验一次就能看趋势', 'One more test to see trends')}</div>
        </div>
      </div>

      {lipids.length > 0 && (
        <Card title={tr(language, '血脂（降胆固醇目标）', 'Lipid panel (cholesterol goal)')} icon={<FlaskConical size={18} className="text-red-500" />}>
          <div className="divide-y divide-gray-50">
            {lipids.map(s => <SeriesRow key={`${s.code}|${s.unit}`} s={s} language={language} target={targetFor(s.code)} />)}
          </div>
          <div className="text-[11px] text-gray-400 flex gap-1.5 mt-2 leading-relaxed">
            <Info size={14} className="shrink-0 mt-0.5" />
            {tr(language,
              '饮食上降 LDL 最有效的是减少饱和脂肪、增加可溶性纤维（燕麦、豆类），以及减脂本身。营养页可以看到这两项的摄取情况。',
              'The most effective diet levers for LDL: less saturated fat, more soluble fiber (oats, legumes), and fat loss itself. See both in the nutrition tab.')}
          </div>
        </Card>
      )}

      {grouped.map(g => (
        <Card key={g.cat} title={lbl(language, LAB_CATEGORIES[g.cat] ?? LAB_CATEGORIES.other)}>
          <div className="divide-y divide-gray-50">
            {g.items.map(s => <SeriesRow key={`${s.code}|${s.unit}`} s={s} language={language} />)}
          </div>
        </Card>
      ))}

      <Card title={tr(language, '报告记录', 'Report history')}>
        <div className="space-y-2">
          {labs.map(r => (
            <div key={r.id} className="bg-gray-50 border border-gray-100 rounded-xl p-3 text-sm">
              <div className="flex justify-between">
                <span className="font-bold text-gray-700">{r.date}{r.provider ? ` · ${r.provider}` : ''}</span>
                <span className="text-xs text-gray-500">{r.items.length} {tr(language, '项', 'items')} · {r.items.filter(i => i.flag && i.flag !== 'normal').length} {tr(language, '项异常', 'flagged')}</span>
              </div>
              {r.doctorComments && <div className="text-xs text-gray-600 mt-1">{tr(language, '医生评语：', 'Doctor: ')}{r.doctorComments}</div>}
              {r.notes && <div className="text-xs text-gray-500 mt-1">{r.notes}</div>}
            </div>
          ))}
        </div>
        <div className="text-[11px] text-gray-400 mt-3">{tr(language, '这里只做记录和趋势参考，不构成医疗诊断。结果异常请咨询医生。', 'For tracking only, not medical advice. Consult a doctor about abnormal results.')}</div>
      </Card>
    </div>
  );
};

export default LabsTab;
