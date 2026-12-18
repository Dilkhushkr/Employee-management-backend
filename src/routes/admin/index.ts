import { Router } from "express";
import { protect, requireRole } from "../../middleware/auth";
import usersRoutes from "./users.routes";
import attendanceRoutes from "./attendance.routes";
import leaveRoutes from "./leave.routes";

// 💻 WEB DASHBOARD (company admin) — everything under /api/admin
const router = Router();

// one guard for every admin API: must be logged in as a company admin
router.use(protect, requireRole("admin"));

router.use("/users", usersRoutes);
router.use("/attendance", attendanceRoutes);
router.use("/leave", leaveRoutes);

export default router;
