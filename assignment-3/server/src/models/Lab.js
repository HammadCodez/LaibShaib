import mongoose from 'mongoose';
import { SCHOOLS, LAB_CODE_RE } from './constants.js';
import { TIME_RE } from '../utils/time.js';

const labSchema = new mongoose.Schema(
  {
    code: {
      type: String, required: [true, 'Lab code is required.'], unique: true, trim: true,
      match: [LAB_CODE_RE, 'Lab code must look like LAB-05.'],
    },
    name: { type: String, required: [true, 'Lab name is required.'], trim: true, minlength: [3, 'At least 3 characters.'], maxlength: [100, 'At most 100 characters.'] },
    room: { type: String, required: [true, 'Room is required.'], trim: true, minlength: [3, 'At least 3 characters.'], maxlength: [100, 'At most 100 characters.'] },
    school: { type: String, required: [true, 'School is required.'], enum: SCHOOLS },
    capacity: {
      type: Number, required: true, default: 30,
      min: [1, 'Capacity must be 1–500.'], max: [500, 'Capacity must be 1–500.'],
      validate: { validator: Number.isInteger, message: 'Capacity must be a whole number.' },
    },
    openTime: { type: String, required: true, default: '08:30', match: [TIME_RE, 'Use HH:MM.'] },
    closeTime: {
      type: String, required: true, default: '17:00', match: [TIME_RE, 'Use HH:MM.'],
      validate: {
        validator(v) { return !this.openTime || v > this.openTime; },
        message: 'Closing time must be after opening time.',
      },
    },
  },
  { timestamps: true },
);

labSchema.set('toJSON', { transform(_doc, ret) { delete ret.__v; return ret; } });

export const Lab = mongoose.model('Lab', labSchema);
