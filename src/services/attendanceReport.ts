import { Types } from "mongoose";
import User from "../models/User";
import Attendance from "../models/Attendance";
import LeaveRequest from "../models/LeaveRequest";
import LeaveDay from "../models/LeaveDay";
import LeavePolicy from "../models/LeavePolicy";
import { addDays, dateInTz, todayStr } from "../utils/date";
import { isWorkingDay } from "../utils/shift";
import { MAX_GPS_ACCURACY } from "../utils/geofence";

// one employee, one day
export type DayStatus =
  | "checked_in" // came, not checked out yet
  | "checked_out" // came and left
  | "on_leave" // approved leave (full day, or half day with no attendance)
  | "weekly_off" // not a working day of their shift (default Mon–Sat)
  | "not_checked_in" // today, hasn't come yet (not "absent" until the day is over)
  | "absent"; // past working day, no attendance, no leave

export type DayRow = {
  date: string;
  status: DayStatus;
  record?: any; // the attendance record, when they came
  leave?: { days: number; paid: boolean }; // days = 1 or 0.5
};

export type Totals = {
  workingDays: number; // working days counted in the range (up to today)
  present: number;
  late: number;
  earlyLeave: number;
  absent: number; // half-day leave without attendance counts 0.5 absent
  paidLeave: number;
  unpaidLeave: number;
  weeklyOff: number;
  totalHours: number;
  overtimeMinutes: number;
};

// warning signs on a check-in, for the admin to review
// (when geofence is ON these are blocked; when OFF they're allowed but still shown)
export const checkInFlags = (loc: any): string[] => {
  const flags: string[] = [];
  if (loc?.isMock) flags.push("mock_location");
  if (typeof loc?.accuracy === "number" && loc.accuracy > MAX_GPS_ACCURACY) flags.push("weak_gps");
  return flags;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

// Works out every employee's status for every day from `from` to `to` ("YYYY-MM-DD").
// Days after today and days before the employee joined are left out.
export const buildAttendanceReport = async (
  companyId: string,
  from: string,
  to: string,
  opts: { userId?: string } = {}
) => {
  const today = todayStr();
  const userFilter: Record<string, unknown> = { companyId, role: "user" };
  if (opts.userId) userFilter._id = opts.userId;

  const employees = await User.find(userFilter)
    .select("name phone designation department joinDate createdAt siteIds shiftId monthlySalary")
    .populate("shiftId", "name workingDays")
    .sort({ name: 1 })
    .lean();
  const userIds = employees.map((e) => e._id);

  // all reads for the range at once
  const [records, leaveRequests] = await Promise.all([
    Attendance.find({ companyId, userId: { $in: userIds }, date: { $gte: from, $lte: to } }).lean(),
    LeaveRequest.find({
      companyId, userId: { $in: userIds }, status: "APPROVED", startDate: { $lte: to }, endDate: { $gte: from },
    }).select("userId leaveTypeId").lean(),
  ]);
  const [leaveDays, policies] = await Promise.all([
    LeaveDay.find({ leaveRequestId: { $in: leaveRequests.map((l) => l._id) }, date: { $gte: from, $lte: to } }).lean(),
    LeavePolicy.find({ _id: { $in: leaveRequests.map((l) => l.leaveTypeId) } }).select("isPaid").lean(),
  ]);

  // lookups: "userId|date" → record / leave
  const recordAt = new Map(records.map((r) => [`${r.userId}|${r.date}`, r]));
  const paidPolicy = new Map(policies.map((p) => [String(p._id), p.isPaid !== false]));
  const requestById = new Map(leaveRequests.map((l) => [String(l._id), l]));
  const leaveAt = new Map<string, { days: number; paid: boolean }>();
  for (const d of leaveDays) {
    const lr = requestById.get(String(d.leaveRequestId));
    if (!lr) continue;
    leaveAt.set(`${lr.userId}|${d.date}`, { days: d.days, paid: paidPolicy.get(String(lr.leaveTypeId)) ?? true });
  }

  return employees.map((e) => {
    const joined = dateInTz((e.joinDate ?? e.createdAt) as Date);
    const start = joined > from ? joined : from;
    const end = to < today ? to : today;
    const workingDays = (e.shiftId as any)?.workingDays as number[] | undefined;

    const days: DayRow[] = [];
    const totals: Totals = {
      workingDays: 0, present: 0, late: 0, earlyLeave: 0, absent: 0,
      paidLeave: 0, unpaidLeave: 0, weeklyOff: 0, totalHours: 0, overtimeMinutes: 0,
    };

    for (let date = start; date <= end; date = addDays(date, 1)) {
      const key = `${e._id}|${date}`;
      const record = recordAt.get(key);
      const leave = leaveAt.get(key);
      const working = isWorkingDay(date, workingDays);
      if (working) totals.workingDays++;

      if (record) {
        // came to work (counts even on a weekly off or leave day)
        days.push({ date, status: record.checkOutTime ? "checked_out" : "checked_in", record });
        totals.present++;
        if (record.isLate) totals.late++;
        if (record.isEarlyLeave) totals.earlyLeave++;
        totals.totalHours += record.totalHours ?? 0;
        totals.overtimeMinutes += record.overtimeMinutes ?? 0;
      } else if (leave) {
        days.push({ date, status: "on_leave", leave });
        if (leave.paid) totals.paidLeave += leave.days;
        else totals.unpaidLeave += leave.days;
        if (leave.days < 1 && working && date < today) totals.absent += 1 - leave.days; // other half missing
      } else if (!working) {
        days.push({ date, status: "weekly_off" });
        totals.weeklyOff++;
      } else if (date === today) {
        days.push({ date, status: "not_checked_in" });
      } else {
        days.push({ date, status: "absent" });
        totals.absent++;
      }
    }
    totals.totalHours = round2(totals.totalHours);
    return { employee: e, days, totals };
  });
};

export const isObjectId = (v: unknown) => typeof v === "string" && Types.ObjectId.isValid(v);
