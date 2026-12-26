import { Router } from "express";
import { liveMap, history } from "../../controllers/trackingController";

// 💻 live tracking — mounted at /api/admin/tracking (liveTracking module)
const router = Router();

router.get("/live", liveMap); // everyone on duty + last location
router.get("/history", history); // ?userId=&date= — one employee's path for a day

export default router;
