/**
 * Date/time helpers. Lab bookings are wall-clock times in Pakistan (Asia/Karachi),
 * so "today" and "now" are computed in that zone regardless of the server's own TZ.
 */
import { env } from '../config/env.js';

export const MAX_SESSION_MINUTES = 240; // 4.0 hour anti-hogging quota (carried from A1/A2)
export const MIN_SESSION_MINUTES = 15;
export const SLOT_STEP_MINUTES = 15;

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function toHHMM(mins) {
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/** True only for a real calendar date in YYYY-MM-DD form (rejects 2026-02-31). */
export function isRealDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Where "now" comes from. Tests replace it so results do not depend on the time of day they run. */
let clock = () => new Date();
export function setClock(fn) { clock = fn ?? (() => new Date()); }

/** { date: 'YYYY-MM-DD', minutes: number } for the current moment in the lab timezone. */
export function nowInLabZone(at = clock()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: env.timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function maskCms(cms) {
  return typeof cms === 'string' && cms.length >= 3 ? `${cms.slice(0, 3)}***` : '***';
}
