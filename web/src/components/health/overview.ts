// 总览的计算 —— 健康页总览和 Dashboard 健康摘要共用
import { Language } from '../../types';
import type { HealthData, HealthGoal, ScanMetricKey } from '../../healthTypes';
import {
  effectiveTargets, summarizeNutrition, summarizeWorkouts, energyBalance, measuredBalance, balanceTarget, labSeries,
  localToday, addDays, daysBetween, SCAN_METRICS, NUTRIENT_META,
} from '../../utils/healthAnalytics';
import { tr } from './healthUi';

export const GOAL_LABELS: Record<HealthGoal, { zh: string; en: string; color: string }> = {
  fat_loss: { zh: '减脂', en: 'Fat loss', color: 'bg-orange-100 text-orange-700' },
  muscle_gain: { zh: '增肌', en: 'Muscle gain', color: 'bg-indigo-100 text-indigo-700' },
  lower_cholesterol: { zh: '降胆固醇', en: 'Lower cholesterol', color: 'bg-red-100 text-red-700' },
  lower_blood_sugar: { zh: '控血糖', en: 'Lower blood sugar', color: 'bg-amber-100 text-amber-700' },
  lower_blood_pressure: { zh: '降血压', en: 'Lower blood pressure', color: 'bg-pink-100 text-pink-700' },
  endurance: { zh: '提升耐力', en: 'Endurance', color: 'bg-cyan-100 text-cyan-700' },
  maintain: { zh: '维持', en: 'Maintain', color: 'bg-gray-100 text-gray-700' },
};

export interface GoalProgressRow {
  key: string;
  label: string;
  unit: string;
  start?: number;
  current?: number;
  target: number;
  better: 'up' | 'down';
  pct: number | null;   // 0–100，从起点到目标完成了多少
  decimals: number;
}

// range 是健康页筛选的日期范围；Dashboard 摘要不传，用最近 7 天
export const computeOverview = (data: HealthData, language: Language, range?: { start: string; end: string }) => {
  const today = localToday();
  const start = range?.start ?? addDays(today, -6);
  const end = range?.end ?? today;
  const days = daysBetween(start, end) + 1;
  const targets = effectiveTargets(data.profile);

  // 身体数据以「结束日期当时」为准：最近一次 ≤ 结束日期的检测，和它的上一次比较
  const scansToEnd = data.scans.filter(s => s.date <= end);
  const latest = scansToEnd[0];
  const previous = scansToEnd[1];
  const first = data.scans[data.scans.length - 1];
  const scansInRange = scansToEnd.filter(s => s.date >= start);

  const nutrition = summarizeNutrition(data.meals, data.water, targets, start, end);
  const workouts = summarizeWorkouts(data.workouts, start, end);
  // 上一段同样长度的期间，用来比较
  const prevWorkouts = summarizeWorkouts(data.workouts, addDays(start, -days), addDays(start, -1));
  const balance = energyBalance(nutrition.days, data.scans, data.profile, data.workouts, data.metrics, today);
  const measured = measuredBalance(data.scans, start, end, balance);
  const balanceGoal = balanceTarget(data.profile.goals);
  const series = labSeries(data.labs);

  // 目标进度
  const goals: GoalProgressRow[] = [];
  const addGoal = (key: string, label: string, unit: string, target: number | undefined, current: number | undefined, start: number | undefined, better: 'up' | 'down', decimals = 1) => {
    if (target === undefined) return;
    let pct: number | null = null;
    if (current !== undefined && start !== undefined && start !== target) {
      pct = Math.max(0, Math.min(100, ((start - current) / (start - target)) * 100));
    } else if (current !== undefined) {
      pct = (better === 'down' ? current <= target : current >= target) ? 100 : 0;
    }
    goals.push({ key, label, unit, start, current, target, better, pct, decimals });
  };
  const scanGoal = (k: ScanMetricKey, target: number | undefined, better: 'up' | 'down') =>
    addGoal(k, tr(language, SCAN_METRICS[k].label.zh, SCAN_METRICS[k].label.en), SCAN_METRICS[k].unit, target,
      latest?.[k] as number | undefined, first?.[k] as number | undefined, better, SCAN_METRICS[k].decimals);
  scanGoal('bodyFatPct', data.profile.targetBodyFatPct, 'down');
  scanGoal('waistCm', data.profile.targetWaistCm, 'down');
  scanGoal('weightKg', data.profile.targetWeightKg, 'down');
  scanGoal('skeletalMuscleMassKg', data.profile.targetSkeletalMuscleKg, 'up');
  const ldl = series.find(s => s.code === 'LDL');
  if (ldl) addGoal('LDL', 'LDL', ldl.unit, data.profile.targetLdl, ldl.points[ldl.points.length - 1]?.value, ldl.points[0]?.value, 'down', 2);
  const tc = series.find(s => s.code === 'TC');
  if (tc) addGoal('TC', tr(language, '总胆固醇', 'Total cholesterol'), tc.unit, data.profile.targetTotalCholesterol, tc.points[tc.points.length - 1]?.value, tc.points[0]?.value, 'down', 2);

  // 体重变化的组成（脂肪 vs 肌肉）：期间内有两次以上检测就比期间首尾，否则比最近两次
  let composition: { days: number; from: string; to: string; weight?: number; fat?: number; muscle?: number } | null = null;
  const compFrom = scansInRange.length >= 2 ? scansInRange[scansInRange.length - 1] : previous;
  if (latest && compFrom) {
    const d = (k: ScanMetricKey) => (typeof latest[k] === 'number' && typeof compFrom[k] === 'number' ? (latest[k] as number) - (compFrom[k] as number) : undefined);
    composition = { days: daysBetween(compFrom.date, latest.date), from: compFrom.date, to: latest.date, weight: d('weightKg'), fat: d('bodyFatMassKg'), muscle: d('skeletalMuscleMassKg') };
  }

  // 提醒：缺什么数据
  const gaps: string[] = [];
  if (!latest) gaps.push(tr(language, '还没有身体成分报告', 'No body composition scan yet'));
  else {
    const since = daysBetween(latest.date, today);
    if (since > 42) gaps.push(tr(language, `上次身体检测是 ${since} 天前，建议每 4–6 周复测`, `Last scan was ${since} days ago — rescan every 4–6 weeks`));
  }
  if (!data.labs.length) gaps.push(tr(language, '还没有验血报告（降胆固醇需要血脂数据）', 'No lab report yet (needed for the cholesterol goal)'));
  if (nutrition.loggedDays < Math.ceil(nutrition.totalDays * 0.7)) gaps.push(tr(language, `所选期间 ${nutrition.totalDays} 天里只有 ${nutrition.loggedDays} 天有饮食记录`, `Only ${nutrition.loggedDays} of ${nutrition.totalDays} days in this period have meals logged`));
  const keyCoverage = (['saturatedFatG', 'fiberG'] as const).filter(k => nutrition.loggedDays > 0 && nutrition.coverage[k] < 0.7);
  if (keyCoverage.length) gaps.push(tr(language,
    `饮食记录缺少${keyCoverage.map(k => NUTRIENT_META[k].label.zh).join('、')}的估算（降胆固醇的关键）`,
    `Meals are missing ${keyCoverage.map(k => NUTRIENT_META[k].label.en.toLowerCase()).join(' and ')} estimates (key for cholesterol)`));

  return { today, start, end, days, targets, latest, previous, first, nutrition, workouts, prevWorkouts, balance, measured, balanceGoal, series, goals, composition, gaps };
};

export type Overview = ReturnType<typeof computeOverview>;
