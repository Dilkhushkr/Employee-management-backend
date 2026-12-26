import crypto from "crypto";
import { Response } from "express";
import { isValidObjectId } from "mongoose";
import Checkpoint from "../models/Checkpoint";
import PatrolRoute from "../models/PatrolRoute";
import ScanLog from "../models/ScanLog";
import Site from "../models/Site";
import User from "../models/User";
import Attendance from "../models/Attendance";
import Company from "../models/Company";
import { AuthRequest } from "../middleware/auth";
import { readLocation, distanceMeters, MAX_GPS_ACCURACY } from "../utils/geofence";
import { isTimeStr, isDateStr, todayStr, addDays, zonedTime } from "../utils/date";
import { currentAndNextSlot } from "../utils/patrol";

const newQrCode = () => `cp_${crypto.randomBytes(16).toString("hex")}`; // random, can't be guessed
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const idList = (v: unknown) => Array.isArray(v) && v.every((x) => isValidObjectId(x));
const notFound = (res: Response, what: string) => res.status(404).json({ message: `${what} not found` });

// =========================== CHECKPOINTS (admin) ===========================

const checkpointResponse = (c: any) => ({
  id: c._id, siteId: c.siteId, name: c.name, qrCode: c.qrCode,
  lat: c.lat ?? null, lng: c.lng ?? null, radius: c.radius, isActive: c.isActive,
  createdAt: c.createdAt, updatedAt: c.updatedAt,
});

const validateCheckpoint = (b: any, creating: boolean): string | null => {
  if (creating && (!b.name || !String(b.name).trim())) return "name is required";
  if (!creating && b.name !== undefined && !String(b.name).trim()) return "name can't be empty";
  if (creating && !isValidObjectId(b.siteId)) return "siteId is required";
  const clearing = b.lat === null && b.lng === null;
  if (!clearing && (b.lat === undefined) !== (b.lng === undefined)) return "send lat and lng together";
  if (!clearing && b.lat !== undefined && (!isNum(b.lat) || b.lat < -90 || b.lat > 90)) return "lat must be a number between -90 and 90";
  if (!clearing && b.lng !== undefined && (!isNum(b.lng) || b.lng < -180 || b.lng > 180)) return "lng must be a number between -180 and 180";
  if (b.radius !== undefined && (!isNum(b.radius) || b.radius < 5 || b.radius > 1000)) return "radius must be a number between 5 and 1000";
  if (b.isActive !== undefined && typeof b.isActive !== "boolean") return "isActive must be true or false";
  return null;
};

// POST /api/admin/checkpoints   body: { siteId, name, lat?, lng?, radius? }
export const createCheckpoint = async (req: AuthRequest, res: Response) => {
  const b = req.body ?? {};
  const error = validateCheckpoint(b, true);
  if (error) return res.status(400).json({ message: error });
  const site = await Site.exists({ _id: b.siteId, companyId: req.user!.companyId });
  if (!site) return res.status(400).json({ message: "Site not found in your company" });

  const cp = await Checkpoint.create({
    companyId: req.user!.companyId as string, siteId: b.siteId, name: String(b.name).trim(),
    qrCode: newQrCode(), lat: b.lat ?? undefined, lng: b.lng ?? undefined, radius: b.radius,
  });
  res.status(201).json({ checkpoint: checkpointResponse(cp) });
};

// GET /api/admin/checkpoints?siteId=
export const listCheckpoints = async (req: AuthRequest, res: Response) => {
  const siteId = req.query.siteId as string | undefined;
  if (siteId !== undefined && !isValidObjectId(siteId)) return res.status(400).json({ message: "siteId is not valid" });
  const cps = await Checkpoint.find({ companyId: req.user!.companyId, ...(siteId && { siteId }) }).sort({ name: 1 });
  res.json({ checkpoints: cps.map(checkpointResponse) });
};

const findCheckpoint = (req: AuthRequest) =>
  isValidObjectId(req.params.id) ? Checkpoint.findOne({ _id: req.params.id, companyId: req.user!.companyId }) : null;

// GET /api/admin/checkpoints/:id
export const getCheckpoint = async (req: AuthRequest, res: Response) => {
  const cp = await findCheckpoint(req);
  if (!cp) return notFound(res, "Checkpoint");
  res.json({ checkpoint: checkpointResponse(cp) });
};

// PUT /api/admin/checkpoints/:id   body: any of { name, lat+lng (null+null = use site location), radius, isActive }
export const updateCheckpoint = async (req: AuthRequest, res: Response) => {
  const b = req.body ?? {};
  const error = validateCheckpoint(b, false);
  if (error) return res.status(400).json({ message: error });
  const cp = await findCheckpoint(req);
  if (!cp) return notFound(res, "Checkpoint");

  if (b.name !== undefined) cp.name = String(b.name).trim();
  if (b.lat === null) { cp.set("lat", undefined); cp.set("lng", undefined); }
  else if (b.lat !== undefined) { cp.lat = b.lat; cp.lng = b.lng; }
  if (b.radius !== undefined) cp.radius = b.radius;
  if (b.isActive !== undefined) cp.isActive = b.isActive;
  await cp.save();
  res.json({ checkpoint: checkpointResponse(cp) });
};

