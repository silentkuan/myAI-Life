// 训练记录的计算。规则和 myai-life-mcp 的 workouts.ts / training.ts 保持一致，
// 两边任何一边改了都要同步（每组总重、来源推断、重复判断、合并方式）
import type { Workout, WorkoutSet, Exercise, WorkoutSource } from '../healthTypes';

const LB_TO_KG = 0.45359237;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** 每组总重（kg）：每边重量 ×2、磅换公斤、加杠重；没有 weight 的旧记录直接用 weightKg */
export function setTotalKg(set: WorkoutSet): number | undefined {
  if (set.weight === undefined) return set.weightKg;
  const each = set.unit === 'lb' ? set.weight * LB_TO_KG : set.weight;
  return round((set.perSide ? each * 2 : each) + (set.barKg ?? 0));
}

/** 显示用的重量：照用户说的写，例如「20 kg/边 + 杆 20」「25 lb」 */
export function setWeightLabel(set: WorkoutSet, zh: boolean): string {
  if (set.weight === undefined) return set.weightKg !== undefined ? `${set.weightKg} kg` : '—';
  const unit = set.unit ?? 'kg';
  let s = `${set.weight} ${unit}`;
  if (set.perSide) s += zh ? '/边' : '/side';
  if (set.barKg) s += zh ? ` + 杆 ${set.barKg}` : ` + ${set.barKg} bar`;
  return s;
}

export function workoutSources(w: Pick<Workout, 'source' | 'sources'>): WorkoutSource[] {
  if (w.sources?.length) return w.sources;
  return [w.source === 'apple_watch' ? 'apple-watch-screenshot' : 'manual'];
}

const TYPE_FAMILIES: string[][] = [
  ['strength', 'functional', 'core', 'hiit'],
  ['stair_stepper'],
  ['walking', 'hiking'],
  ['running'],
  ['cycling', 'indoor_cycling'],
];
export const typesCompatible = (a: string, b: string) => a === b || TYPE_FAMILIES.some(f => f.includes(a) && f.includes(b));

const hasExercises = (w: Workout) => (w.exercises ?? []).length > 0;
const hasKcal = (w: Workout) => (w.activeKcal ?? 0) > 0 || (w.totalKcal ?? 0) > 0;

/** 疑似重复：同一天，一笔有动作没卡路里，另一笔有卡路里没动作 */
export function findDuplicatePairs(workouts: Workout[]): { date: string; withExercises: Workout; withCalories: Workout }[] {
  const pairs: { date: string; withExercises: Workout; withCalories: Workout }[] = [];
  for (const a of workouts) {
    if (!hasExercises(a) || hasKcal(a)) continue;
    for (const b of workouts) {
      if (b.id === a.id || b.date !== a.date || hasExercises(b) || !hasKcal(b) || !typesCompatible(a.type, b.type)) continue;
      pairs.push({ date: a.date, withExercises: a, withCalories: b });
    }
  }
  return pairs;
}

const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const MERGE_SCALAR_FIELDS = [
  'type', 'name', 'source', 'startTime', 'endTime', 'durationMin', 'activeKcal', 'totalKcal', 'avgHeartRate',
  'minHeartRate', 'maxHeartRate', 'distanceKm', 'elevationM', 'avgPace', 'effort',
] as const;

// A coach-logged workout starts with durationMin 0 as a placeholder — it is not a measured value
const isBlank = (field: string, v: unknown) => v === undefined || v === null || (field === 'durationMin' && v === 0);

export type MergeConflict = { field: string; primary?: unknown; secondary?: unknown; kept?: unknown; note?: string };

const setKey = (s: WorkoutSet) => [s.type ?? '', setTotalKg(s) ?? '', s.reps ?? '', s.durationSec ?? ''].join('|');

