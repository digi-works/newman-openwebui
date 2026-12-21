/**
 * A moment as the campus clock shows it. Pages are rendered on the server (UTC) and again in the browser (the viewer's zone and locale), so a
 * time formatted without a fixed zone and locale comes out different and React throws a hydration error (QA DEF-51). The home page already
 * shows campus time, so every timestamp does.
 */
export const CAMPUS_TZ = "America/Chicago";

const DEFAULT: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" };

export function campusTime(iso: string | number | Date, opts: Intl.DateTimeFormatOptions = DEFAULT): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("en-US", { ...opts, timeZone: CAMPUS_TZ });
}

/** Today's date on the campus clock, as YYYY-MM-DD. */
export const campusDate = (at: Date = new Date()) => at.toLocaleDateString("en-CA", { timeZone: CAMPUS_TZ });

const DAY_MS = 86_400_000;
/** A YYYY-MM-DD date moved by n days (calendar arithmetic, no time zone involved). */
export const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** "Thursday" for 2026-12-17. */
export const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
/** "Thursday, December 17, 2026 (2026-12-17)". */
export const dayLabel = (ymd: string) =>
  `${new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })} (${ymd})`;

/**
 * The date ranges people mean by "this week", "next week" and so on, worked out here so the model never computes a week boundary or a weekday
 * itself (QA RT-03, RT-04, RT-09). Weeks run Monday to Sunday; "this week" is today to Sunday, since what has passed is of no use.
 */
export function campusWeeks(at: Date = new Date()) {
  const today = campusDate(at);
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 Sunday .. 6 Saturday
  const sunday = addDays(today, (7 - dow) % 7);
  return {
    today,
    thisWeek: { from: today, to: sunday },
    thisWeekend: { from: dow === 0 ? today : addDays(sunday, -1), to: sunday },
    nextWeek: { from: addDays(sunday, 1), to: addDays(sunday, 7) },
    weekAfterNext: { from: addDays(sunday, 8), to: addDays(sunday, 14) },
    next7Days: Array.from({ length: 7 }, (_, i) => addDays(today, i)),
  };
}
