// 健康数据分析 —— 逻辑与 myai-life-mcp 的 nutrition / healthOverview 保持一致，
// 这样 App 显示的结论和 AI 助理看到的结论相同
import type {
  HealthProfile, NutrientKey, TargetKey, TargetRange, NutritionTargets, Meal, WaterLog,
  BodyScan, ScanMetricKey, Workout, DailyMetrics, LabReport,
} from '../healthTypes';

type L = { zh: string; en: string };

// ---------- 日期 ----------

export const localToday = (): string => new Date().toLocaleDateString('en-CA');

export const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export const daysBetween = (start: string, end: string): number =>
  Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);

export const round = (n: number, digits = 1): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

// ---------- 营养素 ----------

// kind: min = 至少要吃到（蛋白质、纤维）；max = 上限（钠、饱和脂肪）；range = 区间（热量、碳水、脂肪）
export const NUTRIENT_META: Record<TargetKey, { label: L; unit: string; kind: 'min' | 'max' | 'range'; why: L; decimals: number }> = {
  calories: { label: { zh: '热量', en: 'Calories' }, unit: 'kcal', kind: 'range', decimals: 0,
    why: { zh: '减脂需要稳定的热量缺口；吃太少会掉肌肉。', en: 'A steady deficit drives fat loss; too little costs muscle.' } },
  proteinG: { label: { zh: '蛋白质', en: 'Protein' }, unit: 'g', kind: 'range', decimals: 0,
    why: { zh: '减脂期间保住并增加肌肉的关键。', en: 'Key to keeping and building muscle while cutting.' } },
  carbsG: { label: { zh: '碳水', en: 'Carbs' }, unit: 'g', kind: 'range', decimals: 0,
    why: { zh: '训练的主要能量来源。', en: 'Main fuel for training.' } },
  fatG: { label: { zh: '脂肪', en: 'Fat' }, unit: 'g', kind: 'range', decimals: 0,
    why: { zh: '维持激素所需，但热量密度高。', en: 'Needed for hormones, but calorie-dense.' } },
  saturatedFatG: { label: { zh: '饱和脂肪', en: 'Saturated fat' }, unit: 'g', kind: 'max', decimals: 1,
    why: { zh: '最直接推高 LDL（坏胆固醇）的饮食因素。', en: 'The dietary factor that most directly raises LDL.' } },
  transFatG: { label: { zh: '反式脂肪', en: 'Trans fat' }, unit: 'g', kind: 'max', decimals: 1,
    why: { zh: '升高 LDL 并降低 HDL，越少越好。', en: 'Raises LDL and lowers HDL; keep near zero.' } },
  fiberG: { label: { zh: '膳食纤维', en: 'Fiber' }, unit: 'g', kind: 'min', decimals: 0,
    why: { zh: '可溶性纤维能降低 LDL，也增加饱足感。', en: 'Soluble fiber lowers LDL and improves fullness.' } },
  sugarG: { label: { zh: '糖', en: 'Sugar' }, unit: 'g', kind: 'max', decimals: 0,
    why: { zh: '多余的糖容易转成内脏脂肪并升高甘油三酯。', en: 'Excess sugar feeds visceral fat and triglycerides.' } },
  cholesterolMg: { label: { zh: '胆固醇', en: 'Cholesterol' }, unit: 'mg', kind: 'max', decimals: 0,
    why: { zh: '对血胆固醇的影响小于饱和脂肪，但仍建议控制。', en: 'Smaller effect than saturated fat, still worth limiting.' } },
  sodiumMg: { label: { zh: '钠', en: 'Sodium' }, unit: 'mg', kind: 'max', decimals: 0,
    why: { zh: '过多会升高血压并造成水肿（体重和体脂仪读数会波动）。', en: 'Raises blood pressure and water retention (skews scale readings).' } },
  potassiumMg: { label: { zh: '钾', en: 'Potassium' }, unit: 'mg', kind: 'min', decimals: 0,
    why: { zh: '平衡钠、帮助控制血压。', en: 'Balances sodium and supports blood pressure.' } },
  calciumMg: { label: { zh: '钙', en: 'Calcium' }, unit: 'mg', kind: 'min', decimals: 0,
    why: { zh: '骨骼和肌肉收缩所需。', en: 'Needed for bones and muscle contraction.' } },
  ironMg: { label: { zh: '铁', en: 'Iron' }, unit: 'mg', kind: 'min', decimals: 1,
    why: { zh: '运送氧气，影响训练表现。', en: 'Carries oxygen; affects training capacity.' } },
  waterMl: { label: { zh: '饮水', en: 'Water' }, unit: 'ml', kind: 'min', decimals: 0,
    why: { zh: '训练日需要更多水分；脱水会让体脂仪读数偏高。', en: 'Training days need more; dehydration inflates BIA body fat.' } },
};

