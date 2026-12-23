import { useState } from 'react';
import { CalendarRange, CalendarX2, Clock3, Download, FileSpreadsheet, Hourglass, Wrench } from 'lucide-react';
import { api } from '../../api/client.js';
import { useResource } from '../../hooks/useResource.js';
import { EmptyState, ErrorState, Field, KpiCard, LoadingState } from '../../components/ui.jsx';
import { addDays, formatDate, labNow } from '../../utils/format.js';

/** Usage per asset for a date range, with CSV downloads. The server limits instructors to their own lab. */
export function UsageReport() {
  const today = labNow().date;
  const [range, setRange] = useState({ from: addDays(today, -30), to: today });
  const report = useResource((signal) => api.get('/reports/usage', { params: range, signal }).then((r) => r.data), [range.from, range.to]);
  const set = (k) => (e) => setRange((r) => ({ ...r, [k]: e.target.value }));
  const fe = report.error?.fields ?? {};
  const rangeError = Boolean(fe.from || fe.to);
  const t = report.data?.totals;
  const query = new URLSearchParams(range);

  return (
    <>
      <div className="toolbar">
        <Field label="From" className="toolbar__field" error={fe.from}><input type="date" className="input" value={range.from} max={range.to} onChange={set('from')} /></Field>
        <Field label="To" className="toolbar__field" error={fe.to}><input type="date" className="input" value={range.to} min={range.from} onChange={set('to')} /></Field>
        {!report.error && (
          <div className="btn-row">
            <a className="btn btn--primary" href={`/api/reports/usage.csv?${query}`} download><Download size={16} aria-hidden="true" /><span>Usage CSV</span></a>
            <a className="btn btn--secondary" href={`/api/reports/bookings.csv?${query}`} download><FileSpreadsheet size={16} aria-hidden="true" /><span>All bookings CSV</span></a>
          </div>
        )}
      </div>
      {report.loading && <LoadingState variant="rows" count={5} />}
      {report.error && !rangeError && <ErrorState error={report.error} onRetry={report.reload} />}
      {report.data && !report.error && (
        <>
          <section className="kpi-grid" aria-label="Totals for this period">
            <KpiCard icon={CalendarRange} label="Bookings" value={t.bookings} sub={`${t.completed} completed`} />
            <KpiCard icon={Hourglass} tone="accent" label="Hours used" value={t.hoursUsed} sub="Booked time of collected units" />
            <KpiCard icon={CalendarX2} tone="warning" label="Not collected" value={t.noShows} sub={`${t.cancelled} cancelled in time`} />
            <KpiCard icon={Clock3} tone="danger" label="Late returns" value={t.lateReturns} sub={`${t.damaged} returned damaged`} />
          </section>
          {report.data.rows.length ? (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Usage per asset from {formatDate(range.from)} to {formatDate(range.to)}, most used first</caption>
                <thead>
                  <tr>
                    <th scope="col">Equipment</th><th scope="col">Lab</th><th scope="col" className="ta-right">Hours used</th><th scope="col" className="ta-right">Bookings</th>
                    <th scope="col" className="ta-right">Students</th><th scope="col" className="ta-right">Not collected</th><th scope="col" className="ta-right">Late</th>
                    <th scope="col" className="ta-right">Damaged</th><th scope="col" className="ta-right">Tickets</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.rows.map((r) => (
                    <tr key={r.equipmentId}>
                      <td><strong>{r.name}</strong><br /><span className="mono small muted">{r.tag}</span></td>
                      <td className="mono">{r.lab}</td>
                      {['hoursUsed', 'bookings', 'students', 'noShows', 'lateReturns', 'damaged', 'maintenanceTickets'].map((k) => <td key={k} className={`mono ta-right ${r[k] ? '' : 'muted'}`}>{r[k]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Wrench} title="No equipment in this lab yet" />}
        </>
      )}
    </>
  );
}
