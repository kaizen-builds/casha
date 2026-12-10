/** Small time-zone helpers. Africa/Lagos has no daylight saving, but we use Intl so TIMEZONE can change. */

function parts(date: Date, timeZone: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) out[p.type] = p.value;
  if (out.hour === '24') out.hour = '00';
  return out;
}

/** Offset of the zone from UTC at that instant, in minutes. */
export function zoneOffsetMinutes(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** YYYY-MM-DD of the instant in the zone. */
export function localDate(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

export function localHour(date: Date, timeZone: string): number {
  return +parts(date, timeZone).hour;
}

/** "2:14pm" in the zone. */
export function localTime(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  let h = +p.hour;
  const suffix = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${p.minute}${suffix}`;
}

/** UTC instant of local midnight at the start of the given local date. */
export function startOfLocalDay(dateStr: string, timeZone: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  const offset = zoneOffsetMinutes(guess, timeZone);
  return new Date(guess.getTime() - offset * 60000);
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** Day of week for a YYYY-MM-DD date: 0 = Sunday. */
export function weekday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export type Period = 'today' | 'week' | 'month';

/** Local date range [from, to) for a report period. Weeks start on Monday. */
export function periodRange(period: Period, now: Date, timeZone: string): { from: Date; to: Date; fromDate: string; days: string[] } {
  const today = localDate(now, timeZone);
  let fromDate = today;
  if (period === 'week') fromDate = addDays(today, -((weekday(today) + 6) % 7));
  if (period === 'month') fromDate = today.slice(0, 8) + '01';
  const days: string[] = [];
  for (let d = fromDate; d <= today; d = addDays(d, 1)) days.push(d);
  return { from: startOfLocalDay(fromDate, timeZone), to: startOfLocalDay(addDays(today, 1), timeZone), fromDate, days };
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Resolves due-date words to YYYY-MM-DD: "today", "tomorrow"/"tmrw"/"tomorrow", "next week",
 * weekday names ("Friday" = the next Friday after today), or an ISO date.
 */
export function resolveDueDate(text: string | undefined | null, now: Date, timeZone: string): string | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  const today = localDate(now, timeZone);
  const iso = t.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  if (/\btoday\b|\btoday\b|\bnow now\b/.test(t)) return today;
  if (/\b(tomorrow|tmrw|tmr|tomoro|tomorow|tumoro)\b/.test(t)) return addDays(today, 1);
  if (/\bnext week\b/.test(t)) return addDays(today, 7);
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}\\b|\\b${WEEKDAYS[i].slice(0, 3)}\\b`).test(t)) {
      const diff = (i - weekday(today) + 7) % 7 || 7;
      return addDays(today, diff);
    }
  }
  return undefined;
}

export function prettyDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
