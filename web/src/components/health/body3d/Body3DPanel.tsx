import React, { Suspense, lazy, useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertTriangle, ScanLine } from 'lucide-react';
import type { HealthData, SegmentKey } from '../../../healthTypes';
import { Language } from '../../../types';
import { tr } from '../healthUi';
import {
  Mode, RegionKey, REGIONS, SEGMENT_KEYS, SEGMENT_LABEL, COLORS,
  segmentStats, imbalances, regionColors, SegmentStat,
} from './bodyModel';
import { strengthByGroup, LEVELS, GroupStrength } from './strength';

const Body3DViewer = lazy(() => import('./Body3DViewer'));

const GROUP_LABEL: Record<string, [string, string]> = {
  chest: ['胸', 'Chest'], back: ['背', 'Back'], shoulders: ['肩', 'Shoulders'], arms: ['手臂', 'Arms'],
  legs: ['腿', 'Legs'], glutes: ['臀', 'Glutes'], core: ['核心', 'Core'],
};
const TRAIN_GROUPS = Object.keys(GROUP_LABEL);
const trend = (p: number | undefined) => (p === undefined ? '' : p >= 2 ? `▲${Math.round(p)}%` : p <= -2 ? `▼${Math.round(-p)}%` : '➖');
const WINDOWS = [4, 8, 12];

const fmt = (n: number | undefined, d = 2) => (n === undefined ? '–' : n.toFixed(d));
const delta = (n: number | undefined) => (n === undefined || Math.abs(n) < 0.005 ? '' : n > 0 ? `▲${n.toFixed(2)}` : `▼${Math.abs(n).toFixed(2)}`);

