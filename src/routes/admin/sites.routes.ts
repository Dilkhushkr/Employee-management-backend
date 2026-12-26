import { Router } from "express";
import { createSite, getSites, getSite, updateSite, deleteSite } from "../../controllers/siteController";

// 💻 office / site locations for geofence — mounted at /api/admin/sites
const router = Router();

router.post("/", createSite);
router.get("/", getSites);
router.get("/:id", getSite);
router.put("/:id", updateSite);
router.delete("/:id", deleteSite);

export default router;
