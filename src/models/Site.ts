import { Schema, model, Types } from "mongoose";

// A place where employees check in: office, branch, guard site.
// The admin adds it from the dashboard (map pin / current location / typed lat-lng).
const siteSchema = new Schema(
  {
    companyId: { type: Types.ObjectId, ref: "Company", required: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true },

    // GeoJSON point — MongoDB needs [longitude, latitude] in THIS order (lng first!)
    location: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },

    // how far (meters) from the point an employee can be and still check in
    radius: { type: Number, default: 100, min: 10, max: 5000 },

    isActive: { type: Boolean, default: true }, // inactive sites are ignored at check-in
  },
  { timestamps: true }
);

// lets MongoDB answer "how far is this phone from the site?" ($near / $geoNear)
siteSchema.index({ location: "2dsphere" });
// two sites in the same company can't have the same name
siteSchema.index({ companyId: 1, name: 1 }, { unique: true });

export default model("Site", siteSchema);
