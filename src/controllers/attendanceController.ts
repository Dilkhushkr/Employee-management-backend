import { Response } from "express";
import { Types, isValidObjectId } from "mongoose";
import Attendance from "../models/Attendance";
import Company from "../models/Company";
import User from "../models/User";
import Site from "../models/Site";
import { AuthRequest } from "../middleware/auth";
import { readLocation, nearestSite, MAX_GPS_ACCURACY } from "../utils/geofence";
import { todayStr, isDateStr, dateInTz, addDays, zonedTime, isMonthStr, monthRange } from "../utils/date";
import { toCsv } from "../utils/csv";
import Shift from "../models/Shift";
import { isOvernight, lateInfo, checkOutInfo } from "../utils/shift";
import { buildAttendanceReport, checkInFlags } from "../services/attendanceReport";


const today = todayStr; // "YYYY-MM-DD" in the business timezone (see utils/date.ts)

// the employee's active shift (or null)
const findMyShift = async (userId: string, companyId: string | null) => {
    const me = await User.findById(userId).select("shiftId");
    if (!me?.shiftId) return null;
    return Shift.findOne({ _id: me.shiftId, companyId, isActive: true });
};

// which day this check-in belongs to.
// Night shift 22:00→06:00: checking in at 00:30 still belongs to YESTERDAY's shift.
const workDateFor = (now: Date, shift: { startTime: string; endTime: string } | null) => {
    const t = dateInTz(now);
    if (shift && isOvernight(shift) && now < zonedTime(t, shift.endTime)) return addDays(t, -1);
    return t;
};

// POST /api/mobile/attendance/check-in   body: { lat, lng, accuracy? }
// geofence OFF → location optional, just saved
// geofence ON  → location required, must be inside one of the employee's assigned sites
export const checkIn = async (req: AuthRequest, res: Response) => {
    const loc = readLocation(req.body);
    if (typeof loc === "string") return res.status(400).json({ message: loc });

    const now = new Date();
    const shift = await findMyShift(req.user!.userId, req.user!.companyId);
    const date = workDateFor(now, shift);

    const existing = await Attendance.findOne({ userId: req.user!.userId, date });
    if (existing) {
        return res.status(400).json({ message: "Already checked in today" });
    }

    const company = await Company.findById(req.user!.companyId).select("settings");
    let geo: { siteId: Types.ObjectId; distance: number } | undefined;

    if (company?.settings?.geofence?.enabled) {
        if (!loc) {
            return res.status(400).json({ message: "Location is required to check in (lat, lng)" });
        }
        // anti-cheat 1: fake GPS app detected by the phone
        if (loc.isMock) {
            return res.status(403).json({ message: "Fake location detected. Turn off mock location apps to check in" });
        }
        // anti-cheat 2: GPS too weak to trust (accuracy = possible error in meters)
        if (loc.accuracy === undefined) {
            return res.status(400).json({ message: "accuracy is required to check in" });
        }
        if (loc.accuracy > MAX_GPS_ACCURACY) {
            return res.status(400).json({
                message: `GPS signal is weak (±${Math.round(loc.accuracy)} m). Move to an open area and try again`,
            });
        }

        const me = await User.findById(req.user!.userId).select("siteIds");
        if (!me?.siteIds?.length) {
            return res.status(403).json({ message: "No site assigned to you. Please contact your admin" });
        }

        const site = await nearestSite(req.user!.companyId as string, me.siteIds, loc);
        if (!site) {
            return res.status(403).json({ message: "None of your assigned sites is active. Please contact your admin" });
        }

        const distance = Math.round(site.distance);
        if (distance > site.radius) {
            return res.status(403).json({
                message: `You are ${distance} m away from ${site.name}. Move within ${site.radius} m to check in`,
                site: { id: site._id, name: site.name, radius: site.radius },
                distance,
            });
        }
        geo = { siteId: site._id, distance };
    }

    const record = await Attendance.create(
        {
            userId: req.user!.userId,
            companyId: req.user!.companyId,
            date,
            status: "present",
            checkInTime: now,
            ...(loc && { checkInLocation: loc }),
            ...(geo && { checkInSiteId: geo.siteId, checkInDistance: geo.distance }),
            // late marking only when the employee has a shift
            ...(shift && {
                shift: {
                    name: shift.name, startTime: shift.startTime, endTime: shift.endTime,
                    graceMinutes: shift.graceMinutes, overnight: isOvernight(shift),
                },
                ...lateInfo(date, shift, now),
            }),
        }
    );
    res.status(201).json({ message: "Checked in", record });

}

