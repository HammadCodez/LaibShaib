/**
 * /api/analytics/summary — the summary view (MongoDB aggregation pipelines).
 *   superadmin → campus-wide · instructor → own lab only · student → 403
 *
 * Every number is computed from stored records at request time; nothing is hard-coded.
 */
import { Router } from 'express';
import { Reservation, Equipment, Lab, WaitlistEntry } from '../models/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { addDays, nowInLabZone } from '../utils/time.js';
import { summariseUnits, withAvailability } from '../services/availability.js';
import { overdueFilter } from '../services/lifecycle.js';

const router = Router();
router.use(authenticate, requireRole('superadmin', 'instructor'));

const COUNTED = ['PENDING', 'CONFIRMED', 'IN-LAB', 'RETURNED']; // bookings that actually used (or hold) time

router.get('/summary', async (req, res) => {
  const scoped = req.user.role === 'instructor';
  const labMatch = scoped ? { lab: req.user.lab._id } : {};
  const today = nowInLabZone().date;
  const trendFrom = addDays(today, -6);
  const trendTo = addDays(today, 7);

  const [
    statusRows, hourRows, topRows, conditionRows, trendRows, labRows, stock, labs, waiting, decisionRows, overdue, lateReturns,
  ] = await Promise.all([
    Reservation.aggregate([{ $match: labMatch }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Reservation.aggregate([
      { $match: { ...labMatch, status: { $in: COUNTED } } },
      { $group: { _id: { $floor: { $divide: ['$startMinutes', 60] } }, count: { $sum: 1 } } },
    ]),
    Reservation.aggregate([
      { $match: { ...labMatch, status: { $in: COUNTED } } },
      { $group: { _id: '$equipment', name: { $first: '$equipmentName' }, tag: { $first: '$equipmentTag' }, bookings: { $sum: 1 }, minutes: { $sum: '$durationMinutes' } } },
      { $sort: { bookings: -1, minutes: -1 } },
      { $limit: 5 },
    ]),
    Reservation.aggregate([
      { $match: { ...labMatch, status: 'RETURNED' } },
      { $group: { _id: '$returnCondition', count: { $sum: 1 } } },
    ]),
    Reservation.aggregate([
      { $match: { ...labMatch, status: { $in: COUNTED }, date: { $gte: trendFrom, $lte: trendTo } } },
      { $group: { _id: '$date', count: { $sum: 1 } } },
    ]),
    Reservation.aggregate([
      { $match: { ...labMatch, status: { $in: COUNTED } } },
      { $group: { _id: '$lab', bookings: { $sum: 1 }, minutes: { $sum: '$durationMinutes' } } },
    ]),
    Equipment.find(labMatch).select('lab totalQty').lean().then((rows) => withAvailability(rows)),
    Lab.find(scoped ? { _id: req.user.lab._id } : {}).sort({ code: 1 }).lean(),
    WaitlistEntry.countDocuments({ ...labMatch, status: 'WAITING' }),
    Reservation.aggregate([
      { $match: { ...labMatch, requiresApproval: true, 'decision.at': { $exists: true } } },
      { $group: { _id: null, avgMs: { $avg: { $subtract: ['$decision.at', '$createdAt'] } }, decided: { $sum: 1 } } },
    ]),
    Reservation.countDocuments({ ...labMatch, ...overdueFilter() }),
    Reservation.countDocuments({ ...labMatch, lateMinutes: { $gt: 0 } }),
  ]);

  const byStatus = Object.fromEntries(statusRows.map((r) => [r._id, r.count]));
  const totalBookings = statusRows.reduce((sum, r) => sum + r.count, 0);
  const conditions = Object.fromEntries(conditionRows.map((r) => [r._id ?? 'Unrecorded', r.count]));
  const returned = byStatus.RETURNED ?? 0;
  const bookedMinutes = labRows.reduce((sum, r) => sum + r.minutes, 0);
  const counted = labRows.reduce((sum, r) => sum + r.bookings, 0);

  const useByLab = new Map(labRows.map((r) => [String(r._id), r]));
  const labUtilization = labs.map((lab) => {
    const s = summariseUnits(stock.filter((item) => String(item.lab) === String(lab._id)));
    const u = useByLab.get(String(lab._id)) ?? { bookings: 0, minutes: 0 };
    return {
      labId: lab._id, code: lab.code, name: lab.name, room: lab.room,
      totalUnits: s.totalUnits, peakUnits: s.peakUnits, maintenanceUnits: s.maintenanceUnits,
      utilization: s.utilization,
      bookings: u.bookings, bookedHours: Math.round((u.minutes / 60) * 10) / 10,
    };
  });

  const hourMap = new Map(hourRows.map((r) => [r._id, r.count]));
  const busyHours = [];
  for (let h = 8; h <= 17; h += 1) busyHours.push({ hour: h, label: `${String(h).padStart(2, '0')}:00`, count: hourMap.get(h) ?? 0 });

  const trendMap = new Map(trendRows.map((r) => [r._id, r.count]));
  const dailyTrend = [];
  for (let d = trendFrom; d <= trendTo; d = addDays(d, 1)) dailyTrend.push({ date: d, count: trendMap.get(d) ?? 0, isToday: d === today });

  const decision = decisionRows[0];
  res.json({
    ok: true,
    data: {
      scope: scoped ? { type: 'lab', lab: { code: req.user.lab.code, name: req.user.lab.name } } : { type: 'campus' },
      generatedAt: new Date().toISOString(),
      totals: {
        bookings: totalBookings,
        active: (byStatus.PENDING ?? 0) + (byStatus.CONFIRMED ?? 0) + (byStatus['IN-LAB'] ?? 0),
        pendingApproval: byStatus.PENDING ?? 0,
        waiting,
        returned,
        cancelled: byStatus.CANCELLED ?? 0,
        rejected: byStatus.REJECTED ?? 0,
        noShows: byStatus.NO_SHOW ?? 0,
        overdue,
        lateReturns,
        bookedHours: Math.round((bookedMinutes / 60) * 10) / 10,
        avgSessionHours: counted ? Math.round((bookedMinutes / counted / 60) * 100) / 100 : 0,
        damageRate: returned ? Math.round(((conditions.Damaged ?? 0) / returned) * 100) : 0,
        avgDecisionHours: decision ? Math.round((decision.avgMs / 3_600_000) * 10) / 10 : null,
      },
      statusBreakdown: ['PENDING', 'CONFIRMED', 'IN-LAB', 'RETURNED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'EXPIRED'].map((s) => ({ status: s, count: byStatus[s] ?? 0 })),
      returnConditions: ['Pristine', 'Minor', 'Damaged'].map((c) => ({ condition: c, count: conditions[c] ?? 0 })),
      labUtilization,
      busyHours,
      dailyTrend,
      topEquipment: topRows.map((r) => ({ equipmentId: r._id, name: r.name, tag: r.tag, bookings: r.bookings, hours: Math.round((r.minutes / 60) * 10) / 10 })),
    },
  });
});

export default router;
