import {Response, Request} from "express";
import { AuthRequest } from "../middleware/auth";
import { getOrCreateBalance } from "../services/leaveBalanceService";
import LeavePolicy from "../models/LeavePolicy";
import LeaveBalance from "../models/LeaveBalance";
import { todayStr } from "../utils/date";

// leave type details the mobile app needs to show names and build the "Apply leave" form
const LEAVE_TYPE_FIELDS = "name isPaid allowHalfDay requiresDocument minimumNoticeDays maximumConsecutiveDays";



export const getLeaveBalance = async (req: AuthRequest, res: Response) => {

    const { companyId, userId } = req.user!;
    const leaveYear = Number(todayStr().slice(0, 4)); // year in business timezone

    const policies = await LeavePolicy.find({ companyId, isActive: true });

    const balances = await Promise.all(
        policies.map((policy) => getOrCreateBalance(companyId!, userId, String(policy._id), leaveYear))
    );

    // replace leaveTypeId (plain id) with the leave type's details, in one query for all balances
    await LeaveBalance.populate(balances, { path: "leaveTypeId", select: LEAVE_TYPE_FIELDS });

    res.json(balances);

}