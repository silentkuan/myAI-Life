import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine } from 'recharts';
import { Scale, Info, User } from 'lucide-react';
import { Language } from '../../types';
import type { BodyScan, HealthProfile, ScanMetricKey, SegmentKey, LabReport } from '../../healthTypes';
import { SCAN_METRICS, rangeStatus, rangeTone, changeTone, formatNum, SEGMENT_LABELS } from '../../utils/healthAnalytics';
import BodyLabsCard from './BodyLabsCard';
import { Card, tr, lbl, Delta, TONE_BADGE, rangeLabel, EmptyState, tooltipStyle, shortDate, AREA_STYLE } from './healthUi';

const TREND_METRICS: ScanMetricKey[] = ['weightKg', 'bodyFatPct', 'bodyFatMassKg', 'skeletalMuscleMassKg', 'leanBodyMassKg', 'waistCm', 'visceralFatAreaCm2', 'bmrKcal'];

const KEY_METRICS: ScanMetricKey[] = ['weightKg', 'bodyFatPct', 'bodyFatMassKg', 'skeletalMuscleMassKg', 'leanBodyMassKg', 'waistCm', 'visceralFatAreaCm2', 'visceralFatLevel'];

const TABLE_GROUPS: { title: { zh: string; en: string }; keys: ScanMetricKey[] }[] = [
  { title: { zh: '身体组成', en: 'Composition' }, keys: ['weightKg', 'leanBodyMassKg', 'skeletalMuscleMassKg', 'proteinKg', 'mineralKg', 'totalBodyWaterKg'] },
  { title: { zh: '脂肪', en: 'Fat' }, keys: ['bodyFatPct', 'bodyFatMassKg', 'subcutaneousFatKg', 'subcutaneousFatPct', 'visceralFatMassKg', 'visceralFatPct', 'visceralFatAreaCm2', 'visceralFatLevel'] },
  { title: { zh: '体型', en: 'Shape' }, keys: ['waistCm', 'waistToHipRatio', 'bmi'] },
  { title: { zh: '水分', en: 'Water' }, keys: ['intracellularWaterKg', 'intracellularWaterPct', 'extracellularWaterKg', 'extracellularWaterPct'] },
  { title: { zh: '代谢与综合', en: 'Metabolism & scores' }, keys: ['bmrKcal', 'teeKcal', 'bioAge', 'bwiScore'] },
];

const PROFILE_TARGET: Partial<Record<ScanMetricKey, keyof HealthProfile>> = {
  weightKg: 'targetWeightKg', bodyFatPct: 'targetBodyFatPct', waistCm: 'targetWaistCm', skeletalMuscleMassKg: 'targetSkeletalMuscleKg',
};

// 体脂仪报告上「腰围 < 102」这种只有上限的范围用 [0, x] 存；显示时只写上限
const formatRange = (r?: [number, number], decimals = 1) =>
  !r ? '–' : r[0] === 0 ? `< ${formatNum(r[1], decimals)}` : `${formatNum(r[0], decimals)} – ${formatNum(r[1], decimals)}`;

