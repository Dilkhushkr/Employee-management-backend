import { Router } from "express";
import { listAlerts, resolveAlert } from "../../controllers/alertController";

// 💻 alerts (missed patrol checkpoints, SOS, …) — mounted at /api/admin/alerts
const router = Router();

router.get("/", listAlerts); // ?status=open|resolved&type=&page=&limit=
router.patch("/:id/resolve", resolveAlert); // { note? }

export default router;
