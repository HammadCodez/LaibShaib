/**
 * /api/labs — laboratory directory.
 *   GET            any signed-in role   labs + live asset counts + assigned instructors
 *   POST           superadmin           commission a lab                    201
 *   PUT    /:id    superadmin           edit name/room/school/capacity/hours 200
 *   DELETE /:id    superadmin           decommission an empty, unstaffed lab 204 | 409
 */
import { Router } from 'express';
import { Lab, Equipment, User } from '../models/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { objectId, str } from '../utils/input.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate);

const EDITABLE = ['name', 'room', 'school', 'capacity', 'openTime', 'closeTime'];

function pick(body, keys) {
  const out = {};
  for (const k of keys) {
    if (body?.[k] === undefined) continue;
    out[k] = k === 'capacity' ? Number(body[k]) : str(body[k], { max: 120 });
  }
  return out;
}

router.get('/', async (_req, res) => {
  const [labs, stock, staff] = await Promise.all([
    Lab.find().sort({ code: 1 }).lean(),
    Equipment.aggregate([
      {
        $group: {
          _id: '$lab',
          assetCount: { $sum: 1 },
          totalUnits: { $sum: '$totalQty' },
          freeUnits: { $sum: { $cond: [{ $eq: ['$status', 'Available'] }, '$availableQty', 0] } },
          maintenanceCount: { $sum: { $cond: [{ $eq: ['$status', 'Maintenance'] }, 1, 0] } },
        },
      },
    ]),
    User.find({ role: 'instructor' }, { name: 1, email: 1, staffId: 1, lab: 1 }).lean(),
  ]);
  const byLab = new Map(stock.map((s) => [String(s._id), s]));
  const data = labs.map((lab) => {
    const s = byLab.get(String(lab._id)) ?? { assetCount: 0, totalUnits: 0, freeUnits: 0, maintenanceCount: 0 };
    return {
      ...lab,
      assetCount: s.assetCount,
      totalUnits: s.totalUnits,
      freeUnits: s.freeUnits,
      maintenanceCount: s.maintenanceCount,
      utilization: s.totalUnits ? Math.round(((s.totalUnits - s.freeUnits) / s.totalUnits) * 100) : 0,
      instructors: staff.filter((u) => String(u.lab) === String(lab._id)).map(({ lab: _l, ...u }) => u),
    };
  });
  res.json({ ok: true, data });
});

router.post('/', requireRole('superadmin'), async (req, res) => {
  const lab = await Lab.create({ code: str(req.body?.code, { max: 10 }).toUpperCase(), ...pick(req.body, EDITABLE) });
  res.status(201).location(`/api/labs/${lab._id}`).json({ ok: true, data: lab });
});

router.put('/:id', requireRole('superadmin'), async (req, res) => {
  const lab = await Lab.findById(objectId(req.params.id, 'Lab'));
  if (!lab) throw ApiError.notFound('Lab');
  lab.set(pick(req.body, EDITABLE));
  await lab.save();
  res.json({ ok: true, data: lab });
});

router.delete('/:id', requireRole('superadmin'), async (req, res) => {
  const id = objectId(req.params.id, 'Lab');
  const lab = await Lab.findById(id);
  if (!lab) throw ApiError.notFound('Lab');
  if (await Equipment.exists({ lab: id })) {
    throw ApiError.conflict('LAB_NOT_EMPTY', 'Relocate or retire all equipment before decommissioning this lab.');
  }
  if (await User.exists({ role: 'instructor', lab: id })) {
    throw ApiError.conflict('LAB_HAS_STAFF', 'Reassign this lab’s instructor to another lab before decommissioning it.');
  }
  await lab.deleteOne();
  res.status(204).end();
});

export default router;
