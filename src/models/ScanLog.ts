import { Schema, model, Types } from "mongoose";

// One QR scan by a guard (with optional note / photo for an incident)
const scanLogSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    siteId: { type: Types.ObjectId, ref: "Site", required: true },
    checkpointId: { type: Types.ObjectId, ref: "Checkpoint", required: true },
    userId: { type: Types.ObjectId, ref: "User", required: true },
    scannedAt: { type: Date, required: true },
    location: { lat: Number, lng: Number, accuracy: Number, isMock: Boolean },
    distance: { type: Number }, // meters from the checkpoint
    note: { type: String, trim: true, maxlength: 1000 },
    photoUrl: { type: String, trim: true }, // file storage (S3) comes later — for now a URL
  },
  { timestamps: true }
);

scanLogSchema.index({ companyId: 1, scannedAt: -1 });
scanLogSchema.index({ checkpointId: 1, scannedAt: -1 });

export default model("ScanLog", scanLogSchema);
