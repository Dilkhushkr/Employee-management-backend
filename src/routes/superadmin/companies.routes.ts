import { Router } from "express";
import { createCompany, getAdmins } from "../../controllers/companyController";
import { getCompanyModules, updateCompanyModules } from "../../controllers/moduleController";

// 💻 companies + their admins — mounted at /api/superadmin
const router = Router();

router.post("/companies", createCompany);
router.get("/admins", getAdmins); // ?page=&limit=

// which modules a company can use (all ON by default)
router.get("/companies/:id/modules", getCompanyModules);
router.patch("/companies/:id/modules", updateCompanyModules);

export default router;
