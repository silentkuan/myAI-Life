// 健康数据类型 —— 与 myai-life-mcp 写入 Firestore 的结构保持一致
// 这些数据全部由 AI 通过 MCP 记录，前端只负责显示

export type NutrientKey =
  | 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'saturatedFatG' | 'transFatG' | 'fiberG'
  | 'sugarG' | 'cholesterolMg' | 'sodiumMg' | 'potassiumMg' | 'calciumMg' | 'ironMg';

export type TargetKey = NutrientKey | 'waterMl';

export interface TargetRange {
  min?: number;
  max?: number;
}

export type NutritionTargets = Partial<Record<TargetKey, TargetRange>>;

export type HealthGoal = 'fat_loss' | 'muscle_gain' | 'lower_cholesterol' | 'lower_blood_sugar' | 'lower_blood_pressure' | 'endurance' | 'maintain';

export interface HealthProfile {
  sex?: 'male' | 'female';
  birthDate?: string;
  age?: number;
  heightCm?: number;
  activityLevel?: string;
  goals?: HealthGoal[];
  goalNotes?: string;
  targetWeightKg?: number;
  targetBodyFatPct?: number;
  targetWaistCm?: number;
  targetSkeletalMuscleKg?: number;
  targetLdl?: number;
  targetTotalCholesterol?: number;
  targetDate?: string;
  dietPreferences?: string;
  allergies?: string[];
  medicalConditions?: string[];
  medications?: string[];
  nutritionTargets?: NutritionTargets;
  supplementPlan?: SupplementPlanItem[];
  updatedAt?: string;
}

export interface BodySegment {
  leanKg?: number;
  fatKg?: number;
  leanRange?: [number, number];
  fatRange?: [number, number];
}

export type SegmentKey = 'leftArm' | 'rightArm' | 'torso' | 'leftLeg' | 'rightLeg';

export interface BodyScan {
  id: string;
  date: string;
  time?: string;
  device?: string;
  location?: string;
  conditions?: string;
  weightKg?: number;
  bodyFatPct?: number;
  bodyFatMassKg?: number;
  leanBodyMassKg?: number;
  skeletalMuscleMassKg?: number;
  proteinKg?: number;
  mineralKg?: number;
  totalBodyWaterKg?: number;
  subcutaneousFatKg?: number;
  subcutaneousFatPct?: number;
  visceralFatMassKg?: number;
  visceralFatPct?: number;
  visceralFatAreaCm2?: number;
  visceralFatLevel?: number;
  intracellularWaterKg?: number;
  intracellularWaterPct?: number;
  extracellularWaterKg?: number;
  extracellularWaterPct?: number;
  bmrKcal?: number;
  teeKcal?: number;
  bioAge?: number;
  bwiScore?: number;
  waistCm?: number;
  waistToHipRatio?: number;
  bmi?: number;
  ranges?: Record<string, [number, number]>;
  segments?: Partial<Record<SegmentKey, BodySegment>>;
  upperLowerBalance?: 'balanced' | 'unbalanced';
  leftRightBalance?: 'balanced' | 'unbalanced';
  recommendation?: {
    caloriesMin?: number; caloriesMax?: number;
    proteinMinG?: number; proteinMaxG?: number;
    carbsMinG?: number; carbsMaxG?: number;
    fatMinG?: number; fatMaxG?: number;
  };
  notes?: string;
  _decryptionFailed?: boolean;
}

export type ScanMetricKey = Exclude<keyof BodyScan,
  'id' | 'date' | 'time' | 'device' | 'location' | 'conditions' | 'ranges' | 'segments' |
  'upperLowerBalance' | 'leftRightBalance' | 'recommendation' | 'notes' | '_decryptionFailed'>;

export interface LabItem {
  code: string;
  name: string;
  category?: string;
  value?: number;             // absent for text-only results (Non-Reactive, Negative)
  unit: string;
  refLow?: number;
  refHigh?: number;
  flag?: 'low' | 'normal' | 'high' | 'borderline';
  resultText?: string;        // qualitative result as printed, e.g. "Low Risk"
  refText?: string;           // reference range as printed, e.g. "<5.2", "0.0–39.9 Low risk"
  altValue?: number;          // same result in the report's second unit, e.g. mg/dL
  altUnit?: string;
}

