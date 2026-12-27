import React, { useState } from 'react';
import { CalendarClock, PiggyBank, Settings2, Bell, TrendingDown, Loader2, Lock, Trash2, Check, SkipForward, SearchCheck, ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import {
  InvestmentPlan, InvestAlert, InvestEvent, ClaudeCheck, SymbolWatch, compareWithClaude, monthSummary, reserveBalance, monthlySplit, tierMode, tierRules, tierPrice,
  addMonths, monthOf, sgToday,
} from '../../utils/investPlan';
import { investPlanService, newInvestId } from '../../services/investPlanService';
import { getPullbackWithClaude } from '../../services/geminiService';
import { useInvestmentPlan } from './useInvestmentPlan';
import PlanSettingsModal from './PlanSettingsModal';
import PlanPurchaseModal, { PurchasePrefill } from './PlanPurchaseModal';
import ConfirmationModal from '../ConfirmationModal';

export const fmtMoney = (currency: string, n: number): string =>
  `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

// Claude's independent read next to the websites' numbers
const ClaudeBadge: React.FC<{ check: ClaudeCheck; t: Record<string, string>; ours?: { close?: number; high?: number } }> = ({ check, t, ours }) => {
  const style = { ok: 'bg-green-50 text-green-800 border-green-200', mismatch: 'bg-amber-50 text-amber-800 border-amber-200', unavailable: 'bg-gray-50 text-gray-600 border-gray-200' }[check.status];
  const label = { ok: `✅ ${t.ip_claude_ok}`, mismatch: `⚠️ ${t.ip_claude_mismatch}`, unavailable: `❔ ${t.ip_claude_unavailable}` }[check.status];
  return (
    <div className={`rounded-lg border px-2.5 py-1.5 text-xs ${style}`}>
      <div className="font-semibold">{label}</div>
      {check.status !== 'unavailable' && (
        <div>Claude: {t.ip_claude_close} {check.lastClose}{check.lastCloseDate ? ` (${check.lastCloseDate})` : ''} · {t.ip_high52} {check.high52}</div>
      )}
      {check.status === 'mismatch' && ours && <div>{t.ip_websites}: {t.ip_claude_close} {ours.close} · {t.ip_high52} {ours.high}</div>}
    </div>
  );
};

const inputCls = 'rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500';

const InvestmentPlanPanel: React.FC = () => {
  const { user, language, showNotification, hasClaude } = useAppContext();
  const t = TRANSLATIONS[language];
  const tt = t as unknown as Record<string, string>;
  const { data, error } = useInvestmentPlan();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFrom, setSettingsFrom] = useState<string | undefined>(undefined);
  const [viewMonth, setViewMonth] = useState<string | null>(null);
  const [purchase, setPurchase] = useState<PurchasePrefill | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [toDelete, setToDelete] = useState<InvestEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [claudeBusy, setClaudeBusy] = useState(false);

  if (error) return <div className="glass p-5 text-sm text-red-600">{t.ip_load_failed}</div>;
  if (!data) return <div className="glass p-8 flex justify-center"><Loader2 className="animate-spin text-indigo-500" /></div>;

  const { plan, state, events, alerts, locked } = data;
  const month = monthOf(sgToday());

  if (!plan) {
    return (
      <div className="glass p-6 space-y-4 text-center">
        {locked ? (
          <p className="text-sm text-amber-700 flex items-center justify-center gap-2"><Lock size={16} />{t.ip_locked}</p>
        ) : (
          <>
            <PiggyBank className="mx-auto text-indigo-500" size={36} />
            <h3 className="text-lg font-bold text-gray-800">{t.ip_title}</h3>
            <p className="text-sm text-gray-500 max-w-md mx-auto">{t.ip_setup_intro}</p>
            <button onClick={() => setSettingsOpen(true)} className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700">{t.ip_create}</button>
          </>
        )}
        {settingsOpen && <PlanSettingsModal plan={null} onClose={() => setSettingsOpen(false)} />}
      </div>
    );
  }

  const summary = monthSummary(plan, events, state.release, month);
  const balance = reserveBalance(plan, events, month);
  const mode = tierMode(plan, balance);
  // Before the plan starts there is nothing to buy this month: show its first month instead
  const notStarted = month < plan.startMonth;
  const homeMonth = notStarted ? plan.startMonth : month;
  const shown = viewMonth ?? homeMonth;
  const when: 'past' | 'now' | 'future' = shown < month ? 'past' : shown > month ? 'future' : 'now';
  const view = monthSummary(plan, events, state.release, shown);
  const viewSplit = monthlySplit(plan, shown);
  const split = monthlySplit(plan, homeMonth);
  const viewBuys = events.filter(e => e.month === shown && (e.type === 'monthly_buy' || e.type === 'reserve_use'));
  const openSettings = (from?: string) => { setSettingsFrom(from); setSettingsOpen(true); };
  const openAlerts = alerts.filter(a => a.status === 'open');
  const run = async (fn: () => Promise<void>) => {
    if (!user) return;
    setBusy(true);
    try { await fn(); showNotification('success', t.ip_saved); }
    catch (e) { console.error(e); showNotification('error', t.ip_save_failed); }
    finally { setBusy(false); }
  };

  // Also used to fill in a past month that was bought but never recorded
  const startMonthlyBuy = () => {
    if (!view.symbol) return;
    const release = view.releaseAmount > 0 && !view.releaseDone && view.releaseSymbol === view.symbol;
    const releaseAlert = release ? openAlerts.find(a => a.kind === 'release' && a.month === shown) : undefined;
    setPurchase({
      month: shown, symbol: view.symbol, monthlyAmount: view.buyAmount,
      reserveAmount: release ? (releaseAlert?.suggestedAmount ?? view.releaseAmount) : 0, alert: releaseAlert,
    });
  };
  const buyAlert = (a: InvestAlert) => {
    // A release alert in a month whose stock it matches also carries the month's buy, so it is one order
    const withMonthly = a.kind === 'release' && summary.status === 'pending' && summary.symbol === a.symbol;
    setPurchase({ month, symbol: a.symbol, monthlyAmount: withMonthly ? summary.buyAmount : 0, reserveAmount: a.suggestedAmount, alert: a });
  };
  const skipMonth = () => run(() => investPlanService.saveEvent(user!.uid, {
    id: newInvestId('inv'), type: 'skip', date: sgToday(), month: shown, amount: 0, createdAt: new Date().toISOString(),
  }));
  const dismiss = (a: InvestAlert) => run(() => investPlanService.saveAlert(user!.uid, { ...a, status: 'dismissed' }));
  const saveAdjust = () => {
    const n = Number(adjustAmount);
    if (!Number.isFinite(n) || n === 0) { showNotification('error', t.ip_invalid); return; }
    run(async () => {
      await investPlanService.saveEvent(user!.uid, {
        id: newInvestId('inv'), type: 'reserve_adjust', date: sgToday(), month, amount: Math.round(n * 100) / 100,
        note: adjustNote.trim() || undefined, createdAt: new Date().toISOString(),
      });
      setAdjustOpen(false); setAdjustAmount(''); setAdjustNote('');
    });
  };
  const deleteEvent = (e: InvestEvent) => run(async () => {
    await investPlanService.deleteEvent(user!.uid, e.id);
    const alert = e.alertId ? alerts.find(a => a.id === e.alertId) : undefined;
    if (alert && alert.status === 'done') await investPlanService.saveAlert(user!.uid, { ...alert, status: 'open' });
    setToDelete(null);
  });

  const checkWithClaude = async (list: SymbolWatch[]) => {
    if (!user || list.length === 0) return;
    setClaudeBusy(true);
    try {
      const answers = await getPullbackWithClaude(list.map(w => ({ symbol: w.symbol, market: plan.holdings.find(h => h.symbol === w.symbol)?.market ?? 'US' })));
      // No answer: keep whatever result is already shown rather than replacing it with "could not check"
      if (!answers) { showNotification('error', t.ip_claude_unavailable); return; }
      const checkedAt = new Date().toISOString();
      const watch = { ...state.watch };
      for (const w of list) {
        const answer = answers.find(a => a.symbol.toUpperCase() === w.symbol) ?? null;
        watch[w.symbol] = { ...w, claude: compareWithClaude(w, answer, checkedAt) };
      }
      await investPlanService.saveState(user.uid, { ...state, watch });
      showNotification('success', t.ip_saved);
    } catch (e) {
      console.error('Claude pullback check failed', e);
      showNotification('error', t.ip_claude_unavailable);
    } finally {
      setClaudeBusy(false);
    }
  };

  const badge = when === 'future'
    ? { label: t.ip_planned, cls: 'bg-indigo-100 text-indigo-700' }
    : view.status === 'pending' && when === 'past'
      ? { label: t.ip_no_record, cls: 'bg-gray-100 text-gray-500' }
      : {
          label: { pending: t.ip_status_pending, done: t.ip_status_done, skipped: t.ip_status_skipped }[view.status],
          cls: { pending: 'bg-amber-100 text-amber-700', done: 'bg-green-100 text-green-700', skipped: 'bg-gray-100 text-gray-500' }[view.status],
        };
  // The badge already says past/planned, so other months show just the month
  const monthLabel = shown === month ? t.ip_this_month : notStarted && shown === plan.startMonth ? t.ip_first_month : '';
  const maxMonth = addMonths(month, 24);
  const evLabel: Record<InvestEvent['type'], string> = {
    monthly_buy: t.ip_ev_monthly_buy, skip: t.ip_ev_skip, reserve_use: t.ip_ev_reserve_use, reserve_adjust: t.ip_ev_reserve_adjust,
  };
  const watchList = plan.holdings.filter(h => h.useReserve).map(h => state.watch[h.symbol]).filter(Boolean);

  return (
    <div className="space-y-4 pb-20">
      {locked && <div className="glass p-3 text-sm text-amber-700 flex items-center gap-2"><Lock size={16} />{t.ip_locked}</div>}

      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-gray-800">{t.ip_title}</h3>
        <button onClick={() => openSettings()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50">
          <Settings2 size={15} /> {t.ip_settings}
        </button>
      </div>

      {/* Pullback / release alerts first: they are the time-sensitive part */}
      {openAlerts.map(a => (
        <div key={a.id} className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-start gap-3 flex-1">
            <div className="bg-rose-100 text-rose-600 p-2 rounded-lg"><Bell size={18} /></div>
            <div className="text-sm">
              <div className="font-bold text-rose-900">
                {a.symbol} · {a.kind === 'release' ? t.ip_alert_release : t.ip_alert_tier.replace('{n}', String(a.tier ?? 1))}
                {a.mode && <span className="ml-2 text-xs font-medium text-rose-700">{a.mode === 3 ? t.ip_mode_3 : t.ip_mode_2}</span>}
              </div>
              {a.kind === 'tier' && <div className="text-rose-800">−{a.drawdownPct}% · {a.price} / {t.ip_high52} {a.refHigh} · {a.date}</div>}
              <div className="text-rose-800">{a.suggestedAmount > 0 ? `${t.ip_suggest}: ${fmtMoney(plan.currency, a.suggestedAmount)}` : t.ip_no_money}</div>
              {a.claude && <div className="mt-1.5"><ClaudeBadge check={a.claude} t={tt} ours={{ close: a.price, high: a.refHigh }} /></div>}
            </div>
          </div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => dismiss(a)} className="px-3 py-2 rounded-lg text-sm text-rose-700 hover:bg-rose-100">{t.ip_dismiss}</button>
            <button onClick={() => buyAlert(a)} className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700">{t.ip_go_buy}</button>
          </div>
        </div>
      ))}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Month card: this month by default, ◀ ▶ to look back or ahead */}
        <div className="glass p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              <button onClick={() => setViewMonth(addMonths(shown, -1))} disabled={shown <= plan.startMonth} aria-label={t.ip_prev_month} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ChevronLeft size={18} /></button>
              <div className="flex items-center gap-1.5 text-sm font-bold text-gray-600 truncate"><CalendarClock size={16} className="text-indigo-500 shrink-0" />{monthLabel ? `${monthLabel} · ${shown}` : shown}</div>
              <button onClick={() => setViewMonth(addMonths(shown, 1))} disabled={shown >= maxMonth} aria-label={t.ip_next_month} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ChevronRight size={18} /></button>
            </div>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${badge.cls}`}>{badge.label}</span>
          </div>
          {notStarted && <div className="text-xs rounded-lg bg-indigo-50 text-indigo-700 px-2.5 py-1.5">{t.ip_plan_starts.replace('{m}', plan.startMonth)}</div>}
          <div className="text-2xl font-bold text-gray-900">{t.ip_buy} {view.symbol ?? '—'} <span className="text-indigo-600">{fmtMoney(plan.currency, view.buyAmount)}</span></div>
          <div className="text-xs text-gray-500">
            {t.ip_month_split.replace('{total}', fmtMoney(plan.currency, viewSplit.total)).replace('{buy}', fmtMoney(plan.currency, viewSplit.buy)).replace('{reserve}', fmtMoney(plan.currency, viewSplit.reserve))}
          </div>
          {view.releaseAmount > 0 && view.releaseSymbol && (
            <div className="text-sm text-indigo-700">+ {t.ip_release_extra}: {fmtMoney(plan.currency, view.releaseAmount)} → {view.releaseSymbol}{view.releaseDone ? ' ✓' : ''}</div>
          )}
          {viewBuys.length > 0 && (
            <ul className="text-sm text-gray-600 space-y-0.5">
              {viewBuys.map(e => (
                <li key={e.id} className="flex justify-between"><span>{e.date} · {e.type === 'reserve_use' ? t.ip_ev_reserve_use : t.ip_ev_monthly_buy} · {e.symbol}</span><span className="font-medium text-gray-800">{fmtMoney(plan.currency, e.amount)}</span></li>
              ))}
            </ul>
          )}
          {when !== 'future' && view.status === 'pending' && view.symbol && (
            <div className="flex gap-2 pt-1">
              <button onClick={startMonthlyBuy} className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700"><Check size={16} />{t.ip_mark_bought}</button>
              <button disabled={busy} onClick={skipMonth} className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 hover:bg-gray-50"><SkipForward size={15} />{t.ip_skip}</button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {shown >= homeMonth && (
              <button onClick={() => openSettings(shown)} className="flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-800"><Pencil size={12} />{t.ip_change_amount}</button>
            )}
            {shown !== homeMonth && <button onClick={() => setViewMonth(null)} className="font-medium text-gray-500 hover:text-gray-700">{t.ip_back_to_now}</button>}
          </div>
          <div className="pt-2 border-t border-gray-100">
            <div className="text-xs font-medium text-gray-500 mb-1.5">{t.ip_upcoming}</div>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5].map(n => {
                const m = addMonths(shown, n);
                const s = monthSummary(plan, events, state.release, m);
                return <button key={m} onClick={() => setViewMonth(m)} className="text-xs px-2 py-1 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200"><span className="text-gray-400">{m}</span> {s.symbol}</button>;
              })}
            </div>
          </div>
        </div>

        {/* Reserve */}
        <div className="glass p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-gray-600"><PiggyBank size={16} className="text-emerald-500" />{t.ip_reserve}</div>
            <button onClick={() => setAdjustOpen(o => !o)} className="text-xs font-medium text-indigo-600 hover:text-indigo-800">{t.ip_adjust}</button>
          </div>
          <div className="text-3xl font-bold text-gray-900">{fmtMoney(plan.currency, balance)}</div>
          <div className="text-sm text-gray-500">+{fmtMoney(plan.currency, split.reserve)} {t.ip_reserve_monthly}</div>
          <div className="text-xs rounded-xl bg-emerald-50 text-emerald-800 px-3 py-2">
            <span className="font-semibold">{mode === 3 ? t.ip_mode_3 : t.ip_mode_2}</span> · {mode === 3 ? t.ip_mode_rule_3 : t.ip_mode_rule_2}
          </div>
          {adjustOpen && (
            <div className="space-y-2 rounded-xl border border-gray-100 p-3">
              <div className="text-[11px] text-gray-500">{t.ip_adjust_hint}</div>
              <div className="flex gap-2">
                <input type="number" inputMode="decimal" step="any" value={adjustAmount} onChange={e => setAdjustAmount(e.target.value)} placeholder={plan.currency} className={`${inputCls} w-28`} />
                <input value={adjustNote} onChange={e => setAdjustNote(e.target.value)} placeholder={t.ip_note} className={`${inputCls} flex-1 min-w-0`} />
                <button disabled={busy} onClick={saveAdjust} className="px-3 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">{t.ip_save}</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pullback watch */}
      <div className="glass p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-600"><TrendingDown size={16} className="text-rose-500" />{t.ip_watch}</div>
          <div className="text-[11px] text-gray-400">{state.lastCheckAt ? `${t.ip_last_check}: ${new Date(state.lastCheckAt).toLocaleString()}` : ''}</div>
        </div>
        {hasClaude && watchList.length > 0 && (
          <button disabled={claudeBusy} onClick={() => checkWithClaude(watchList.filter(w => !w.error && w.lastClose > 0))} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60">
            {claudeBusy ? <Loader2 size={15} className="animate-spin" /> : <SearchCheck size={15} />}
            {claudeBusy ? t.ip_claude_checking : t.ip_claude_check}
          </button>
        )}
        {watchList.length === 0 ? (
          <p className="text-sm text-gray-500">{t.ip_not_checked}</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {watchList.map(w => {
              const ep = w.episode;
              const rules = tierRules(ep?.mode ?? mode);
              const next = ep ? rules.map((r, i) => ({ ...r, tier: i + 1 })).find(r => !ep.firedTiers.includes(r.tier)) : { ...rules[0], tier: 1 };
              const ref = ep?.refHigh ?? w.high52;
              const pct = Math.min(100, Math.max(0, w.drawdownPct / (rules[rules.length - 1].dropPct) * 100));
              return (
                <div key={w.symbol} className="rounded-xl border border-gray-100 p-3 space-y-2">
                  <div className="flex items-baseline justify-between">
                    <span className="font-bold text-gray-800">{w.symbol}</span>
                    <span className={`text-sm font-semibold ${w.drawdownPct >= 10 ? 'text-rose-600' : 'text-gray-600'}`}>−{w.drawdownPct}% <span className="text-xs font-normal text-gray-400">{t.ip_below_high}</span></span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full bg-rose-400" style={{ width: `${pct}%` }} /></div>
                  <div className="text-xs text-gray-500 flex flex-wrap gap-x-3">
                    <span>{w.lastClose.toFixed(2)} ({w.lastCloseDate})</span>
                    <span>{t.ip_high52}: {w.high52.toFixed(2)}</span>
                    {ep && <span className="text-rose-600 font-medium">{t.ip_in_pullback}</span>}
                  </div>
                  {next && <div className="text-xs text-gray-600">{t.ip_next_tier}: −{next.dropPct}% → {tierPrice(ref, next.dropPct)}</div>}
                  {w.error && <div className="text-[11px] text-amber-600">{w.error}</div>}
                  {w.claude && <ClaudeBadge check={w.claude} t={tt} ours={{ close: Number(w.lastClose.toFixed(2)), high: Number(w.high52.toFixed(2)) }} />}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* History */}
      <div className="glass p-5 space-y-2">
        <div className="text-sm font-bold text-gray-600">{t.ip_history}</div>
        {events.length === 0 ? <p className="text-sm text-gray-400">{t.ip_no_history}</p> : (
          <ul className="divide-y divide-gray-100">
            {events.slice(0, 30).map(e => (
              <li key={e.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="text-xs text-gray-400 w-20 shrink-0">{e.date}</span>
                <span className="flex-1 text-gray-700">{evLabel[e.type]}{e.symbol ? ` · ${e.symbol}` : ''}{e.note ? ` · ${e.note}` : ''}</span>
                {e.type !== 'skip' && <span className={`font-semibold ${e.type === 'reserve_use' || e.amount < 0 ? 'text-rose-600' : 'text-gray-800'}`}>{fmtMoney(plan.currency, e.amount)}</span>}
                <button onClick={() => setToDelete(e)} className="p-1 rounded text-gray-300 hover:text-red-500" aria-label="delete"><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {settingsOpen && <PlanSettingsModal plan={plan} initialEffective={settingsFrom} onClose={() => setSettingsOpen(false)} />}
      {purchase && <PlanPurchaseModal plan={plan as InvestmentPlan} prefill={purchase} onClose={() => setPurchase(null)} />}
      <ConfirmationModal isOpen={!!toDelete} title={t.ip_history} message={t.ip_delete_confirm} onConfirm={() => toDelete && deleteEvent(toDelete)} onCancel={() => setToDelete(null)} isDestructive isLoading={busy} />
    </div>
  );
};

export default InvestmentPlanPanel;
