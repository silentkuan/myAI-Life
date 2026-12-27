import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2 } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { Currency, StockAction, StockMarket, StockTransaction } from '../../types';
import { InvestmentPlan, InvestEvent, InvestAlert, holdingOf, round2, sgToday } from '../../utils/investPlan';
import { investPlanService, newInvestId } from '../../services/investPlanService';

export interface PurchasePrefill {
  month: string;
  symbol: string;
  monthlyAmount: number;   // part counted as the month's buy (plan currency)
  reserveAmount: number;   // part taken from the reserve (plan currency)
  alert?: InvestAlert;
}

interface Props {
  plan: InvestmentPlan;
  prefill: PurchasePrefill;
  onClose: () => void;
}

const inputCls = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500';

// Records a plan purchase: the stock transaction plus the plan events that tie it to the month and/or the reserve
const PlanPurchaseModal: React.FC<Props> = ({ plan, prefill, onClose }) => {
  const { user, language, addStockTransaction, convertAmount, showNotification } = useAppContext();
  const t = TRANSLATIONS[language];
  const holding = holdingOf(plan, prefill.symbol);
  const txCurrency = (holding?.currency ?? 'USD') as Currency;
  const planCurrency = plan.currency as Currency;

  const [date, setDate] = useState(sgToday());
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [fees, setFees] = useState('');
  const [monthlyPart, setMonthlyPart] = useState(prefill.monthlyAmount > 0 ? String(prefill.monthlyAmount) : '');
  const [reservePart, setReservePart] = useState(prefill.reserveAmount > 0 ? String(prefill.reserveAmount) : '');
  const [partsEdited, setPartsEdited] = useState(false);
  const [saving, setSaving] = useState(false);

  const qty = Number(quantity);
  const unit = Number(price);
  const fee = Number(fees) || 0;
  const totalTx = qty > 0 && unit > 0 ? qty * unit + fee : 0;
  const totalPlan = useMemo(() => round2(convertAmount(totalTx, txCurrency, planCurrency)), [totalTx, txCurrency, planCurrency, convertAmount]);

  // Until the user edits the split, follow the real cost: the month's buy fills first, the reserve takes the rest
  const updateParts = (planTotal: number) => {
    if (partsEdited || planTotal <= 0) return;
    if (prefill.monthlyAmount > 0 && prefill.reserveAmount > 0) {
      const m = Math.min(prefill.monthlyAmount, planTotal);
      setMonthlyPart(String(round2(m)));
      setReservePart(String(round2(planTotal - m)));
    } else if (prefill.reserveAmount > 0) {
      setReservePart(String(planTotal));
    } else {
      setMonthlyPart(String(planTotal));
    }
  };
  const onNumber = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setter(e.target.value);
  };
  const afterBlur = () => updateParts(totalPlan);

  const m = Number(monthlyPart) || 0;
  const r = Number(reservePart) || 0;
  const valid = qty > 0 && unit > 0 && fee >= 0 && m >= 0 && r >= 0 && m + r > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date);

  const save = async () => {
    if (!user || !valid) {
      showNotification('error', t.ip_invalid);
      return;
    }
    setSaving(true);
    try {
      const stockTxId = Date.now().toString();
      const tx: StockTransaction = {
        id: stockTxId,
        symbol: prefill.symbol,
        market: (holding?.market ?? 'US') as StockMarket,
        action: StockAction.BUY,
        date,
        quantity: qty,
        pricePerShare: unit,
        currency: txCurrency,
        totalAmount: qty * unit,
        fees: fee,
        tax: 0,
        excludeFromHoldings: false,
      };
      await addStockTransaction(tx);
      const createdAt = new Date().toISOString();
      const events: InvestEvent[] = [];
      if (m > 0) events.push({ id: newInvestId('inv'), type: 'monthly_buy', date, month: prefill.month, symbol: prefill.symbol, amount: round2(m), stockTxId, createdAt });
      if (r > 0) {
        events.push({
          id: newInvestId('inv'), type: 'reserve_use', date, month: prefill.month, symbol: prefill.symbol, amount: round2(r), stockTxId,
          reason: prefill.alert?.kind === 'release' ? 'release' : prefill.alert ? 'tier' : 'manual', alertId: prefill.alert?.id, createdAt,
        });
      }
      for (const e of events) await investPlanService.saveEvent(user.uid, e);
      if (prefill.alert) await investPlanService.saveAlert(user.uid, { ...prefill.alert, status: 'done' });
      showNotification('success', t.ip_saved);
      onClose();
    } catch (e) {
      console.error('Plan purchase failed', e);
      showNotification('error', t.ip_save_failed);
    } finally {
      setSaving(false);
    }
  };

  // Portal to <body>: a parent with backdrop-filter (.glass) would otherwise trap and clip this fixed overlay
  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[110] flex items-end sm:items-center justify-center sm:p-4 animate-fade-in backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white w-full max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4 animate-fade-in-up max-h-[92dvh] overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))]" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-gray-800">{t.ip_purchase_title} · {prefill.symbol}</h3>
            <div className="text-xs text-gray-500 mt-0.5">{prefill.month}{prefill.alert ? ` · ${prefill.alert.kind === 'release' ? t.ip_alert_release : t.ip_alert_tier.replace('{n}', String(prefill.alert.tier ?? 1))}` : ''}</div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100" aria-label={t.ip_cancel}><X size={18} /></button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2 text-xs font-medium text-gray-500">{t.ip_date}
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs font-medium text-gray-500">{t.ip_quantity}
            <input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={onNumber(setQuantity)} onBlur={afterBlur} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs font-medium text-gray-500">{t.ip_price} ({txCurrency})
            <input type="number" inputMode="decimal" min="0" step="any" value={price} onChange={onNumber(setPrice)} onBlur={afterBlur} className={`${inputCls} mt-1`} />
          </label>
          <label className="col-span-2 text-xs font-medium text-gray-500">{t.ip_fees} ({txCurrency})
            <input type="number" inputMode="decimal" min="0" step="any" value={fees} onChange={onNumber(setFees)} onBlur={afterBlur} className={`${inputCls} mt-1`} />
          </label>
        </div>

        {totalTx > 0 && (
          <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2 text-sm text-gray-700 flex justify-between">
            <span>{t.ip_total_in.replace('{c}', planCurrency)}</span>
            <span className="font-semibold">{txCurrency} {round2(totalTx)}{txCurrency !== planCurrency ? ` ≈ ${planCurrency} ${totalPlan}` : ''}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-medium text-gray-500">{t.ip_monthly_part} ({planCurrency})
            <input type="number" inputMode="decimal" min="0" step="any" value={monthlyPart} onChange={e => { setPartsEdited(true); setMonthlyPart(e.target.value); }} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs font-medium text-gray-500">{t.ip_reserve_part} ({planCurrency})
            <input type="number" inputMode="decimal" min="0" step="any" value={reservePart} onChange={e => { setPartsEdited(true); setReservePart(e.target.value); }} className={`${inputCls} mt-1`} />
          </label>
        </div>

        <div className="flex gap-2 pt-1">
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

export default PlanPurchaseModal;
