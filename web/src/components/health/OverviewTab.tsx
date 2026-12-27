import React, { Suspense, lazy, useState } from 'react';
import { Target, Scale, Utensils, Dumbbell, FlaskConical, AlertCircle } from 'lucide-react';
import { Language } from '../../types';
import type { HealthData, ScanMetricKey, TargetKey } from '../../healthTypes';
import { SCAN_METRICS, NUTRIENT_META, changeTone, formatNum, formatTarget, rangeStatus, rangeTone } from '../../utils/healthAnalytics';
import { Card, tr, lbl, Delta, StatusPill, statusLabel, TONE_TEXT, TONE_BADGE, rangeLabel } from './healthUi';
import type { Overview } from './overview';
import EnergyBalanceCard from './EnergyBalanceCard';
import BodyLabsCard from './BodyLabsCard';
import WaterCard from './WaterCard';
import SupplementCard from './SupplementCard';

const Body3DPanel = lazy(() => import('./body3d/Body3DPanel'));

const SNAPSHOT: ScanMetricKey[] = ['weightKg', 'bodyFatPct', 'skeletalMuscleMassKg', 'waistCm'];
const NUTRITION_FOCUS: TargetKey[] = ['calories', 'proteinG', 'saturatedFatG', 'fiberG', 'sodiumMg', 'sugarG'];

