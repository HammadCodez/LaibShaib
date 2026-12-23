/**
 * Scheduling engine — the single authority for slot rules (ported from A2 reservations.php).
 *
 *   Conflict:  every unit is in use at some moment of the window (see availability.js)
 *              overlap test: StartA < EndB  AND  EndA > StartB
 *   One unit:  a student cannot hold two units of the same item at the same time
 *   Overdue:   a student with an overdue unit cannot book anything until it is returned
 *   Quota:     15 min ≤ duration ≤ 240 min (4.0 h anti-hogging)
 *   Also:      no past slots, inside lab hours, not under maintenance.
 *
 * New in A3:
 *   - FYP/Research-clearance equipment creates a PENDING booking that the lab's instructor approves.
 *   - Freed slots (cancel / reject / clean return) auto-promote the oldest waiting student.
 */
import mongoose from 'mongoose';
import { Equipment, Reservation, WaitlistEntry, nextSeq } from '../models/index.js';
import { dayBookings, earliestFreeWindow, outOfServiceUnits, overlaps, peakUsage } from './availability.js';
import { describeSlot, notify, notifyLabStaff } from './notifications.js';
import { ApiError } from '../utils/ApiError.js';
import {
  MAX_SESSION_MINUTES, MIN_SESSION_MINUTES, toMinutes, maskCms, nowInLabZone,
} from '../utils/time.js';

/** Runs fn(session) in a MongoDB transaction; transient write conflicts are retried by the driver. */
export async function inTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * Writes to the equipment document so that two transactions about the same asset cannot both succeed
 * on old data: one of them is retried (D-011). Every change that takes or frees units calls this.
 */
export function lockEquipment(equipmentId, session) {
  return Equipment.findByIdAndUpdate(equipmentId, { $inc: { bookingSeq: 1 } }, { session, returnDocument: 'after' });
}

/**
 * Evaluates a requested window for an equipment document whose `lab` is populated.
 * Returns { available, code, reason, durationMinutes, unitsFree, workingQty, conflict, suggestion, requiresApproval }.
 */
export async function evaluateSlot(equipment, { date, startTime, endTime }, { session, userId } = {}) {
  const startM = toMinutes(startTime);
  const endM = toMinutes(endTime);
  const duration = endM - startM;
  const lab = equipment.lab;
  const workingQty = Math.max(0, equipment.totalQty - await outOfServiceUnits(equipment._id, session));
  const base = {
    available: false,
    durationMinutes: Math.max(0, duration),
    workingQty,
    unitsFree: null,
    conflict: null,
    suggestion: null,
    requiresApproval: equipment.clearance === 'FYP/Research',
  };
  const fail = (code, reason, extra = {}) => ({ ...base, code, reason, ...extra });

  if (endM <= startM) return fail('INVALID_SEQUENCE', 'Session End Time must be strictly later than Start Time.');
  if (duration > MAX_SESSION_MINUTES) {
    return fail('QUOTA_EXCEEDED', `Exceeds university quota: maximum single session is ${(MAX_SESSION_MINUTES / 60).toFixed(1)} hours (requested ${(duration / 60).toFixed(1)} hours).`);
  }
  if (duration < MIN_SESSION_MINUTES) return fail('TOO_SHORT', 'Minimum reservation length is 15 minutes.');

  const now = nowInLabZone();
  if (date < now.date || (date === now.date && startM < now.minutes)) {
    return fail('PAST_SLOT', 'Reservations cannot start in the past.');
  }

  const openM = toMinutes(lab.openTime);
  const closeM = toMinutes(lab.closeTime);
  if (startM < openM || endM > closeM) {
    return fail('OUTSIDE_HOURS', `${lab.name} operates ${lab.openTime} – ${lab.closeTime}. Choose a slot inside operating hours.`);
  }
  if (workingQty === 0) return fail('UNDER_MAINTENANCE', 'This equipment is under maintenance and cannot be booked.');

  if (userId) {
    const late = await Reservation.findOne({
      user: userId, status: 'IN-LAB', $or: [{ date: { $lt: now.date } }, { date: now.date, endMinutes: { $lt: now.minutes } }],
    }).select('ref equipmentName').session(session ?? null).lean();
    if (late) return fail('OVERDUE_ITEM', `Return ${late.equipmentName} (booking ${late.ref}) before booking again. It is overdue.`);
  }

  const bookings = await dayBookings(equipment._id, date, session, now);

  const ownBookings = userId ? bookings.filter((b) => String(b.user) === String(userId)) : [];
  const own = ownBookings.find((b) => overlaps(b, startM, endM));
  if (own) {
    return fail('ALREADY_BOOKED', own.notReturned
      ? `You still have a unit of this equipment (booking ${own.ref}). Return it before booking another.`
      : `You already hold a unit of this equipment on ${date} from ${own.startTime} to ${own.endTime} (booking ${own.ref}).`);
  }

  const { peak, at } = peakUsage(bookings, startM, endM);
  const unitsFree = Math.max(0, workingQty - peak);
  if (unitsFree === 0) {
    // Name the booking that frees a unit first, out of those in use at the full moment.
    const clash = bookings
      .filter((b) => b.startMinutes <= at && b.endMinutes > at)
      .sort((a, b) => a.endMinutes - b.endMinutes)[0];
    const kind = workingQty < equipment.totalQty ? 'working unit' : 'unit';
    const units = workingQty === 1 ? `the only ${kind} is` : `all ${workingQty} ${kind}s are`;
    const detail = clash.notReturned
      ? `including booking ${clash.ref} by CMS ${maskCms(clash.cmsId)}, which has not been returned yet`
      : `including ${clash.startTime} to ${clash.endTime} (booking ${clash.ref} by CMS ${maskCms(clash.cmsId)})`;
    return fail('SLOT_CONFLICT', `Scheduling conflict: ${units} reserved on ${date} during this time, ${detail}.`, {
      unitsFree: 0,
      conflict: { ref: clash.ref, startTime: clash.startTime, endTime: clash.endTime, cmsMasked: maskCms(clash.cmsId), status: clash.status },
      suggestion: earliestFreeWindow(bookings, duration, openM, closeM, {
        notBefore: date === now.date ? now.minutes : 0, totalQty: workingQty, own: ownBookings,
      }),
      waitlistable: true,
    });
  }

  return { ...base, unitsFree, available: true, code: 'AVAILABLE', reason: base.requiresApproval
    ? 'Slot is available. FYP/Research equipment needs lab-instructor approval.'
    : 'Slot is available.' };
}

