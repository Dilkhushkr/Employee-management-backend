import { zonedTime, weekday } from "./date";

// working days when an employee has no shift: Mon–Sat
export const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5, 6];

export type ShiftInfo = { name: string; startTime: string; endTime: string; graceMinutes: number; workingDays?: number[] };

export const isOvernight = (s: { startTime: string; endTime: string }) => s.endTime <= s.startTime;

// real start/end moments of a shift that starts on `date` (night shift ends next day)
export const shiftWindow = (date: string, s: ShiftInfo) => {
  const start = zonedTime(date, s.startTime);
  let end = zonedTime(date, s.endTime);
  if (end <= start) end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
};

export const isWorkingDay = (date: string, workingDays?: number[] | null) =>
  (workingDays?.length ? workingDays : DEFAULT_WORKING_DAYS).includes(weekday(date));

const minutes = (ms: number) => Math.max(0, Math.floor(ms / 60000));

// check-in vs shift start → late?
export const lateInfo = (date: string, s: ShiftInfo, checkIn: Date) => {
  const lateMinutes = minutes(checkIn.getTime() - shiftWindow(date, s).start.getTime());
  return { lateMinutes, isLate: lateMinutes > s.graceMinutes };
};

// check-out vs shift end → left early? overtime?
export const checkOutInfo = (date: string, s: ShiftInfo, checkOut: Date) => {
  const { end } = shiftWindow(date, s);
  const earlyLeaveMinutes = minutes(end.getTime() - checkOut.getTime());
  return {
    earlyLeaveMinutes,
    isEarlyLeave: earlyLeaveMinutes > s.graceMinutes,
    overtimeMinutes: minutes(checkOut.getTime() - end.getTime()),
  };
};