// POST /api/admin/checkpoints/:id/regenerate-qr — old sticker stops working (e.g. it was photographed)
export const regenerateQr = async (req: AuthRequest, res: Response) => {
  const cp = await findCheckpoint(req);
  if (!cp) return notFound(res, "Checkpoint");
  cp.qrCode = newQrCode();
  await cp.save();
  res.json({ checkpoint: checkpointResponse(cp) });
};

// DELETE /api/admin/checkpoints/:id — also removed from every patrol route
export const deleteCheckpoint = async (req: AuthRequest, res: Response) => {
  const cp = await findCheckpoint(req);
  if (!cp) return notFound(res, "Checkpoint");
  await cp.deleteOne();
  await PatrolRoute.updateMany({ companyId: req.user!.companyId }, { $pull: { checkpointIds: cp._id } });
  res.json({ message: "Checkpoint deleted successfully" });
};

// =========================== PATROL ROUTES (admin) ===========================

const validateRoute = (b: any, creating: boolean): string | null => {
  if (creating && (!b.name || !String(b.name).trim())) return "name is required";
  if (!creating && b.name !== undefined && !String(b.name).trim()) return "name can't be empty";
  if (creating && !isValidObjectId(b.siteId)) return "siteId is required";
  if (!creating && b.siteId !== undefined) return "siteId can't be changed — create a new route";
  if (creating && (b.checkpointIds === undefined || b.startTime === undefined || b.endTime === undefined || b.intervalMinutes === undefined)) {
    return "checkpointIds, startTime, endTime and intervalMinutes are required";
  }
  if (b.checkpointIds !== undefined && (!idList(b.checkpointIds) || b.checkpointIds.length === 0)) return "checkpointIds must be a non-empty list of ids";
  if (b.userIds !== undefined && !idList(b.userIds)) return "userIds must be a list of ids";
  if (b.startTime !== undefined && !isTimeStr(b.startTime)) return "startTime must be like 22:00";
  if (b.endTime !== undefined && !isTimeStr(b.endTime)) return "endTime must be like 06:00";
  if (b.intervalMinutes !== undefined && (!Number.isInteger(b.intervalMinutes) || b.intervalMinutes < 15 || b.intervalMinutes > 1440)) {
    return "intervalMinutes must be a whole number between 15 and 1440";
  }
  if (b.days !== undefined && (!Array.isArray(b.days) || !b.days.length || b.days.some((d: unknown) => !Number.isInteger(d) || (d as number) < 0 || (d as number) > 6))) {
    return "days must be a non-empty list of 0 (Sun) to 6 (Sat)";
  }
  if (b.isActive !== undefined && typeof b.isActive !== "boolean") return "isActive must be true or false";
  return null;
};

// checkpoints must be in the route's site; guards must be employees of the company
const checkRouteRefs = async (companyId: string | null, siteId: string, checkpointIds?: string[], userIds?: string[]) => {
  if (checkpointIds) {
    const unique = [...new Set(checkpointIds.map(String))];
    if (unique.length !== checkpointIds.length) return "checkpointIds has duplicates";
    const n = await Checkpoint.countDocuments({ _id: { $in: unique }, companyId, siteId });
    if (n !== unique.length) return "One or more checkpoints not found in this site";
  }
  if (userIds) {
    const unique = [...new Set(userIds.map(String))];
    const n = await User.countDocuments({ _id: { $in: unique }, companyId, role: "user" });
    if (n !== unique.length) return "One or more employees not found in your company";
  }
  return null;
};

const routeQuery = (q: any) =>
  q.populate("siteId", "name").populate("checkpointIds", "name").populate("userIds", "name phone");

// POST /api/admin/patrol/routes
// body: { siteId, name, checkpointIds: [...], userIds?: [...], startTime, endTime, intervalMinutes, days? }
export const createRoute = async (req: AuthRequest, res: Response) => {
  const b = req.body ?? {};
  const error = validateRoute(b, true);
  if (error) return res.status(400).json({ message: error });
  if (!(await Site.exists({ _id: b.siteId, companyId: req.user!.companyId }))) {
    return res.status(400).json({ message: "Site not found in your company" });
  }
  const refError = await checkRouteRefs(req.user!.companyId, b.siteId, b.checkpointIds, b.userIds);
  if (refError) return res.status(400).json({ message: refError });

  const route = await PatrolRoute.create({
    companyId: req.user!.companyId as string, siteId: b.siteId, name: String(b.name).trim(),
    checkpointIds: b.checkpointIds as string[], userIds: [...new Set(((b.userIds ?? []) as string[]).map(String))],
    startTime: b.startTime, endTime: b.endTime, intervalMinutes: b.intervalMinutes, days: b.days,
  });
  res.status(201).json({ route: await routeQuery(PatrolRoute.findById(route._id)) });
};

