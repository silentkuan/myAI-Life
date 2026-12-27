import React, { useEffect, useMemo, useState } from 'react';
import { BellRing, Check, Pause, Play, Plus, Settings2, Trash2, Lock, Ban, ChevronDown, ChevronUp } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { reminderService, newReminderId, ReminderData } from '../../services/reminderService';
import {
  DateReminder, ReminderCategory, ReminderStatus, REMINDER_CATEGORIES, CATEGORY_EMOJI, DEFAULT_LEAD_DAYS,
  reminderStatus, acknowledge, normaliseLeadDays, sgToday, shortDate, whenText,
  ExpenseCheck, missingExpenseDays, skipExpenseDays, newTransportCheck, addDays, weekday,
  RecurringTask, TaskRepeat, TaskOutcome, TaskStatus, taskStatus, completeTask, daysLate,
} from '../../utils/chatReminders';
import { Language, TransactionType } from '../../types';
import { Sheet } from '../health/training/trainingUi';

type T = (typeof TRANSLATIONS)[keyof typeof TRANSLATIONS];
type AnyReminder = DateReminder | ExpenseCheck | RecurringTask;
const LEAD_CHOICES = [60, 30, 14, 7, 3, 1, 0];

const weekdayName = (t: T, w: number) => t.rem_weekdays.split(',')[w];
const dayLabel = (t: T, lang: Language, d: string) => lang === Language.ZH ? `${shortDate(d)}（${weekdayName(t, weekday(d))}）` : `${weekdayName(t, weekday(d))} ${shortDate(d)}`;

function countdown(t: T, days: number): string {
  if (days === 0) return t.rem_today;
  if (days === 1) return t.rem_tomorrow;
  return t.rem_days_left.replace('{n}', String(days));
}
const lateText = (t: T, n: number) => n === 1 ? t.rem_task_late_1 : t.rem_task_late.replace('{n}', String(n));
const taskWhen = (t: T, days: number) => days < 0 ? lateText(t, -days) : countdown(t, days);

function repeatText(t: T, r: TaskRepeat): string {
  if (r.every === 'month') return t.rem_repeat_month_desc.replace('{d}', String(r.day));
  if (r.every === 'week') return t.rem_repeat_week_desc.replace('{d}', r.weekdays.map(w => weekdayName(t, w)).join(', '));
  return t.rem_repeat_days_desc.replace('{n}', String(r.n));
}

function titleOf(t: T, r: DateReminder, s: ReminderStatus): string {
  return s.years && s.years > 0 ? `${r.title}（${t.rem_years.replace('{n}', String(s.years))}）` : r.title;
}

function useReminders(): { data: ReminderData | null; error: boolean } {
  const { user, isPrivacyKeySet } = useAppContext();
  const [data, setData] = useState<ReminderData | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!user) return;
    setData(null);
    setError(false);
    return reminderService.subscribe(user.uid, setData, e => { console.error('Reminder listener failed', e); setError(true); });
  }, [user, isPrivacyKeySet]);
  return { data, error };
}

const btnCls = 'flex items-center gap-1 shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-gray-700 shadow-sm hover:bg-gray-50';

