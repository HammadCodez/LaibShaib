/**
 * A typed HTTP error. Thrown anywhere in a route; the central error handler
 * turns it into the JSON envelope { ok:false, error:{ code, message, fields?, details? } }.
 */
export class ApiError extends Error {
  constructor(status, code, message, { fields, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }

  static badRequest(code, message, extra) { return new ApiError(400, code, message, extra); }
  static unauthenticated(message = 'Sign in to continue.') { return new ApiError(401, 'UNAUTHENTICATED', message); }
  static forbidden(code = 'FORBIDDEN', message = 'Your role is not permitted to perform this action.') {
    return new ApiError(403, code, message);
  }
  static notFound(what = 'Resource') { return new ApiError(404, 'NOT_FOUND', `${what} not found.`); }
  static conflict(code, message, extra) { return new ApiError(409, code, message, extra); }
  static validation(fields, message = 'Some fields are invalid. Please correct them and resubmit.') {
    return new ApiError(422, 'VALIDATION_FAILED', message, { fields });
  }
}
