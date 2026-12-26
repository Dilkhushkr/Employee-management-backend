import { Response, NextFunction } from "express";
import Company from "../models/Company";
import { AuthRequest } from "./auth";
import type { ModuleName } from "../controllers/moduleController";

// Blocks a route when the user's company has this module turned OFF by the superadmin.
// Use after protect:  router.use("/leave", requireModule("leave"), leaveRoutes)
export const requireModule = (name: ModuleName) => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const company = await Company.findById(req.user?.companyId).select("modules");
    if (!company?.modules?.[name]) {
      return res.status(403).json({ message: `The ${name} module is not enabled for your company` });
    }
    next();
  };
};