/** 把 secondary 合并进 primary；两边都有而且不同的字段列为冲突，默认保留 primary */
export function mergeWorkoutPair(primary: Workout, secondary: Workout, useSecondaryFor: string[] = []) {
  const conflicts: MergeConflict[] = [];
  const merged: Workout = { ...primary };
  const m = merged as unknown as Record<string, unknown>;
  const p0 = primary as unknown as Record<string, unknown>;
  const s0 = secondary as unknown as Record<string, unknown>;

  for (const field of MERGE_SCALAR_FIELDS) {
    const p = p0[field], s = s0[field];
    if (isBlank(field, s)) continue;
    if (isBlank(field, p)) { m[field] = s; continue; }
    if (p !== s) {
      const kept = useSecondaryFor.includes(field) ? s : p;
      m[field] = kept;
      conflicts.push({ field, primary: p, secondary: s, kept });
    }
  }

  if (primary.notes && secondary.notes && primary.notes !== secondary.notes) {
    merged.notes = `${primary.notes} / ${secondary.notes}`;
    conflicts.push({ field: 'notes', note: '两笔都有备注，已合并成一段' });
  } else {
    merged.notes = primary.notes ?? secondary.notes;
  }

  const exercises: Exercise[] = (primary.exercises ?? []).map(e => ({ ...e, sets: [...(e.sets ?? [])] }));
  for (const ex of secondary.exercises ?? []) {
    const target = exercises.find(e => slug(e.name) === slug(ex.name));
    if (!target) { exercises.push({ ...ex, sets: [...(ex.sets ?? [])] }); continue; }
    const seen = new Set((target.sets ?? []).map(setKey));
    const extra = (ex.sets ?? []).filter(s => !seen.has(setKey(s)));
    if (extra.length && target.sets?.length) {
      conflicts.push({ field: `exercises.${ex.name}`, note: `两笔都有这个动作的组数，已合并（另加 ${extra.length} 组）并重新编号` });
    }
    target.sets = [...(target.sets ?? []), ...extra].map((s, i) => ({ ...s, setNo: i + 1 }));
    target.nameZh ??= ex.nameZh;
    target.equipment ??= ex.equipment;
    target.muscleGroup ??= ex.muscleGroup;
  }
  if (exercises.length) merged.exercises = exercises;

  merged.sources = [...new Set([...workoutSources(primary), ...workoutSources(secondary)])];
  const pc = primary.createdAt ?? '', sc = secondary.createdAt ?? '';
  merged.createdAt = pc && sc ? (pc < sc ? pc : sc) : pc || sc || undefined;
  merged.updatedAt = new Date().toISOString();
  return { merged, conflicts };
}

export type ExerciseSession = { date: string; workoutId: string; best: number; repsAtBest: number; volume: number; isPR: boolean };

/** 每个动作每次训练的最佳重量（正式组优先）和训练量，旧到新；isPR 标出当时刷新纪录的那几次 */
export function exerciseSessions(workouts: Workout[]): Record<string, { label: string; sessions: ExerciseSession[] }> {
  const out: Record<string, { label: string; sessions: ExerciseSession[] }> = {};
  const sorted = [...workouts].sort((a, b) => `${a.date} ${a.startTime ?? ''}`.localeCompare(`${b.date} ${b.startTime ?? ''}`));
  for (const w of sorted) {
    for (const ex of w.exercises ?? []) {
      const sets = ex.sets ?? [];
      if (!sets.length) continue;
      const working = sets.filter(s => s.type !== 'warmup');
      const counted = working.length ? working : sets;
      let best = 0, repsAtBest = 0, volume = 0;
      for (const s of counted) {
        const kg = setTotalKg(s) ?? 0;
        volume += kg * (s.reps ?? 0);
        if (kg > best) { best = kg; repsAtBest = s.reps ?? 0; }
      }
      if (best <= 0 && volume <= 0) continue;
      const key = slug(ex.name) || ex.name;
      const entry = (out[key] ??= { label: ex.nameZh ? `${ex.name} · ${ex.nameZh}` : ex.name, sessions: [] });
      const prevBest = Math.max(0, ...entry.sessions.map(x => x.best));
      entry.sessions.push({ date: w.date, workoutId: w.id, best, repsAtBest, volume: Math.round(volume), isPR: best > prevBest });
    }
  }
  return out;
}
