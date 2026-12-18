import { Router } from "express";
import { checkIn, checkOut, getMyAttendance } from "../../controllers/attendanceController";

// 📱 employee attendance — mounted at /api/mobile/attendance
const router = Router();

router.post("/check-in", checkIn);
router.post("/check-out", checkOut);
router.get("/", getMyAttendance); // ?date=YYYY-MM-DD (default: today)

export default router;
