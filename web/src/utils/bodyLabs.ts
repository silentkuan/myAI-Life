import type { BodyScan, LabReport } from '../healthTypes';
import { daysBetween, round } from './healthAnalytics';

// Blood markers that move with body fat (especially visceral / belly fat), paired with the
// body scan closest in time. Same rules as myai-life-mcp's bodyLabs.ts.
export const PAIR_WINDOW_DAYS = 30;

type L = { zh: string; en: string };
export const BODY_METRICS = [
  { key: 'visceralFatLevel', label: { zh: '内脏脂肪等级', en: 'Visceral fat level' }, unit: '', decimals: 0, better: 'down' },
  { key: 'visceralFatAreaCm2', label: { zh: '内脏脂肪面积', en: 'Visceral fat area' }, unit: 'cm²', decimals: 0, better: 'down' },
  { key: 'waistCm', label: { zh: '腰围', en: 'Waist' }, unit: 'cm', decimals: 1, better: 'down' },
  { key: 'torsoFatKg', label: { zh: '躯干脂肪', en: 'Torso fat' }, unit: 'kg', decimals: 2, better: 'down' },
  { key: 'bodyFatPct', label: { zh: '体脂率', en: 'Body fat' }, unit: '%', decimals: 1, better: 'down' },
  { key: 'skeletalMuscleMassKg', label: { zh: '骨骼肌', en: 'Skeletal muscle' }, unit: 'kg', decimals: 1, better: 'up' },
] as const satisfies readonly { key: string; label: L; unit: string; decimals: number; better: 'up' | 'down' }[];

export const LAB_METRICS = [
  { key: 'TG', label: { zh: '甘油三酯', en: 'Triglycerides' }, unit: 'mmol/L', decimals: 2, better: 'down' },
  { key: 'HDL', label: { zh: 'HDL 好胆固醇', en: 'HDL' }, unit: 'mmol/L', decimals: 2, better: 'up' },
  { key: 'TG_HDL', label: { zh: 'TG / HDL', en: 'TG / HDL' }, unit: '', decimals: 2, better: 'down' },
  { key: 'LDL', label: { zh: 'LDL 坏胆固醇', en: 'LDL' }, unit: 'mmol/L', decimals: 2, better: 'down' },
  { key: 'ALT', label: { zh: 'ALT 肝酶', en: 'ALT' }, unit: 'U/L', decimals: 0, better: 'down' },
  { key: 'URIC', label: { zh: '尿酸', en: 'Uric acid' }, unit: 'mmol/L', decimals: 2, better: 'down' },
  { key: 'GLU', label: { zh: '血糖', en: 'Glucose' }, unit: 'mmol/L', decimals: 1, better: 'down' },
] as const satisfies readonly { key: string; label: L; unit: string; decimals: number; better: 'up' | 'down' }[];

type BodyKey = typeof BODY_METRICS[number]['key'];
type LabKey = typeof LAB_METRICS[number]['key'];

export interface BodyLabPair {
  labDate: string;
  scanDate: string;
  gapDays: number;
  body: Partial<Record<BodyKey, number>>;
  labs: Partial<Record<LabKey, number>>;
}

const bodyValues = (scan: BodyScan): BodyLabPair['body'] => {
  const out: BodyLabPair['body'] = {};
  for (const { key } of BODY_METRICS) {
    const v = key === 'torsoFatKg' ? scan.segments?.torso?.fatKg : (scan as unknown as Record<string, unknown>)[key];
    if (typeof v === 'number') out[key] = v;
  }
  return out;
};

const labValues = (report: LabReport): BodyLabPair['labs'] => {
  const out: BodyLabPair['labs'] = {};
  const find = (...codes: string[]) => report.items.find(i => codes.includes(i.code) && typeof i.value === 'number');
  for (const { key } of LAB_METRICS) {
    if (key === 'TG_HDL') continue;
    const item = key === 'GLU' ? find('FBG', 'GLU') : find(key);
    if (item) out[key] = item.value!;
  }
  // TG/HDL only when both are in mmol/L, so the ratio means the same thing every time
  const tg = find('TG'), hdl = find('HDL');
  if (tg && hdl && tg.unit === 'mmol/L' && hdl.unit === 'mmol/L' && hdl.value! > 0) out.TG_HDL = round(tg.value! / hdl.value!, 2);
  return out;
};

/** Newest first: each lab report with the closest body scan within PAIR_WINDOW_DAYS */
export const pairBodyAndLabs = (labs: LabReport[], scans: BodyScan[]): BodyLabPair[] => {
  const pairs: BodyLabPair[] = [];
  for (const report of [...labs].sort((a, b) => b.date.localeCompare(a.date))) {
    let best: BodyScan | undefined; let bestGap = Infinity;
    for (const scan of scans) {
      const gap = Math.abs(daysBetween(report.date, scan.date));
      if (gap < bestGap) { best = scan; bestGap = gap; }
    }
    if (!best || bestGap > PAIR_WINDOW_DAYS) continue;
    const labsHere = labValues(report);
    if (!Object.keys(labsHere).length) continue;
    pairs.push({ labDate: report.date, scanDate: best.date, gapDays: daysBetween(report.date, best.date), body: bodyValues(best), labs: labsHere });
  }
  return pairs;
};
