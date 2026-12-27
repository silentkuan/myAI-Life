import React, { useMemo } from 'react';
import { GitCompareArrows, Info } from 'lucide-react';
import { Language } from '../../types';
import type { BodyScan, LabReport } from '../../healthTypes';
import { BODY_METRICS, LAB_METRICS, PAIR_WINDOW_DAYS, pairBodyAndLabs, BodyLabPair } from '../../utils/bodyLabs';
import { changeTone, formatNum } from '../../utils/healthAnalytics';
import { Card, tr, lbl, Delta } from './healthUi';

type Metric = { key: string; label: { zh: string; en: string }; unit: string; decimals: number; better: 'up' | 'down' };

const Column: React.FC<{ title: string; metrics: readonly Metric[]; latest: Record<string, number | undefined>; previous?: Record<string, number | undefined>; language: Language }> =
  ({ title, metrics, latest, previous, language }) => {
    const rows = metrics.filter(m => latest[m.key] !== undefined);
    return (
      <div className="bg-gray-50 border border-gray-100 rounded-xl p-3">
        <div className="text-xs font-bold text-gray-500 mb-1">{title}</div>
        {rows.length === 0 ? <div className="text-xs text-gray-400">{tr(language, '没有数据', 'No data')}</div> : (
          <div className="divide-y divide-gray-100">
            {rows.map(m => {
              const v = latest[m.key]!; const p = previous?.[m.key];
              return (
                <div key={m.key} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="text-xs text-gray-600 min-w-0">{lbl(language, m.label)}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    {p !== undefined && <Delta change={v - p} tone={changeTone(v - p, m.better)} decimals={m.decimals} />}
                    <span className="text-sm font-bold text-gray-800">{formatNum(v, m.decimals)}</span>
                    {m.unit && <span className="text-[11px] text-gray-400 w-12">{m.unit}</span>}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

const gapText = (language: Language, p: BodyLabPair) =>
  p.gapDays === 0 ? tr(language, '同一天', 'same day')
    : p.gapDays < 0 ? tr(language, `早 ${-p.gapDays} 天`, `${-p.gapDays} days before`)
      : tr(language, `晚 ${p.gapDays} 天`, `${p.gapDays} days after`);

/** Blood markers next to the body scan closest in time, with the change since the previous pair */
const BodyLabsCard: React.FC<{ labs: LabReport[]; scans: BodyScan[]; language: Language }> = ({ labs, scans, language }) => {
  const pairs = useMemo(() => pairBodyAndLabs(labs, scans), [labs, scans]);
  if (!labs.length || !scans.length) return null;
  const [latest, previous] = pairs;
  const newestLab = [...labs].sort((a, b) => b.date.localeCompare(a.date))[0];
  const unpairedNewest = !latest || latest.labDate !== newestLab.date;

  return (
    <Card title={tr(language, '身体 vs 验血', 'Body vs blood')} icon={<GitCompareArrows size={18} className="text-violet-500" />}>
      {latest ? (
        <>
          <div className="text-xs text-gray-500 mb-3">
            {tr(language, '验血', 'Blood test')} <b className="text-gray-700">{latest.labDate}</b> · {tr(language, '身体检测', 'Body scan')} <b className="text-gray-700">{latest.scanDate}</b>{tr(language, `（${gapText(language, latest)}）`, ` (${gapText(language, latest)})`)}
            {previous && <span className="block">{tr(language, `变化：和 ${previous.labDate} 那次比`, `Change vs ${previous.labDate}`)}</span>}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Column title={tr(language, '身体（Evolt 等）', 'Body (scan)')} metrics={BODY_METRICS} latest={latest.body} previous={previous?.body} language={language} />
            <Column title={tr(language, '血液', 'Blood')} metrics={LAB_METRICS} latest={latest.labs} previous={previous?.labs} language={language} />
          </div>
        </>
      ) : null}
      <div className="text-[11px] text-gray-400 flex gap-1.5 mt-3 leading-relaxed">
        <Info size={14} className="shrink-0 mt-0.5" />
        <span>
          {unpairedNewest && tr(language, `最新一次验血（${newestLab.date}）前后 ${PAIR_WINDOW_DAYS} 天内没有身体检测，所以没办法比对。`, `No body scan within ${PAIR_WINDOW_DAYS} days of the latest blood test (${newestLab.date}), so it can't be compared.`)}
          {!unpairedNewest && !previous && tr(language, '下次验血前后 1–2 周内也做一次身体检测（早上、空腹、运动前），就能看到变化。', 'Do a body scan within 1–2 weeks of your next blood test (morning, fasted, before exercise) to see the change.')}
          {' '}{tr(language, '内脏脂肪和腰围下降时，甘油三酯和 TG/HDL 通常最先改善，HDL 会上升。TG/HDL（mmol/L）约 <0.9 理想，>1.3 要注意。',
            'When visceral fat and waist go down, triglycerides and TG/HDL usually improve first and HDL rises. TG/HDL (mmol/L): about <0.9 is ideal, >1.3 needs attention.')}
        </span>
      </div>
    </Card>
  );
};

export default BodyLabsCard;
