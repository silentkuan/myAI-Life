// Monthly investment plan storage. Same documents as myai-life-mcp (see utils/investPlan.ts); everything encrypted except id.
import { db, collection, doc, setDoc, deleteDoc, onSnapshot, Unsubscribe } from './dbClient';
import { firebaseService, parsePayload, preparePayload } from './firebaseService';
import type { InvestmentPlan, InvestmentState, InvestEvent, InvestAlert } from '../utils/investPlan';

const PLAN = 'investmentPlan';
const EVENTS = 'investmentEvents';
const ALERTS = 'investmentAlerts';

export interface InvestPlanData {
  plan: InvestmentPlan | null;
  state: InvestmentState;
  events: InvestEvent[];
  alerts: InvestAlert[];
  locked: boolean;
}

const path = (uid: string, name: string): string => {
  const p = firebaseService.getCollectionPath(uid, name);
  if (!p) throw new Error('Not signed in');
  return p;
};

const save = (uid: string, name: string, id: string, data: object) =>
  setDoc(doc(db, path(uid, name), id), preparePayload({ ...data, id }, ['id']));

export const investPlanService = {
  // Live view of the plan, so changes made through MCP or by the daily check show up at once
  subscribe(uid: string, onChange: (data: InvestPlanData) => void, onError: (e: Error) => void): Unsubscribe {
    const data: InvestPlanData = { plan: null, state: { id: 'state', watch: {}, release: null }, events: [], alerts: [], locked: false };
    const ready = { plan: false, events: false, alerts: false };
    const locks = { plan: false, events: false, alerts: false };
    const emit = () => {
      if (ready.plan && ready.events && ready.alerts) onChange({ ...data, locked: locks.plan || locks.events || locks.alerts });
    };
    const parseAll = (snap: { docs: { id: string; data: () => object }[] }) =>
      snap.docs.map(d => parsePayload({ id: d.id, ...d.data() }));

    const unsubs = [
      onSnapshot(collection(db, path(uid, PLAN)), (snap: any) => {
        const docs = parseAll(snap);
        locks.plan = docs.some(d => d._decryptionFailed);
        const ok = docs.filter(d => !d._decryptionFailed);
        data.plan = (ok.find(d => d.id === 'main') as InvestmentPlan) ?? null;
        data.state = { id: 'state', watch: {}, release: null, ...(ok.find(d => d.id === 'state') ?? {}) } as InvestmentState;
        ready.plan = true;
        emit();
      }, onError),
      onSnapshot(collection(db, path(uid, EVENTS)), (snap: any) => {
        const docs = parseAll(snap);
        locks.events = docs.some(d => d._decryptionFailed);
        data.events = docs.filter(d => !d._decryptionFailed).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))) as InvestEvent[];
        ready.events = true;
        emit();
      }, onError),
      onSnapshot(collection(db, path(uid, ALERTS)), (snap: any) => {
        const docs = parseAll(snap);
        locks.alerts = docs.some(d => d._decryptionFailed);
        data.alerts = docs.filter(d => !d._decryptionFailed).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))) as InvestAlert[];
        ready.alerts = true;
        emit();
      }, onError),
    ];
    return () => unsubs.forEach(u => u());
  },

  savePlan: (uid: string, plan: InvestmentPlan) => save(uid, PLAN, 'main', { ...plan, updatedAt: new Date().toISOString() }),
  // The daily check rewrites this; the web only adds Claude's result to the watch
  saveState: (uid: string, state: InvestmentState) => save(uid, PLAN, 'state', state),
  saveEvent: (uid: string, e: InvestEvent) => save(uid, EVENTS, e.id, e),
  deleteEvent: (uid: string, id: string) => deleteDoc(doc(db, path(uid, EVENTS), id)),
  saveAlert: (uid: string, a: InvestAlert) => save(uid, ALERTS, a.id, a),
};

export const newInvestId = (prefix: string): string => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
