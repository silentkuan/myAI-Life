// 3D body map: which part of the model each vertex belongs to, and how each part is coloured from
// the Evolt segment data (muscle / fat) and logged lifts (strength, see strength.ts).
import type { BodyScan, BodySegment, SegmentKey } from '../../../healthTypes';
import type { GroupStrength } from './strength';

export type RegionKey =
  | 'head' | 'neck' | 'chest' | 'abs' | 'upperBack' | 'lowerBack' | 'glutes'
  | 'shoulderL' | 'shoulderR' | 'upperArmL' | 'upperArmR' | 'forearmL' | 'forearmR' | 'handL' | 'handR'
  | 'thighL' | 'thighR' | 'calfL' | 'calfR' | 'footL' | 'footR';

export interface RegionDef {
  key: RegionKey;
  zh: string;
  en: string;
  segment?: SegmentKey;      // Evolt segment the part belongs to (muscle / fat colour)
  group?: string;            // logged muscle group (training colour)
}

export const REGIONS: RegionDef[] = [
  { key: 'head', zh: '头部', en: 'Head' },
  { key: 'neck', zh: '颈部', en: 'Neck' },
  { key: 'chest', zh: '胸', en: 'Chest', segment: 'torso', group: 'chest' },
  { key: 'abs', zh: '腹部 / 核心', en: 'Abs / core', segment: 'torso', group: 'core' },
  { key: 'upperBack', zh: '上背', en: 'Upper back', segment: 'torso', group: 'back' },
  { key: 'lowerBack', zh: '下背', en: 'Lower back', segment: 'torso', group: 'back' },
  { key: 'glutes', zh: '臀部', en: 'Glutes', segment: 'torso', group: 'glutes' },
  { key: 'shoulderL', zh: '左肩', en: 'Left shoulder', segment: 'leftArm', group: 'shoulders' },
  { key: 'shoulderR', zh: '右肩', en: 'Right shoulder', segment: 'rightArm', group: 'shoulders' },
  { key: 'upperArmL', zh: '左上臂', en: 'Left upper arm', segment: 'leftArm', group: 'arms' },
  { key: 'upperArmR', zh: '右上臂', en: 'Right upper arm', segment: 'rightArm', group: 'arms' },
  { key: 'forearmL', zh: '左前臂', en: 'Left forearm', segment: 'leftArm', group: 'arms' },
  { key: 'forearmR', zh: '右前臂', en: 'Right forearm', segment: 'rightArm', group: 'arms' },
  { key: 'handL', zh: '左手', en: 'Left hand' },
  { key: 'handR', zh: '右手', en: 'Right hand' },
  { key: 'thighL', zh: '左大腿', en: 'Left thigh', segment: 'leftLeg', group: 'legs' },
  { key: 'thighR', zh: '右大腿', en: 'Right thigh', segment: 'rightLeg', group: 'legs' },
  { key: 'calfL', zh: '左小腿', en: 'Left calf', segment: 'leftLeg', group: 'legs' },
  { key: 'calfR', zh: '右小腿', en: 'Right calf', segment: 'rightLeg', group: 'legs' },
  { key: 'footL', zh: '左脚', en: 'Left foot' },
  { key: 'footR', zh: '右脚', en: 'Right foot' },
];
export const REGION_INDEX: Record<RegionKey, number> = Object.fromEntries(REGIONS.map((r, i) => [r.key, i])) as Record<RegionKey, number>;

export const SEGMENT_LABEL: Record<SegmentKey, { zh: string; en: string }> = {
  leftArm: { zh: '左臂', en: 'Left arm' },
  rightArm: { zh: '右臂', en: 'Right arm' },
  torso: { zh: '躯干', en: 'Torso' },
  leftLeg: { zh: '左腿', en: 'Left leg' },
  rightLeg: { zh: '右腿', en: 'Right leg' },
};
export const SEGMENT_KEYS: SegmentKey[] = ['leftArm', 'rightArm', 'torso', 'leftLeg', 'rightLeg'];

