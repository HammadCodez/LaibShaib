import { useEffect, useState } from 'react';
import { BarChart3, Building2, FileSpreadsheet, Wrench, UserCog, Plus, Pencil, Trash2, Save, ArrowRightLeft, AlertTriangle } from 'lucide-react';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { useResource } from '../hooks/useResource.js';
import {
  PageHeader, Tabs, LoadingState, ErrorState, EmptyState, Button, Field, Alert,
} from '../components/ui.jsx';
import { Modal, ConfirmDialog } from '../components/Modal.jsx';
import { MaintenancePanel } from '../features/maintenance/MaintenancePanel.jsx';
import { UsageReport } from '../features/reports/UsageReport.jsx';
import { AnalyticsView } from '../features/analytics/AnalyticsView.jsx';
import { SCHOOLS, initials, plural } from '../utils/format.js';

export default function AdminPage() {
  const [tab, setTab] = useState('analytics');
  const tabs = [
    { id: 'analytics', label: 'Campus analytics', icon: BarChart3 },
    { id: 'reports', label: 'Usage report', icon: FileSpreadsheet },
    { id: 'maintenance', label: 'Maintenance', icon: Wrench },
    { id: 'labs', label: 'Laboratories', icon: Building2 },
    { id: 'staff', label: 'Lab in-charges', icon: UserCog },
  ];
  return (
    <>
      <PageHeader eyebrow="Dean of Laboratories" title="Campus command centre">
        See how the fleet is used across campus, run the laboratories, and appoint the people in charge of them.
      </PageHeader>
      <Tabs tabs={tabs} active={tab} onChange={setTab} label="Command centre sections" />
      <section id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="tab-panel">
        {tab === 'analytics' && <AnalyticsView />}
        {tab === 'reports' && <UsageReport />}
        {tab === 'maintenance' && <MaintenancePanel />}
        {tab === 'labs' && <LabsPanel />}
        {tab === 'staff' && <StaffPanel />}
      </section>
    </>
  );
}

/* ---------- Laboratories ---------- */
const EMPTY_LAB = { code: 'LAB-0', name: '', room: '', school: SCHOOLS[0], capacity: 30, openTime: '08:30', closeTime: '17:00' };

function LabsPanel() {
  const toast = useToast();
  const labs = useResource((signal) => api.get('/labs', { signal }).then((r) => r.data), []);
  const [editing, setEditing] = useState(undefined);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await api.del(`/labs/${removing._id}`);
      toast.success(`${removing.code} decommissioned.`);
      setRemoving(null);
      labs.reload({ quiet: true });
    } catch (err) {
      toast.error(err.message, 'Cannot decommission');
      setRemoving(null);
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="toolbar toolbar--end"><Button icon={Plus} onClick={() => setEditing(null)}>Commission laboratory</Button></div>
      {labs.loading && <LoadingState variant="cards" count={4} />}
      {labs.error && <ErrorState error={labs.error} onRetry={labs.reload} />}
      {labs.data && !labs.data.length && <EmptyState icon={Building2} title="No laboratories yet" />}
      {labs.data && labs.data.length > 0 && (
        <div className="lab-grid">
          {labs.data.map((l) => (
            <article key={l._id} className="lab-card">
              <header className="lab-card__head">
                <span className="lab-card__code mono">{l.code}</span>
                <span className="muted small">{l.openTime}–{l.closeTime}</span>
              </header>
              <h3>{l.name}</h3>
              <p className="muted small">{l.room}</p>
              <p className="small">{l.school}</p>
              <div className="lab-card__util" aria-label={`Peak use today ${l.utilization}%`}>
                <div className="units__bar"><span style={{ width: `${l.utilization}%` }} /></div>
                <span className="small"><strong>{l.utilization}%</strong> peak use today</span>
              </div>
              <dl className="lab-card__facts">
                <div><dt>Assets</dt><dd>{l.assetCount}</dd></div>
                <div><dt>Units</dt><dd>{l.freeUnits}/{l.totalUnits} free now</dd></div>
                <div><dt>Capacity</dt><dd>{l.capacity}</dd></div>
              </dl>
              <p className="lab-card__staff">
                {l.instructors.length
                  ? l.instructors.map((i) => <span key={i._id} className="staff-pill"><span className="avatar avatar--sm avatar--instructor" aria-hidden="true">{initials(i.name)}</span>{i.name}</span>)
                  : <span className="muted small">No in-charge assigned</span>}
              </p>
              <footer className="btn-row">
                <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(l)}>Edit</Button>
                <Button size="sm" variant="danger-ghost" icon={Trash2} onClick={() => setRemoving(l)}>Decommission</Button>
              </footer>
            </article>
          ))}
        </div>
      )}
      <LabFormModal open={editing !== undefined} lab={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); labs.reload({ quiet: true }); }} />
      <ConfirmDialog open={Boolean(removing)} busy={busy} title={`Decommission ${removing?.code}?`} confirmLabel="Decommission" onConfirm={remove} onClose={() => setRemoving(null)}>
        <p><strong>{removing?.name}</strong> can be decommissioned only once it has no equipment ({plural(removing?.assetCount ?? 0, 'asset')} now) and no assigned in-charge. Otherwise the server refuses with 409.</p>
      </ConfirmDialog>
    </>
  );
}

