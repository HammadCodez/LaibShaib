import { useState } from 'react';
import {
  Inbox, ClipboardCheck, Boxes, ListOrdered, BarChart3, Plus, Check, X, LogIn, Undo2, Pencil, Wrench, Trash2, Search, CheckCircle2,
  Hourglass, CalendarClock, AlarmClock, FileSpreadsheet,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useResource, useDebounced } from '../hooks/useResource.js';
import {
  PageHeader, Tabs, LoadingState, ErrorState, EmptyState, StatusBadge, Button, Field, KpiCard, ClearanceBadge, Badge,
} from '../components/ui.jsx';
import { Modal, ConfirmDialog } from '../components/Modal.jsx';
import { EquipmentFormModal } from '../features/equipment/EquipmentFormModal.jsx';
import { AnalyticsView } from '../features/analytics/AnalyticsView.jsx';
import { MaintenancePanel } from '../features/maintenance/MaintenancePanel.jsx';
import { ReportFaultModal } from '../features/maintenance/ReportFaultModal.jsx';
import { UsageReport } from '../features/reports/UsageReport.jsx';
import { EquipmentMedia } from '../features/equipment/EquipmentMedia.jsx';
import { duration, formatDate, formatDateTime, hours, labNow, show } from '../utils/format.js';

export default function LabDeskPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('approvals');
  const lab = user.lab;

  const counts = useResource(async (signal) => {
    const [pending, active, waiting, tickets] = await Promise.all([
      api.get('/reservations', { params: { status: 'PENDING' }, signal }),
      api.get('/reservations', { signal }),
      api.get('/waitlist', { params: { status: 'WAITING' }, signal }),
      api.get('/maintenance', { params: { status: 'OPEN' }, signal }),
    ]);
    const today = labNow().date;
    return {
      pending: pending.data.length,
      today: active.data.filter((r) => r.date === today && ['CONFIRMED', 'IN-LAB'].includes(r.status)).length,
      inLab: active.data.filter((r) => r.status === 'IN-LAB').length,
      overdue: active.data.filter((r) => r.overdueMinutes > 0).length,
      waiting: waiting.data.length,
      tickets: tickets.data.length,
    };
  }, []);
  const refreshCounts = () => counts.reload({ quiet: true });
  const c = counts.data;

  const tabs = [
    { id: 'approvals', label: 'Approvals', icon: Inbox, count: c?.pending },
    { id: 'desk', label: 'Check-in desk', icon: ClipboardCheck, count: c?.today },
    { id: 'inventory', label: 'Inventory', icon: Boxes },
    { id: 'waitlist', label: 'Waitlist', icon: ListOrdered, count: c?.waiting },
    { id: 'maintenance', label: 'Maintenance', icon: Wrench, count: c?.tickets },
    { id: 'analytics', label: 'Lab analytics', icon: BarChart3 },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  ];

  return (
    <>
      <PageHeader eyebrow={`${lab?.code} · ${lab?.room}`} title={`${lab?.name ?? 'Lab'} desk`}>
        Open {lab?.openTime}–{lab?.closeTime}. Approvals, check-outs, return inspections and inventory for this lab only.
      </PageHeader>

      <section className="kpi-grid" aria-label="Today at a glance">
        <KpiCard icon={Hourglass} tone="warning" label="Awaiting your approval" value={c?.pending ?? '—'} sub="FYP/Research requests" />
        <KpiCard icon={CalendarClock} tone="info" label="Sessions today" value={c?.today ?? '—'} sub="Confirmed or in lab" />
        <KpiCard icon={AlarmClock} tone={c?.overdue ? 'danger' : 'accent'} label="Overdue returns" value={c?.overdue ?? '—'} sub={`${c?.inLab ?? 0} checked out right now`} />
        <KpiCard icon={ListOrdered} label="On the waitlist" value={c?.waiting ?? '—'} sub="Promoted automatically" />
      </section>

      <Tabs tabs={tabs} active={tab} onChange={setTab} label="Lab desk sections" />
      <section id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="tab-panel">
        {tab === 'approvals' && <ApprovalsPanel onChange={refreshCounts} />}
        {tab === 'desk' && <DeskPanel onChange={refreshCounts} />}
        {tab === 'inventory' && <InventoryPanel lab={lab} onChange={refreshCounts} />}
        {tab === 'waitlist' && <WaitlistPanel />}
        {tab === 'maintenance' && <MaintenancePanel canResolve onChange={refreshCounts} />}
        {tab === 'analytics' && <AnalyticsView />}
        {tab === 'reports' && <UsageReport />}
      </section>
    </>
  );
}

