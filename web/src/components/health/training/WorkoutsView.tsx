import React, { useMemo, useState } from 'react';
import { Dumbbell, Clock, Flame, HeartPulse, AlertTriangle, ChevronRight, Loader2, GitMerge } from 'lucide-react';
import { Language } from '../../../types';
import type { Workout } from '../../../healthTypes';
import { useAppContext } from '../../../AppContext';
import { workoutType } from '../../../utils/healthAnalytics';
import { workoutSources, findDuplicatePairs, mergeWorkoutPair, setTotalKg, setWeightLabel } from '../../../utils/training';
import { trainingService } from '../../../services/trainingService';
import { Card, tr, lbl, EmptyState } from '../healthUi';
import { SourceBadge, Sheet, MUSCLE_LABELS } from './trainingUi';

const setCount = (w: Workout) => (w.exercises ?? []).reduce((n, e) => n + (e.sets ?? []).length, 0);

const WorkoutStats: React.FC<{ w: Workout }> = ({ w }) => (
  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
    <span className="flex items-center gap-1"><Clock size={13} className="text-gray-400" /><b>{w.durationMin}</b> min</span>
    {w.activeKcal !== undefined && <span className="flex items-center gap-1"><Flame size={13} className="text-orange-500" /><b>{w.activeKcal}</b> kcal</span>}
    {(w.avgHeartRate || w.maxHeartRate) && (
      <span className="flex items-center gap-1"><HeartPulse size={13} className="text-red-500" />
        {w.avgHeartRate ? <b>{w.avgHeartRate}</b> : null}{w.avgHeartRate && w.maxHeartRate ? ' / ' : ''}{w.maxHeartRate ? <>{w.maxHeartRate} max</> : null}
      </span>
    )}
  </div>
);

