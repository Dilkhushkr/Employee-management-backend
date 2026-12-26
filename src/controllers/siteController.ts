import { Response } from "express";
import { isValidObjectId } from "mongoose";
import Site from "../models/Site";
import User from "../models/User";
import { AuthRequest } from "../middleware/auth";

const RADIUS = { min: 10, max: 5000 }; // meters

// DB stores [lng, lat]; the API speaks plain lat / lng so the frontend never deals with the order
const toResponse = (site: any) => ({
  id: site._id,
  name: site.name,
  address: site.address,
  lat: site.location.coordinates[1],
  lng: site.location.coordinates[0],
  radius: site.radius,
  isActive: site.isActive,
  createdAt: site.createdAt,
  updatedAt: site.updatedAt,
});

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// checks the fields that were sent; returns an error message or null
const validate = (body: any, creating: boolean): string | null => {
  const { name, address, lat, lng, radius, isActive } = body;

  if (creating && (!name || !String(name).trim())) return "name is required";
  if (!creating && name !== undefined && !String(name).trim()) return "name can't be empty";
  if (address !== undefined && typeof address !== "string") return "address must be text";

  if (creating && (lat === undefined || lng === undefined)) return "lat and lng are required";
  if ((lat === undefined) !== (lng === undefined)) return "send lat and lng together";
  if (lat !== undefined && (!isNum(lat) || lat < -90 || lat > 90)) return "lat must be a number between -90 and 90";
  if (lng !== undefined && (!isNum(lng) || lng < -180 || lng > 180)) return "lng must be a number between -180 and 180";

  if (radius !== undefined && (!isNum(radius) || radius < RADIUS.min || radius > RADIUS.max)) {
    return `radius must be a number between ${RADIUS.min} and ${RADIUS.max}`;
  }
  if (isActive !== undefined && typeof isActive !== "boolean") return "isActive must be true or false";
  return null;
};

// POST /api/admin/sites   body: { name, address?, lat, lng, radius? }
export const createSite = async (req: AuthRequest, res: Response) => {
  const error = validate(req.body ?? {}, true);
  if (error) return res.status(400).json({ message: error });

  const { name, address, lat, lng, radius } = req.body;
  const site = await Site.create({
    companyId: req.user!.companyId as string, // admins always have a company (only superadmin has null)
    name: String(name).trim(),
    address,
    location: { type: "Point", coordinates: [lng, lat] }, // lng first!
    radius,
  });

  res.status(201).json({ site: toResponse(site) });
};

// GET /api/admin/sites — all sites of the admin's company, newest first
export const getSites = async (req: AuthRequest, res: Response) => {
  const sites = await Site.find({ companyId: req.user!.companyId }).sort({ createdAt: -1 });
  res.json({ sites: sites.map(toResponse) });
};

// GET /api/admin/sites/:id
export const getSite = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Site not found" });

  const site = await Site.findOne({ _id: req.params.id, companyId: req.user!.companyId });
  if (!site) return res.status(404).json({ message: "Site not found" });
  res.json({ site: toResponse(site) });
};

// PUT /api/admin/sites/:id   body: any of { name, address, lat+lng, radius, isActive }
export const updateSite = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Site not found" });

  const error = validate(req.body ?? {}, false);
  if (error) return res.status(400).json({ message: error });

  const { name, address, lat, lng, radius, isActive } = req.body ?? {};
  const updates: Record<string, unknown> = {};
  if (name !== undefined) updates.name = String(name).trim();
  if (address !== undefined) updates.address = address;
  if (lat !== undefined) updates["location.coordinates"] = [lng, lat];
  if (radius !== undefined) updates.radius = radius;
  if (isActive !== undefined) updates.isActive = isActive;

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ message: "Send at least one of: name, address, lat+lng, radius, isActive" });
  }

  const site = await Site.findOneAndUpdate(
    { _id: req.params.id, companyId: req.user!.companyId },
    { $set: updates },
    { returnDocument: "after" }
  );
  if (!site) return res.status(404).json({ message: "Site not found" });
  res.json({ site: toResponse(site) });
};

// DELETE /api/admin/sites/:id
export const deleteSite = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Site not found" });

  const site = await Site.findOneAndDelete({ _id: req.params.id, companyId: req.user!.companyId });
  if (!site) return res.status(404).json({ message: "Site not found" });

  // un-assign the deleted site from every employee who had it
  await User.updateMany({ companyId: req.user!.companyId, siteIds: site._id }, { $pull: { siteIds: site._id } });
  res.json({ message: "Site deleted successfully" });
};

// GET /api/mobile/sites — the employee's own assigned, active sites (app shows "check in at: Head Office")
export const getMySites = async (req: AuthRequest, res: Response) => {
  const me = await User.findById(req.user!.userId).select("siteIds");
  const sites = await Site.find({ _id: { $in: me?.siteIds ?? [] }, companyId: req.user!.companyId, isActive: true });
  res.json({ sites: sites.map(toResponse) });
};