/* ---------- Approvals (NEW in A3) ---------- */
function ApprovalsPanel({ onChange }) {
  const toast = useToast();
  const list = useResource((signal) => api.get('/reservations', { params: { status: 'PENDING' }, signal }).then((r) => r.data), []);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  const approve = async (r) => {
    setBusyId(r._id);
    try {
      await api.patch(`/reservations/${r._id}/approve`);
      toast.success(`${r.ref} approved. ${r.studentName.split(' ')[0]} can now collect the equipment.`);
      list.reload({ quiet: true });
      onChange();
    } catch (err) { toast.error(err.message); } finally { setBusyId(null); }
  };

  const reject = async (e) => {
    e.preventDefault();
    setBusyId(rejecting._id);
    setError(null);
    try {
      const { meta } = await api.patch(`/reservations/${rejecting._id}/reject`, { reason });
      toast.success(`${rejecting.ref} rejected and the unit released.${meta?.promotedFromWaitlist ? ` ${meta.promotedFromWaitlist} waiting student(s) promoted.` : ''}`);
      setRejecting(null);
      list.reload({ quiet: true });
      onChange();
    } catch (err) { setError(err); } finally { setBusyId(null); }
  };

  if (list.loading) return <LoadingState variant="rows" count={3} />;
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!list.data.length) {
    return <EmptyState icon={CheckCircle2} title="Inbox zero">No FYP/Research requests are waiting for you. New requests appear here as students submit them.</EmptyState>;
  }

  return (
    <>
      <div className="approval-list">
        {list.data.map((r) => (
          <article key={r._id} className="approval">
            <div className="approval__main">
              <p className="mono small muted">{r.ref}</p>
              <h3>{r.equipmentName}</h3>
              <p>{r.studentName} · <span className="mono">CMS {r.cmsId}</span> · {r.department}</p>
              <dl className="inline-facts">
                <div><dt>When</dt><dd>{formatDate(r.date)} · <span className="mono">{r.startTime}–{r.endTime}</span> ({hours(r.durationMinutes)})</dd></div>
                <div><dt>Purpose</dt><dd>{r.purpose}</dd></div>
                <div><dt>Supervisor</dt><dd>{r.supervisor}</dd></div>
                <div><dt>Requested</dt><dd>{formatDateTime(r.createdAt)}</dd></div>
              </dl>
            </div>
            <div className="approval__actions">
              <Button icon={Check} onClick={() => approve(r)} loading={busyId === r._id && !rejecting}>Approve</Button>
              <Button variant="danger-ghost" icon={X} onClick={() => { setRejecting(r); setReason(''); setError(null); }}>Reject</Button>
            </div>
          </article>
        ))}
      </div>
      <Modal
        open={Boolean(rejecting)}
        onClose={() => setRejecting(null)}
        busy={Boolean(busyId)}
        size="sm"
        title="Reject request"
        subtitle={rejecting ? `${rejecting.ref} · ${rejecting.studentName}` : ''}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>Back</Button>
            <Button variant="danger" type="submit" form="reject-form" icon={X} loading={Boolean(busyId)}>Reject and notify</Button>
          </>
        )}
      >
        <form id="reject-form" onSubmit={reject} className="stack">
          <Field label="Reason shown to the student" required error={error?.fields?.reason ?? (error && !error.fields?.reason ? error.message : undefined)} hint="5–300 characters">
            <textarea className="input" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={300} placeholder="e.g. Kits are reserved for the department demo on this date." />
          </Field>
        </form>
      </Modal>
    </>
  );
}

/* ---------- Check-in desk + return inspection (carried from A1/A2) ---------- */
const CHECKLIST = ['No burnt or bent pins / headers', 'All probes and leads present and intact', 'Power and data cables returned', 'Accessories and case returned, unit cleaned'];

/** What needs the instructor first: late units, then collections open now, then units in use, then the rest. */
function deskOrder(r) {
  if (r.overdueMinutes > 0) return 0;
  if (r.collection?.state === 'open') return 1;
  return r.status === 'IN-LAB' ? 2 : 3;
}
const slotKey = (r) => `${r.date}${r.startTime}`;

