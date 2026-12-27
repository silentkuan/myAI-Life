import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, ShieldAlert, ChevronRight, X, Bot, Loader2, AlertTriangle, TrendingUp, ShoppingCart } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { usePrivacyMask } from '../privacy/PrivacyMask';
import { realReturn } from '../../utils/inflation';
import type { InvestmentWarning } from '../../utils/inflation';
import type { InflationCheck } from '../../types';
import { useInflation } from './useInflation';

type T = Record<string, string>;
const pct = (x: number | null | undefined, digits = 1) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${(x * 100).toFixed(digits)}%`);
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const money = (currency: string, n: number) => `${currency} ${n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 })}`;

// Home card: three numbers only (no amounts, so nothing to hide); the rest opens in the detail view
const InflationCard: React.FC = () => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language] as unknown as T;
  const data = useInflation();
  const [open, setOpen] = useState(false);
  const { inflation, investment, loading } = data;
  const nominal = investment?.xirr ?? null;
  const real = nominal !== null && inflation ? realReturn(nominal, inflation.rate) : null;
  const realOfficial = nominal !== null && inflation?.officialMix != null ? realReturn(nominal, inflation.officialMix) : null;
  const ahead = real !== null && real >= 0;

  return (
    <>
      <button onClick={() => setOpen(true)} className="glass w-full text-left p-4 md:p-5 hover:opacity-95 transition-opacity">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          {ahead || real === null ? <ShieldCheck size={18} className="text-emerald-500" /> : <ShieldAlert size={18} className="text-rose-500" />}
          {t.inf_title}
          {inflation && <span className="text-xs font-normal text-gray-500">{fill(t.inf_period, { a: inflation.from, b: inflation.to })}</span>}
          <span className="ml-auto flex items-center gap-0.5 text-xs font-medium text-gray-500">{t.inf_details}<ChevronRight size={16} /></span>
        </div>
        {loading && !inflation ? (
          <div className="mt-3 text-sm text-gray-500">{t.inf_loading}</div>
        ) : !inflation || nominal === null ? (
          <div className="mt-3 text-sm text-gray-500">{t.inf_no_data}</div>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Figure icon={<TrendingUp size={14} />} label={t.inf_return} value={pct(nominal)} />
              <Figure icon={<ShoppingCart size={14} />} label={t.inf_personal} value={pct(inflation.rate)} />
              <div className={`rounded-2xl p-3 ${ahead ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                <div className="text-xs font-medium">{ahead ? '✅' : '❌'}</div>
                <div className="text-lg md:text-xl font-bold tabular">{pct(Math.abs(real!)).replace('+', '')}</div>
                <div className="text-[11px] leading-tight">{ahead ? t.inf_beat_label : t.inf_lose_label}</div>
              </div>
            </div>
            {realOfficial !== null && (
              <div className="mt-2 text-xs text-gray-500">
                {fill(t.inf_vs_official, { o: pct(inflation.officialMix), v: fill(realOfficial >= 0 ? t.inf_beat_short : t.inf_lose_short, { p: pct(Math.abs(realOfficial)).replace('+', '') }) })}
              </div>
            )}
          </>
        )}
      </button>
      {open && <InflationDetail data={data} t={t} onClose={() => setOpen(false)} />}
    </>
  );
};

const Figure: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({ icon, label, value }) => (
  <div className="rounded-2xl bg-gray-50 p-3">
    <div className="flex items-center gap-1 text-[11px] leading-tight text-gray-500">{icon}<span className="line-clamp-2">{label}</span></div>
    <div className="mt-1 text-lg md:text-xl font-bold tabular text-gray-900">{value}</div>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h4 className="text-sm font-bold text-gray-900">{title}</h4>
    {children}
  </section>
);

function warningText(w: InvestmentWarning, t: T): string {
  const s = w.symbols.join(', ');
  if (w.kind === 'same-day-buys') return fill(t.inf_w_same_day, { s, d: w.date ?? '' });
  if (w.kind === 'dividend-gap') return fill(t.inf_w_div_gap, { s, a: w.from ?? '', b: w.to ?? '' });
  if (w.kind === 'sell-without-buy') return fill(t.inf_w_sell, { s });
  if (w.kind === 'short-history') return fill(t.inf_w_short, { d: w.date ?? '' });
  return fill(t.inf_w_price, { s });
}