export interface LabReport {
  id: string;
  date: string;
  provider?: string;
  fasting?: boolean;
  reportDate?: string;        // when the lab issued it, if later than the sample date
  items: LabItem[];
  doctorComments?: string;
  notes?: string;
  _decryptionFailed?: boolean;
}

export interface WorkoutSet {
  reps?: number;
  weightKg?: number;          // 总重量 kg；有 weight 时由 MCP 换算
  durationSec?: number;
  rpe?: number;
  setNo?: number;
  type?: 'warmup' | 'working';
  weight?: number;            // 照器材上的数字记
  unit?: 'kg' | 'lb';
  perSide?: boolean;          // weight 是每边重量（挂片机器、杠铃）
  barKg?: number;
  notes?: string;
  loggedAt?: string;
}

export interface Exercise {
  name: string;
  nameZh?: string;
  equipment?: string;
  muscleGroup?: string;
  sets?: WorkoutSet[];
  notes?: string;
}

export type WorkoutSource = 'coach-log' | 'apple-watch-screenshot' | 'manual';

export interface Workout {
  id: string;
  date: string;
  startTime?: string;
  endTime?: string;
  type: string;
  name?: string;
  durationMin: number;
  activeKcal?: number;
  totalKcal?: number;
  avgHeartRate?: number;
  minHeartRate?: number;
  maxHeartRate?: number;
  distanceKm?: number;
  elevationM?: number;
  avgPace?: string;
  effort?: number;
  exercises?: Exercise[];
  source?: string;
  sources?: WorkoutSource[];  // 旧记录没有，读取时由 source 推断
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  _decryptionFailed?: boolean;
}

export interface DailyMetrics {
  id: string;
  date: string;
  weightKg?: number;
  waistCm?: number;
  steps?: number;
  activeKcal?: number;
  exerciseMin?: number;
  standHours?: number;
  restingHeartRate?: number;
  hrvMs?: number;
  vo2Max?: number;
  sleepHours?: number;
  systolicBp?: number;
  diastolicBp?: number;
  notes?: string;
  _decryptionFailed?: boolean;
}

export type Meal = {
  id: string;
  date: string;
  time?: string;
  mealType: string;
  description: string;
  foodId?: string;
  estimated?: boolean;
  recordedAt?: string;
  _decryptionFailed?: boolean;
} & Partial<Record<NutrientKey, number>>;

export interface WaterLog {
  id: string;
  date: string;
  amountMl: number;
  recordedAt?: string;   // ISO；网页和 MCP 的 log_water 都会写
  source?: string;       // manual / quick_button / reminder_auto
}

export interface SupplementLog {
  id: string;
  date: string;
  name: string;
  dose?: string;
  time?: string;
  notes?: string;
  planItemId?: string;   // 每日补充品计划的项目
  createdAt?: string;
}

/** 每日补充品计划的一项，存在健康档案里（MCP set_supplement_plan_item 编辑） */
export interface SupplementPlanItem {
  id: string;
  name: string;
  dose?: string;
  timing: 'morning' | 'lunch' | 'dinner';
  active: boolean;        // false = 先建好、还没开始（例如还没买）
  keywords?: string[];    // 其他叫法：补充品记录或饮食描述里出现就算吃了
  foodId?: string;        // 用这个食物记了一餐也算吃了
  startDate?: string;     // 开始吃的那天，这个月的天数从这天算
  notes?: string;
}

export interface HealthData {
  profile: HealthProfile;
  scans: BodyScan[];          // 新 → 旧
  labs: LabReport[];          // 新 → 旧
  workouts: Workout[];        // 新 → 旧
  metrics: DailyMetrics[];    // 新 → 旧
  meals: Meal[];
  water: WaterLog[];
  supplements: SupplementLog[];
  lockedCount: number;        // 解密失败的记录数（Privacy Key 不对）
}

/** 教练模式：Claude 在健身房照着执行的规则，由 MCP 或健康页编辑，每次保存都留一份历史版本 */
export interface CoachMode {
  id: string;
  name: string;
  description?: string;
  triggers: string[];
  instructions: string;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CoachModeVersion extends CoachMode {
  modeId: string;
  changeNote?: string;
}
