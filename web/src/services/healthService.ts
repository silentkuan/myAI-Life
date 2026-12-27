// 健康数据读取服务。健康记录由 AI 通过 MCP 写入；健康页只编辑教练模式和合并重复的运动（见 trainingService）
import { auth } from '../firebaseConfig';
import { db, collection, getDocs, doc, getDoc } from './dbClient';
import { parsePayload } from './firebaseService';
import type {
  HealthData, HealthProfile, BodyScan, LabReport, Workout, DailyMetrics, Meal, WaterLog, SupplementLog,
} from '../healthTypes';

const COLLECTIONS = {
  scans: 'bodyScans',
  labs: 'labReports',
  workouts: 'workouts',
  metrics: 'dailyMetrics',
  meals: 'mealRecords',
  water: 'waterIntake',
  supplements: 'supplementLogs',
} as const;

// Dashboard 和健康页共用一份数据，短时间内不重复读取
const CACHE_TTL_MS = 60_000;
let cache: { uid: string; at: number; data: Promise<HealthData> } | null = null;

const byDateDesc = (a: { date: string; time?: string; startTime?: string }, b: { date: string; time?: string; startTime?: string }) =>
  `${b.date} ${b.time ?? b.startTime ?? ''}`.localeCompare(`${a.date} ${a.time ?? a.startTime ?? ''}`);

async function readCollection<T>(uid: string, name: string): Promise<T[]> {
  const snapshot = await getDocs(collection(db, `users/${uid}/${name}`));
  return snapshot.docs.map((d: any) => parsePayload({ id: d.id, ...d.data() }) as T);
}

async function load(uid: string): Promise<HealthData> {
  const profileSnap = await getDoc(doc(db, `users/${uid}/healthProfile`, 'main'));
  const profileRaw = profileSnap.exists() ? parsePayload(profileSnap.data()) : {};

  const [scans, labs, workouts, metrics, meals, water, supplements] = await Promise.all([
    readCollection<BodyScan>(uid, COLLECTIONS.scans),
    readCollection<LabReport>(uid, COLLECTIONS.labs),
    readCollection<Workout>(uid, COLLECTIONS.workouts),
    readCollection<DailyMetrics>(uid, COLLECTIONS.metrics),
    readCollection<Meal>(uid, COLLECTIONS.meals),
    readCollection<WaterLog>(uid, COLLECTIONS.water),
    readCollection<SupplementLog>(uid, COLLECTIONS.supplements),
  ]);

  const all = [profileRaw, ...scans, ...labs, ...workouts, ...metrics, ...meals];
  const lockedCount = all.filter((x: any) => x?._decryptionFailed).length;
  const ok = <T,>(list: T[]) => list.filter((x: any) => !x._decryptionFailed);

  return {
    profile: (profileRaw?._decryptionFailed ? {} : profileRaw) as HealthProfile,
    scans: ok(scans).sort(byDateDesc),
    labs: ok(labs).map(r => ({ ...r, items: r.items ?? [] })).sort(byDateDesc),
    workouts: ok(workouts).sort(byDateDesc),
    metrics: ok(metrics).sort(byDateDesc),
    meals: ok(meals).sort(byDateDesc),
    water: ok(water),
    supplements: ok(supplements).sort(byDateDesc),
    lockedCount,
  };
}

export const healthService = {
  /** 写入之后调用，下次读取会重新拿 */
  invalidate() { cache = null; },

  getHealthData(force = false): Promise<HealthData> {
    const uid = auth.currentUser?.uid;
    if (!uid || !db) return Promise.reject(new Error('Not signed in'));
    if (!force && cache && cache.uid === uid && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;
    const data = load(uid);
    cache = { uid, at: Date.now(), data };
    data.catch(() => { cache = null; });
    return data;
  },
};
