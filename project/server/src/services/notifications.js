/**
 * In-app notifications. Always written in the same transaction as the event they describe,
 * so a message can never exist for something that was rolled back.
 */
import { Notification, User } from '../models/index.js';

export async function notify(userIds, { type, title, body, link = null }, session) {
  const docs = [...new Set(userIds.filter(Boolean).map(String))].map((user) => ({ user, type, title, body, link }));
  if (docs.length) await Notification.insertMany(docs, { session });
}

export async function notifyLabStaff(labId, message, session) {
  const staff = await User.find({ role: 'instructor', lab: labId }).select('_id').session(session ?? null).lean();
  await notify(staff.map((u) => u._id), { link: '/lab', ...message }, session);
}

export async function notifyAdmins(message, session) {
  const admins = await User.find({ role: 'superadmin' }).select('_id').session(session ?? null).lean();
  await notify(admins.map((u) => u._id), { link: '/admin', ...message }, session);
}

/** "Basys 3 on 2026-12-24, 10:00 to 12:00" */
export const describeSlot = (r) => `${r.equipmentName} on ${r.date}, ${r.startTime} to ${r.endTime}`;
