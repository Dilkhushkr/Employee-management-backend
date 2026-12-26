import { Response } from "express";
import { isValidObjectId } from "mongoose";
import LocationPing from "../models/LocationPing";
import Attendance from "../models/Attendance";
import User from "../models/User";
import Site from "../models/Site";
import Company from "../models/Company";
import Alert from "../models/Alert";
import { AuthRequest } from "../middleware/auth";
import { distanceMeters } from "../utils/geofence";
import { todayStr, addDays, isDateStr, zonedTime } from "../utils/date";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const MAX_PINGS = 100; // per request
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // phones that were offline can upload up to a day late

// the employee's open attendance (today, or last night's shift), or null
const openAttendance = (userId: string) => {
  const t = todayStr();
  return Attendance.findOne({ userId, date: { $in: [t, addDays(t, -1)] }, checkOutTime: { $exists: false } }).sort({ date: -1 });
};

// =========================== MOBILE ===========================

// POST /api/mobile/tracking/pings
// body: { pings: [{ lat, lng, accuracy?, isMock?, recordedAt: "2026-12-26T10:15:00Z" }, ...] }  (max 100)
// Only accepted while the employee is checked in.
export const uploadPings = async (req: AuthRequest, res: Response) => {
  const { pings } = req.body ?? {};
  if (!Array.isArray(pings) || pings.length === 0) return res.status(400).json({ message: "pings must be a non-empty list" });
  if (pings.length > MAX_PINGS) return res.status(400).json({ message: `Send at most ${MAX_PINGS} pings at a time` });

  const now = Date.now();
  const clean = [];
  for (const [i, p] of pings.entries()) {
    const at = typeof p?.recordedAt === "string" ? new Date(p.recordedAt) : null;
    if (!isNum(p?.lat) || p.lat < -90 || p.lat > 90 || !isNum(p?.lng) || p.lng < -180 || p.lng > 180) {
      return res.status(400).json({ message: `pings[${i}]: lat/lng are not valid` });
    }
    if (!at || Number.isNaN(at.getTime())) return res.status(400).json({ message: `pings[${i}]: recordedAt must be an ISO date-time` });
    if (at.getTime() > now + 2 * 60 * 1000 || now - at.getTime() > MAX_AGE_MS) {
      return res.status(400).json({ message: `pings[${i}]: recordedAt must be within the last 24 hours` });
    }
    if (p.accuracy !== undefined && (!isNum(p.accuracy) || p.accuracy < 0)) return res.status(400).json({ message: `pings[${i}]: accuracy must be a positive number` });
    if (p.isMock !== undefined && typeof p.isMock !== "boolean") return res.status(400).json({ message: `pings[${i}]: isMock must be true or false` });
    clean.push({ lat: p.lat as number, lng: p.lng as number, accuracy: p.accuracy as number | undefined, isMock: p.isMock as boolean | undefined, recordedAt: at });
  }
  clean.sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());

  const { userId, companyId } = req.user!;
  const attendance = await openAttendance(userId);
  if (!attendance) return res.status(403).json({ message: "Tracking works only while you are checked in" });

  // inside / outside the employee's assigned active sites (radius + GPS accuracy as a buffer)
  const me = await User.findById(userId).select("name siteIds");
  const sites = await Site.find({ _id: { $in: me?.siteIds ?? [] }, companyId, isActive: true }).select("name location radius").lean();
  const insideOf = (p: { lat: number; lng: number; accuracy?: number | undefined }) =>
    sites.length === 0 ? undefined : sites.some((s) =>
      distanceMeters(p, { lat: s.location!.coordinates[1]!, lng: s.location!.coordinates[0]! }) <= s.radius + (p.accuracy ?? 0)
    );

  const docs = clean.map((p) => ({ companyId, userId, ...p, insideSite: insideOf(p) }));
  await LocationPing.insertMany(docs);

  // newest point → live map
  const last = docs[docs.length - 1]!;
  await User.updateOne({ _id: userId }, {
    $set: { lastLocation: { lat: last.lat, lng: last.lng, accuracy: last.accuracy, at: last.recordedAt, insideSite: last.insideSite } },
  });

  // left the site? one open alert per employee per working day (not one every 5 minutes)
  let alertCreated = false;
  const company = await Company.findById(companyId).select("settings");
  const outside = docs.find((d) => d.insideSite === false);
  if (company?.settings?.geofence?.enabled && outside) {
    const r = await Alert.updateOne(
      { companyId, type: "geofence_exit", userId, status: "open", createdAt: { $gte: zonedTime(attendance.date, "00:00") } },
      {
        $setOnInsert: {
          companyId, type: "geofence_exit", userId, status: "open",
          message: `${me?.name ?? "Employee"} left the site area while on duty`,
          location: { lat: outside.lat, lng: outside.lng },
        },
      },
      { upsert: true }
    );
    alertCreated = r.upsertedCount > 0;
  }

  res.status(201).json({ saved: docs.length, insideSite: last.insideSite ?? null, alertCreated });
};

