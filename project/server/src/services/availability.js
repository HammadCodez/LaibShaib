/**
 * Availability engine — how many units of an asset are free during a time window.
 *
 * Nothing here is stored. Free units are always calculated from the bookings themselves, so the
 * number cannot drift, and a booking for next week does not make a unit look busy today.
 *
 *   A window is free when   (most units in use at any moment inside it) < working units
 *   Working units           totalQty minus the units on open maintenance tickets
 *
 * Units of one asset are interchangeable, so the most units in use at the same moment is what
 * matters, not how many bookings touch the window. Example with 2 units:
 *   09–10 and 10–11 both touch a 09–11 request, but only one unit is ever in use, so it fits.
 */
import { MaintenanceTicket, Reservation } from '../models/index.js';
import { ACTIVE_STATUSES } from '../models/constants.js';
import { SLOT_STEP_MINUTES, nowInLabZone, toHHMM } from '../utils/time.js';

export const DAY_MINUTES = 24 * 60;

/* ---------- Pure calculations (no database) ---------- */

/** The project's conflict rule: StartA < EndB AND EndA > StartB. */
export const overlaps = (booking, startM, endM) => startM < booking.endMinutes && endM > booking.startMinutes;

/**
 * The most units in use at any moment in [startM, endM), and when that first happens.
 * Usage only rises when a booking starts, so checking the window start and each booking start is enough.
 */
export function peakUsage(bookings, startM, endM) {
  const touching = bookings.filter((b) => overlaps(b, startM, endM));
  const moments = [startM, ...touching.map((b) => b.startMinutes).filter((m) => m > startM)].sort((a, b) => a - b);
  let peak = 0;
  let at = startM;
  for (const m of moments) {
    const used = touching.filter((b) => b.startMinutes <= m && b.endMinutes > m).length;
    if (used > peak) { peak = used; at = m; }
  }
  return { peak, at };
}

/** First window of the same length, scanned in 15-minute steps, with a unit free and clear of the student's `own` bookings. */
export function earliestFreeWindow(bookings, duration, openM, closeM, { notBefore = 0, totalQty = 1, own = [] } = {}) {
  const from = Math.max(openM, Math.ceil(notBefore / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES);
  for (let s = from; s + duration <= closeM; s += SLOT_STEP_MINUTES) {
    const clearOfOwn = !own.some((b) => overlaps(b, s, s + duration));
    if (clearOfOwn && peakUsage(bookings, s, s + duration).peak < totalQty) {
      return { startTime: toHHMM(s), endTime: toHHMM(s + duration) };
    }
  }
  return null;
}

/** Splits opening hours into stretches with a constant number of units in use, for the day timeline. */
export function usageBands(bookings, openM, closeM, totalQty) {
  const edges = new Set([openM, closeM]);
  for (const b of bookings) {
    for (const m of [b.startMinutes, b.endMinutes]) if (m > openM && m < closeM) edges.add(m);
  }
  const points = [...edges].sort((a, b) => a - b);
  const bands = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const used = peakUsage(bookings, points[i], points[i + 1]).peak;
    const last = bands.at(-1);
    if (last && last.used === used) last.endTime = toHHMM(points[i + 1]);
    else bands.push({ startTime: toHHMM(points[i]), endTime: toHHMM(points[i + 1]), used, free: Math.max(0, totalQty - used) });
  }
  return bands;
}

/** Bookings that do not fit when only `capacity` units work. Earlier entries in the list keep their place. */
export function bookingsOverCapacity(bookings, capacity) {
  const kept = [];
  const over = [];
  for (const b of bookings) {
    if (peakUsage(kept, b.startMinutes, b.endMinutes).peak < capacity) kept.push(b);
    else over.push(b);
  }
  return over;
}

/**
 * Adjusts stored booking times to what is physically true today. A unit that is checked out stays
 * out until it is returned, even if its booked time is over or the booking is for another day.
 */
export function asHeldOn(date, booking, now) {
  if (date !== now.date || booking.status !== 'IN-LAB') return booking;
  if (booking.date !== date) return { ...booking, startMinutes: 0, endMinutes: DAY_MINUTES, notReturned: true };
  const late = booking.endMinutes <= now.minutes;
  return {
    ...booking,
    startMinutes: Math.min(booking.startMinutes, now.minutes),
    endMinutes: late ? DAY_MINUTES : booking.endMinutes,
    ...(late ? { notReturned: true } : {}),
  };
}

