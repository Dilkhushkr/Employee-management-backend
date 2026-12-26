import { Schema, model, Types } from "mongoose";

// Office timing, e.g. "General 09:00–18:00, Mon–Sat". Times are in the business timezone (utils/date.ts).
// If endTime is earlier than startTime it's a night shift that ends the next day (22:00 → 06:00).
const shiftSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    name: { type: String, required: true, trim: true },
    startTime: { type: String, required: true }, // "HH:mm"
    endTime: { type: String, required: true }, // "HH:mm"
    graceMinutes: { type: Number, default: 10, min: 0, max: 240 }, // late only after start + grace
    workingDays: { type: [Number], default: [1, 2, 3, 4, 5, 6] }, // 0 = Sun … 6 = Sat (default Mon–Sat)
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

shiftSchema.index({ companyId: 1, name: 1 }, { unique: true });

export default model("Shift", shiftSchema);
