import { addDays, dateInTz, weekday, zonedTime } from "./date";

export type RouteTiming = { startTime: string; endTime: string; intervalMinutes: number; days?: number[] };
export type Slot = { start: Date; end: Date };

// all rounds of a route whose window STARTS on `date` (overnight windows end the next day)
export const routeSlots = (date: string, r: RouteTiming): Slot[] => {
  if (r.days?.length && !r.days.includes(weekday(date))) return [];
  const start = zonedTime(date, r.startTime);
  let end = zonedTime(date, r.endTime);
  if (end <= start) end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  const step = r.intervalMinutes * 60 * 1000;
  const slots: Slot[] = [];
  for (let t = start.getTime(); t < end.getTime(); t += step) {
    slots.push({ start: new Date(t), end: new Date(Math.min(t + step, end.getTime())) });
  }
  return slots;
};

// rounds from windows that started yesterday or today (covers overnight patrols)
export const recentSlots = (now: Date, r: RouteTiming) => {
  const today = dateInTz(now);
  return [addDays(today, -1), today].flatMap((d) => routeSlots(d, r));
};

// the round happening right now, or null; plus the next one
export const currentAndNextSlot = (now: Date, r: RouteTiming) => {
  const today = dateInTz(now);
  const all = [addDays(today, -1), today, addDays(today, 1)].flatMap((d) => routeSlots(d, r));
  return {
    current: all.find((s) => s.start <= now && now < s.end) ?? null,
    next: all.find((s) => s.start > now) ?? null,
  };
};
