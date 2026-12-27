import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LineChart, Line } from 'recharts';
import { Dumbbell, HeartPulse, CalendarDays, Pill } from 'lucide-react';
import { Language } from '../../types';
import type { HealthData, DailyMetrics } from '../../healthTypes';
import { summarizeWorkouts, workoutType, localToday, addDays, daysBetween, formatNum } from '../../utils/healthAnalytics';
import { Card, tr, lbl, Stat, EmptyState, tooltipStyle, shortDate } from './healthUi';
import { ChipFilter } from './HealthDateFilter';
import { Segmented } from './training/trainingUi';
import WorkoutsView from './training/WorkoutsView';
import ProgressView from './training/ProgressView';
import CoachModesView from './training/CoachModesView';

type View = 'overview' | 'workouts' | 'progress' | 'coach';

// 周一为一周的开始
const weekStart = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(date, -dow);
};

const METRIC_CHARTS: { key: keyof DailyMetrics; label: { zh: string; en: string }; unit: string; color: string }[] = [
  { key: 'weightKg', label: { zh: '体重', en: 'Weight' }, unit: 'kg', color: '#2563eb' },
  { key: 'steps', label: { zh: '步数', en: 'Steps' }, unit: '', color: '#10b981' },
  { key: 'sleepHours', label: { zh: '睡眠', en: 'Sleep' }, unit: 'h', color: '#8b5cf6' },
  { key: 'restingHeartRate', label: { zh: '静息心率', en: 'Resting HR' }, unit: 'bpm', color: '#ef4444' },
  { key: 'activeKcal', label: { zh: '活动卡路里', en: 'Active kcal' }, unit: 'kcal', color: '#f59e0b' },
  { key: 'hrvMs', label: { zh: 'HRV', en: 'HRV' }, unit: 'ms', color: '#06b6d4' },
];

