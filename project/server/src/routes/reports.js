/**
 * /api/reports — usage reports for a date range.
 *   superadmin → every lab · instructor → own lab only · student → 403
 *   GET /usage?from&to          one row per asset, plus totals (JSON)
 *   GET /usage.csv?from&to      the same rows as a CSV file
 *   GET /bookings.csv?from&to   every booking in the range as a CSV file
 */
import { Router } from 'express';
import { Equipment, MaintenanceTicket, Reservation } from '../models/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { isRealDate, nowInLabZone, addDays } from '../utils/time.js';
import { ApiError } from '../utils/ApiError.js';
import { toCsv } from '../utils/csv.js';

const router = Router();
router.use(authenticate, requireRole('superadmin', 'instructor'));

const MAX_DAYS = 366;
const hoursOf = (minutes) => Math.round((minutes / 60) * 10) / 10;

function readRange(query) {
  const today = nowInLabZone().date;
  const from = query.from ?? addDays(today, -30);
  const to = query.to ?? today;
  const fields = {};
  if (!isRealDate(from)) fields.from = 'Enter a valid date (YYYY-MM-DD).';
  if (!isRealDate(to)) fields.to = 'Enter a valid date (YYYY-MM-DD).';
  if (!Object.keys(fields).length) {
    if (from > to) fields.to = 'The end date must be on or after the start date.';
    else if (addDays(from, MAX_DAYS - 1) < to) fields.to = `Choose a range of at most ${MAX_DAYS} days.`;
  }
  if (Object.keys(fields).length) throw ApiError.validation(fields);
  return { from, to };
}

const scopeOf = (user) => (user.role === 'instructor' ? { lab: user.lab._id } : {});
const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });

async function usageReport(user, { from, to }) {
  const scope = scopeOf(user);
  const [items, use, faults] = await Promise.all([
    Equipment.find(scope).select('name tag category lab totalQty').populate('lab', 'code name').sort({ tag: 1 }).lean(),
    Reservation.aggregate([
      { $match: { ...scope, date: { $gte: from, $lte: to } } },
      { $group: {
        _id: '$equipment',
        bookings: { $sum: 1 },
        completed: countIf({ $eq: ['$status', 'RETURNED'] }),
        cancelled: countIf({ $eq: ['$status', 'CANCELLED'] }),
        noShows: countIf({ $eq: ['$status', 'NO_SHOW'] }),
        lateReturns: countIf({ $gt: ['$lateMinutes', 0] }),
        damaged: countIf({ $eq: ['$returnCondition', 'Damaged'] }),
        minutes: { $sum: { $cond: [{ $in: ['$status', ['RETURNED', 'IN-LAB']] }, '$durationMinutes', 0] } },
        students: { $addToSet: '$user' },
      } },
    ]),
    MaintenanceTicket.aggregate([
      { $match: { ...scope, createdAt: { $gte: new Date(`${from}T00:00:00+05:00`), $lt: new Date(`${addDays(to, 1)}T00:00:00+05:00`) } } },
      { $group: { _id: '$equipment', tickets: { $sum: 1 } } },
    ]),
  ]);
  const useById = new Map(use.map((u) => [String(u._id), u]));
  const faultsById = new Map(faults.map((f) => [String(f._id), f.tickets]));

  const rows = items.map((item) => {
    const u = useById.get(String(item._id));
    return {
      equipmentId: item._id, tag: item.tag, name: item.name, category: item.category, lab: item.lab.code, units: item.totalQty,
      bookings: u?.bookings ?? 0, students: u?.students.length ?? 0, completed: u?.completed ?? 0, hoursUsed: hoursOf(u?.minutes ?? 0),
      cancelled: u?.cancelled ?? 0, noShows: u?.noShows ?? 0, lateReturns: u?.lateReturns ?? 0, damaged: u?.damaged ?? 0,
      maintenanceTickets: faultsById.get(String(item._id)) ?? 0,
    };
  }).sort((a, b) => b.hoursUsed - a.hoursUsed || b.bookings - a.bookings);

  const total = (key) => rows.reduce((sum, r) => sum + r[key], 0);
  const totals = Object.fromEntries(['bookings', 'completed', 'cancelled', 'noShows', 'lateReturns', 'damaged', 'maintenanceTickets'].map((k) => [k, total(k)]));
  totals.hoursUsed = Math.round(total('hoursUsed') * 10) / 10;
  return { from, to, rows, totals };
}

function sendCsv(res, name, { from, to }, csv) {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${from}-to-${to}.csv"` });
  res.send(csv);
}

const col = (label, key) => ({ label, value: (r) => r[key] });

router.get('/usage', async (req, res) => {
  res.json({ ok: true, data: await usageReport(req.user, readRange(req.query)) });
});

router.get('/usage.csv', async (req, res) => {
  const range = readRange(req.query);
  const { rows } = await usageReport(req.user, range);
  sendCsv(res, 'labshaib-usage', range, toCsv([
    col('Asset tag', 'tag'), col('Equipment', 'name'), col('Category', 'category'), col('Lab', 'lab'), col('Units', 'units'),
    col('Bookings', 'bookings'), col('Students', 'students'), col('Completed', 'completed'), col('Hours used', 'hoursUsed'),
    col('Cancelled', 'cancelled'), col('Not collected', 'noShows'), col('Late returns', 'lateReturns'), col('Damaged returns', 'damaged'),
    col('Maintenance tickets', 'maintenanceTickets'),
  ], rows));
});

router.get('/bookings.csv', async (req, res) => {
  const range = readRange(req.query);
  const rows = await Reservation.find({ ...scopeOf(req.user), date: { $gte: range.from, $lte: range.to } })
    .populate('lab', 'code').sort({ date: 1, startMinutes: 1 }).lean();
  sendCsv(res, 'labshaib-bookings', range, toCsv([
    col('Pass', 'ref'), col('Date', 'date'), col('Start', 'startTime'), col('End', 'endTime'),
    { label: 'Lab', value: (r) => r.lab?.code }, col('Asset tag', 'equipmentTag'), col('Equipment', 'equipmentName'),
    col('Student', 'studentName'), col('CMS ID', 'cmsId'), col('Department', 'department'), col('Purpose', 'purpose'), col('Supervisor', 'supervisor'),
    col('Status', 'status'), { label: 'Late by (min)', value: (r) => r.lateMinutes || '' }, col('Condition', 'returnCondition'), col('Inspection notes', 'returnNotes'),
  ], rows));
});

export default router;
