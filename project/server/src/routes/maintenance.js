/**
 * /api/maintenance — fault reports and maintenance history.
 *   GET    /?status=OPEN|RESOLVED&equipment=   instructor: own lab · superadmin: all
 *   POST   /                 instructor   { equipmentId, kind, units, description }   201 | 403 | 422
 *   PATCH  /:id/resolve      instructor   { outcome, resolution }                     200 | 403 | 409 | 422
 */
import { Router } from 'express';
import { Equipment, MaintenanceTicket } from '../models/index.js';
import { TICKET_STATUSES } from '../models/constants.js';
import { authenticate, requireRole, instructorLabId } from '../middleware/auth.js';
import { validateResolveBody, validateTicketBody } from '../services/validators.js';
import { openTicket, resolveTicket } from '../services/maintenance.js';
import { inTransaction } from '../services/scheduling.js';
import { objectId, str } from '../utils/input.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate, requireRole('instructor', 'superadmin'));

const withRefs = (query) => query.populate([
  { path: 'lab', select: 'code name' },
  { path: 'reportedBy', select: 'name' },
  { path: 'resolvedBy', select: 'name' },
  { path: 'reservation', select: 'ref studentName cmsId' },
]);

function requireOwnLab(user, labId) {
  if (String(labId) !== instructorLabId(user)) {
    throw ApiError.forbidden('OUT_OF_SCOPE', 'You can only manage maintenance in your assigned lab.');
  }
}

router.get('/', async (req, res) => {
  const filter = req.user.role === 'instructor' ? { lab: req.user.lab._id } : {};
  const status = str(req.query.status, { max: 10 });
  if (status && status !== 'ALL') {
    if (!TICKET_STATUSES.includes(status)) throw ApiError.badRequest('INVALID_FILTER', 'Unknown status filter.');
    filter.status = status;
  }
  if (req.query.equipment) filter.equipment = objectId(req.query.equipment, 'Equipment');
  const data = await withRefs(MaintenanceTicket.find(filter).sort({ status: 1, createdAt: -1 }).limit(300)).lean();
  res.json({ ok: true, data });
});

router.post('/', requireRole('instructor'), async (req, res) => {
  const { equipmentId, fields } = validateTicketBody(req.body);
  const equipment = await Equipment.findById(equipmentId).select('lab').lean();
  if (!equipment) throw ApiError.notFound('Equipment');
  requireOwnLab(req.user, equipment.lab);
  const { ticket, atRisk } = await inTransaction((session) => openTicket(session, { equipmentId, ...fields, user: req.user }));
  const data = await withRefs(MaintenanceTicket.findById(ticket._id)).lean();
  res.status(201).location(`/api/maintenance/${ticket._id}`).json({ ok: true, data, meta: { bookingsAtRisk: atRisk.map((r) => r.ref) } });
});

router.patch('/:id/resolve', requireRole('instructor'), async (req, res) => {
  const ticketId = objectId(req.params.id, 'Ticket');
  const ticket = await MaintenanceTicket.findById(ticketId).select('lab').lean();
  if (!ticket) throw ApiError.notFound('Ticket');
  requireOwnLab(req.user, ticket.lab);
  const fields = validateResolveBody(req.body);
  const promoted = await inTransaction((session) => resolveTicket(session, { ticketId, ...fields, user: req.user }));
  const data = await withRefs(MaintenanceTicket.findById(ticketId)).lean();
  res.json({ ok: true, data, meta: { promotedFromWaitlist: promoted.length } });
});

export default router;
