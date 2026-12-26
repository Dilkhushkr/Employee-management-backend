import { Schema, model, Types } from "mongoose";

// A point inside a site that a guard must scan (gate, parking, roof…).
// The admin prints `qrCode` as a QR sticker and puts it at that spot.
const checkpointSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    siteId: { type: Types.ObjectId, ref: "Site", required: true },
    name: { type: String, required: true, trim: true },
    qrCode: { type: String, required: true }, // random secret — not guessable, not the id
    // where the sticker is; if missing, the site's location + radius is used for the scan check
    lat: { type: Number },
    lng: { type: Number },
    radius: { type: Number, default: 50, min: 5, max: 1000 }, // meters — guard must be this close when scanning
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

checkpointSchema.index({ qrCode: 1 }, { unique: true });
checkpointSchema.index({ siteId: 1, name: 1 }, { unique: true });

export default model("Checkpoint", checkpointSchema);
