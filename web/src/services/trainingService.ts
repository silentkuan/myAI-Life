// 健康页唯一会写入的两件事：编辑教练模式、合并重复的运动记录。
// 写法和 myai-life-mcp 一致：加密后只有 id、date 是明文；教练模式每次保存都存一份完整快照。
import { auth } from '../firebaseConfig';
import { db, collection, getDocs, doc, writeBatch } from './dbClient';
import { parsePayload, preparePayload } from './firebaseService';
import { encryptionService } from './encryptionService';
import { healthService } from './healthService';
import { mergeWorkoutPair } from '../utils/training';
import type { CoachMode, CoachModeVersion, Workout } from '../healthTypes';

const VISIBLE_KEYS = ['id', 'date'];

const stripUndefined = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function userPath(name: string): string {
  const uid = auth.currentUser?.uid;
  if (!uid || !db) throw new Error('Not signed in');
  // 没有隐私密钥就会以明文写入，健康数据不允许这样
  if (!encryptionService.isConfigured()) throw new Error('PRIVACY_KEY_REQUIRED');
  return `users/${uid}/${name}`;
}

async function readAll<T>(name: string): Promise<T[]> {
  const uid = auth.currentUser?.uid;
  if (!uid || !db) throw new Error('Not signed in');
  const snap = await getDocs(collection(db, `users/${uid}/${name}`));
  return snap.docs.map((d: any) => parsePayload({ id: d.id, ...d.data() }) as T).filter((x: any) => !x._decryptionFailed);
}

const generateId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const trainingService = {
  async listCoachModes(): Promise<CoachMode[]> {
    return (await readAll<CoachMode>('coachModes')).sort((a, b) => a.name.localeCompare(b.name));
  },

  async listVersions(modeId: string): Promise<CoachModeVersion[]> {
    return (await readAll<CoachModeVersion>('coachModeVersions'))
      .filter(v => v.modeId === modeId)
      .sort((a, b) => b.version - a.version);
  },

  /** 存成新版本（版本号 +1），同时留一份快照 */
  async saveCoachMode(
    current: CoachMode,
    patch: Partial<Pick<CoachMode, 'instructions' | 'description' | 'triggers' | 'isActive'>>,
    changeNote?: string,
  ): Promise<CoachMode> {
    const modes = userPath('coachModes');
    const versions = userPath('coachModeVersions');
    const next: CoachMode = { ...current, ...patch, version: current.version + 1, updatedAt: new Date().toISOString() };
    const snapshot: CoachModeVersion = { ...next, id: `${next.id}-v${next.version}`, modeId: next.id, changeNote };
    const batch = writeBatch(db);
    batch.set(doc(db, modes, next.id), preparePayload(stripUndefined(next), VISIBLE_KEYS));
    batch.set(doc(db, versions, snapshot.id), preparePayload(stripUndefined(snapshot), VISIBLE_KEYS));
    await batch.commit();
    return next;
  },

  /** 回滚不删任何版本：把旧版本的内容存成新的一版 */
  rollbackCoachMode(current: CoachMode, target: CoachModeVersion, note: string): Promise<CoachMode> {
    return this.saveCoachMode(current, {
      instructions: target.instructions,
      description: target.description,
      triggers: target.triggers,
      isActive: target.isActive,
    }, note);
  },

  /** 合并两笔运动：先存档两笔原始记录，再写入合并结果、删掉 secondary（同一个 batch） */
  async mergeWorkouts(primary: Workout, secondary: Workout, useSecondaryFor: string[] = []): Promise<Workout> {
    const workouts = userPath('workouts');
    const archive = userPath('workoutMergeArchive');
    const { merged } = mergeWorkoutPair(primary, secondary, useSecondaryFor);
    const archiveId = generateId('merge');
    const batch = writeBatch(db);
    batch.set(doc(db, archive, archiveId), preparePayload(stripUndefined({
      id: archiveId, date: primary.date, primaryBefore: primary, secondary, mergedAt: new Date().toISOString(), mergedBy: 'health-page',
    }), VISIBLE_KEYS));
    batch.set(doc(db, workouts, primary.id), preparePayload(stripUndefined(merged), VISIBLE_KEYS));
    batch.delete(doc(db, workouts, secondary.id));
    await batch.commit();
    healthService.invalidate();
    return merged;
  },
};
