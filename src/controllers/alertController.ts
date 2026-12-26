import { Response } from "express";
import { isValidObjectId } from "mongoose";
import Alert from "../models/Alert";
import { AuthRequest } from "../middleware/auth";

const TYPES = ["missed_checkpoint", "sos", "geofence_exit"];

// GET /api/admin/alerts?status=open&type=sos&page=&limit=
export const listAlerts = async (req: AuthRequest, res: Response) => {
  const { status, type } = req.query as { status?: string; type?: string };
  if (status !== undefined && status !== "open" && status !== "resolved") return res.status(400).json({ message: "status must be open or resolved" });
  if (type !== undefined && !TYPES.includes(type)) return res.status(400).json({ message: `type must be one of: ${TYPES.join(", ")}` });

  const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
  const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit)) || 20));
  const filter: Record<string, unknown> = { companyId: req.user!.companyId };
  if (status) filter.status = status;
  if (type) filter.type = type;

  const [alerts, total, open] = await Promise.all([
    Alert.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate("siteId", "name").populate("userId", "name phone").populate("routeId", "name").populate("checkpointId", "name"),
    Alert.countDocuments(filter),
    Alert.countDocuments({ companyId: req.user!.companyId, status: "open" }), // for the 🔔 badge
  ]);
  res.json({ alerts, openCount: open, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
};

// PATCH /api/admin/alerts/:id/resolve   body: { note? }
export const resolveAlert = async (req: AuthRequest, res: Response) => {
  const { note } = req.body ?? {};
  if (note !== undefined && typeof note !== "string") return res.status(400).json({ message: "note must be text" });
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Alert not found" });

  const alert = await Alert.findOne({ _id: req.params.id, companyId: req.user!.companyId });
  if (!alert) return res.status(404).json({ message: "Alert not found" });
  if (alert.status === "resolved") return res.status(400).json({ message: "Alert is already resolved" });

  alert.status = "resolved";
  alert.resolvedAt = new Date();
  alert.set("resolvedBy", req.user!.userId);
  if (note?.trim()) alert.resolutionNote = note.trim();
  await alert.save();
  res.json({ alert });
};
