import { useEffect, useState } from 'react';
import { CheckCircle2, Wrench } from 'lucide-react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useResource } from '../../hooks/useResource.js';
import { Modal } from '../../components/Modal.jsx';
import { Badge, Button, EmptyState, ErrorState, Field, LoadingState } from '../../components/ui.jsx';
import { formatDateTime, plural } from '../../utils/format.js';

const KIND_TONE = { Damage: 'danger', Calibration: 'info', Service: 'neutral' };

/** Open tickets first, then the history. Admins see every lab but cannot resolve. */
export function MaintenancePanel({ canResolve = false, onChange }) {
  const [status, setStatus] = useState('OPEN');
  const [resolving, setResolving] = useState(null);
  const list = useResource((signal) => api.get('/maintenance', { params: { status }, signal }).then((r) => r.data), [status]);

  return (
    <>
      <div className="toolbar">
        <Field label="Show" className="toolbar__field">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="OPEN">Out of service now</option>
            <option value="RESOLVED">History</option>
            <option value="ALL">Everything</option>
          </select>
        </Field>
      </div>
      {list.loading && <LoadingState variant="rows" count={3} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && !list.data.length && (
        <EmptyState icon={status === 'OPEN' ? CheckCircle2 : Wrench} title={status === 'OPEN' ? 'Everything works' : 'No repairs recorded yet'}>
          {canResolve ? 'To take a unit out of service, use “Report fault” in the Inventory tab. Damaged returns open a ticket automatically.' : 'Tickets opened by the labs appear here.'}
        </EmptyState>
      )}
      {list.data?.length > 0 && (
        <div className="approval-list">
          {list.data.map((t) => (
            <article key={t._id} className="approval">
              <div className="approval__main">
                <p className="mono small muted">{t.ref} · {t.lab?.code ?? '—'}</p>
                <h3>{t.equipmentName}</h3>
                <p className="ticket__badges">
                  <Badge tone={KIND_TONE[t.kind]}>{t.kind}</Badge>
                  <Badge tone={t.status === 'OPEN' ? 'warning' : t.outcome === 'WrittenOff' ? 'neutral' : 'success'} dot>
                    {t.status === 'OPEN' ? `${plural(t.units, 'unit')} out of service` : `${plural(t.units, 'unit')} ${t.outcome === 'WrittenOff' ? 'written off' : 'repaired'}`}
                  </Badge>
                </p>
                <p>{t.description}</p>
                <dl className="inline-facts">
                  <div><dt>Opened</dt><dd>{formatDateTime(t.createdAt)} by {t.reportedBy?.name ?? '—'}</dd></div>
                  {t.reservation && <div><dt>Found on return of</dt><dd><span className="mono">{t.reservation.ref}</span> · {t.reservation.studentName}</dd></div>}
                  {t.resolvedAt && <div><dt>Closed</dt><dd>{formatDateTime(t.resolvedAt)} by {t.resolvedBy?.name ?? '—'}</dd></div>}
                  {t.resolution && <div><dt>Work done</dt><dd>{t.resolution}</dd></div>}
                </dl>
              </div>
              {canResolve && t.status === 'OPEN' && (
                <div className="approval__actions"><Button icon={CheckCircle2} onClick={() => setResolving(t)}>Resolve</Button></div>
              )}
            </article>
          ))}
        </div>
      )}
      <ResolveModal ticket={resolving} onClose={() => setResolving(null)} onSaved={() => { setResolving(null); list.reload({ quiet: true }); onChange?.(); }} />
    </>
  );
}

const OUTCOMES = [['Repaired', 'Repaired, back in service'], ['WrittenOff', 'Written off, remove from inventory']];

function ResolveModal({ ticket, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ outcome: 'Repaired', resolution: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm({ outcome: 'Repaired', resolution: '' }); setError(null); }, [ticket]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data, meta } = await api.patch(`/maintenance/${ticket._id}/resolve`, form);
      toast.success(`${data.ref} closed.${meta.promotedFromWaitlist ? ` ${plural(meta.promotedFromWaitlist, 'waiting student')} got a slot.` : ''}`);
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal
      open={Boolean(ticket)}
      onClose={onClose}
      busy={busy}
      size="sm"
      title="Resolve ticket"
      subtitle={ticket ? `${ticket.ref} · ${ticket.equipmentName}` : ''}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="resolve-form" icon={CheckCircle2} loading={busy}>Close ticket</Button>
        </>
      )}
    >
      <form id="resolve-form" className="stack" onSubmit={submit}>
        <Field label="Outcome" required error={error?.fields?.outcome}>
          <select className="input" value={form.outcome} onChange={(e) => setForm((f) => ({ ...f, outcome: e.target.value }))}>
            {OUTCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Work done" required error={error?.fields?.resolution} hint="Kept in the maintenance history">
          <textarea className="input" rows={3} minLength={5} maxLength={300} value={form.resolution} onChange={(e) => setForm((f) => ({ ...f, resolution: e.target.value }))} placeholder="e.g. Replaced the probe and checked calibration" />
        </Field>
        {error && !Object.keys(error.fields).length && <p className="field__error" role="alert">{error.message}</p>}
      </form>
    </Modal>
  );
}
