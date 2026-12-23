import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, BellOff, CheckCheck, CheckCircle2, XCircle, Clock3, AlertTriangle, Sparkles, Inbox, CalendarX2, Wrench, PackageCheck,
} from 'lucide-react';
import { api } from '../../api/client.js';
import { timeAgo } from '../../utils/format.js';

const LOOK = {
  REQUEST: [Inbox, 'info'], APPROVED: [CheckCircle2, 'success'], REJECTED: [XCircle, 'danger'], EXPIRED: [CalendarX2, 'neutral'],
  PROMOTED: [Sparkles, 'success'], NO_SHOW: [CalendarX2, 'warning'], OVERDUE: [Clock3, 'danger'], RETURNED: [PackageCheck, 'success'],
  AT_RISK: [AlertTriangle, 'warning'], DAMAGE: [Wrench, 'danger'],
};
const POLL_MS = 30_000;

/** Bell with an unread count and a list of the newest messages. Refreshes every 30 s and when the tab regains focus. */
export function NotificationBell() {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  const navigate = useNavigate();

  const load = useCallback(() => {
    // A failed refresh keeps the last list; the page itself already reports connection problems.
    api.get('/notifications').then((r) => setData(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    window.addEventListener('focus', load);
    return () => { clearInterval(timer); window.removeEventListener('focus', load); };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.readAt) await api.patch(`/notifications/${n._id}/read`).catch(() => {});
    load();
    if (n.link) navigate(n.link);
  };
  const readAll = () => api.patch('/notifications/read-all').then(load).catch(() => {});

  return (
    <div className="bell" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="icon-btn"
        aria-expanded={open}
        aria-controls="notifications"
        aria-label={data.unread ? `Notifications, ${data.unread} unread` : 'Notifications'}
        onClick={() => { setOpen((o) => !o); if (!open) load(); }}
      >
        <Bell size={18} aria-hidden="true" />
        {data.unread > 0 && <span className="bell__count" aria-hidden="true">{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      {open && (
        <section id="notifications" className="bell__panel" aria-label="Notifications">
          <header className="bell__head">
            <h2>Notifications</h2>
            {data.unread > 0 && <button type="button" className="btn btn--ghost btn--sm" onClick={readAll}><CheckCheck size={14} aria-hidden="true" /><span>Mark all read</span></button>}
          </header>
          {data.items.length ? (
            <ul className="bell__list">
              {data.items.map((n) => {
                const [Icon, tone] = LOOK[n.type] ?? [Bell, 'neutral'];
                return (
                  <li key={n._id}>
                    <button type="button" className={`note ${n.readAt ? '' : 'is-unread'}`} onClick={() => openItem(n)}>
                      <span className={`note__icon note__icon--${tone}`}><Icon size={14} aria-hidden="true" /></span>
                      <span className="note__text">
                        <strong>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</strong>
                        <span>{n.body}</span>
                        <time dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="bell__empty"><BellOff size={18} aria-hidden="true" /> Nothing yet. Approvals, reminders and waitlist news appear here.</p>}
        </section>
      )}
    </div>
  );
}
