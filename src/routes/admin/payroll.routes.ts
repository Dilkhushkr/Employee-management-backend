import { Router } from "express";
import { generate, list, getOne, adjust, finalize, markPaid } from "../../controllers/payrollController";

// 💻 monthly salary — mounted at /api/admin/payroll (payroll module)
const router = Router();

router.post("/generate", generate); // { month: "2026-11" } — create / refresh drafts
router.get("/", list); // ?month=2026-11&format=csv
router.get("/:id", getOne);
router.patch("/:id", adjust); // { adjustmentAmount, adjustmentReason } — drafts only
router.post("/:id/finalize", finalize); // lock + show to employee
router.post("/:id/mark-paid", markPaid); // { paymentReference }

export default router;
