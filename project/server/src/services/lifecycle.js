/**
 * Time-based rules for bookings.
 *
 *   Collection   a unit can be collected from 15 min before the start until 30 min after it
 *   Not collected  after that the booking becomes NO_SHOW and the unit is free again
 *   No decision  a request still PENDING at its start time becomes EXPIRED
 *   Overdue      IN-LAB after the end time; calculated, not stored
 *
 * sweep() applies them. The server runs it every minute (server.js). Each booking is re-checked
 * inside its own transaction, so running it twice, or on two servers, changes nothing extra.
 */
import { Reservation, WaitlistEntry } from '../models/index.js';
import { nowInLabZone, toHHMM } from '../utils/time.js';
import { inTransaction, lockEquipment, promoteWaitlist } from './scheduling.js';
import { describeSlot, notify, notifyLabStaff } from './notifications.js';

export const COLLECT_EARLY_MINUTES = 15;
export const COLLECT_LATE_MINUTES = 30;

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Minutes from the start of the booking's day until now. Negative while that day is still ahead. */
const minutesIntoDay = (booking, now) => daysBetween(booking.date, now.date) * 1440 + now.minutes;

/** When a CONFIRMED booking can be collected, and whether that is early, open or over right now. */
export function collectionWindow(booking, now = nowInLabZone()) {
  const opens = Math.max(0, booking.startMinutes - COLLECT_EARLY_MINUTES);
  const closes = Math.min(booking.startMinutes + COLLECT_LATE_MINUTES, booking.endMinutes);
  const t = minutesIntoDay(booking, now);
  return { opens: toHHMM(opens), closes: toHHMM(closes), state: t < opens ? 'early' : t < closes ? 'open' : 'over' };
}

/** How long a checked-out unit is past its end time, in minutes. 0 when it is not late. */
export function lateMinutes(booking, now = nowInLabZone()) {
  return Math.max(0, minutesIntoDay(booking, now) - booking.endMinutes);
}

/** Adds the calculated fields the website needs to a plain reservation object. */
export function withLiveState(booking, now = nowInLabZone()) {
  if (booking.status === 'IN-LAB') return { ...booking, overdueMinutes: lateMinutes(booking, now) };
  if (booking.status === 'CONFIRMED') return { ...booking, collection: collectionWindow(booking, now) };
  return booking;
}

/** MongoDB filter for units that are out past their end time. */
export const overdueFilter = (now = nowInLabZone()) => ({
  status: 'IN-LAB',
  $or: [{ date: { $lt: now.date } }, { date: now.date, endMinutes: { $lt: now.minutes } }],
});

/** Closes one booking that nobody collected or decided on. Returns the new status, or null if it no longer applies. */
async function closeStale(id, now) {
  return inTransaction(async (session) => {
    const booking = await Reservation.findById(id).session(session);
    if (!booking) return null;
    const noShow = booking.status === 'CONFIRMED' && collectionWindow(booking, now).state === 'over';
    const undecided = booking.status === 'PENDING' && minutesIntoDay(booking, now) >= booking.startMinutes;
    if (!noShow && !undecided) return null;

    booking.status = noShow ? 'NO_SHOW' : 'EXPIRED';
    booking.closedAt = new Date();
    await booking.save({ session });
    await lockEquipment(booking.equipment, session);

    if (noShow) {
      await notify([booking.user], {
        type: 'NO_SHOW', title: 'Booking released', link: '/bookings',
        body: `You did not collect ${describeSlot(booking)}, so the unit was released.`,
      }, session);
      await notifyLabStaff(booking.lab, {
        type: 'NO_SHOW', title: 'Equipment not collected', body: `${booking.studentName} did not collect ${describeSlot(booking)}.`,
      }, session);
    } else {
      await notify([booking.user], {
        type: 'EXPIRED', title: 'Request expired', link: '/bookings',
        body: `The lab did not decide on ${describeSlot(booking)} before it started.`,
      }, session);
    }
    if (booking.date >= now.date) await promoteWaitlist(booking.equipment, booking.date, session);
    return booking.status;
  });
}

/** Tells the student and the lab once that a unit is late. */
async function flagOverdue(id) {
  return inTransaction(async (session) => {
    const booking = await Reservation.findOneAndUpdate(
      { _id: id, status: 'IN-LAB', overdueNotifiedAt: null }, { overdueNotifiedAt: new Date() }, { session },
    );
    if (!booking) return false;
    await notify([booking.user], {
      type: 'OVERDUE', title: 'Return overdue', link: '/bookings',
      body: `${booking.equipmentName} was due back on ${booking.date} at ${booking.endTime}. Return it now. You cannot make new bookings until then.`,
    }, session);
    await notifyLabStaff(booking.lab, {
      type: 'OVERDUE', title: 'Equipment overdue',
      body: `${booking.studentName} (CMS ${booking.cmsId}) has not returned ${booking.equipmentName}, due ${booking.date} at ${booking.endTime}.`,
    }, session);
    return true;
  });
}

export async function sweep(now = nowInLabZone()) {
  const result = { noShows: 0, expired: 0, overdue: 0, waitlistExpired: 0 };

  const waits = await WaitlistEntry.updateMany(
    { status: 'WAITING', $or: [{ date: { $lt: now.date } }, { date: now.date, startMinutes: { $lt: now.minutes } }] },
    { status: 'EXPIRED', resolvedAt: new Date() },
  );
  result.waitlistExpired = waits.modifiedCount;

  const stale = await Reservation.find({
    status: { $in: ['CONFIRMED', 'PENDING'] },
    $or: [{ date: { $lt: now.date } }, { date: now.date, startMinutes: { $lte: now.minutes } }],
  }).select('_id').lean();
  for (const { _id } of stale) {
    const status = await closeStale(_id, now);
    if (status === 'NO_SHOW') result.noShows += 1;
    if (status === 'EXPIRED') result.expired += 1;
  }

  const late = await Reservation.find({ ...overdueFilter(now), overdueNotifiedAt: null }).select('_id').lean();
  for (const { _id } of late) if (await flagOverdue(_id)) result.overdue += 1;
  return result;
}

/** Runs sweep() now and then every minute. Returns a function that stops it. */
export function startSweeper(everyMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await sweep();
      if (Object.values(r).some(Boolean)) console.log('[LabShaib sweep]', r);
    } catch (err) {
      console.error('[LabShaib sweep] failed, will retry:', err.message);
    } finally { running = false; }
  };
  tick();
  const timer = setInterval(tick, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
