import { Router } from "express";
import { protect, requireRole } from "../../middleware/auth";
import companiesRoutes from "./companies.routes";

// 💻 WEB DASHBOARD (platform owner) — everything under /api/superadmin
const router = Router();

// one guard for every superadmin API
router.use(protect, requireRole("superadmin"));

router.use("/", companiesRoutes);

export default router;
