// Chat reminders — same documents as myai-life-mcp's reminder tools; everything encrypted except id.
import { db, collection, doc, setDoc, deleteDoc, onSnapshot, Unsubscribe } from './dbClient';
import { firebaseService, parsePayload, preparePayload } from './firebaseService';
import { encryptionService } from './encryptionService';
import type { DateReminder, ExpenseCheck, RecurringTask } from '../utils/chatReminders';

const COLLECTION = 'reminderRules';
const META = 'reminderMeta';

const path = (uid: string, name = COLLECTION): string => {
  const p = firebaseService.getCollectionPath(uid, name);
  if (!p) throw new Error('Not signed in');
  return p;
};

export interface ReminderData {
  reminders: DateReminder[];
  checks: ExpenseCheck[];
  tasks: RecurringTask[];
  /** Singapore public holiday dates (kept by the MCP's data.gov.sg sync) — not workdays for expense checks */
  holidays: Set<string>;
  locked: boolean;
}

export const reminderService = {
  // Live, so a "知道了" said to Claude shows up here at once
  subscribe(uid: string, onChange: (data: ReminderData) => void, onError: (e: Error) => void): Unsubscribe {
    let rules: Record<string, any>[] | null = null;
    let holidays = new Set<string>();
    const emit = () => {
      if (!rules) return;
      const ok = rules.filter(d => !d._decryptionFailed);
      onChange({
        reminders: ok.filter(d => d.kind === 'date') as DateReminder[],
        checks: ok.filter(d => d.kind === 'expenseCheck') as ExpenseCheck[],
        tasks: ok.filter(d => d.kind === 'task') as RecurringTask[],
        holidays,
        locked: rules.some(d => d._decryptionFailed),
      });
    };
    const offRules = onSnapshot(collection(db, path(uid)), snap => {
      rules = snap.docs.map(d => parsePayload({ id: d.id, ...d.data() }));
      emit();
    }, onError);
    const offMeta = onSnapshot(collection(db, path(uid, META)), snap => {
      const meta = snap.docs.map(d => parsePayload({ id: d.id, ...d.data() })).find(d => d.id === 'sgHolidays' && !d._decryptionFailed);
      holidays = new Set<string>(Array.isArray(meta?.dates) ? meta.dates : []);
      emit();
    }, e => console.warn('Holiday dates unavailable', e));
    return () => { offRules(); offMeta(); };
  },

  save(uid: string, r: DateReminder | ExpenseCheck | RecurringTask): Promise<void> {
    // Never store reminders in plain text
    if (!encryptionService.isConfigured()) return Promise.reject(new Error('PRIVACY_KEY_REQUIRED'));
    return setDoc(doc(db, path(uid), r.id), preparePayload({ ...r, updatedAt: new Date().toISOString() }, ['id']));
  },

  remove: (uid: string, id: string) => deleteDoc(doc(db, path(uid), id)),
};

export const newReminderId = (): string => `rem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