// Dashboard: what Claude is reminding about right now (expense checks, tasks, dates), with the same actions.
const RemindersCard: React.FC = () => {
  const { user, language, showNotification, transactions } = useAppContext();
  const t = TRANSLATIONS[language];
  const { data } = useReminders();
  const [managing, setManaging] = useState(false);
  const today = sgToday();

  const on = useMemo(() => (data?.reminders ?? [])
    .map(r => ({ r, s: reminderStatus(r, today) }))
    .filter(x => x.s.state === 'on')
    .sort((a, b) => a.s.daysLeft! - b.s.daysLeft! || a.r.title.localeCompare(b.r.title)), [data, today]);

  const tasksOn = useMemo(() => (data?.tasks ?? [])
    .map(task => ({ task, s: taskStatus(task, today) }))
    .filter(x => x.s.state === 'on')
    .sort((a, b) => a.s.due!.localeCompare(b.s.due!) || a.task.title.localeCompare(b.task.title)), [data, today]);

  // Expense checks: workdays in the window with nothing of that category logged yet
  const missing = useMemo(() => (data?.checks ?? []).map(c => {
    const from = addDays(today, -c.lookbackDays);
    const logged = new Set(transactions
      .filter(tx => tx.type === TransactionType.EXPENSE && tx.category === c.category && tx.date >= from && tx.date < today)
      .map(tx => tx.date));
    return { c, days: missingExpenseDays(c, logged, data!.holidays, today) };
  }).filter(m => m.days.length), [data, transactions, today]);

  if (!user || !data) return null;

  const save = async (r: AnyReminder) => {
    try { await reminderService.save(user.uid, r); }
    catch (e) { showNotification('error', (e as Error).message === 'PRIVACY_KEY_REQUIRED' ? t.rem_need_key : t.rem_save_failed); }
  };
  const ack = (r: DateReminder) => { const next = acknowledge(r, today); if (next) void save(next); };
  const finish = (task: RecurringTask, outcome: TaskOutcome) => { const next = completeTask(task, today, outcome); if (next) void save(next); };
  const nothing = !missing.length && !tasksOn.length && !on.length;

  return (
    <section className="glass p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold text-gray-800"><BellRing size={18} className="text-rose-500" />{t.rem_title}</div>
        <button onClick={() => setManaging(true)} className="flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700"><Settings2 size={14} />{t.rem_manage}</button>
      </div>
      {data.locked && <p className="mt-2 text-xs text-amber-700 flex items-center gap-1"><Lock size={12} />{t.rem_locked}</p>}
      {nothing && <p className="mt-2 text-sm text-gray-500">{t.rem_none_on}</p>}
      {!nothing && (
        <ul className="mt-3 space-y-2">
          {missing.map(({ c, days }) => (
            <li key={c.id} className="flex items-center gap-3 rounded-xl bg-amber-50/80 px-3 py-2">
              <span className="text-xl" aria-hidden>{c.emoji || '🧾'}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-800">{c.title}</div>
                <div className="text-xs text-amber-700 font-medium">{t.rem_check_missing.replace('{d}', days.map(d => dayLabel(t, language, d)).join(language === Language.ZH ? '、' : ', '))}</div>
              </div>
              <button onClick={() => void save(skipExpenseDays(c, days, today))} title={t.rem_skip_hint} className={btnCls}><Ban size={14} />{t.rem_skip}</button>
            </li>
          ))}
          {tasksOn.map(({ task, s }) => (
            <li key={task.id} className="flex items-center gap-3 rounded-xl bg-sky-50/80 px-3 py-2">
              <span className="text-xl" aria-hidden>{task.emoji || '📋'}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-800 truncate">{task.title}</div>
                <div className={`text-xs font-medium ${s.daysLeft! < 0 ? 'text-red-600' : 'text-sky-700'}`}>{shortDate(s.due!)} · {taskWhen(t, s.daysLeft!)}</div>
              </div>
              <button onClick={() => finish(task, 'skipped')} title={t.rem_task_skip_hint} aria-label={t.rem_task_skip} className={btnCls}><Ban size={14} /><span className="hidden sm:inline">{t.rem_task_skip}</span></button>
              <button onClick={() => finish(task, 'done')} className={btnCls}><Check size={14} />{t.rem_task_done}</button>
            </li>
          ))}
          {on.map(({ r, s }) => (
            <li key={r.id} className="flex items-center gap-3 rounded-xl bg-rose-50/70 px-3 py-2">
              <span className="text-xl" aria-hidden>{r.emoji || CATEGORY_EMOJI[r.category]}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-800 truncate">{titleOf(t, r, s)} <span className="text-gray-500 font-normal">{whenText(r, s.occurrence!)}</span></div>
                <div className="text-xs text-rose-600 font-medium">{countdown(t, s.daysLeft!)}</div>
              </div>
              <button onClick={() => ack(r)} className={btnCls}><Check size={14} />{t.rem_ack}</button>
            </li>
          ))}
        </ul>
      )}
      {managing && <ReminderManager data={data} onSave={save} onClose={() => setManaging(false)} />}
    </section>
  );
};

