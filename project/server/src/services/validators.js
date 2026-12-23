/**
 * Boundary validation for request bodies that are not a 1:1 Mongoose document
 * (booking forms, passwords, checklists). Browser validation is never trusted:
 * every rule here is re-checked even if the client already enforced it.
 */
import { ApiError } from '../utils/ApiError.js';
import { str, objectId } from '../utils/input.js';
import { TIME_RE, isRealDate } from '../utils/time.js';
import { DEPARTMENTS, PURPOSES, CMS_RE, NAME_RE, EMAIL_RE, RETURN_CONDITIONS, TICKET_KINDS, TICKET_OUTCOMES } from '../models/constants.js';

export const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/;
export const PASSWORD_MESSAGE = 'Use 8–72 characters with an uppercase letter, a lowercase letter and a digit.';

class Checker {
  constructor(body) { this.body = body ?? {}; this.errors = {}; this.out = {}; }

  text(field, { min = 1, max = 200, re, reMsg, label } = {}) {
    const v = str(this.body[field], { max: max + 1 });
    if (v.length < min) this.errors[field] = min <= 1 ? `${label ?? 'This field'} is required.` : `Must be at least ${min} characters.`;
    else if (v.length > max) this.errors[field] = `Must be at most ${max} characters.`;
    else if (re && !re.test(v)) this.errors[field] = reMsg ?? 'Invalid format.';
    else this.out[field] = v;
    return this;
  }

  oneOf(field, allowed) {
    const v = this.body[field];
    if (typeof v !== 'string' || !allowed.includes(v)) this.errors[field] = 'Select one of the allowed options.';
    else this.out[field] = v;
    return this;
  }

  date(field) {
    const v = this.body[field];
    if (!isRealDate(v)) this.errors[field] = 'Enter a valid date (YYYY-MM-DD).';
    else this.out[field] = v;
    return this;
  }

  time(field) {
    const v = this.body[field];
    if (typeof v !== 'string' || !TIME_RE.test(v)) this.errors[field] = 'Enter a valid time (HH:MM).';
    else this.out[field] = v;
    return this;
  }

  mustBeTrue(field, message) {
    if (this.body[field] !== true) this.errors[field] = message;
    return this;
  }

  add(field, message) { this.errors[field] = message; return this; }

  done() {
    if (Object.keys(this.errors).length) throw ApiError.validation(this.errors);
    return this.out;
  }
}

export const check = (body) => new Checker(body);

/**
 * Booking / waitlist body. Ownership: a student can only book under their own CMS ID
 * (403 OWNERSHIP_MISMATCH), exactly as in A2.
 */
export function validateBookingBody(body, user) {
  const c = check(body)
    .text('studentName', { min: 3, max: 80, re: NAME_RE, reMsg: 'Use letters, spaces, dots and hyphens only.' })
    .text('cmsId', { min: 6, max: 6, re: CMS_RE, reMsg: 'NUST CMS ID must be exactly 6 digits.' })
    .text('email', { min: 3, max: 120, re: EMAIL_RE, reMsg: 'Enter a valid email address.' })
    .oneOf('department', DEPARTMENTS)
    .oneOf('purpose', PURPOSES)
    .text('supervisor', { min: 3, max: 80 })
    .date('date').time('startTime').time('endTime')
    .mustBeTrue('compliance', 'You must accept the lab safety and return policy.');

  const equipmentId = objectId(body?.equipmentId, 'Equipment');
  if (!c.errors.cmsId && c.out.cmsId !== user.cmsId) {
    throw new ApiError(403, 'OWNERSHIP_MISMATCH', 'CMS ID does not match the signed-in student. You can only reserve for yourself.', {
      fields: { cmsId: 'Must match your signed-in CMS ID.' },
    });
  }
  const fields = c.done();
  fields.email = fields.email.toLowerCase();
  return { equipmentId, fields };
}

export function validateReturnBody(body) {
  const c = check(body).oneOf('condition', RETURN_CONDITIONS)
    .mustBeTrue('checklist', 'Complete all inspection checklist items.');
  const notes = str(body?.notes, { max: 301 });
  if (notes.length > 300) c.add('notes', 'Notes must be at most 300 characters.');
  if (body?.condition === 'Damaged' && notes.length < 5) c.add('notes', 'Describe the damage in at least 5 characters.');
  return { ...c.done(), notes };
}

export function validateTicketBody(body) {
  const c = check(body).oneOf('kind', TICKET_KINDS).text('description', { min: 5, max: 300 });
  const units = Number(body?.units);
  if (!Number.isInteger(units) || units < 1 || units > 50) c.add('units', 'Enter a whole number from 1 to 50.');
  const equipmentId = objectId(body?.equipmentId, 'Equipment');
  return { equipmentId, fields: { ...c.done(), units } };
}

export function validateResolveBody(body) {
  return check(body).oneOf('outcome', TICKET_OUTCOMES).text('resolution', { min: 5, max: 300 }).done();
}
