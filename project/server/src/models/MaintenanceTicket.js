import mongoose from 'mongoose';
import { TICKET_KINDS, TICKET_OUTCOMES, TICKET_STATUSES } from './constants.js';

/**
 * One fault or service job on some units of an asset. While a ticket is OPEN its units are out of
 * service. Resolved tickets stay as the asset's maintenance history.
 */
const ticketSchema = new mongoose.Schema(
  {
    ref: { type: String, unique: true, required: true },
    equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
    lab: { type: mongoose.Schema.Types.ObjectId, ref: 'Lab', required: true },
    // Snapshot so history stays readable after an asset is retired.
    equipmentName: { type: String, required: true },
    equipmentTag: { type: String, required: true },
    kind: { type: String, enum: TICKET_KINDS, required: true },
    units: { type: Number, required: true, min: 1, max: 50 },
    description: { type: String, required: true, trim: true, maxlength: 300 },
    /** The booking whose return inspection found the damage, if any. */
    reservation: { type: mongoose.Schema.Types.ObjectId, ref: 'Reservation', default: null },
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: TICKET_STATUSES, default: 'OPEN' },
    outcome: { type: String, enum: [...TICKET_OUTCOMES, null], default: null },
    resolution: { type: String, trim: true, maxlength: 300 },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: Date,
  },
  { timestamps: true },
);

ticketSchema.index({ equipment: 1, status: 1 });
ticketSchema.index({ lab: 1, createdAt: -1 });

export const MaintenanceTicket = mongoose.model('MaintenanceTicket', ticketSchema);
