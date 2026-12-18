import { Router } from "express";
import { getAllAttendance } from "../../controllers/attendanceController";

// 💻 company attendance — mounted at /api/admin/attendance
const router = Router();

router.get("/", getAllAttendance); // ?from=&to=&userId=

export default router;
