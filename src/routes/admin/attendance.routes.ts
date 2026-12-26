import { Router } from "express";
import { getAllAttendance, getDailyOverview, getMonthlyReport } from "../../controllers/attendanceController";

// 💻 company attendance — mounted at /api/admin/attendance
const router = Router();

router.get("/", getAllAttendance); // ?from=&to=&userId=&siteId=
router.get("/report", getMonthlyReport); // ?month=YYYY-MM&userId=&format=csv — monthly totals per employee
router.get("/overview", getDailyOverview); // ?date=YYYY-MM-DD (default today) — dashboard totals + per site + per employee

export default router;
