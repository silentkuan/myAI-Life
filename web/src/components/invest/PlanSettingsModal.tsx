import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, Trash2, Loader2 } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import {
  InvestmentPlan, InvestHolding, defaultPlan, withAmount, versionFor, buildRotation, addMonths, monthOf, sgToday,
} from '../../utils/investPlan';
import { investPlanService } from '../../services/investPlanService';

interface Props {
  plan: InvestmentPlan | null;   // null → create
  initialEffective?: string;     // month the amount change should start from
  onClose: () => void;
}

const MARKET_CURRENCY: Record<string, string> = { US: 'USD', SG: 'SGD', MY: 'MYR' };
const inputCls = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500';

const PlanSettingsModal: React.FC<Props> = ({ plan, initialEffective, onClose }) => {
  const { user, language, showNotification } = useAppContext();
  const t = TRANSLATIONS[language];
  const thisMonth = monthOf(sgToday());
  const base = plan ?? defaultPlan(thisMonth);
  // Changes can start from this month (or the plan's first month) up to a year ahead; past months never change
  const firstEditable = thisMonth > base.startMonth ? thisMonth : base.startMonth;
  const effectiveOptions = Array.from({ length: 13 }, (_, i) => addMonths(firstEditable, i));
  const startEffective = initialEffective && effectiveOptions.includes(initialEffective) ? initialEffective : firstEditable;
  const current = versionFor(base, startEffective) ?? base.versions[0];

  const [amount, setAmount] = useState(String(current.monthlyAmount));
  const [buyPct, setBuyPct] = useState(current.buyPct);
  const [effective, setEffective] = useState(startEffective);
  const [holdings, setHoldings] = useState<InvestHolding[]>(base.holdings);
  const [threeTierFrom, setThreeTierFrom] = useState(String(base.threeTierFrom));
  const [idleMonths, setIdleMonths] = useState(String(base.idleMonths));
  const [releaseMonths, setReleaseMonths] = useState(String(base.releaseMonths));
  const [tgMonthly, setTgMonthly] = useState(base.telegramMonthly);
  const [tgPullback, setTgPullback] = useState(base.telegramPullback);
  const [saving, setSaving] = useState(false);

  const amountNum = Number(amount);
  const cleanHoldings = holdings.map(h => ({ ...h, symbol: h.symbol.trim().toUpperCase() })).filter(h => h.symbol);
  const rotation = buildRotation(cleanHoldings);
  const valid = amountNum > 0 && cleanHoldings.length > 0 && cleanHoldings.every(h => h.timesPerCycle >= 1)
    && new Set(cleanHoldings.map(h => h.symbol)).size === cleanHoldings.length
    && Number(threeTierFrom) >= 0 && Number(idleMonths) >= 1 && Number(releaseMonths) >= 1;

  const updateHolding = (i: number, patch: Partial<InvestHolding>) =>
    setHoldings(list => list.map((h, j) => (j === i ? { ...h, ...patch } : h)));

  const save = async () => {
    if (!user || !valid) {
      showNotification('error', t.ip_invalid);
      return;
    }
    setSaving(true);
    try {
      let next: InvestmentPlan = { ...base };
      const from = plan ? effective : base.startMonth;
      const v = versionFor(next, from);
      if (!plan || !v || v.monthlyAmount !== amountNum || v.buyPct !== buyPct) next = withAmount(next, from, amountNum, buyPct);
      if (JSON.stringify(cleanHoldings) !== JSON.stringify(base.holdings)) {
        // A new stock list starts its rotation from the effective month
        next = { ...next, holdings: cleanHoldings, rotationAnchor: from };
      }
      next = {
        ...next,
        threeTierFrom: Number(threeTierFrom),
        idleMonths: Math.round(Number(idleMonths)),
        releaseMonths: Math.round(Number(releaseMonths)),
        telegramMonthly: tgMonthly,
        telegramPullback: tgPullback,
      };
      await investPlanService.savePlan(user.uid, next);
      showNotification('success', t.ip_saved);
      onClose();
    } catch (e) {
      console.error('Saving plan failed', e);
      showNotification('error', t.ip_save_failed);
    } finally {
      setSaving(false);
    }
  };

  // Portal to <body>: a parent with backdrop-filter (.glass) would otherwise trap and clip this fixed overlay
  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[110] flex items-end sm:items-center justify-center sm:p-4 animate-fade-in backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white w-full max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-5 animate-fade-in-up max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))]" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-800">{plan ? t.ip_settings : t.ip_create}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100" aria-label={t.ip_cancel}><X size={18} /></button>
        </div>

        {/* Amount and split */}
        <div className="space-y-3">
          <label className="block text-xs font-medium text-gray-500">{t.ip_monthly_amount} ({base.currency})
            <input type="number" inputMode="decimal" min="0" step="50" value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} mt-1 text-lg font-semibold`} />
          </label>
          <div>
            <div className="flex justify-between text-xs font-medium text-gray-500">
              <span>{t.ip_buy_pct} {buyPct}% · {base.currency} {amountNum > 0 ? Math.round(amountNum * buyPct) / 100 : 0}</span>
              <span>{t.ip_reserve} {100 - buyPct}% · {base.currency} {amountNum > 0 ? Math.round(amountNum * (100 - buyPct)) / 100 : 0}</span>
            </div>
            <input type="range" min={0} max={100} step={5} value={buyPct} onChange={e => setBuyPct(Number(e.target.value))} className="w-full mt-2 accent-indigo-600" />
          </div>
          {plan && (
            <label className="block text-xs font-medium text-gray-500">{t.ip_effective}
              <select value={effective} onChange={e => setEffective(e.target.value)} className={`${inputCls} mt-1`}>
                {effectiveOptions.map(m => <option key={m} value={m}>{m}{m === thisMonth ? ` (${t.ip_this_month})` : ''}</option>)}
              </select>
              <span className="block mt-1 text-[11px] text-gray-400">{t.ip_amount_hint}</span>
            </label>
          )}
        </div>

        {/* Stocks */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-gray-600">{t.ip_stocks}</div>
          {holdings.map((h, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-100 p-2">
              <input value={h.symbol} onChange={e => updateHolding(i, { symbol: e.target.value.toUpperCase() })} placeholder="VTI" className={`${inputCls} !w-24 uppercase`} />
              <select value={h.market} onChange={e => updateHolding(i, { market: e.target.value, currency: MARKET_CURRENCY[e.target.value] })} className={`${inputCls} !w-20`}>
                {Object.keys(MARKET_CURRENCY).map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              <label className="flex items-center gap-1 text-xs text-gray-500">
                <input type="number" min={1} max={12} value={h.timesPerCycle} onChange={e => updateHolding(i, { timesPerCycle: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} className={`${inputCls} !w-14`} />
                {t.ip_times}
              </label>
              <label className="flex items-center gap-1 text-xs text-gray-500">
                <input type="checkbox" checked={h.useReserve} onChange={e => updateHolding(i, { useReserve: e.target.checked })} className="accent-indigo-600" />
                {t.ip_use_reserve}
              </label>
              <button onClick={() => setHoldings(list => list.filter((_, j) => j !== i))} className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50" aria-label="remove"><Trash2 size={15} /></button>
            </div>
          ))}
          <button onClick={() => setHoldings(list => [...list, { symbol: '', market: 'US', currency: 'USD', timesPerCycle: 1, useReserve: false }])} className="flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-800">
            <Plus size={15} /> {t.ip_add_stock}
          </button>
          {rotation.length > 0 && (
            <div className="text-xs text-gray-500">{t.ip_rotation}: <span className="font-medium text-gray-700">{rotation.join(' → ')}</span></div>
          )}
        </div>

        {/* Reserve rules */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs font-medium text-gray-500">{t.ip_mode_switch} ({base.currency})
            <input type="number" min="0" step="500" value={threeTierFrom} onChange={e => setThreeTierFrom(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs font-medium text-gray-500">{t.ip_idle_months}
            <input type="number" min="1" value={idleMonths} onChange={e => setIdleMonths(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs font-medium text-gray-500">{t.ip_release_months}
            <input type="number" min="1" value={releaseMonths} onChange={e => setReleaseMonths(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={tgMonthly} onChange={e => setTgMonthly(e.target.checked)} className="accent-indigo-600" />{t.ip_tg_monthly}</label>
          <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={tgPullback} onChange={e => setTgPullback(e.target.checked)} className="accent-indigo-600" />{t.ip_tg_pullback}</label>
        </div>

        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-medium hover:bg-gray-50">{t.ip_cancel}</button>
          <button onClick={save} disabled={!valid || saving} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2">
            {saving && <Loader2 size={16} className="animate-spin" />}{t.ip_save}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default PlanSettingsModal;
