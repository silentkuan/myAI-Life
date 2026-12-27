import React, { useEffect, useMemo, useState } from 'react';
import { Pill, Check, Loader2 } from 'lucide-react';
import { Language } from '../../types';
import type { Meal, SupplementLog, SupplementPlanItem } from '../../healthTypes';
import { localToday } from '../../utils/healthAnalytics';
import { supplementService, takenBy } from '../../services/supplementService';
import { Card, tr } from './healthUi';

const TIMING = {
  morning: { zh: '早上', en: 'Morning' },
  lunch: { zh: '午餐', en: 'Lunch' },
  dinner: { zh: '晚餐', en: 'Dinner' },
} as const;
const ORDER = ['morning', 'lunch', 'dinner'] as const;

const errorText = (language: Language, e: any) => {
  const msg = String(e?.message ?? e);
  if (msg === 'PRIVACY_KEY_REQUIRED') return tr(language, '请先输入 Privacy Key 才能记录', 'Enter your Privacy Key first');
  return tr(language, `没有记录成功：${msg}`, `Could not save: ${msg}`);
};

const isMeal = (x: SupplementLog | Meal): x is Meal => 'mealType' in x;

/** 每日补充品计划：今天吃了哪些（点一下打勾）和这个月吃了几天。计划由 AI 用 MCP 设定 */
const SupplementCard: React.FC<{
  plan: SupplementPlanItem[]; supplements: SupplementLog[]; meals: Meal[]; language: Language; onChanged: () => void;
}> = ({ plan, supplements, meals, language, onChanged }) => {
  const today = localToday();
  const [added, setAdded] = useState<SupplementLog[]>([]);      // 刚写入、还没重新读取的记录
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // 重新读取后以数据库为准
  useEffect(() => {
    setAdded(a => a.filter(x => !supplements.some(s => s.id === x.id)));
    setRemoved(r => new Set([...r].filter(id => supplements.some(s => s.id === id))));
  }, [supplements]);

  const logs = useMemo(
    () => [...supplements, ...added.filter(a => !supplements.some(s => s.id === a.id))].filter(s => !removed.has(s.id)),
    [supplements, added, removed]);

  const active = useMemo(() => plan.filter(i => i.active).sort((a, b) => ORDER.indexOf(a.timing) - ORDER.indexOf(b.timing)), [plan]);
  const waiting = plan.filter(i => !i.active);

  const todayLogs = logs.filter(l => l.date === today);
  const todayMeals = meals.filter(m => m.date === today);
  const status = active.map(item => ({ item, by: takenBy(item, todayLogs, todayMeals) }));
  const doneCount = status.filter(s => s.by).length;

  // 这个月（1 号到今天）每项吃了几天
  const month = useMemo(() => {
    const first = `${today.slice(0, 8)}01`;
    const days: string[] = [];
    for (let d = new Date(`${first}T00:00:00`); d.toLocaleDateString('en-CA') <= today; d.setDate(d.getDate() + 1)) days.push(d.toLocaleDateString('en-CA'));
    return active.map(item => {
      const expected = days.filter(d => !item.startDate || d >= item.startDate);
      return {
        item,
        taken: expected.filter(d => takenBy(item, logs.filter(l => l.date === d), meals.filter(m => m.date === d))).length,
        total: expected.length,
      };
    });
  }, [active, logs, meals, today]);

  const toggle = async (item: SupplementPlanItem, by: SupplementLog | Meal | undefined) => {
    setError(null);
    if (by && isMeal(by)) return;           // 记在饮食里的，要改就去改那一餐
    setSaving(n => n + 1);
    try {
      if (by) {
        setRemoved(r => new Set(r).add(by.id));
        try { await supplementService.remove(by.id); }
        catch (e) { setRemoved(r => { const next = new Set(r); next.delete(by.id); return next; }); throw e; }
      } else {
        const log = supplementService.build(item, today);
        setAdded(a => [...a, log]);
        try { await supplementService.save(log); }
        catch (e) { setAdded(a => a.filter(x => x.id !== log.id)); throw e; }
      }
      onChanged();
    } catch (e) {
      setError(errorText(language, e));
    } finally {
      setSaving(n => n - 1);
    }
  };

  if (plan.length === 0) return null;

  return (
    <Card title={tr(language, '补充品 · 今天', 'Supplements · today')} icon={<Pill size={18} className="text-purple-500" />}
      action={<span className="text-xs text-gray-400 flex items-center gap-1">
        {saving > 0 && <Loader2 size={12} className="animate-spin" aria-label={tr(language, '保存中', 'Saving')} />}
        {tr(language, `已吃 ${doneCount}/${active.length}`, `${doneCount}/${active.length} taken`)}
      </span>}>
      <div className="space-y-2">
        {status.map(({ item, by }) => {
          const viaMeal = by && isMeal(by);
          return (
            <button key={item.id} onClick={() => toggle(item, by)} disabled={!!viaMeal}
              aria-pressed={!!by}
              className={`w-full flex items-center gap-3 text-left px-3 py-2.5 rounded-xl border transition active:scale-[0.99] ${
                by ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-gray-200 hover:bg-gray-50'}`}>
              <span className={`shrink-0 w-6 h-6 rounded-lg border-2 flex items-center justify-center ${
                by ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300'}`}>
                {by && <Check size={14} strokeWidth={3} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className={`block text-sm font-bold ${by ? 'text-emerald-800' : 'text-gray-800'}`}>{item.name}</span>
                <span className="block text-xs text-gray-500">
                  {item.dose ? `${item.dose} · ` : ''}{tr(language, TIMING[item.timing].zh, TIMING[item.timing].en)}
                  {by && (viaMeal
                    ? tr(language, ` · 已记在饮食${by.time ? ` ${by.time}` : ''}`, ` · logged as a meal${by.time ? ` ${by.time}` : ''}`)
                    : by.time ? ` · ${by.time}` : '')}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {error && <div className="text-xs text-red-600 mt-2">{error}</div>}

      {waiting.length > 0 && (
        <div className="text-xs text-gray-400 mt-3">
          {tr(language, '还没开始：', 'Not started yet: ')}{waiting.map(i => i.name).join('、')}
        </div>
      )}

      {month.length > 0 && (
        <div className="mt-5">
          <div className="text-[11px] font-bold text-gray-500 mb-1.5">{tr(language, '这个月', 'This month')}</div>
          <div className="space-y-1.5">
            {month.map(({ item, taken, total }) => (
              <div key={item.id} className="flex items-center gap-2 text-xs">
                <span className="w-24 shrink-0 truncate text-gray-600">{item.name}</span>
                <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-purple-400" style={{ width: `${total ? (taken / total) * 100 : 0}%` }} />
                </div>
                <span className="w-16 shrink-0 text-right text-gray-500">{tr(language, `${taken}/${total} 天`, `${taken}/${total} days`)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};

export default SupplementCard;