function DeskPanel({ onChange }) {
  const toast = useToast();
  const [cms, setCms] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const debCms = useDebounced(cms, 300);
  const list = useResource((signal) => api.get('/reservations', { params: { cms: debCms, status: status === 'ACTIVE' ? undefined : status }, signal }).then((r) => r.data), [debCms, status]);
  const [returning, setReturning] = useState(null);
  const [form, setForm] = useState({ condition: 'Pristine', checks: [], notes: '' });
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  const rows = (list.data ?? [])
    .filter((r) => (status === 'ACTIVE' ? ['CONFIRMED', 'IN-LAB', 'PENDING'].includes(r.status) : true))
    .sort((a, b) => (status === 'ACTIVE' ? deskOrder(a) - deskOrder(b) || slotKey(a).localeCompare(slotKey(b)) : 0));

  const checkin = async (r) => {
    setBusyId(r._id);
    try {
      await api.patch(`/reservations/${r._id}/checkin`);
      toast.success(`${r.equipmentName} handed to ${r.studentName}.`, 'Checked out');
      list.reload({ quiet: true });
      onChange();
    } catch (err) { toast.error(err.message); } finally { setBusyId(null); }
  };

  const submitReturn = async (e) => {
    e.preventDefault();
    setBusyId(returning._id);
    setError(null);
    try {
      const { meta } = await api.patch(`/reservations/${returning._id}/return`, { condition: form.condition, notes: form.notes, checklist: form.checks.length === CHECKLIST.length });
      toast.success(meta?.ticket ? `Return logged. Ticket ${meta.ticket} opened for the damaged unit.` : `Return logged as ${form.condition}.${meta?.promotedFromWaitlist ? ' A waiting student was promoted.' : ''}`);
      setReturning(null);
      list.reload({ quiet: true });
      onChange();
    } catch (err) { setError(err); } finally { setBusyId(null); }
  };

  return (
    <>
      <div className="toolbar">
        <Field label="Filter by CMS ID" className="toolbar__field">
          {(a11y) => <div className="input-icon"><Search size={16} aria-hidden="true" /><input {...a11y} className="input mono" inputMode="numeric" maxLength={6} value={cms} onChange={(e) => setCms(e.target.value.replace(/\D/g, ''))} placeholder="e.g. 5013" /></div>}
        </Field>
        <Field label="Show" className="toolbar__field">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="ACTIVE">Active (pending, confirmed, in lab)</option>
            <option value="OVERDUE">Overdue</option>
            <option value="RETURNED">Returned</option>
            <option value="NO_SHOW">Not collected</option>
            <option value="EXPIRED">Expired requests</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="REJECTED">Rejected</option>
            <option value="ALL">Everything</option>
          </select>
        </Field>
      </div>

      {list.loading && <LoadingState variant="rows" count={4} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && !rows.length && <EmptyState icon={ClipboardCheck} title="No bookings match">{cms ? `No booking for CMS starting ${cms}.` : 'Nothing to process right now.'}</EmptyState>}
      {list.data && rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Bookings for this lab</caption>
            <thead>
              <tr><th scope="col">Pass</th><th scope="col">Student</th><th scope="col">Equipment</th><th scope="col">Session</th><th scope="col">Status</th><th scope="col" className="ta-right">Desk action</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id}>
                  <td className="mono small">{r.ref}</td>
                  <td><strong>{r.studentName}</strong><br /><span className="mono small muted">CMS {r.cmsId}</span></td>
                  <td>{r.equipmentName}<br /><span className="mono small muted">{r.equipmentTag}</span></td>
                  <td>{formatDate(r.date, { day: 'numeric', month: 'short' })}<br /><span className="mono small">{r.startTime}–{r.endTime}</span></td>
                  <td>
                    {r.overdueMinutes > 0 ? <Badge tone="danger" dot>Overdue {duration(r.overdueMinutes)}</Badge> : <StatusBadge status={r.status} />}
                    {r.lateMinutes > 0 && <div className="mt-1 small muted">{duration(r.lateMinutes)} late</div>}
                    {r.returnCondition && <div className="mt-1"><Badge tone={r.returnCondition === 'Damaged' ? 'danger' : r.returnCondition === 'Minor' ? 'warning' : 'success'}>{r.returnCondition}</Badge></div>}
                  </td>
                  <td className="ta-right">
                    {r.status === 'CONFIRMED' && r.collection.state !== 'open' && <span className="muted small">{r.collection.state === 'early' ? `Collect ${r.collection.opens}–${r.collection.closes}` : 'Collection time is over'}</span>}
                    {r.status === 'CONFIRMED' && r.collection.state === 'open' && <Button size="sm" icon={LogIn} onClick={() => checkin(r)} loading={busyId === r._id}>Check out</Button>}
                    {r.status === 'IN-LAB' && <Button size="sm" variant="accent" icon={Undo2} onClick={() => { setReturning(r); setForm({ condition: 'Pristine', checks: [], notes: '' }); setError(null); }}>Inspect return</Button>}
                    {r.status === 'PENDING' && <span className="muted small">Needs approval</span>}
                    {!['CONFIRMED', 'IN-LAB', 'PENDING'].includes(r.status) && <span className="muted small">{show(r.returnNotes) === '—' ? 'Closed' : r.returnNotes}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(returning)}
        onClose={() => setReturning(null)}
        busy={Boolean(busyId)}
        title="Return inspection"
        subtitle={returning ? `${returning.equipmentName} · ${returning.studentName}` : ''}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setReturning(null)}>Cancel</Button>
            <Button type="submit" form="return-form" icon={CheckCircle2} loading={Boolean(busyId)} variant={form.condition === 'Damaged' ? 'danger' : 'primary'}>
              {form.condition === 'Damaged' ? 'Log damage and open ticket' : 'Complete return'}
            </Button>
          </>
        )}
      >
        <form id="return-form" className="stack" onSubmit={submitReturn}>
          <fieldset className="fieldset">
            <legend>Inspection checklist</legend>
            {CHECKLIST.map((item) => (
              <label key={item} className="check">
                <input
                  type="checkbox"
                  checked={form.checks.includes(item)}
                  onChange={(e) => setForm((f) => ({ ...f, checks: e.target.checked ? [...f.checks, item] : f.checks.filter((x) => x !== item) }))}
                />
                <span>{item}</span>
              </label>
            ))}
            {error?.fields?.checklist && <p className="field__error" role="alert">{error.fields.checklist}</p>}
          </fieldset>
          <fieldset className="fieldset">
            <legend>Condition</legend>
            <div className="segmented" role="radiogroup">
              {['Pristine', 'Minor', 'Damaged'].map((cnd) => (
                <label key={cnd} className={`segmented__opt segmented__opt--${cnd.toLowerCase()} ${form.condition === cnd ? 'is-on' : ''}`}>
                  <input type="radio" name="condition" value={cnd} checked={form.condition === cnd} onChange={() => setForm((f) => ({ ...f, condition: cnd }))} />
                  {cnd}
                </label>
              ))}
            </div>
            {form.condition === 'Damaged' && <p className="field__hint">This unit goes out of service and a maintenance ticket is opened. The other units stay bookable.</p>}
          </fieldset>
          <Field label={form.condition === 'Damaged' ? 'What is damaged' : 'Notes'} required={form.condition === 'Damaged'} error={error?.fields?.notes} hint={form.condition === 'Damaged' ? 'Shown to the student and on the ticket' : 'Optional, up to 300 characters'}>
            <textarea className="input" rows={3} minLength={form.condition === 'Damaged' ? 5 : undefined} maxLength={300} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="e.g. Probe tip bent on CH2" />
          </Field>
          {error && !error.fields?.checklist && !error.fields?.notes && <p className="field__error" role="alert">{error.message}</p>}
        </form>
      </Modal>
    </>
  );
}