// POST /api/mobile/sos   body: { lat?, lng?, message? } — emergency button, works anytime
export const sos = async (req: AuthRequest, res: Response) => {
  const { lat, lng, message } = req.body ?? {};
  if ((lat === undefined) !== (lng === undefined)) return res.status(400).json({ message: "send lat and lng together" });
  if (lat !== undefined && (!isNum(lat) || lat < -90 || lat > 90 || !isNum(lng) || lng < -180 || lng > 180)) {
    return res.status(400).json({ message: "lat/lng are not valid" });
  }
  if (message !== undefined && (typeof message !== "string" || message.length > 500)) {
    return res.status(400).json({ message: "message must be text (max 500 characters)" });
  }
  const me = await User.findById(req.user!.userId).select("name phone");
  const alert = await Alert.create({
    companyId: req.user!.companyId as string, type: "sos", userId: req.user!.userId,
    message: `🚨 SOS from ${me?.name ?? "employee"}${me?.phone ? ` (${me.phone})` : ""}${message?.trim() ? `: ${message.trim()}` : ""}`,
    ...(lat !== undefined && { location: { lat, lng } }),
  });
  res.status(201).json({ message: "SOS sent to your admin", alertId: alert._id });
};

// =========================== ADMIN ===========================

// GET /api/admin/tracking/live — everyone checked in right now with their last known location
export const liveMap = async (req: AuthRequest, res: Response) => {
  const companyId = req.user!.companyId;
  const t = todayStr();
  const [company, onDuty] = await Promise.all([
    Company.findById(companyId).select("settings"),
    Attendance.find({ companyId, date: { $in: [t, addDays(t, -1)] }, checkOutTime: { $exists: false } }).select("userId checkInTime").lean(),
  ]);
  const interval = company?.settings?.tracking?.intervalMinutes ?? 5;
  const users = await User.find({ _id: { $in: onDuty.map((a) => a.userId) } }).select("name phone lastLocation").lean();

  const now = Date.now();
  res.json({
    intervalMinutes: interval,
    employees: users.map((u) => {
      const at = u.lastLocation?.at ? new Date(u.lastLocation.at).getTime() : null;
      return {
        id: u._id, name: u.name, phone: u.phone,
        location: u.lastLocation?.lat != null ? u.lastLocation : null,
        // no update for 2 intervals → phone off / no signal / app killed
        stale: at === null || now - at > 2 * interval * 60 * 1000,
        minutesSinceUpdate: at === null ? null : Math.floor((now - at) / 60000),
      };
    }),
  });
};

// GET /api/admin/tracking/history?userId=&date=YYYY-MM-DD — the path one employee walked that day
export const history = async (req: AuthRequest, res: Response) => {
  const { userId } = req.query as { userId?: string };
  const date = (req.query.date as string | undefined) ?? todayStr();
  if (!userId || !isValidObjectId(userId)) return res.status(400).json({ message: "userId is required" });
  if (!isDateStr(date)) return res.status(400).json({ message: "date must be a date like 2026-01-31" });

  const user = await User.findOne({ _id: userId, companyId: req.user!.companyId, role: "user" }).select("name");
  if (!user) return res.status(404).json({ message: "User not found" });

  const pings = await LocationPing.find({
    userId, recordedAt: { $gte: zonedTime(date, "00:00"), $lt: zonedTime(addDays(date, 1), "00:00") },
  }).sort({ recordedAt: 1 }).select("lat lng accuracy isMock recordedAt insideSite -_id").lean();

  // total distance walked/driven, ignoring jumps from very inaccurate points
  let meters = 0;
  const good = pings.filter((p) => (p.accuracy ?? 0) <= 100);
  for (let i = 1; i < good.length; i++) meters += distanceMeters(good[i - 1]!, good[i]!);

  res.json({ user: { id: user._id, name: user.name }, date, distanceKm: Math.round(meters / 10) / 100, points: pings });
};