type Tab = 'tasks' | 'dates' | 'checks';

const ReminderManager: React.FC<{ data: ReminderData; onSave: (r: AnyReminder) => Promise<void>; onClose: () => void }> = ({ data, onSave, onClose }) => {
  const { user, language, showNotification } = useAppContext();
  const t = TRANSLATIONS[language];
  const today = sgToday();
  const [tab, setTab] = useState<Tab>('tasks');
  const [adding, setAdding] = useState(false);

  const remove = async (r: AnyReminder) => {
    if (!user || !window.confirm(t.rem_delete_confirm.replace('{t}', r.title))) return;
    try { await reminderService.remove(user.uid, r.id); } catch { showNotification('error', t.rem_save_failed); }
  };
  const pauseBtn = (r: AnyReminder) => (
    <button onClick={() => onSave({ ...r, isActive: !r.isActive })} className="p-1.5 text-gray-400 hover:text-gray-700" title={r.isActive ? t.rem_pause : t.rem_resume} aria-label={r.isActive ? t.rem_pause : t.rem_resume}>{r.isActive ? <Pause size={16} /> : <Play size={16} />}</button>
  );
  const deleteBtn = (r: AnyReminder) => (
    <button onClick={() => remove(r)} className="p-1.5 text-gray-400 hover:text-red-600" title={t.rem_delete} aria-label={t.rem_delete}><Trash2 size={16} /></button>
  );
  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: 'tasks', label: t.rem_tab_tasks, n: data.tasks.length },
    { key: 'dates', label: t.rem_tab_dates, n: data.reminders.filter(r => reminderStatus(r, today).state !== 'ended').length },
    { key: 'checks', label: t.rem_tab_checks, n: data.checks.length },
  ];

  return (
    <Sheet title={t.rem_title} onClose={onClose}>
      <p className="text-xs text-gray-500">{t.rem_hint}</p>
      <div className="flex gap-1 rounded-xl bg-gray-100 p-1" role="tablist">
        {tabs.map(x => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => { setTab(x.key); setAdding(false); }}
            className={`flex-1 rounded-lg py-1.5 text-sm font-semibold ${tab === x.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
            {x.label} <span className="text-xs text-gray-400">{x.n}</span>
          </button>
        ))}
      </div>
      {tab === 'tasks' && (
        <>
          {adding
            ? <TaskForm onCancel={() => setAdding(false)} onSave={async task => { await onSave(task); setAdding(false); }} />
            : <button onClick={() => setAdding(true)} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700"><Plus size={16} />{t.rem_task_add}</button>}
          {data.tasks.length === 0 ? <p className="text-sm text-gray-400">{t.rem_task_empty}</p> : (
            <ul className="divide-y divide-gray-100">
              {[...data.tasks].sort((a, b) => a.title.localeCompare(b.title)).map(task => (
                <TaskRow key={task.id} task={task} s={taskStatus(task, today)} actions={<>{pauseBtn(task)}{deleteBtn(task)}</>} />
              ))}
            </ul>
          )}
        </>
      )}
      {tab === 'dates' && <DateList reminders={data.reminders} onSave={onSave} adding={adding} setAdding={setAdding} actions={r => <>{pauseBtn(r)}{deleteBtn(r)}</>} />}
      {tab === 'checks' && (
        <div>
          <ul className="divide-y divide-gray-100">
            {data.checks.map(c => (
              <li key={c.id} className="flex items-start gap-3 py-2.5">
                <span className="text-xl mt-0.5" aria-hidden>{c.emoji || '🧾'}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-gray-800">{c.title}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{t.rem_check_desc.replace('{c}', c.category).replace('{n}', String(c.lookbackDays))}</div>
                  {!c.isActive && <span className="inline-block mt-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">{t.rem_state_off}</span>}
                </div>
                {pauseBtn(c)}{deleteBtn(c)}
              </li>
            ))}
          </ul>
          {!data.checks.some(c => c.category === 'Transport') && (
            <button onClick={() => onSave(newTransportCheck())} className="mt-1 w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-600 hover:bg-gray-50"><Plus size={14} />{t.rem_add_transport}</button>
          )}
        </div>
      )}
    </Sheet>
  );
};

const outcomeCls: Record<TaskOutcome, string> = { done: 'text-emerald-600', skipped: 'text-gray-400', acknowledged: 'text-sky-600' };

// One task with its state and, when opened, the record of past rounds
const TaskRow: React.FC<{ task: RecurringTask; s: TaskStatus; actions: React.ReactNode }> = ({ task, s, actions }) => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  const [open, setOpen] = useState(false);
  const outcomeLabel: Record<TaskOutcome, string> = { done: t.rem_outcome_done, skipped: t.rem_outcome_skipped, acknowledged: t.rem_outcome_ack };
  const badge = s.state === 'on'
    ? <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${s.daysLeft! < 0 ? 'bg-red-100 text-red-700' : 'bg-sky-100 text-sky-700'}`}>{shortDate(s.due!)} · {taskWhen(t, s.daysLeft!)}</span>
    : s.state === 'off'
      ? <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">{t.rem_state_off}</span>
      : <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{t.rem_task_next.replace('{d}', shortDate(s.next!))}</span>;
  const history = [...task.history].reverse();
  return (
    <li className="py-2.5">
      <div className="flex items-start gap-3">
        <span className="text-xl mt-0.5" aria-hidden>{task.emoji || '📋'}</span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-gray-800">{task.title}</div>
          <div className="text-xs text-gray-500 mt-0.5">{repeatText(t, task.repeat)}{task.leadDays > 0 && ` · ${t.rem_task_lead_desc.replace('{n}', String(task.leadDays))}`}</div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            {badge}
            {s.last && <span className="text-[11px] text-gray-400">{t.rem_task_last.replace('{d}', shortDate(s.last.date))} <span className={outcomeCls[s.last.outcome]}>{outcomeLabel[s.last.outcome]}</span></span>}
          </div>
          {history.length > 0 && (
            <button onClick={() => setOpen(o => !o)} className="mt-1 flex items-center gap-0.5 text-[11px] font-semibold text-blue-600">
              {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}{t.rem_task_history.replace('{n}', String(history.length))}
            </button>
          )}
        </div>
        {actions}
      </div>
      {open && (
        <ul className="ml-9 mt-1.5 space-y-0.5 text-xs text-gray-600">
          {history.map(h => (
            <li key={`${h.due}-${h.at}`} className="flex gap-2">
              <span className="w-24 shrink-0">{t.rem_task_due.replace('{d}', shortDate(h.due))}</span>
              <span className={outcomeCls[h.outcome]}>{outcomeLabel[h.outcome]}</span>
              <span className="text-gray-400">{shortDate(h.date)}{daysLate(h) > 0 && ` · ${lateText(t, daysLate(h))}`}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

const TaskForm: React.FC<{ onSave: (task: RecurringTask) => Promise<void>; onCancel: () => void }> = ({ onSave, onCancel }) => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  const [title, setTitle] = useState('');
  const [every, setEvery] = useState<TaskRepeat['every']>('month');
  const [day, setDay] = useState(1);
  const [weekdays, setWeekdays] = useState<number[]>([0]);
  const [n, setN] = useState(7);
  const [lead, setLead] = useState(0);
  const [saving, setSaving] = useState(false);
  const valid = title.trim() && (every !== 'week' || weekdays.length > 0) && day >= 1 && day <= 31 && n >= 1;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const repeat: TaskRepeat = every === 'month' ? { every, day } : every === 'week' ? { every, weekdays: [...weekdays].sort() } : { every, n };
    await onSave({ id: newReminderId(), kind: 'task', title: title.trim(), repeat, leadDays: lead, startDate: sgToday(), isActive: true, history: [], createdAt: new Date().toISOString() });
    setSaving(false);
  };
  const toggleDay = (w: number) => setWeekdays(ws => ws.includes(w) ? ws.filter(x => x !== w) : [...ws, w]);

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-gray-200 p-3">
      <label className="block text-xs font-medium text-gray-500">{t.rem_name}
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={60} placeholder={t.rem_task_name_ph} className={`${inputCls} mt-1`} required />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-gray-500">{t.rem_task_repeat}
          <select value={every} onChange={e => setEvery(e.target.value as TaskRepeat['every'])} className={`${inputCls} mt-1`}>
            <option value="month">{t.rem_repeat_month}</option>
            <option value="week">{t.rem_repeat_week}</option>
            <option value="days">{t.rem_repeat_days}</option>
          </select>
        </label>
        {every === 'month' && (
          <label className="block text-xs font-medium text-gray-500">{t.rem_task_day}
            <input type="number" min={1} max={31} value={day} onChange={e => setDay(Number(e.target.value))} className={`${inputCls} mt-1`} />
          </label>
        )}
        {every === 'days' && (
          <label className="block text-xs font-medium text-gray-500">{t.rem_task_every_n}
            <input type="number" min={1} max={365} value={n} onChange={e => setN(Number(e.target.value))} className={`${inputCls} mt-1`} />
          </label>
        )}
      </div>
      {every === 'week' && (
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map(w => (
            <button type="button" key={w} onClick={() => toggleDay(w)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${weekdays.includes(w) ? 'bg-sky-500 border-sky-500 text-white' : 'bg-white border-gray-300 text-gray-600'}`}>{weekdayName(t, w)}</button>
          ))}
        </div>
      )}
      <label className="block text-xs font-medium text-gray-500">{t.rem_task_lead}
        <select value={lead} onChange={e => setLead(Number(e.target.value))} className={`${inputCls} mt-1`}>
          {[0, 1, 2, 3, 5, 7].map(x => <option key={x} value={x}>{x === 0 ? t.rem_lead_0 : t.rem_lead_n.replace('{n}', String(x))}</option>)}
        </select>
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-600">{t.rem_cancel}</button>
        <button type="submit" disabled={!valid || saving} className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">{t.rem_save}</button>
      </div>
    </form>
  );
};

const DateList: React.FC<{ reminders: DateReminder[]; onSave: (r: AnyReminder) => Promise<void>; adding: boolean; setAdding: (b: boolean) => void; actions: (r: DateReminder) => React.ReactNode }> = ({ reminders, onSave, adding, setAdding, actions }) => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  const today = sgToday();
  const rows = reminders
    .map(r => ({ r, s: reminderStatus(r, today) }))
    .filter(x => x.s.state !== 'ended')
    .sort((a, b) => (a.s.occurrence ?? '9999').localeCompare(b.s.occurrence ?? '9999'));
  const stateLabel = (r: DateReminder, s: ReminderStatus) => {
    if (s.state === 'waiting') return t.rem_state_waiting.replace('{d}', shortDate(addDays(s.occurrence!, -Math.max(...r.leadDays))));
    return { on: t.rem_state_on, acknowledged: t.rem_state_acknowledged, off: t.rem_state_off, ended: t.rem_state_ended }[s.state];
  };
  const stateCls = { on: 'bg-rose-100 text-rose-700', acknowledged: 'bg-emerald-100 text-emerald-700', waiting: 'bg-gray-100 text-gray-500', off: 'bg-gray-100 text-gray-400', ended: 'bg-gray-100 text-gray-400' };
  return (
    <>
      {adding
        ? <ReminderForm onCancel={() => setAdding(false)} onSave={async r => { await onSave(r); setAdding(false); }} />
        : <button onClick={() => setAdding(true)} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700"><Plus size={16} />{t.rem_add}</button>}
      {rows.length === 0 ? <p className="text-sm text-gray-400">{t.rem_empty}</p> : (
        <ul className="divide-y divide-gray-100">
          {rows.map(({ r, s }) => (
            <li key={r.id} className="flex items-start gap-3 py-2.5">
              <span className="text-xl mt-0.5" aria-hidden>{r.emoji || CATEGORY_EMOJI[r.category]}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-800">{titleOf(t, r, s)}</div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {r.yearly ? `${t.rem_every_year} ${shortDate(r.date)}` : (s.occurrence ? whenText(r, s.occurrence) : r.date)}
                  {s.daysLeft !== null && ` · ${countdown(t, s.daysLeft)}`}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${stateCls[s.state]}`}>{stateLabel(r, s)}</span>
                  {r.source === 'data.gov.sg' && <span className="text-[11px] text-gray-400">{t.rem_from_gov}</span>}
                  {r.note && !(s.occurrence && whenText(r, s.occurrence) === r.note) && <span className="text-[11px] text-gray-400">{r.note}</span>}
                </div>
              </div>
              {actions(r)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

const inputCls = 'w-full rounded-lg border border-gray-300 p-2 bg-white text-sm';

const ReminderForm: React.FC<{ onSave: (r: DateReminder) => Promise<void>; onCancel: () => void }> = ({ onSave, onCancel }) => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState<ReminderCategory>('festival');
  const [yearly, setYearly] = useState(true);
  const [leads, setLeads] = useState<number[]>(DEFAULT_LEAD_DAYS);
  const [saving, setSaving] = useState(false);
  const valid = title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(date) && leads.length > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const now = new Date().toISOString();
    await onSave({ id: newReminderId(), kind: 'date', title: title.trim(), date, category, yearly, leadDays: normaliseLeadDays(leads), isActive: true, createdAt: now });
    setSaving(false);
  };
  const toggleLead = (n: number) => setLeads(ls => ls.includes(n) ? ls.filter(x => x !== n) : [...ls, n]);

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-gray-200 p-3">
      <label className="block text-xs font-medium text-gray-500">{t.rem_name}
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={60} placeholder={t.rem_name_ph} className={`${inputCls} mt-1`} required />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-gray-500">{t.rem_date}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${inputCls} mt-1`} required />
        </label>
        <label className="block text-xs font-medium text-gray-500">{t.rem_type}
          <select value={category} onChange={e => setCategory(e.target.value as ReminderCategory)} className={`${inputCls} mt-1`}>
            {REMINDER_CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_EMOJI[c]} {t[`rem_cat_${c}` as keyof T] as string}</option>)}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={yearly} onChange={e => setYearly(e.target.checked)} />{t.rem_yearly}
      </label>
      <div>
        <div className="text-xs font-medium text-gray-500 mb-1.5">{t.rem_lead_days}</div>
        <div className="flex flex-wrap gap-1.5">
          {LEAD_CHOICES.map(n => (
            <button type="button" key={n} onClick={() => toggleLead(n)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${leads.includes(n) ? 'bg-rose-500 border-rose-500 text-white' : 'bg-white border-gray-300 text-gray-600'}`}>
              {n === 0 ? t.rem_lead_0 : t.rem_lead_n.replace('{n}', String(n))}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-600">{t.rem_cancel}</button>
        <button type="submit" disabled={!valid || saving} className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">{t.rem_save}</button>
      </div>
    </form>
  );
};

export default RemindersCard;
