import PatrolRoute from "../models/PatrolRoute";
import ScanLog from "../models/ScanLog";
import Alert from "../models/Alert";
import Company from "../models/Company";
import "../models/Checkpoint"; // registers the model used by populate("checkpointIds")
import { recentSlots } from "../utils/patrol";

// Looks at every patrol round that ENDED in the last 24 hours and raises one "missed_checkpoint"
// alert per checkpoint nobody scanned in that round. Safe to run again and again: the unique index
// on Alert (routeId + checkpointId + slotStart) means a round never alerts twice.
export const checkMissedPatrols = async (now = new Date()) => {
  const disabled = await Company.find({ "modules.patrol": false }).distinct("_id");
  const routes = await PatrolRoute.find({ isActive: true, companyId: { $nin: disabled }, "checkpointIds.0": { $exists: true } })
    .populate("checkpointIds", "name isActive").lean();

  let created = 0;
  for (const r of routes) {
    // rounds that are over, ended within 24h, and started after the route was created
    const slots = recentSlots(now, r).filter((s) =>
      s.end <= now && now.getTime() - s.end.getTime() < 24 * 60 * 60 * 1000 && s.start >= (r.createdAt as Date)
    );
    if (!slots.length) continue;

    const checkpoints = (r.checkpointIds as any[]).filter((c) => c.isActive);
    const scans = await ScanLog.find({
      checkpointId: { $in: checkpoints.map((c) => c._id) },
      scannedAt: { $gte: slots[0]!.start, $lt: slots[slots.length - 1]!.end },
    }).select("checkpointId scannedAt").lean();

    for (const slot of slots) {
      for (const c of checkpoints) {
        const done = scans.some((s) => String(s.checkpointId) === String(c._id) && s.scannedAt >= slot.start && s.scannedAt < slot.end);
        if (done) continue;
        const result = await Alert.updateOne(
          { type: "missed_checkpoint", routeId: r._id, checkpointId: c._id, slotStart: slot.start },
          {
            $setOnInsert: {
              companyId: r.companyId, siteId: r.siteId,
              message: `${c.name} was not scanned on patrol "${r.name}" (round starting ${slot.start.toISOString()})`,
              status: "open",
            },
          },
          { upsert: true }
        );
        if (result.upsertedCount) created++;
      }
    }
  }
  return { routes: routes.length, created };
};

// runs the check every few minutes inside the server (no extra service needed)
export const startPatrolMonitor = (everyMinutes = 5) => {
  const run = () => checkMissedPatrols().catch((err) => console.error("Patrol monitor failed:", err.message));
  run();
  return setInterval(run, everyMinutes * 60 * 1000);
};