/** HTTP status for a failed evaluation: rule violations are 422, contention is 409. */
export function statusForSlotCode(code) {
  return ['SLOT_CONFLICT', 'ALREADY_BOOKED', 'UNDER_MAINTENANCE', 'OVERDUE_ITEM'].includes(code) ? 409 : 422;
}

export function loadEquipmentForBooking(equipmentId, session) {
  return Equipment.findById(equipmentId).populate('lab').session(session ?? null);
}

/**
 * Creates a reservation inside the caller's transaction.
 * Writing the equipment document (bookingSeq) makes concurrent bookings of the same item collide,
 * so one of them retries and then counts the other's booking (D-011). Without it, two students
 * could both take the last unit.
 */
export async function bookInSession(session, { user, equipmentId, fields, fromWaitlist = false }) {
  const equipment = await loadEquipmentForBooking(equipmentId, session);
  if (!equipment) throw ApiError.notFound('Equipment');

  const slot = await evaluateSlot(equipment, fields, { session, userId: user._id });
  if (!slot.available) {
    throw new ApiError(statusForSlotCode(slot.code), slot.code, slot.reason, {
      details: { conflict: slot.conflict, suggestion: slot.suggestion, waitlistable: Boolean(slot.waitlistable) },
    });
  }

  const seq = await nextSeq('reservation', session);
  const year = fields.date.slice(0, 4);
  const [reservation] = await Reservation.create([{
    ref: `PASS-${year}-${fields.cmsId}-${String(seq).padStart(2, '0')}`,
    equipment: equipment._id,
    lab: equipment.lab._id,
    user: user._id,
    equipmentName: equipment.name,
    equipmentTag: equipment.tag,
    studentName: fields.studentName,
    cmsId: fields.cmsId,
    email: fields.email,
    department: fields.department,
    purpose: fields.purpose,
    supervisor: fields.supervisor,
    date: fields.date,
    startTime: fields.startTime,
    endTime: fields.endTime,
    status: slot.requiresApproval ? 'PENDING' : 'CONFIRMED',
    requiresApproval: slot.requiresApproval,
    fromWaitlist,
  }], { session });

  await lockEquipment(equipment._id, session);
  if (slot.requiresApproval) {
    await notifyLabStaff(equipment.lab._id, {
      type: 'REQUEST', title: 'New approval request', body: `${reservation.studentName} requested ${describeSlot(reservation)}.`,
    }, session);
  }
  return reservation;
}

/**
 * NEW IN A3 — auto-promotion. Walks the WAITING queue (oldest first) for this item and date,
 * and books every entry whose window is now free. Entries whose slot has already started are expired.
 * Returns the promoted reservations.
 */
export async function promoteWaitlist(equipmentId, date, session) {
  const queue = await WaitlistEntry.find({ equipment: equipmentId, date, status: 'WAITING' })
    .sort({ createdAt: 1 }).populate('user').session(session);
  const promoted = [];

  for (const entry of queue) {
    const equipment = await loadEquipmentForBooking(equipmentId, session);
    if (!equipment) break;

    const fields = {
      studentName: entry.studentName, cmsId: entry.cmsId, email: entry.email, department: entry.department,
      purpose: entry.purpose, supervisor: entry.supervisor, date: entry.date, startTime: entry.startTime, endTime: entry.endTime,
    };
    const slot = await evaluateSlot(equipment, fields, { session, userId: entry.user?._id });
    if (slot.code === 'PAST_SLOT') {
      entry.status = 'EXPIRED';
      entry.resolvedAt = new Date();
      await entry.save({ session });
      continue;
    }
    if (!slot.available || !entry.user) continue;

    const reservation = await bookInSession(session, { user: entry.user, equipmentId, fields, fromWaitlist: true });
    entry.status = 'PROMOTED';
    entry.reservation = reservation._id;
    entry.resolvedAt = new Date();
    await entry.save({ session });
    await notify([entry.user._id], {
      type: 'PROMOTED', title: 'You got the slot', link: '/bookings',
      body: `A unit became free: ${describeSlot(reservation)}. ${reservation.status === 'PENDING' ? 'The lab still has to approve it.' : `Your pass is ${reservation.ref}.`}`,
    }, session);
    promoted.push(reservation);
  }
  return promoted;
}

/** Offers newly free units to every waiting student, day by day. */
export async function promoteAllWaiting(equipmentId, session) {
  const today = nowInLabZone().date;
  const dates = await WaitlistEntry.distinct('date', { equipment: equipmentId, status: 'WAITING', date: { $gte: today } }).session(session);
  const promoted = [];
  for (const date of dates.sort()) promoted.push(...await promoteWaitlist(equipmentId, date, session));
  return promoted;
}