export const NUTRIENT_KEYS: NutrientKey[] = [
  'calories', 'proteinG', 'carbsG', 'fatG', 'saturatedFatG', 'transFatG', 'fiberG', 'sugarG',
  'cholesterolMg', 'sodiumMg', 'potassiumMg', 'calciumMg', 'ironMg',
];
export const TARGET_KEYS: TargetKey[] = [...NUTRIENT_KEYS, 'waterMl'];

/** 每日喝水目标：健康档案的 waterMl.min，没有就用默认值（和 myai-life-mcp 的 waterGoalMl 一致） */
export const DEFAULT_WATER_GOAL_ML = 2500;
export const waterGoalMl = (targets: NutritionTargets): number => targets.waterMl?.min ?? DEFAULT_WATER_GOAL_ML;

// 针对减脂、增肌、降胆固醇的默认目标（与 MCP 相同）
export const DEFAULT_TARGETS: NutritionTargets = {
  calories: { min: 1750, max: 1850 },
  proteinG: { min: 130, max: 140 },
  carbsG: { min: 150, max: 165 },
  fatG: { min: 60, max: 72 },
  saturatedFatG: { max: 20 },
  transFatG: { max: 2 },
  fiberG: { min: 30 },
  sugarG: { max: 45 },
  cholesterolMg: { max: 300 },
  sodiumMg: { max: 2000 },
  potassiumMg: { min: 3500 },
  calciumMg: { min: 1000 },
  ironMg: { min: 8 },
  waterMl: { min: 2500 },
};

export const effectiveTargets = (profile: HealthProfile): NutritionTargets =>
  ({ ...DEFAULT_TARGETS, ...(profile.nutritionTargets ?? {}) });

export type Status = 'low' | 'ok' | 'high' | 'no_target' | 'no_data';

export const evaluate = (value: number, range?: TargetRange): Status => {
  if (!range || (range.min === undefined && range.max === undefined)) return 'no_target';
  if (range.min !== undefined && value < range.min) return 'low';
  if (range.max !== undefined && value > range.max) return 'high';
  return 'ok';
};

// 旧版从消费页记录的餐只有卡路里，其他营养素存成 0 —— 当作「没记录」而不是「0 克」
const isCaloriesOnly = (m: Meal) => (m.calories ?? 0) > 0 && !m.proteinG && !m.fatG && !m.carbsG;
export const hasValue = (m: Meal, k: NutrientKey) => typeof m[k] === 'number' && !(k !== 'calories' && isCaloriesOnly(m));

export interface DayNutrition {
  date: string;
  meals: Meal[];
  totals: Record<TargetKey, number>;
  recorded: Set<TargetKey>;
}

export const nutritionByDay = (meals: Meal[], water: WaterLog[], start: string, end: string): DayNutrition[] => {
  const days: Record<string, DayNutrition> = {};
  const get = (date: string) => (days[date] ??= {
    date, meals: [], recorded: new Set(),
    totals: Object.fromEntries(TARGET_KEYS.map(k => [k, 0])) as Record<TargetKey, number>,
  });
  for (const m of meals) {
    if (m.date < start || m.date > end) continue;
    const d = get(m.date);
    d.meals.push(m);
    for (const k of NUTRIENT_KEYS) if (hasValue(m, k)) { d.totals[k] += m[k]!; d.recorded.add(k); }
  }
  for (const w of water) {
    if (w.date < start || w.date > end) continue;
    const d = get(w.date);
    d.totals.waterMl += w.amountMl || 0;
    if (w.amountMl) d.recorded.add('waterMl');
  }
  return Object.values(days).sort((a, b) => b.date.localeCompare(a.date));
};

export interface NutrientRow {
  key: TargetKey;
  value: number | null;      // null = 这段时间没有记录
  target?: TargetRange;
  status: Status;
  daysWithData: number;
  daysLow: number;
  daysHigh: number;
}

export interface NutritionSummary {
  start: string;
  end: string;
  totalDays: number;
  loggedDays: number;
  rows: NutrientRow[];
  coverage: Record<NutrientKey, number>;
  days: DayNutrition[];
}

