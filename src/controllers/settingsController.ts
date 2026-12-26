import { Response } from "express";
import Company from "../models/Company";
import { AuthRequest } from "../middleware/auth";

// ---------- ADMIN ----------

// GET /api/admin/settings — own company only
// modules = what superadmin allowed (read-only here), settings = what admin can change
// old companies have nothing saved → Mongoose fills in the defaults
export const getMySettings = async (req: AuthRequest, res: Response) => {
  const company = await Company.findById(req.user!.companyId).select("modules settings");
  if (!company) return res.status(404).json({ message: "Company not found" });
  res.json({ modules: company.modules, settings: company.settings });
};

// PATCH /api/admin/settings
// body: { geofence?: { enabled: boolean }, tracking?: { intervalMinutes: 1-60 } }  (send one or both)
// (the geofence radius is set on each site — see siteController)
const isPlainObject = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);

export const updateMySettings = async (req: AuthRequest, res: Response) => {
  const { geofence, tracking, ...rest } = req.body ?? {};

  const unknown = Object.keys(rest);
  if (unknown.length) {
    return res.status(400).json({ message: `Unknown setting(s): ${unknown.join(", ")}` });
  }
  if (geofence === undefined && tracking === undefined) {
    return res.status(400).json({ message: "Send geofence: { enabled } and/or tracking: { intervalMinutes }" });
  }

  const updates: Record<string, boolean | number> = {};

  if (geofence !== undefined) {
    if (!isPlainObject(geofence)) return res.status(400).json({ message: "geofence must be { enabled: true | false }" });
    const { enabled, ...extra } = geofence;
    if (Object.keys(extra).length) {
      return res.status(400).json({ message: `Unknown geofence field(s): ${Object.keys(extra).join(", ")}` });
    }
    if (typeof enabled !== "boolean") {
      return res.status(400).json({ message: "geofence.enabled must be true or false" });
    }
    updates["settings.geofence.enabled"] = enabled;
  }

  if (tracking !== undefined) {
    if (!isPlainObject(tracking)) return res.status(400).json({ message: "tracking must be { intervalMinutes }" });
    const { intervalMinutes, ...extra } = tracking;
    if (Object.keys(extra).length) {
      return res.status(400).json({ message: `Unknown tracking field(s): ${Object.keys(extra).join(", ")}` });
    }
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 60) {
      return res.status(400).json({ message: "tracking.intervalMinutes must be a whole number between 1 and 60" });
    }
    updates["settings.tracking.intervalMinutes"] = intervalMinutes;
  }

  const company = await Company.findByIdAndUpdate(
    req.user!.companyId,
    { $set: updates },
    { returnDocument: "after" }
  ).select("settings");

  if (!company) return res.status(404).json({ message: "Company not found" });
  res.json({ settings: company.settings });
};

// ---------- MOBILE ----------

// GET /api/mobile/settings — app uses this to know which screens to show and if location is needed
export const getMobileSettings = async (req: AuthRequest, res: Response) => {
  const company = await Company.findById(req.user!.companyId).select("modules settings");
  if (!company) return res.status(404).json({ message: "Company not found" });
  res.json({ modules: company.modules, settings: company.settings });
};
