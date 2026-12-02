/**
 * Scheduling engine — the single authority for slot rules (ported from A2 reservations.php).
 *
 *   Conflict:  StartA < EndB  AND  EndA > StartB   (same equipment, same date, active status)
 *   Quota:     15 min ≤ duration ≤ 240 min (4.0 h anti-hogging)
 *   Also:      no past slots, inside lab hours, not under maintenance, a unit must be free.
 *
 * New in A3:
 *   - FYP/Research-clearance equipment creates a PENDING booking that the lab's instructor approves.
 *   - Freed slots (cancel / reject / clean return) auto-promote the oldest waiting student.
 */
import mongoose from 'mongoose';
import { Equipment, Reservation, WaitlistEntry, nextSeq } from '../models/index.js';
import { ACTIVE_STATUSES } from '../models/constants.js';
import { ApiError } from '../utils/ApiError.js';
import {
  MAX_SESSION_MINUTES, MIN_SESSION_MINUTES, SLOT_STEP_MINUTES, toMinutes, toHHMM, maskCms, nowInLabZone,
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

/** Active bookings for one item on one date, earliest first. */
export function dayBookings(equipmentId, date, session) {
  return Reservation.find(
    { equipment: equipmentId, date, status: { $in: ACTIVE_STATUSES } },
    { ref: 1, cmsId: 1, startTime: 1, endTime: 1, startMinutes: 1, endMinutes: 1, status: 1 },
  ).sort({ startMinutes: 1 }).session(session ?? null).lean();
}

/** Scans in 15-minute steps for the first window of the same length that collides with nothing. */
export function earliestFreeWindow(bookings, duration, openM, closeM, notBeforeM = 0) {
  const from = Math.max(openM, Math.ceil(notBeforeM / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES);
  for (let s = from; s + duration <= closeM; s += SLOT_STEP_MINUTES) {
    const e = s + duration;
    if (!bookings.some((b) => s < b.endMinutes && e > b.startMinutes)) {
      return { startTime: toHHMM(s), endTime: toHHMM(e) };
    }
  }
  return null;
}

/**
 * Evaluates a requested window for an equipment document whose `lab` is populated.
 * Returns { available, code, reason, durationMinutes, conflict, suggestion, requiresApproval }.
 */
export async function evaluateSlot(equipment, { date, startTime, endTime }, session) {
  const startM = toMinutes(startTime);
  const endM = toMinutes(endTime);
  const duration = endM - startM;
  const lab = equipment.lab;
  const base = {
    available: false,
    durationMinutes: Math.max(0, duration),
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
  if (equipment.status === 'Maintenance') return fail('UNDER_MAINTENANCE', 'This equipment is under maintenance and cannot be booked.');

  const bookings = await dayBookings(equipment._id, date, session);
  const notBefore = date === now.date ? now.minutes : 0;
  const clash = bookings.find((b) => startM < b.endMinutes && endM > b.startMinutes);
  if (clash) {
    return fail(
      'SLOT_CONFLICT',
      `Scheduling conflict: already reserved on ${date} from ${clash.startTime} to ${clash.endTime} (booking ${clash.ref} by CMS ${maskCms(clash.cmsId)}).`,
      {
        conflict: { ref: clash.ref, startTime: clash.startTime, endTime: clash.endTime, cmsMasked: maskCms(clash.cmsId), status: clash.status },
        suggestion: earliestFreeWindow(bookings, duration, openM, closeM, notBefore),
        waitlistable: true,
      },
    );
  }
  if (equipment.availableQty <= 0) {
    return fail('NO_UNITS', 'All units of this equipment are currently reserved.', { waitlistable: true });
  }

  return { ...base, available: true, code: 'AVAILABLE', reason: base.requiresApproval
    ? 'Slot is available. FYP/Research equipment needs lab-instructor approval.'
    : 'Slot is available.' };
}

/** HTTP status for a failed evaluation: rule violations are 422, contention is 409. */
export function statusForSlotCode(code) {
  return ['SLOT_CONFLICT', 'NO_UNITS', 'UNDER_MAINTENANCE'].includes(code) ? 409 : 422;
}

export function loadEquipmentForBooking(equipmentId, session) {
  return Equipment.findById(equipmentId).populate('lab').session(session ?? null);
}

/**
 * Creates a reservation inside the caller's transaction.
 * Writing the equipment document (availableQty, bookingSeq) makes concurrent bookings of the same
 * item collide, so one of them retries and then sees the other's booking (D-011).
 */
export async function bookInSession(session, { user, equipmentId, fields, fromWaitlist = false }) {
  const equipment = await loadEquipmentForBooking(equipmentId, session);
  if (!equipment) throw ApiError.notFound('Equipment');

  const slot = await evaluateSlot(equipment, fields, session);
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

  equipment.availableQty -= 1;
  if (equipment.availableQty === 0) equipment.status = 'Reserved';
  equipment.bookingSeq += 1;
  await equipment.save({ session });

  return reservation;
}

/** Releases one unit back into the pool (cancel / reject / clean return). Maintenance items stay at 0. */
export async function releaseUnit(equipmentId, session) {
  const equipment = await Equipment.findById(equipmentId).session(session);
  if (!equipment || equipment.status === 'Maintenance') return;
  equipment.availableQty = Math.min(equipment.totalQty, equipment.availableQty + 1);
  if (equipment.status === 'Reserved' && equipment.availableQty > 0) equipment.status = 'Available';
  equipment.bookingSeq += 1;
  await equipment.save({ session });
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
    if (!equipment || equipment.status === 'Maintenance' || equipment.availableQty <= 0) break;

    const fields = {
      studentName: entry.studentName, cmsId: entry.cmsId, email: entry.email, department: entry.department,
      purpose: entry.purpose, supervisor: entry.supervisor, date: entry.date, startTime: entry.startTime, endTime: entry.endTime,
    };
    const slot = await evaluateSlot(equipment, fields, session);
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
    promoted.push(reservation);
  }
  return promoted;
}
