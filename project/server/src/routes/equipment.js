/**
 * /api/equipment — the catalogue (any signed-in role) and scoped inventory management (instructor).
 *   GET    /?q=&lab=&category=&status=&clearance=&scope=mine&sort=   filtered catalogue + fleet KPIs
 *   GET    /:id                                                     one item
 *   GET    /:id/schedule?date=YYYY-MM-DD                            that day's taken windows (CMS masked) and units in use
 *   POST   /                    instructor   add to OWN lab (lab comes from the token user)  201
 *   PUT    /:id                 instructor   edit, own lab only                               200 | 403
 *   PATCH  /:id/maintenance     instructor   {"maintenance": true|false}                      200 | 403
 *   DELETE /:id                 instructor   retire (no active bookings)                      204 | 403 | 409
 *   GET    /:id/image                        the product photo (versioned URL, cached)        200 | 404
 *   PUT    /:id/image           instructor   {"image": "data:image/webp;base64,..."} ≤ 1 MB  200 | 403 | 422
 *   DELETE /:id/image           instructor   remove the photo                                 204 | 403
 */
import { Router } from 'express';
import { Equipment, Lab, Reservation, WaitlistEntry } from '../models/index.js';
import { CATEGORIES, CLEARANCES, EQUIPMENT_STATUSES, ACTIVE_STATUSES } from '../models/constants.js';
import { authenticate, requireRole, instructorLabId } from '../middleware/auth.js';
import { objectId, str } from '../utils/input.js';
import { isRealDate, maskCms, nowInLabZone, toMinutes } from '../utils/time.js';
import { ApiError } from '../utils/ApiError.js';
import { inTransaction, promoteWaitlist } from '../services/scheduling.js';
import { dayBookings, summariseUnits, upcomingPeak, usageBands, withAvailability } from '../services/availability.js';
import { decodeImage, imageUrlFor } from '../utils/image.js';

/** Turns lean records into API objects: photo URL plus the live unit counts. */
async function presentAll(items) {
  const live = await withAvailability(items);
  return live.map(({ bookingSeq, __v, imageVersion, ...item }) => ({ ...item, imageUrl: imageUrlFor({ ...item, imageVersion }) }));
}

async function presentById(id) {
  const item = await Equipment.findById(id).populate('lab', LAB_FIELDS).lean();
  return item ? (await presentAll([item]))[0] : null;
}

const router = Router();
router.use(authenticate);

const LAB_FIELDS = 'code name room school openTime closeTime';
const SORTS = { name: { name: 1 }, available: { name: 1 }, newest: { createdAt: -1 }, tag: { tag: 1 } };
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function filterParam(value, allowed, label) {
  const v = str(value, { max: 40 });
  if (!v || v === 'ALL') return null;
  if (!allowed.includes(v)) throw ApiError.badRequest('INVALID_FILTER', `Unknown ${label} filter.`);
  return v;
}

/** Scoped authority: instructors may only mutate equipment in their own lab (403 OUT_OF_SCOPE). */
async function requireOwnedEquipment(user, id) {
  const item = await Equipment.findById(objectId(id, 'Equipment')).populate('lab', LAB_FIELDS);
  if (!item) throw ApiError.notFound('Equipment');
  if (String(item.lab._id) !== instructorLabId(user)) {
    throw ApiError.forbidden('OUT_OF_SCOPE', `This asset belongs to ${item.lab.name}. You can only manage equipment in your assigned lab.`);
  }
  return item;
}

function editableFields(body) {
  const out = {};
  for (const k of ['name', 'tag', 'category', 'clearance', 'specs']) {
    if (body?.[k] !== undefined) out[k] = str(body[k], { max: 600 });
  }
  if (body?.totalQty !== undefined) out.totalQty = Number(body.totalQty);
  return out;
}

/** Offers newly free units to every waiting student, day by day. */
async function promoteAllWaiting(equipmentId, session) {
  const today = nowInLabZone().date;
  const dates = await WaitlistEntry.distinct('date', { equipment: equipmentId, status: 'WAITING', date: { $gte: today } }).session(session);
  const promoted = [];
  for (const date of dates.sort()) promoted.push(...await promoteWaitlist(equipmentId, date, session));
  return promoted;
}

