import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2, AlertTriangle, Clock, Hourglass, Sparkles, ListPlus, Ticket, ShieldAlert, Loader2, CalendarCheck2,
} from 'lucide-react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { useDebounced } from '../../hooks/useResource.js';
import { Modal } from '../../components/Modal.jsx';
import { Button, Field, Alert, StatusBadge, ClearanceBadge } from '../../components/ui.jsx';
import { DayTimeline } from './DayTimeline.jsx';
import { EquipmentMedia } from '../equipment/EquipmentMedia.jsx';
import {
  PURPOSES, DEPARTMENTS, MAX_SESSION_MINUTES, toMinutes, hours, labNow, addDays, formatDate,
} from '../../utils/format.js';

function defaultDate(item) {
  const now = labNow();
  const closeM = toMinutes(item.lab?.closeTime ?? '17:00');
  return toMinutes(now.time) + 150 > closeM ? addDays(now.date, 1) : now.date;
}

function defaultStart(item, date) {
  const now = labNow();
  const openM = toMinutes(item.lab?.openTime ?? '09:00');
  let m = Math.max(openM, 10 * 60);
  if (date === now.date) m = Math.max(m, Math.ceil((toMinutes(now.time) + 15) / 15) * 15);
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

const plusMinutes = (hhmm, add) => {
  const m = Math.min(toMinutes(hhmm) + add, 23 * 60 + 45);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * Reservation dialog. Students get a live availability check (debounced) against the same
 * server rules that guard POST /reservations; staff get a read-only day schedule.
 */
export function BookingModal({ item, open, onClose, onBooked, readOnly = false }) {
  const { user } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [check, setCheck] = useState({ state: 'idle' });
  const [submitError, setSubmitError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { kind: 'booked'|'waitlisted', data }

  // Reset whenever a different item is opened.
  useEffect(() => {
    if (!open || !item) return;
    const date = defaultDate(item);
    const startTime = defaultStart(item, date);
    setForm({
      studentName: user.name ?? '',
      cmsId: user.cmsId ?? '',
      email: user.email ?? '',
      department: user.department ?? DEPARTMENTS[0],
      purpose: item.clearance === 'FYP/Research' ? PURPOSES[1] : PURPOSES[0],
      supervisor: '',
      date,
      startTime,
      endTime: plusMinutes(startTime, 120),
      compliance: false,
    });
    setResult(null);
    setSubmitError(null);
    setCheck({ state: 'idle' });
  }, [open, item, user]);

  const date = form?.date;
  useEffect(() => {
    if (!open || !item || !date) return undefined;
    const ctrl = new AbortController();
    setScheduleLoading(true);
    api.get(`/equipment/${item._id}/schedule`, { params: { date }, signal: ctrl.signal })
      .then(({ data }) => setSchedule(data))
      .catch((e) => { if (e.name !== 'AbortError') setSchedule(null); })
      .finally(() => setScheduleLoading(false));
    return () => ctrl.abort();
  }, [open, item, date, result]);

  const slotKey = useDebounced(form ? `${form.date}|${form.startTime}|${form.endTime}` : '', 350);
  useEffect(() => {
    if (!open || !item || readOnly || !slotKey) return undefined;
    const [d, s, e] = slotKey.split('|');
    if (!d || !s || !e) return undefined;
    const ctrl = new AbortController();
    setCheck((c) => ({ ...c, state: 'checking' }));
    api.get('/reservations/check', { params: { equipmentId: item._id, date: d, startTime: s, endTime: e }, signal: ctrl.signal })
      .then(({ data }) => setCheck({ state: 'done', data }))
      .catch((err) => { if (err.name !== 'AbortError') setCheck({ state: 'error', error: err }); });
    return () => ctrl.abort();
  }, [open, item, slotKey, readOnly]);

  const duration = useMemo(() => {
    if (!form) return 0;
    const s = toMinutes(form.startTime);
    const e = toMinutes(form.endTime);
    return s !== null && e !== null ? e - s : 0;
  }, [form]);

  if (!item || !form) return null;

  const set = (k) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: value }));
    setSubmitError(null);
  };
  const fe = submitError?.fields ?? {};
  const slot = check.state === 'done' ? check.data : null;
  const blocked = slot && !slot.available;
  const quotaPct = Math.min(100, Math.max(0, (duration / MAX_SESSION_MINUTES) * 100));
  const conflictInfo = submitError?.details ?? (slot?.code === 'SLOT_CONFLICT' ? slot : null);
  const suggestion = conflictInfo?.suggestion;
  const canWaitlist = Boolean(submitError?.details?.waitlistable ?? slot?.waitlistable);

  const applySuggestion = () => {
    setForm((f) => ({ ...f, startTime: suggestion.startTime, endTime: suggestion.endTime }));
    setSubmitError(null);
  };

  const payload = () => ({ ...form, equipmentId: item._id });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSubmitError(null);
    try {
      const { data } = await api.post('/reservations', payload());
      setResult({ kind: 'booked', data });
      toast.success(data.status === 'PENDING' ? `${data.ref} sent to the lab engineer for approval.` : `${data.ref} confirmed.`, 'Reservation created');
      onBooked?.();
    } catch (err) {
      setSubmitError(err);
      if (!err.fields || !Object.keys(err.fields).length) toast.error(err.message, 'Reservation blocked');
    } finally {
      setBusy(false);
    }
  };

  const joinWaitlist = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/waitlist', payload());
      setResult({ kind: 'waitlisted', data });
      toast.success(`You are #${data.position} in the queue. We will book it for you if the slot frees up.`, 'Added to waitlist');
      onBooked?.();
    } catch (err) {
      setSubmitError(err);
      toast.error(err.message, 'Could not join waitlist');
    } finally {
      setBusy(false);
    }
  };

  const today = labNow().date;
  const title = readOnly ? 'Day schedule' : result ? (result.kind === 'booked' ? 'Reservation created' : 'You are on the waitlist') : 'Reserve equipment';

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={item.name} size={result ? 'md' : 'lg'} busy={busy}>
      {result ? (
        <ResultView result={result} item={item} onClose={onClose} />
      ) : (
        <div className={readOnly ? '' : 'booking'}>
          {!readOnly && (
            <form id="booking-form" className="booking__form stack" onSubmit={submit} noValidate={false}>
              <fieldset className="fieldset">
                <legend>Who is booking</legend>
                <div className="form-row">
                  <Field label="Full name" required error={fe.studentName}>
                    <input className="input" value={form.studentName} onChange={set('studentName')} minLength={3} maxLength={80} autoComplete="name" />
                  </Field>
                  <Field label="CMS ID" required error={fe.cmsId} hint="Locked to your account">
                    <input className="input mono" value={form.cmsId} readOnly pattern="^[0-9]{6}$" />
                  </Field>
                </div>
                <div className="form-row">
                  <Field label="Email" required error={fe.email}>
                    <input type="email" className="input" value={form.email} onChange={set('email')} autoComplete="email" />
                  </Field>
                  <Field label="Department" required error={fe.department}>
                    <select className="input" value={form.department} onChange={set('department')}>
                      {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
                    </select>
                  </Field>
                </div>
                <div className="form-row">
                  <Field label="Purpose" required error={fe.purpose}>
                    <select className="input" value={form.purpose} onChange={set('purpose')}>
                      {PURPOSES.map((p) => <option key={p}>{p}</option>)}
                    </select>
                  </Field>
                  <Field label="Supervisor / course instructor" required error={fe.supervisor}>
                    <input className="input" value={form.supervisor} onChange={set('supervisor')} minLength={3} maxLength={80} placeholder="e.g. Dr. Adeel" />
                  </Field>
                </div>
              </fieldset>

              <fieldset className="fieldset">
                <legend>When</legend>
                <div className="form-row form-row--3">
                  <Field label="Date" required error={fe.date}>
                    <input type="date" className="input" value={form.date} min={today} onChange={set('date')} />
                  </Field>
                  <Field label="Start" required error={fe.startTime}>
                    <input type="time" className="input" value={form.startTime} step={900} min={item.lab?.openTime} max={item.lab?.closeTime} onChange={set('startTime')} />
                  </Field>
                  <Field label="End" required error={fe.endTime}>
                    <input type="time" className="input" value={form.endTime} step={900} min={item.lab?.openTime} max={item.lab?.closeTime} onChange={set('endTime')} />
                  </Field>
                </div>
                <div className="quota" aria-live="polite">
                  <div className="quota__head">
                    <span><Hourglass size={14} aria-hidden="true" /> Session length <strong>{duration > 0 ? hours(duration) : '—'}</strong></span>
                    <span>Quota 4 h</span>
                  </div>
                  <div className="quota__bar" role="meter" aria-valuemin={0} aria-valuemax={240} aria-valuenow={Math.max(0, duration)} aria-label="Quota used">
                    <span style={{ width: `${quotaPct}%` }} className={duration > MAX_SESSION_MINUTES ? 'is-over' : duration > 180 ? 'is-high' : ''} />
                  </div>
                </div>
              </fieldset>

              <label className={`check ${fe.compliance ? 'check--error' : ''}`}>
                <input type="checkbox" checked={form.compliance} onChange={set('compliance')} required />
                <span>I accept the lab safety and return policy. I will return the equipment with all probes, cables and accessories, and report any damage.</span>
              </label>
              {fe.compliance && <p className="field__error" role="alert">{fe.compliance}</p>}
            </form>
          )}

          <aside className="booking__side" aria-label="Availability">
            <EquipmentMedia item={item} size="side" />
            <div className="booking__item">
              <div className="booking__item-row">
                <StatusBadge status={item.status} />
                <ClearanceBadge clearance={item.clearance} />
              </div>
              <p className="muted small">{item.lab?.name} · {item.lab?.room} · open {item.lab?.openTime}–{item.lab?.closeTime}</p>
            </div>

            {readOnly && (
              <Field label="Date">
                <input type="date" className="input" value={form.date} onChange={set('date')} />
              </Field>
            )}

            <h3 className="side-title"><Clock size={16} aria-hidden="true" /> {formatDate(form.date)}</h3>
            <DayTimeline schedule={schedule} selection={readOnly ? null : form} loading={scheduleLoading} />
            {schedule?.waitlistCount > 0 && <p className="muted small">{schedule.waitlistCount} student(s) waiting for slots on this day.</p>}

            {!readOnly && (
              <div className="live-check" aria-live="polite">
                {check.state === 'checking' && <p className="live-check__pending"><Loader2 size={16} className="spin" aria-hidden="true" /> Checking availability…</p>}
                {slot?.available && !submitError && (
                  <Alert tone="success" icon={CheckCircle2} title="Slot available">
                    {slot.requiresApproval ? 'FYP/Research equipment: your request goes to the lab engineer for approval.' : `${hours(slot.durationMinutes)} session.`}
                    {' '}<strong>{slot.unitsFree} of {slot.workingQty}</strong> {slot.workingQty === 1 ? 'unit' : 'units'} free for this time.
                  </Alert>
                )}
                {(blocked || submitError?.code) && !submitError?.fields?.cmsId && (
                  <Alert
                    tone="danger"
                    icon={submitError?.code === 'OWNERSHIP_MISMATCH' ? ShieldAlert : AlertTriangle}
                    title={(submitError?.code ?? slot?.code ?? 'Blocked').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
                    action={(suggestion || canWaitlist) && (
                      <div className="btn-row">
                        {suggestion && <Button size="sm" icon={Sparkles} onClick={applySuggestion}>Use {suggestion.startTime}–{suggestion.endTime}</Button>}
                        {canWaitlist && <Button size="sm" variant="secondary" icon={ListPlus} onClick={joinWaitlist} loading={busy}>Join waitlist</Button>}
                      </div>
                    )}
                  >
                    {submitError?.message ?? slot?.reason}
                  </Alert>
                )}
                {check.state === 'error' && <Alert tone="warning" icon={AlertTriangle} title="Live check unavailable">{check.error.message}</Alert>}
              </div>
            )}
          </aside>
        </div>
      )}
      {!result && !readOnly && (
        <div className="modal__actions">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="booking-form" icon={CalendarCheck2} loading={busy} disabled={blocked}>
            {item.clearance === 'FYP/Research' ? 'Request approval' : 'Confirm reservation'}
          </Button>
        </div>
      )}
    </Modal>
  );
}

