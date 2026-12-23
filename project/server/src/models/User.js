import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES, DEPARTMENTS, CMS_RE, NAME_RE, EMAIL_RE } from './constants.js';

export const BCRYPT_ROUNDS = 12;

const isStudent = function isStudent() { return this.role === 'student'; };
const isInstructor = function isInstructor() { return this.role === 'instructor'; };

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String, required: [true, 'Name is required.'], trim: true,
      minlength: [3, 'At least 3 characters.'], maxlength: [80, 'At most 80 characters.'],
      match: [NAME_RE, 'Use letters, spaces, dots and hyphens only.'],
    },
    email: {
      type: String, required: [true, 'Email is required.'], unique: true, lowercase: true, trim: true,
      maxlength: [120, 'At most 120 characters.'], match: [EMAIL_RE, 'Enter a valid email address.'],
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, required: true, enum: ROLES, default: 'student' },
    // Students only
    cmsId: { type: String, trim: true, match: [CMS_RE, 'NUST CMS ID must be exactly 6 digits.'], required: [isStudent, 'CMS ID is required for students.'] },
    department: { type: String, enum: DEPARTMENTS, required: [isStudent, 'Department is required for students.'] },
    // Staff only
    staffId: { type: String, trim: true, maxlength: [20, 'At most 20 characters.'] },
    lab: { type: mongoose.Schema.Types.ObjectId, ref: 'Lab', default: null, required: [isInstructor, 'An instructor must be assigned to a lab.'] },
  },
  { timestamps: true },
);

// One account per CMS ID, but staff accounts have no CMS ID at all.
userSchema.index({ cmsId: 1 }, { unique: true, partialFilterExpression: { cmsId: { $type: 'string' } } });
userSchema.index({ role: 1, lab: 1 });

userSchema.methods.verifyPassword = function verifyPassword(plain) {
  return bcrypt.compare(plain, this.passwordHash);
};

userSchema.statics.hashPassword = function hashPassword(plain) {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
};

userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);
