import { Response } from "express";
import { isValidObjectId } from "mongoose";
import Shift from "../models/Shift";
import User from "../models/User";
import { AuthRequest } from "../middleware/auth";
import { isTimeStr } from "../utils/date";
import { isOvernight } from "../utils/shift";

const toResponse = (s: any) => ({
  id: s._id,
  name: s.name,
  startTime: s.startTime,
  endTime: s.endTime,
  overnight: isOvernight(s), // true → ends the next day
  graceMinutes: s.graceMinutes,
  workingDays: s.workingDays, // 0 = Sun … 6 = Sat
  isActive: s.isActive,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

// checks the fields that were sent; returns an error message or null
const validate = (body: any, creating: boolean): string | null => {
  const { name, startTime, endTime, graceMinutes, workingDays, isActive } = body;
  if (creating && (!name || !String(name).trim())) return "name is required";
  if (!creating && name !== undefined && !String(name).trim()) return "name can't be empty";
  if (creating && (startTime === undefined || endTime === undefined)) return "startTime and endTime are required";
  if (startTime !== undefined && !isTimeStr(startTime)) return "startTime must be like 09:00 (24-hour)";
  if (endTime !== undefined && !isTimeStr(endTime)) return "endTime must be like 18:00 (24-hour)";
  if (startTime !== undefined && endTime !== undefined && startTime === endTime) return "startTime and endTime can't be the same";
  if (graceMinutes !== undefined && (!Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > 240)) {
    return "graceMinutes must be a whole number between 0 and 240";
  }
  if (workingDays !== undefined) {
    if (!Array.isArray(workingDays) || workingDays.length === 0) return "workingDays must be a non-empty list, e.g. [1,2,3,4,5]";
    if (workingDays.some((d: unknown) => !Number.isInteger(d) || (d as number) < 0 || (d as number) > 6)) {
      return "workingDays values must be 0 (Sun) to 6 (Sat)";
    }
  }
  if (isActive !== undefined && typeof isActive !== "boolean") return "isActive must be true or false";
  return null;
};

// POST /api/admin/shifts   body: { name, startTime, endTime, graceMinutes?, workingDays? }
export const createShift = async (req: AuthRequest, res: Response) => {
  const error = validate(req.body ?? {}, true);
  if (error) return res.status(400).json({ message: error });

  const { name, startTime, endTime, graceMinutes, workingDays } = req.body;
  const shift = await Shift.create({
    companyId: req.user!.companyId as string,
    name: String(name).trim(),
    startTime,
    endTime,
    graceMinutes,
    workingDays: workingDays && [...new Set(workingDays as number[])].sort(),
  });
  res.status(201).json({ shift: toResponse(shift) });
};

// GET /api/admin/shifts
export const getShifts = async (req: AuthRequest, res: Response) => {
  const shifts = await Shift.find({ companyId: req.user!.companyId }).sort({ startTime: 1 });
  res.json({ shifts: shifts.map(toResponse) });
};

// GET /api/admin/shifts/:id
export const getShift = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Shift not found" });
  const shift = await Shift.findOne({ _id: req.params.id, companyId: req.user!.companyId });
  if (!shift) return res.status(404).json({ message: "Shift not found" });
  res.json({ shift: toResponse(shift) });
};

// PUT /api/admin/shifts/:id   body: any of the create fields + isActive
export const updateShift = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Shift not found" });
  const error = validate(req.body ?? {}, false);
  if (error) return res.status(400).json({ message: error });

  const { name, startTime, endTime, graceMinutes, workingDays, isActive } = req.body ?? {};
  const updates: Record<string, unknown> = {};
  if (name !== undefined) updates.name = String(name).trim();
  if (startTime !== undefined) updates.startTime = startTime;
  if (endTime !== undefined) updates.endTime = endTime;
  if (graceMinutes !== undefined) updates.graceMinutes = graceMinutes;
  if (workingDays !== undefined) updates.workingDays = [...new Set(workingDays as number[])].sort();
  if (isActive !== undefined) updates.isActive = isActive;
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ message: "Send at least one of: name, startTime, endTime, graceMinutes, workingDays, isActive" });
  }

  // only one of start/end sent → make sure it doesn't become equal to the stored other one
  const current = await Shift.findOne({ _id: req.params.id, companyId: req.user!.companyId });
  if (!current) return res.status(404).json({ message: "Shift not found" });
  if ((startTime ?? current.startTime) === (endTime ?? current.endTime)) {
    return res.status(400).json({ message: "startTime and endTime can't be the same" });
  }

  current.set(updates);
  await current.save();
  res.json({ shift: toResponse(current) });
};

// DELETE /api/admin/shifts/:id — employees on this shift become "no shift"
// (old attendance keeps its own copy of the shift times, so history doesn't change)
export const deleteShift = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Shift not found" });
  const shift = await Shift.findOneAndDelete({ _id: req.params.id, companyId: req.user!.companyId });
  if (!shift) return res.status(404).json({ message: "Shift not found" });

  await User.updateMany({ companyId: req.user!.companyId, shiftId: shift._id }, { $unset: { shiftId: "" } });
  res.json({ message: "Shift deleted successfully" });
};

// GET /api/mobile/shift — the employee's own shift (null if none)
export const getMyShift = async (req: AuthRequest, res: Response) => {
  const me = await User.findById(req.user!.userId).select("shiftId");
  const shift = me?.shiftId
    ? await Shift.findOne({ _id: me.shiftId, companyId: req.user!.companyId, isActive: true })
    : null;
  res.json({ shift: shift ? toResponse(shift) : null });
};
