/**
 * /api/reservations — bookings and their lifecycle.
 *
 *   GET    /                       role-scoped list (student: own · instructor: own lab · superadmin: all)
 *   GET    /check?equipmentId&date&startTime&endTime   live availability + earliest free window
 *   GET    /:id                    one booking (owner, its lab's instructor, or superadmin)
 *   POST   /                       student books                                  201 | 409 | 422 | 403
 *   PATCH  /:id/cancel             owner cancels PENDING/CONFIRMED                200 | 403 | 409
 *   PATCH  /:id/approve            lab instructor approves PENDING   (NEW A3)     200 | 403 | 409
 *   PATCH  /:id/reject {reason}    lab instructor rejects PENDING    (NEW A3)     200 | 403 | 409 | 422
 *   PATCH  /:id/checkin            lab instructor: CONFIRMED → IN-LAB             200 | 403 | 409
 *   PATCH  /:id/return             lab instructor: IN-LAB → RETURNED (inspection) 200 | 403 | 409 | 422
 *
 * Lifecycle:  PENDING ─approve→ CONFIRMED ─checkin→ IN-LAB ─return→ RETURNED
 *                ├─reject→ REJECTED    ├─cancel→ CANCELLED
 *                └─no decision→ EXPIRED └─not collected→ NO_SHOW      (services/lifecycle.js)
 *
 * Every change runs in a transaction that re-reads the booking, so two people acting on it at the
 * same moment cannot both succeed.
 */
import { Router } from 'express';
import { Reservation } from '../models/index.js';
import { RESERVATION_STATUSES } from '../models/constants.js';
import { authenticate, requireRole, instructorLabId } from '../middleware/auth.js';
import { validateBookingBody, validateReturnBody, check } from '../services/validators.js';
import {
  inTransaction, bookInSession, evaluateSlot, loadEquipmentForBooking, lockEquipment, promoteAllWaiting, promoteWaitlist,
} from '../services/scheduling.js';
import { outOfServiceUnits } from '../services/availability.js';
import { collectionWindow, lateMinutes, overdueFilter, withLiveState } from '../services/lifecycle.js';
import { openTicket } from '../services/maintenance.js';
import { describeSlot, notify } from '../services/notifications.js';
import { objectId, str } from '../utils/input.js';
import { isRealDate } from '../utils/time.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate);

const POPULATE = [
  { path: 'equipment', select: 'name tag category clearance' },
  { path: 'lab', select: 'code name room school openTime closeTime' },
  { path: 'decision.by', select: 'name' },
];

const withRefs = (query) => query.populate(POPULATE);

async function loadReservation(id, session) {
  const res = await Reservation.findById(objectId(id, 'Reservation')).session(session ?? null);
  if (!res) throw ApiError.notFound('Reservation');
  return res;
}

function canView(user, res) {
  if (user.role === 'superadmin') return true;
  if (user.role === 'student') return String(res.user) === String(user._id);
  return String(res.lab) === instructorLabId(user);
}

function requireLabInstructor(user, res) {
  if (user.role !== 'instructor' || String(res.lab) !== instructorLabId(user)) {
    throw ApiError.forbidden('OUT_OF_SCOPE', 'Only the lab instructor of this facility can process this booking.');
  }
}

function requireStatus(res, allowed, verb) {
  if (!allowed.includes(res.status)) {
    throw ApiError.conflict('INVALID_TRANSITION', `A ${res.status} reservation cannot be ${verb}.`);
  }
}

async function respond(res, id, status = 200, meta) {
  const data = await withRefs(Reservation.findById(id)).lean();
  res.status(status).json({ ok: true, data: withLiveState(data), ...(meta ? { meta } : {}) });
}

router.get('/', async (req, res) => {
  const filter = {};
  const { user } = req;
  if (user.role === 'student') filter.user = user._id;
  if (user.role === 'instructor') filter.lab = user.lab._id;

  const status = str(req.query.status, { max: 20 });
  if (status === 'OVERDUE') Object.assign(filter, overdueFilter());
  else if (status && status !== 'ALL') {
    if (!RESERVATION_STATUSES.includes(status)) throw ApiError.badRequest('INVALID_FILTER', 'Unknown status filter.');
    filter.status = status;
  }
  const cms = str(req.query.cms, { max: 6 });
  if (cms) {
    if (!/^[0-9]{1,6}$/.test(cms)) throw ApiError.badRequest('INVALID_FILTER', 'CMS filter must contain digits only.');
    filter.cmsId = { $regex: `^${cms}` };
  }
  if (req.query.date) {
    if (!isRealDate(req.query.date)) throw ApiError.badRequest('INVALID_FILTER', 'Date filter must be YYYY-MM-DD.');
    filter.date = req.query.date;
  }
  const data = await withRefs(Reservation.find(filter).sort({ date: -1, startMinutes: -1 }).limit(500)).lean();
  res.json({ ok: true, data: data.map((r) => withLiveState(r)) });
});

router.get('/check', requireRole('student'), async (req, res) => {
  const input = check(req.query).date('date').time('startTime').time('endTime').done();
  const equipment = await loadEquipmentForBooking(objectId(req.query.equipmentId, 'Equipment'));
  if (!equipment) throw ApiError.notFound('Equipment');
  res.json({ ok: true, data: await evaluateSlot(equipment, input, { userId: req.user._id }) });
});

router.get('/:id', async (req, res) => {
  const found = await loadReservation(req.params.id);
  if (!canView(req.user, found)) throw ApiError.forbidden('NOT_OWNER', 'You can only view your own reservations.');
  await respond(res, found._id);
});