/** 一笔运动的每个动作、每一组 */
const WorkoutDetail: React.FC<{ w: Workout; language: Language; onClose: () => void }> = ({ w, language, onClose }) => {
  const zh = language === Language.ZH;
  const t = workoutType(w.type);
  return (
    <Sheet onClose={onClose} title={
      <div>
        <div>{w.name || lbl(language, t.label)}</div>
        <div className="text-xs font-normal text-gray-500 mt-0.5">{w.date}{w.startTime ? ` · ${w.startTime}${w.endTime ? `–${w.endTime}` : ''}` : ''} · {lbl(language, t.label)}</div>
      </div>
    }>
      <div className="flex flex-wrap items-center gap-2">
        {workoutSources(w).map(s => <SourceBadge key={s} source={s} language={language} />)}
        <WorkoutStats w={w} />
      </div>
      {(w.exercises ?? []).length === 0 && (
        <div className="text-sm text-gray-400">{tr(language, '这笔没有逐组记录。', 'No per-set log for this workout.')}</div>
      )}
      {(w.exercises ?? []).map((ex, i) => {
        const sets = ex.sets ?? [];
        const showRpe = sets.some(s => s.rpe !== undefined);
        return (
          <div key={i} className="rounded-xl border border-gray-100 overflow-hidden">
            <div className="px-3 py-2 bg-gray-50 flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-bold text-gray-800 text-sm">{ex.name}{ex.nameZh ? <span className="text-gray-500 font-medium"> · {ex.nameZh}</span> : null}</span>
              <span className="text-[11px] text-gray-400">
                {[ex.muscleGroup && lbl(language, MUSCLE_LABELS[ex.muscleGroup] ?? { zh: ex.muscleGroup, en: ex.muscleGroup }), ex.equipment].filter(Boolean).join(' · ')}
              </span>
            </div>
            {sets.length > 0 && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] text-gray-400 text-left">
                    <th className="px-3 py-1 font-medium w-10">{tr(language, '组', 'Set')}</th>
                    <th className="px-2 py-1 font-medium">{tr(language, '重量', 'Weight')}</th>
                    <th className="px-2 py-1 font-medium text-right">{tr(language, '次数', 'Reps')}</th>
                    {showRpe && <th className="px-3 py-1 font-medium text-right">RPE</th>}
                  </tr>
                </thead>
                <tbody>
                  {sets.map((s, j) => {
                    const warm = s.type === 'warmup';
                    const total = setTotalKg(s);
                    return (
                      <tr key={j} className={`border-t border-gray-50 ${warm ? 'text-gray-400' : 'text-gray-800'}`}>
                        <td className="px-3 py-1.5 font-bold">{warm ? tr(language, '热', 'W') : s.setNo ?? j + 1}</td>
                        <td className="px-2 py-1.5">
                          {setWeightLabel(s, zh)}
                          {s.weight !== undefined && total !== undefined && (s.perSide || s.barKg || s.unit === 'lb') && (
                            <span className="text-[11px] text-gray-400"> = {total} kg</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right font-bold">{s.reps ?? (s.durationSec !== undefined ? `${s.durationSec}s` : '—')}</td>
                        {showRpe && <td className="px-3 py-1.5 text-right">{s.rpe ?? ''}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {ex.notes && <div className="px-3 py-2 text-xs text-gray-500 border-t border-gray-50">{ex.notes}</div>}
          </div>
        );
      })}
      {w.notes && <div className="text-xs text-gray-500 bg-gray-50 rounded-lg p-3">{w.notes}</div>}
    </Sheet>
  );
};

const FIELD_LABELS: Record<string, { zh: string; en: string }> = {
  type: { zh: '类型', en: 'Type' }, name: { zh: '名称', en: 'Name' }, source: { zh: '来源', en: 'Source' },
  startTime: { zh: '开始', en: 'Start' }, endTime: { zh: '结束', en: 'End' }, durationMin: { zh: '时长', en: 'Duration' },
  activeKcal: { zh: '活动卡路里', en: 'Active kcal' }, totalKcal: { zh: '总卡路里', en: 'Total kcal' },
  avgHeartRate: { zh: '平均心率', en: 'Avg HR' }, minHeartRate: { zh: '最低心率', en: 'Min HR' }, maxHeartRate: { zh: '最高心率', en: 'Max HR' },
};

/** 合并预览：先看结果和冲突，确认才写入 */
const MergeDialog: React.FC<{ a: Workout; b: Workout; language: Language; onClose: () => void; onMerged: () => void }> =
  ({ a, b, language, onClose, onMerged }) => {
    const { showNotification } = useAppContext();
    const [useSecondaryFor, setUseSecondaryFor] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);
    const { merged, conflicts } = useMemo(() => mergeWorkoutPair(a, b, useSecondaryFor), [a, b, useSecondaryFor]);
    const toggle = (field: string) => setUseSecondaryFor(f => (f.includes(field) ? f.filter(x => x !== field) : [...f, field]));

    const confirm = async () => {
      setSaving(true);
      try {
        await trainingService.mergeWorkouts(a, b, useSecondaryFor);
        showNotification('success', tr(language, '已合并成一笔', 'Merged into one workout'));
        onMerged();
      } catch (e: any) {
        showNotification('error', e?.message === 'PRIVACY_KEY_REQUIRED'
          ? tr(language, '请先在设置里输入隐私密钥', 'Enter your privacy key in Settings first')
          : tr(language, `合并失败：${e?.message ?? e}`, `Merge failed: ${e?.message ?? e}`));
        setSaving(false);
      }
    };

    const Side: React.FC<{ w: Workout; label: string }> = ({ w, label }) => (
      <div className="rounded-xl border border-gray-100 p-3 bg-gray-50/50 min-w-0">
        <div className="text-[11px] font-bold text-gray-400 mb-1">{label}</div>
        <div className="text-sm font-bold text-gray-800 truncate">{w.name || w.type}</div>
        <div className="text-xs text-gray-500">{w.startTime ?? '—'} · {(w.exercises ?? []).length} {tr(language, '个动作', 'exercises')} · {setCount(w)} {tr(language, '组', 'sets')}</div>
        <div className="mt-1"><WorkoutStats w={w} /></div>
      </div>
    );

    return (
      <Sheet onClose={onClose} title={tr(language, '合并重复的运动', 'Merge duplicate workouts')} footer={
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-600">{tr(language, '取消', 'Cancel')}</button>
          <button onClick={confirm} disabled={saving} className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <GitMerge size={16} />}{tr(language, '确认合并', 'Merge')}
          </button>
        </div>
      }>
        <div className="grid grid-cols-2 gap-2">
          <Side w={a} label={tr(language, '保留（A）', 'Keep (A)')} />
          <Side w={b} label={tr(language, '合并后删除（B）', 'Merged in, then removed (B)')} />
        </div>
        {conflicts.filter(c => c.primary !== undefined).length > 0 && (
          <div>
            <div className="text-xs font-bold text-gray-500 mb-1.5">{tr(language, '两笔不一样的地方，选要保留哪个：', 'These differ — pick which to keep:')}</div>
            <div className="space-y-1.5">
              {conflicts.filter(c => c.primary !== undefined).map(c => (
                <div key={c.field} className="flex items-center gap-2 text-sm">
                  <span className="w-20 shrink-0 text-gray-500 text-xs">{FIELD_LABELS[c.field] ? lbl(language, FIELD_LABELS[c.field]) : c.field}</span>
                  {[false, true].map(useB => {
                    const value = String(useB ? c.secondary : c.primary);
                    const active = useSecondaryFor.includes(c.field) === useB;
                    return (
                      <button key={String(useB)} onClick={() => active || toggle(c.field)}
                        className={`flex-1 min-w-0 truncate px-2 py-1 rounded-lg border text-xs font-bold ${active ? 'bg-blue-50 border-blue-300 text-blue-700' : 'bg-white border-gray-200 text-gray-500'}`}>
                        {useB ? 'B' : 'A'}: {value}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}
        {conflicts.filter(c => c.note).map(c => <div key={c.field} className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{c.note}</div>)}
        <div>
          <div className="text-xs font-bold text-gray-500 mb-1.5">{tr(language, '合并结果', 'Result')}</div>
          <Side w={merged} label={merged.date} />
        </div>
        <p className="text-[11px] text-gray-400">{tr(language, '两笔原始记录会先备份，再写入合并结果。', 'Both originals are archived before the merge is written.')}</p>
      </Sheet>
    );
  };

const WorkoutsView: React.FC<{ workouts: Workout[]; language: Language; range: { start: string; end: string }; onChanged: () => void }> =
  ({ workouts, language, range, onChanged }) => {
    const [open, setOpen] = useState<Workout | null>(null);
    const [merging, setMerging] = useState<{ a: Workout; b: Workout } | null>(null);
    const list = useMemo(() => workouts.filter(w => w.date >= range.start && w.date <= range.end), [workouts, range]);
    const duplicates = useMemo(() => findDuplicatePairs(list), [list]);
    const dupIds = new Set(duplicates.flatMap(d => [d.withExercises.id, d.withCalories.id]));

    // 按日期分组
    const byDate = useMemo(() => {
      const m = new Map<string, Workout[]>();
      for (const w of list) m.set(w.date, [...(m.get(w.date) ?? []), w]);
      return [...m.entries()];
    }, [list]);

    if (!list.length) {
      return <Card><EmptyState icon={<Dumbbell size={28} />} title={tr(language, '这段时间没有运动记录', 'No workouts in this period')}
        hint={tr(language, '在健身房跟 Claude 说「今天练什么」，每组会自动记录在这里。', 'Ask Claude "what should I train today" at the gym — every set lands here.')} /></Card>;
    }

    return (
      <div className="space-y-4">
        {duplicates.map(d => (
          <div key={`${d.withExercises.id}-${d.withCalories.id}`} className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl p-3">
            <AlertTriangle size={18} className="text-amber-600 shrink-0" />
            <div className="flex-1 min-w-0 text-xs text-amber-800">
              <b>{d.date}</b> {tr(language, '可能重复：', 'may be duplicated: ')}「{d.withExercises.name || d.withExercises.type}」{tr(language, '有组数没卡路里，', 'has sets but no calories, ')}「{d.withCalories.name || d.withCalories.type}」{tr(language, '有卡路里没组数', 'has calories but no sets')}
            </div>
            <button onClick={() => setMerging({ a: d.withExercises, b: d.withCalories })} className="shrink-0 text-xs font-bold bg-white border border-amber-300 text-amber-700 px-2.5 py-1.5 rounded-lg">
              {tr(language, '预览合并', 'Preview')}
            </button>
          </div>
        ))}

        {byDate.map(([date, ws]) => (
          <div key={date}>
            <div className="text-xs font-bold text-gray-400 mb-1.5 px-1">{date}</div>
            <div className="space-y-2">
              {ws.map(w => {
                const t = workoutType(w.type);
                const sets = setCount(w);
                const groups = [...new Set((w.exercises ?? []).map(e => e.muscleGroup).filter(Boolean))] as string[];
                return (
                  <button key={w.id} onClick={() => setOpen(w)}
                    className={`w-full text-left bg-white rounded-xl border p-3 flex items-center gap-3 active:bg-gray-50 ${dupIds.has(w.id) ? 'border-amber-300' : 'border-gray-100'}`}>
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0" style={{ background: t.color }}><Dumbbell size={18} /></div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-gray-800 text-sm truncate">{w.name || lbl(language, t.label)}</span>
                        {workoutSources(w).map(s => <SourceBadge key={s} source={s} language={language} />)}
                      </div>
                      <div className="text-[11px] text-gray-500 mt-0.5">
                        {w.startTime ? `${w.startTime} · ` : ''}{lbl(language, t.label)}
                        {groups.length ? ` · ${groups.map(g => lbl(language, MUSCLE_LABELS[g] ?? { zh: g, en: g })).join('、')}` : ''}
                        {sets ? ` · ${(w.exercises ?? []).length} ${tr(language, '个动作', 'exercises')} ${sets} ${tr(language, '组', 'sets')}` : ''}
                      </div>
                      <div className="mt-1"><WorkoutStats w={w} /></div>
                    </div>
                    <ChevronRight size={16} className="text-gray-300 shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {open && <WorkoutDetail w={open} language={language} onClose={() => setOpen(null)} />}
        {merging && <MergeDialog a={merging.a} b={merging.b} language={language} onClose={() => setMerging(null)} onMerged={() => { setMerging(null); onChanged(); }} />}
      </div>
    );
  };

export default WorkoutsView;
