import { CalendarPlus, CalendarDays, Wrench, MapPin } from 'lucide-react';
import { StatusBadge, ClearanceBadge, Button } from '../../components/ui.jsx';

/** One catalogue card. `onReserve` for students, `onSchedule` for staff (read-only timeline). */
export function EquipmentCard({ item, onReserve, onSchedule }) {
  const free = item.status === 'Maintenance' ? 0 : item.availableQty;
  const pct = item.totalQty ? Math.round((free / item.totalQty) * 100) : 0;
  const maintenance = item.status === 'Maintenance';

  return (
    <article className={`eq-card ${maintenance ? 'eq-card--muted' : ''}`} aria-labelledby={`eq-${item._id}`}>
      <header className="eq-card__head">
        <div className="eq-card__lab">
          <span className="eq-card__labname">{item.lab?.name ?? 'Unassigned lab'}</span>
          <span className="eq-card__tag mono">{item.tag}</span>
        </div>
        <StatusBadge status={item.status} />
      </header>

      <div className="eq-card__body">
        <h3 id={`eq-${item._id}`} className="eq-card__title">{item.name}</h3>
        <p className="eq-card__specs">{item.specs}</p>
        <div className="eq-card__chips">
          <span className="chip">{item.category}</span>
          <ClearanceBadge clearance={item.clearance} />
        </div>
      </div>

      <footer className="eq-card__foot">
        <div className="eq-card__meta">
          <span className="eq-card__room"><MapPin size={14} aria-hidden="true" /> {item.lab?.room ?? '—'}</span>
          <div className="units" aria-label={`${free} of ${item.totalQty} units free`}>
            <div className="units__bar"><span style={{ width: `${pct}%` }} className={pct === 0 ? 'is-empty' : pct < 40 ? 'is-low' : ''} /></div>
            <span className="units__text"><strong>{free}</strong> / {item.totalQty} free</span>
          </div>
        </div>
        {onReserve && (
          maintenance
            ? <Button variant="secondary" icon={Wrench} disabled className="btn--block">Under maintenance</Button>
            : <Button icon={CalendarPlus} onClick={() => onReserve(item)} className="btn--block">Reserve</Button>
        )}
        {onSchedule && <Button variant="secondary" icon={CalendarDays} onClick={() => onSchedule(item)} className="btn--block">Day schedule</Button>}
      </footer>
    </article>
  );
}
