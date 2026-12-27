// 每日补充品：和 myai-life-mcp 的 take_supplements / get_supplement_plan 读写同一个集合（supplementLogs）。
// 写法和 MCP 一致：加密后只有 id、date 是明文，一次服用一份文档，用 planItemId 对应计划的项目。
import { auth } from '../firebaseConfig';
import { db, doc, setDoc, deleteDoc } from './dbClient';
import { preparePayload } from './firebaseService';
import { encryptionService } from './encryptionService';
import { healthService } from './healthService';
import type { Meal, SupplementLog, SupplementPlanItem } from '../healthTypes';

const COLLECTION = 'supplementLogs';
const VISIBLE_KEYS = ['id', 'date'];

function collectionPath(): string {
  const uid = auth.currentUser?.uid;
  if (!uid || !db) throw new Error('Not signed in');
  // 没有隐私密钥就会以明文写入，健康数据不允许这样
  if (!encryptionService.isConfigured()) throw new Error('PRIVACY_KEY_REQUIRED');
  return `users/${uid}/${COLLECTION}`;
}

const generateId = () => `supp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
const mentions = (text: string | undefined, terms: string[]) => !!text && terms.some(t => norm(text).includes(t));

/** 和 MCP 同样的判断：有对应的补充品记录，或记了一餐用到这个食物 / 提到这个名字，就算吃了 */
export function takenBy(item: SupplementPlanItem, logs: SupplementLog[], meals: Meal[]): SupplementLog | Meal | undefined {
  const terms = [item.name, ...(item.keywords ?? [])].map(norm).filter(Boolean);
  return logs.find(l => l.planItemId === item.id || (!l.planItemId && mentions(l.name, terms)))
    ?? meals.find(m => (item.foodId && m.foodId === item.foodId) || mentions(m.description, terms));
}

export const supplementService = {
  build(item: SupplementPlanItem, date: string): SupplementLog {
    const now = new Date();
    return {
      id: generateId(), date, name: item.name, ...(item.dose ? { dose: item.dose } : {}),
      time: now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), planItemId: item.id, createdAt: now.toISOString(),
    };
  },

  async save(log: SupplementLog): Promise<void> {
    await setDoc(doc(db, collectionPath(), log.id), preparePayload(log, VISIBLE_KEYS));
    healthService.invalidate();
  },

  async remove(id: string): Promise<void> {
    await deleteDoc(doc(db, collectionPath(), id));
    healthService.invalidate();
  },
};
