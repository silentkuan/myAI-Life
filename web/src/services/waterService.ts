// 喝水记录：和 myai-life-mcp 的 log_water / get_water / delete_water 读写同一个集合（waterIntake）。
// 写法和 MCP 一致：加密后只有 id、date 是明文，一笔一份文档，当天总量是加总出来的。
import { auth } from '../firebaseConfig';
import { db, doc, setDoc, deleteDoc } from './dbClient';
import { preparePayload } from './firebaseService';
import { encryptionService } from './encryptionService';
import { healthService } from './healthService';
import { localToday } from '../utils/healthAnalytics';
import type { WaterLog } from '../healthTypes';

const COLLECTION = 'waterIntake';
const VISIBLE_KEYS = ['id', 'date'];

function collectionPath(): string {
  const uid = auth.currentUser?.uid;
  if (!uid || !db) throw new Error('Not signed in');
  // 没有隐私密钥就会以明文写入，健康数据不允许这样
  if (!encryptionService.isConfigured()) throw new Error('PRIVACY_KEY_REQUIRED');
  return `users/${uid}/${COLLECTION}`;
}

const generateId = () => `water-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const waterService = {
  /** 先建好记录（界面可以马上显示），再用 save 写入 */
  build(amountMl: number, date = localToday(), source: 'manual' | 'quick_button' = 'quick_button'): WaterLog {
    if (!(amountMl > 0 && amountMl <= 5000)) throw new Error('INVALID_AMOUNT');
    return { id: generateId(), date, amountMl: Math.round(amountMl), source, recordedAt: new Date().toISOString() };
  },

  async save(log: WaterLog): Promise<void> {
    await setDoc(doc(db, collectionPath(), log.id), preparePayload(log, VISIBLE_KEYS));
    healthService.invalidate();
  },

  async remove(id: string): Promise<void> {
    await deleteDoc(doc(db, collectionPath(), id));
    healthService.invalidate();
  },
};
