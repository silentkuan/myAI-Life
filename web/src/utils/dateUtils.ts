import { Language } from '../types';
import { TRANSLATIONS } from '../constants';

/**
 * Append the localized weekday abbreviation to a YYYY-MM-DD date string.
 * e.g. "2026-03-12" → "2026-03-12 (Thu)" (EN) or "2026-03-12 (周四)" (ZH)
 */
export const formatDateWithWeekday = (dateStr: string, language: Language): string => {
  const weekdays = TRANSLATIONS[language].weekdays as string[];
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return dateStr;
  return `${dateStr} (${weekdays[d.getDay()]})`;
};
