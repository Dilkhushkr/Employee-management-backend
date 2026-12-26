import { Router } from "express";
import { createUser, getUsers, updateUser, deleteUser, resetLoginCode, assignSites, assignShift } from "../../controllers/userController";
import { requireModule } from "../../middleware/requireModule";

// 💻 manage employees — mounted at /api/admin/users
const router = Router();

router.post("/", createUser);
router.get("/", getUsers);
router.put("/:id", updateUser);
router.delete("/:id", deleteUser);
router.post("/:id/reset-code", resetLoginCode); // employee forgot or leaked their code
router.put("/:id/sites", requireModule("attendance"), assignSites); // which offices this employee checks in at
router.put("/:id/shift", requireModule("attendance"), assignShift); // office timing for late / early leave

export default router;