const Body3DPanel: React.FC<{ data: HealthData; language: Language; onClose: () => void }> = ({ data, language, onClose }) => {
  const L = (zh: string, en: string) => tr(language, zh, en);
  const scans = useMemo(() => data.scans.filter(s => s.segments && Object.keys(s.segments).length), [data.scans]); // newest first
  const [scanIdx, setScanIdx] = useState(0);
  const [mode, setMode] = useState<Mode>('muscle');
  const [weeks, setWeeks] = useState(8);
  const [selected, setSelected] = useState<RegionKey | null>(null);
  const [ready, setReady] = useState(false);
  const labelRefs = useRef<Partial<Record<SegmentKey, HTMLDivElement | null>>>({});
  const onReady = useCallback(() => setReady(true), []);

  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const scan = scans[scanIdx];
  const stats = useMemo(() => segmentStats(scan, scans[scanIdx + 1]), [scan, scans, scanIdx]);
  const bodyKg = data.scans.find(s => s.weightKg)?.weightKg;
  const strength = useMemo(() => strengthByGroup(data.workouts, weeks, today, bodyKg), [data.workouts, weeks, today, bodyKg]);
  const colors = useMemo(() => regionColors(mode, stats, strength), [mode, stats, strength]);
  // weakest first, only groups with lifts that have a standard
  const ranked = useMemo(() => Object.values(strength).filter(g => g.score !== undefined).sort((a, b) => a.score! - b.score!), [strength]);
  const alerts = useMemo(() => imbalances(stats), [stats]);
  const fatHighAll = SEGMENT_KEYS.filter(k => stats[k].fatLevel === 'high' || stats[k].fatLevel === 'veryHigh');
  const weak = SEGMENT_KEYS.filter(k => stats[k].leanLevel === 'low');
  const untrainedAll = TRAIN_GROUPS.filter(g => !strength[g]?.sets);
  // Only the insights that belong to the current view
  const alertsShown = mode === 'muscle' ? alerts : [];
  const fatHigh = mode === 'fat' ? fatHighAll : [];
  const untrained = mode === 'training' ? untrainedAll : [];
  const region = selected ? REGIONS.find(r => r.key === selected) : undefined;
  const regionStat: SegmentStat | undefined = region?.segment ? stats[region.segment] : undefined;

  const levelText = (s: SegmentStat, kind: 'lean' | 'fat') => {
    const lv = kind === 'lean' ? s.leanLevel : s.fatLevel;
    if (kind === 'lean') return lv === 'low' ? L('偏弱', 'Below range') : lv === 'high' ? L('偏强', 'Above range') : lv === 'ok' ? L('正常', 'In range') : '–';
    return lv === 'veryHigh' ? L('过高', 'Well above') : lv === 'high' ? L('偏高', 'Above range') : lv === 'low' ? L('偏低', 'Below range') : lv === 'ok' ? L('正常', 'In range') : '–';
  };
  const labelValue = (k: SegmentKey) => {
    const s = stats[k];
    if (mode === 'fat') return `${fmt(s.fat)} kg ${delta(s.fatDelta)}`;
    return `${fmt(s.lean)} kg ${delta(s.leanDelta)}`;
  };
  const labelTone = (k: SegmentKey) => {
    const s = stats[k];
    if (mode === 'fat') return s.fatLevel === 'veryHigh' ? 'text-red-300 border-red-400/60' : s.fatLevel === 'high' ? 'text-yellow-200 border-yellow-300/60' : 'text-cyan-200 border-cyan-300/50';
    return s.leanLevel === 'low' ? 'text-blue-300 border-blue-400/60' : s.leanLevel === 'high' ? 'text-orange-200 border-orange-300/60' : 'text-cyan-200 border-cyan-300/50';
  };

  const legend = mode === 'muscle'
    ? [[COLORS.weak, L('偏弱', 'Weak')], [COLORS.normal, L('正常', 'In range')], [COLORS.strong, L('偏强', 'Strong')]]
    : mode === 'fat'
      ? [[COLORS.normal, L('正常', 'In range')], [COLORS.fatHigh, L('偏高', 'High')], [COLORS.fatVeryHigh, L('过高', 'Very high')]]
      : [[COLORS.trainLow, L('没练', 'Not trained')], [COLORS.weak, L('较弱', 'Lagging')], [COLORS.normal, L('平均', 'Average')], [COLORS.strong, L('较强', 'Leading')]];
  const gName = (g: string) => L(GROUP_LABEL[g]?.[0] ?? g, GROUP_LABEL[g]?.[1] ?? g);
  const lvName = (g: GroupStrength) => (g.level === undefined ? '–' : L(LEVELS[g.level].zh, LEVELS[g.level].en));
  const regionGroup = mode === 'training' && region?.group ? strength[region.group] : undefined;

  return createPortal(
    <div className="palette-light fixed inset-0 z-[120] text-white overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 35%, #0b2235 0%, #050b14 55%, #02050a 100%)' }}>
      {/* faint grid */}
      <div className="absolute inset-0 opacity-[0.07] pointer-events-none" style={{ backgroundImage: 'linear-gradient(#22d3ee 1px, transparent 1px), linear-gradient(90deg, #22d3ee 1px, transparent 1px)', backgroundSize: '40px 40px' }} />

      {/* header */}
      <div className="absolute top-0 inset-x-0 z-20 p-4 pt-[max(1rem,env(safe-area-inset-top))] flex items-start justify-between gap-3 pointer-events-none">
        <div>
          <div className="flex items-center gap-2 text-cyan-300 text-xs font-mono tracking-[0.3em] uppercase"><ScanLine size={14} />Body Scan</div>
          <div className="text-xl font-bold tracking-wide">{L('3D 身体图', '3D body map')}</div>
          {scan && <div className="text-[11px] text-cyan-200/70 font-mono">{scan.date} · {scan.device ?? 'BIA'}{scans[scanIdx + 1] ? ` · ${L('对比', 'vs')} ${scans[scanIdx + 1].date}` : ''}</div>}
        </div>
        <button onClick={onClose} className="pointer-events-auto p-2 rounded-full border border-cyan-400/40 bg-cyan-400/10 hover:bg-cyan-400/20" aria-label={L('关闭', 'Close')}><X size={18} /></button>
      </div>

      {/* 3D */}
      <div className="absolute inset-0">
        {scans.length === 0 ? (
          <div className="h-full flex items-center justify-center text-cyan-200/80 text-sm px-8 text-center">{L('还没有含部位数据的身体扫描（例如 Evolt 360）。', 'No body scan with segment data yet (e.g. Evolt 360).')}</div>
        ) : (
          <Suspense fallback={<div className="h-full flex items-center justify-center"><Loader2 className="animate-spin text-cyan-300" /></div>}>
            <Body3DViewer colors={colors} scanKey={`${mode}|${scanIdx}|${weeks}`} selected={selected} onSelect={setSelected} labelRefs={labelRefs} onReady={onReady} />
          </Suspense>
        )}
        {!ready && scans.length > 0 && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none"><Loader2 className="animate-spin text-cyan-300" /><span className="text-xs font-mono text-cyan-200/70">LOADING MODEL…</span></div>}
      </div>

      {/* floating segment labels (positioned by the viewer) */}
      {ready && mode !== 'training' && SEGMENT_KEYS.map(k => (
        <div key={k} ref={el => { labelRefs.current[k] = el; }} className="absolute left-0 top-0 z-10 pointer-events-none transition-opacity duration-500" style={{ opacity: 0 }}>
          <div className={`relative whitespace-nowrap rounded-md border bg-black/60 backdrop-blur px-2 py-1 font-mono text-[10px] leading-tight shadow-[0_0_12px_rgba(34,211,238,0.15)] ${labelTone(k)}`}>
            <div className="text-white/60">{L(SEGMENT_LABEL[k].zh, SEGMENT_LABEL[k].en)}</div>
            <div className="font-bold text-[11px]">{labelValue(k)}</div>
          </div>
          <div className="absolute top-0 h-px bg-gradient-to-r from-cyan-300/70 to-cyan-300/20" />
        </div>
      ))}

      {/* controls + insights */}
      <div className="absolute bottom-0 inset-x-0 z-20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
        {region && (
          <div className="mx-auto max-w-md rounded-2xl border border-cyan-400/40 bg-black/60 backdrop-blur p-3 text-sm">
            <div className="flex items-center justify-between">
              <div className="font-bold text-cyan-200">{L(region.zh, region.en)}{region.segment ? <span className="text-white/50 font-normal"> · {L('属于', 'part of')} {L(SEGMENT_LABEL[region.segment].zh, SEGMENT_LABEL[region.segment].en)}</span> : null}</div>
              <button onClick={() => setSelected(null)} className="text-white/50 hover:text-white" aria-label="close"><X size={14} /></button>
            </div>
            {mode === 'training' ? (regionGroup ? (
              <div className="mt-2 text-xs space-y-2">
                <div className="grid grid-cols-3 gap-2 font-mono">
                  <div><div className="text-white/50">{L('力量等级', 'Level')}</div><div className="text-base font-bold text-cyan-100">{lvName(regionGroup)}</div></div>
                  <div><div className="text-white/50">{L('进步', 'Progress')}</div><div className="text-base font-bold">{trend(regionGroup.trendPct) || '–'}</div></div>
                  <div><div className="text-white/50">{L(`${weeks} 星期`, `${weeks} wk`)}</div><div className="text-base font-bold">{regionGroup.sets} {L('组', 'sets')}</div></div>
                </div>
                {regionGroup.rel !== undefined && Math.abs(regionGroup.rel) >= 0.2 && (
                  <div className={regionGroup.rel < 0 ? 'text-blue-300' : 'text-orange-200'}>{regionGroup.rel < 0 ? L(`比你其他部位平均弱 ${(-regionGroup.rel).toFixed(1)} 级`, `${(-regionGroup.rel).toFixed(1)} levels below your other groups`) : L(`比你其他部位平均强 ${regionGroup.rel.toFixed(1)} 级`, `${regionGroup.rel.toFixed(1)} levels above your other groups`)}</div>
                )}
                {regionGroup.lifts.slice(0, 3).map(l => (
                  <div key={l.name} className="border-t border-white/10 pt-1.5">
                    <div className="flex justify-between gap-2"><span className="text-white/90 truncate">{l.name}</span><span className="font-mono shrink-0">{trend(l.trendPct)}</span></div>
                    <div className="font-mono text-white/55">{l.bestKg} kg × {l.bestReps} → 1RM ≈ {Math.round(l.e1rm)} kg{l.ratio !== undefined ? ` · ${l.ratio.toFixed(2)}×${L('体重', 'BW')}` : ''}{l.score !== undefined ? ` · ${L(LEVELS[Math.min(5, Math.floor(l.score))].zh, LEVELS[Math.min(5, Math.floor(l.score))].en)}` : ''}{l.machine ? L(' (机器)', ' (machine)') : ''}</div>
                  </div>
                ))}
                {regionGroup.lifts.length === 0 && <div className="text-white/50">{regionGroup.sets ? L('有组数，但没有记录重量和次数', 'Sets logged, but without weight and reps') : L(`最近 ${weeks} 星期没练`, `Not trained in the last ${weeks} weeks`)}</div>}
              </div>
            ) : <div className="text-white/50 text-xs mt-1">{L('这个部位没有对应的训练肌群', 'No training group for this part')}</div>) : regionStat ? (
              <div className="grid grid-cols-2 gap-2 mt-2 font-mono text-xs">
                <div><div className="text-white/50">{L('肌肉', 'Lean')}</div><div className="text-base font-bold">{fmt(regionStat.lean)} kg <span className="text-[10px]">{delta(regionStat.leanDelta)}</span></div><div className="text-white/50">{L('标准', 'Range')} {regionStat.leanRange?.join('–')} · {levelText(regionStat, 'lean')}</div></div>
                <div><div className="text-white/50">{L('脂肪', 'Fat')}</div><div className="text-base font-bold">{fmt(regionStat.fat)} kg <span className="text-[10px]">{delta(regionStat.fatDelta)}</span></div><div className="text-white/50">{L('标准', 'Range')} {regionStat.fatRange?.join('–')} · {levelText(regionStat, 'fat')}</div></div>
              </div>
            ) : <div className="text-white/50 text-xs mt-1">{L('扫描没有这个部位的数据', 'The scan has no data for this part')}</div>}

          </div>
        )}

        {!region && (mode !== 'fat' || fatHigh.length > 0) && (
          <div className="mx-auto max-w-md rounded-2xl border border-amber-300/30 bg-black/50 backdrop-blur px-3 py-2 text-xs space-y-1">
            {mode === 'muscle' && alertsShown.length === 0 && <div className="text-emerald-300">✓ {L('左右肌肉平衡（差距少于 5%）', 'Left and right are balanced (under 5% apart)')}</div>}
            {mode === 'muscle' && weak.length > 0 && <div className="flex gap-1.5"><AlertTriangle size={13} className="text-blue-300 shrink-0 mt-0.5" /><span>{L('肌肉低于标准：', 'Muscle below range: ')}{weak.map(k => L(SEGMENT_LABEL[k].zh, SEGMENT_LABEL[k].en)).join(L('、', ', '))}</span></div>}
            {alertsShown.map(a => (
              <div key={a.pair} className="flex gap-1.5"><AlertTriangle size={13} className={a.level === 'alert' ? 'text-amber-300 shrink-0 mt-0.5' : 'text-white/50 shrink-0 mt-0.5'} />
                <span>{L(`${SEGMENT_LABEL[a.weaker].zh}肌肉比另一边少 ${a.pct}%`, `${SEGMENT_LABEL[a.weaker].en} has ${a.pct}% less muscle than the other side`)}{a.level === 'alert' ? L('，可加单边训练', ' — add single-side work') : L('（留意）', ' (watch)')}</span></div>
            ))}
            {fatHigh.length > 0 && <div className="flex gap-1.5"><AlertTriangle size={13} className="text-red-300 shrink-0 mt-0.5" /><span>{L('脂肪偏高：', 'Fat above range: ')}{fatHigh.map(k => L(SEGMENT_LABEL[k].zh, SEGMENT_LABEL[k].en)).join(L('、', ', '))}</span></div>}
            {mode === 'training' && ranked.length > 0 && (
              <div className="space-y-1 pb-1 font-mono text-[11px]">
                {ranked.map(g => (
                  <div key={g.group} className="flex items-center gap-1.5">
                    <span className="w-16 shrink-0 text-white/80 truncate">{gName(g.group)}</span>
                    <span className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, (g.score! / 5) * 100)}%`, background: (g.rel ?? 0) < -0.2 ? COLORS.weak : (g.rel ?? 0) > 0.2 ? COLORS.strong : COLORS.normal }} /></span>
                    <span className="w-24 shrink-0 text-right text-white/70 truncate">{lvName(g)}</span>
                    <span className="w-10 shrink-0 text-right">{trend(g.trendPct)}</span>
                  </div>
                ))}
              </div>
            )}
            {mode === 'training' && ranked.length > 1 && (ranked[0].rel ?? 0) <= -0.2 && <div className="flex gap-1.5"><AlertTriangle size={13} className="text-blue-300 shrink-0 mt-0.5" /><span>{L(`最弱：${gName(ranked[0].group)}（${lvName(ranked[0])}），比你其他部位平均弱 ${(-ranked[0].rel!).toFixed(1)} 级`, `Weakest: ${gName(ranked[0].group)} (${lvName(ranked[0])}), ${(-ranked[0].rel!).toFixed(1)} levels below your average`)}</span></div>}
            {mode === 'training' && Object.values(strength).some(g => g.stalled.length) && <div className="flex gap-1.5"><AlertTriangle size={13} className="text-amber-300 shrink-0 mt-0.5" /><span>{L('重量没进步：', 'No progress: ')}{Object.values(strength).flatMap(g => g.stalled).slice(0, 3).join(L('、', ', '))}</span></div>}
            {mode === 'training' && ranked.length === 0 && <div className="text-white/60">{L('这段时间没有带重量和次数的训练记录', 'No lifts with weight and reps in this period')}</div>}
            {untrained.length > 0 && <div className="flex gap-1.5"><AlertTriangle size={13} className="text-fuchsia-300 shrink-0 mt-0.5" /><span>{L(`最近 ${weeks} 星期没练：`, `Not trained in ${weeks} weeks: `)}{untrained.map(g => L(GROUP_LABEL[g][0], GROUP_LABEL[g][1])).join(L('、', ', '))}</span></div>}
          </div>
        )}

        <div className="mx-auto max-w-md flex items-center justify-center gap-3 text-[10px] font-mono text-white/70">
          {legend.map(([c, t]) => <span key={t} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />{t}</span>)}
        </div>

        <div className="mx-auto max-w-md grid grid-cols-3 gap-1 rounded-2xl border border-cyan-400/30 bg-black/50 backdrop-blur p-1">
          {([['muscle', L('💪 肌肉', '💪 Muscle')], ['fat', L('🔥 脂肪', '🔥 Fat')], ['training', L('🏋️ 训练', '🏋️ Training')]] as [Mode, string][]).map(([m, t]) => (
            <button key={m} onClick={() => setMode(m)} className={`py-2 rounded-xl text-sm font-bold transition ${mode === m ? 'bg-cyan-400/25 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.35)]' : 'text-white/60'}`}>{t}</button>
          ))}
        </div>

        <div className="mx-auto max-w-md flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {mode === 'training'
            ? WINDOWS.map(w => <button key={w} onClick={() => setWeeks(w)} className={`shrink-0 px-3 py-1 rounded-full border text-xs font-mono ${weeks === w ? 'border-fuchsia-300 text-fuchsia-100 bg-fuchsia-400/15' : 'border-white/15 text-white/60'}`}>{L(`${w} 星期`, `${w} wk`)}</button>)
            : scans.map((s, i) => <button key={s.id} onClick={() => setScanIdx(i)} className={`shrink-0 px-3 py-1 rounded-full border text-xs font-mono ${scanIdx === i ? 'border-cyan-300 text-cyan-100 bg-cyan-400/15' : 'border-white/15 text-white/60'}`}>{s.date}</button>)}
        </div>
        <div className="text-center text-[10px] text-white/35">{mode === 'training' ? L('等级 = 估算 1RM ÷ 体重，对照常见力量标准；机器重量因品牌而异，仅供参考', 'Level = estimated 1RM ÷ body weight vs common standards; machines vary by brand') : L('拖动旋转 · 点部位看详情 · 体脂仪数据仅供参考', 'Drag to rotate · tap a part for details · BIA data is an estimate')}</div>
      </div>
    </div>,
    document.body,
  );
};

export default Body3DPanel;
