import React, { useEffect, useMemo, useState } from 'react';
import { Droplets, Plus, X, Loader2, CheckCircle2 } from 'lucide-react';
import { Language } from '../../types';
import type { NutritionTargets, WaterLog } from '../../healthTypes';
import { addDays, localToday, waterGoalMl } from '../../utils/healthAnalytics';
import { waterService } from '../../services/waterService';
import { Card, tr } from './healthUi';

const QUICK_ML = [250, 500];
const WEEKDAY = { zh: ['日', '一', '二', '三', '四', '五', '六'], en: ['S', 'M', 'T', 'W', 'T', 'F', 'S'] };

const timeOf = (w: WaterLog) =>
  w.recordedAt ? new Date(w.recordedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '–';

const errorText = (language: Language, e: any) => {
  const msg = String(e?.message ?? e);
  if (msg === 'PRIVACY_KEY_REQUIRED') return tr(language, '请先输入 Privacy Key 才能记录', 'Enter your Privacy Key first');
  if (msg === 'INVALID_AMOUNT') return tr(language, '请输入 1–5000 ml', 'Enter 1–5000 ml');
  return tr(language, `没有记录成功：${msg}`, `Could not save: ${msg}`);
};

/** 今天喝了多少 vs 每日目标；可以快速记录和删除。数据和 MCP 的 log_water 是同一份 */
const WaterCard: React.FC<{ water: WaterLog[]; targets: NutritionTargets; language: Language; onChanged: () => void }> =
  ({ water, targets, language, onChanged }) => {
    const today = localToday();
    const goal = waterGoalMl(targets);
    const [added, setAdded] = useState<WaterLog[]>([]);         // 刚写入、还没重新读取的记录
    const [removed, setRemoved] = useState<Set<string>>(new Set());
    const [saving, setSaving] = useState(0);                  // 还在写入的笔数
    const [custom, setCustom] = useState('');
    const [error, setError] = useState<string | null>(null);

    // 重新读取后以数据库为准；还在写入中的几笔（读回来的数据里还没有）继续保留
    useEffect(() => {
      setAdded(a => a.filter(x => !water.some(w => w.id === x.id)));
      setRemoved(r => new Set([...r].filter(id => water.some(w => w.id === id))));
    }, [water]);

    const all = useMemo(() => [...water, ...added.filter(a => !water.some(w => w.id === a.id))].filter(w => !removed.has(w.id)), [water, added, removed]);
    const todayLogs = useMemo(() => all.filter(w => w.date === today).sort((a, b) => (a.recordedAt ?? '').localeCompare(b.recordedAt ?? '')), [all, today]);
    const total = todayLogs.reduce((s, w) => s + (w.amountMl || 0), 0);
    const pct = goal > 0 ? Math.round((total / goal) * 100) : 0;
    const remaining = Math.max(0, goal - total);

    const week = useMemo(() => {
      const byDay: Record<string, number> = {};
      for (const w of all) byDay[w.date] = (byDay[w.date] ?? 0) + (w.amountMl || 0);
      return Array.from({ length: 7 }, (_, i) => {
        const date = addDays(today, i - 6);
        return { date, ml: byDay[date] ?? 0, weekday: new Date(`${date}T00:00:00`).getDay() };
      });
    }, [all, today]);
    const weekTop = Math.max(goal, ...week.map(d => d.ml)) * 1.1;

    // 先显示、后写入：点了马上看到，写入失败就退回并显示原因
    const add = async (ml: number, source: 'manual' | 'quick_button') => {
      setError(null);
      let log: WaterLog;
      try {
        log = waterService.build(ml, today, source);
      } catch (e) {
        setError(errorText(language, e));
        return;
      }
      setAdded(a => [...a, log]);
      setSaving(n => n + 1);
      setCustom('');
      try {
        await waterService.save(log);
        onChanged();
      } catch (e) {
        setAdded(a => a.filter(x => x.id !== log.id));
        setError(errorText(language, e));
      } finally {
        setSaving(n => n - 1);
      }
    };

    const remove = async (w: WaterLog) => {
      if (!window.confirm(tr(language, `删除 ${timeOf(w)} 的 ${w.amountMl} ml？`, `Delete ${w.amountMl} ml logged at ${timeOf(w)}?`))) return;
      setError(null);
      setRemoved(r => new Set(r).add(w.id));
      setSaving(n => n + 1);
      try {
        await waterService.remove(w.id);
        onChanged();
      } catch (e) {
        setRemoved(r => { const next = new Set(r); next.delete(w.id); return next; });
        setError(errorText(language, e));
      } finally {
        setSaving(n => n - 1);
      }
    };

    const customMl = Number(custom);

    return (
      <Card title={tr(language, '喝水 · 今天', 'Water · today')} icon={<Droplets size={18} className="text-sky-500" />}
        action={<span className="text-xs text-gray-400 flex items-center gap-1">
          {saving > 0 && <Loader2 size={12} className="animate-spin" aria-label={tr(language, '保存中', 'Saving')} />}
          {tr(language, `目标 ${goal} ml`, `Goal ${goal} ml`)}
        </span>}>
        <div className="flex items-end justify-between gap-3 mb-2">
          <div>
            <span className="text-3xl font-bold text-gray-800">{total}</span>
            <span className="text-sm text-gray-400 ml-1">/ {goal} ml</span>
          </div>
          <div className={`text-sm font-bold flex items-center gap-1 ${remaining === 0 ? 'text-emerald-600' : 'text-sky-600'}`}>
            {remaining === 0
              ? <><CheckCircle2 size={16} /> {tr(language, '今天达标', 'Goal reached')}</>
              : tr(language, `还差 ${remaining} ml`, `${remaining} ml to go`)}
          </div>
        </div>
        <div className="h-3 bg-gray-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-sky-500 transition-all duration-500" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
        <div className="text-[11px] text-gray-400 mt-1">{pct}%</div>

        <div className="flex flex-wrap items-center gap-2 mt-4">
          {QUICK_ML.map(ml => (
            <button key={ml} onClick={() => add(ml, 'quick_button')}
              className="flex items-center gap-1 text-sm font-bold text-sky-700 bg-sky-50 border border-sky-200 px-3 py-2 rounded-xl hover:bg-sky-100 active:scale-95 transition">
              <Plus size={14} /> {ml} ml
            </button>
          ))}
          <form className="flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); if (customMl > 0) add(customMl, 'manual'); }}>
            <input type="number" inputMode="numeric" min={1} max={5000} step={1} value={custom} onChange={e => setCustom(e.target.value)}
              placeholder={tr(language, '自定义 ml', 'Other ml')} aria-label={tr(language, '自定义喝水量（毫升）', 'Custom amount (ml)')}
              className="w-28 text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white text-gray-800 focus:outline-none focus:border-sky-400" />
            <button type="submit" disabled={!(customMl > 0)}
              className="text-sm font-bold text-white bg-sky-500 px-3 py-2 rounded-xl hover:bg-sky-600 disabled:opacity-40">
              {tr(language, '记录', 'Log')}
            </button>
          </form>
        </div>
        {error && <div className="text-xs text-red-600 mt-2">{error}</div>}

        {todayLogs.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-4">
            {todayLogs.map(w => (
              <span key={w.id} className="inline-flex items-center gap-1 text-xs bg-gray-50 border border-gray-100 rounded-lg pl-2 pr-1 py-1 text-gray-600">
                <span className="text-gray-400">{timeOf(w)}</span> <b className="text-gray-700">{w.amountMl}</b> ml
                <button onClick={() => remove(w)} aria-label={tr(language, '删除这笔', 'Delete this entry')}
                  className="p-0.5 rounded text-gray-300 hover:text-red-500 hover:bg-red-50">
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* 近 7 天：虚线是每日目标 */}
        <div className="mt-5">
          <div className="text-[11px] font-bold text-gray-500 mb-1.5">{tr(language, '近 7 天', 'Last 7 days')}</div>
          <div className="relative h-20 flex items-end gap-1.5">
            <div className="absolute left-0 right-0 border-t border-dashed border-sky-300" style={{ bottom: `${(goal / weekTop) * 100}%` }} />
            {week.map(d => (
              <div key={d.date} className="flex-1 h-full flex flex-col justify-end items-center" title={`${d.date} · ${d.ml} ml`}>
                <div className={`w-full rounded-t-md ${d.ml >= goal ? 'bg-sky-500' : d.ml > 0 ? 'bg-sky-200' : 'bg-gray-100'}`}
                  style={{ height: `${Math.max(d.ml > 0 ? 4 : 2, (d.ml / weekTop) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="flex gap-1.5 mt-1">
            {week.map(d => (
              <div key={d.date} className={`flex-1 text-center text-[10px] ${d.date === today ? 'font-bold text-sky-600' : 'text-gray-400'}`}>
                {(language === Language.ZH ? WEEKDAY.zh : WEEKDAY.en)[d.weekday]}
              </div>
            ))}
          </div>
        </div>
      </Card>
    );
  };

export default WaterCard;