export const summarizeNutrition = (meals: Meal[], water: WaterLog[], targets: NutritionTargets, start: string, end: string): NutritionSummary => {
  const days = nutritionByDay(meals, water, start, end);
  const inRange = meals.filter(m => m.date >= start && m.date <= end);
  const rows = TARGET_KEYS.map(key => {
    const withData = days.filter(d => d.recorded.has(key));
    let daysLow = 0, daysHigh = 0;
    for (const d of withData) {
      const s = evaluate(d.totals[key], targets[key]);
      if (s === 'low') daysLow++;
      if (s === 'high') daysHigh++;
    }
    const value = withData.length ? withData.reduce((s, d) => s + d.totals[key], 0) / withData.length : null;
    return {
      key, value, target: targets[key], daysWithData: withData.length, daysLow, daysHigh,
      status: value === null ? 'no_data' : evaluate(value, targets[key]),
    } as NutrientRow;
  });
  const coverage = Object.fromEntries(NUTRIENT_KEYS.map(k => [
    k, inRange.length ? inRange.filter(m => hasValue(m, k)).length / inRange.length : 0,
  ])) as Record<NutrientKey, number>;
  return {
    start, end, totalDays: daysBetween(start, end) + 1,
    loggedDays: days.filter(d => d.meals.length > 0).length, rows, coverage, days,
  };
};

// ---------- 身体成分 ----------

// better: 数值往哪个方向是好的（决定变化的颜色）；highIsBad: 高于参考范围是否算不好
export const SCAN_METRICS: Record<ScanMetricKey, { label: L; unit: string; decimals: number; better: 'up' | 'down' | 'none' }> = {
  weightKg: { label: { zh: '体重', en: 'Weight' }, unit: 'kg', decimals: 1, better: 'down' },
  bodyFatPct: { label: { zh: '体脂率', en: 'Body fat' }, unit: '%', decimals: 1, better: 'down' },
  bodyFatMassKg: { label: { zh: '体脂肪量', en: 'Fat mass' }, unit: 'kg', decimals: 1, better: 'down' },
  leanBodyMassKg: { label: { zh: '瘦体重', en: 'Lean body mass' }, unit: 'kg', decimals: 1, better: 'up' },
  skeletalMuscleMassKg: { label: { zh: '骨骼肌', en: 'Skeletal muscle' }, unit: 'kg', decimals: 1, better: 'up' },
  proteinKg: { label: { zh: '蛋白质', en: 'Protein' }, unit: 'kg', decimals: 1, better: 'up' },
  mineralKg: { label: { zh: '矿物质', en: 'Mineral' }, unit: 'kg', decimals: 1, better: 'none' },
  totalBodyWaterKg: { label: { zh: '总体水分', en: 'Total body water' }, unit: 'kg', decimals: 1, better: 'none' },
  subcutaneousFatKg: { label: { zh: '皮下脂肪', en: 'Subcutaneous fat' }, unit: 'kg', decimals: 1, better: 'down' },
  subcutaneousFatPct: { label: { zh: '皮下脂肪率', en: 'Subcutaneous fat' }, unit: '%', decimals: 1, better: 'down' },
  visceralFatMassKg: { label: { zh: '内脏脂肪量', en: 'Visceral fat mass' }, unit: 'kg', decimals: 1, better: 'down' },
  visceralFatPct: { label: { zh: '内脏脂肪率', en: 'Visceral fat' }, unit: '%', decimals: 1, better: 'down' },
  visceralFatAreaCm2: { label: { zh: '内脏脂肪面积', en: 'Visceral fat area' }, unit: 'cm²', decimals: 0, better: 'down' },
  visceralFatLevel: { label: { zh: '内脏脂肪等级', en: 'Visceral fat level' }, unit: '', decimals: 0, better: 'down' },
  intracellularWaterKg: { label: { zh: '细胞内水分', en: 'Intracellular water' }, unit: 'kg', decimals: 1, better: 'none' },
  intracellularWaterPct: { label: { zh: '细胞内水分', en: 'Intracellular water' }, unit: '%', decimals: 0, better: 'none' },
  extracellularWaterKg: { label: { zh: '细胞外水分', en: 'Extracellular water' }, unit: 'kg', decimals: 1, better: 'none' },
  extracellularWaterPct: { label: { zh: '细胞外水分', en: 'Extracellular water' }, unit: '%', decimals: 0, better: 'none' },
  bmrKcal: { label: { zh: '基础代谢', en: 'BMR' }, unit: 'kcal', decimals: 0, better: 'up' },
  teeKcal: { label: { zh: '每日总消耗', en: 'Total energy expenditure' }, unit: 'kcal', decimals: 0, better: 'none' },
  bioAge: { label: { zh: '身体年龄', en: 'Bio age' }, unit: '', decimals: 0, better: 'down' },
  bwiScore: { label: { zh: 'BWI 分数', en: 'BWI score' }, unit: '/10', decimals: 1, better: 'up' },
  waistCm: { label: { zh: '腰围', en: 'Waist' }, unit: 'cm', decimals: 1, better: 'down' },
  waistToHipRatio: { label: { zh: '腰臀比', en: 'Waist-to-hip ratio' }, unit: '', decimals: 2, better: 'down' },
  bmi: { label: { zh: 'BMI', en: 'BMI' }, unit: '', decimals: 1, better: 'down' },
};

