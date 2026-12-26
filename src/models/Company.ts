import { Schema, model } from "mongoose";

const companySchema = new Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    // which modules this company can use — superadmin turns them on/off, all ON by default
    modules: {
      attendance: { type: Boolean, default: true },
      leave: { type: Boolean, default: true },
      payroll: { type: Boolean, default: true },
      patrol: { type: Boolean, default: true },
      liveTracking: { type: Boolean, default: true },
    },
    settings: {
      // company admin turns geofence on/off (the radius is set per site)
      geofence: {
        enabled: { type: Boolean, default: false },
      },
      // live tracking: how often the app sends the location while on duty (admin can change)
      tracking: {
        intervalMinutes: { type: Number, default: 5, min: 1, max: 60 },
      },
    },
  },
  { timestamps: true }
);

export default model("Company", companySchema);
