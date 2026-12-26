import { Schema, model, Types } from "mongoose";

// One employee's pay for one month.
// DRAFT (can be regenerated / adjusted) → FINALIZED (locked, employee can see it) → PAID
const payrollSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    userId: { type: Types.ObjectId, ref: "User", required: true },
    employeeName: { type: String, required: true }, // copy, so the payslip survives if the employee is deleted

    month: { type: Number, required: true }, // 1-12
    year: { type: Number, required: true },

    // attendance for the month (from services/attendanceReport)
    totalDaysInMonth: { type: Number, required: true },
    workingDays: { type: Number, default: 0 },
    presentDays: { type: Number, default: 0 },
    lateDays: { type: Number, default: 0 },
    paidLeaveDays: { type: Number, default: 0 },
    unpaidLeaveDays: { type: Number, default: 0 },
    absentDays: { type: Number, default: 0 },
    weeklyOffDays: { type: Number, default: 0 },
    payableDays: { type: Number, default: 0 }, // present + paid leave + weekly off

    // money
    monthlySalary: { type: Number, required: true },
    perDayAmount: { type: Number, required: true }, // monthlySalary / totalDaysInMonth
    calculatedAmount: { type: Number, required: true }, // perDayAmount × payableDays
    adjustmentAmount: { type: Number, default: 0 }, // bonus (+) or deduction (−), set by admin
    adjustmentReason: { type: String, default: "" },
    netAmount: { type: Number, required: true }, // calculatedAmount + adjustmentAmount

    status: { type: String, enum: ["DRAFT", "FINALIZED", "PAID"], default: "DRAFT" },
    finalizedAt: { type: Date },
    finalizedBy: { type: Types.ObjectId, ref: "User" },
    paidAt: { type: Date },
    paymentReference: { type: String }, // bank / UPI transaction id
  },
  { timestamps: true }
);

payrollSchema.index({ companyId: 1, userId: 1, month: 1, year: 1 }, { unique: true });

export default model("Payroll", payrollSchema);
