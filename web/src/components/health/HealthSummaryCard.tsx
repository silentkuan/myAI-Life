import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { HeartPulse, ChevronRight, Loader2, Droplets } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import type { ScanMetricKey, TargetKey } from '../../healthTypes';
import { SCAN_METRICS, NUTRIENT_META, changeTone, formatNum, localToday, waterGoalMl } from '../../utils/healthAnalytics';
import { useHealthData } from './useHealthData';
import { computeOverview } from './overview';
import { tr, lbl, Delta, StatusPill, statusLabel } from './healthUi';

const BODY: ScanMetricKey[] = ['weightKg', 'bodyFatPct', 'skeletalMuscleMassKg', 'waistCm'];
const FOOD: TargetKey[] = ['calories', 'proteinG', 'saturatedFatG', 'sodiumMg'];

/** Dashboard 上的健康摘要，详细内容在健康页 */
/** range 跟着 Dashboard 的日期筛选；结束日期在未来时只算到今天 */
const HealthSummaryCard: React.FC<{ start?: string; end?: string }> = ({ start, end }) => {
  const { language } = useAppContext();
  const { data, loading } = useHealthData();
  const range = useMemo(() => {
    if (!start || !end) return undefined;
    const today = localToday();
    return { start, end: end > today ? today : end };
  }, [start, end]);
  const ov = useMemo(() => (data ? computeOverview(data, language, range) : null), [data, language, range]);
  // 喝水永远看今天，不跟日期筛选
  const water = useMemo(() => {
    if (!data || !ov) return null;
    const today = localToday();
    const goal = waterGoalMl(ov.targets);
    const total = data.water.filter(w => w.date === today).reduce((s, w) => s + (w.amountMl || 0), 0);
    return { total, goal, pct: goal > 0 ? Math.min(100, Math.round((total / goal) * 100)) : 0 };
  }, [data, ov]);

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
      <div className="flex justify-between items-center mb-5">
        <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2"><HeartPulse size={20} className="text-red-500" /> {tr(language, '健康摘要', 'Health summary')}</h3>
        <Link to="/health" className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center">{tr(language, '健康页', 'Open')} <ChevronRight size={14} /></Link>
      </div>

      {!ov ? (
        <div className="flex justify-center py-8 text-gray-300">{loading ? <Loader2 className="animate-spin" /> : tr(language, '暂无健康数据', 'No health data')}</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* 身体 */}
          <div>
            <div className="text-xs font-bold text-gray-500 mb-2">{ov.latest ? tr(language, `身体 · ${ov.latest.date}`, `Body · ${ov.latest.date}`) : tr(language, '身体', 'Body')}</div>
            {ov.latest ? (
              <div className="grid grid-cols-2 gap-2">
                {BODY.filter(k => typeof ov.latest![k] === 'number').map(k => {
                  const m = SCAN_METRICS[k];
                  const v = ov.latest![k] as number;
                  const pv = ov.previous?.[k] as number | undefined;
                  return (
                    <div key={k} className="bg-gray-50 rounded-xl p-2.5 border border-gray-100">
                      <div className="text-[11px] text-gray-500">{lbl(language, m.label)}</div>
                      <div className="font-bold text-gray-800">{formatNum(v, m.decimals)}<span className="text-[11px] text-gray-400 ml-0.5">{m.unit}</span></div>
                      {pv !== undefined && <Delta change={v - pv} tone={changeTone(v - pv, m.better)} decimals={m.decimals} />}
                    </div>
                  );
                })}
              </div>
            ) : <div className="text-sm text-gray-400">{tr(language, '还没有身体检测', 'No scans yet')}</div>}
          </div>

          {/* 饮食 */}
          <div>
            <div className="text-xs font-bold text-gray-500 mb-2">{tr(language, `饮食 · 每日平均（${ov.nutrition.loggedDays}/${ov.nutrition.totalDays} 天有记录）`, `Nutrition · daily avg (${ov.nutrition.loggedDays}/${ov.nutrition.totalDays} days logged)`)}</div>
            <div className="space-y-2">
              {FOOD.map(k => {
                const r = ov.nutrition.rows.find(x => x.key === k)!;
                const meta = NUTRIENT_META[k];
                return (
                  <div key={k} className="flex items-center justify-between text-sm gap-2">
                    <span className="text-gray-600">{lbl(language, meta.label)}</span>
                    <span className="flex items-center gap-2">
                      <b className="text-gray-800">{r.value === null ? '–' : formatNum(r.value, meta.decimals)}</b>
                      <span className="text-[11px] text-gray-400">{meta.unit}</span>
                      <StatusPill status={r.status}>{statusLabel(language, r.status, meta.kind)}</StatusPill>
                    </span>
                  </div>
                );
              })}
            </div>
            {water && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                <div className="flex items-center justify-between text-sm gap-2">
                  <span className="text-gray-600 flex items-center gap-1"><Droplets size={14} className="text-sky-500" /> {tr(language, '喝水 · 今天', 'Water · today')}</span>
                  <span><b className="text-gray-800">{water.total}</b><span className="text-[11px] text-gray-400"> / {water.goal} ml</span></span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full mt-1.5 overflow-hidden"><div className="h-full bg-sky-500 rounded-full" style={{ width: `${water.pct}%` }} /></div>
              </div>
            )}
          </div>

          {/* 运动与目标 */}
          <div>
            <div className="text-xs font-bold text-gray-500 mb-2">{tr(language, `运动 · ${ov.start} → ${ov.end}`, `Activity · ${ov.start} → ${ov.end}`)}</div>
            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="bg-gray-50 rounded-xl p-2.5 border border-gray-100 text-center"><div className="font-bold text-gray-800">{ov.workouts.sessions}</div><div className="text-[10px] text-gray-500">{tr(language, '次', 'sessions')}</div></div>
              <div className="bg-gray-50 rounded-xl p-2.5 border border-gray-100 text-center"><div className="font-bold text-gray-800">{Math.round(ov.workouts.minutes)}</div><div className="text-[10px] text-gray-500">min</div></div>
              <div className="bg-gray-50 rounded-xl p-2.5 border border-gray-100 text-center"><div className="font-bold text-orange-600">{Math.round(ov.workouts.kcal)}</div><div className="text-[10px] text-gray-500">kcal</div></div>
            </div>
            {ov.goals.slice(0, 2).map(g => (
              <div key={g.key} className="mb-2">
                <div className="flex justify-between text-xs"><span className="text-gray-600">{g.label}</span><span className="text-gray-500">{formatNum(g.current, g.decimals)} → <b>{formatNum(g.target, g.decimals)}</b> {g.unit}</span></div>
                <div className="h-1.5 bg-gray-100 rounded-full mt-1 overflow-hidden"><div className="h-full bg-indigo-500 rounded-full" style={{ width: `${g.pct ?? 0}%` }} /></div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default HealthSummaryCard;
