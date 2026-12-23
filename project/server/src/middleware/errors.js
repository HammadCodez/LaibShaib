/**
 * Central error handling: every failure leaves the API as the same JSON envelope
 * { ok: false, error: { code, message, fields?, details? } } with an accurate HTTP status.
 */
import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import { mongooseFieldErrors } from '../utils/input.js';
import { env } from '../config/env.js';

export function notFound(req, _res, next) {
  next(new ApiError(404, 'ROUTE_NOT_FOUND', `No endpoint for ${req.method} ${req.originalUrl}.`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let error = err;

  if (err instanceof mongoose.Error.ValidationError) {
    error = ApiError.validation(mongooseFieldErrors(err));
  } else if (err instanceof mongoose.Error.CastError) {
    error = ApiError.badRequest('INVALID_ID', `Invalid value for ${err.path}.`);
  } else if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern ?? err.keyValue ?? { value: 1 })[0];
    error = ApiError.conflict('DUPLICATE', `A record with this ${field} already exists.`, { fields: { [field]: 'Must be unique.' } });
  } else if (err?.type === 'entity.parse.failed') {
    error = ApiError.badRequest('INVALID_JSON', 'Request body must be valid JSON.');
  } else if (err?.type === 'entity.too.large') {
    error = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  } else if (!(err instanceof ApiError)) {
    if (!env.isTest) console.error('[LabShaib API]', err);
    error = new ApiError(500, 'SERVER_ERROR', 'Unexpected server error. Please try again.');
  }

  const body = { ok: false, error: { code: error.code, message: error.message } };
  if (error.fields && Object.keys(error.fields).length) body.error.fields = error.fields;
  if (error.details) body.error.details = error.details;
  res.status(error.status).json(body);
}