const ClaudeStatus: React.FC<{ check: InflationCheck | null; checking: boolean; onRun: () => void; t: T }> = ({ check, checking, onRun, t }) => {
  const day = check ? check.at.slice(0, 10) : '';
  const line = !check ? t.inf_claude_never
    : check.status === 'ok' ? fill(t.inf_claude_ok, { d: day })
      : check.status === 'mismatch' ? fill(t.inf_claude_mismatch, { d: day })
        : fill(t.inf_claude_unavailable, { d: day });
  const tone = check?.status === 'ok' ? 'text-emerald-700' : check?.status === 'mismatch' ? 'text-amber-700' : 'text-gray-600';
  const sides = check ? ([['sg', t.inf_sg], ['my', t.inf_my]] as const).flatMap(([k, n]) => {
    const s = check[k];
    return s ? [fill(t.inf_claude_line, { n, m: s.month, c: `${s.claude.toFixed(1)}%`, o: s.ours === null ? '—' : `${s.ours.toFixed(2)}%` })] : [];
  }) : [];
  return (
    <div className="rounded-2xl border border-gray-200 p-3 space-y-1.5">
      <div className="flex items-center gap-2 text-sm">
        <Bot size={16} className="text-indigo-500" />
        <span className="font-semibold">{t.inf_claude}</span>
        <span className={tone}>{checking ? t.inf_claude_running : line}</span>
        <button onClick={onRun} disabled={checking} className="ml-auto px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold disabled:opacity-50 flex items-center gap-1">
          {checking && <Loader2 size={12} className="animate-spin" />}{t.inf_claude_run}
        </button>
      </div>
      {sides.map(s => <div key={s} className="text-xs text-gray-500 tabular">{s}</div>)}
    </div>
  );
};