const ActivityTab: React.FC<{ data: HealthData; language: Language; range: { start: string; end: string }; onChanged: () => void }> = ({ data, language, range, onChanged }) => {
  const [view, setView] = useState<View>(() => (sessionStorage.getItem('health_activity_view') as View) || 'overview');
  const pickView = (v: View) => { setView(v); sessionStorage.setItem('health_activity_view', v); };
  const views: { id: View; label: string }[] = [
    { id: 'overview', label: tr(language, '概览', 'Overview') },
    { id: 'workouts', label: tr(language, '训练记录', 'Workouts') },
    { id: 'progress', label: tr(language, '动作进步', 'Progress') },
    { id: 'coach', label: tr(language, '教练模式', 'Coach') },
  ];

  const today = localToday();
  const { start } = range;
  // 「今年」这类范围结束在未来，统计只算到今天
  const end = range.end > today ? today : range.end;
  const [types, setTypes] = useState<string[]>([]);

  const typesUsed = useMemo(() => [...new Set(data.workouts.map(w => w.type))], [data.workouts]);
  const workouts = useMemo(() => data.workouts.filter(w => !types.length || types.includes(w.type)), [data.workouts, types]);
  const s = useMemo(() => summarizeWorkouts(workouts, start, end), [workouts, start, end]);

  // 每周运动分钟（按类型堆叠）；范围太长时只画最后 26 周
  const weekly = useMemo(() => {
    let first = weekStart(start);
    const last = weekStart(end);
    if (daysBetween(first, last) > 25 * 7) first = addDays(last, -25 * 7);
    const weeks: Record<string, Record<string, number>> = {};
    for (let w = first; w <= last; w = addDays(w, 7)) weeks[w] = {};
    for (const wk of workouts) {
      if (wk.date < start || wk.date > end) continue;
      const k = weekStart(wk.date);
      if (weeks[k]) weeks[k][wk.type] = (weeks[k][wk.type] ?? 0) + wk.durationMin;
    }
    return Object.entries(weeks).map(([week, t]) => ({ week, ...t }));
  }, [workouts, start, end]);
  const typesInChart = useMemo(() => [...new Set(s.workouts.map(w => w.type))], [s.workouts]);

  // 日历：范围在 6 周以内就整段显示，否则显示结束日期前的 6 周
  const calendar = useMemo(() => {
    const calStart = daysBetween(start, end) <= 41 ? weekStart(start) : weekStart(addDays(end, -35));
    const cells: { date: string; minutes: number; inRange: boolean }[] = [];
    for (let d = calStart; d <= addDays(weekStart(end), 6); d = addDays(d, 1)) {
      const ws = workouts.filter(w => w.date === d);
      cells.push({ date: d, minutes: ws.reduce((x, w) => x + w.durationMin, 0), inRange: d >= start && d <= end });
    }
    return cells;
  }, [workouts, start, end]);

  const metrics = data.metrics.filter(m => m.date >= start && m.date <= end);
  const supplements = data.supplements.filter(x => x.date >= start && x.date <= end);

  // 平均值只算开始记录之后的天数，避免把还没记录的日子当成没运动
  const firstLogged = data.workouts.length ? data.workouts[data.workouts.length - 1].date : today;
  const trackedDays = Math.max(1, Math.min(s.days, daysBetween(firstLogged > start ? firstLogged : start, end) + 1));
  const trackingStartedLate = trackedDays < s.days;

  // WHO：每周 150–300 分钟中等强度有氧 + 至少 2 天肌力训练
  const weeks = Math.max(1, trackedDays) / 7;
  const weeklyMinutes = s.minutes / weeks;
  const weeklyStrength = s.strengthSessions / weeks;

  const switcher = <Segmented value={view} options={views} onChange={pickView} />;
  if (view === 'workouts') return <div className="space-y-4">{switcher}<WorkoutsView workouts={data.workouts} language={language} range={range} onChanged={onChanged} /></div>;
  if (view === 'progress') return <div className="space-y-4">{switcher}<ProgressView workouts={data.workouts} language={language} /></div>;
  if (view === 'coach') return <div className="space-y-4">{switcher}<CoachModesView language={language} /></div>;

  return (
    <div className="space-y-6">
      {switcher}
      <ChipFilter language={language} selected={types} onChange={setTypes}
        options={typesUsed.map(t => ({ id: t, label: lbl(language, workoutType(t).label), color: workoutType(t).color }))} />

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Stat label={tr(language, '运动次数', 'Sessions')} value={s.sessions} />
        <Stat label={tr(language, '运动天数', 'Active days')} value={`${s.activeDays}/${trackedDays}`}
          sub={trackingStartedLate ? tr(language, `从 ${firstLogged} 开始记录`, `Tracking since ${firstLogged}`) : undefined} />
        <Stat label={tr(language, '总时长', 'Total time')} value={`${Math.floor(s.minutes / 60)}h ${Math.round(s.minutes % 60)}m`} sub={tr(language, `日均 ${Math.round(s.minutes / trackedDays)} 分钟`, `${Math.round(s.minutes / trackedDays)} min/day`)} />
        <Stat label={tr(language, '活动消耗', 'Active energy')} value={`${formatNum(s.kcal, 0)}`} sub="kcal" accent="text-orange-600" />
        <Stat label={tr(language, '每周运动', 'Per week')} value={`${Math.round(weeklyMinutes)} min`}
          sub={trackedDays < 7 ? tr(language, `按 ${trackedDays} 天推算 · WHO 建议 150–300`, `Projected from ${trackedDays}d · WHO 150–300`) : tr(language, 'WHO 建议 150–300', 'WHO: 150–300')} accent={weeklyMinutes >= 150 ? 'text-emerald-600' : 'text-amber-600'} />
        <Stat label={tr(language, '每周重训', 'Strength / week')} value={formatNum(weeklyStrength, 1)}
          sub={tr(language, '建议 ≥ 2 次', 'Aim for ≥ 2')} accent={weeklyStrength >= 2 ? 'text-emerald-600' : 'text-amber-600'} />
      </div>

      {data.workouts.length === 0 ? (
        <Card>
          <EmptyState icon={<Dumbbell size={28} />} title={tr(language, '还没有运动记录', 'No workouts yet')}
            hint={tr(language, '把 Apple Watch 的运动截图发给 AI，或直接告诉它练了什么。', 'Send Apple Watch workout screenshots to the AI, or just tell it what you did.')} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* 日历 */}
            <Card title={tr(language, '运动日历', 'Calendar')} icon={<CalendarDays size={18} className="text-blue-600" />} className="lg:col-span-2">
              <div className="grid grid-cols-7 gap-1.5 text-center">
                {(language === Language.ZH ? ['一', '二', '三', '四', '五', '六', '日'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S']).map((d, i) => (
                  <div key={i} className="text-[10px] font-bold text-gray-400">{d}</div>
                ))}
                {calendar.map(c => {
                  const future = c.date > today || !c.inRange;
                  const intensity = c.minutes === 0 ? 'bg-gray-50 text-gray-400' : c.minutes < 30 ? 'bg-blue-100 text-blue-700' : c.minutes < 60 ? 'bg-blue-300 text-blue-900' : 'bg-blue-600 text-white';
                  return (
                    <div key={c.date} title={c.minutes ? `${c.date}: ${c.minutes} min` : c.date}
                      className={`aspect-square rounded-lg flex flex-col items-center justify-center text-[11px] font-bold ${future ? 'opacity-30 bg-gray-50 text-gray-300' : intensity} ${c.date === today ? 'ring-2 ring-orange-400' : ''}`}>
                      {Number(c.date.slice(8))}
                      {c.minutes > 0 && <span className="text-[8px] font-medium opacity-80">{c.minutes}′</span>}
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-gray-400 mt-3 justify-end">
                <span>0</span><span className="w-3 h-3 rounded bg-blue-100" /><span className="w-3 h-3 rounded bg-blue-300" /><span className="w-3 h-3 rounded bg-blue-600" /><span>60+ min</span>
              </div>
            </Card>

            {/* 每周时长 */}
            <Card title={tr(language, '每周运动时长（分钟）', 'Weekly minutes')} className="lg:col-span-3">
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekly} margin={{ top: 5, right: 5, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                    <XAxis dataKey="week" tickFormatter={shortDate} tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(w: string) => tr(language, `${w} 那周`, `Week of ${w}`)}
                      formatter={(v: number, name: string) => [`${v} min`, lbl(language, workoutType(name).label)]} />
                    <Legend formatter={(name: string) => lbl(language, workoutType(name).label)} wrapperStyle={{ fontSize: 11 }} />
                    {typesInChart.map(t => <Bar isAnimationActive={false} key={t} dataKey={t} stackId="a" fill={workoutType(t).color} maxBarSize={28} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

        </>
      )}

      {/* 日常数据 */}
      {metrics.length > 0 && (
        <Card title={tr(language, '日常身体数据', 'Daily metrics')} icon={<HeartPulse size={18} className="text-red-500" />}>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {METRIC_CHARTS.map(mc => {
              const pts = [...metrics].reverse().filter(m => typeof m[mc.key] === 'number').map(m => ({ date: m.date, v: m[mc.key] as number }));
              if (!pts.length) return null;
              const latest = pts[pts.length - 1];
              const avg = pts.reduce((x, p) => x + p.v, 0) / pts.length;
              return (
                <div key={mc.key} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                  <div className="flex justify-between items-baseline">
                    <span className="text-xs text-gray-500 font-medium">{lbl(language, mc.label)}</span>
                    <span className="text-[11px] text-gray-400">{tr(language, '平均', 'avg')} {formatNum(avg, 1)}</span>
                  </div>
                  <div className="text-lg font-bold text-gray-800">{formatNum(latest.v, 1)} <span className="text-xs text-gray-400 font-normal">{mc.unit}</span></div>
                  {pts.length > 1 && (
                    <div className="h-14">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={pts}>
                          <YAxis hide domain={['dataMin', 'dataMax']} />
                          <Line isAnimationActive={false} type="monotone" dataKey="v" stroke={mc.color} strokeWidth={2} dot={false} />
                          <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${formatNum(v, 1)} ${mc.unit}`, '']} labelFormatter={(_, p: any) => p?.[0]?.payload?.date ?? ''} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* 补充品 */}
      {supplements.length > 0 && (
        <Card title={tr(language, '补充品', 'Supplements')} icon={<Pill size={18} className="text-purple-500" />}>
          <div className="flex flex-wrap gap-2">
            {supplements.map(x => (
              <span key={x.id} className="text-xs bg-purple-50 text-purple-700 border border-purple-100 rounded-lg px-2 py-1">
                {shortDate(x.date)} · <b>{x.name}</b>{x.dose ? ` ${x.dose}` : ''}
              </span>
            ))}
          </div>
        </Card>
      )}

    </div>
  );
};

export default ActivityTab;
