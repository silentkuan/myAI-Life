import React, { useMemo } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine, Cell } from 'recharts';
import { Flame, Scale } from 'lucide-react';
import { Language } from '../../types';
import { addDays, daysBetween, formatNum, round, weekOf, KCAL_PER_KG_BODY, TEF_RATE, EnergyDay } from '../../utils/healthAnalytics';
import { Card, tr, Stat, tooltipStyle, shortDate, AREA_STYLE } from './healthUi';
import type { Overview } from './overview';

const PARTS = [
  { key: 'bmr', zh: '基础代谢', en: 'BMR', color: '#cbd5e1' },
  { key: 'daily', zh: '日常活动', en: 'Daily activity', color: '#7dd3fc' },
  { key: 'exercise', zh: '运动', en: 'Exercise', color: '#34d399' },
  { key: 'tef', zh: '食物消化', en: 'Digestion', color: '#fcd34d' },
] as const;
const INTAKE_COLOR = '#f97316';

const signed = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString()}`;

type Point = { date: string; intake: number; bmr: number; daily: number; exercise: number; tef: number; out: number; balance: number; cumFatKg: number | null; excluded?: EnergyDay['excluded'] };

const EnergyBalanceCard: React.FC<{ ov: Overview; language: Language }> = ({ ov, language }) => {
  const { balance, measured, balanceGoal, start, end } = ov;
  const weekly = daysBetween(start, end) + 1 > 63;

  // 超过 9 周改成每周平均（只算计入平均的天），否则逐日
  const points = useMemo<Point[]>(() => {
    if (!balance) return [];
    let cum = 0;
    if (!weekly) {
      return balance.rows.map(r => {
        if (!r.excluded) cum += r.balance;
        return { ...r, cumFatKg: r.excluded ? null : round(cum / KCAL_PER_KG_BODY, 2) };
      });
    }
    const out: Point[] = [];
    for (let w = weekOf(start); w <= end; w = addDays(w, 7)) {
      const rows = balance.rows.filter(r => !r.excluded && r.date >= w && r.date < addDays(w, 7));
      if (!rows.length) continue;
      const avg = (k: keyof EnergyDay) => Math.round(rows.reduce((s, r) => s + (r[k] as number), 0) / rows.length);
      cum += rows.reduce((s, r) => s + r.balance, 0);
      out.push({ date: w, intake: avg('intake'), bmr: avg('bmr'), daily: avg('daily'), exercise: avg('exercise'), tef: avg('tef'), out: avg('out'), balance: avg('balance'), cumFatKg: round(cum / KCAL_PER_KG_BODY, 2) });
    }
    return out;
  }, [balance, weekly, start, end]);

  // 两个 Y 轴都以 0 为中心，0 线才会对齐
  const nice = (n: number, step: number) => Math.max(step, Math.ceil(n / step) * step);
  const kcalMax = nice(Math.max(0, ...points.map(p => Math.abs(p.balance)), balanceGoal ? Math.abs(balanceGoal.min) : 0, Math.abs(balanceGoal?.max ?? 0)) * 1.1, 200);
  const kgMax = nice(Math.max(0, ...points.map(p => Math.abs(p.cumFatKg ?? 0))) * 1.1, 0.2);

  const title = tr(language, '热量缺口', 'Energy balance');
  const icon = <Flame size={18} className="text-red-500" />;

  if (!balance) {
    return (
      <Card title={title} icon={icon}>
        <div className="text-sm text-gray-400">{tr(language,
          '需要所选期间的饮食记录，以及一次身体检测（基础代谢）或健康档案里的身高、年龄、性别才能推算。',
          'Needs meals in this period plus a body scan (BMR) or height, age and sex in the health profile.')}</div>
      </Card>
    );
  }

  const excludedPartial = balance.rows.filter(r => r.excluded === 'partial').length;
  const excludedToday = balance.rows.some(r => r.excluded === 'today');
  const avg = balance.avgBalance;
  const isDeficit = avg <= 0;

  // 和目标区间比较
  let verdict: { text: string; cls: string } | null = null;
  if (balanceGoal && balance.counted && !balance.provisional) {
    if (avg < balanceGoal.min) verdict = { cls: 'bg-amber-50 border-amber-200 text-amber-800', text: tr(language,
      `缺口比建议大 ${Math.round(balanceGoal.min - avg)} kcal，减得快但容易掉肌肉，蛋白质和重训要跟上。`,
      `Deficit is ${Math.round(balanceGoal.min - avg)} kcal deeper than advised — fast, but risks muscle. Keep protein and lifting up.`) };
    else if (avg > balanceGoal.max) verdict = { cls: avg > 0 || balanceGoal.max > 0 ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-800', text: balanceGoal.max < 0
      ? tr(language,
        avg > 0 ? `平均每天多吃了 ${Math.round(avg)} kcal，离目标缺口还差 ${Math.round(avg - balanceGoal.max)} kcal。` : `缺口还差 ${Math.round(avg - balanceGoal.max)} kcal 才到目标区间。`,
        avg > 0 ? `Averaging a ${Math.round(avg)} kcal surplus — ${Math.round(avg - balanceGoal.max)} kcal short of the target deficit.` : `${Math.round(avg - balanceGoal.max)} kcal short of the target deficit.`)
      : tr(language, `盈余比建议多 ${Math.round(avg - balanceGoal.max)} kcal，多出的多半会变成脂肪。`, `Surplus is ${Math.round(avg - balanceGoal.max)} kcal above advised — the extra likely becomes fat.`) };
    else verdict = { cls: 'bg-emerald-50 border-emerald-200 text-emerald-800', text: tr(language, '在目标区间内，保持这个节奏。', 'Within the target range — keep it up.') };
  }

  // 只看今天时：按今天的消耗估算，还能吃多少才落在目标区间
  const todayRow = balance.provisional && balance.rows.length === 1 && balance.rows[0].excluded === 'today' ? balance.rows[0] : null;
  const budget = todayRow && balanceGoal ? {
    low: Math.round((todayRow.out + balanceGoal.min - todayRow.intake) / (1 - TEF_RATE)),
    high: Math.round((todayRow.out + balanceGoal.max - todayRow.intake) / (1 - TEF_RATE)),
  } : null;

  const excludedNotes = [
    excludedToday && !balance.provisional ? tr(language, '今天还没结束，不计入平均', 'Today is in progress and not counted') : '',
    excludedPartial && !balance.provisional ? tr(language, `${excludedPartial} 天摄入低于基础代谢的 60%，可能漏记，不计入平均`, `${excludedPartial} day(s) below 60% of BMR look incomplete and are not counted`) : '',
  ].filter(Boolean);

  const tick = (d: string) => (weekly ? `${shortDate(d)}${tr(language, '周', 'w')}` : shortDate(d));
  const label = (d: string) => {
    const r = points.find(p => p.date === d);
    const note = r?.excluded === 'today' ? tr(language, '（今天，未结束）', ' (today, in progress)') : r?.excluded === 'partial' ? tr(language, '（可能漏记，不计入）', ' (likely incomplete, excluded)') : '';
    return weekly ? tr(language, `${d} 起一周平均`, `Week of ${d} (avg)`) : `${d}${note}`;
  };

  return (
    <Card title={<>{title} <span className="text-xs font-normal text-gray-400">{tr(language, '（估算）', '(est.)')}</span></>} icon={icon}>
      {/* 结论 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label={tr(language, '平均摄入', 'Avg intake')} value={<>{balance.avgIntake.toLocaleString()}<span className="text-xs text-gray-400 ml-1">kcal</span></>} sub={balance.provisional
          ? (excludedToday && balance.rows.length === 1 ? tr(language, '今天到目前为止', 'Today so far') : tr(language, '记录不完整，仅供参考', 'Incomplete logs — rough only'))
          : tr(language, `${balance.counted} 天计入`, `${balance.counted} days counted`)} />
        <Stat label={tr(language, '平均消耗', 'Avg burn')} value={<>{balance.avgOut.toLocaleString()}<span className="text-xs text-gray-400 ml-1">kcal</span></>} sub={tr(language, '基础代谢 + 活动 + 消化', 'BMR + activity + digestion')} />
        <Stat label={tr(language, isDeficit ? '平均每天缺口' : '平均每天盈余', isDeficit ? 'Avg daily deficit' : 'Avg daily surplus')}
          value={<>{signed(avg)}<span className="text-xs text-gray-400 ml-1">kcal</span></>}
          accent={isDeficit ? 'text-emerald-600' : 'text-red-600'}
          sub={balanceGoal ? tr(language, `目标 ${balanceGoal.min} ~ ${balanceGoal.max}`, `Target ${balanceGoal.min} to ${balanceGoal.max}`) : undefined} />
        <Stat label={tr(language, '期间累计 → 脂肪', 'Period total → fat')}
          value={<>{balance.fatKg > 0 ? '+' : ''}{formatNum(balance.fatKg, 2)}<span className="text-xs text-gray-400 ml-1">kg</span></>}
          accent={balance.fatKg <= 0 ? 'text-emerald-600' : 'text-red-600'}
          sub={balance.provisional ? `${signed(balance.totalBalance)} kcal` : tr(language, `${signed(balance.totalBalance)} kcal · 每周 ${balance.weeklyFatKg > 0 ? '+' : ''}${formatNum(balance.weeklyFatKg, 2)} kg`, `${signed(balance.totalBalance)} kcal · ${balance.weeklyFatKg > 0 ? '+' : ''}${formatNum(balance.weeklyFatKg, 2)} kg/week`)} />
      </div>

      {todayRow && (
        <div className="mt-3 text-sm border rounded-xl px-3 py-2 bg-blue-50 border-blue-200 text-blue-900">
          <b className="mr-1">{tr(language, '今天还没结束。', 'Today is still in progress.')}</b>
          {tr(language, `到目前为止吃了 ${todayRow.intake.toLocaleString()} kcal，今天估计消耗 ${todayRow.out.toLocaleString()} kcal。`, `${todayRow.intake.toLocaleString()} kcal eaten so far; estimated burn today ${todayRow.out.toLocaleString()} kcal.`)}
          {budget && (budget.high > 0
            ? tr(language, ` 想达到目标缺口，今天还可以再吃约 ${Math.max(0, budget.low).toLocaleString()}–${budget.high.toLocaleString()} kcal。`, ` To hit the target deficit you can eat about ${Math.max(0, budget.low).toLocaleString()}–${budget.high.toLocaleString()} kcal more today.`)
            : tr(language, ` 已经比目标多吃了约 ${Math.abs(budget.high).toLocaleString()} kcal，可以多动一点。`, ` Already about ${Math.abs(budget.high).toLocaleString()} kcal over the target — some extra activity would help.`))}
          <span className="text-blue-700/70">{tr(language, ' 之后的运动记录会让消耗再增加。', ' Workouts logged later will add to the burn.')}</span>
        </div>
      )}

      {verdict && <div className={`mt-3 text-sm border rounded-xl px-3 py-2 ${verdict.cls}`}>{balanceGoal && <b className="mr-1">{tr(language, `${balanceGoal.zh}。`, `${balanceGoal.en}.`)}</b>}{verdict.text}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-5">
        {/* 摄入 vs 消耗 */}
        <div>
          <div className="text-sm font-bold text-gray-700 mb-2">{weekly ? tr(language, '每周平均摄入 vs 消耗', 'Weekly avg intake vs burn') : tr(language, '每日摄入 vs 消耗', 'Daily intake vs burn')}</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 5, right: 5, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="date" tickFormatter={tick} tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={label}
                  formatter={(v: number, name: string) => [`${Math.round(v).toLocaleString()} kcal`, name]} />
                {PARTS.map((p, i) => (
                  <Bar key={p.key} isAnimationActive={false} dataKey={p.key} name={tr(language, p.zh, p.en)} stackId="out" fill={p.color} maxBarSize={26}
                    radius={i === PARTS.length - 1 ? [4, 4, 0, 0] : undefined} />
                ))}
                <Line isAnimationActive={false} type="linear" dataKey="intake" name={tr(language, '摄入', 'Intake')} stroke={INTAKE_COLOR} strokeWidth={2.5} dot={{ r: 3, fill: INTAKE_COLOR }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500 mt-1">
            <span className="flex items-center gap-1"><span className="w-3 h-0.5 rounded" style={{ background: INTAKE_COLOR }} />{tr(language, '摄入', 'Intake')}</span>
            {PARTS.map(p => <span key={p.key} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: p.color }} />{tr(language, p.zh, p.en)}</span>)}
          </div>
        </div>

        {/* 缺口 + 累计 */}
        <div>
          <div className="text-sm font-bold text-gray-700 mb-2">{weekly ? tr(language, '每周平均缺口 / 盈余', 'Weekly avg balance') : tr(language, '每日缺口 / 盈余', 'Daily balance')}</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ top: 5, right: -8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="date" tickFormatter={tick} tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis yAxisId="kcal" tick={{ fontSize: 10 }} domain={[-kcalMax, kcalMax]} ticks={[-kcalMax, -kcalMax / 2, 0, kcalMax / 2, kcalMax]} />
                <YAxis yAxisId="kg" orientation="right" tick={{ fontSize: 10 }} domain={[-kgMax, kgMax]} ticks={[-kgMax, -kgMax / 2, 0, kgMax / 2, kgMax]} tickFormatter={(v: number) => `${round(v, 2)}kg`} />
                {balanceGoal && <ReferenceArea yAxisId="kcal" y1={balanceGoal.min} y2={balanceGoal.max} {...AREA_STYLE} />}
                <ReferenceLine yAxisId="kcal" y={0} stroke="#9ca3af" />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={label}
                  formatter={(v: number, name: string, item: any) => item.dataKey === 'cumFatKg'
                    ? [`${v > 0 ? '+' : ''}${formatNum(v, 2)} kg`, name]
                    : [`${signed(v)} kcal`, name]} />
                <Bar yAxisId="kcal" isAnimationActive={false} dataKey="balance" name={tr(language, '缺口(−) / 盈余(+)', 'Deficit(−) / surplus(+)')} maxBarSize={26} radius={[3, 3, 3, 3]}>
                  {points.map(p => <Cell key={p.date} fill={p.excluded ? '#d1d5db' : p.balance <= 0 ? '#10b981' : '#ef4444'} />)}
                </Bar>
                <Line yAxisId="kg" isAnimationActive={false} type="linear" dataKey="cumFatKg" name={tr(language, '累计 ≈ 脂肪', 'Cumulative ≈ fat')} stroke="#6366f1" strokeWidth={2} dot={false} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500 mt-1">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />{tr(language, '缺口', 'Deficit')}</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-red-500" />{tr(language, '盈余', 'Surplus')}</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-gray-300" />{tr(language, '不计入', 'Excluded')}</span>
            <span className="flex items-center gap-1"><span className="w-3 h-0.5 rounded bg-indigo-500" />{tr(language, '累计折合脂肪（右轴）', 'Cumulative as fat (right axis)')}</span>
            {balanceGoal && <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/20" />{tr(language, '目标区间', 'Target band')}</span>}
          </div>
        </div>
      </div>

      {/* 用身体检测校对 */}
      {measured && (
        <div className="mt-5 text-sm bg-blue-50/60 border border-blue-100 rounded-xl p-3 text-gray-700 leading-relaxed">
          <div className="flex items-center gap-1.5 font-bold text-gray-800 mb-1"><Scale size={15} className="text-blue-600" />{tr(language, '用身体检测校对', 'Check against body scans')}</div>
          {tr(language, `${measured.from} → ${measured.to}（${measured.days} 天）体重 `, `${measured.from} → ${measured.to} (${measured.days} days): weight `)}
          <b>{measured.dWeight > 0 ? '+' : ''}{formatNum(measured.dWeight, 1)} kg</b>
          {measured.dFat !== undefined && <>{tr(language, '，脂肪 ', ', fat ')}<b>{measured.dFat > 0 ? '+' : ''}{formatNum(measured.dFat, 1)} kg</b></>}
          {tr(language, '，相当于平均每天 ', ' — about ')}
          <b className={measured.perDay <= 0 ? 'text-emerald-600' : 'text-red-600'}>{signed(measured.perDay)} kcal</b>
          {tr(language, measured.perDay <= 0 ? ' 的缺口。' : ' 的盈余。', measured.perDay <= 0 ? ' kcal/day deficit.' : ' kcal/day surplus.')}
          <div className="text-xs text-gray-500 mt-1">
            {measured.impliedOut !== undefined
              ? tr(language,
                `按这段时间的饮食记录反推，你真实的每日消耗约 ${measured.impliedOut.toLocaleString()} kcal（估算是 ${measured.estOut?.toLocaleString()}）。两者差很多时，多半是饮食少记了或份量估小了。`,
                `From your logged intake, your real daily burn is about ${measured.impliedOut.toLocaleString()} kcal (model: ${measured.estOut?.toLocaleString()}). A big gap usually means meals were missed or under-estimated.`)
              : tr(language,
                `两次检测之间只有 ${measured.loggedDays}/${measured.days} 天有完整饮食记录，记满七成以上就能反推你真实的每日消耗。`,
                `Only ${measured.loggedDays}/${measured.days} days between scans have full meal logs — log 70%+ to back out your real daily burn.`)}
            {tr(language, ' 体脂仪每次有 ±1 kg 左右的误差，看长期方向。', ' BIA scans vary by about ±1 kg — read the long-term direction.')}
          </div>
        </div>
      )}

      <div className="text-[11px] text-gray-400 mt-3 space-y-0.5">
        {excludedNotes.length > 0 && <div>{excludedNotes.join(tr(language, '；', '; '))}（{tr(language, '灰色', 'grey')}）</div>}
        <div>{tr(language,
          `消耗 = 基础代谢（${balance.bmrSource === 'scan' ? '身体检测报告' : balance.bmrSource === 'lean_mass' ? '按瘦体重推算' : '按身高体重年龄推算'}）+ 日常活动 + 运动 + 食物消化（摄入的 10%）。${balance.watchDays ? `${balance.watchDays} 天用了 Apple Watch 全天活动卡路里；` : ''}没有全天活动数据的日子，日常活动按基础代谢的 10% 估算，运动用每次运动记录的卡路里。饮食热量是估算的，看方向即可。`,
          `Burn = BMR (${balance.bmrSource === 'scan' ? 'from scan' : balance.bmrSource === 'lean_mass' ? 'from lean mass' : 'from height/weight/age'}) + daily activity + exercise + digestion (10% of intake). ${balance.watchDays ? `${balance.watchDays} day(s) use Apple Watch all-day active energy; ` : ''}other days estimate daily activity as 10% of BMR plus logged workouts. Intake is estimated — read the direction.`)}
        </div>
        {!balance.watchDays && <div>{tr(language, '想更准：每天把 Apple Watch 的「活动卡路里」（Move）发给 AI，用 log_daily_metrics 记录。', 'For accuracy, send the AI your daily Apple Watch Move calories (log_daily_metrics).')}</div>}
      </div>
    </Card>
  );
};

export default EnergyBalanceCard;