// Where the arm separates from the torso, by height (measured on the model: 1.69 m, facing +z,
// the person's left at +x, arms in an A-pose)
const ARM_GAP: [number, number][] = [[0.7, 0.191], [0.75, 0.189], [0.8, 0.184], [0.85, 0.17], [0.9, 0.163], [0.95, 0.159],
  [1.0, 0.151], [1.05, 0.148], [1.1, 0.156], [1.15, 0.169], [1.18, 0.175]];
const armGap = (y: number): number => {
  if (y <= ARM_GAP[0][0]) return ARM_GAP[0][1];
  for (let i = 1; i < ARM_GAP.length; i++) {
    const [y1, x1] = ARM_GAP[i];
    const [y0, x0] = ARM_GAP[i - 1];
    if (y <= y1) return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
  }
  return ARM_GAP[ARM_GAP.length - 1][1];
};

export function classifyVertex(x: number, y: number, z: number): RegionKey {
  const left = x > 0;
  const ax = Math.abs(x);
  if (y > 1.47) return 'head';
  if (y < 0.69) {
    if (y < 0.075) return left ? 'footL' : 'footR';
    if (y < 0.46) return left ? 'calfL' : 'calfR';
    return left ? 'thighL' : 'thighR';
  }
  // arms hang beside the torso below the armpit
  if (y < 1.18 && ax > armGap(y) + 0.004) {
    if (y < 0.83) return left ? 'handL' : 'handR';
    if (y < 1.04) return left ? 'forearmL' : 'forearmR';
    return left ? 'upperArmL' : 'upperArmR';
  }
  if (y >= 1.18 && ax > 0.165 && y < 1.44) return left ? 'shoulderL' : 'shoulderR';
  if (y > 1.41) return 'neck';
  const front = z > 0.02;
  if (y >= 1.16) return front ? 'chest' : 'upperBack';
  if (y >= 0.97) return front ? 'abs' : (y >= 1.08 ? 'upperBack' : 'lowerBack');
  return front ? 'abs' : 'glutes';
}

// ── Scores ────────────────────────────────────────────────────────────────────

export type Mode = 'muscle' | 'fat' | 'training';
export type Level = 'none' | 'low' | 'ok' | 'high' | 'veryHigh';

export interface SegmentStat {
  key: SegmentKey;
  lean?: number;
  fat?: number;
  leanRange?: [number, number];
  fatRange?: [number, number];
  leanLevel: Level;
  fatLevel: Level;
  leanPos: number;           // 0 = bottom of range, 1 = top
  fatPos: number;
  leanDelta?: number;        // vs the previous scan
  fatDelta?: number;
}

function leanLevel(s?: BodySegment): { level: Level; pos: number } {
  if (!s?.leanKg || !s.leanRange) return { level: 'none', pos: 0.5 };
  const [lo, hi] = s.leanRange;
  const pos = (s.leanKg - lo) / (hi - lo || 1);
  return { level: pos < 0 ? 'low' : pos > 1 ? 'high' : 'ok', pos };
}

function fatLevel(s?: BodySegment): { level: Level; pos: number } {
  if (!s?.fatKg || !s.fatRange) return { level: 'none', pos: 0.5 };
  const [lo, hi] = s.fatRange;
  const pos = (s.fatKg - lo) / (hi - lo || 1);
  return { level: s.fatKg > hi * 1.3 ? 'veryHigh' : s.fatKg > hi ? 'high' : s.fatKg < lo ? 'low' : 'ok', pos };
}

export function segmentStats(scan: BodyScan | undefined, previous: BodyScan | undefined): Record<SegmentKey, SegmentStat> {
  const out = {} as Record<SegmentKey, SegmentStat>;
  for (const key of SEGMENT_KEYS) {
    const s = scan?.segments?.[key];
    const p = previous?.segments?.[key];
    const l = leanLevel(s);
    const f = fatLevel(s);
    out[key] = {
      key, lean: s?.leanKg, fat: s?.fatKg, leanRange: s?.leanRange, fatRange: s?.fatRange,
      leanLevel: l.level, fatLevel: f.level, leanPos: l.pos, fatPos: f.pos,
      leanDelta: s?.leanKg !== undefined && p?.leanKg !== undefined ? s.leanKg - p.leanKg : undefined,
      fatDelta: s?.fatKg !== undefined && p?.fatKg !== undefined ? s.fatKg - p.fatKg : undefined,
    };
  }
  return out;
}

