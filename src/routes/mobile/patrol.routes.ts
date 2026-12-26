import { Router } from "express";
import { scan, myRoutes, myScansToday } from "../../controllers/patrolController";

// 📱 guard patrol — mounted at /api/mobile/patrol (patrol module)
const router = Router();

router.post("/scan", scan); // { qrCode, lat, lng, accuracy, isMock?, note?, photoUrl? }
router.get("/routes", myRoutes); // my routes + this round's progress
router.get("/scans", myScansToday); // my scans today

export default router;
