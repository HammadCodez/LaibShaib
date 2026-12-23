import { toMinutes } from '../../utils/format.js';

/**
 * Horizontal day timeline for one equipment item. Bar height shows how many units are in use
 * at that time; a full-height red bar means every unit is taken. The student's own bookings run along
 * the bottom edge, and the proposed window gets a dashed outline when it cannot be booked.
 */
export function DayTimeline({ schedule, selection, loading }) {
  if (!schedule) return <div className="timeline timeline--loading" aria-hidden="true" />;
  const open = toMinutes(schedule.openTime);
  const close = toMinutes(schedule.closeTime);
  const span = close - open;
  const pos = (m) => `${((Math.min(Math.max(m, open), close) - open) / span) * 100}%`;
  const width = (s, e) => `${((Math.min(e, close) - Math.max(s, open)) / span) * 100}%`;
  const place = (x) => ({ left: pos(toMinutes(x.startTime)), width: width(toMinutes(x.startTime), toMinutes(x.endTime)) });

  const { workingQty } = schedule;
  const busy = schedule.bands.filter((b) => b.used > 0);
  const mine = schedule.slots.filter((s) => s.mine);

  const selS = toMinutes(selection?.startTime);
  const selE = toMinutes(selection?.endTime);
  const hasSel = selS !== null && selE !== null && selE > selS;
  const touches = (x) => selS < toMinutes(x.endTime) && selE > toMinutes(x.startTime);
  const clashes = hasSel && (busy.some((b) => b.free === 0 && touches(b)) || mine.some(touches));

  const ticks = [];
  for (let m = Math.ceil(open / 60) * 60; m <= close; m += 60) ticks.push(m);

  const summary = busy.length
    ? busy.map((b) => `${b.startTime} to ${b.endTime}: ${b.free} of ${workingQty} units free`).join('. ')
    : workingQty ? `All ${workingQty} units are free all day` : 'No working units';

  return (
    <figure className={`timeline ${loading ? 'is-loading' : ''}`}>
      <figcaption className="sr-only">Day schedule {schedule.openTime} to {schedule.closeTime}. {summary}.</figcaption>
      <div className="timeline__track" aria-hidden="true">
        {busy.map((b) => (
          <span
            key={b.startTime}
            className={`timeline__band ${b.free === 0 ? 'is-full' : ''}`}
            style={{ ...place(b), height: `${Math.min(100, workingQty ? (b.used / workingQty) * 100 : 100)}%` }}
            title={`${b.startTime}–${b.endTime} · ${b.used} of ${workingQty} units in use`}
          />
        ))}
        {hasSel && <span className={`timeline__sel ${clashes ? 'is-clash' : ''}`} style={{ left: pos(selS), width: width(selS, selE) }} />}
        {mine.map((s) => (
          <span key={`${s.startTime}-${s.endTime}`} className="timeline__mine" style={place(s)} title={`${s.startTime}–${s.endTime} · your booking`} />
        ))}
      </div>
      <div className="timeline__ticks" aria-hidden="true">
        {ticks.map((m) => (
          <span key={m} style={{ left: pos(m) }}>{String(m / 60).padStart(2, '0')}</span>
        ))}
      </div>
      <ul className="timeline__legend" aria-hidden="true">
        <li><span className="sw sw--taken" /> Some units in use</li>
        <li><span className="sw sw--full" /> Fully booked</li>
        {mine.length > 0 && <li><span className="sw sw--mine" /> Yours</li>}
        {hasSel && <li><span className={`sw ${clashes ? 'sw--clash' : 'sw--sel'}`} /> Your request</li>}
      </ul>
    </figure>
  );
}