const OverviewTab: React.FC<{ data: HealthData; ov: Overview; language: Language; goTo: (tab: string) => void; onChanged: () => void }> = ({ data, ov, language, goTo, onChanged }) => {
  const { latest, previous, first, nutrition, workouts, prevWorkouts, goals, composition, gaps, series, start, end, days } = ov;
  const periodLabel = start === end ? start : `${start} → ${end}`;
  const [show3d, setShow3d] = useState(false);

  return (
    <div className="space-y-6">
      <button onClick={() => setShow3d(true)} className="palette-light w-full relative overflow-hidden rounded-2xl p-4 text-left text-white shadow-lg" style={{ background: 'linear-gradient(120deg, #06121f 0%, #0b2d44 60%, #0e4a63 100%)' }}>
        <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'linear-gradient(#22d3ee 1px, transparent 1px), linear-gradient(90deg, #22d3ee 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
        <div className="relative flex items-center justify-between">
          <div>
            <div className="text-[10px] font-mono tracking-[0.3em] text-cyan-300">BODY SCAN · 3D</div>
            <div className="text-lg font-bold">🧍 {tr(language, '3D 身体图', '3D body map')}</div>
            <div className="text-xs text-cyan-100/70">{tr(language, '各部位肌肉、脂肪和训练量', 'Muscle, fat and training by body part')}</div>
          </div>
          <div className="text-cyan-300 text-2xl">›</div>
        </div>
      </button>
      {show3d && <Suspense fallback={null}><Body3DPanel data={data} language={language} onClose={() => setShow3d(false)} /></Suspense>}

      <WaterCard water={data.water} targets={ov.targets} language={language} onChanged={onChanged} />

      <SupplementCard plan={data.profile.supplementPlan ?? []} supplements={data.supplements} meals={data.meals} language={language} onChanged={onChanged} />

      <EnergyBalanceCard ov={ov} language={language} />

      {/* 目标进度 */}
      <Card title={tr(language, '目标进度', 'Goal progress')} icon={<Target size={18} className="text-indigo-500" />}>
        {goals.length === 0 ? (
          <div className="text-sm text-gray-400">{tr(language, '还没有设定具体目标值。可以请 AI 用 update_health_profile 设定，例如体脂 20%、腰围 90 cm。', 'No numeric targets yet. Ask the AI to set them with update_health_profile.')}</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
            {goals.map(g => {
              const remaining = g.current !== undefined ? g.current - g.target : undefined;
              const reached = remaining !== undefined && (g.better === 'down' ? remaining <= 0 : remaining >= 0);
              const driftingAway = !reached && g.start !== undefined && g.current !== undefined &&
                (g.better === 'down' ? g.current > g.start : g.current < g.start);
              return (
                <div key={g.key}>
                  <div className="flex justify-between items-baseline text-sm">
                    <span className="font-bold text-gray-700">{g.label}</span>
                    <span className="text-gray-500">
                      <b className="text-gray-800 text-base">{formatNum(g.current, g.decimals)}</b> → {formatNum(g.target, g.decimals)} {g.unit}
                    </span>
                  </div>
                  <div className="h-2.5 bg-gray-100 rounded-full mt-2 overflow-hidden">
                    <div className={`h-full rounded-full ${reached ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${g.pct ?? 0}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-gray-400 mt-1">
                    <span>
                      {g.start !== undefined ? tr(language, `起点 ${formatNum(g.start, g.decimals)}`, `Start ${formatNum(g.start, g.decimals)}`) : ''}
                      {driftingAway && <b className="text-red-500 ml-1.5">{tr(language, `比起点远了 ${formatNum(Math.abs(g.current! - g.start!), g.decimals)}`, `${formatNum(Math.abs(g.current! - g.start!), g.decimals)} further than start`)}</b>}
                    </span>
                    <span className={reached ? 'text-emerald-600 font-bold' : ''}>
                      {reached ? tr(language, '已达成 🎉', 'Reached 🎉') : remaining !== undefined ? tr(language, `还差 ${formatNum(Math.abs(remaining), g.decimals)} ${g.unit}`, `${formatNum(Math.abs(remaining), g.decimals)} ${g.unit} to go`) : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 身体快照 */}
      {latest && (
        <Card title={<>{tr(language, '最新身体数据', 'Latest scan')} · <span className="whitespace-nowrap">{latest.date}</span></>} icon={<Scale size={18} className="text-blue-600" />}
          action={<button onClick={() => goTo('body')} className="text-xs font-bold text-blue-600 hover:text-blue-700">{tr(language, '查看详情 →', 'Details →')}</button>}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {SNAPSHOT.filter(k => typeof latest[k] === 'number').map(k => {
              const m = SCAN_METRICS[k];
              const v = latest[k] as number;
              const pv = previous?.[k] as number | undefined;
              const fv = first?.[k] as number | undefined;
              const rs = rangeStatus(v, latest.ranges?.[k]);
              return (
                <div key={k} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="flex justify-between items-start">
                    <span className="text-xs text-gray-500">{lbl(language, m.label)}</span>
                    {rs !== 'unknown' && <span className={`text-[10px] font-bold px-1.5 rounded border ${TONE_BADGE[rangeTone(k, rs)]}`}>{rangeLabel(language, rs)}</span>}
                  </div>
                  <div className="text-2xl font-bold text-gray-800">{formatNum(v, m.decimals)}<span className="text-xs text-gray-400 ml-1">{m.unit}</span></div>
                  <div className="flex flex-col text-[11px] text-gray-400">
                    {pv !== undefined && <span>{tr(language, '比上次', 'vs last')} <Delta change={v - pv} tone={changeTone(v - pv, m.better)} decimals={m.decimals} /></span>}
                    {fv !== undefined && first && first.id !== previous?.id && first.id !== latest.id && <span>{tr(language, '比首次', 'vs first')} <Delta change={v - fv} tone={changeTone(v - fv, m.better)} decimals={m.decimals} /></span>}
                  </div>
                </div>
              );
            })}
          </div>
          {composition && composition.weight !== undefined && (
            <div className="mt-4 text-sm bg-blue-50/60 border border-blue-100 rounded-xl p-3 text-gray-700 leading-relaxed">
              {tr(language, `${composition.from} → ${composition.to}（${composition.days} 天）体重 `, `${composition.from} → ${composition.to} (${composition.days} days): weight `)}
              <b className={TONE_TEXT[changeTone(composition.weight, 'down')]}>{composition.weight > 0 ? '+' : ''}{formatNum(composition.weight, 1)} kg</b>
              {composition.fat !== undefined && <>{tr(language, '，其中脂肪 ', ', fat ')}<b className={TONE_TEXT[changeTone(composition.fat, 'down')]}>{composition.fat > 0 ? '+' : ''}{formatNum(composition.fat, 1)} kg</b></>}
              {composition.muscle !== undefined && <>{tr(language, '，骨骼肌 ', ', skeletal muscle ')}<b className={TONE_TEXT[changeTone(composition.muscle, 'up')]}>{composition.muscle > 0 ? '+' : ''}{formatNum(composition.muscle, 1)} kg</b></>}
              {tr(language, '。', '.')}
              {composition.fat !== undefined && composition.muscle !== undefined && (
                <span className="text-gray-500">
                  {' '}{composition.fat < 0 && composition.muscle >= 0
                    ? tr(language, '减脂同时保住了肌肉，方向正确。', 'Losing fat while keeping muscle — on track.')
                    : composition.fat > 0 && composition.muscle <= 0
                      ? tr(language, '增加的主要是脂肪，需要检查热量摄取和蛋白质。', 'The gain is mostly fat — check calorie intake and protein.')
                      : composition.fat > 0 && composition.muscle > 0
                        ? tr(language, '肌肉和脂肪都增加了，热量可能略多。', 'Both muscle and fat rose — calories may be slightly high.')
                        : tr(language, '脂肪和肌肉都下降了，注意蛋白质和重训量。', 'Both fat and muscle dropped — watch protein and training volume.')}
                </span>
              )}
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 所选期间饮食 */}
        <Card title={tr(language, '饮食', 'Nutrition')} icon={<Utensils size={18} className="text-orange-500" />}
          action={<button onClick={() => goTo('nutrition')} className="text-xs font-bold text-blue-600 hover:text-blue-700">{tr(language, '查看详情 →', 'Details →')}</button>}>
          <div className="text-xs text-gray-400 mb-3">{periodLabel} · {tr(language, `${nutrition.loggedDays}/${nutrition.totalDays} 天有记录 · 每日平均`, `${nutrition.loggedDays}/${nutrition.totalDays} days logged · daily average`)}</div>
          <div className="space-y-2.5">
            {NUTRITION_FOCUS.map(k => {
              const r = nutrition.rows.find(x => x.key === k)!;
              const meta = NUTRIENT_META[k];
              return (
                <div key={k} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-gray-600 w-20 shrink-0">{lbl(language, meta.label)}</span>
                  <span className="text-gray-800 font-bold flex-1">{r.value === null ? '–' : formatNum(r.value, meta.decimals)} <span className="text-xs text-gray-400 font-normal">{meta.unit} / {formatTarget(r.target, meta.decimals)}</span></span>
                  <StatusPill status={r.status}>{statusLabel(language, r.status, meta.kind)}</StatusPill>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="space-y-6">
          {/* 运动 */}
          <Card title={tr(language, '运动', 'Activity')} icon={<Dumbbell size={18} className="text-emerald-600" />}
            action={<button onClick={() => goTo('activity')} className="text-xs font-bold text-blue-600 hover:text-blue-700">{tr(language, '查看详情 →', 'Details →')}</button>}>
            <div className="grid grid-cols-2 gap-3 text-sm">
              {[
                { t: tr(language, `所选期间（${days} 天）`, `This period (${days} days)`), s: workouts },
                { t: tr(language, `上一段 ${days} 天`, `Previous ${days} days`), s: prevWorkouts },
              ].map(({ t, s }) => (
                <div key={t} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="text-[11px] text-gray-500 mb-1">{t}</div>
                  <div className="font-bold text-gray-800">{s.sessions} {tr(language, '次', 'sessions')} · {Math.round(s.minutes)} min</div>
                  <div className="text-xs text-gray-500">{tr(language, `${s.activeDays} 天 · 重训 ${s.strengthSessions} 次 · ${Math.round(s.kcal)} kcal`, `${s.activeDays} days · ${s.strengthSessions} strength · ${Math.round(s.kcal)} kcal`)}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* 血脂 */}
      <Card title={tr(language, '血脂', 'Lipids')} icon={<FlaskConical size={18} className="text-red-500" />}
        action={data.labs.length ? <button onClick={() => goTo('labs')} className="text-xs font-bold text-blue-600 hover:text-blue-700">{tr(language, '查看详情 →', 'Details →')}</button> : undefined}>
        {series.filter(s => s.category === 'lipid').length === 0 ? (
          <div className="text-sm text-gray-400">{tr(language, '还没有血脂数据。把验血报告发给 AI 就会出现在这里。', 'No lipid results yet. Send a blood test to the AI to see them here.')}</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {series.filter(s => s.category === 'lipid').slice(0, 4).map(s => {
              const last = s.points[s.points.length - 1];
              return (
                <div key={s.code} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="text-xs text-gray-500">{s.name}</div>
                  <div className={`text-xl font-bold ${last.flag === 'high' ? 'text-red-600' : last.flag === 'low' ? 'text-amber-600' : 'text-gray-800'}`}>{last.value} <span className="text-xs text-gray-400 font-normal">{s.unit}</span></div>
                  <div className="text-[11px] text-gray-400">{last.date}</div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <BodyLabsCard labs={data.labs} scans={data.scans} language={language} />

      {gaps.length > 0 && (
        <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 font-bold text-amber-800 text-sm mb-2"><AlertCircle size={16} />{tr(language, '数据提醒', 'Data reminders')}</div>
          <ul className="text-sm text-amber-900 space-y-1 list-disc pl-5">
            {gaps.map(g => <li key={g}>{g}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
};

export default OverviewTab;
