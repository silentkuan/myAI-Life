import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Currency } from '../types';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';

/** 汇率状态：显示当前汇率和更新时间，点一下重新抓取 */
const RatesStatus: React.FC = () => {
  const { baseCurrency, convertAmount, ratesMeta, ratesLoading, ratesError, refreshRates, language } = useAppContext();
  const t = TRANSLATIONS[language];
  const others = Object.values(Currency).filter(c => c !== baseCurrency);
  const time = ratesMeta?.asOf ? new Date(ratesMeta.asOf) : null;
  const sameDay = time && time.toDateString() === new Date().toDateString();
  const when = time ? time.toLocaleString(undefined, sameDay ? { hour: '2-digit', minute: '2-digit' } : { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const status = ratesLoading ? t.rates_updating
    : ratesError ? `${t.rates_not_updated}${when ? ` (${when})` : ''}`
    : when ? `${t.rates_as_of} ${when}` : '';
  return (
    <button onClick={() => refreshRates()} disabled={ratesLoading}
      title={`${t.rates_tap_refresh}${ratesMeta?.source ? ` · ${ratesMeta.source}` : ''}`}
      className={`w-full text-left flex items-start gap-2 text-xs leading-relaxed rounded-xl px-3 py-2 transition-colors ${ratesError ? 'text-amber-700 bg-amber-50' : 'text-gray-500 hover:bg-gray-100'}`}>
      <RefreshCw size={12} className={`shrink-0 mt-1 ${ratesLoading ? 'animate-spin' : ''}`} />
      <span className="tabular">
        {others.map(c => (
          <span key={c} className="block">1 {c} = {convertAmount(1, c, baseCurrency).toFixed(4)} {baseCurrency}</span>
        ))}
        {status && <span className="block text-gray-400">{status}</span>}
      </span>
    </button>
  );
};

export default RatesStatus;