const InflationDetail: React.FC<{ data: ReturnType<typeof useInflation>; t: T; onClose: () => void }> = ({ data, t, onClose }) => {
  const { hasClaude } = useAppContext();
  const { m } = usePrivacyMask();
  const { inflation, investment, check, checking, runCheck, cpi } = data;
  const nominal = investment?.xirr ?? null;
  const real = nominal !== null && inflation ? realReturn(nominal, inflation.rate) : null;
  const shown = inflation?.categories.filter(c => c.weight >= 0.01) ?? [];
  const rest = inflation?.categories.filter(c => c.weight < 0.01) ?? [];
  const restSpend = rest.reduce((s, c) => s + c.spend, 0);
  const sourceLabel = (own: number) => (own >= 0.95 ? t.inf_source_own : own <= 0.05 ? t.inf_source_official : t.inf_source_mixed);
  const warnings = [
    ...(investment?.warnings.map(w => warningText(w, t)) ?? []),
    ...(inflation?.thinMonths.map(mo => fill(t.inf_w_thin, { m: mo })) ?? []),
    ...(cpi?.snapshot ? [t.inf_w_snapshot] : []),
  ];

  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-3 md:p-4 animate-fade-in backdrop-blur-sm" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 py-4 border-b border-gray-100">
          <ShieldCheck size={20} className="text-emerald-500" />
          <div className="font-bold text-gray-900">{t.inf_title}</div>
          {inflation && <div className="text-xs text-gray-500">{fill(t.inf_period, { a: inflation.from, b: inflation.to })}</div>}
          <button onClick={onClose} className="ml-auto p-1.5 rounded-lg hover:bg-gray-100" aria-label={t.inf_close}><X size={18} /></button>
        </div>

        <div className="overflow-y-auto p-5 space-y-6 text-sm text-gray-700">
          {!inflation ? <div className="text-gray-500">{data.loading ? t.inf_loading : t.inf_no_data}</div> : (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Figure icon={<TrendingUp size={14} />} label={t.inf_return} value={pct(nominal)} />
                <Figure icon={<ShoppingCart size={14} />} label={t.inf_personal} value={pct(inflation.rate)} />
                <Figure icon={<ShieldCheck size={14} />} label={t.inf_official} value={pct(inflation.officialMix)} />
              </div>
              {real !== null && (
                <div className={`rounded-2xl p-3 font-semibold ${real >= 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                  {real >= 0 ? '✅ ' : '❌ '}{fill(real >= 0 ? t.inf_beat : t.inf_lose, { p: pct(Math.abs(real)).replace('+', '') })}
                  <div className="text-xs font-normal mt-0.5 opacity-80">{t.inf_vs_note}</div>
                </div>
              )}

              <Section title={t.inf_breakdown}>
                <div className="text-xs text-gray-500">{fill(t.inf_own_share, { p: pct(inflation.ownShare, 0).replace('+', '') })}</div>
                <div className="rounded-2xl border border-gray-100 overflow-hidden">
                  <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 px-3 py-2 bg-gray-50 text-xs font-semibold text-gray-500">
                    <span>{t.inf_col_category}</span><span className="text-right">{t.inf_col_weight}</span><span className="text-right">{t.inf_col_rate}</span><span className="text-right w-20" />
                  </div>
                  {shown.map(c => (
                    <div key={c.category} className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 px-3 py-1.5 border-t border-gray-100 tabular">
                      <span className="truncate">{c.category}</span>
                      <span className="text-right">{pct(c.weight, 0).replace('+', '')}</span>
                      <span className={`text-right font-semibold ${c.rate > 0.03 ? 'text-rose-600' : c.rate <= 0.0005 ? 'text-emerald-600' : 'text-gray-800'}`}>{pct(c.rate)}</span>
                      <span className="text-right w-20 text-xs text-gray-500">{sourceLabel(c.ownShare)}</span>
                    </div>
                  ))}
                  {restSpend > 0 && (
                    <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 px-3 py-1.5 border-t border-gray-100 text-gray-500 tabular">
                      <span className="truncate">{rest.map(c => c.category).join(', ')}</span>
                      <span className="text-right">{pct(restSpend / inflation.totalSpend, 0).replace('+', '')}</span><span /><span className="w-20" />
                    </div>
                  )}
                </div>
                {inflation.excludedSpend > 0 && <div className="text-xs text-gray-500">{fill(t.inf_excluded, { a: m(money('SGD', inflation.excludedSpend)) })}</div>}
              </Section>

              {inflation.recurring.length > 0 && (
                <Section title={t.inf_bills}>
                  <ul className="space-y-1">
                    {inflation.recurring.map(r => (
                      <li key={`${r.label}-${r.category}`} className="flex items-center gap-2 tabular">
                        <span className="truncate min-w-0">{r.label}</span>
                        <span className="text-xs text-gray-500 shrink-0">{m(`${money(r.currency, r.first)} → ${money(r.currency, r.last)}`)}</span>
                        <span className={`ml-auto font-semibold ${r.annualRate > 0.005 ? 'text-rose-600' : r.annualRate < -0.005 ? 'text-emerald-600' : 'text-gray-700'}`}>{pct(r.annualRate)}</span>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              <Section title={t.inf_items}>
                {inflation.items.length === 0 ? <div className="text-xs text-gray-500">{t.inf_items_none}</div> : (
                  <ul className="space-y-1">
                    {inflation.items.slice(0, 10).map(i => (
                      <li key={`${i.item}-${i.currency}`} className="tabular">
                        <div className="flex items-center gap-2">
                          <span className="truncate min-w-0 flex-1">{i.item}</span>
                          <span className={`font-semibold shrink-0 ${i.change > 0.005 ? 'text-rose-600' : i.change < -0.005 ? 'text-emerald-600' : 'text-gray-700'}`}>{pct(i.change)}</span>
                        </div>
                        <div className="text-xs text-gray-500">
                          ×{i.purchases} · {m(`${money(i.currency, i.firstPrice)} → ${money(i.currency, i.lastPrice)}`)} · {i.firstDate} → {i.lastDate}
                          {i.annualRate === null && <span className="text-gray-400"> · {t.inf_items_short}</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              {inflation.decomposition && (
                <Section title={t.inf_spending}>
                  <div className="text-xs text-gray-500">{fill(t.inf_spending_line, { a: inflation.decomposition.firstHalf, b: inflation.decomposition.secondHalf, c: pct(inflation.decomposition.change) })}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <Figure icon={<ShoppingCart size={14} />} label={t.inf_prices} value={pct(inflation.decomposition.price)} />
                    <Figure icon={<TrendingUp size={14} />} label={t.inf_lifestyle} value={pct(inflation.decomposition.lifestyle)} />
                  </div>
                </Section>
              )}
            </>
          )}

          {investment && (
            <Section title={t.inf_invest}>
              <div className="grid grid-cols-3 gap-2">
                <Figure icon={null} label={t.inf_invested} value={m(money('SGD', investment.invested))} />
                <Figure icon={null} label={t.inf_value} value={m(money('SGD', investment.value))} />
                <Figure icon={null} label={t.inf_received} value={m(money('SGD', investment.received))} />
              </div>
              <div className="text-xs text-gray-500">{fill(t.inf_xirr_note, { d: investment.firstDate })}</div>
            </Section>
          )}

          {warnings.length > 0 && (
            <Section title={t.inf_warnings}>
              <ul className="space-y-1">
                {warnings.map(w => <li key={w} className="flex gap-1.5 text-xs text-amber-800"><AlertTriangle size={13} className="shrink-0 mt-0.5" />{w}</li>)}
              </ul>
            </Section>
          )}

          {hasClaude && <ClaudeStatus check={check} checking={checking} onRun={runCheck} t={t} />}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default InflationCard;