export interface Imbalance {
  pair: 'arms' | 'legs';
  weaker: SegmentKey;
  pct: number;               // how much less lean mass the weaker side has
  level: 'watch' | 'alert';
}

export function imbalances(stats: Record<SegmentKey, SegmentStat>): Imbalance[] {
  const out: Imbalance[] = [];
  for (const [pair, l, r] of [['arms', 'leftArm', 'rightArm'], ['legs', 'leftLeg', 'rightLeg']] as const) {
    const a = stats[l].lean;
    const b = stats[r].lean;
    if (!a || !b) continue;
    const pct = Math.abs(a - b) / Math.max(a, b) * 100;
    if (pct < 5) continue;
    out.push({ pair, weaker: a < b ? l : r, pct: Math.round(pct), level: pct >= 10 ? 'alert' : 'watch' });
  }
  return out;
}

// ── Colours ───────────────────────────────────────────────────────────────────

export const COLORS = {
  neutral: '#5b6b85',
  weak: '#3b82f6',
  normal: '#22d3ee',
  strong: '#fb923c',
  fatHigh: '#facc15',
  fatVeryHigh: '#ef4444',
  trainLow: '#1e3a8a',
};

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const mix = (a: string, b: string, t: number): [number, number, number] => {
  const x = hex(a), y = hex(b);
  const k = Math.max(0, Math.min(1, t));
  return [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
};

/** One RGB colour and a glow strength (0–1) per region, for the current mode */
export function regionColors(mode: Mode, stats: Record<SegmentKey, SegmentStat>, strength: Record<string, GroupStrength>): { rgb: [number, number, number]; glow: number }[] {
  return REGIONS.map(r => {
    if (mode === 'training') {
      // Strength relative to the user's other groups: blue = lagging, orange = leading
      const g = r.group ? strength[r.group] : undefined;
      if (!g) return { rgb: hex(COLORS.neutral), glow: 0.15 };
      if (!g.sets) return { rgb: hex(COLORS.trainLow), glow: 0.2 };
      if (g.rel === undefined) return { rgb: hex(COLORS.normal), glow: 0.35 };
      if (g.rel < 0) return { rgb: mix(COLORS.normal, COLORS.weak, Math.min(1, -g.rel / 0.6)), glow: 0.55 + Math.min(0.4, -g.rel / 1.5) };
      return { rgb: mix(COLORS.normal, COLORS.strong, Math.min(1, g.rel / 0.6)), glow: 0.55 + Math.min(0.4, g.rel / 1.5) };
    }
    if (!r.segment) return { rgb: hex(COLORS.neutral), glow: 0.15 };
    const s = stats[r.segment];
    if (mode === 'muscle') {
      if (s.leanLevel === 'none') return { rgb: hex(COLORS.neutral), glow: 0.15 };
      if (s.leanLevel === 'low') return { rgb: hex(COLORS.weak), glow: 0.9 };
      if (s.leanLevel === 'high') return { rgb: mix(COLORS.normal, COLORS.strong, 0.6 + Math.min(0.4, (s.leanPos - 1) * 2)), glow: 0.85 };
      return { rgb: mix(COLORS.weak, COLORS.normal, 0.5 + s.leanPos / 2), glow: 0.55 };
    }
    if (s.fatLevel === 'none') return { rgb: hex(COLORS.neutral), glow: 0.15 };
    if (s.fatLevel === 'veryHigh') return { rgb: hex(COLORS.fatVeryHigh), glow: 1 };
    if (s.fatLevel === 'high') return { rgb: mix(COLORS.fatHigh, COLORS.fatVeryHigh, 0.3), glow: 0.85 };
    return { rgb: hex(COLORS.normal), glow: 0.45 };
  });
}

// Points the floating labels hang from (model coordinates)
export const SEGMENT_ANCHORS: Record<SegmentKey, [number, number, number]> = {
  leftArm: [0.25, 1.24, 0.03],
  rightArm: [-0.25, 1.24, 0.03],
  torso: [0, 0.98, 0.14],
  leftLeg: [0.1, 0.42, 0.07],
  rightLeg: [-0.1, 0.42, 0.07],
};
