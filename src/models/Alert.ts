import { Schema, model, Types } from "mongoose";

// Something the admin should look at: a missed patrol checkpoint, an SOS, a guard leaving the site…
const alertSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    type: { type: String, enum: ["missed_checkpoint", "sos", "geofence_exit"], required: true },
    message: { type: String, required: true },
    siteId: { type: Types.ObjectId, ref: "Site" },
    userId: { type: Types.ObjectId, ref: "User" },
    routeId: { type: Types.ObjectId, ref: "PatrolRoute" },
    checkpointId: { type: Types.ObjectId, ref: "Checkpoint" },
    slotStart: { type: Date }, // missed_checkpoint: which round
    location: { lat: Number, lng: Number },
    status: { type: String, enum: ["open", "resolved"], default: "open" },
    resolvedAt: { type: Date },
    resolvedBy: { type: Types.ObjectId, ref: "User" },
    resolutionNote: { type: String, trim: true },
  },
  { timestamps: true }
);

alertSchema.index({ companyId: 1, status: 1, createdAt: -1 });
// the missed-checkpoint job can run many times — this makes sure one round creates only one alert
alertSchema.index(
  { routeId: 1, checkpointId: 1, slotStart: 1 },
  { unique: true, partialFilterExpression: { type: "missed_checkpoint" } }
);

export default model("Alert", alertSchema);