const BodyTab: React.FC<{ scans: BodyScan[]; labs?: LabReport[]; profile: HealthProfile; language: Language; range: { start: string; end: string } }> = ({ scans, labs = [], profile, language, range }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trendKey, setTrendKey] = useState<ScanMetricKey>('bodyFatPct');

  // 只列出所选期间的检测；「上一次」用全部记录里的前一次，期间外的也算
  const inRange = useMemo(() => scans.filter(s => s.date >= range.start && s.date <= range.end), [scans, range]);
  const scan = inRange.find(s => s.id === selectedId) ?? inRange[0];
  const prev = scan ? scans[scans.findIndex(s => s.id === scan.id) + 1] : undefined;
  const ascending = useMemo(() => [...inRange].reverse(), [inRange]);

  if (!scan) {
    return (
      <div className="space-y-6">
      <Card>
        <EmptyState icon={<Scale size={28} />}
          title={scans.length ? tr(language, '这段时间没有身体检测', 'No scans in this period') : tr(language, '还没有身体成分报告', 'No body composition scans yet')}
          hint={scans.length
            ? tr(language, `最近一次检测是 ${scans[0].date}。可以把日期范围拉长，或点「全部」。`, `Latest scan was on ${scans[0].date}. Widen the date range or choose "All".`)
            : tr(language, '把 Evolt / InBody 的报告照片发给 AI，它会读取并通过 MCP 记录。', 'Send a photo of your Evolt / InBody report to the AI and it will record it via MCP.')} />
      </Card>
      <BodyLabsCard labs={labs} scans={scans} language={language} />
      </div>
    );
  }

  const meta = SCAN_METRICS[trendKey];
  const trendData = ascending.filter(s => typeof s[trendKey] === 'number').map(s => ({ date: s.date, value: s[trendKey] as number }));
  const trendRange = scan.ranges?.[trendKey];
  const targetField = PROFILE_TARGET[trendKey];
  const target = targetField ? (profile[targetField] as number | undefined) : undefined;
  const values = trendData.map(d => d.value).concat(trendRange && trendRange[0] > 0 ? trendRange : [], target !== undefined ? [target] : []);
  const pad = values.length ? (Math.max(...values) - Math.min(...values)) * 0.15 || Math.abs(values[0]) * 0.05 || 1 : 1;
  // 数值大于 10 时取整数刻度，小数值保留一位
  const step = values.length && Math.max(...values) > 10 ? 1 : 0.1;
  const domain: [number, number] = values.length
    ? [Math.floor((Math.min(...values) - pad) / step) * step, Math.ceil((Math.max(...values) + pad) / step) * step]
    : [0, 1];

  const segmentKeys: SegmentKey[] = ['leftArm', 'rightArm', 'torso', 'leftLeg', 'rightLeg'];

  return (
    <div className="space-y-6">
      {/* 选择哪一次检测 */}
      <div className="flex flex-wrap gap-2 items-center">
        <span className="text-xs font-bold text-gray-500 mr-1">{tr(language, '检测日期', 'Scan date')}</span>
        {inRange.map(s => (
          <button key={s.id} onClick={() => setSelectedId(s.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${s.id === scan.id ? 'bg-blue-600 text-white border-blue-600 shadow' : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'}`}>
            {s.date}{s.time ? ` ${s.time}` : ''}
          </button>
        ))}
      </div>

      <div className="text-xs text-gray-500 flex flex-wrap gap-x-4 gap-y-1">
        {scan.device && <span>{tr(language, '仪器', 'Device')}: <b className="text-gray-700">{scan.device}</b></span>}
        {scan.location && <span>{tr(language, '地点', 'Location')}: {scan.location}</span>}
        {scan.conditions && <span>{tr(language, '测量状态', 'Conditions')}: {scan.conditions}</span>}
        {prev && <span>{tr(language, '对比', 'Compared with')}: <b className="text-gray-700">{prev.date}</b>（{tr(language, `相隔 ${Math.round((Date.parse(scan.date) - Date.parse(prev.date)) / 86400000)} 天`, `${Math.round((Date.parse(scan.date) - Date.parse(prev.date)) / 86400000)} days apart`)}）</span>}
      </div>

      {/* 重点指标 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {KEY_METRICS.filter(k => typeof scan[k] === 'number').map(k => {
          const m = SCAN_METRICS[k];
          const v = scan[k] as number;
          const range = scan.ranges?.[k];
          const rs = rangeStatus(v, range);
          const pv = prev?.[k];
          return (
            <button key={k} onClick={() => TREND_METRICS.includes(k) && setTrendKey(k)}
              className={`text-left bg-white p-4 rounded-2xl shadow-sm border transition-all ${trendKey === k ? 'border-blue-400 ring-2 ring-blue-100' : 'border-gray-100 hover:border-blue-200'}`}>
              <div className="flex justify-between items-start gap-1">
                <span className="text-xs text-gray-500 font-medium">{lbl(language, m.label)}</span>
                {rs !== 'unknown' && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${TONE_BADGE[rangeTone(k, rs)]}`}>{rangeLabel(language, rs)}</span>}
              </div>
              <div className="text-2xl font-bold text-gray-800 mt-1">{formatNum(v, m.decimals)}<span className="text-sm text-gray-400 font-medium ml-1">{m.unit}</span></div>
              <div className="flex justify-between items-center mt-1 gap-1">
                {typeof pv === 'number' ? <Delta change={v - pv} tone={changeTone(v - pv, m.better)} unit={m.unit === '%' ? '%' : ''} decimals={m.decimals} /> : <span className="text-[11px] text-gray-300">—</span>}
                {range && <span className="text-[10px] text-gray-400">{formatRange(range, m.decimals)}</span>}
              </div>
            </button>
          );
        })}
      </div>

      {/* 趋势图 */}
      <Card title={tr(language, '趋势', 'Trend')} icon={<Scale size={18} className="text-blue-600" />}>
        <div className="flex flex-wrap gap-1.5 mb-4">
          {TREND_METRICS.map(k => (
            <button key={k} onClick={() => setTrendKey(k)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${trendKey === k ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {lbl(language, SCAN_METRICS[k].label)}
            </button>
          ))}
        </div>
        {trendData.length < 2 ? (
          <div className="h-56 flex items-center justify-center text-sm text-gray-400 border-2 border-dashed border-gray-100 rounded-xl text-center px-4">
            {tr(language, '所选期间至少要有两次检测才能画出趋势，可以把日期范围拉长。', 'At least two scans in the period are needed for a trend — widen the date range.')}
          </div>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 10, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
                <YAxis domain={domain} tick={{ fontSize: 11 }} width={48} allowDecimals={step < 1} tickCount={6} />
                {trendRange && <ReferenceArea y1={Math.max(trendRange[0], domain[0])} y2={Math.min(trendRange[1], domain[1])} {...AREA_STYLE} />}
                {target !== undefined && <ReferenceLine y={target} stroke="#6366f1" strokeDasharray="6 4" label={{ value: `${tr(language, '目标', 'Target')} ${target}`, position: 'insideTopRight', fontSize: 11, fill: '#6366f1' }} />}
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${formatNum(v, meta.decimals)} ${meta.unit}`, lbl(language, meta.label)]} />
                <Line isAnimationActive={false} type="monotone" dataKey="value" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 4, fill: '#2563eb' }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="flex flex-wrap gap-4 text-[11px] text-gray-500 mt-2">
          {trendRange && <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-emerald-500/20 border border-emerald-300" />{tr(language, '仪器参考范围', 'Reference range')}</span>}
          {target !== undefined && <span className="flex items-center gap-1"><span className="w-4 border-t-2 border-dashed border-indigo-500" />{tr(language, '你的目标', 'Your target')}</span>}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* 全部指标 */}
        <Card title={tr(language, '完整数据', 'All measurements')} className="xl:col-span-3">
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm min-w-[460px]">
              <thead>
                <tr className="text-[11px] text-gray-400 uppercase tracking-wide">
                  <th className="text-left font-semibold px-2 pb-2">{tr(language, '项目', 'Metric')}</th>
                  <th className="text-right font-semibold px-2 pb-2">{tr(language, '数值', 'Value')}</th>
                  <th className="text-right font-semibold px-2 pb-2">{tr(language, '参考范围', 'Range')}</th>
                  <th className="text-center font-semibold px-2 pb-2">{tr(language, '状态', 'Status')}</th>
                  <th className="text-right font-semibold px-2 pb-2">{prev ? tr(language, `vs ${shortDate(prev.date)}`, `vs ${shortDate(prev.date)}`) : ''}</th>
                </tr>
              </thead>
              {TABLE_GROUPS.map(g => {
                const keys = g.keys.filter(k => typeof scan[k] === 'number');
                if (!keys.length) return null;
                return (
                  <tbody key={g.title.en}>
                    <tr><td colSpan={5} className="px-2 pt-4 pb-1 text-xs font-bold text-gray-700">{lbl(language, g.title)}</td></tr>
                    {keys.map(k => {
                      const m = SCAN_METRICS[k];
                      const v = scan[k] as number;
                      const range = scan.ranges?.[k];
                      const rs = rangeStatus(v, range);
                      const pv = prev?.[k];
                      return (
                        <tr key={k} className="border-t border-gray-50">
                          <td className="px-2 py-2 text-gray-600">{lbl(language, m.label)}</td>
                          <td className="px-2 py-2 text-right font-bold text-gray-800 whitespace-nowrap">{formatNum(v, m.decimals)} <span className="text-gray-400 font-normal text-xs">{m.unit}</span></td>
                          <td className="px-2 py-2 text-right text-xs text-gray-400 whitespace-nowrap">{formatRange(range, m.decimals)}</td>
                          <td className="px-2 py-2 text-center">{rs !== 'unknown' && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${TONE_BADGE[rangeTone(k, rs)]}`}>{rangeLabel(language, rs)}</span>}</td>
                          <td className="px-2 py-2 text-right">{typeof pv === 'number' ? <Delta change={v - pv} tone={changeTone(v - pv, m.better)} decimals={m.decimals} /> : ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
          </div>
        </Card>

        <div className="xl:col-span-2 space-y-6">
          {/* 分段分析 */}
          {scan.segments && (
            <Card title={tr(language, '分段分析', 'Segmental analysis')} icon={<User size={18} className="text-indigo-500" />}>
              <div className="space-y-3">
                {segmentKeys.filter(k => scan.segments?.[k]).map(k => {
                  const seg = scan.segments![k]!;
                  const pseg = prev?.segments?.[k];
                  const fatStatus = rangeStatus(seg.fatKg, seg.fatRange);
                  const leanStatus = rangeStatus(seg.leanKg, seg.leanRange);
                  return (
                    <div key={k} className={`rounded-xl p-3 border ${k === 'torso' ? 'bg-orange-50/40 border-orange-100' : 'bg-gray-50 border-gray-100'}`}>
                      <div className="text-xs font-bold text-gray-700 mb-2">{lbl(language, SEGMENT_LABELS[k])}</div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-gray-400">{tr(language, '肌肉 / 瘦体重', 'Lean')}</div>
                          <div className="flex items-baseline gap-1.5 flex-wrap">
                            <span className="font-bold text-gray-800 text-sm">{formatNum(seg.leanKg, 2)} kg</span>
                            {leanStatus !== 'unknown' && <span className={`text-[10px] font-bold px-1 rounded border ${TONE_BADGE[rangeTone('leanBodyMassKg', leanStatus)]}`}>{rangeLabel(language, leanStatus)}</span>}
                          </div>
                          {pseg?.leanKg !== undefined && seg.leanKg !== undefined && <Delta change={seg.leanKg - pseg.leanKg} tone={changeTone(seg.leanKg - pseg.leanKg, 'up')} decimals={2} />}
                        </div>
                        <div>
                          <div className="text-gray-400">{tr(language, '脂肪', 'Fat')}</div>
                          <div className="flex items-baseline gap-1.5 flex-wrap">
                            <span className="font-bold text-gray-800 text-sm">{formatNum(seg.fatKg, 2)} kg</span>
                            {fatStatus !== 'unknown' && <span className={`text-[10px] font-bold px-1 rounded border ${TONE_BADGE[rangeTone('bodyFatMassKg', fatStatus)]}`}>{rangeLabel(language, fatStatus)}</span>}
                          </div>
                          {pseg?.fatKg !== undefined && seg.fatKg !== undefined && <Delta change={seg.fatKg - pseg.fatKg} tone={changeTone(seg.fatKg - pseg.fatKg, 'down')} decimals={2} />}
                          {seg.fatRange && seg.fatKg !== undefined && seg.fatKg > seg.fatRange[1] && (
                            <div className="text-[10px] text-red-500 mt-0.5">{tr(language, `超出上限 ${formatNum(seg.fatKg - seg.fatRange[1], 2)} kg`, `${formatNum(seg.fatKg - seg.fatRange[1], 2)} kg over`)}</div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-3 mt-3 text-[11px] text-gray-500">
                {scan.upperLowerBalance && <span>{tr(language, '上下身', 'Upper–lower')}: <b className={scan.upperLowerBalance === 'balanced' ? 'text-emerald-600' : 'text-amber-600'}>{scan.upperLowerBalance === 'balanced' ? tr(language, '平衡', 'Balanced') : tr(language, '不平衡', 'Unbalanced')}</b></span>}
                {scan.leftRightBalance && <span>{tr(language, '左右', 'Left–right')}: <b className={scan.leftRightBalance === 'balanced' ? 'text-emerald-600' : 'text-amber-600'}>{scan.leftRightBalance === 'balanced' ? tr(language, '平衡', 'Balanced') : tr(language, '不平衡', 'Unbalanced')}</b></span>}
              </div>
            </Card>
          )}

          {/* 报告的营养建议 */}
          {scan.recommendation && (
            <Card title={tr(language, '报告建议的每日营养', 'Recommended daily intake')}>
              <div className="grid grid-cols-2 gap-2 text-sm">
                {([
                  [tr(language, '热量', 'Calories'), scan.recommendation.caloriesMin, scan.recommendation.caloriesMax, 'kcal'],
                  [tr(language, '蛋白质', 'Protein'), scan.recommendation.proteinMinG, scan.recommendation.proteinMaxG, 'g'],
                  [tr(language, '碳水', 'Carbs'), scan.recommendation.carbsMinG, scan.recommendation.carbsMaxG, 'g'],
                  [tr(language, '脂肪', 'Fat'), scan.recommendation.fatMinG, scan.recommendation.fatMaxG, 'g'],
                ] as [string, number | undefined, number | undefined, string][]).filter(r => r[1] !== undefined).map(([name, lo, hi, unit]) => (
                  <div key={name} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                    <div className="text-[11px] text-gray-500">{name}</div>
                    <div className="font-bold text-gray-800">{lo}–{hi} <span className="text-xs text-gray-400 font-normal">{unit}</span></div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {scan.notes && (
            <div className="text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-xl p-3">{scan.notes}</div>
          )}
          <div className="text-[11px] text-gray-400 flex gap-1.5 leading-relaxed">
            <Info size={14} className="shrink-0 mt-0.5" />
            {tr(language,
              '体脂仪（生物电阻抗）会受喝水、进食、运动和测量时间影响，单次 1–2% 的波动很常见。看趋势时尽量在同一时段、同样状态下测量（例如早上空腹、运动前）。',
              'BIA scanners are affected by hydration, meals, exercise and time of day; 1–2% swings between single scans are common. Compare scans taken under the same conditions (e.g. morning, fasted, before training).')}
          </div>
        </div>
      </div>

      <BodyLabsCard labs={labs} scans={scans} language={language} />
    </div>
  );
};

export default BodyTab;
