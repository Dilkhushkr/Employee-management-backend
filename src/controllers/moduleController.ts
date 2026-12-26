import { Response } from "express";
import { isValidObjectId } from "mongoose";
import Company from "../models/Company";
import { AuthRequest } from "../middleware/auth";

// every module that exists in the system — add a new one here when it's built
export const MODULES = ["attendance", "leave", "payroll", "patrol", "liveTracking"] as const;
export type ModuleName = (typeof MODULES)[number];

// GET /api/superadmin/companies/:id/modules
export const getCompanyModules = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Company not found" });

  const company = await Company.findById(req.params.id).select("name modules");
  if (!company) return res.status(404).json({ message: "Company not found" });

  res.json({ companyId: company._id, name: company.name, modules: company.modules });
};

// PATCH /api/superadmin/companies/:id/modules   body: { "leave": false, "attendance": true }
export const updateCompanyModules = async (req: AuthRequest, res: Response) => {
  const body = req.body ?? {};
  const keys = Object.keys(body);

  if (keys.length === 0) {
    return res.status(400).json({ message: `Send at least one of: ${MODULES.join(", ")}` });
  }
  const unknown = keys.filter((k) => !MODULES.includes(k as ModuleName));
  if (unknown.length) {
    return res.status(400).json({ message: `Unknown module(s): ${unknown.join(", ")}` });
  }
  const notBoolean = keys.filter((k) => typeof body[k] !== "boolean");
  if (notBoolean.length) {
    return res.status(400).json({ message: `Must be true or false: ${notBoolean.join(", ")}` });
  }
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Company not found" });

  // { "modules.leave": false } — changes only the modules sent, keeps the rest
  const updates: Record<string, boolean> = {};
  for (const k of keys) updates[`modules.${k}`] = body[k];

  const company = await Company.findByIdAndUpdate(
    req.params.id,
    { $set: updates },
    { returnDocument: "after" }
  ).select("name modules");

  if (!company) return res.status(404).json({ message: "Company not found" });
  res.json({ companyId: company._id, name: company.name, modules: company.modules });
};