export type RangeStatus = 'below' | 'within' | 'above' | 'unknown';

export const rangeStatus = (value: number | undefined, range?: [number, number]): RangeStatus => {
  if (value === undefined || !range) return 'unknown';
  if (value < range[0]) return 'below';
  if (value > range[1]) return 'above';
  return 'within';
};

// 变化是好是坏：体脂下降 = 好，肌肉下降 = 不好
export type Tone = 'good' | 'bad' | 'neutral';
export const changeTone = (change: number, better: 'up' | 'down' | 'none'): Tone => {
  if (better === 'none' || Math.abs(change) < 1e-9) return 'neutral';
  return (change > 0) === (better === 'up') ? 'good' : 'bad';
};

// 超出参考范围的语义：脂肪偏高 = 不好；肌肉偏高 = 好
export const rangeTone = (key: string, status: RangeStatus): Tone => {
  if (status === 'within' || status === 'unknown') return status === 'within' ? 'good' : 'neutral';
  const better = (SCAN_METRICS as Record<string, { better: string }>)[key]?.better ?? 'none';
  if (better === 'none') return 'bad';
  if (better === 'down') return status === 'above' ? 'bad' : 'neutral';
  return status === 'below' ? 'bad' : 'good';
};

export const SEGMENT_LABELS: Record<string, L> = {
  leftArm: { zh: '左臂', en: 'Left arm' },
  rightArm: { zh: '右臂', en: 'Right arm' },
  torso: { zh: '躯干', en: 'Torso' },
  leftLeg: { zh: '左腿', en: 'Left leg' },
  rightLeg: { zh: '右腿', en: 'Right leg' },
};

// ---------- 运动 ----------

export const WORKOUT_TYPES: Record<string, { label: L; color: string }> = {
  strength: { label: { zh: '重训', en: 'Strength' }, color: '#6366f1' },
  functional: { label: { zh: '功能性训练', en: 'Functional' }, color: '#8b5cf6' },
  stair_stepper: { label: { zh: '踏步机', en: 'Stair stepper' }, color: '#f59e0b' },
  running: { label: { zh: '跑步', en: 'Running' }, color: '#ef4444' },
  walking: { label: { zh: '步行', en: 'Walking' }, color: '#10b981' },
  cycling: { label: { zh: '骑行', en: 'Cycling' }, color: '#06b6d4' },
  indoor_cycling: { label: { zh: '室内单车', en: 'Indoor cycling' }, color: '#0ea5e9' },
  elliptical: { label: { zh: '椭圆机', en: 'Elliptical' }, color: '#f97316' },
  rowing: { label: { zh: '划船机', en: 'Rowing' }, color: '#14b8a6' },
  swimming: { label: { zh: '游泳', en: 'Swimming' }, color: '#3b82f6' },
  hiit: { label: { zh: 'HIIT', en: 'HIIT' }, color: '#e11d48' },
  yoga: { label: { zh: '瑜伽', en: 'Yoga' }, color: '#a855f7' },
  pilates: { label: { zh: '普拉提', en: 'Pilates' }, color: '#d946ef' },
  core: { label: { zh: '核心训练', en: 'Core' }, color: '#64748b' },
  stretching: { label: { zh: '拉伸', en: 'Stretching' }, color: '#84cc16' },
  badminton: { label: { zh: '羽毛球', en: 'Badminton' }, color: '#22c55e' },
  basketball: { label: { zh: '篮球', en: 'Basketball' }, color: '#ea580c' },
  football: { label: { zh: '足球', en: 'Football' }, color: '#16a34a' },
  tennis: { label: { zh: '网球', en: 'Tennis' }, color: '#65a30d' },
  hiking: { label: { zh: '远足', en: 'Hiking' }, color: '#78716c' },
  other: { label: { zh: '其他', en: 'Other' }, color: '#94a3b8' },
};

