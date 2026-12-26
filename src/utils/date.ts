// All "which day is it?" questions are answered in the business timezone, not UTC.
// Before: new Date().toISOString() gave the UTC date → in India, a check-in at 1:00 AM
// was saved as the PREVIOUS day (UTC is 5h30m behind).
export const TIMEZONE = process.env.APP_TIMEZONE || "Asia/Kolkata";

// "YYYY-MM-DD" for a moment in time, in TIMEZONE ("en-CA" formats dates as YYYY-MM-DD)
export const dateInTz = (d: Date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

// today's date "YYYY-MM-DD" in TIMEZONE
export const todayStr = () => dateInTz(new Date());

// "2026-01-30" + 3 → "2026-02-02" (pure calendar math, no timezone involved)
export const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

// true only for a real calendar date written as "YYYY-MM-DD" (rejects "2026-02-30", "26-1-5", etc.)
export const isDateStr = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

// "HH:mm" 24-hour time, e.g. "09:00", "18:30"
export const isTimeStr = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

// "YYYY-MM", e.g. "2026-12"
export const isMonthStr = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

// day of week for "YYYY-MM-DD": 0 = Sunday … 6 = Saturday
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

// first/last day and number of days of a month "YYYY-MM"
export const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate(); // day 0 of next month = last day of this month
  return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, "0")}`, days };
};

// how far TIMEZONE is ahead of UTC at a given moment (ms) — e.g. India = +5h30m
const tzOffsetMs = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TIMEZONE, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(d).map((x) => [x.type, x.value])
  );
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
};

// the real moment of "2026-12-26" + "09:00" in TIMEZONE  (09:00 IST = 03:30 UTC)
export const zonedTime = (date: string, time: string) => {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  return new Date(guess - tzOffsetMs(new Date(guess)));
};
