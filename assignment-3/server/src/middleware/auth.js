/**
 * Authentication (who are you?) and authorisation (may you do this?).
 *
 * The JWT travels in an HttpOnly, SameSite=Strict cookie (D-010), so page scripts can never read it.
 * `Authorization: Bearer <token>` is also accepted for API clients such as curl and the test suite.
 * The user is re-loaded from MongoDB on every request, so a deleted user or a changed role/lab
 * takes effect immediately rather than when the token expires.
 */
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';

export const TOKEN_COOKIE = 'ls_token';

export function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    algorithm: 'HS256',
  });
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: env.cookieSecure,
    path: '/',
    maxAge: 8 * 60 * 60 * 1000,
  };
}

function readToken(req) {
  const header = req.get('authorization') ?? '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return req.cookies?.[TOKEN_COOKIE] ?? null;
}

/** Requires a valid token. Sets req.user (a lean user object, lab populated). */
export async function authenticate(req, _res, next) {
  const token = readToken(req);
  if (!token) throw ApiError.unauthenticated();

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch (err) {
    const expired = err.name === 'TokenExpiredError';
    throw new ApiError(401, expired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID', expired ? 'Your session has expired. Please sign in again.' : 'Invalid session token. Please sign in again.');
  }

  const user = await User.findById(payload.sub).populate('lab', 'code name room openTime closeTime').lean();
  if (!user) throw ApiError.unauthenticated('This account no longer exists.');
  req.user = user;
  next();
}

/** Role guard: allows the request only for the listed roles. Use after authenticate. */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!roles.includes(req.user?.role)) {
      throw ApiError.forbidden('FORBIDDEN', `This action requires the ${roles.join(' or ')} role.`);
    }
    next();
  };
}

/** Instructor's lab id as a string (taken from the database user, never from the request). */
export function instructorLabId(user) {
  return user?.lab?._id ? String(user.lab._id) : null;
}