/* ---------- Inventory CRUD (own lab only) ---------- */
function InventoryPanel({ lab, onChange }) {
  const toast = useToast();
  const list = useResource((signal) => api.get('/equipment', { params: { scope: 'mine' }, signal }).then((r) => r.data), []);
  const [editing, setEditing] = useState(undefined); // undefined closed · null new · item edit
  const [faulty, setFaulty] = useState(null);
  const [retiring, setRetiring] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const retire = async () => {
    setBusyId(retiring._id);
    try {
      await api.del(`/equipment/${retiring._id}`);
      toast.success(`${retiring.tag} retired from ${lab.name}.`);
      setRetiring(null);
      list.reload({ quiet: true });
    } catch (err) {
      toast.error(err.message, 'Cannot retire');
      setRetiring(null);
    } finally { setBusyId(null); }
  };

  return (
    <>
      <div className="toolbar toolbar--end">
        <Button icon={Plus} onClick={() => setEditing(null)}>Add equipment to {lab.code}</Button>
      </div>
      {list.loading && <LoadingState variant="rows" count={4} />}
      {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
      {list.data && !list.data.items.length && <EmptyState icon={Boxes} title="No equipment registered yet" action={<Button icon={Plus} onClick={() => setEditing(null)}>Add the first asset</Button>} />}
      {list.data && list.data.items.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Equipment in {lab.name}</caption>
            <thead>
              <tr><th scope="col">Asset</th><th scope="col">Category</th><th scope="col">Free now</th><th scope="col">Status</th><th scope="col">Clearance</th><th scope="col" className="ta-right">Actions</th></tr>
            </thead>
            <tbody>
              {list.data.items.map((it) => (
                <tr key={it._id}>
                  <td><div className="asset-cell"><EquipmentMedia item={it} size="thumb" /><div><strong>{it.name}</strong><br /><span className="mono small muted">{it.tag}</span></div></div></td>
                  <td>{it.category}</td>
                  <td><span className="mono">{it.availableQty} / {it.totalQty}</span>{it.outOfServiceQty > 0 && <><br /><span className="small muted">{it.outOfServiceQty} out of service</span></>}</td>
                  <td><StatusBadge status={it.status} /></td>
                  <td><ClearanceBadge clearance={it.clearance} /></td>
                  <td className="ta-right">
                    <div className="btn-row btn-row--end">
                      <Button size="sm" variant="secondary" icon={Wrench} onClick={() => setFaulty(it)} disabled={it.outOfServiceQty === it.totalQty}>Report fault</Button>
                      <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(it)}>Edit</Button>
                      <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={() => setRetiring(it)}>Retire</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <EquipmentFormModal
        open={editing !== undefined}
        item={editing}
        labName={lab.name}
        onClose={() => setEditing(undefined)}
        onSaved={() => { setEditing(undefined); list.reload({ quiet: true }); }}
      />
      <ReportFaultModal item={faulty} onClose={() => setFaulty(null)} onSaved={() => { setFaulty(null); list.reload({ quiet: true }); onChange(); }} />
      <ConfirmDialog open={Boolean(retiring)} busy={Boolean(busyId)} title="Retire this asset?" confirmLabel="Retire asset" onConfirm={retire} onClose={() => setRetiring(null)}>
        <p><strong>{retiring?.name}</strong> ({retiring?.tag}) will be removed from the catalogue. Past bookings keep their history. Assets with active bookings cannot be retired.</p>
      </ConfirmDialog>
    </>
  );
}

/* ---------- Waitlist (read-only, NEW in A3) ---------- */
function WaitlistPanel() {
  const list = useResource((signal) => api.get('/waitlist', { params: { status: 'WAITING' }, signal }).then((r) => r.data), []);
  if (list.loading) return <LoadingState variant="rows" count={3} />;
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!list.data.length) return <EmptyState icon={ListOrdered} title="Nobody is waiting">Students who join a waitlist for this lab’s equipment appear here in queue order.</EmptyState>;
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">Students waiting for slots</caption>
        <thead><tr><th scope="col">Position</th><th scope="col">Student</th><th scope="col">Equipment</th><th scope="col">Wanted slot</th><th scope="col">Joined</th></tr></thead>
        <tbody>
          {list.data.map((w) => (
            <tr key={w._id}>
              <td><span className="queue-pos">#{w.position}</span></td>
              <td><strong>{w.studentName}</strong><br /><span className="mono small muted">CMS {w.cmsId}</span></td>
              <td>{w.equipment?.name ?? '—'}</td>
              <td>{formatDate(w.date, { day: 'numeric', month: 'short' })} · <span className="mono">{w.startTime}–{w.endTime}</span></td>
              <td className="small">{formatDateTime(w.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small mt-2">Promotion is automatic: when a blocking booking is cancelled, rejected or returned, the first student whose window is now free gets a confirmed booking.</p>
    </div>
  );
}