export const workoutType = (type: string) => WORKOUT_TYPES[type] ?? WORKOUT_TYPES.other;

export const summarizeWorkouts = (workouts: Workout[], start: string, end: string) => {
  const inRange = workouts.filter(w => w.date >= start && w.date <= end);
  const days = daysBetween(start, end) + 1;
  const minutes = inRange.reduce((s, w) => s + (w.durationMin || 0), 0);
  return {
    sessions: inRange.length,
    activeDays: new Set(inRange.map(w => w.date)).size,
    minutes,
    kcal: inRange.reduce((s, w) => s + (w.activeKcal || 0), 0),
    strengthSessions: inRange.filter(w => w.type === 'strength' || w.type === 'functional').length,
    avgMinutesPerDay: minutes / days,
    days,
    workouts: inRange,
  };
};

// ---------- 热量收支 ----------

// 模型与 myai-life-mcp 的 energy.ts 一致：
// 消耗 = 基础代谢 + 日常活动 + 运动 + 食物消化（摄入的 10%）
//   有 Apple Watch 全天活动卡路里：日常活动 + 运动 = 全天活动卡路里
//   没有：日常活动按步数估算（没有步数就用基础代谢的 10%），运动 = 每次运动记录的活动卡路里
// 基础代谢取当天之前最近一次身体检测；没有检测报告就用瘦体重（Katch-McArdle）或身高体重年龄（Mifflin-St Jeor）推算
export const TEF_RATE = 0.1;
export const KCAL_PER_KG_FAT = 9400;   // 纯脂肪
export const KCAL_PER_KG_LEAN = 1800;  // 去脂组织（含水分）
export const KCAL_PER_KG_BODY = 7700;  // 只知道体重变化时的常用换算
const PARTIAL_DAY_RATIO = 0.6;          // 摄入低于基础代谢 60% 多半是漏记，不计入平均

export const weekOf = (date: string) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

export type BmrSource = 'scan' | 'lean_mass' | 'formula';

export const bmrForDate = (date: string, scans: BodyScan[], profile: HealthProfile, metrics: DailyMetrics[]): { bmr: number; source: BmrSource; weightKg?: number } | null => {
  const sorted = [...scans].sort((a, b) => b.date.localeCompare(a.date));
  const scan = sorted.find(s => s.date <= date && s.bmrKcal) ?? [...sorted].reverse().find(s => s.bmrKcal);
  if (scan?.bmrKcal) return { bmr: scan.bmrKcal, source: 'scan', weightKg: scan.weightKg };
  const lean = sorted.find(s => s.date <= date && s.leanBodyMassKg)?.leanBodyMassKg ?? sorted.find(s => s.leanBodyMassKg)?.leanBodyMassKg;
  const weight = [...metrics].sort((a, b) => b.date.localeCompare(a.date)).find(m => m.date <= date && m.weightKg)?.weightKg
    ?? sorted.find(s => s.date <= date && s.weightKg)?.weightKg ?? sorted.find(s => s.weightKg)?.weightKg;
  if (lean) return { bmr: Math.round(370 + 21.6 * lean), source: 'lean_mass', weightKg: weight };
  const age = profile.age ?? (profile.birthDate ? Math.floor(daysBetween(profile.birthDate, date) / 365.25) : undefined);
  if (weight && profile.heightCm && age !== undefined && profile.sex) {
    return { bmr: Math.round(10 * weight + 6.25 * profile.heightCm - 5 * age + (profile.sex === 'male' ? 5 : -161)), source: 'formula', weightKg: weight };
  }
  return null;
};

export interface EnergyDay {
  date: string;
  intake: number;
  bmr: number;
  daily: number;      // 日常活动（走路、站立等）
  exercise: number;   // 运动
  tef: number;        // 食物消化
  out: number;
  balance: number;    // 摄入 − 消耗，负数 = 缺口
  method: 'watch' | 'steps' | 'estimate';
  bmrSource: BmrSource;
  excluded?: 'today' | 'partial';
}

