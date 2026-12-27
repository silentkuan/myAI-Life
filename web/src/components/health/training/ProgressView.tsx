import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { TrendingUp, Trophy } from 'lucide-react';
import { Language } from '../../../types';
import type { Workout } from '../../../healthTypes';
import { exerciseSessions } from '../../../utils/training';
import { Card, tr, EmptyState, tooltipStyle, shortDate, Stat } from '../healthUi';

// PR 那一次画成实心金点，其他次是小圆点
const PrDot = (props: any) => {
  const { cx, cy, payload } = props;
  if (cx === undefined || cy === undefined) return null;
  return payload.isPR
    ? <circle cx={cx} cy={cy} r={5} fill="#f59e0b" stroke="#fff" strokeWidth={1.5} />
    : <circle cx={cx} cy={cy} r={2.5} fill="#6366f1" />;
};

/** 选一个动作，看每次的最佳重量和训练量 */
const ProgressView: React.FC<{ workouts: Workout[]; language: Language }> = ({ workouts, language }) => {
  // 用全部记录：PR 要和所有历史比，不受日期筛选影响
  const all = useMemo(() => exerciseSessions(workouts), [workouts]);
  const options = useMemo(() => Object.entries(all)
    .sort((a, b) => b[1].sessions.length - a[1].sessions.length || a[1].label.localeCompare(b[1].label)), [all]);
  const [picked, setPicked] = useState<string>('');
  const key = picked && all[picked] ? picked : options[0]?.[0];

  if (!key) {
    return <Card><EmptyState icon={<TrendingUp size={28} />} title={tr(language, '还没有逐组记录', 'No per-set logs yet')}
      hint={tr(language, '在健身房让 Claude 用 log_set 记下每一组，这里就会出现每个动作的走势。', 'Once Claude logs your sets with log_set, each exercise\'s trend shows up here.')} /></Card>;
  }

  const { label, sessions } = all[key];
  const pr = sessions.reduce((b, s) => (s.best > b.best ? s : b), sessions[0]);
  const last = sessions[sessions.length - 1];
  const first = sessions[0];
  const prCount = sessions.filter(s => s.isPR).length;

  return (
    <div className="space-y-4">
      <select value={key} onChange={e => setPicked(e.target.value)}
        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold text-gray-700 shadow-sm outline-none focus:border-indigo-300">
        {options.map(([k, v]) => <option key={k} value={k}>{v.label}（{v.sessions.length}）</option>)}
      </select>

      <div className="grid grid-cols-3 gap-2">
        <Stat label={tr(language, '最佳重量 PR', 'Best (PR)')} value={`${pr.best} kg`} sub={`× ${pr.repsAtBest} · ${shortDate(pr.date)}`} accent="text-amber-600" />
        <Stat label={tr(language, '上次', 'Last')} value={`${last.best} kg`} sub={`× ${last.repsAtBest} · ${shortDate(last.date)}`} />
        <Stat label={tr(language, '进步', 'Change')} value={`${last.best - first.best >= 0 ? '+' : ''}${Math.round((last.best - first.best) * 10) / 10} kg`}
          sub={tr(language, `${sessions.length} 次 · ${prCount} 次破纪录`, `${sessions.length} sessions · ${prCount} PRs`)}
          accent={last.best >= first.best ? 'text-emerald-600' : 'text-red-600'} />
      </div>

      <Card title={label} icon={<TrendingUp size={18} className="text-indigo-500" />}>
        <div className="h-64 -mx-2">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={sessions} margin={{ top: 5, right: 0, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 10 }} />
              <YAxis yAxisId="kg" tick={{ fontSize: 10 }} domain={['dataMin - 5', 'dataMax + 5']} allowDecimals={false} />
              <YAxis yAxisId="vol" orientation="right" hide />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(d: string) => d}
                formatter={(v: number, name: string, p: any) => name === 'best'
                  ? [`${v} kg × ${p.payload.repsAtBest}${p.payload.isPR ? ' 🏆' : ''}`, tr(language, '最佳重量', 'Best set')]
                  : [`${v.toLocaleString()} kg`, tr(language, '训练量', 'Volume')]} />
              <Bar yAxisId="vol" dataKey="volume" fill="#e0e7ff" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              <Line yAxisId="kg" type="monotone" dataKey="best" stroke="#6366f1" strokeWidth={2} dot={<PrDot />} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-gray-500 mt-2">
          <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-indigo-500 inline-block" />{tr(language, '最佳重量（正式组）', 'Best working set')}</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 bg-indigo-100 rounded-sm inline-block" />{tr(language, '训练量（重量 × 次数）', 'Volume (kg × reps)')}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-amber-500 rounded-full inline-block" />PR</span>
        </div>
      </Card>

      <Card title={tr(language, '每次记录', 'Sessions')}>
        <div className="divide-y divide-gray-50">
          {[...sessions].reverse().map(s => (
            <div key={`${s.workoutId}-${s.date}`} className="flex items-center justify-between py-2 text-sm">
              <span className="text-gray-500">{s.date}</span>
              <span className="flex items-center gap-3">
                <span className="text-xs text-gray-400">{s.volume.toLocaleString()} kg</span>
                <span className="font-bold text-gray-800 w-24 text-right">{s.best} kg × {s.repsAtBest}</span>
                <span className="w-4">{s.isPR && <Trophy size={14} className="text-amber-500" />}</span>
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

export default ProgressView;
