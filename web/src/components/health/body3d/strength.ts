// Strength per muscle group for the 3D body map's training view: how heavy the user lifts
// (estimated 1RM vs body weight, against common strength standards), whether it is going up,
// and how many working sets each group got in the chosen window.
import type { Workout } from '../../../healthTypes';
import { setTotalKg } from '../../../utils/training';

// Level boundaries as estimated 1RM ÷ body weight (men), from common strength-standard tables:
// beginner, novice, intermediate, advanced, elite. Dumbbell lifts are per dumbbell.
// Machine numbers are rougher: stacks and plate machines differ between brands.
interface Standard { re: RegExp; group: string; t: [number, number, number, number, number]; machine?: boolean }
const STANDARDS: Standard[] = [
  { re: /incline.*dumbbell|dumbbell.*incline/, group: 'chest', t: [0.15, 0.3, 0.45, 0.65, 0.85] },
  { re: /dumbbell.*(bench|chest) press/, group: 'chest', t: [0.2, 0.35, 0.5, 0.75, 1.0] },
  { re: /incline.*bench/, group: 'chest', t: [0.4, 0.65, 1.0, 1.4, 1.75] },
  { re: /bench press/, group: 'chest', t: [0.5, 0.75, 1.25, 1.75, 2.0] },
  { re: /chest press|plate.loaded press/, group: 'chest', t: [0.4, 0.75, 1.1, 1.5, 2.0], machine: true },
  { re: /reverse pec deck|rear delt/, group: 'shoulders', t: [0.15, 0.35, 0.6, 0.9, 1.25], machine: true },
  { re: /fly|pec deck/, group: 'chest', t: [0.2, 0.45, 0.8, 1.2, 1.65], machine: true },
  { re: /dumbbell.*(shoulder|overhead) press/, group: 'shoulders', t: [0.15, 0.25, 0.4, 0.55, 0.75] },
  { re: /overhead press|military press|shoulder press/, group: 'shoulders', t: [0.35, 0.55, 0.8, 1.05, 1.35] },
  { re: /dumbbell.*lateral raise/, group: 'shoulders', t: [0.05, 0.1, 0.2, 0.3, 0.45] },
  { re: /lateral raise/, group: 'shoulders', t: [0.1, 0.25, 0.45, 0.7, 1.0], machine: true },
  { re: /pulldown|pull.down/, group: 'back', t: [0.5, 0.75, 1.0, 1.5, 1.75], machine: true },
  { re: /row/, group: 'back', t: [0.5, 0.75, 1.0, 1.5, 1.75] },
  { re: /romanian deadlift|\brdl\b/, group: 'legs', t: [0.6, 1.0, 1.4, 1.9, 2.4] },
  { re: /deadlift/, group: 'legs', t: [1.0, 1.5, 2.0, 2.5, 3.0] },
  { re: /hack squat/, group: 'legs', t: [0.75, 1.25, 1.75, 2.5, 3.25], machine: true },
  { re: /goblet squat/, group: 'legs', t: [0.2, 0.35, 0.55, 0.8, 1.0] },
  { re: /squat/, group: 'legs', t: [0.75, 1.25, 1.5, 2.25, 2.75] },
  { re: /leg press/, group: 'legs', t: [1.0, 2.0, 3.0, 4.25, 5.5], machine: true },
  { re: /leg extension/, group: 'legs', t: [0.5, 0.75, 1.25, 1.75, 2.5], machine: true },
  { re: /leg curl/, group: 'legs', t: [0.4, 0.6, 0.9, 1.3, 1.75], machine: true },
  { re: /hip thrust|glute bridge/, group: 'glutes', t: [0.5, 1.0, 1.75, 2.5, 3.25] },
  { re: /hip abduction/, group: 'glutes', t: [0.5, 0.9, 1.4, 2.0, 2.6], machine: true },
  { re: /hip adduction/, group: 'legs', t: [0.5, 0.9, 1.4, 2.0, 2.6], machine: true },
  { re: /(hammer|dumbbell).*curl|curl.*dumbbell/, group: 'arms', t: [0.1, 0.2, 0.3, 0.45, 0.65] },
  { re: /curl/, group: 'arms', t: [0.2, 0.35, 0.55, 0.8, 1.05], machine: true },
  { re: /pushdown|push.down/, group: 'arms', t: [0.25, 0.5, 0.75, 1.0, 1.5], machine: true },
  { re: /triceps? extension/, group: 'arms', t: [0.1, 0.2, 0.35, 0.55, 0.75] },
];

export const LEVELS: { zh: string; en: string }[] = [
  { zh: '入门以下', en: 'Below beginner' }, { zh: '入门', en: 'Beginner' }, { zh: '初级', en: 'Novice' },
  { zh: '中级', en: 'Intermediate' }, { zh: '进阶', en: 'Advanced' }, { zh: '精英', en: 'Elite' },
];

