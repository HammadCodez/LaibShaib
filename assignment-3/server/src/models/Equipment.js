import mongoose from 'mongoose';
import { CATEGORIES, CLEARANCES, EQUIPMENT_STATUSES, TAG_RE } from './constants.js';
import { imageUrlFor } from '../utils/image.js';

/** Optional product photo, stored in MongoDB (works on hosts without a persistent disk). Never sent in lists. */
const imageSchema = new mongoose.Schema({ data: Buffer, contentType: String }, { _id: false });

const equipmentSchema = new mongoose.Schema(
  {
    tag: {
      type: String, required: [true, 'Asset tag is required.'], unique: true, trim: true, uppercase: true,
      match: [TAG_RE, 'Asset tag must look like NUST-SEECS-EQ-009.'],
    },
    name: { type: String, required: [true, 'Name is required.'], trim: true, minlength: [3, 'At least 3 characters.'], maxlength: [150, 'At most 150 characters.'] },
    category: { type: String, required: [true, 'Category is required.'], enum: CATEGORIES },
    lab: { type: mongoose.Schema.Types.ObjectId, ref: 'Lab', required: true, index: true },
    totalQty: {
      type: Number, required: [true, 'Quantity is required.'],
      min: [1, 'Quantity must be 1–50.'], max: [50, 'Quantity must be 1–50.'],
      validate: { validator: Number.isInteger, message: 'Quantity must be a whole number.' },
    },
    availableQty: {
      type: Number, required: true, min: [0, 'Available units cannot be negative.'],
      validate: { validator(v) { return this.totalQty == null || v <= this.totalQty; }, message: 'Available units cannot exceed total units.' },
    },
    status: { type: String, required: true, enum: EQUIPMENT_STATUSES, default: 'Available' },
    clearance: { type: String, required: [true, 'Clearance is required.'], enum: CLEARANCES },
    specs: { type: String, required: [true, 'Specifications are required.'], trim: true, minlength: [10, 'At least 10 characters.'], maxlength: [500, 'At most 500 characters.'] },
    /** Bumped inside every booking transaction so concurrent bookings collide on this document (D-011). */
    bookingSeq: { type: Number, default: 0 },
    image: { type: imageSchema, select: false },
    /** Timestamp of the current photo, or null. Drives the cache-busting image URL. */
    imageVersion: { type: Number, default: null },
  },
  { timestamps: true },
);

equipmentSchema.index({ status: 1, clearance: 1 });

equipmentSchema.set('toJSON', {
  transform(_doc, ret) { delete ret.__v; delete ret.bookingSeq; delete ret.image; ret.imageUrl = imageUrlFor(ret); return ret; },
});

export const Equipment = mongoose.model('Equipment', equipmentSchema);
