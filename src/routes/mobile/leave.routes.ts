import { Router } from "express";
import { getLeaveBalance } from "../../controllers/leaveBalanceController";
import { createLeaveRequest, listLeaveRequests, cancelLeaveRequest } from "../../controllers/leaveRequestController";

// 📱 employee leave — mounted at /api/mobile/leave
const router = Router();

router.get("/balances", getLeaveBalance);
router.get("/requests", listLeaveRequests); // employee sees only their own
router.post("/requests", createLeaveRequest);
router.patch("/requests/:id/cancel", cancelLeaveRequest);

export default router;