// POST /api/mobile/attendance/check-out   body: { lat?, lng?, accuracy? }
// location is saved if sent, but never blocks check-out (employee may already have left the site)
export const checkOut = async (req: AuthRequest, res: Response) => {
    const loc = readLocation(req.body);
    if (typeof loc === "string") return res.status(400).json({ message: loc });

    const now = new Date();
    const t = today();
    // today's record, or yesterday's still-open NIGHT shift (22:00 → 06:00 checks out the next morning)
    const yesterdayNight = await Attendance.findOne({
        userId: req.user!.userId, date: addDays(t, -1), checkOutTime: { $exists: false }, "shift.overnight": true,
    });
    const record = yesterdayNight ?? await Attendance.findOne({ userId: req.user!.userId, date: t });
    if (!record) {
        // a night shift that was already closed this morning → "already checked out", not "not checked in"
        const closedNight = await Attendance.exists({
            userId: req.user!.userId, date: addDays(t, -1), checkOutTime: { $exists: true }, "shift.overnight": true,
        });
        return res.status(400).json({ message: closedNight ? "Already checked out today" : "You have not checked in today" });
    }
    if(record.checkOutTime) {
        return res.status(400).json({ message: "Already checked out today" });
    }

    record.checkOutTime = now;
    if (loc) record.checkOutLocation = loc;
    if (record.shift?.startTime && record.shift.endTime) {
        Object.assign(record, checkOutInfo(record.date, {
            name: record.shift.name ?? "", startTime: record.shift.startTime, endTime: record.shift.endTime,
            graceMinutes: record.shift.graceMinutes ?? 0,
        }, now));
    }
    record.totalHours = Math.round(((now.getTime() - record.checkInTime!.getTime()) / (1000 * 60 * 60)) * 100) / 100;
    await record.save();
    res.status(200).json({ message: "Checked out", record });
}


export const getMyAttendance = async (req: AuthRequest, res: Response) => {
    const date = (req.query.date as string) || today();
    const record = await Attendance.findOne({ userId: req.user!.userId, date });

    if (!record) {
        return res.status(404).json({ message: "Attendance record not found" });
    }
    res.json({ record });
}


// GET /api/admin/attendance?from=&to=&userId=&siteId=
export const getAllAttendance = async (req: AuthRequest, res: Response) => {
    const { from, to, userId, siteId } = req.query as { from?: string; to?: string; userId?: string; siteId?: string };

    // bad ids / dates → clear 400 instead of a crash
    if (from !== undefined && !isDateStr(from)) return res.status(400).json({ message: "from must be a date like 2026-01-31" });
    if (to !== undefined && !isDateStr(to)) return res.status(400).json({ message: "to must be a date like 2026-01-31" });
    if (userId !== undefined && !isValidObjectId(userId)) return res.status(400).json({ message: "userId is not valid" });
    if (siteId !== undefined && !isValidObjectId(siteId)) return res.status(400).json({ message: "siteId is not valid" });

    const filter: Record<string, any> = { companyId: req.user!.companyId };
    if (userId) filter.userId = userId;
    if (siteId) filter.checkInSiteId = siteId; // only check-ins matched to this site (geofence on)
    if (from || to) {
        filter.date = {};
        if (from) filter.date.$gte = from;
        if (to) filter.date.$lte = to;
    }
    const records = await Attendance.find(filter)
        .populate("userId", "name designation department")
        .populate("checkInSiteId", "name")
        .sort({ date: -1 });
    res.json({ attendance: records });
};