function LabFormModal({ open, lab, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_LAB);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(lab ? { code: lab.code, name: lab.name, room: lab.room, school: lab.school, capacity: lab.capacity, openTime: lab.openTime, closeTime: lab.closeTime } : EMPTY_LAB);
  }, [open, lab]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = error?.fields ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, capacity: Number(form.capacity) };
      const { data } = lab ? await api.put(`/labs/${lab._id}`, body) : await api.post('/labs', body);
      toast.success(`${data.code} ${lab ? 'updated' : 'commissioned'}.`);
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal
      open={open} onClose={onClose} busy={busy}
      title={lab ? `Edit ${lab.code}` : 'Commission a laboratory'}
      footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="lab-form" icon={Save} loading={busy}>{lab ? 'Save changes' : 'Commission'}</Button></>}
    >
      {error && !Object.keys(fe).length && <Alert tone="danger" icon={AlertTriangle} title="Not saved">{error.message}</Alert>}
      <form id="lab-form" className="stack" onSubmit={submit}>
        <div className="form-row">
          <Field label="Lab code" required error={fe.code} hint="Format LAB-05">
            <input className="input mono" value={form.code} onChange={set('code')} pattern="^LAB-[0-9]{2}$" maxLength={6} readOnly={Boolean(lab)} />
          </Field>
          <Field label="Seating capacity" required error={fe.capacity}>
            <input type="number" className="input" min={1} max={500} value={form.capacity} onChange={set('capacity')} />
          </Field>
        </div>
        <Field label="Laboratory name" required error={fe.name}><input className="input" value={form.name} onChange={set('name')} minLength={3} maxLength={100} /></Field>
        <Field label="Building and room" required error={fe.room}><input className="input" value={form.room} onChange={set('room')} minLength={3} maxLength={100} placeholder="Academic Block 1, Room A-210" /></Field>
        <Field label="School / department" required error={fe.school}>
          <select className="input" value={form.school} onChange={set('school')}>{SCHOOLS.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <div className="form-row">
          <Field label="Opens" required error={fe.openTime}><input type="time" className="input" value={form.openTime} onChange={set('openTime')} /></Field>
          <Field label="Closes" required error={fe.closeTime}><input type="time" className="input" value={form.closeTime} onChange={set('closeTime')} /></Field>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Lab in-charges ---------- */
function StaffPanel() {
  const toast = useToast();
  const data = useResource(async (signal) => {
    const [staff, labs] = await Promise.all([api.get('/users/instructors', { signal }), api.get('/labs', { signal })]);
    return { staff: staff.data, labs: labs.data };
  }, []);
  const [appointing, setAppointing] = useState(false);
  const [moving, setMoving] = useState(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);

  const reassign = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data: u } = await api.patch(`/users/instructors/${moving._id}/lab`, { labId: target });
      toast.success(`${u.name} now manages ${u.lab.code} · ${u.lab.name}.`);
      setMoving(null);
      data.reload({ quiet: true });
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="toolbar toolbar--end"><Button icon={Plus} onClick={() => setAppointing(true)}>Appoint lab in-charge</Button></div>
      {data.loading && <LoadingState variant="rows" count={4} />}
      {data.error && <ErrorState error={data.error} onRetry={data.reload} />}
      {data.data && !data.data.staff.length && <EmptyState icon={UserCog} title="No lab in-charges yet" />}
      {data.data && data.data.staff.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Lab in-charges</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Staff ID</th><th scope="col">Email</th><th scope="col">Assigned lab</th><th scope="col" className="ta-right">Action</th></tr></thead>
            <tbody>
              {data.data.staff.map((u) => (
                <tr key={u._id}>
                  <td><span className="staff-pill"><span className="avatar avatar--sm avatar--instructor" aria-hidden="true">{initials(u.name)}</span><strong>{u.name}</strong></span></td>
                  <td className="mono">{u.staffId ?? '—'}</td>
                  <td className="small">{u.email}</td>
                  <td>{u.lab ? <><span className="mono">{u.lab.code}</span> · {u.lab.name}</> : '—'}</td>
                  <td className="ta-right"><Button size="sm" variant="secondary" icon={ArrowRightLeft} onClick={() => { setMoving(u); setTarget(u.lab?._id ?? ''); }}>Reassign</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AppointModal open={appointing} labs={data.data?.labs ?? []} onClose={() => setAppointing(false)} onSaved={() => { setAppointing(false); data.reload({ quiet: true }); }} />
      <Modal
        open={Boolean(moving)} onClose={() => setMoving(null)} busy={busy} size="sm"
        title="Reassign lab in-charge" subtitle={moving?.name}
        footer={<><Button variant="ghost" onClick={() => setMoving(null)}>Cancel</Button><Button type="submit" form="move-form" icon={ArrowRightLeft} loading={busy} disabled={target === moving?.lab?._id}>Reassign</Button></>}
      >
        <form id="move-form" onSubmit={reassign} className="stack">
          <Field label="New laboratory" required hint="Their scoped authority switches immediately, because the server reloads the user on every request.">
            <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
              {(data.data?.labs ?? []).map((l) => <option key={l._id} value={l._id}>{l.code} · {l.name}</option>)}
            </select>
          </Field>
        </form>
      </Modal>
    </>
  );
}

function AppointModal({ open, labs, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', staffId: '', labId: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (open) { setError(null); setForm({ name: 'Engr. ', email: '', staffId: '', labId: labs[0]?._id ?? '', password: '' }); } }, [open, labs]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = error?.fields ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/users/instructors', form);
      toast.success(`${data.name} appointed to ${data.lab.code}. Share the initial password with them privately.`);
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal
      open={open} onClose={onClose} busy={busy} title="Appoint a lab in-charge"
      footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="appoint-form" icon={Save} loading={busy}>Appoint</Button></>}
    >
      {error && !Object.keys(fe).length && <Alert tone="danger" icon={AlertTriangle} title="Not saved">{error.message}</Alert>}
      <form id="appoint-form" className="stack" onSubmit={submit}>
        <Field label="Full name" required error={fe.name}><input className="input" value={form.name} onChange={set('name')} /></Field>
        <div className="form-row">
          <Field label="Staff ID" required error={fe.staffId}><input className="input mono" value={form.staffId} onChange={set('staffId')} maxLength={20} placeholder="ES-120" /></Field>
          <Field label="Laboratory" required error={fe.labId}>
            <select className="input" value={form.labId} onChange={set('labId')}>{labs.map((l) => <option key={l._id} value={l._id}>{l.code} · {l.name}</option>)}</select>
          </Field>
        </div>
        <Field label="SEECS email" required error={fe.email}><input type="email" className="input" value={form.email} onChange={set('email')} /></Field>
        <Field label="Initial password" required error={fe.password} hint="8+ characters with upper, lower and a digit. It is stored as a bcrypt hash.">
          <input type="password" className="input" autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
      </form>
    </Modal>
  );
}
