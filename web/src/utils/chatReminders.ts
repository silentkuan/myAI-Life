// Date reminders — same documents and rules as myai-life-mcp (src/chatReminders.ts); keep the two in step.
// A reminder point (N days before the date) stays "on" until acknowledged; the next point brings it back;
// past one-off dates end, yearly ones wait for next year.

export type ReminderCategory = 'anniversary' | 'festival' | 'holiday' | 'birthday' | 'custom';
export const REMINDER_CATEGORIES: ReminderCategory[] = ['festival', 'anniversary', 'birthday', 'holiday', 'custom'];

export interface DateReminder {
  id: string;
  kind: 'date';
  title: string;
  emoji?: string;
  category: ReminderCategory;
  date: string;          // YYYY-MM-DD; yearly ones keep their first date (e.g. 2020-06-01)
  yearly: boolean;
  leadDays: number[];    // days before the date, e.g. [60, 30, 7, 1, 0]
  note?: string;
  source?: string;
  isActive: boolean;
  ack?: { occurrence: string; lead: number; at: string };
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_LEAD_DAYS = [60, 30, 7, 1, 0];
export type ReminderState = 'waiting' | 'on' | 'acknowledged' | 'ended' | 'off';

export interface ReminderStatus {
  occurrence: string | null;
  daysLeft: number | null;
  point: number | null;
  state: ReminderState;
  years: number | null;
}

export const CATEGORY_EMOJI: Record<ReminderCategory, string> = {
  anniversary: '💝', festival: '🎉', holiday: '🏖️', birthday: '🎂', custom: '🔔',
};

const toUtc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / 86400_000);
const validDate = (d: string) => !Number.isNaN(toUtc(d)) && new Date(toUtc(d)).toISOString().slice(0, 10) === d;
export const sgToday = (now: Date = new Date()) => new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
export const shortDate = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** Multi-day public holidays carry their span in the note, e.g. 2/6–2/8（2/8 补假） */
export const whenText = (r: DateReminder, occurrence: string) =>
  r.category === 'holiday' && !r.yearly && r.note && r.note.startsWith(shortDate(occurrence)) ? r.note : shortDate(occurrence);

export function nextOccurrence(r: Pick<DateReminder, 'date' | 'yearly'>, today: string): string | null {
  if (!r.yearly) return r.date >= today ? r.date : null;
  if (r.date >= today) return r.date;
  const inYear = (y: number) => {
    const d = `${y}-${r.date.slice(5)}`;
    return validDate(d) ? d : `${y}-02-28`;
  };
  const year = Number(today.slice(0, 4));
  const thisYear = inYear(year);
  return thisYear >= today ? thisYear : inYear(year + 1);
}

export function reminderStatus(r: DateReminder, today: string): ReminderStatus {
  const occurrence = nextOccurrence(r, today);
  if (!occurrence) return { occurrence: null, daysLeft: null, point: null, state: 'ended', years: null };
  const daysLeft = daysBetween(today, occurrence);
  const reached = r.leadDays.filter(l => l >= daysLeft);
  const point = reached.length ? Math.min(...reached) : null;
  const years = r.yearly && r.category === 'anniversary' ? Number(occurrence.slice(0, 4)) - Number(r.date.slice(0, 4)) : null;
  const acked = !!r.ack && r.ack.occurrence === occurrence && point !== null && r.ack.lead <= point;
  const state: ReminderState = !r.isActive ? 'off' : point === null ? 'waiting' : acked ? 'acknowledged' : 'on';
  return { occurrence, daysLeft, point, state, years };
}

/** Current point (or, with wholeDate, every point up to this date) marked as known; null if nothing is on. */
export function acknowledge(r: DateReminder, today: string, wholeDate = false): DateReminder | null {
  const s = reminderStatus(r, today);
  if (s.state !== 'on' || s.occurrence === null || s.point === null) return null;
  return { ...r, ack: { occurrence: s.occurrence, lead: wholeDate ? 0 : s.point, at: new Date().toISOString() } };
}

export const normaliseLeadDays = (days: number[]): number[] =>
  [...new Set(days.map(d => Math.floor(d)).filter(d => d >= 0 && d <= 366))].sort((a, b) => b - a);

// ── Expense checks (e.g. the transport fee) — same as myai-life-mcp ──────────

