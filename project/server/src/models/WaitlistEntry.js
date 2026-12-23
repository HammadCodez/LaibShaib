import mongoose from 'mongoose';
import { WAITLIST_STATUSES, DEPARTMENTS, PURPOSES } from './constants.js';
import { TIME_RE, DATE_RE, toMinutes } from '../utils/time.js';

/**
 * NEW IN A3 — a student queued for a slot that was taken.
 * When the blocking booking is cancelled or rejected, the oldest WAITING entry whose
 * window is now free is promoted into a real reservation automatically.
 */
const waitlistSchema = new mongoose.Schema(
  {
    equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
    lab: { type: mongoose.Schema.Types.ObjectId, ref: 'Lab', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    studentName: { type: String, required: true },
    cmsId: { type: String, required: true },
    email: { type: String, required: true },
    department: { type: String, required: true, enum: DEPARTMENTS },
    purpose: { type: String, required: true, enum: PURPOSES },
    supervisor: { type: String, required: true },
    date: { type: String, required: true, match: DATE_RE },
    startTime: { type: String, required: true, match: TIME_RE },
    endTime: { type: String, required: true, match: TIME_RE },
    startMinutes: Number,
    endMinutes: Number,
    status: { type: String, enum: WAITLIST_STATUSES, default: 'WAITING' },
    reservation: { type: mongoose.Schema.Types.ObjectId, ref: 'Reservation', default: null },
    resolvedAt: Date,
  },
  { timestamps: true },
);

waitlistSchema.pre('validate', function deriveMinutes() {
  if (TIME_RE.test(this.startTime ?? '') && TIME_RE.test(this.endTime ?? '')) {
    this.startMinutes = toMinutes(this.startTime);
    this.endMinutes = toMinutes(this.endTime);
  }
});

// A student can hold only one WAITING spot for the same item + window.
waitlistSchema.index(
  { user: 1, equipment: 1, date: 1, startTime: 1, endTime: 1 },
  { unique: true, partialFilterExpression: { status: 'WAITING' } },
);
waitlistSchema.index({ equipment: 1, date: 1, status: 1, createdAt: 1 });

waitlistSchema.set('toJSON', { transform(_doc, ret) { delete ret.__v; return ret; } });

export const WaitlistEntry = mongoose.model('WaitlistEntry', waitlistSchema);