async function fleetKpis(match = {}) {
  const [stock, activeBookings, labs] = await Promise.all([
    Equipment.find(match).select('totalQty status').lean().then((rows) => withAvailability(rows)),
    Reservation.countDocuments({ status: { $in: ACTIVE_STATUSES }, ...match }),
    match.lab ? 1 : Lab.countDocuments(),
  ]);
  const units = summariseUnits(stock);
  return {
    totalEquipment: stock.length,
    totalUnits: units.totalUnits,
    availableUnits: units.freeUnits,
    peakUnits: units.peakUnits,
    maintenance: units.maintenanceCount,
    utilization: units.utilization,
    activeBookings,
    labs,
  };
}

router.get('/', async (req, res) => {
  const filter = {};
  const q = str(req.query.q, { max: 81 });
  if (q.length > 80) throw ApiError.badRequest('QUERY_TOO_LONG', 'Search keyword must be 80 characters or fewer.');
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: re }, { specs: re }, { tag: re }, { category: re }];
  }
  const labParam = str(req.query.lab, { max: 40 });
  if (labParam && labParam !== 'ALL') filter.lab = objectId(labParam, 'Lab');
  const category = filterParam(req.query.category, CATEGORIES, 'category');
  if (category) filter.category = category;
  const status = filterParam(req.query.status, EQUIPMENT_STATUSES, 'status');
  // 'Reserved' depends on the current time, so status is filtered after the live counts are added.
  const clearance = filterParam(req.query.clearance, CLEARANCES, 'clearance');
  if (clearance) filter.clearance = clearance;
  if (req.query.scope === 'mine') {
    if (req.user.role !== 'instructor') throw ApiError.forbidden('FORBIDDEN', 'Only lab instructors have a scoped inventory.');
    filter.lab = req.user.lab._id;
  }
  const sort = SORTS[str(req.query.sort, { max: 20 })] ?? { tag: 1 };

  const [matches, kpis] = await Promise.all([
    Equipment.find(filter).populate('lab', LAB_FIELDS).sort(sort).lean().then(presentAll),
    fleetKpis(req.query.scope === 'mine' ? { lab: req.user.lab._id } : {}),
  ]);
  const items = status ? matches.filter((i) => i.status === status) : matches;
  if (req.query.sort === 'available') items.sort((a, b) => b.availableQty - a.availableQty);
  res.json({ ok: true, data: { items, total: items.length, kpis } });
});

router.get('/:id', async (req, res) => {
  const item = await presentById(objectId(req.params.id, 'Equipment'));
  if (!item) throw ApiError.notFound('Equipment');
  res.json({ ok: true, data: item });
});

router.get('/:id/schedule', async (req, res) => {
  const id = objectId(req.params.id, 'Equipment');
  const date = req.query.date ?? nowInLabZone().date;
  if (!isRealDate(date)) throw ApiError.validation({ date: 'Enter a valid date (YYYY-MM-DD).' });
  const item = await Equipment.findById(id).populate('lab', LAB_FIELDS).lean();
  if (!item) throw ApiError.notFound('Equipment');
  const [bookings, waiting] = await Promise.all([
    dayBookings(id, date),
    WaitlistEntry.countDocuments({ equipment: id, date, status: 'WAITING' }),
  ]);
  res.json({
    ok: true,
    data: {
      date,
      openTime: item.lab.openTime,
      closeTime: item.lab.closeTime,
      waitlistCount: waiting,
      totalQty: item.totalQty,
      bands: usageBands(bookings, toMinutes(item.lab.openTime), toMinutes(item.lab.closeTime), item.totalQty),
      slots: bookings.map((b) => ({
        startTime: b.startTime, endTime: b.endTime, status: b.status,
        cmsMasked: maskCms(b.cmsId), mine: String(b.user) === String(req.user._id),
      })),
    },
  });
});

router.post('/', requireRole('instructor'), async (req, res) => {
  const fields = editableFields(req.body);
  const item = await Equipment.create({
    ...fields,
    lab: req.user.lab._id, // the lab comes from the authenticated user, never from the request body
    status: 'Available',
  });
  res.status(201).location(`/api/equipment/${item._id}`).json({ ok: true, data: await presentById(item._id) });
});

