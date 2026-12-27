import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, PiggyBank, Bell, ChevronRight } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { monthSummary, reserveBalance, monthOf, sgToday } from '../../utils/investPlan';
import { useInvestmentPlan } from './useInvestmentPlan';
import { fmtMoney } from './InvestmentPlanPanel';
import { usePrivacyMask } from '../privacy/PrivacyMask';

// Dashboard reminder: this month's stock, the reserve and any open pullback alerts. Hidden until a plan exists.
const InvestPlanCard: React.FC = () => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  const navigate = useNavigate();
  const { data } = useInvestmentPlan();
  const { m } = usePrivacyMask();
  if (!data?.plan) return null;

  const { plan, state, events, alerts } = data;
  const month = monthOf(sgToday());
  // Before the plan starts, show its first month
  const shownMonth = month < plan.startMonth ? plan.startMonth : month;
  const s = monthSummary(plan, events, state.release, shownMonth);
  const open = alerts.filter(a => a.status === 'open').length;
  const statusLabel = shownMonth !== month ? t.ip_plan_starts.replace('{m}', plan.startMonth) : { pending: t.ip_status_pending, done: t.ip_status_done, skipped: t.ip_status_skipped }[s.status];

  return (
    <button onClick={() => navigate('/stocks?tab=plan')} className="glass w-full text-left p-4 md:p-5 flex flex-col sm:flex-row sm:items-center gap-3 hover:opacity-95 transition-opacity">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="bg-indigo-100 text-indigo-600 p-2.5 rounded-xl"><CalendarClock size={20} /></div>
        <div className="min-w-0">
          <div className="text-xs font-medium text-gray-500">{t.ip_title} · {shownMonth === month ? `${month} · ${statusLabel}` : statusLabel}</div>
          <div className="text-lg font-bold text-gray-800 truncate">{t.ip_buy} {s.symbol ?? '—'} {m(fmtMoney(plan.currency, s.buyAmount))}</div>
        </div>
      </div>
      <div className="flex items-center gap-4 text-sm">
        <span className="flex items-center gap-1.5 text-gray-600"><PiggyBank size={16} className="text-emerald-500" />{t.ip_reserve} <b className="text-gray-800">{m(fmtMoney(plan.currency, reserveBalance(plan, events, month)))}</b></span>
        {open > 0 && <span className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-100 text-rose-700 font-semibold"><Bell size={14} />{t.ip_alert_count.replace('{n}', String(open))}</span>}
        <ChevronRight size={18} className="text-gray-400" />
      </div>
    </button>
  );
};

export default InvestPlanCard;
