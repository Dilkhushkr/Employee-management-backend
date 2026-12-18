import { Router } from "express";
import { createCompany, getAdmins } from "../../controllers/companyController";

// 💻 companies + their admins — mounted at /api/superadmin
const router = Router();

router.post("/companies", createCompany);
router.get("/admins", getAdmins); // ?page=&limit=

export default router;