router.put('/:id', requireRole('instructor'), async (req, res) => {
  const item = await requireOwnedEquipment(req.user, req.params.id);
  const fields = editableFields(req.body);
  const promoted = await inTransaction(async (session) => {
    const doc = await Equipment.findById(item._id).session(session);
    const grows = Number.isFinite(fields.totalQty) && fields.totalQty > doc.totalQty;
    if (Number.isFinite(fields.totalQty) && fields.totalQty < doc.totalQty) {
      const needed = await upcomingPeak(doc._id, session);
      if (fields.totalQty < needed) {
        throw ApiError.validation({ totalQty: `At least ${needed} unit(s) are booked at the same time.` }, 'Quantity cannot be lower than the units already booked.');
      }
    }
    doc.set(fields);
    doc.bookingSeq += 1; // same lock as a booking, so a booking cannot slip in while units are removed
    await doc.save({ session });
    return grows && doc.status !== 'Maintenance' ? promoteAllWaiting(doc._id, session) : [];
  });
  res.json({ ok: true, data: await presentById(item._id), meta: { promotedFromWaitlist: promoted.length } });
});

router.patch('/:id/maintenance', requireRole('instructor'), async (req, res) => {
  if (typeof req.body?.maintenance !== 'boolean') {
    throw ApiError.validation({ maintenance: 'Send true to start maintenance or false to return the asset to service.' });
  }
  const item = await requireOwnedEquipment(req.user, req.params.id);
  const promoted = await inTransaction(async (session) => {
    const doc = await Equipment.findById(item._id).session(session);
    if (req.body.maintenance) {
      doc.status = 'Maintenance';
      doc.bookingSeq += 1;
      await doc.save({ session });
      return [];
    }
    if (doc.status !== 'Maintenance') return [];
    doc.status = 'Available';
    doc.bookingSeq += 1;
    await doc.save({ session });
    return promoteAllWaiting(doc._id, session); // back in service: give waiting students their slots
  });
  res.json({ ok: true, data: await presentById(item._id), meta: { promotedFromWaitlist: promoted.length } });
});

router.delete('/:id', requireRole('instructor'), async (req, res) => {
  const item = await requireOwnedEquipment(req.user, req.params.id);
  if (await Reservation.exists({ equipment: item._id, status: { $in: ACTIVE_STATUSES } })) {
    throw ApiError.conflict('HAS_ACTIVE_BOOKINGS', 'This asset has active reservations. Cancel or complete them before retiring it.');
  }
  await inTransaction(async (session) => {
    await WaitlistEntry.updateMany({ equipment: item._id, status: 'WAITING' }, { status: 'EXPIRED', resolvedAt: new Date() }, { session });
    await Equipment.deleteOne({ _id: item._id }, { session });
  });
  res.status(204).end();
});

/* ---------- Product photo (optional) ---------- */
router.get('/:id/image', async (req, res) => {
  const item = await Equipment.findById(objectId(req.params.id, 'Equipment')).select('+image imageVersion').lean();
  if (!item?.image?.data) throw ApiError.notFound('Photo');
  const bytes = item.image.data.buffer ? Buffer.from(item.image.data.buffer) : Buffer.from(item.image.data);
  res.set({
    'Content-Type': item.image.contentType,
    'Content-Length': bytes.length,
    'Cache-Control': 'private, max-age=31536000, immutable', // the URL carries ?v=<version>
    'Content-Disposition': 'inline',
  });
  res.send(bytes);
});

router.put('/:id/image', requireRole('instructor'), async (req, res) => {
  const item = await requireOwnedEquipment(req.user, req.params.id);
  const { data, contentType } = decodeImage(req.body?.image);
  item.image = { data, contentType };
  item.imageVersion = Date.now();
  await item.save();
  res.json({ ok: true, data: await presentById(item._id) });
});

router.delete('/:id/image', requireRole('instructor'), async (req, res) => {
  const item = await requireOwnedEquipment(req.user, req.params.id);
  item.image = undefined;
  item.imageVersion = null;
  await item.save();
  res.status(204).end();
});

export default router;
