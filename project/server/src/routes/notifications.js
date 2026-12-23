/**
 * /api/notifications — the signed-in user's own messages.
 *   GET    /              newest 30 and the unread count
 *   PATCH  /:id/read      mark one as read     200 | 404
 *   PATCH  /read-all      mark all as read     200
 */
import { Router } from 'express';
import { Notification } from '../models/index.js';
import { authenticate } from '../middleware/auth.js';
import { objectId } from '../utils/input.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate);

router.get('/', async (req, res) => {
  const mine = { user: req.user._id };
  const [items, unread] = await Promise.all([
    Notification.find(mine).sort({ createdAt: -1, _id: -1 }).limit(30).select('-__v -user').lean(),
    Notification.countDocuments({ ...mine, readAt: null }),
  ]);
  res.json({ ok: true, data: { items, unread } });
});

router.patch('/read-all', async (req, res) => {
  const r = await Notification.updateMany({ user: req.user._id, readAt: null }, { readAt: new Date() });
  res.json({ ok: true, data: { marked: r.modifiedCount } });
});

router.patch('/:id/read', async (req, res) => {
  // Filtering by user means another person's message looks the same as one that does not exist.
  const item = await Notification.findOneAndUpdate(
    { _id: objectId(req.params.id, 'Notification'), user: req.user._id }, { readAt: new Date() }, { returnDocument: 'after' },
  ).select('-__v -user').lean();
  if (!item) throw ApiError.notFound('Notification');
  res.json({ ok: true, data: item });
});

export default router;
