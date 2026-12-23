/**
 * Maintenance tickets: which units are out of service, why, and what happened to them.
 * Out-of-service units are the sum of open tickets, so they are never stored on the equipment.
 */
import { MaintenanceTicket, Reservation, nextSeq } from '../models/index.js';
import { ACTIVE_STATUSES } from '../models/constants.js';
import { ApiError } from '../utils/ApiError.js';
import { nowInLabZone } from '../utils/time.js';
import { bookingsOverCapacity, outOfServiceUnits } from './availability.js';
import { lockEquipment, promoteAllWaiting } from './scheduling.js';
import { describeSlot, notify, notifyAdmins } from './notifications.js';

/** Upcoming bookings that no longer fit the working units. The latest bookings are the ones at risk. */
async function bookingsAtRisk(equipment, session) {
  const today = nowInLabZone().date;
  const rows = await Reservation.find({
    equipment: equipment._id, status: { $in: ACTIVE_STATUSES }, date: { $gte: today },
  }).sort({ createdAt: 1 }).session(session).lean();
  const working = equipment.totalQty - await outOfServiceUnits(equipment._id, session);
  const byDate = Map.groupBy(rows, (r) => r.date);
  return [...byDate.values()].flatMap((day) => bookingsOverCapacity(day, working)).filter((r) => r.status !== 'IN-LAB');
}

/** Takes units out of service. Runs in the caller's transaction. */
export async function openTicket(session, { equipmentId, kind, units, description, user, reservation = null }) {
  const equipment = await lockEquipment(equipmentId, session);
  if (!equipment) throw ApiError.notFound('Equipment');
  const out = await outOfServiceUnits(equipment._id, session);
  // A unit a student is holding cannot be put aside. It gets its ticket at the return inspection.
  const withStudents = await Reservation.countDocuments({ equipment: equipment._id, status: 'IN-LAB' }).session(session);
  const onShelf = equipment.totalQty - out - withStudents;
  if (units > onShelf) {
    throw ApiError.validation({ units: onShelf > 0 ? `Only ${onShelf} working unit(s) are on the shelf.` : 'No working unit is on the shelf.' });
  }
  const seq = await nextSeq('ticket', session);
  const [ticket] = await MaintenanceTicket.create([{
    ref: `MT-${nowInLabZone().date.slice(0, 4)}-${String(seq).padStart(3, '0')}`,
    equipment: equipment._id, lab: equipment.lab, equipmentName: equipment.name, equipmentTag: equipment.tag,
    kind, units, description, reservation, reportedBy: user._id,
  }], { session });

  const atRisk = await bookingsAtRisk(equipment, session);
  for (const r of atRisk) {
    await notify([r.user], {
      type: 'AT_RISK', title: 'Your booking may be affected', link: '/bookings',
      body: `A unit is out of service, so there may not be one for ${describeSlot(r)}. Check with the lab, or choose another time.`,
    }, session);
  }
  if (kind === 'Damage') {
    await notifyAdmins({ type: 'DAMAGE', title: `Damage reported: ${equipment.name}`, body: `${ticket.ref}, ${units} unit(s). ${description}` }, session);
  }
  return { ticket, atRisk };
}

/** Closes a ticket. Repaired units go back into service; written-off units leave the inventory. */
export async function resolveTicket(session, { ticketId, outcome, resolution, user }) {
  const ticket = await MaintenanceTicket.findById(ticketId).session(session);
  if (ticket.status !== 'OPEN') throw ApiError.conflict('INVALID_TRANSITION', `Ticket ${ticket.ref} is already resolved.`);
  const equipment = await lockEquipment(ticket.equipment, session);

  if (outcome === 'WrittenOff' && equipment) {
    if (equipment.totalQty <= ticket.units) {
      throw ApiError.conflict('LAST_UNIT', 'These are the last units of this asset. Resolve the ticket, then retire the asset from the inventory.');
    }
    equipment.totalQty -= ticket.units;
    await equipment.save({ session });
  }
  ticket.set({ status: 'RESOLVED', outcome, resolution, resolvedBy: user._id, resolvedAt: new Date() });
  await ticket.save({ session });
  return outcome === 'Repaired' && equipment ? promoteAllWaiting(equipment._id, session) : [];
}
