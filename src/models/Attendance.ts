import { Schema, model } from "mongoose";

const attendanceSchema = new Schema(
    {
    userId : { type: Schema.Types.ObjectId, ref: "User", required: true },
    companyId : { type: Schema.Types.ObjectId, ref: "Company", default: null },
    date : { type: String, required: true }, // "YYYY-MM-DD"
    status : { type: String, enum: ["present", "absent", "leave"], required: true },
    checkInTime : { type: Date },
    checkOutTime : { type: Date },
    totalHours: { type: Number },

    // where the phone was (sent by the app) — saved even when geofence is off
    // accuracy = GPS error in meters, isMock = phone reported a fake-GPS app (kept for the admin to see)
    checkInLocation: { lat: Number, lng: Number, accuracy: Number, isMock: Boolean },
    checkOutLocation: { lat: Number, lng: Number, accuracy: Number, isMock: Boolean },
    // geofence result at check-in: which site matched and how far the phone was from it
    checkInSiteId: { type: Schema.Types.ObjectId, ref: "Site" },
    checkInDistance: { type: Number }, // meters

    // copy of the employee's shift at check-in time — later shift edits don't change old records
    shift: {
        name: String, startTime: String, endTime: String, graceMinutes: Number, overnight: Boolean,
    },
    isLate: { type: Boolean },
    lateMinutes: { type: Number }, // minutes after shift start
    isEarlyLeave: { type: Boolean },
    earlyLeaveMinutes: { type: Number }, // minutes before shift end
    overtimeMinutes: { type: Number }, // minutes after shift end
    },
    { timestamps: true }
)

attendanceSchema.index({ userId: 1, date: 1 }, { unique: true });

export default model("Attendance", attendanceSchema);
