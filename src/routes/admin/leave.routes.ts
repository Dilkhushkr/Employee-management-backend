import { Router } from "express";
import { createLeavePolicy, getLeavePolicies, updateLeavePolicy, deleteLeavePolicy } from "../../controllers/leavePolicyController";
import { listLeaveRequests, approveLeaveRequest, rejectLeaveRequest } from "../../controllers/leaveRequestController";

// 💻 leave types + leave requests — mounted at /api/admin/leave
const router = Router();

// leave types (policies)
router.post("/types", createLeavePolicy);
router.get("/types", getLeavePolicies);
router.put("/types/:id", updateLeavePolicy);
router.delete("/types/:id", deleteLeavePolicy);

// leave requests
router.get("/requests", listLeaveRequests); // admin sees all requests in their company
router.patch("/requests/:id/approve", approveLeaveRequest);
router.patch("/requests/:id/reject", rejectLeaveRequest);

export default router;
