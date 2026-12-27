// Calendar-day arithmetic on YYYY-MM-DD strings (no time zones involved).
const toUtc = (d: string): number => Date.parse(`${d}T00:00:00Z`);
export const daysBetween = (from: string, to: string): number => Math.round((toUtc(to) - toUtc(from)) / 86400_000);
