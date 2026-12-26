import { Router } from "express";
import { createShift, getShifts, getShift, updateShift, deleteShift } from "../../controllers/shiftController";

// 💻 office timings (late / early-leave / working days) — mounted at /api/admin/shifts
const router = Router();

router.post("/", createShift);
router.get("/", getShifts);
router.get("/:id", getShift);
router.put("/:id", updateShift);
router.delete("/:id", deleteShift);

export default router;
