import { Response } from "express";
import { isValidObjectId } from "mongoose";
import Payroll from "../models/Payroll";
import { AuthRequest } from "../middleware/auth";
import { generatePayroll } from "../services/payrollService";
import { isMonthStr, monthRange, todayStr } from "../utils/date";
import { toCsv } from "../utils/csv";

const round2 = (n: number) => Math.round(n * 100) / 100;

// "2026-11" → { month: 11, year: 2026 } or an error message
const readMonth = (value: unknown, mustBeFinished: boolean) => {
  if (!isMonthStr(value)) return "month must be like 2026-11";
  if (mustBeFinished && monthRange(value).to >= todayStr()) {
    return "Payroll can only be generated for a month that has ended";
  }
  const [year, month] = value.split("-").map(Number) as [number, number];
  return { year, month };
};

// payroll row of the admin's company, or null
const findMine = (req: AuthRequest) =>
  isValidObjectId(req.params.id) ? Payroll.findOne({ _id: req.params.id, companyId: req.user!.companyId }) : null;

// POST /api/admin/payroll/generate   body: { month: "2026-11" }
export const generate = async (req: AuthRequest, res: Response) => {
  const m = readMonth(req.body?.month, true);
  if (typeof m === "string") return res.status(400).json({ message: m });

  const result = await generatePayroll(req.user!.companyId as string, req.body.month);
  res.json({ month: req.body.month, ...result });
};

// GET /api/admin/payroll?month=2026-11&format=csv
export const list = async (req: AuthRequest, res: Response) => {
  const m = readMonth(req.query.month, false);
  if (typeof m === "string") return res.status(400).json({ message: m });
  const format = req.query.format;
  if (format !== undefined && format !== "csv" && format !== "json") return res.status(400).json({ message: "format must be csv or json" });

  const rows = await Payroll.find({ companyId: req.user!.companyId, ...m }).sort({ employeeName: 1 }).lean();

  if (format === "csv") {
    const headers = ["Employee", "Month", "Days in month", "Working days", "Present", "Late", "Paid leave", "Unpaid leave",
      "Absent", "Weekly off", "Payable days", "Monthly salary", "Per day", "Calculated", "Adjustment", "Adjustment reason",
      "Net pay", "Status", "Payment reference"];
    const csv = toCsv(headers, rows.map((p) => [p.employeeName, req.query.month, p.totalDaysInMonth, p.workingDays,
      p.presentDays, p.lateDays, p.paidLeaveDays, p.unpaidLeaveDays, p.absentDays, p.weeklyOffDays, p.payableDays,
      p.monthlySalary, p.perDayAmount, p.calculatedAmount, p.adjustmentAmount, p.adjustmentReason, p.netAmount,
      p.status, p.paymentReference]));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="payroll-${req.query.month}.csv"`);
    return res.send(csv);
  }

  const totalNet = round2(rows.reduce((sum, p) => sum + p.netAmount, 0));
  res.json({ month: req.query.month, totalNet, payroll: rows });
};

// GET /api/admin/payroll/:id
export const getOne = async (req: AuthRequest, res: Response) => {
  const p = await findMine(req);
  if (!p) return res.status(404).json({ message: "Payroll not found" });
  res.json({ payroll: p });
};

// PATCH /api/admin/payroll/:id   body: { adjustmentAmount?, adjustmentReason? } — DRAFT only
export const adjust = async (req: AuthRequest, res: Response) => {
  const { adjustmentAmount, adjustmentReason } = req.body ?? {};
  if (adjustmentAmount === undefined && adjustmentReason === undefined) {
    return res.status(400).json({ message: "Send adjustmentAmount and/or adjustmentReason" });
  }
  if (adjustmentAmount !== undefined && (typeof adjustmentAmount !== "number" || !Number.isFinite(adjustmentAmount))) {
    return res.status(400).json({ message: "adjustmentAmount must be a number (negative for a deduction)" });
  }
  if (adjustmentReason !== undefined && typeof adjustmentReason !== "string") {
    return res.status(400).json({ message: "adjustmentReason must be text" });
  }

  const p = await findMine(req);
  if (!p) return res.status(404).json({ message: "Payroll not found" });
  if (p.status !== "DRAFT") return res.status(400).json({ message: `Payroll is ${p.status} and can't be changed` });

  if (adjustmentAmount !== undefined) p.adjustmentAmount = round2(adjustmentAmount);
  if (adjustmentReason !== undefined) p.adjustmentReason = adjustmentReason.trim();
  p.netAmount = round2(p.calculatedAmount + p.adjustmentAmount);
  if (p.netAmount < 0) return res.status(400).json({ message: "Net pay can't be below 0" });

  await p.save();
  res.json({ payroll: p });
};

// POST /api/admin/payroll/:id/finalize — locks it; the employee can now see it
export const finalize = async (req: AuthRequest, res: Response) => {
  const p = await findMine(req);
  if (!p) return res.status(404).json({ message: "Payroll not found" });
  if (p.status !== "DRAFT") return res.status(400).json({ message: `Payroll is already ${p.status}` });

  p.status = "FINALIZED";
  p.finalizedAt = new Date();
  p.set("finalizedBy", req.user!.userId);
  await p.save();
  res.json({ payroll: p });
};

// POST /api/admin/payroll/:id/mark-paid   body: { paymentReference? }
export const markPaid = async (req: AuthRequest, res: Response) => {
  const { paymentReference } = req.body ?? {};
  if (paymentReference !== undefined && typeof paymentReference !== "string") {
    return res.status(400).json({ message: "paymentReference must be text" });
  }
  const p = await findMine(req);
  if (!p) return res.status(404).json({ message: "Payroll not found" });
  if (p.status !== "FINALIZED") {
    return res.status(400).json({ message: p.status === "PAID" ? "Payroll is already PAID" : "Finalize the payroll before marking it paid" });
  }

  p.status = "PAID";
  p.paidAt = new Date();
  if (paymentReference) p.paymentReference = paymentReference.trim();
  await p.save();
  res.json({ payroll: p });
};

// GET /api/mobile/payroll — the employee's own payslips (finalized / paid only, never drafts)
export const myPayslips = async (req: AuthRequest, res: Response) => {
  const payslips = await Payroll.find({
    userId: req.user!.userId, companyId: req.user!.companyId, status: { $in: ["FINALIZED", "PAID"] },
  })
    .select("-companyId -finalizedBy -__v")
    .sort({ year: -1, month: -1 });
  res.json({ payslips });
};
