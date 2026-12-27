export type AnchoredIntervalType = 'biweekly' | 'monthly' | 'interval';

function parseLocalDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) throw new Error(`Invalid date: ${dateStr}`);
  return new Date(year, month - 1, day);
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  const originalDay = next.getDate();
  next.setMonth(next.getMonth() + months);

  // If the original day does not exist in the target month, JS rolls into the
  // following month. Clamp to the last day of the intended target month.
  if (next.getDate() !== originalDay) {
    next.setDate(0);
  }

  return next;
}

function normalizeDayOfWeek(dayOfWeek: number): number {
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    throw new Error(`dayOfWeek must be an integer from 0 (Sunday) to 6 (Saturday): ${dayOfWeek}`);
  }
  return dayOfWeek;
}

/**
 * Finds the closest selected weekday around a theoretical date.
 * If the previous and next selected weekdays are equally close, the future date wins.
 */
export function findNearestWeekday(dateStr: string, targetDayOfWeek: number): string {
  const target = normalizeDayOfWeek(targetDayOfWeek);
  const date = parseLocalDate(dateStr);
  const current = date.getDay();

  const daysForward = (target - current + 7) % 7;
  const daysBackward = (current - target + 7) % 7;

  // Product rule: when the selected weekday is effectively the same distance
  // on both sides of the theoretical date, choose the future occurrence. This
  // matches the requested Thursday -> Monday example: previous Monday is 3 days
  // back, and next Monday is treated as 3 intervening days away, so Monday after
  // the theoretical date wins.
  const effectiveForwardDistance = daysForward === 0 ? 0 : daysForward - 1;

  if (effectiveForwardDistance <= daysBackward) {
    return formatLocalDate(addDays(date, daysForward));
  }

  return formatLocalDate(addDays(date, -daysBackward));
}

/**
 * Core scheduler for anchored recurring tasks:
 * 1. Calculate a theoretical date from start date + interval.
 * 2. Snap that date to the nearest selected weekday.
 * 3. On exact ties, snap forward to keep the task delayed rather than early.
 */
export function calculateAnchoredTaskDate({
  startDate,
  intervalType,
  selectedDayOfWeek,
  intervalDays = 1,
}: {
  startDate: string;
  intervalType: AnchoredIntervalType;
  selectedDayOfWeek: number;
  intervalDays?: number;
}): string {
  const start = parseLocalDate(startDate);
  let theoretical: Date;

  switch (intervalType) {
    case 'biweekly':
      theoretical = addDays(start, 14);
      break;
    case 'monthly':
      theoretical = addMonths(start, 1);
      break;
    case 'interval': {
      if (!Number.isFinite(intervalDays) || intervalDays < 1) {
        throw new Error(`intervalDays must be at least 1: ${intervalDays}`);
      }
      theoretical = addDays(start, Math.floor(intervalDays));
      break;
    }
    default:
      throw new Error(`Unsupported interval type: ${intervalType}`);
  }

  return findNearestWeekday(formatLocalDate(theoretical), selectedDayOfWeek);
}
