import { Router } from "express";
import { protect, requireRole } from "../../middleware/auth";
import { requireModule } from "../../middleware/requireModule";
import usersRoutes from "./users.routes";
import attendanceRoutes from "./attendance.routes";
import leaveRoutes from "./leave.routes";
import settingsRoutes from "./settings.routes";
import sitesRoutes from "./sites.routes";
import shiftsRoutes from "./shifts.routes";
import payrollRoutes from "./payroll.routes";
import patrolRoutes from "./patrol.routes";
import alertsRoutes from "./alerts.routes";
import trackingRoutes from "./tracking.routes";

// 💻 WEB DASHBOARD (company admin) — everything under /api/admin
const router = Router();

// one guard for every admin API: must be logged in as a company admin
router.use(protect, requireRole("admin"));

router.use("/users", usersRoutes);
router.use("/attendance", requireModule("attendance"), attendanceRoutes);
router.use("/leave", requireModule("leave"), leaveRoutes);
router.use("/settings", settingsRoutes);
router.use("/sites", requireModule("attendance"), sitesRoutes); // sites are part of attendance (geofence)
router.use("/shifts", requireModule("attendance"), shiftsRoutes); // office timings
router.use("/payroll", requireModule("payroll"), payrollRoutes); // monthly salary
router.use("/patrol", requireModule("patrol"), patrolRoutes); // QR checkpoints, routes, scans
router.use("/alerts", alertsRoutes); // missed checkpoints, SOS …
router.use("/tracking", requireModule("liveTracking"), trackingRoutes); // live map + path history

export default router;