export const energyBalance = (
  days: DayNutrition[], scans: BodyScan[], profile: HealthProfile, workouts: Workout[], metrics: DailyMetrics[], today = localToday(),
) => {
  const rows: EnergyDay[] = [];
  for (const d of days) {
    if (!d.recorded.has('calories')) continue;
    const b = bmrForDate(d.date, scans, profile, metrics);
    if (!b) continue;
    const m = metrics.find(x => x.date === d.date);
    const workoutKcal = workouts.filter(w => w.date === d.date).reduce((s, w) => s + (w.activeKcal || 0), 0);
    const intake = d.totals.calories;
    let daily: number, exercise: number, method: EnergyDay['method'];
    if (m?.activeKcal !== undefined) {
      exercise = Math.min(workoutKcal, m.activeKcal);
      daily = m.activeKcal - exercise;
      method = 'watch';
    } else if (m?.steps) {
      exercise = workoutKcal;
      daily = m.steps * 0.0005 * (b.weightKg ?? 70);
      method = 'steps';
    } else {
      exercise = workoutKcal;
      daily = b.bmr * 0.1;
      method = 'estimate';
    }
    const tef = intake * TEF_RATE;
    const out = b.bmr + daily + exercise + tef;
    rows.push({
      date: d.date, intake: Math.round(intake), bmr: Math.round(b.bmr), daily: Math.round(daily), exercise: Math.round(exercise),
      tef: Math.round(tef), out: Math.round(out), balance: Math.round(intake - out), method, bmrSource: b.source,
      excluded: d.date >= today ? 'today' : intake < b.bmr * PARTIAL_DAY_RATIO ? 'partial' : undefined,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return null;
  // 期间内没有完整的日子（例如只选了「今天」）时，改用现有的记录，标成 provisional，避免全是 0
  const complete = rows.filter(r => !r.excluded);
  const provisional = !complete.length;
  const counted = provisional ? rows : complete;
  const avg = (f: (r: EnergyDay) => number) => (counted.length ? Math.round(counted.reduce((s, r) => s + f(r), 0) / counted.length) : 0);
  const avgBalance = avg(r => r.balance);
  const totalBalance = counted.reduce((s, r) => s + r.balance, 0);
  return {
    rows,
    counted: counted.length,
    provisional,
    avgIntake: avg(r => r.intake),
    avgOut: avg(r => r.out),
    avgBalance,
    totalBalance,
    fatKg: round(totalBalance / KCAL_PER_KG_BODY, 2),
    weeklyFatKg: round((avgBalance * 7) / KCAL_PER_KG_BODY, 2),
    bmrSource: rows[rows.length - 1].bmrSource,
    watchDays: rows.filter(r => r.method === 'watch').length,
  };
};
export type EnergyBalance = NonNullable<ReturnType<typeof energyBalance>>;

// 用两次身体检测之间的实际变化反推平均每天的热量收支，用来校对饮食和消耗的估算
export const measuredBalance = (scans: BodyScan[], start: string, end: string, energy: EnergyBalance | null) => {
  const inRange = scans.filter(s => s.date >= start && s.date <= end && s.weightKg !== undefined).sort((a, b) => a.date.localeCompare(b.date));
  if (inRange.length < 2) return null;
  const from = inRange[0], to = inRange[inRange.length - 1];
  const days = daysBetween(from.date, to.date);
  if (days < 7) return null;
  const dWeight = to.weightKg! - from.weightKg!;
  const dFat = from.bodyFatMassKg !== undefined && to.bodyFatMassKg !== undefined ? to.bodyFatMassKg - from.bodyFatMassKg : undefined;
  const kcal = dFat !== undefined ? dFat * KCAL_PER_KG_FAT + (dWeight - dFat) * KCAL_PER_KG_LEAN : dWeight * KCAL_PER_KG_BODY;
  const perDay = Math.round(kcal / days);
  // 两次检测之间饮食记录够完整（≥ 70% 的天数）时，才反推真实消耗
  const logged = energy?.rows.filter(r => !r.excluded && r.date >= from.date && r.date < to.date) ?? [];
  const coverage = logged.length / days;
  const avgIntake = logged.length ? logged.reduce((s, r) => s + r.intake, 0) / logged.length : undefined;
  const estOut = logged.length ? logged.reduce((s, r) => s + r.out, 0) / logged.length : undefined;
  return {
    from: from.date, to: to.date, days, dWeight: round(dWeight, 1), dFat: dFat === undefined ? undefined : round(dFat, 1),
    perDay, loggedDays: logged.length, coverage,
    impliedOut: coverage >= 0.7 && avgIntake !== undefined ? Math.round(avgIntake - perDay) : undefined,
    estOut: estOut === undefined ? undefined : Math.round(estOut),
  };
};

// 建议的每日收支区间（负数 = 缺口）
export const balanceTarget = (goals: HealthProfile['goals'] = []): { min: number; max: number; zh: string; en: string } | null => {
  if (goals.includes('fat_loss')) {
    return goals.includes('muscle_gain')
      ? { min: -500, max: -300, zh: '减脂同时增肌：每天缺口 300–500 kcal', en: 'Recomp: 300–500 kcal daily deficit' }
      : { min: -750, max: -300, zh: '减脂：每天缺口 300–750 kcal', en: 'Fat loss: 300–750 kcal daily deficit' };
  }
  if (goals.includes('muscle_gain')) return { min: 150, max: 350, zh: '增肌：每天盈余 150–350 kcal', en: 'Muscle gain: 150–350 kcal daily surplus' };
  if (goals.includes('maintain')) return { min: -150, max: 150, zh: '维持：每天 ±150 kcal', en: 'Maintain: within ±150 kcal' };
  return null;
};

// ---------- 验血 ----------

export const LAB_CATEGORIES: Record<string, L> = {
  lipid: { zh: '血脂', en: 'Lipids' },
  glucose: { zh: '血糖', en: 'Glucose' },
  liver: { zh: '肝功能', en: 'Liver' },
  kidney: { zh: '肾功能', en: 'Kidney' },
  blood: { zh: '血常规', en: 'Blood count' },
  thyroid: { zh: '甲状腺', en: 'Thyroid' },
  vitamin: { zh: '维生素与矿物质', en: 'Vitamins & minerals' },
  inflammation: { zh: '发炎指标', en: 'Inflammation' },
  vitals: { zh: '血压', en: 'Blood pressure' },
  screening: { zh: '癌症筛查', en: 'Cancer screening' },
  urine: { zh: '尿检', en: 'Urine' },
  infection: { zh: '感染与抗体', en: 'Infections & immunity' },
  other: { zh: '其他', en: 'Other' },
};

// 降胆固醇是目标之一，血脂放最前面
export const LAB_CATEGORY_ORDER = ['lipid', 'glucose', 'liver', 'kidney', 'blood', 'thyroid', 'vitamin', 'inflammation', 'vitals', 'urine', 'infection', 'screening', 'other'];

export interface LabSeriesPoint { date: string; value?: number; flag?: string; resultText?: string; altValue?: number; altUnit?: string }
export interface LabSeries {
  code: string; name: string; unit: string; category: string;
  refLow?: number; refHigh?: number; refText?: string; flag?: string;
  points: LabSeriesPoint[];   // 旧 → 新
}

// 每个项目一条时间序列（同一单位），用于看趋势
export const labSeries = (reports: LabReport[]): LabSeries[] => {
  const map: Record<string, LabSeries> = {};
  for (const r of [...reports].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const item of r.items) {
      const key = `${item.code}|${item.unit}`;
      const s = (map[key] ??= { code: item.code, name: item.name, unit: item.unit, category: item.category ?? 'other', points: [] });
      s.points.push({ date: r.date, value: item.value, flag: item.flag, resultText: item.resultText, altValue: item.altValue, altUnit: item.altUnit });
      // 参考范围和标记以最新一次为准
      s.name = item.name; s.refLow = item.refLow; s.refHigh = item.refHigh; s.refText = item.refText; s.flag = item.flag;
    }
  }
  return Object.values(map);
};

export const formatNum = (n: number | undefined | null, decimals = 1): string =>
  n === undefined || n === null || Number.isNaN(n) ? '–' : n.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: 0 });

export const formatTarget = (t: TargetRange | undefined, decimals = 0): string => {
  if (!t) return '–';
  if (t.min !== undefined && t.max !== undefined) return `${formatNum(t.min, decimals)}–${formatNum(t.max, decimals)}`;
  if (t.min !== undefined) return `≥ ${formatNum(t.min, decimals)}`;
  if (t.max !== undefined) return `≤ ${formatNum(t.max, decimals)}`;
  return '–';
};
