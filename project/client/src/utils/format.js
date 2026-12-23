/** Display helpers. Missing values fall back to an em dash, never "undefined"/"null". */
export const DASH = '—';

export const DEPARTMENTS = [
  'BS Software Engineering - SE15B',
  'BS Computer Science - CS14A',
  'BS Electrical Engineering - EE12',
  'MS Computer Science / AI',
];
export const PURPOSES = [
  'Course Lab Assignment (CS344 Web Engg)',
  'Final Year Project (FYP) Milestone',
  'Faculty Supervised Research',
  'Society / Hardware Hackathon',
];
export const CATEGORIES = ['Oscilloscopes', 'FPGA Boards', 'AI & Robotics', '3D Printers', 'Signal Generators', 'Logic Analyzers'];
export const CLEARANCES = ['Open', 'FYP/Research'];
export const SCHOOLS = [
  'SEECS - Department of Computing',
  'SEECS - Department of Electrical Engg',
  'SMME - School of Mechanical & Mfg',
  'SCME - Chemical & Materials',
];
export const MAX_SESSION_MINUTES = 240;

export const show = (v) => (v === undefined || v === null || v === '' ? DASH : v);

export function toMinutes(hhmm) {
  if (!/^\d{2}:\d{2}$/.test(hhmm ?? '')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function hours(minutes) {
  if (!Number.isFinite(minutes)) return DASH;
  return `${Number((minutes / 60).toFixed(2))} h`;
}

/** "Thu, 3 Dec 2026" from "2026-12-03" (parsed as a calendar date, no timezone shift). */
export function formatDate(iso, opts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '')) return DASH;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
}

export function formatDateTime(value) {
  if (!value) return DASH;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' });
}

/** Today's date and time in Pakistan, for <input min> limits and defaults. */
export function labNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "45 min", "3 h 20 min", "2 days" */
export function duration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  return `${Math.floor(minutes / 1440)} days`;
}

export function timeAgo(value) {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  return minutes < 48 * 60 ? `${minutes < 60 ? duration(minutes) : `${Math.floor(minutes / 60)} h`} ago` : formatDateTime(value);
}

export const initials = (name = '') => name.replace(/^Engr\.\s*/, '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