function ResultView({ result, item, onClose }) {
  const { kind, data } = result;
  if (kind === 'waitlisted') {
    return (
      <div className="result">
        <span className="result__icon result__icon--warning"><ListPlus size={28} aria-hidden="true" /></span>
        <p className="result__lead">You are <strong>#{data.position}</strong> in the queue for {formatDate(data.date)}, {data.startTime}–{data.endTime}.</p>
        <p className="muted">If a unit frees up for this time, LabShaib books the slot for you automatically, and it appears under My bookings.</p>
        <div className="btn-row btn-row--center">
          <Link className="btn btn--secondary" to="/bookings">View my bookings</Link>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    );
  }
  const pending = data.status === 'PENDING';
  return (
    <div className="result">
      <span className={`result__icon ${pending ? 'result__icon--warning' : ''}`}>{pending ? <Hourglass size={28} aria-hidden="true" /> : <CheckCircle2 size={28} aria-hidden="true" />}</span>
      <p className="result__ref mono">{data.ref}</p>
      <p className="result__lead">{item.name}</p>
      <p className="muted">{formatDate(data.date)} · {data.startTime}–{data.endTime} · {hours(data.durationMinutes)}</p>
      <StatusBadge status={data.status} />
      {data.collection && <p className="small">Collect it between <strong>{data.collection.opens}</strong> and <strong>{data.collection.closes}</strong>, or the unit is released.</p>}
      {pending && <p className="muted small">The {data.lab?.name} engineer will approve or reject this FYP/Research request. Your unit is held in the meantime.</p>}
      <div className="btn-row btn-row--center">
        <Link className="btn btn--secondary" to={`/pass/${data._id}`}><Ticket size={16} aria-hidden="true" /> <span>Open digital pass</span></Link>
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}