// GET /api/admin/patrol/routes?siteId=
export const listRoutes = async (req: AuthRequest, res: Response) => {
  const siteId = req.query.siteId as string | undefined;
  if (siteId !== undefined && !isValidObjectId(siteId)) return res.status(400).json({ message: "siteId is not valid" });
  const routes = await routeQuery(PatrolRoute.find({ companyId: req.user!.companyId, ...(siteId && { siteId }) }).sort({ name: 1 }));
  res.json({ routes });
};

// GET /api/admin/patrol/routes/:id
export const getRoute = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return notFound(res, "Route");
  const route = await routeQuery(PatrolRoute.findOne({ _id: req.params.id, companyId: req.user!.companyId }));
  if (!route) return notFound(res, "Route");
  res.json({ route });
};

// PUT /api/admin/patrol/routes/:id — any create field except siteId, plus isActive
export const updateRoute = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return notFound(res, "Route");
  const b = req.body ?? {};
  const error = validateRoute(b, false);
  if (error) return res.status(400).json({ message: error });
  const route = await PatrolRoute.findOne({ _id: req.params.id, companyId: req.user!.companyId });
  if (!route) return notFound(res, "Route");
  const refError = await checkRouteRefs(req.user!.companyId, String(route.siteId), b.checkpointIds, b.userIds);
  if (refError) return res.status(400).json({ message: refError });

  for (const k of ["checkpointIds", "startTime", "endTime", "intervalMinutes", "days", "isActive"] as const) {
    if (b[k] !== undefined) route.set(k, b[k]);
  }
  if (b.name !== undefined) route.name = String(b.name).trim();
  if (b.userIds !== undefined) route.set("userIds", [...new Set(b.userIds.map(String))]);
  await route.save();
  res.json({ route: await routeQuery(PatrolRoute.findById(route._id)) });
};

// DELETE /api/admin/patrol/routes/:id
export const deleteRoute = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return notFound(res, "Route");
  const route = await PatrolRoute.findOneAndDelete({ _id: req.params.id, companyId: req.user!.companyId });
  if (!route) return notFound(res, "Route");
  res.json({ message: "Route deleted successfully" });
};

// =========================== SCAN HISTORY (admin) ===========================