// GET /api/admin/attendance/overview?date=YYYY-MM-DD (default: today)
// one call for the dashboard: totals, per-site counts, and every employee's status for the day
export const getDailyOverview = async (req: AuthRequest, res: Response) => {
    const date = (req.query.date as string | undefined) ?? todayStr();
    if (!isDateStr(date)) return res.status(400).json({ message: "date must be a date like 2026-01-31" });
    if (date > todayStr()) return res.status(400).json({ message: "date can't be in the future" });

    const companyId = req.user!.companyId as string;
    const [rows, sites] = await Promise.all([
        buildAttendanceReport(companyId, date, date),
        Site.find({ companyId }).select("name isActive").sort({ name: 1 }).lean(),
    ]);
    const siteName = new Map(sites.map((s) => [String(s._id), s.name]));

    // employees who hadn't joined yet on that date have no day row → left out
    const list = rows.filter((r) => r.days.length).map(({ employee: e, days: [day] }) => {
        const r = day!.record;
        const mySites = (e.siteIds ?? []).map((id) => String(id)).filter((id) => siteName.has(id));
        return {
            id: e._id,
            name: e.name,
            phone: e.phone,
            sites: mySites.map((id) => ({ id, name: siteName.get(id) })),
            shift: (e.shiftId as any)?.name ?? null,
            status: day!.status,
            checkInTime: r?.checkInTime ?? null,
            checkOutTime: r?.checkOutTime ?? null,
            totalHours: r?.totalHours ?? null,
            isLate: r?.isLate ?? false,
            lateMinutes: r?.lateMinutes ?? null,
            isEarlyLeave: r?.isEarlyLeave ?? false,
            checkInSite: r?.checkInSiteId
                ? { id: r.checkInSiteId, name: siteName.get(String(r.checkInSiteId)) ?? "(deleted site)" }
                : null,
            checkInDistance: r?.checkInDistance ?? null,
            flags: r ? checkInFlags(r.checkInLocation) : [],
        };
    });

    // counts for a group of employees
    const count = (group: typeof list) => {
        const n = (...st: string[]) => group.filter((x) => st.includes(x.status)).length;
        return {
            total: group.length,
            present: n("checked_in", "checked_out"),
            checkedOut: n("checked_out"),
            late: group.filter((x) => x.isLate).length,
            onLeave: n("on_leave"),
            weeklyOff: n("weekly_off"),
            notCheckedIn: n("not_checked_in", "absent"), // today: not yet; past date: absent
        };
    };

    // per site: employees ASSIGNED to the site (someone with 2 sites is counted in both)
    const siteRows = sites.map((s) => ({
        id: s._id as unknown,
        name: s.name,
        isActive: s.isActive,
        ...count(list.filter((x) => x.sites.some((ms) => ms.id === String(s._id)))),
    }));
    const unassigned = list.filter((x) => x.sites.length === 0);
    if (unassigned.length) siteRows.push({ id: null, name: "No site assigned", isActive: true, ...count(unassigned) });

    res.json({ date, summary: count(list), sites: siteRows, employees: list });
};

// month query → error message or the month's date range (days after today are cut by the report)
const readMonth = (month: unknown) => {
    if (!isMonthStr(month)) return "month must be like 2026-12";
    const range = monthRange(month);
    if (range.from > todayStr()) return "month can't be in the future";
    return range;
};

// GET /api/admin/attendance/report?month=2026-12&userId=&format=csv
// one row per employee with the month's totals; format=csv downloads a spreadsheet
export const getMonthlyReport = async (req: AuthRequest, res: Response) => {
    const { month, userId, format } = req.query as { month?: string; userId?: string; format?: string };
    const range = readMonth(month);
    if (typeof range === "string") return res.status(400).json({ message: range });
    if (userId !== undefined && !isValidObjectId(userId)) return res.status(400).json({ message: "userId is not valid" });
    if (format !== undefined && format !== "csv" && format !== "json") return res.status(400).json({ message: "format must be csv or json" });

    const rows = await buildAttendanceReport(req.user!.companyId as string, range.from, range.to, userId ? { userId } : {});
    const report = rows.map(({ employee: e, totals }) => ({
        id: e._id, name: e.name, phone: e.phone, designation: e.designation, department: e.department,
        shift: (e.shiftId as any)?.name ?? null,
        ...totals,
    }));

    if (format === "csv") {
        const headers = ["Name", "Phone", "Designation", "Department", "Shift", "Working days", "Present", "Late",
            "Early leave", "Absent", "Paid leave", "Unpaid leave", "Weekly off", "Total hours", "Overtime (min)"];
        const csv = toCsv(headers, report.map((r) => [r.name, r.phone, r.designation, r.department, r.shift,
            r.workingDays, r.present, r.late, r.earlyLeave, r.absent, r.paidLeave, r.unpaidLeave, r.weeklyOff,
            r.totalHours, r.overtimeMinutes]));
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="attendance-${month}.csv"`);
        return res.send(csv);
    }
    res.json({ month, from: range.from, to: range.to, report });
};

// GET /api/mobile/attendance/history?month=2026-12 — the employee's own month, day by day
export const getMyHistory = async (req: AuthRequest, res: Response) => {
    const month = (req.query.month as string | undefined) ?? todayStr().slice(0, 7);
    const range = readMonth(month);
    if (typeof range === "string") return res.status(400).json({ message: range });

    const [mine] = await buildAttendanceReport(req.user!.companyId as string, range.from, range.to, { userId: req.user!.userId });
    const days = (mine?.days ?? []).map((d) => ({
        date: d.date,
        status: d.status,
        checkInTime: d.record?.checkInTime ?? null,
        checkOutTime: d.record?.checkOutTime ?? null,
        totalHours: d.record?.totalHours ?? null,
        isLate: d.record?.isLate ?? false,
        lateMinutes: d.record?.lateMinutes ?? null,
        isEarlyLeave: d.record?.isEarlyLeave ?? false,
        leave: d.leave ?? null,
    }));
    res.json({ month, totals: mine?.totals ?? null, days });
};
