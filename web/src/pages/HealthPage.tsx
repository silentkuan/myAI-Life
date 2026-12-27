import React, { useMemo, useState } from 'react';
import { HeartPulse, RefreshCw, Loader2, Lock, MessageSquare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppContext } from '../AppContext';
import { useHealthData } from '../components/health/useHealthData';
import { computeOverview, GOAL_LABELS } from '../components/health/overview';
import { tr } from '../components/health/healthUi';
import OverviewTab from '../components/health/OverviewTab';
import BodyTab from '../components/health/BodyTab';
import LabsTab from '../components/health/LabsTab';
import NutritionTab from '../components/health/NutritionTab';
import ActivityTab from '../components/health/ActivityTab';
import HealthDateFilter, { DateRange, loadRange, saveRange } from '../components/health/HealthDateFilter';

type Tab = 'overview' | 'body' | 'labs' | 'nutrition' | 'activity';

/** 健康页：显示数据。记录由 AI 通过 MCP 写入；运动页可以编辑教练模式、合并重复的运动 */
const HealthPage: React.FC = () => {
  const { language, account } = useAppContext();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useHealthData();
  const [tab, setTab] = useState<Tab>('overview');
  const [range, setRangeState] = useState<DateRange>(loadRange);
  const setRange = (r: DateRange) => { setRangeState(r); saveRange(r); };

  const ov = useMemo(() => (data ? computeOverview(data, language, range) : null), [data, language, range]);
  // 「全部」从最早一笔健康记录开始
  const earliest = useMemo(() => {
    if (!data) return undefined;
    const dates = [...data.scans, ...data.labs, ...data.workouts, ...data.meals, ...data.metrics].map(x => x.date).filter(Boolean).sort();
    return dates[0];
  }, [data]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: tr(language, '总览', 'Overview') },
    { id: 'body', label: tr(language, '身体成分', 'Body') },
    { id: 'nutrition', label: tr(language, '营养', 'Nutrition') },
    { id: 'activity', label: tr(language, '运动', 'Activity') },
    { id: 'labs', label: tr(language, '验血', 'Labs') },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <HeartPulse className="text-red-500" /> {tr(language, '健康', 'Health')}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {(data?.profile.goals ?? []).map(g => (
              <span key={g} className={`text-xs font-bold px-2 py-0.5 rounded-full ${GOAL_LABELS[g]?.color ?? 'bg-gray-100 text-gray-700'}`}>
                {GOAL_LABELS[g] ? tr(language, GOAL_LABELS[g].zh, GOAL_LABELS[g].en) : g}
              </span>
            ))}
            {data?.profile.heightCm && <span className="text-xs text-gray-400 ml-1">{data.profile.heightCm} cm{data.profile.age ? ` · ${data.profile.age} ${tr(language, '岁', 'y')}` : ''}</span>}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-gray-400 flex items-center gap-1"><MessageSquare size={12} />{tr(language, '通过 AI 对话记录', 'Logged by chatting with AI')}</span>
          <button onClick={reload} disabled={loading} className="flex items-center gap-1.5 text-xs font-bold text-gray-600 bg-white border border-gray-200 px-3 py-1.5 rounded-lg hover:border-blue-300 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {tr(language, '刷新', 'Refresh')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1 bg-gray-100 p-1 rounded-xl">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`min-w-0 px-0.5 py-2 rounded-lg text-[11px] sm:text-sm font-bold tracking-tight sm:tracking-normal truncate transition-all ${tab === t.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <HealthDateFilter range={range} onChange={setRange} language={language} earliest={earliest} />

      {data && data.lockedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl p-3 flex items-center gap-2">
          <Lock size={16} /> {tr(language, `${data.lockedCount} 条记录无法解密，请检查 Privacy Key。`, `${data.lockedCount} records could not be decrypted — check your Privacy Key.`)}
        </div>
      )}

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-3">{error}</div>}

      {!data || !ov ? (
        loading && <div className="flex justify-center py-20 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : (
        <>
          {tab === 'overview' && <OverviewTab data={data} ov={ov} language={language} goTo={t => setTab(t as Tab)} onChanged={reload} />}
          {tab === 'body' && <BodyTab scans={data.scans} labs={data.labs} profile={data.profile} language={language} range={range} />}
          {tab === 'nutrition' && <NutritionTab data={data} targets={ov.targets} language={language} range={range} onChanged={reload} />}
          {tab === 'activity' && <ActivityTab data={data} language={language} range={range} onChanged={reload} />}
          {tab === 'labs' && <LabsTab labs={data.labs} profile={data.profile} language={language} range={range} />}
        </>
      )}
    </div>
  );
};

export default HealthPage;