// GET /api/admin/patrol/scans?siteId=&userId=&checkpointId=&from=&to=&page=&limit=
export const listScans = async (req: AuthRequest, res: Response) => {
  const { siteId, userId, checkpointId, from, to } = req.query as Record<string, string | undefined>;
  for (const [k, v] of Object.entries({ siteId, userId, checkpointId })) {
    if (v !== undefined && !isValidObjectId(v)) return res.status(400).json({ message: `${k} is not valid` });
  }
  if (from !== undefined && !isDateStr(from)) return res.status(400).json({ message: "from must be a date like 2026-01-31" });
  if (to !== undefined && !isDateStr(to)) return res.status(400).json({ message: "to must be a date like 2026-01-31" });

  const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
  const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit)) || 20));
  const filter: Record<string, any> = { companyId: req.user!.companyId };
  if (siteId) filter.siteId = siteId;
  if (userId) filter.userId = userId;
  if (checkpointId) filter.checkpointId = checkpointId;
  if (from || to) {
    filter.scannedAt = {};
    if (from) filter.scannedAt.$gte = zonedTime(from, "00:00"); // whole days in business timezone
    if (to) filter.scannedAt.$lt = zonedTime(addDays(to, 1), "00:00");
  }

  const [scans, total] = await Promise.all([
    ScanLog.find(filter).sort({ scannedAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate("userId", "name phone").populate("checkpointId", "name").populate("siteId", "name"),
    ScanLog.countDocuments(filter),
  ]);
  res.json({ scans, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
};

// =========================== MOBILE (guard) ===========================

// POST /api/mobile/patrol/scan   body: { qrCode, lat, lng, accuracy, isMock?, note?, photoUrl? }
export const scan = async (req: AuthRequest, res: Response) => {
  const b = req.body ?? {};
  if (typeof b.qrCode !== "string" || !b.qrCode.trim()) return res.status(400).json({ message: "qrCode is required" });
  if (b.note !== undefined && (typeof b.note !== "string" || b.note.length > 1000)) return res.status(400).json({ message: "note must be text (max 1000 characters)" });
  if (b.photoUrl !== undefined && (typeof b.photoUrl !== "string" || !/^https?:\/\/\S+$/.test(b.photoUrl))) {
    return res.status(400).json({ message: "photoUrl must be an http(s) link" });
  }

  // location is always required for a patrol scan — that's the proof the guard was there
  const loc = readLocation(b);
  if (typeof loc === "string") return res.status(400).json({ message: loc });
  if (!loc) return res.status(400).json({ message: "Location is required to scan (lat, lng)" });
  if (loc.isMock) return res.status(403).json({ message: "Fake location detected. Turn off mock location apps to scan" });
  if (loc.accuracy === undefined) return res.status(400).json({ message: "accuracy is required to scan" });
  if (loc.accuracy > MAX_GPS_ACCURACY) {
    return res.status(400).json({ message: `GPS signal is weak (±${Math.round(loc.accuracy)} m). Move to an open area and try again` });
  }

  const { userId, companyId } = req.user!;
  const cp = await Checkpoint.findOne({ qrCode: b.qrCode.trim(), companyId, isActive: true });
  if (!cp) return res.status(404).json({ message: "Invalid or inactive QR code" });

  const [me, site, company] = await Promise.all([
    User.findById(userId).select("siteIds"),
    Site.findById(cp.siteId).select("name location radius"),
    Company.findById(companyId).select("modules"),
  ]);
  if (!me?.siteIds?.some((s) => String(s) === String(cp.siteId))) {
    return res.status(403).json({ message: "You are not assigned to this site" });
  }

  // must be on duty (checked in) — only when the company uses attendance
  if (company?.modules?.attendance !== false) {
    const t = todayStr();
    const onDuty = await Attendance.exists({ userId, date: { $in: [t, addDays(t, -1)] }, checkOutTime: { $exists: false } });
    if (!onDuty) return res.status(403).json({ message: "Check in before patrolling" });
  }

  // how close must they be? sticker location + checkpoint radius, else site location + site radius
  const target = cp.lat != null && cp.lng != null
    ? { lat: cp.lat, lng: cp.lng, radius: cp.radius }
    : { lat: site!.location!.coordinates[1]!, lng: site!.location!.coordinates[0]!, radius: site!.radius };
  const distance = Math.round(distanceMeters(loc, target));
  if (distance > target.radius) {
    return res.status(403).json({ message: `You are ${distance} m from ${cp.name}. Move within ${target.radius} m to scan`, distance });
  }

  const log = await ScanLog.create({
    companyId: companyId as string, siteId: cp.siteId, checkpointId: cp._id, userId,
    scannedAt: new Date(), location: loc, distance,
    ...(b.note?.trim() && { note: b.note.trim() }), ...(b.photoUrl && { photoUrl: b.photoUrl }),
  });
  res.status(201).json({ message: `Scanned ${cp.name}`, scan: { id: log._id, checkpoint: cp.name, site: site?.name, scannedAt: log.scannedAt, distance } });
};

// GET /api/mobile/patrol/routes — my patrol routes with this round's progress
export const myRoutes = async (req: AuthRequest, res: Response) => {
  const now = new Date();
  const routes = await PatrolRoute.find({ companyId: req.user!.companyId, userIds: req.user!.userId, isActive: true })
    .populate("siteId", "name").populate("checkpointIds", "name isActive").lean();

  const result = await Promise.all(routes.map(async (r) => {
    const { current, next } = currentAndNextSlot(now, r);
    const checkpoints = (r.checkpointIds as any[]).filter((c) => c.isActive);
    // a checkpoint is done for this round if ANY guard of the route scanned it during the round
    const scans = current
      ? await ScanLog.find({
          checkpointId: { $in: checkpoints.map((c) => c._id) }, userId: { $in: r.userIds },
          scannedAt: { $gte: current.start, $lt: current.end },
        }).populate("userId", "name").sort({ scannedAt: 1 }).lean()
      : [];
    return {
      id: r._id, name: r.name, site: r.siteId, startTime: r.startTime, endTime: r.endTime, intervalMinutes: r.intervalMinutes,
      currentRound: current,
      nextRoundStart: next?.start ?? null,
      checkpoints: checkpoints.map((c) => {
        const s = scans.find((x) => String(x.checkpointId) === String(c._id));
        return { id: c._id, name: c.name, done: !!s, scannedAt: s?.scannedAt ?? null, scannedBy: (s?.userId as any)?.name ?? null };
      }),
    };
  }));
  res.json({ routes: result });
};

// GET /api/mobile/patrol/scans — my scans today
export const myScansToday = async (req: AuthRequest, res: Response) => {
  const t = todayStr();
  const scans = await ScanLog.find({
    userId: req.user!.userId, scannedAt: { $gte: zonedTime(t, "00:00"), $lt: zonedTime(addDays(t, 1), "00:00") },
  }).populate("checkpointId", "name").populate("siteId", "name").sort({ scannedAt: -1 });
  res.json({ scans });
};

