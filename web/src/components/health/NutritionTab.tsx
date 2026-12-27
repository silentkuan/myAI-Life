import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine, PieChart, Pie, Cell } from 'recharts';
import { Utensils, AlertTriangle, CheckCircle2, Droplets, Info, Search } from 'lucide-react';
import { Language } from '../../types';
import type { HealthData, NutritionTargets, TargetKey } from '../../healthTypes';
import {
  NUTRIENT_META, summarizeNutrition, addDays, daysBetween, formatNum, formatTarget, hasValue, NutrientRow, weekOf,
} from '../../utils/healthAnalytics';
import { Card, tr, lbl, StatusPill, statusLabel, RangeBar, EmptyState, tooltipStyle, shortDate, AREA_STYLE } from './healthUi';
import { ChipFilter } from './HealthDateFilter';
import WaterCard from './WaterCard';

const MEAL_TYPE_LABEL: Record<string, { zh: string; en: string }> = {
  breakfast: { zh: '早餐', en: 'Breakfast' },
  lunch: { zh: '午餐', en: 'Lunch' },
  dinner: { zh: '晚餐', en: 'Dinner' },
  snack: { zh: '点心', en: 'Snack' },
  drink: { zh: '饮料', en: 'Drink' },
  supplement: { zh: '补充品', en: 'Supplement' },
};

// 宏量营养素占热量比例：蛋白质 / 碳水 4 kcal/g，脂肪 9 kcal/g
const MACRO_COLORS = { proteinG: '#2563eb', carbsG: '#f59e0b', fatG: '#ef4444' };

const NutrientTable: React.FC<{ rows: NutrientRow[]; language: Language; multiDay: boolean; coverage: Record<string, number> }> = ({ rows, language, multiDay, coverage }) => (
  <div className="divide-y divide-gray-50">
    {rows.map(r => {
      const meta = NUTRIENT_META[r.key];
      const scaleMax = Math.max(r.value ?? 0, r.target?.max ?? r.target?.min ?? 0) * 1.35 || 1;
      const lowCoverage = r.key !== 'waterMl' && r.key !== 'calories' && (coverage[r.key] ?? 0) > 0 && (coverage[r.key] ?? 0) < 0.7;
      return (
        <div key={r.key} className="py-3 grid grid-cols-12 gap-x-3 gap-y-1.5 items-center">
          <div className="col-span-6 sm:col-span-3">
            <div className="text-sm font-bold text-gray-700">{lbl(language, meta.label)}</div>
            <div className="text-[11px] text-gray-400 leading-tight hidden sm:block">{lbl(language, meta.why)}</div>
          </div>
          <div className="col-span-6 sm:col-span-2 text-right sm:text-left">
            <span className="text-base font-bold text-gray-800">{r.value === null ? '–' : formatNum(r.value, meta.decimals)}</span>
            <span className="text-xs text-gray-400 ml-1">{meta.unit}</span>
            <div className="text-[11px] text-gray-400">{tr(language, '目标', 'Target')} {formatTarget(r.target, meta.decimals)}</div>
          </div>
          <div className="col-span-12 sm:col-span-4">
            <RangeBar value={r.value} min={r.target?.min} max={r.target?.max} scaleMax={scaleMax}
              color={meta.kind === 'max' ? '#10b981' : '#10b981'} />
          </div>
          <div className="col-span-12 sm:col-span-3 flex sm:flex-col sm:items-end gap-1.5 flex-wrap">
            <StatusPill status={r.status}>{statusLabel(language, r.status, meta.kind)}</StatusPill>
            {multiDay && r.daysWithData > 0 && (r.daysLow > 0 || r.daysHigh > 0) && (
              <span className="text-[11px] text-gray-500">
                {r.daysHigh > 0 && tr(language, `${r.daysHigh}/${r.daysWithData} 天超标`, `High ${r.daysHigh}/${r.daysWithData} days`)}
                {r.daysHigh > 0 && r.daysLow > 0 && ' · '}
                {r.daysLow > 0 && tr(language, `${r.daysLow}/${r.daysWithData} 天不足`, `Low ${r.daysLow}/${r.daysWithData} days`)}
              </span>
            )}
            {lowCoverage && <span className="text-[11px] text-amber-600">{tr(language, `只有 ${Math.round((coverage[r.key] ?? 0) * 100)}% 的餐有记录`, `Only ${Math.round((coverage[r.key] ?? 0) * 100)}% of meals logged it`)}</span>}
          </div>
        </div>
      );
    })}
  </div>
);

