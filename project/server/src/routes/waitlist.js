/**
 * /api/waitlist — NEW IN A3. Queue for a slot that is already taken.
 *   GET    /       student: own entries (+ live queue position) · instructor: own lab · superadmin: all
 *   POST   /       student joins (only when the slot is genuinely blocked)   201 | 409 | 422 | 403
 *   DELETE /:id    owner leaves the queue                                    204 | 403 | 409
 *
 * Promotion happens automatically in services/scheduling.js#promoteWaitlist whenever a
 * blocking booking is cancelled, rejected or returned, or the asset comes back from maintenance.
 */
import { Router } from 'express';
import { WaitlistEntry } from '../models/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validateBookingBody } from '../services/validators.js';
import { evaluateSlot, inTransaction, loadEquipmentForBooking, lockEquipment, statusForSlotCode } from '../services/scheduling.js';
import { objectId, str } from '../utils/input.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate);

export const MAX_WAITING_PER_STUDENT = 3;

/** Position = 1 + number of older WAITING entries for the same item/date whose window overlaps. */
async function withPositions(entries) {
  return Promise.all(entries.map(async (e) => {
    if (e.status !== 'WAITING') return { ...e, position: null };
    const ahead = await WaitlistEntry.countDocuments({
      equipment: e.equipment?._id ?? e.equipment,
      date: e.date,
      status: 'WAITING',
      createdAt: { $lt: e.createdAt },
      startMinutes: { $lt: e.endMinutes },
      endMinutes: { $gt: e.startMinutes },
    });
    return { ...e, position: ahead + 1 };
  }));
}

router.get('/', async (req, res) => {
  const filter = {};
  if (req.user.role === 'student') filter.user = req.user._id;
  if (req.user.role === 'instructor') filter.lab = req.user.lab._id;
  const status = str(req.query.status, { max: 10 });
  if (status && status !== 'ALL') filter.status = status;
  const entries = await WaitlistEntry.find(filter)
    .populate('equipment', 'name tag category clearance')
    .populate('lab', 'code name room')
    .populate('reservation', 'ref status')
    .sort({ createdAt: -1 }).limit(200).lean();
  res.json({ ok: true, data: await withPositions(entries) });
});

/** Locks the asset, so a cancellation at the same moment cannot free the slot unnoticed. */
async function joinQueue(session, user, equipmentId, fields) {
  const equipment = await loadEquipmentForBooking(equipmentId, session);
  if (!equipment) throw ApiError.notFound('Equipment');
  await lockEquipment(equipmentId, session);

  const slot = await evaluateSlot(equipment, fields, { session, userId: user._id });
  if (slot.available) {
    throw ApiError.conflict('SLOT_AVAILABLE', 'This slot is free — book it directly instead of joining the waitlist.');
  }
  if (!slot.waitlistable) {
    // Rule violations (quota, past, hours, maintenance) cannot be waited out.
    throw new ApiError(statusForSlotCode(slot.code), slot.code, slot.reason);
  }
  const waiting = await WaitlistEntry.countDocuments({ user: user._id, status: 'WAITING' }).session(session);
  if (waiting >= MAX_WAITING_PER_STUDENT) {
    throw ApiError.conflict('WAITLIST_LIMIT', `You can wait for at most ${MAX_WAITING_PER_STUDENT} slots at a time. Leave one first.`);
  }
  const [entry] = await WaitlistEntry.create([{ ...fields, equipment: equipment._id, lab: equipment.lab._id, user: user._id }], { session });
  return entry;
}

router.post('/', requireRole('student'), async (req, res) => {
  const { equipmentId, fields } = validateBookingBody(req.body, req.user);
  let entry;
  try {
    entry = await inTransaction((session) => joinQueue(session, req.user, equipmentId, fields));
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('ALREADY_WAITING', 'You are already on the waitlist for this slot.');
    throw err;
  }
  const populated = await WaitlistEntry.findById(entry._id)
    .populate('equipment', 'name tag category clearance').populate('lab', 'code name room').lean();
  const [withPos] = await withPositions([populated]);
  res.status(201).location(`/api/waitlist/${entry._id}`).json({ ok: true, data: withPos });
});

router.delete('/:id', requireRole('student'), async (req, res) => {
  const entry = await WaitlistEntry.findById(objectId(req.params.id, 'Waitlist entry'));
  if (!entry) throw ApiError.notFound('Waitlist entry');
  if (String(entry.user) !== String(req.user._id)) throw ApiError.forbidden('NOT_OWNER', 'You can only leave your own waitlist entries.');
  if (entry.status !== 'WAITING') throw ApiError.conflict('INVALID_TRANSITION', `This entry is already ${entry.status}.`);
  entry.status = 'LEFT';
  entry.resolvedAt = new Date();
  await entry.save();
  res.status(204).end();
});

export default router;
