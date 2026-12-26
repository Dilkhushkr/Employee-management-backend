import { Router } from "express";
import {
  createCheckpoint, listCheckpoints, getCheckpoint, updateCheckpoint, regenerateQr, deleteCheckpoint,
  createRoute, listRoutes, getRoute, updateRoute, deleteRoute, listScans,
} from "../../controllers/patrolController";

// 💻 guard patrol — mounted at /api/admin/patrol (patrol module)
const router = Router();

// QR checkpoints inside a site
router.post("/checkpoints", createCheckpoint);
router.get("/checkpoints", listCheckpoints); // ?siteId=
router.get("/checkpoints/:id", getCheckpoint);
router.put("/checkpoints/:id", updateCheckpoint);
router.post("/checkpoints/:id/regenerate-qr", regenerateQr);
router.delete("/checkpoints/:id", deleteCheckpoint);

// patrol routes: which checkpoints, which guards, how often
router.post("/routes", createRoute);
router.get("/routes", listRoutes); // ?siteId=
router.get("/routes/:id", getRoute);
router.put("/routes/:id", updateRoute);
router.delete("/routes/:id", deleteRoute);

// scan history
router.get("/scans", listScans); // ?siteId=&userId=&checkpointId=&from=&to=&page=&limit=

export default router;