router.post('/', requireRole('student'), async (req, res) => {
  const { equipmentId, fields } = validateBookingBody(req.body, req.user);
  const created = await inTransaction((session) => bookInSession(session, { user: req.user, equipmentId, fields }));
  res.location(`/api/reservations/${created._id}`);
  await respond(res, created._id, 201);
});

router.patch('/:id/cancel', async (req, res) => {
  const promoted = await inTransaction(async (session) => {
    const found = await loadReservation(req.params.id, session);
    if (req.user.role !== 'student' || String(found.user) !== String(req.user._id)) {
      throw ApiError.forbidden('NOT_OWNER', 'You can only cancel your own reservations.');
    }
    requireStatus(found, ['PENDING', 'CONFIRMED'], 'cancelled');
    found.status = 'CANCELLED';
    await found.save({ session });
    await lockEquipment(found.equipment, session);
    return promoteWaitlist(found.equipment, found.date, session);
  });
  await respond(res, req.params.id, 200, { promotedFromWaitlist: promoted.length });
});

router.patch('/:id/approve', requireRole('instructor'), async (req, res) => {
  await inTransaction(async (session) => {
    const found = await loadReservation(req.params.id, session);
    requireLabInstructor(req.user, found);
    requireStatus(found, ['PENDING'], 'approved');
    found.status = 'CONFIRMED';
    found.decision = { by: req.user._id, at: new Date(), reason: str(req.body?.note, { max: 300 }) || undefined };
    await found.save({ session });
    await notify([found.user], {
      type: 'APPROVED', title: 'Request approved', link: `/pass/${found._id}`,
      body: `${describeSlot(found)} is confirmed. Collect it by ${collectionWindow(found).closes}. Your pass is ${found.ref}.`,
    }, session);
  });
  await respond(res, req.params.id);
});

router.patch('/:id/reject', requireRole('instructor'), async (req, res) => {
  const reason = str(req.body?.reason, { max: 301 });
  if (reason.length < 5 || reason.length > 300) {
    throw ApiError.validation({ reason: 'Give the student a reason of 5–300 characters.' });
  }
  const promoted = await inTransaction(async (session) => {
    const found = await loadReservation(req.params.id, session);
    requireLabInstructor(req.user, found);
    requireStatus(found, ['PENDING'], 'rejected');
    found.status = 'REJECTED';
    found.decision = { by: req.user._id, at: new Date(), reason };
    await found.save({ session });
    await lockEquipment(found.equipment, session);
    await notify([found.user], { type: 'REJECTED', title: 'Request rejected', link: '/bookings', body: `${describeSlot(found)}: ${reason}` }, session);
    return promoteWaitlist(found.equipment, found.date, session);
  });
  await respond(res, req.params.id, 200, { promotedFromWaitlist: promoted.length });
});

router.patch('/:id/checkin', requireRole('instructor'), async (req, res) => {
  await inTransaction(async (session) => {
    const found = await loadReservation(req.params.id, session);
    requireLabInstructor(req.user, found);
    requireStatus(found, ['CONFIRMED'], 'checked out');

    const window = collectionWindow(found);
    if (window.state === 'early') {
      throw ApiError.conflict('TOO_EARLY', `This booking can be collected on ${found.date} from ${window.opens}.`);
    }
    if (window.state === 'over') {
      throw ApiError.conflict('COLLECTION_OVER', `This booking had to be collected by ${window.closes} on ${found.date}.`);
    }
    const equipment = await lockEquipment(found.equipment, session);
    const [out, inLab] = [
      await outOfServiceUnits(found.equipment, session),
      await Reservation.countDocuments({ equipment: found.equipment, status: 'IN-LAB' }).session(session),
    ];
    if (inLab >= equipment.totalQty - out) {
      throw ApiError.conflict('NO_UNIT_READY', 'No working unit is on the shelf. Inspect a return or resolve a maintenance ticket first.');
    }
    found.status = 'IN-LAB';
    found.checkedInAt = new Date();
    await found.save({ session });
  });
  await respond(res, req.params.id);
});

router.patch('/:id/return', requireRole('instructor'), async (req, res) => {
  const { promoted, ticket } = await inTransaction(async (session) => {
    const found = await loadReservation(req.params.id, session);
    requireLabInstructor(req.user, found);
    requireStatus(found, ['IN-LAB'], 'returned');
    const input = validateReturnBody(req.body);

    found.set({
      status: 'RETURNED', returnCondition: input.condition, returnNotes: input.notes,
      returnedAt: new Date(), lateMinutes: lateMinutes(found),
    });
    await found.save({ session });
    await lockEquipment(found.equipment, session);

    // Only the damaged unit goes out of service. The other units stay bookable.
    const opened = input.condition === 'Damaged'
      ? (await openTicket(session, {
        equipmentId: found.equipment, kind: 'Damage', units: 1, description: input.notes, user: req.user, reservation: found._id,
      })).ticket
      : null;
    await notify([found.user], {
      type: 'RETURNED', title: opened ? 'Damage recorded on your return' : 'Return completed', link: `/pass/${found._id}`,
      body: opened ? `${found.equipmentName}: ${input.notes} (ticket ${opened.ref}). Contact the lab if you disagree.` : `${found.equipmentName} was inspected: ${input.condition}.`,
    }, session);
    return { promoted: await promoteAllWaiting(found.equipment, session), ticket: opened };
  });
  await respond(res, req.params.id, 200, { promotedFromWaitlist: promoted.length, ticket: ticket?.ref ?? null });
});

export default router;