/* ---------- Database lookups ---------- */

const FIELDS = 'equipment user ref cmsId date startTime endTime startMinutes endMinutes status';

const heldOnFilter = (date, now) => ({
  status: { $in: ACTIVE_STATUSES },
  ...(date === now.date ? { $or: [{ date }, { status: 'IN-LAB' }] } : { date }),
});

/** Units of one asset on open maintenance tickets. */
export async function outOfServiceUnits(equipmentId, session) {
  const open = await MaintenanceTicket.find({ equipment: equipmentId, status: 'OPEN' }).select('units').session(session ?? null).lean();
  return open.reduce((sum, t) => sum + t.units, 0);
}

/** Bookings that hold a unit of one asset on one date, earliest first. */
export async function dayBookings(equipmentId, date, session, now = nowInLabZone()) {
  const rows = await Reservation.find({ equipment: equipmentId, ...heldOnFilter(date, now) })
    .select(FIELDS).sort({ startMinutes: 1, createdAt: 1 }).session(session ?? null).lean();
  return rows.map((b) => asHeldOn(date, b, now)).sort((a, b) => a.startMinutes - b.startMinutes);
}

/**
 * The most units already promised at one moment, from today onwards.
 * An instructor cannot reduce the number of units below this.
 */
export async function upcomingPeak(equipmentId, session, now = nowInLabZone()) {
  const rows = await Reservation.find({
    equipment: equipmentId, status: { $in: ACTIVE_STATUSES }, $or: [{ date: { $gte: now.date } }, { status: 'IN-LAB' }],
  }).select(FIELDS).session(session ?? null).lean();
  const dates = new Set([now.date, ...rows.map((b) => b.date)]);
  let peak = 0;
  for (const date of dates) {
    const held = rows
      .filter((b) => b.date === date || (date === now.date && b.status === 'IN-LAB'))
      .map((b) => asHeldOn(date, b, now));
    peak = Math.max(peak, peakUsage(held, 0, DAY_MINUTES).peak);
  }
  return peak;
}

/**
 * Adds today's live numbers to plain equipment objects using two queries for the whole list:
 *   outOfServiceQty  units on open maintenance tickets
 *   availableQty     working units free at this moment
 *   peakToday        most units in use at one moment today
 *   status           'Maintenance' with no working units, 'Reserved' when all of them are in use
 */
export async function withAvailability(items, now = nowInLabZone()) {
  const ids = items.map((i) => i._id);
  const [rows, tickets] = await Promise.all([
    Reservation.find({ equipment: { $in: ids }, ...heldOnFilter(now.date, now) }).select(FIELDS).lean(),
    MaintenanceTicket.find({ equipment: { $in: ids }, status: 'OPEN' }).select('equipment units').lean(),
  ]);
  const outById = new Map();
  for (const t of tickets) outById.set(String(t.equipment), (outById.get(String(t.equipment)) ?? 0) + t.units);
  const byItem = new Map();
  for (const row of rows) {
    const key = String(row.equipment);
    byItem.set(key, [...(byItem.get(key) ?? []), asHeldOn(now.date, row, now)]);
  }
  return items.map((item) => {
    const held = byItem.get(String(item._id)) ?? [];
    const outOfServiceQty = Math.min(item.totalQty, outById.get(String(item._id)) ?? 0);
    const working = item.totalQty - outOfServiceQty;
    const inUse = peakUsage(held, now.minutes, now.minutes + 1).peak;
    const availableQty = Math.max(0, working - inUse);
    const status = working === 0 ? 'Maintenance' : availableQty > 0 ? 'Available' : 'Reserved';
    return { ...item, status, availableQty, outOfServiceQty, peakToday: Math.min(item.totalQty, peakUsage(held, 0, DAY_MINUTES).peak) };
  });
}

/** Totals for a list returned by withAvailability(). Utilisation is today's busiest moment as a % of all units. */
export function summariseUnits(items) {
  const sum = (pick) => items.reduce((total, item) => total + pick(item), 0);
  const totalUnits = sum((i) => i.totalQty);
  const peakUnits = sum((i) => i.peakToday);
  return {
    totalUnits,
    freeUnits: sum((i) => i.availableQty),
    peakUnits,
    maintenanceUnits: sum((i) => i.outOfServiceQty),
    maintenanceCount: sum((i) => (i.status === 'Maintenance' ? 1 : 0)),
    utilization: totalUnits ? Math.round((peakUnits / totalUnits) * 100) : 0,
  };
}
