import { Schema, model, Types } from "mongoose";

// "Scan Gate → Parking → Roof every 2 hours between 22:00 and 06:00" for the listed guards.
// Each round (slot) is intervalMinutes long; every checkpoint must be scanned once per round.
const patrolRouteSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    siteId: { type: Types.ObjectId, ref: "Site", required: true },
    name: { type: String, required: true, trim: true },
    checkpointIds: [{ type: Types.ObjectId, ref: "Checkpoint" }], // in walking order
    userIds: [{ type: Types.ObjectId, ref: "User" }], // guards doing this patrol
    startTime: { type: String, required: true }, // "HH:mm" — end before start = overnight
    endTime: { type: String, required: true },
    intervalMinutes: { type: Number, required: true, min: 15, max: 1440 }, // one round every N minutes
    days: { type: [Number], default: [0, 1, 2, 3, 4, 5, 6] }, // 0 = Sun … 6 = Sat (day the window starts)
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

patrolRouteSchema.index({ companyId: 1, name: 1 }, { unique: true });

export default model("PatrolRoute", patrolRouteSchema);
