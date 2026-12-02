import { toMinutes } from '../../utils/format.js';

/**
 * Horizontal day timeline for one equipment item: lab opening hours, taken windows and
 * (optionally) the student's proposed window, coloured red when it overlaps a taken one.
 */
export function DayTimeline({ schedule, selection, loading }) {
  if (!schedule) return <div className="timeline timeline--loading" aria-hidden="true" />;
  const open = toMinutes(schedule.openTime);
  const close = toMinutes(schedule.closeTime);
  const span = close - open;
  const pos = (m) => `${((Math.min(Math.max(m, open), close) - open) / span) * 100}%`;
  const width = (s, e) => `${((Math.min(e, close) - Math.max(s, open)) / span) * 100}%`;

  const selS = toMinutes(selection?.startTime);
  const selE = toMinutes(selection?.endTime);
  const hasSel = selS !== null && selE !== null && selE > selS;
  const clashes = hasSel && schedule.slots.some((b) => selS < toMinutes(b.endTime) && selE > toMinutes(b.startTime));

  const ticks = [];
  for (let m = Math.ceil(open / 60) * 60; m <= close; m += 60) ticks.push(m);

  const summary = schedule.slots.length
    ? `Taken: ${schedule.slots.map((s) => `${s.startTime} to ${s.endTime}`).join(', ')}.`
    : 'No bookings yet on this day.';

  return (
    <figure className={`timeline ${loading ? 'is-loading' : ''}`}>
      <figcaption className="sr-only">Day schedule {schedule.openTime} to {schedule.closeTime}. {summary}</figcaption>
      <div className="timeline__track" aria-hidden="true">
        {schedule.slots.map((s) => (
          <span
            key={`${s.startTime}-${s.endTime}`}
            className={`timeline__slot ${s.mine ? 'is-mine' : ''} ${s.status === 'PENDING' ? 'is-pending' : ''}`}
            style={{ left: pos(toMinutes(s.startTime)), width: width(toMinutes(s.startTime), toMinutes(s.endTime)) }}
            title={`${s.startTime}–${s.endTime} · ${s.mine ? 'your booking' : `CMS ${s.cmsMasked}`}${s.status === 'PENDING' ? ' · awaiting approval' : ''}`}
          />
        ))}
        {hasSel && (
          <span
            className={`timeline__sel ${clashes ? 'is-clash' : ''}`}
            style={{ left: pos(selS), width: width(selS, selE) }}
          />
        )}
      </div>
      <div className="timeline__ticks" aria-hidden="true">
        {ticks.map((m) => (
          <span key={m} style={{ left: pos(m) }}>{String(m / 60).padStart(2, '0')}</span>
        ))}
      </div>
      <ul className="timeline__legend" aria-hidden="true">
        <li><span className="sw sw--taken" /> Taken</li>
        <li><span className="sw sw--pending" /> Awaiting approval</li>
        <li><span className="sw sw--mine" /> Yours</li>
        {hasSel && <li><span className={`sw ${clashes ? 'sw--clash' : 'sw--sel'}`} /> Your request</li>}
      </ul>
    </figure>
  );
}
