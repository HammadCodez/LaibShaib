import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock, History, ListOrdered, Ticket, XCircle, LogOut as LeaveIcon, CalendarPlus, MapPin, MessageSquareWarning, Sparkles, AlarmClock, CalendarX2,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { useResource } from '../hooks/useResource.js';
import {
  PageHeader, Tabs, LoadingState, ErrorState, EmptyState, StatusBadge, Button, Badge, Alert,
} from '../components/ui.jsx';
import { ConfirmDialog } from '../components/Modal.jsx';
import { duration, formatDate, hours, show } from '../utils/format.js';

const UPCOMING = ['PENDING', 'CONFIRMED', 'IN-LAB'];

export default function MyBookingsPage() {
  const toast = useToast();
  const [tab, setTab] = useState('upcoming');
  const [confirm, setConfirm] = useState(null); // { kind: 'cancel'|'leave', item }
  const [busy, setBusy] = useState(false);

  const data = useResource(async (signal) => {
    const [res, wl] = await Promise.all([
      api.get('/reservations', { signal }),
      api.get('/waitlist', { signal }),
    ]);
    return { reservations: res.data, waitlist: wl.data };
  }, []);

  const reservations = data.data?.reservations ?? [];
  const upcoming = reservations.filter((r) => UPCOMING.includes(r.status)).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  const overdue = reservations.filter((r) => r.overdueMinutes > 0);
  const history = reservations.filter((r) => !UPCOMING.includes(r.status));
  const waiting = (data.data?.waitlist ?? []).filter((w) => w.status === 'WAITING');
  const pastWaits = (data.data?.waitlist ?? []).filter((w) => w.status !== 'WAITING');

  const act = async () => {
    setBusy(true);
    try {
      if (confirm.kind === 'cancel') {
        const { data: r, meta } = await api.patch(`/reservations/${confirm.item._id}/cancel`);
        toast.success(`${r.ref} cancelled and the unit released.${meta?.promotedFromWaitlist ? ` ${meta.promotedFromWaitlist} waiting student(s) were promoted.` : ''}`);
      } else {
        await api.del(`/waitlist/${confirm.item._id}`);
        toast.success('You left the waitlist.');
      }
      setConfirm(null);
      data.reload({ quiet: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    { id: 'upcoming', label: 'Upcoming', icon: CalendarClock, count: upcoming.length },
    { id: 'waitlist', label: 'Waitlist', icon: ListOrdered, count: waiting.length },
    { id: 'history', label: 'History', icon: History },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Student portal"
        title="My bookings"
        actions={<Link to="/catalogue" className="btn btn--primary"><CalendarPlus size={16} aria-hidden="true" /><span>New reservation</span></Link>}
      >
        Your passes, approval decisions and waitlist places.
      </PageHeader>

      {overdue.map((r) => (
        <div key={r._id} className="page-alert">
          <Alert tone="danger" icon={AlarmClock} title={`Return ${r.equipmentName} now`}>
            It was due {formatDate(r.date)} at {r.endTime}, {duration(r.overdueMinutes)} ago. You cannot make new bookings until {r.lab?.name} checks it in.
          </Alert>
        </div>
      ))}

      <Tabs tabs={tabs} active={tab} onChange={setTab} label="Booking views" />

      <section id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="tab-panel">
        {data.loading && <LoadingState variant="cards" count={3} />}
        {data.error && <ErrorState error={data.error} onRetry={data.reload} />}
        {data.data && tab === 'upcoming' && (
          upcoming.length ? (
            <div className="pass-grid">{upcoming.map((r) => <BookingCard key={r._id} r={r} onCancel={() => setConfirm({ kind: 'cancel', item: r })} />)}</div>
          ) : (
            <EmptyState icon={CalendarClock} title="No upcoming bookings" action={<Link to="/catalogue" className="btn btn--primary">Browse the catalogue</Link>}>
              Reserve an oscilloscope, FPGA board or AI kit and its digital pass appears here.
            </EmptyState>
          )
        )}
        {data.data && tab === 'waitlist' && (
          waiting.length || pastWaits.length ? (
            <div className="pass-grid">
              {waiting.map((w) => <WaitCard key={w._id} w={w} onLeave={() => setConfirm({ kind: 'leave', item: w })} />)}
              {pastWaits.map((w) => <WaitCard key={w._id} w={w} />)}
            </div>
          ) : (
            <EmptyState icon={ListOrdered} title="You are not waiting for anything">
              When a slot you want is taken, choose <strong>Join waitlist</strong> in the booking dialog. If the slot frees up, LabShaib books it for you automatically.
            </EmptyState>
          )
        )}
        {data.data && tab === 'history' && (
          history.length ? (
            <div className="pass-grid">{history.map((r) => <BookingCard key={r._id} r={r} />)}</div>
          ) : <EmptyState icon={History} title="No past bookings yet" />
        )}
      </section>

      <ConfirmDialog
        open={Boolean(confirm)}
        busy={busy}
        title={confirm?.kind === 'cancel' ? 'Cancel this reservation?' : 'Leave the waitlist?'}
        confirmLabel={confirm?.kind === 'cancel' ? 'Cancel reservation' : 'Leave waitlist'}
        onConfirm={act}
        onClose={() => setConfirm(null)}
      >
        {confirm?.kind === 'cancel'
          ? <p>The unit goes back into the pool for <strong>{confirm.item.equipmentName}</strong> on {formatDate(confirm.item.date)}, {confirm.item.startTime}–{confirm.item.endTime}. The first student on the waitlist, if any, gets the slot.</p>
          : <p>You will lose your place in the queue for <strong>{confirm?.item.equipment?.name}</strong>.</p>}
      </ConfirmDialog>
    </>
  );
}

function BookingCard({ r, onCancel }) {
  return (
    <article className={`pass-card pass-card--${r.status.toLowerCase()}`}>
      <header className="pass-card__head">
        <span className="mono pass-card__ref">{show(r.ref)}</span>
        {r.overdueMinutes > 0 ? <Badge tone="danger" dot>Overdue</Badge> : <StatusBadge status={r.status} />}
      </header>
      <h3 className="pass-card__title">{r.equipment?.name ?? r.equipmentName}</h3>
      <p className="pass-card__meta"><MapPin size={14} aria-hidden="true" /> {r.lab?.name} · {r.lab?.room}</p>
      <dl className="pass-card__facts">
        <div><dt>Date</dt><dd>{formatDate(r.date)}</dd></div>
        <div><dt>Window</dt><dd className="mono">{r.startTime}–{r.endTime}</dd></div>
        <div><dt>Length</dt><dd>{hours(r.durationMinutes)}</dd></div>
      </dl>
      {r.fromWaitlist && <p className="pass-card__note pass-card__note--success"><Sparkles size={14} aria-hidden="true" /> Promoted automatically from the waitlist</p>}
      {r.collection && <p className="pass-card__note"><AlarmClock size={14} aria-hidden="true" /> Collect between {r.collection.opens} and {r.collection.closes}, or the unit is released.</p>}
      {r.status === 'NO_SHOW' && <p className="pass-card__note pass-card__note--danger"><CalendarX2 size={14} aria-hidden="true" /> Not collected in time, so the unit was released.</p>}
      {r.status === 'EXPIRED' && <p className="pass-card__note">The lab did not decide before the start time.</p>}
      {r.status === 'PENDING' && <p className="pass-card__note">Awaiting the lab engineer’s approval (FYP/Research equipment).</p>}
      {r.status === 'REJECTED' && (
        <p className="pass-card__note pass-card__note--danger"><MessageSquareWarning size={14} aria-hidden="true" /> {r.decision?.by?.name ?? 'Lab engineer'}: “{show(r.decision?.reason)}”</p>
      )}
      {r.status === 'RETURNED' && <p className="pass-card__note">Returned · condition <Badge tone={r.returnCondition === 'Damaged' ? 'danger' : r.returnCondition === 'Minor' ? 'warning' : 'success'}>{show(r.returnCondition)}</Badge>{r.lateMinutes > 0 && ` · ${duration(r.lateMinutes)} late`}</p>}
      <footer className="pass-card__foot">
        <Link to={`/pass/${r._id}`} className="btn btn--secondary btn--sm"><Ticket size={14} aria-hidden="true" /><span>Digital pass</span></Link>
        {onCancel && ['PENDING', 'CONFIRMED'].includes(r.status) && (
          <Button variant="danger-ghost" size="sm" icon={XCircle} onClick={onCancel}>Cancel</Button>
        )}
      </footer>
    </article>
  );
}

function WaitCard({ w, onLeave }) {
  return (
    <article className="pass-card pass-card--waiting">
      <header className="pass-card__head">
        {w.status === 'WAITING' ? <span className="queue-pos">#{w.position} in queue</span> : <span className="mono pass-card__ref">{w.reservation?.ref ?? 'Waitlist'}</span>}
        <StatusBadge status={w.status} />
      </header>
      <h3 className="pass-card__title">{w.equipment?.name ?? 'Retired equipment'}</h3>
      <p className="pass-card__meta"><MapPin size={14} aria-hidden="true" /> {w.lab?.name ?? '—'}</p>
      <dl className="pass-card__facts">
        <div><dt>Date</dt><dd>{formatDate(w.date)}</dd></div>
        <div><dt>Window</dt><dd className="mono">{w.startTime}–{w.endTime}</dd></div>
      </dl>
      {w.status === 'PROMOTED' && <p className="pass-card__note pass-card__note--success"><Sparkles size={14} aria-hidden="true" /> The slot freed up and was booked for you.</p>}
      {w.status === 'EXPIRED' && <p className="pass-card__note">The slot started before it freed up.</p>}
      {onLeave && (
        <footer className="pass-card__foot">
          <Button variant="danger-ghost" size="sm" icon={LeaveIcon} onClick={onLeave}>Leave queue</Button>
        </footer>
      )}
    </article>
  );
}
