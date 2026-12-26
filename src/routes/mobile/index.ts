import { Router } from "express";
import { protect, requireRole } from "../../middleware/auth";
import { requireModule } from "../../middleware/requireModule";
import attendanceRoutes from "./attendance.routes";
import leaveRoutes from "./leave.routes";
import patrolRoutes from "./patrol.routes";
import { getMobileSettings } from "../../controllers/settingsController";
import { getMySites } from "../../controllers/siteController";
import { getMyShift } from "../../controllers/shiftController";
import { myPayslips } from "../../controllers/payrollController";
import { uploadPings, sos } from "../../controllers/trackingController";

// 📱 MOBILE APP (employees) — everything under /api/mobile
const router = Router();

// one guard for every mobile API: must be logged in as an employee
router.use(protect, requireRole("user"));

router.use("/attendance", requireModule("attendance"), attendanceRoutes);
router.use("/leave", requireModule("leave"), leaveRoutes);
router.use("/patrol", requireModule("patrol"), patrolRoutes);
router.get("/sites", requireModule("attendance"), getMySites); // my assigned check-in locations
router.get("/shift", requireModule("attendance"), getMyShift); // my office timing
router.get("/payroll", requireModule("payroll"), myPayslips); // my payslips (finalized / paid)
router.post("/tracking/pings", requireModule("liveTracking"), uploadPings); // batch of GPS points while on duty
router.post("/sos", sos); // emergency button — always available
router.get("/settings", getMobileSettings); // modules on/off + geofence → app knows what to show

export default router;