// 周一为一周的开始
const NutritionTab: React.FC<{ data: HealthData; targets: NutritionTargets; language: Language; range: { start: string; end: string }; onChanged: () => void }> = ({ data, targets, language, range, onChanged }) => {
  const { start, end } = range;
  const lastMealDate = data.meals[0]?.date;
  const [mealTypes, setMealTypes] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [shownDays, setShownDays] = useState(14);

  // 按餐别 / 关键字筛选；有筛选时只看选中的餐，喝水不算进去
  const filtering = mealTypes.length > 0 || search.trim() !== '';
  const meals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.meals.filter(m => (!mealTypes.length || mealTypes.includes(m.mealType)) && (!q || m.description.toLowerCase().includes(q)));
  }, [data.meals, mealTypes, search]);
  const summary = useMemo(() => summarizeNutrition(meals, filtering ? [] : data.water, targets, start, end), [meals, filtering, data.water, targets, start, end]);
  const multiDay = start !== end;
  const mealTypesPresent = useMemo(() => [...new Set(data.meals.map(m => m.mealType))], [data.meals]);

  const issues = summary.rows.filter(r => r.status === 'low' || r.status === 'high');
  const goodOnes = summary.rows.filter(r => r.status === 'ok');

  const macro = useMemo(() => {
    const get = (k: TargetKey) => summary.rows.find(r => r.key === k)?.value ?? 0;
    const p = get('proteinG') * 4, c = get('carbsG') * 4, f = get('fatG') * 9;
    const total = p + c + f;
    if (!total) return null;
    return [
      { key: 'proteinG', name: tr(language, '蛋白质', 'Protein'), value: p, pct: (p / total) * 100 },
      { key: 'carbsG', name: tr(language, '碳水', 'Carbs'), value: c, pct: (c / total) * 100 },
      { key: 'fatG', name: tr(language, '脂肪', 'Fat'), value: f, pct: (f / total) * 100 },
    ];
  }, [summary, language]);

  // 柱状图：每天热量和蛋白质；超过 9 周时改成每周平均（只算有记录的天），避免柱子太密
  const weekly = daysBetween(start, end) + 1 > 63;
  const chartDays = useMemo(() => {
    const out: { date: string; calories: number | null; proteinG: number | null }[] = [];
    if (!weekly) {
      for (let d = start; d <= end; d = addDays(d, 1)) {
        const row = summary.days.find(x => x.date === d);
        out.push({
          date: d,
          calories: row?.recorded.has('calories') ? Math.round(row.totals.calories) : null,
          proteinG: row?.recorded.has('proteinG') ? Math.round(row.totals.proteinG) : null,
        });
      }
      return out;
    }
    const avg = (vals: number[]) => (vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null);
    for (let w = weekOf(start); w <= end; w = addDays(w, 7)) {
      const rows = summary.days.filter(x => x.date >= w && x.date < addDays(w, 7));
      out.push({
        date: w,
        calories: avg(rows.filter(r => r.recorded.has('calories')).map(r => r.totals.calories)),
        proteinG: avg(rows.filter(r => r.recorded.has('proteinG')).map(r => r.totals.proteinG)),
      });
    }
    return out;
  }, [summary, start, end, weekly]);

  const dayMeals = summary.days.filter(d => d.meals.length > 0);
  const calTarget = targets.calories;
  const proTarget = targets.proteinG;

  return (
    <div className="space-y-6">
      <WaterCard water={data.water} targets={targets} language={language} onChanged={onChanged} />

      {/* 筛选：餐别 + 关键字（日期在页面上方） */}
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <ChipFilter language={language} selected={mealTypes} onChange={setMealTypes}
          options={mealTypesPresent.map(t => ({ id: t, label: lbl(language, MEAL_TYPE_LABEL[t] ?? { zh: t, en: t }) }))} />
        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-1.5 md:ml-auto md:w-64">
          <Search size={14} className="text-gray-400 shrink-0" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={tr(language, '搜索食物，如「鸡饭」', 'Search food, e.g. "chicken rice"')}
            className="text-xs outline-none bg-transparent flex-1 min-w-0" />
        </div>
      </div>
      <div className="text-xs text-gray-400 -mt-3">
        {multiDay
          ? tr(language, `${summary.loggedDays}/${summary.totalDays} 天有记录，以下为有记录日的平均值`, `${summary.loggedDays}/${summary.totalDays} days logged · averages over logged days`)
          : start}
        {filtering && <span className="text-amber-600">{tr(language, ' · 只统计筛选出的餐，和每日目标的比较仅供参考', ' · only the filtered meals are counted, so comparing with daily targets is indicative')}</span>}
      </div>

      {summary.loggedDays === 0 ? (
        <Card>
          <EmptyState icon={<Utensils size={28} />} title={tr(language, '这段时间没有饮食记录', 'No meals logged in this period')}
            hint={lastMealDate
              ? tr(language, `最近一次记录是 ${lastMealDate}。把食物照片或描述发给 AI，它会估算营养并记录。`, `Last meal logged on ${lastMealDate}. Send food photos or descriptions to the AI to log them.`)
              : tr(language, '把食物照片或描述发给 AI，它会估算营养并记录。', 'Send food photos or descriptions to the AI to log them.')} />
        </Card>
      ) : (
        <>
          {/* 重点：哪里不足、哪里超标 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`rounded-2xl p-5 border ${issues.length ? 'bg-red-50/50 border-red-100' : 'bg-emerald-50/50 border-emerald-100'}`}>
              <div className="flex items-center gap-2 font-bold text-gray-800 mb-3">
                {issues.length ? <AlertTriangle size={18} className="text-red-500" /> : <CheckCircle2 size={18} className="text-emerald-500" />}
                {issues.length ? tr(language, `需要调整（${issues.length}）`, `Needs attention (${issues.length})`) : tr(language, '全部在目标范围内', 'Everything on target')}
              </div>
              <div className="space-y-2.5">
                {issues.map(r => {
                  const meta = NUTRIENT_META[r.key];
                  const t = r.status === 'high' ? r.target?.max : r.target?.min;
                  const diff = r.value !== null && t !== undefined ? Math.abs(r.value - t) : null;
                  return (
                    <div key={r.key} className="flex items-start gap-2 text-sm">
                      <StatusPill status={r.status}>{statusLabel(language, r.status, meta.kind)}</StatusPill>
                      <div>
                        <span className="font-bold text-gray-800">{lbl(language, meta.label)}</span>
                        <span className="text-gray-600"> {formatNum(r.value, meta.decimals)} {meta.unit}</span>
                        {diff !== null && <span className="text-gray-500"> · {r.status === 'high' ? tr(language, '多了', 'over by') : tr(language, '少了', 'short by')} {formatNum(diff, meta.decimals)} {meta.unit}</span>}
                        <div className="text-[11px] text-gray-500">{lbl(language, meta.why)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="rounded-2xl p-5 border bg-white border-gray-100 shadow-sm">
              <div className="font-bold text-gray-800 mb-3">{tr(language, '热量与宏量营养素', 'Calories & macros')}</div>
              <div className="flex items-center gap-4">
                {macro && (
                  <div className="w-28 h-28 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie isAnimationActive={false} data={macro} dataKey="value" innerRadius={30} outerRadius={52} paddingAngle={2} stroke="none">
                          {macro.map(m => <Cell key={m.key} fill={MACRO_COLORS[m.key as keyof typeof MACRO_COLORS]} />)}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
                <div className="flex-1 space-y-1.5 text-sm">
                  {(() => {
                    const cal = summary.rows.find(r => r.key === 'calories')!;
                    return (
                      <div>
                        <div className="text-xs text-gray-500">{tr(language, '热量（每日平均）', 'Calories (daily avg)')}</div>
                        <div><b className="text-lg text-gray-800">{formatNum(cal.value, 0)}</b> <span className="text-xs text-gray-400 whitespace-nowrap">/ {formatTarget(calTarget)} kcal</span></div>
                      </div>
                    );
                  })()}
                  {macro?.map(m => (
                    <div key={m.key} className="flex justify-between items-center text-xs">
                      <span className="flex items-center gap-1.5 text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: MACRO_COLORS[m.key as keyof typeof MACRO_COLORS] }} />{m.name}</span>
                      <span className="text-gray-700 font-bold">{Math.round(m.pct)}%</span>
                    </div>
                  ))}
                  <div className="text-[11px] text-gray-400 pt-1">{tr(language, '建议约 蛋白质 30% · 碳水 35% · 脂肪 35%（Evolt 报告）', 'Suggested ≈ protein 30% · carbs 35% · fat 35% (Evolt report)')}</div>
                </div>
              </div>
              {goodOnes.length > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-50 text-xs text-gray-500">
                  <span className="text-emerald-600 font-bold">{tr(language, '达标：', 'On target: ')}</span>
                  {goodOnes.map(r => lbl(language, NUTRIENT_META[r.key].label)).join('、')}
                </div>
              )}
            </div>
          </div>

          {/* 每日热量 / 蛋白质 */}
          {multiDay && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card title={weekly ? tr(language, '每周平均热量', 'Weekly avg calories') : tr(language, '每日热量', 'Daily calories')}>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartDays} margin={{ top: 5, right: 5, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                      <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 10 }} />
                      {calTarget?.min !== undefined && calTarget?.max !== undefined && <ReferenceArea y1={calTarget.min} y2={calTarget.max} {...AREA_STYLE} />}
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v} kcal`, tr(language, '热量', 'Calories')]} labelFormatter={(d: string) => d} />
                      <Bar isAnimationActive={false} dataKey="calories" radius={[4, 4, 0, 0]} maxBarSize={22}>
                        {chartDays.map(d => (
                          <Cell key={d.date} fill={d.calories !== null && calTarget?.max !== undefined && d.calories > calTarget.max ? '#ef4444' : d.calories !== null && calTarget?.min !== undefined && d.calories < calTarget.min ? '#f59e0b' : '#10b981'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="text-[11px] text-gray-400 mt-1">{tr(language, '绿色带 = 目标区间；红 = 超标，黄 = 不足', 'Green band = target; red = over, amber = under')}</div>
              </Card>
              <Card title={weekly ? tr(language, '每周平均蛋白质', 'Weekly avg protein') : tr(language, '每日蛋白质', 'Daily protein')}>
                {chartDays.every(d => d.proteinG === null) ? (
                  <div className="h-56 flex items-center justify-center text-sm text-gray-400 border-2 border-dashed border-gray-100 rounded-xl text-center px-4">
                    {tr(language, '这段时间的饮食记录没有蛋白质数据。', 'No protein data in this period.')}
                  </div>
                ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartDays} margin={{ top: 5, right: 5, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                      <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 10 }} />
                      {proTarget?.min !== undefined && <ReferenceLine y={proTarget.min} stroke="#2563eb" strokeDasharray="5 4" />}
                      <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v} g`, tr(language, '蛋白质', 'Protein')]} />
                      <Bar isAnimationActive={false} dataKey="proteinG" radius={[4, 4, 0, 0]} maxBarSize={22}>
                        {chartDays.map(d => (
                          <Cell key={d.date} fill={d.proteinG !== null && proTarget?.min !== undefined && d.proteinG < proTarget.min ? '#f59e0b' : '#2563eb'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                )}
                <div className="text-[11px] text-gray-400 mt-1">{tr(language, `虚线 = 最低目标 ${proTarget?.min ?? '–'} g；黄 = 不足`, `Dashed = minimum ${proTarget?.min ?? '–'} g; amber = under`)}</div>
              </Card>
            </div>
          )}

          {/* 全部营养素 */}
          <Card title={tr(language, multiDay ? '营养素（每日平均 vs 目标）' : '营养素（当天总量 vs 目标）', multiDay ? 'Nutrients (daily average vs target)' : 'Nutrients (day total vs target)')}
            icon={<Utensils size={18} className="text-orange-500" />}>
            <NutrientTable rows={summary.rows} language={language} multiDay={multiDay} coverage={summary.coverage} />
            <div className="text-[11px] text-gray-400 flex gap-1.5 mt-3 leading-relaxed">
              <Info size={14} className="shrink-0 mt-0.5" />
              {tr(language,
                '营养数值多数由 AI 从照片或描述估算，误差约 ±15–25%。「没有记录」表示这些餐没有估算该营养素，不代表吃了 0。目标可以请 AI 用 set_nutrition_goals 调整。',
                'Most values are AI estimates from photos or descriptions (±15–25%). "Not logged" means the meals did not include that nutrient, not zero. Ask the AI to adjust targets with set_nutrition_goals.')}
            </div>
          </Card>

          {/* 饮食记录 */}
          <Card title={tr(language, '饮食记录', 'Meal log')}>
            <div className="space-y-5">
              {dayMeals.slice(0, shownDays).map(d => (
                <div key={d.date}>
                  <div className="flex justify-between items-baseline mb-2">
                    <span className="text-sm font-bold text-gray-700">{d.date}</span>
                    <span className="text-xs text-gray-500">
                      {d.recorded.has('calories') && <>{Math.round(d.totals.calories)} kcal</>}
                      {d.recorded.has('proteinG') && <> · P {Math.round(d.totals.proteinG)}g</>}
                      {d.recorded.has('waterMl') && <> · <Droplets size={11} className="inline -mt-0.5" /> {d.totals.waterMl} ml</>}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {[...d.meals].sort((a, b) => (a.time ?? a.recordedAt ?? '').localeCompare(b.time ?? b.recordedAt ?? '')).map(m => (
                      <div key={m.id} className="flex gap-3 items-start bg-gray-50 rounded-xl px-3 py-2 border border-gray-100">
                        <span className="text-[10px] font-bold text-gray-500 bg-white border border-gray-200 rounded px-1.5 py-0.5 mt-0.5 whitespace-nowrap">
                          {lbl(language, MEAL_TYPE_LABEL[m.mealType] ?? { zh: m.mealType, en: m.mealType })}{m.time ? ` ${m.time}` : ''}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-gray-800 font-medium">{m.description}{m.estimated && <span className="text-[10px] text-gray-400 ml-1">{tr(language, '（估算）', '(est.)')}</span>}</div>
                          <div className="text-[11px] text-gray-500 flex flex-wrap gap-x-2.5">
                            {(['calories', 'proteinG', 'carbsG', 'fatG', 'saturatedFatG', 'fiberG', 'sodiumMg'] as const).filter(k => hasValue(m, k)).map(k => (
                              <span key={k}>{lbl(language, NUTRIENT_META[k].label)} {formatNum(m[k], NUTRIENT_META[k].decimals)}{NUTRIENT_META[k].unit === 'kcal' ? ' kcal' : NUTRIENT_META[k].unit}</span>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {dayMeals.length > shownDays && (
              <button onClick={() => setShownDays(n => n + 14)} className="mt-4 w-full py-2 text-xs font-bold text-blue-600 bg-blue-50 rounded-xl hover:bg-blue-100">
                {tr(language, `显示更多（还有 ${dayMeals.length - shownDays} 天）`, `Show more (${dayMeals.length - shownDays} more days)`)}
              </button>
            )}
          </Card>
        </>
      )}
    </div>
  );
};

export default NutritionTab;
