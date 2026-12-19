import { Router } from "express";
import { createUser, getUsers, updateUser, deleteUser, resetLoginCode } from "../../controllers/userController";

// 💻 manage employees — mounted at /api/admin/users
const router = Router();

router.post("/", createUser);
router.get("/", getUsers);
router.put("/:id", updateUser);
router.delete("/:id", deleteUser);
router.post("/:id/reset-code", resetLoginCode); // employee forgot or leaked their code

export default router;
