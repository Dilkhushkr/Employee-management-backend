import { Router } from "express";
import { protect, requireRole } from "../../middleware/auth";
import attendanceRoutes from "./attendance.routes";
import leaveRoutes from "./leave.routes";

// 📱 MOBILE APP (employees) — everything under /api/mobile
const router = Router();

// one guard for every mobile API: must be logged in as an employee
router.use(protect, requireRole("user"));

router.use("/attendance", attendanceRoutes);
router.use("/leave", leaveRoutes);

export default router;
