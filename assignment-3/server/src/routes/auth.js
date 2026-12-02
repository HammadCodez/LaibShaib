/**
 * /api/auth — registration, login, logout, current user.
 * Passwords are hashed with bcrypt (cost 12); the JWT is set as an HttpOnly cookie.
 * Only students can self-register. Instructors are appointed by the Super Admin (routes/users.js).
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { User } from '../models/index.js';
import { DEPARTMENTS, CMS_RE, NAME_RE, EMAIL_RE } from '../models/constants.js';
import { authenticate, signToken, cookieOptions, TOKEN_COOKIE } from '../middleware/auth.js';
import { check, PASSWORD_RULE, PASSWORD_MESSAGE } from '../services/validators.js';
import { str } from '../utils/input.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT ?? 20),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({
    ok: false, error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' },
  }),
});

async function sessionPayload(userId) {
  return User.findById(userId).populate('lab', 'code name room openTime closeTime').lean()
    .then((u) => { delete u.passwordHash; delete u.__v; return u; });
}

function issue(res, user, status) {
  res.cookie(TOKEN_COOKIE, signToken(user), cookieOptions());
  return sessionPayload(user._id).then((u) => res.status(status).json({ ok: true, data: { user: u } }));
}

router.post('/register', authLimiter, async (req, res) => {
  const input = check(req.body)
    .text('name', { min: 3, max: 80, re: NAME_RE, reMsg: 'Use letters, spaces, dots and hyphens only.' })
    .text('email', { min: 3, max: 120, re: EMAIL_RE, reMsg: 'Enter a valid email address.' })
    .text('cmsId', { min: 6, max: 6, re: CMS_RE, reMsg: 'NUST CMS ID must be exactly 6 digits.' })
    .oneOf('department', DEPARTMENTS);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!PASSWORD_RULE.test(password)) input.add('password', PASSWORD_MESSAGE);
  const data = input.done();

  const email = data.email.toLowerCase();
  const taken = await User.findOne({ $or: [{ email }, { cmsId: data.cmsId }] }, { email: 1, cmsId: 1 }).lean();
  if (taken) {
    const field = taken.email === email ? 'email' : 'cmsId';
    throw ApiError.conflict('ACCOUNT_EXISTS', 'An account already exists for these details.', {
      fields: { [field]: field === 'email' ? 'This email is already registered.' : 'This CMS ID is already registered.' },
    });
  }

  const user = await User.create({
    name: data.name, email, cmsId: data.cmsId, department: data.department, role: 'student',
    passwordHash: await User.hashPassword(password),
  });
  return issue(res, user, 201);
});

router.post('/login', authLimiter, async (req, res) => {
  const email = str(req.body?.email, { max: 120 }).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    throw ApiError.validation({
      ...(email ? {} : { email: 'Email is required.' }),
      ...(password ? {} : { password: 'Password is required.' }),
    });
  }
  const user = await User.findOne({ email }).select('+passwordHash');
  // Same message for unknown email and wrong password, so accounts cannot be enumerated.
  if (!user || !(await user.verifyPassword(password))) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  return issue(res, user, 200);
});

router.post('/logout', (_req, res) => {
  const { maxAge, ...opts } = cookieOptions();
  res.clearCookie(TOKEN_COOKIE, opts);
  res.status(204).end();
});

router.get('/me', authenticate, (req, res) => {
  res.json({ ok: true, data: { user: req.user } });
});

export default router;
