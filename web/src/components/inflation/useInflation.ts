import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppContext } from '../../AppContext';
import { firebaseService } from '../../services/firebaseService';
import { fetchCpi, fetchFxHistory, checkCpiWithClaude, groupFoodItems } from '../../services/geminiService';
import { Currency, TransactionType } from '../../types';
import type { CpiData, FxHistory, InflationCheck, InflationItemMap } from '../../types';
import { personalInflation, investmentReturn, yoy, monthOf } from '../../utils/inflation';
import { sgToday } from '../../utils/investPlan';

const LAST_AUTO_KEY = 'lastInflationCheck';
const MATCH_TOLERANCE = 0.15;        // percentage points between Claude's figure and ours
const MAX_REMARKS_PER_RUN = 300;

/**
 * Data for the inflation card: official CPI, FX history, Claude's food-item grouping and last check,
 * plus the two results. Claude runs once a month on its own (like the dividend check) or on demand.
 */
export function useInflation() {
  const { user, transactions, stockTransactions, stockPositions, convertAmount, hasClaude } = useAppContext();
  const uid = user?.uid ?? null;
  const [cpi, setCpi] = useState<CpiData | null>(null);
  const [fx, setFx] = useState<FxHistory | null>(null);
  const [itemMap, setItemMap] = useState<InflationItemMap | null>(null);
  const [check, setCheck] = useState<InflationCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const autoTried = useRef(false);
  const today = sgToday();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      fetchCpi(),
      firebaseService.getMarketData<InflationItemMap>(uid, 'inflationItems'),
      firebaseService.getMarketData<InflationCheck>(uid, 'inflationCheck'),
    ]).then(([c, items, last]) => {
      if (!alive) return;
      setCpi(c);
      setItemMap(items);
      setCheck(last);
    }).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [uid]);

  const firstTrade = useMemo(() => stockTransactions.reduce<string | null>((min, t) => (!min || t.date < min ? t.date : min), null), [stockTransactions]);
  useEffect(() => {
    if (!firstTrade) return;
    let alive = true;
    fetchFxHistory(firstTrade).then(r => { if (alive) setFx(r); });
    return () => { alive = false; };
  }, [firstTrade]);

  const toSgd = useCallback((amount: number, c: Currency) => convertAmount(amount, c, Currency.SGD), [convertAmount]);

  const inflation = useMemo(
    () => (cpi ? personalInflation({ transactions, cpi, itemMap, toDisplay: toSgd, today }) : null),
    [transactions, cpi, itemMap, toSgd, today],
  );
  const investment = useMemo(
    () => investmentReturn({ stockTransactions, positions: stockPositions, fx, nowToSgd: c => toSgd(1, c), today }),
    [stockTransactions, stockPositions, fx, toSgd, today],
  );

  /** Ask Claude to read the official figures and group new food remarks; saves both */
  const runCheck = useCallback(async () => {
    if (!uid || !hasClaude || checking) return;
    setChecking(true);
    localStorage.setItem(LAST_AUTO_KEY, new Date().toISOString());
    try {
      const known = itemMap?.items ?? {};
      const since = monthOf(today).replace(/^(\d{4})/, y => String(Number(y) - 2));
      const fresh = [...new Set(transactions
        .filter(t => t.type === TransactionType.EXPENSE && /^(food|餐饮)$/i.test(t.category.trim()) && t.date >= since)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(t => (t.remark || '').trim())
        .filter(r => r && !known[r]))].slice(0, MAX_REMARKS_PER_RUN);

      const [official, grouped] = await Promise.all([checkCpiWithClaude(), fresh.length ? groupFoodItems(fresh) : Promise.resolve([])]);

      if (grouped && grouped.length) {
        const next: InflationItemMap = { items: { ...known }, updatedAt: new Date().toISOString() };
        for (const g of grouped) next.items[g.remark] = { item: g.item, comparable: g.comparable };
        setItemMap(next);
        await firebaseService.saveMarketData(uid, 'inflationItems', next);
      }

      const compare = (side: { month: string; yoy: number; url: string } | null, ours: ReturnType<typeof yoy>) => {
        if (!side) return undefined;
        const at = ours && ours.month === side.month ? ours.rate * 100 : null;
        return { month: side.month, claude: side.yoy, ours: at, url: side.url };
      };
      const sg = compare(official?.sg ?? null, yoy(cpi?.sg?.['1'], official?.sg?.month));
      const my = compare(official?.my ?? null, yoy(cpi?.my?.overall, official?.my?.month));
      const sides = [sg, my].filter(Boolean) as NonNullable<typeof sg>[];
      const status: InflationCheck['status'] = !official || sides.length === 0 ? 'unavailable'
        : sides.every(s => s.ours === null || Math.abs(s.ours - s.claude) <= MATCH_TOLERANCE) ? 'ok' : 'mismatch';
      const next: InflationCheck = { at: new Date().toISOString(), status, sg, my };
      setCheck(next);
      await firebaseService.saveMarketData(uid, 'inflationCheck', next);
    } finally {
      setChecking(false);
    }
  }, [uid, hasClaude, checking, itemMap, transactions, cpi, today]);

  // Once a month on its own, after the data has loaded (a failed run is not retried the same day)
  useEffect(() => {
    // A bundled CPI copy means the server is unreachable, so Claude would be too
    if (loading || !uid || !cpi || cpi.snapshot || autoTried.current) return;
    autoTried.current = true;
    const lastTry = localStorage.getItem(LAST_AUTO_KEY);
    const thisMonth = monthOf(today);
    const doneThisMonth = check && check.status !== 'unavailable' && monthOf(check.at) === thisMonth;
    const triedToday = lastTry && lastTry.slice(0, 10) === new Date().toISOString().slice(0, 10);
    if (!doneThisMonth && !triedToday) runCheck();
  }, [loading, uid, cpi, check, today, runCheck]);

  return { cpi, fx, itemMap, check, loading, checking, inflation, investment, runCheck };
}
