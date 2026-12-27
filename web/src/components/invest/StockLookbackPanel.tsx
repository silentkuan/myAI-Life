// Stock page "Look back" tab: how the portfolio (or chosen stocks) did on a past day, month, year or custom range.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsRight, Loader2, Lock, TrendingDown, TrendingUp } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { Currency } from '../../types';
import { getPriceHistory, PriceHistory } from '../../services/priceHistoryService';
import { normalizeMarket } from '../../utils/market';
import { LookbackMode, Period, computeLookback, isoDate, periodFor, stockKey, tradingDays } from '../../utils/stockLookback';

const money = (n: number, digits = 2) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;
const pct = (n: number | null) => (n === null ? '—' : `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}%`);
const tone = (n: number | null) => (n === null || Math.abs(n) < 0.005 ? 'text-gray-500' : n > 0 ? 'text-green-600' : 'text-red-600');
const shiftDays = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + days));
};
const PRESETS: { key: string; days?: number; months?: number; years?: number }[] = [
  { key: '1W', days: 7 }, { key: '1M', months: 1 }, { key: '3M', months: 3 }, { key: '6M', months: 6 },
  { key: '1Y', years: 1 }, { key: '3Y', years: 3 }, { key: '5Y', years: 5 },
];

const StockLookbackPanel: React.FC = () => {
  const { stockTransactions, convertAmount, baseCurrency, language, isPrivacyKeySet } = useAppContext();
  const t = TRANSLATIONS[language];
  const today = isoDate(new Date());
  const weekdays = t.rem_weekdays.split(',');

  const [history, setHistory] = useState<PriceHistory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<LookbackMode>('day');
  const [offset, setOffset] = useState(0);              // steps back from the latest day / this month / this year
  const [custom, setCustom] = useState<Period>({ start: shiftDays(today, -30), end: today });
  const [picked, setPicked] = useState<string[]>([]);   // stock filter; empty = all

  const txs = useMemo(() => stockTransactions.filter(tx => !tx._decryptionFailed && tx.symbol), [stockTransactions]);
  // Every stock ever traded, and history from a year before the first trade
  const refs = useMemo(() => {
    const m = new Map<string, { symbol: string; market: string }>();
    txs.forEach(tx => m.set(stockKey(tx), { symbol: String(tx.symbol).trim().toUpperCase(), market: normalizeMarket(tx.market) }));
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [txs]);
  const from = useMemo(() => {
    const first = txs.reduce((min, tx) => (tx.date < min ? tx.date : min), today);
    return `${Number(first.slice(0, 4)) - 1}-01-01`;
  }, [txs, today]);
  const firstYear = Number(from.slice(0, 4));

  useEffect(() => {
    if (!isPrivacyKeySet || refs.length === 0) return;
    let live = true;
    setLoading(true);
    setError('');
    getPriceHistory(refs.map(([, r]) => r), from)
      .then(h => { if (live) setHistory(h); })
      .catch(() => { if (live) setError(t.lb_load_failed); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [refs, from, isPrivacyKeySet, t.lb_load_failed]);

  const series = history?.series ?? {};
  const days = useMemo(() => tradingDays(series, picked.length ? picked : undefined), [series, picked]);

  // The period on screen
  const period: Period | null = useMemo(() => {
    if (mode === 'custom') return custom.start <= custom.end ? custom : { start: custom.end, end: custom.start };
    if (mode === 'day') {
      // Steps over weekends and market holidays: the Nth trading day back
      const day = days[days.length - 1 - offset];
      return day ? { start: day, end: day } : null;
    }
    return periodFor(mode, today, offset);
  }, [mode, offset, custom, days, today]);

  const maxOffset = mode === 'day' ? Math.max(0, days.length - 1)
    : mode === 'month' ? (Number(today.slice(0, 4)) - firstYear) * 12 + Number(today.slice(5, 7)) - 1
      : Number(today.slice(0, 4)) - firstYear;

  const result = useMemo(() => (period && history
    ? computeLookback(txs, series, period, convertAmount, baseCurrency as Currency, picked)
    : null), [period, history, txs, series, convertAmount, baseCurrency, picked]);

  if (!isPrivacyKeySet) {
    return <div className="bg-white rounded-2xl border p-8 text-center text-gray-500 flex flex-col items-center gap-2"><Lock size={20} />{t.lb_locked}</div>;
  }
  if (refs.length === 0) return <div className="bg-white rounded-2xl border p-8 text-center text-gray-500">{t.lb_no_stocks}</div>;

  const fmtDay = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${t.lb_weekday.replace('{w}', weekdays[new Date(`${d}T00:00:00`).getDay()])}`;
  const label = (() => {
    if (!period) return '—';
    if (mode === 'day') return `${period.start.slice(0, 4)} ${fmtDay(period.start)}`;
    if (mode === 'month') return t.lb_month_label.replace('{y}', period.start.slice(0, 4)).replace('{m}', String(Number(period.start.slice(5, 7))));
    if (mode === 'year') return t.lb_year_label.replace('{y}', period.start.slice(0, 4));
    return `${period.start} → ${period.end}`;
  })();
  const relative = (() => {
    if (mode === 'custom') return '';
    const unit = { day: [t.lb_latest_day, t.lb_day_ago, t.lb_days_ago], month: [t.lb_this_month, t.lb_last_month, t.lb_months_ago], year: [t.lb_this_year, t.lb_last_year, t.lb_years_ago] }[mode];
    return offset === 0 ? unit[0] : offset === 1 ? unit[1] : unit[2].replace('{n}', String(offset));
  })();

  const applyPreset = (p: typeof PRESETS[number]) => {
    const [y, m, d] = today.split('-').map(Number);
    const start = isoDate(new Date(y - (p.years ?? 0), m - 1 - (p.months ?? 0), d - (p.days ?? 0)));
    setCustom({ start, end: today });
  };
  const toggle = (key: string) => setPicked(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
  const total = result?.total;

  return (
    <div className="flex flex-col gap-4">
      {/* Period picker */}
      <div className="bg-white rounded-2xl border p-4 flex flex-col gap-3">
        <div className="flex gap-2 flex-wrap">
          {(['day', 'month', 'year', 'custom'] as LookbackMode[]).map(m => (
            <button key={m} onClick={() => { setMode(m); setOffset(0); }}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${mode === m ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>
              {t[`lb_mode_${m}`]}
            </button>
          ))}
        </div>
        {mode !== 'custom' ? (
          <div className="flex items-center justify-between gap-2">
            <button aria-label={t.lb_prev} disabled={offset >= maxOffset} onClick={() => setOffset(o => Math.min(maxOffset, o + 1))} className="p-2 rounded-lg border disabled:opacity-30"><ChevronLeft size={18} /></button>
            <div className="text-center">
              <div className="font-semibold text-gray-900">{label}</div>
              <div className="text-xs text-gray-500">{relative}</div>
            </div>
            <div className="flex gap-1">
              <button aria-label={t.lb_next} disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - 1))} className="p-2 rounded-lg border disabled:opacity-30"><ChevronRight size={18} /></button>
              <button aria-label={t.lb_back_to_now} title={t.lb_back_to_now} disabled={offset === 0} onClick={() => setOffset(0)} className="p-2 rounded-lg border disabled:opacity-30"><ChevronsRight size={18} /></button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 flex-wrap text-sm">
              <input type="date" value={custom.start} min={from} max={today} onChange={e => e.target.value && setCustom(c => ({ ...c, start: e.target.value }))} className="border rounded-lg px-2 py-1.5" />
              <span className="text-gray-400">→</span>
              <input type="date" value={custom.end} min={from} max={today} onChange={e => e.target.value && setCustom(c => ({ ...c, end: e.target.value }))} className="border rounded-lg px-2 py-1.5" />
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {PRESETS.map(p => (
                <button key={p.key} onClick={() => applyPreset(p)} className="px-2.5 py-1 rounded-full text-xs border bg-gray-50 hover:bg-gray-100 text-gray-700">{t[`lb_preset_${p.key}`]}</button>
              ))}
            </div>
          </div>
        )}
        {/* Stock filter */}
        <div className="flex gap-1.5 flex-wrap pt-1 border-t">
          <button onClick={() => setPicked([])} className={`px-2.5 py-1 rounded-full text-xs border ${picked.length === 0 ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600'}`}>{t.lb_all_stocks}</button>
          {refs.map(([key, r]) => (
            <button key={key} onClick={() => toggle(key)} className={`px-2.5 py-1 rounded-full text-xs border ${picked.includes(key) ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600'}`}>{r.symbol}</button>
          ))}
        </div>
      </div>

      {loading && !history && <div className="bg-white rounded-2xl border p-8 flex items-center justify-center gap-2 text-gray-500"><Loader2 size={16} className="animate-spin" />{t.lb_loading}</div>}
      {error && <div className="bg-red-50 text-red-700 rounded-xl border border-red-200 p-3 text-sm">{error}</div>}

      {result && total && (
        <>
          {/* Summary */}
          <div className="bg-gradient-to-r from-gray-900 to-gray-800 rounded-2xl p-5 text-white shadow-xl flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="bg-white/10 p-2.5 rounded-full">{total.profitBase >= 0 ? <TrendingUp size={20} className="text-green-300" /> : <TrendingDown size={20} className="text-red-300" />}</div>
              <div>
                <div className="text-gray-400 text-xs uppercase tracking-wider">{picked.length ? t.lb_profit_selected : t.lb_profit_all}</div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className={`text-2xl font-bold ${total.profitBase >= 0 ? 'text-green-400' : 'text-red-400'}`}>{baseCurrency} {signed(total.profitBase)}</span>
                  {total.returnPct !== null && <span className={`text-sm ${total.profitBase >= 0 ? 'text-green-400' : 'text-red-400'}`}>({pct(total.returnPct)})</span>}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
              {[
                [t.lb_value_start, total.startValueBase], [t.lb_value_end, total.endValueBase],
                [t.lb_bought, total.boughtBase], [t.lb_sold_divs, total.soldBase + total.dividendsBase],
              ].map(([k, v]) => (
                <div key={k as string} className="bg-white/5 rounded-xl border border-gray-700 p-2.5">
                  <div className="text-gray-400 text-[10px] uppercase tracking-wider">{k}</div>
                  <div className="font-semibold">{baseCurrency} {money(v as number)}</div>
                </div>
              ))}
            </div>
            {total.missing.length > 0 && <div className="text-xs text-amber-300">{t.lb_missing_prices.replace('{list}', total.missing.join('、'))}</div>}
          </div>

          {/* Per stock */}
          <div className="bg-white rounded-2xl border overflow-hidden">
            {result.rows.length === 0 ? (
              <div className="p-6 text-center text-gray-500 text-sm">{t.lb_nothing_held}</div>
            ) : (
              <div className="divide-y">
                {result.rows.map(r => (
                  <div key={r.key} className="p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-gray-900">{r.symbol}</div>
                      <div className="text-xs text-gray-500">
                        {r.startPrice !== null && r.endPrice !== null
                          ? `${r.currency} ${money(r.startPrice)} → ${money(r.endPrice)}`
                          : t.lb_no_price}
                        {mode === 'day' && !r.traded && r.endPrice !== null && ` · ${t.lb_closed}`}
                      </div>
                      <div className="text-xs text-gray-400">
                        {r.qtyStart === r.qtyEnd ? t.lb_qty.replace('{n}', money(r.qtyEnd, 0)) : t.lb_qty_change.replace('{a}', money(r.qtyStart, 0)).replace('{b}', money(r.qtyEnd, 0))}
                        {r.dividends > 0 && ` · ${t.lb_dividend} ${r.currency} ${money(r.dividends)}`}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-semibold ${tone(r.profitBase)}`}>{r.profitBase === null ? '—' : `${baseCurrency} ${signed(r.profitBase)}`}</div>
                      <div className={`text-xs ${tone(r.priceChangePct)}`}>{t.lb_price} {pct(r.priceChangePct)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="text-xs text-gray-400 px-1">
            {t.lb_footnote.replace('{base}', baseCurrency)}{history?.latest ? ` ${t.lb_prices_until.replace('{d}', history.latest)}` : ''}
          </p>
        </>
      )}
    </div>
  );
};

export default StockLookbackPanel;
