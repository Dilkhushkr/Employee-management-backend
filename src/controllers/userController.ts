import crypto from "crypto";
import { Response } from "express";
import { isValidObjectId } from "mongoose";
import User from "../models/User";
import Site from "../models/Site";
import Shift from "../models/Shift";
import { AuthRequest } from "../middleware/auth";
import { isDateStr } from "../utils/date";

// joinDate "YYYY-MM-DD" and monthlySalary (number ≥ 0) — returns an error message or null
const checkJoinAndSalary = (joinDate: unknown, monthlySalary: unknown): string | null => {
  if (joinDate !== undefined && joinDate !== null && !isDateStr(joinDate)) return "joinDate must be a date like 2026-01-31";
  if (monthlySalary !== undefined && monthlySalary !== null &&
      (typeof monthlySalary !== "number" || !Number.isFinite(monthlySalary) || monthlySalary < 0)) {
    return "monthlySalary must be a number (0 or more)";
  }
  return null;
};

const USER_FIELDS = "name phone email designation department joinDate monthlySalary siteIds shiftId createdAt";

// Create user — only admin can create users, and only for their own company

export const createUser = async (req: AuthRequest, res: Response) => {
  const { name, phone, designation, department, joinDate, monthlySalary } = req.body;
  if (!name) {
    return res.status(400).json({ message: "name is required" });
  }
  const invalid = checkJoinAndSalary(joinDate, monthlySalary);
  if (invalid) return res.status(400).json({ message: invalid });

  const loginCode = crypto.randomInt(100000, 999999).toString();

  const user = await User.create({
    companyId: req.user!.companyId,
    name,
    phone: phone?.trim() || undefined, // "" → not saved, so it never collides with other "no phone" users
    loginCode,
    designation,
    department,
    ...(joinDate && { joinDate }),
    ...(typeof monthlySalary === "number" && { monthlySalary }),
    role: "user",
  });

  // loginCode is the employee's only credential — give it to them, this is the only time it's returned
  res.status(201).json({
    user: { id: user._id, name: user.name, phone: user.phone, designation: user.designation, department: user.department, joinDate: user.joinDate, monthlySalary: user.monthlySalary, role: user.role },
    loginCode,
  });
};



// get user profile — only admin can get users, and only for their own company
export const getUsers = async (req: AuthRequest, res: Response) => {
  const users = await User.find({ companyId: req.user!.companyId, role: "user" })
    .select(USER_FIELDS)
    .populate("siteIds", "name") // siteIds: [{ _id, name }]
    .populate("shiftId", "name startTime endTime"); // shiftId: { _id, name, startTime, endTime } or missing

  res.json({ users });
};

// update the user details — only admin can update users, and only for their own company


export const updateUser = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "User not found" });
  const { name, phone, designation, department, joinDate, monthlySalary } = req.body;
  const invalid = checkJoinAndSalary(joinDate, monthlySalary);
  if (invalid) return res.status(400).json({ message: invalid });
  const updates: Record<string, string | number> = {};
  const removes: Record<string, ""> = {};
  if(name !== undefined) updates.name = name;
  if(designation !== undefined) updates.designation = designation;
  if(department !== undefined) updates.department = department;
  if(joinDate === null) removes.joinDate = "";
  else if(joinDate !== undefined) updates.joinDate = joinDate;
  if(monthlySalary === null) removes.monthlySalary = "";
  else if(monthlySalary !== undefined) updates.monthlySalary = monthlySalary;
  if(phone !== undefined) {
    const cleanPhone = String(phone).trim();
    if (cleanPhone) updates.phone = cleanPhone;
    else removes.phone = ""; // empty phone → remove the field instead of saving ""
  }

  const user = await User.findOneAndUpdate(
    { _id: req.params.id, companyId: req.user!.companyId, role: "user" },
    { $set: updates, $unset: removes },
    { returnDocument: "after" }
  ).select(USER_FIELDS);

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  res.json({ user });

}


// delete user — only admin can delete users, and only for their own company

export const deleteUser = async (req: AuthRequest, res: Response) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "User not found" });

  const user = await User.findOneAndDelete({ _id: req.params.id, companyId: req.user!.companyId, role: "user" });
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }
  res.status(200).json({ message: "User deleted successfully" });
}


export const resetLoginCode = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    return res.status(404).json({ message: "User not found" });
  }

  const loginCode = crypto.randomInt(100000, 999999).toString();

  const user = await User.findOneAndUpdate(
    { _id: id, companyId: req.user!.companyId, role: "user" },
    { $set: { loginCode } },
    { returnDocument: "after" }
  );

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  res.json({ message: "Login code reset", loginCode });
};


// PUT /api/admin/users/:id/sites   body: { siteIds: ["...", "..."] }
// replaces the employee's sites with this list ([] = remove from all sites)
export const assignSites = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) return res.status(404).json({ message: "User not found" });

  const { siteIds } = req.body ?? {};
  if (!Array.isArray(siteIds)) {
    return res.status(400).json({ message: "siteIds must be a list, e.g. [\"siteId1\", \"siteId2\"]" });
  }
  const uniqueIds = [...new Set(siteIds.map(String))];
  if (uniqueIds.some((s) => !isValidObjectId(s))) {
    return res.status(400).json({ message: "siteIds contains an invalid id" });
  }

  // every site must exist AND belong to the admin's own company
  const found = await Site.countDocuments({ _id: { $in: uniqueIds }, companyId: req.user!.companyId });
  if (found !== uniqueIds.length) {
    return res.status(400).json({ message: "One or more sites not found in your company" });
  }

  const user = await User.findOneAndUpdate(
    { _id: id, companyId: req.user!.companyId, role: "user" },
    { $set: { siteIds: uniqueIds } },
    { returnDocument: "after" }
  )
    .select("name siteIds")
    .populate("siteIds", "name");

  if (!user) return res.status(404).json({ message: "User not found" });
  res.json({ user });
};

// PUT /api/admin/users/:id/shift   body: { shiftId: "..." }  or  { shiftId: null } to remove
export const assignShift = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) return res.status(404).json({ message: "User not found" });

  const { shiftId } = req.body ?? {};
  if (shiftId === undefined) return res.status(400).json({ message: "shiftId is required (or null to remove)" });

  if (shiftId !== null) {
    if (!isValidObjectId(shiftId)) return res.status(400).json({ message: "shiftId is not valid" });
    const exists = await Shift.exists({ _id: shiftId, companyId: req.user!.companyId });
    if (!exists) return res.status(400).json({ message: "Shift not found in your company" });
  }

  const user = await User.findOneAndUpdate(
    { _id: id, companyId: req.user!.companyId, role: "user" },
    shiftId === null ? { $unset: { shiftId: "" } } : { $set: { shiftId } },
    { returnDocument: "after" }
  )
    .select("name shiftId")
    .populate("shiftId", "name startTime endTime");

  if (!user) return res.status(404).json({ message: "User not found" });
  res.json({ user });
};
