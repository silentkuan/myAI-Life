import { calculateAnchoredTaskDate, findNearestWeekday } from './taskSchedule';

function assertEqual(actual: string, expected: string, name: string) {
  if (actual !== expected) {
    throw new Error(`${name}: expected ${expected}, received ${actual}`);
  }
}

assertEqual(
  calculateAnchoredTaskDate({ startDate: '2026-06-01', intervalType: 'biweekly', selectedDayOfWeek: 1 }),
  '2026-06-15',
  'biweekly keeps selected Monday when theoretical date is Monday',
);

assertEqual(
  calculateAnchoredTaskDate({ startDate: '2026-06-01', intervalType: 'monthly', selectedDayOfWeek: 1 }),
  '2026-06-29',
  'monthly snaps to nearest selected Monday before theoretical Wednesday',
);

assertEqual(
  calculateAnchoredTaskDate({ startDate: '2026-06-01', intervalType: 'interval', intervalDays: 10, selectedDayOfWeek: 1 }),
  '2026-06-15',
  'custom day interval tie-style Thursday to Monday case snaps forward',
);

assertEqual(
  findNearestWeekday('2026-06-11', 1),
  '2026-06-15',
  'tie between previous and next Monday chooses future Monday',
);
