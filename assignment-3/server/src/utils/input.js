/**
 * Request-input helpers. Values are coerced to primitives before they reach a query,
 * so a body like {"email": {"$gt": ""}} can never become a MongoDB operator.
 */
import mongoose from 'mongoose';
import { ApiError } from './ApiError.js';

export function str(value, { max = 500 } = {}) {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

export function objectId(value, what = 'Resource') {
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
    throw ApiError.badRequest('INVALID_ID', `A valid ${what.toLowerCase()} id is required.`);
  }
  return value;
}

/** Turns a Mongoose ValidationError into { field: message } for a 422 response. */
export function mongooseFieldErrors(err) {
  const fields = {};
  for (const [path, e] of Object.entries(err.errors ?? {})) {
    fields[path] = e.kind === 'enum' ? 'Select one of the allowed options.' : e.message;
  }
  return fields;
}
