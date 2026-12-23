import { useParams, Link, useNavigate } from 'react-router-dom';
import { Printer, ArrowLeft, ShieldCheck } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useResource } from '../hooks/useResource.js';
import { LoadingState, ErrorState, StatusBadge, Button } from '../components/ui.jsx';
import { duration, formatDate, formatDateTime, hours, show } from '../utils/format.js';
import { BrandLogo } from '../components/Layout.jsx';

/** Deterministic barcode bars derived from the pass reference (visual only, not a scannable code). */
function Barcode({ value }) {
  const bars = [];
  let x = 0;
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    for (let b = 0; b < 4; b += 1) {
      const w = ((code >> b) & 1) + 1;
      if (b % 2 === 0) bars.push(<rect key={`${x}`} x={x} y="0" width={w} height="44" />);
      x += w + 1;
    }
  }
  return <svg className="barcode" viewBox={`0 0 ${x} 44`} preserveAspectRatio="none" role="img" aria-label={`Barcode for ${value}`}><g fill="currentColor">{bars}</g></svg>;
}

export default function PassPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const pass = useResource((signal) => api.get(`/reservations/${id}`, { signal }).then((r) => r.data), [id]);

  if (pass.loading) return <LoadingState variant="rows" count={4} label="Loading pass…" />;
  if (pass.error) {
    return <ErrorState error={pass.error} title={pass.error.status === 403 ? 'This pass belongs to someone else' : 'Pass not available'} onRetry={pass.error.status >= 500 || pass.error.status === 0 ? pass.reload : undefined} />;
  }
  const r = pass.data;

  return (
    <div className="pass-page">
      <div className="pass-page__toolbar no-print">
        <Button variant="ghost" icon={ArrowLeft} onClick={() => navigate(-1)}>Back</Button>
        <Button icon={Printer} onClick={() => window.print()}>Print pass</Button>
      </div>

      <article className="voucher" aria-labelledby="voucher-title">
        <header className="voucher__head">
          <BrandLogo width={140} />
          <div className="voucher__head-right">
            <p className="eyebrow">Digital reservation pass</p>
            <StatusBadge status={r.status} />
          </div>
        </header>

        <div className="voucher__ref">
          <h1 id="voucher-title" className="mono">{show(r.ref)}</h1>
          <Barcode value={r.ref ?? r._id} />
        </div>

        <section className="voucher__grid" aria-label="Pass details">
          <div className="voucher__block voucher__block--wide">
            <h2>Equipment</h2>
            <p className="voucher__big">{r.equipment?.name ?? r.equipmentName}</p>
            <p className="mono muted">{r.equipmentTag}</p>
          </div>
          <div className="voucher__block">
            <h2>Laboratory</h2>
            <p>{show(r.lab?.name)}</p>
            <p className="muted">{show(r.lab?.room)}</p>
          </div>
          <div className="voucher__block">
            <h2>Session</h2>
            <p>{formatDate(r.date)}</p>
            <p className="mono">{r.startTime}–{r.endTime} · {hours(r.durationMinutes)}</p>
          </div>
          <div className="voucher__block">
            <h2>Student</h2>
            <p>{r.studentName}</p>
            <p className="mono muted">CMS {r.cmsId}</p>
          </div>
          <div className="voucher__block">
            <h2>Purpose</h2>
            <p>{r.purpose}</p>
            <p className="muted">Supervisor: {r.supervisor}</p>
          </div>
        </section>

        <section className="voucher__trail" aria-label="Audit trail">
          <h2>Audit trail</h2>
          <ol>
            <li><span>Requested</span><span>{formatDateTime(r.createdAt)}</span></li>
            {r.requiresApproval && <li><span>{r.status === 'REJECTED' ? 'Rejected' : r.decision?.at ? 'Approved' : 'Approval'}</span><span>{r.decision?.at ? `${formatDateTime(r.decision.at)} · ${show(r.decision.by?.name)}` : 'Awaiting lab engineer'}</span></li>}
            {r.decision?.reason && <li><span>Reason</span><span>{r.decision.reason}</span></li>}
            {r.checkedInAt && <li><span>Checked out</span><span>{formatDateTime(r.checkedInAt)}</span></li>}
            {r.returnedAt && <li><span>Returned</span><span>{formatDateTime(r.returnedAt)} · {show(r.returnCondition)}{r.lateMinutes > 0 && ` · ${duration(r.lateMinutes)} late`}</span></li>}
            {r.collection && <li><span>Collect</span><span>{r.collection.opens}–{r.collection.closes}</span></li>}
            {r.overdueMinutes > 0 && <li><span>Overdue</span><span>{duration(r.overdueMinutes)}</span></li>}
            {r.closedAt && <li><span>{r.status === 'NO_SHOW' ? 'Not collected' : 'Expired'}</span><span>{formatDateTime(r.closedAt)}</span></li>}
          </ol>
        </section>

        <footer className="voucher__foot">
          <ShieldCheck size={16} aria-hidden="true" />
          <p>Show this pass at the lab check-in desk with your NUST ID card. The lab in-charge verifies the CMS ID before releasing the equipment. Viewed by {user.name}.</p>
        </footer>
      </article>
      {user.role === 'student' && <p className="no-print center"><Link to="/bookings">Back to my bookings</Link></p>}
    </div>
  );
}
