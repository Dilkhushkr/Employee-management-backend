import { Schema, model, Types } from "mongoose";

const userSchema = new Schema(
  {
    // null for superadmin — they don't belong to any one client
    companyId: { type: Types.ObjectId, ref: "Company", default: null },
    name: { type: String, required: true },
    email: { type: String, lowercase: true },
    phone: { type: String },
    password: { type: String }, // superadmin/admin login
    loginCode: { type: String }, // employee login — code only, no password
    role: { type: String, enum: ["superadmin", "admin", "user"], default: "user" },

    // employee profile — only meaningful for role: "user"
    designation : {type: String},
    department : {type: String},
    joinDate: { type: Date },
    // sites (offices) this employee may check in at — used by geofence
    siteIds: [{ type: Types.ObjectId, ref: "Site" }],
    // office timing — decides late / early leave / working days (none → Mon–Sat, no late marking)
    shiftId: { type: Types.ObjectId, ref: "Shift" },
    // fixed monthly salary used by payroll (no salary → skipped when payroll is generated)
    monthlySalary: { type: Number, min: 0 },
    // latest GPS point from live tracking — the admin's live map reads this (fast, no ping search)
    lastLocation: { lat: Number, lng: Number, accuracy: Number, at: Date, insideSite: Boolean },
  },
  { timestamps: true }
);

// global, not per-company — login finds a user by email alone, so email must be unique across all clients
userSchema.index({ email: 1 }, { unique: true, sparse: true });
// phone must be unique inside a company — but only checked when a phone exists.
// (sparse doesn't work here: every admin/employee has companyId, so "no phone" would count as a duplicate)
userSchema.index(
  { companyId: 1, phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: "string" } } }
);
// global (not per-company) since login-by-code has no company context to scope by
userSchema.index({ loginCode: 1 }, { unique: true, sparse: true });

export default model("User", userSchema);
