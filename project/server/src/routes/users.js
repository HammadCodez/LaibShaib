/**
 * /api/users — staff administration (Super Admin only).
 *   GET   /instructors          list instructors with their lab
 *   POST  /instructors          appoint an instructor to a lab (hashed initial password)  201
 *   PATCH /instructors/:id/lab  re-assign an instructor to another lab                    200
 */
import { Router } from 'express';
import { User, Lab } from '../models/index.js';
import { NAME_RE, EMAIL_RE } from '../models/constants.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { check, PASSWORD_RULE, PASSWORD_MESSAGE } from '../services/validators.js';
import { objectId } from '../utils/input.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate, requireRole('superadmin'));

async function requireLab(id) {
  const lab = await Lab.findById(objectId(id, 'Lab')).lean();
  if (!lab) throw ApiError.validation({ labId: 'Choose an existing lab.' });
  return lab;
}

router.get('/instructors', async (_req, res) => {
  const data = await User.find({ role: 'instructor' }).populate('lab', 'code name room').sort({ name: 1 }).lean();
  res.json({ ok: true, data });
});

router.post('/instructors', async (req, res) => {
  const c = check(req.body)
    .text('name', { min: 3, max: 80, re: NAME_RE, reMsg: 'Use letters, spaces, dots and hyphens only.' })
    .text('email', { min: 3, max: 120, re: EMAIL_RE, reMsg: 'Enter a valid email address.' })
    .text('staffId', { min: 2, max: 20 });
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!PASSWORD_RULE.test(password)) c.add('password', PASSWORD_MESSAGE);
  if (!req.body?.labId) c.add('labId', 'Choose a lab.');
  const data = c.done();
  const lab = await requireLab(req.body.labId);

  const user = await User.create({
    name: data.name, email: data.email.toLowerCase(), staffId: data.staffId, role: 'instructor', lab: lab._id,
    passwordHash: await User.hashPassword(password),
  });
  const out = await User.findById(user._id).populate('lab', 'code name room').lean();
  res.status(201).json({ ok: true, data: out });
});

router.patch('/instructors/:id/lab', async (req, res) => {
  const user = await User.findOne({ _id: objectId(req.params.id, 'User'), role: 'instructor' });
  if (!user) throw ApiError.notFound('Instructor');
  const lab = await requireLab(req.body?.labId);
  user.lab = lab._id;
  await user.save();
  const out = await User.findById(user._id).populate('lab', 'code name room').lean();
  res.json({ ok: true, data: out });
});

export default router;