/** Estimated one-rep max (Epley); reps above 15 say little about max strength */
export const e1rm = (kg: number, reps: number) => (reps <= 1 ? kg : kg * (1 + Math.min(reps, 15) / 30));

/** 0–5 on the standard's scale: 1 = beginner line, 2 = novice … 5 = elite */
function score(ratio: number, t: number[]): number {
  if (ratio < t[0]) return ratio / t[0];
  for (let i = 0; i < t.length - 1; i++) if (ratio < t[i + 1]) return i + 1 + (ratio - t[i]) / (t[i + 1] - t[i]);
  return t.length;
}

export interface LiftStat {
  name: string;
  group: string;
  sessions: number;
  bestKg: number;            // heaviest working set in the window (per dumbbell for dumbbell lifts)
  bestReps: number;
  e1rm: number;              // best estimated 1RM in the window
  ratio?: number;            // e1rm ÷ body weight
  score?: number;
  machine?: boolean;
  trendPct?: number;         // latest sessions vs the first one in the window
}

export interface GroupStrength {
  group: string;
  sets: number;
  score?: number;            // average over lifts that have a standard
  level?: number;            // index into LEVELS
  rel?: number;              // score minus the average of all scored groups (< 0 = weaker than the rest)
  trendPct?: number;
  stalled: string[];         // lifts with 3+ sessions and no gain
  lifts: LiftStat[];
}

export const STRENGTH_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'glutes', 'core'];

export function strengthByGroup(workouts: Workout[], weeks: number, today: string, bodyKg: number | undefined): Record<string, GroupStrength> {
  const from = new Date(Date.parse(today) - weeks * 7 * 86400_000).toISOString().slice(0, 10);
  const groups: Record<string, GroupStrength> = Object.fromEntries(STRENGTH_GROUPS.map(g => [g, { group: g, sets: 0, stalled: [], lifts: [] }]));
  // per lift: e1RM of each session, oldest first
  const lifts = new Map<string, { name: string; std?: Standard; group: string; best: { kg: number; reps: number; e: number }; sessions: number[] }>();
  const sorted = [...workouts].filter(w => w.date >= from && w.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  for (const w of sorted) {
    for (const ex of w.exercises ?? []) {
      const sets = (ex.sets ?? []).filter(s => s.type !== 'warmup');
      if (!sets.length) continue;
      const lname = ex.name.toLowerCase();
      const std = STANDARDS.find(s => s.re.test(lname));
      const group = std?.group ?? ex.muscleGroup ?? 'other';
      (groups[group] ??= { group, sets: 0, stalled: [], lifts: [] }).sets += sets.length;
      let sessionBest = 0, kgAt = 0, repsAt = 0;
      for (const s of sets) {
        const kg = setTotalKg(s) ?? 0;
        if (kg <= 0 || !s.reps) continue;
        const e = e1rm(kg, s.reps);
        if (e > sessionBest) { sessionBest = e; kgAt = kg; repsAt = s.reps; }
      }
      if (sessionBest <= 0) continue;
      const key = lname.replace(/[^a-z0-9]+/g, ' ').trim();
      const entry = lifts.get(key) ?? { name: ex.name, std, group, best: { kg: 0, reps: 0, e: 0 }, sessions: [] };
      entry.sessions.push(sessionBest);
      if (sessionBest > entry.best.e) entry.best = { kg: kgAt, reps: repsAt, e: sessionBest };
      lifts.set(key, entry);
    }
  }
  for (const l of lifts.values()) {
    const ratio = bodyKg ? l.best.e / bodyKg : undefined;
    const n = l.sessions.length;
    const trendPct = n >= 2 ? (Math.max(...l.sessions.slice(-2)) / l.sessions[0] - 1) * 100 : undefined;
    const stat: LiftStat = {
      name: l.name, group: l.group, sessions: n, bestKg: l.best.kg, bestReps: l.best.reps, e1rm: l.best.e,
      ratio, score: ratio !== undefined && l.std ? score(ratio, l.std.t) : undefined, machine: l.std?.machine, trendPct,
    };
    const g = groups[l.group];
    g.lifts.push(stat);
    if (n >= 3 && (trendPct ?? 0) < 2) g.stalled.push(l.name);
  }
  const scored: GroupStrength[] = [];
  for (const g of Object.values(groups)) {
    g.lifts.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.sessions - a.sessions);
    const withScore = g.lifts.filter(l => l.score !== undefined);
    if (withScore.length) {
      g.score = withScore.reduce((s, l) => s + l.score!, 0) / withScore.length;
      g.level = Math.min(5, Math.floor(g.score));
      scored.push(g);
    }
    const withTrend = g.lifts.filter(l => l.trendPct !== undefined);
    if (withTrend.length) g.trendPct = withTrend.reduce((s, l) => s + l.trendPct!, 0) / withTrend.length;
  }
  if (scored.length) {
    const mean = scored.reduce((s, g) => s + g.score!, 0) / scored.length;
    for (const g of scored) g.rel = g.score! - mean;
  }
  return groups;
}
