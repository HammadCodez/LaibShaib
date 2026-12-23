import mongoose from 'mongoose';
import {
  RESERVATION_STATUSES, RETURN_CONDITIONS, DEPARTMENTS, PURPOSES, CMS_RE, NAME_RE, EMAIL_RE,
} from './constants.js';
import { TIME_RE, DATE_RE, toMinutes, MAX_SESSION_MINUTES, MIN_SESSION_MINUTES } from '../utils/time.js';

/**
 * A booking of one unit of one equipment item for one time window.
 * `startMinutes` / `endMinutes` are derived so the overlap rule
 * StartA < EndB AND EndA > StartB can run directly as a MongoDB query.
 */
const reservationSchema = new mongoose.Schema(
  {
    ref: { type: String, unique: true, sparse: true },
    equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
    lab: { type: mongoose.Schema.Types.ObjectId, ref: 'Lab', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Snapshot so history stays readable after an asset is retired.
    equipmentName: { type: String, required: true },
    equipmentTag: { type: String, required: true },

    studentName: { type: String, required: [true, 'Name is required.'], trim: true, minlength: [3, 'At least 3 characters.'], maxlength: [80, 'At most 80 characters.'], match: [NAME_RE, 'Use letters, spaces, dots and hyphens only.'] },
    cmsId: { type: String, required: [true, 'CMS ID is required.'], match: [CMS_RE, 'NUST CMS ID must be exactly 6 digits.'] },
    email: { type: String, required: [true, 'Email is required.'], lowercase: true, trim: true, match: [EMAIL_RE, 'Enter a valid email address.'] },
    department: { type: String, required: [true, 'Department is required.'], enum: DEPARTMENTS },
    purpose: { type: String, required: [true, 'Purpose is required.'], enum: PURPOSES },
    supervisor: { type: String, required: [true, 'Supervisor is required.'], trim: true, minlength: [3, 'At least 3 characters.'], maxlength: [80, 'At most 80 characters.'] },

    date: { type: String, required: [true, 'Date is required.'], match: [DATE_RE, 'Enter a valid date (YYYY-MM-DD).'] },
    startTime: { type: String, required: [true, 'Start time is required.'], match: [TIME_RE, 'Enter a valid time (HH:MM).'] },
    endTime: { type: String, required: [true, 'End time is required.'], match: [TIME_RE, 'Enter a valid time (HH:MM).'] },
    startMinutes: { type: Number },
    endMinutes: { type: Number },
    durationMinutes: {
      type: Number,
      min: [MIN_SESSION_MINUTES, 'Minimum reservation length is 15 minutes.'],
      max: [MAX_SESSION_MINUTES, `Maximum single session is ${MAX_SESSION_MINUTES / 60} hours.`],
    },

    status: { type: String, enum: RESERVATION_STATUSES, default: 'CONFIRMED', index: true },
    requiresApproval: { type: Boolean, default: false },
    decision: {
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: Date,
      reason: { type: String, trim: true, maxlength: [300, 'At most 300 characters.'] },
    },
    checkedInAt: Date,
    returnedAt: Date,
    /** Minutes past the end time when it was returned. */
    lateMinutes: { type: Number, default: 0 },
    /** When an uncollected or undecided booking was closed automatically. */
    closedAt: Date,
    overdueNotifiedAt: { type: Date, default: null },
    returnCondition: { type: String, enum: [...RETURN_CONDITIONS, null], default: null },
    returnNotes: { type: String, trim: true, maxlength: [300, 'At most 300 characters.'] },
    fromWaitlist: { type: Boolean, default: false },
  },
  { timestamps: true },
);

reservationSchema.pre('validate', function deriveMinutes() {
  if (TIME_RE.test(this.startTime ?? '') && TIME_RE.test(this.endTime ?? '')) {
    this.startMinutes = toMinutes(this.startTime);
    this.endMinutes = toMinutes(this.endTime);
    this.durationMinutes = this.endMinutes - this.startMinutes;
    if (this.endMinutes <= this.startMinutes) {
      this.invalidate('endTime', 'Session End Time must be strictly later than Start Time.');
    }
  }
});

// Serves the overlap query: same equipment + date + active status.
reservationSchema.index({ equipment: 1, date: 1, status: 1, startMinutes: 1 });

reservationSchema.set('toJSON', { transform(_doc, ret) { delete ret.__v; return ret; } });

export const Reservation = mongoose.model('Reservation', reservationSchema);