/** Workdays (not public holidays) in the look-back window with no expense of `category` yet; clears once logged. */
export interface ExpenseCheck {
  id: string;
  kind: 'expenseCheck';
  title: string;
  emoji?: string;
  category: string;
  weekdays: number[];      // 0 = Sunday … 6 = Saturday
  lookbackDays: number;
  skipDates: string[];     // days that need nothing (no ride, leave, WFH)
  startDate?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const TRANSPORT_CHECK_ID = 'rem-transport';
export const addDays = (d: string, n: number) => new Date(toUtc(d) + n * 86400_000).toISOString().slice(0, 10);
export const weekday = (d: string) => new Date(toUtc(d)).getUTCDay();

export function missingExpenseDays(c: ExpenseCheck, loggedDates: Set<string>, holidays: Set<string>, today: string): string[] {
  if (!c.isActive) return [];
  const out: string[] = [];
  for (let i = c.lookbackDays; i >= 1; i--) {
    const d = addDays(today, -i);
    if (c.startDate && d < c.startDate) continue;
    if (!c.weekdays.includes(weekday(d)) || holidays.has(d) || c.skipDates.includes(d) || loggedDates.has(d)) continue;
    out.push(d);
  }
  return out;
}

export function skipExpenseDays(c: ExpenseCheck, days: string[], today: string): ExpenseCheck {
  const from = addDays(today, -c.lookbackDays);
  return { ...c, skipDates: [...new Set([...c.skipDates, ...days])].filter(d => d >= from).sort() };
}

export const newTransportCheck = (): ExpenseCheck => ({
  id: TRANSPORT_CHECK_ID, kind: 'expenseCheck', title: '交通费', emoji: '🚇', category: 'Transport',
  weekdays: [1, 2, 3, 4, 5], lookbackDays: 7, skipDates: [], isActive: true, createdAt: new Date().toISOString(),
});

// ── Recurring tasks — same as myai-life-mcp ──────────────────────────────────

export type TaskRepeat =
  | { every: 'month'; day: number }
  | { every: 'week'; weekdays: number[] }
  | { every: 'days'; n: number };
export type TaskOutcome = 'done' | 'skipped' | 'acknowledged';
export interface TaskRecord { due: string; outcome: TaskOutcome; date: string; at: string }

export interface RecurringTask {
  id: string;
  kind: 'task';
  title: string;
  emoji?: string;
  repeat: TaskRepeat;
  leadDays: number;
  startDate: string;
  note?: string;
  isActive: boolean;
  history: TaskRecord[];
  createdAt?: string;
  updatedAt?: string;
}

export interface TaskStatus {
  state: 'on' | 'waiting' | 'off';
  due: string | null;
  daysLeft: number | null;   // negative = late
  next: string | null;
  last: TaskRecord | null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`;
};
const monthlyDue = (ym: string, day: number) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad2(Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate()))}`;
};
const handled = (t: RecurringTask, due: string) => t.history.some(h => h.due === due);
const lastRecord = (t: RecurringTask): TaskRecord | null =>
  t.history.length ? [...t.history].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at))[t.history.length - 1] : null;

export function currentDue(t: RecurringTask, today: string): string | null {
  const horizon = addDays(today, t.leadDays);
  let d: string | null = null;
  const r = t.repeat;
  if (r.every === 'month') {
    d = monthlyDue(horizon.slice(0, 7), r.day);
    if (d > horizon) d = monthlyDue(shiftMonth(horizon.slice(0, 7), -1), r.day);
  } else if (r.every === 'week') {
    for (let i = 0; i < 7 && !d; i++) if (r.weekdays.includes(weekday(addDays(horizon, -i)))) d = addDays(horizon, -i);
  } else {
    const last = lastRecord(t);
    d = last ? addDays(last.date, r.n) : t.startDate;
    if (d > horizon) d = null;
  }
  return d && d >= t.startDate ? d : null;
}

export function upcomingDue(t: RecurringTask, today: string): string {
  const r = t.repeat;
  const from = today > t.startDate ? today : t.startDate;
  if (r.every === 'month') {
    let ym = from.slice(0, 7);
    for (let i = 0; i < 36; i++, ym = shiftMonth(ym, 1)) {
      const d = monthlyDue(ym, r.day);
      if (d >= from && !handled(t, d)) return d;
    }
  } else if (r.every === 'week') {
    for (let i = 0; i < 21; i++) {
      const d = addDays(from, i);
      if (r.weekdays.includes(weekday(d)) && !handled(t, d)) return d;
    }
  } else {
    const last = lastRecord(t);
    return last ? addDays(last.date, r.n) : t.startDate;
  }
  return from;
}

export function taskStatus(t: RecurringTask, today: string): TaskStatus {
  const last = lastRecord(t);
  const due = t.isActive ? currentDue(t, today) : null;
  if (due && !handled(t, due)) return { state: 'on', due, daysLeft: daysBetween(today, due), next: null, last };
  return { state: t.isActive ? 'waiting' : 'off', due: null, daysLeft: null, next: upcomingDue(t, today), last };
}

export function completeTask(t: RecurringTask, today: string, outcome: TaskOutcome): RecurringTask | null {
  const s = taskStatus(t, today);
  if (s.state !== 'on' || !s.due) return null;
  return { ...t, history: [...t.history, { due: s.due, outcome, date: today, at: new Date().toISOString() }].slice(-100) };
}

export const daysLate = (r: TaskRecord) => Math.max(0, daysBetween(r.due, r.date));
