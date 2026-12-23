import { CalendarPlus, CalendarDays, Wrench, MapPin, ShieldCheck } from 'lucide-react';
import { StatusBadge, Button } from '../../components/ui.jsx';
import { EquipmentMedia } from './EquipmentMedia.jsx';

/**
 * One catalogue card. The media band (photo, or a solid category tile) gives each asset a recognisable face;
 * state sits on the image; below it: name → where → key specs → availability → action.
 * `onReserve` for students, `onSchedule` for staff (read-only day schedule).
 */
export function EquipmentCard({ item, onReserve, onSchedule }) {
  const maintenance = item.status === 'Maintenance';
  const free = maintenance ? 0 : item.availableQty;
  const pct = item.totalQty ? Math.round((free / item.totalQty) * 100) : 0;
  const needsApproval = item.clearance === 'FYP/Research';

  return (
    <article className={`eq-card ${maintenance ? 'eq-card--muted' : ''}`} aria-labelledby={`eq-${item._id}`}>
      <EquipmentMedia item={item}>
        <span className="media__badges">
          <StatusBadge status={item.status} />
          {needsApproval && <span className="badge badge--violet"><ShieldCheck size={12} aria-hidden="true" /> Approval</span>}
        </span>
        <span className="media__cat">{item.category}</span>
      </EquipmentMedia>

      <div className="eq-card__body">
        <h3 id={`eq-${item._id}`} className="eq-card__title">{item.name}</h3>
        <p className="eq-card__where"><MapPin size={13} aria-hidden="true" /><span>{item.lab?.name ?? 'Unassigned lab'} · {item.lab?.room ?? '—'}</span></p>
        <p className="eq-card__specs">{item.specs}</p>
        <p className="eq-card__tag mono">{item.tag}</p>
      </div>

      <footer className="eq-card__foot">
        <div className="units" aria-label={`${free} of ${item.totalQty} units free right now`}>
          <span className="units__text"><strong>{free}</strong> of {item.totalQty} free now{item.outOfServiceQty > 0 && !maintenance && <span className="units__repair"><Wrench size={12} aria-hidden="true" /> {item.outOfServiceQty} in repair</span>}</span>
          <div className="units__bar"><span style={{ width: `${pct}%` }} className={pct === 0 ? 'is-empty' : pct < 40 ? 'is-low' : ''} /></div>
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
