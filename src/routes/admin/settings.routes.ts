import { Router } from "express";
import { getMySettings, updateMySettings } from "../../controllers/settingsController";

// 💻 company settings — mounted at /api/admin/settings
// admin turns geofence on/off (radius is per site → /api/admin/sites)
const router = Router();

router.get("/", getMySettings);
router.patch("/", updateMySettings);

export default router;
