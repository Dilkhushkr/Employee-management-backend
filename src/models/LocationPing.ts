import { Schema, model, Types } from "mongoose";

// One GPS point sent by the app while the employee is on duty (sent in batches every few minutes).
// Deleted automatically after 30 days (TTL index) so the collection doesn't grow forever.
const locationPingSchema = new Schema({
  companyId: { type: Types.ObjectId, ref: "Company", required: true },
  userId: { type: Types.ObjectId, ref: "User", required: true },
  recordedAt: { type: Date, required: true }, // when the phone took the reading
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  accuracy: { type: Number },
  isMock: { type: Boolean },
  insideSite: { type: Boolean }, // inside one of the employee's assigned sites?
});

locationPingSchema.index({ userId: 1, recordedAt: 1 });
locationPingSchema.index({ recordedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default model("LocationPing", locationPingSchema);
