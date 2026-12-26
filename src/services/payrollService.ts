import Payroll from "../models/Payroll";
import { buildAttendanceReport } from "./attendanceReport";
import { monthRange } from "../utils/date";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Salary rule (v1):
//   per day  = monthly salary ÷ calendar days in the month
//   payable  = present + paid leave + weekly off   (absent and unpaid leave are not paid;
//              days before joining aren't counted, so a mid-month joiner is paid pro-rata)
//   amount   = per day × payable,  net = amount + admin adjustment
export const calculatePay = (monthlySalary: number, totalDaysInMonth: number, t: {
  present: number; paidLeave: number; weeklyOff: number;
}) => {
  const payableDays = Math.min(totalDaysInMonth, t.present + t.paidLeave + t.weeklyOff);
  const perDayAmount = round2(monthlySalary / totalDaysInMonth);
  const calculatedAmount = round2((monthlySalary / totalDaysInMonth) * payableDays);
  return { payableDays, perDayAmount, calculatedAmount };
};

// Creates / refreshes DRAFT payroll for every employee with a salary, for a finished month "YYYY-MM".
// FINALIZED / PAID rows are never touched.
export const generatePayroll = async (companyId: string, month: string) => {
  const range = monthRange(month);
  const [year, m] = month.split("-").map(Number) as [number, number];

  const [rows, existing] = await Promise.all([
    buildAttendanceReport(companyId, range.from, range.to),
    Payroll.find({ companyId, month: m, year }).select("userId status adjustmentAmount adjustmentReason").lean(),
  ]);
  const existingByUser = new Map(existing.map((p) => [String(p.userId), p]));

  const generated: string[] = [];
  const skipped: { name: string; reason: string }[] = [];

  for (const { employee: e, days, totals } of rows) {
    if (!e.monthlySalary) { skipped.push({ name: e.name, reason: "No monthly salary set" }); continue; }
    if (!days.length) { skipped.push({ name: e.name, reason: "Joined after this month" }); continue; }
    const old = existingByUser.get(String(e._id));
    if (old && old.status !== "DRAFT") { skipped.push({ name: e.name, reason: `Already ${old.status}` }); continue; }

    const pay = calculatePay(e.monthlySalary, range.days, totals);
    const adjustmentAmount = old?.adjustmentAmount ?? 0; // keep the admin's adjustment on regenerate
    await Payroll.updateOne(
      { companyId, userId: e._id, month: m, year },
      {
        $set: {
          employeeName: e.name,
          totalDaysInMonth: range.days,
          workingDays: totals.workingDays,
          presentDays: totals.present,
          lateDays: totals.late,
          paidLeaveDays: totals.paidLeave,
          unpaidLeaveDays: totals.unpaidLeave,
          absentDays: totals.absent,
          weeklyOffDays: totals.weeklyOff,
          monthlySalary: e.monthlySalary,
          ...pay,
          adjustmentAmount,
          netAmount: round2(pay.calculatedAmount + adjustmentAmount),
          status: "DRAFT",
        },
      },
      { upsert: true }
    );
    generated.push(e.name);
  }
  return { generated, skipped };
};
