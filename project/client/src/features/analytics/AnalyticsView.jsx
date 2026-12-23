import { useState } from 'react';
import {
  CalendarRange, Hourglass, Clock3, ShieldAlert, ListOrdered, RefreshCw,
} from 'lucide-react';
import { api } from '../../api/client.js';
import { useResource } from '../../hooks/useResource.js';
import { KpiCard, LoadingState, ErrorState, Button, EmptyState } from '../../components/ui.jsx';
import { formatDate, formatDateTime } from '../../utils/format.js';

/*
 * Chart colour rules (validated with the dataviz palette script):
 *  - every chart is single-series, drawn in teal (--chart-mark); navy failed the lightness band for marks;
 *  - return condition uses the status trio #15803d / #f59e0b / #b91c1c (passes CVD + normal-vision checks),
 *    always beside a text label, and amber's low contrast is relieved by direct labels + the table view.
 */
// Solid, stable status colours (no tints): one fixed colour per state, matching the status badges.
const CONDITION_COLOR = { Pristine: '#15803d', Minor: '#b45309', Damaged: '#b91c1c' };
const STATUS_COLOR = { PENDING: '#b45309', CONFIRMED: '#2563eb', 'IN-LAB': '#0f766e', RETURNED: '#15803d', CANCELLED: '#475569', REJECTED: '#b91c1c', NO_SHOW: '#9a3412', EXPIRED: '#64748b' };
const STATUS_NAME = { PENDING: 'Awaiting approval', 'IN-LAB': 'In lab', NO_SHOW: 'Not collected' };

function ChartCard({ title, caption, children, table }) {
  return (
    <section className="chart-card" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {caption && <p className="muted small">{caption}</p>}
      </header>
      <div className="chart-card__body">{children}</div>
      {table && (
        <details className="chart-card__table">
          <summary>Show data table</summary>
          {table}
        </details>
      )}
    </section>
  );
}

function DataTable({ columns, rows }) {
  return (
    <div className="table-wrap">
      <table className="table table--compact">
        <thead><tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Horizontal bar list: label left, thin bar, value right; hover/focus reveals detail. */
function BarList({ items, max, colorFor, format = (v) => v }) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="barlist">
      {items.map((i) => (
        <li key={i.key} className="barlist__row" tabIndex={0} aria-label={`${i.label}: ${format(i.value)}${i.detail ? `. ${i.detail}` : ''}`}>
          <span className="barlist__label">{i.label}</span>
          <span className="barlist__track">
            <span className="barlist__bar" style={{ width: `${Math.max(i.value ? 2 : 0, (i.value / top) * 100)}%`, background: colorFor?.(i) }} />
          </span>
          <span className="barlist__value">{format(i.value)}</span>
          {i.detail && <span className="chart-tip" role="tooltip">{i.detail}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Vertical column chart (SVG). Thin columns, 4px rounded tops on the baseline, recessive grid. */
function ColumnChart({ data, label, height = 180, highlightKey }) {
  const [hover, setHover] = useState(null);
  const W = 560;
  const padL = 28;
  const padB = 24;
  const padT = 14;
  const raw = Math.max(1, ...data.map((d) => d.value));
  const tickStep = Math.max(1, Math.ceil(raw / 4)); // integer "nice" steps: counts are whole numbers
  const max = tickStep * Math.ceil(raw / tickStep);
  const step = (W - padL) / data.length;
  const barW = Math.min(28, step * 0.6);
  const y = (v) => padT + (height - padT - padB) * (1 - v / max);
  const ticks = Array.from({ length: max / tickStep + 1 }, (_, i) => i * tickStep);
  const peak = data.reduce((m, d) => (d.value > m.value ? d : m), data[0]);

  return (
    <div className="colchart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} className="colchart__svg">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} className="colchart__grid" />
            <text x={padL - 6} y={y(t) + 4} className="colchart__axis" textAnchor="end">{t}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = padL + step * i + step / 2;
          const top = y(d.value);
          const h = height - padB - top;
          const r = Math.min(4, h / 2);
          return (
            <g key={d.key}>
              {h > 0 && (
                <path
                  className={`colchart__bar ${d.key === highlightKey ? 'is-highlight' : ''} ${hover === i ? 'is-hover' : ''}`}
                  d={`M${cx - barW / 2},${height - padB} V${top + r} Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top} H${cx + barW / 2 - r} Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r} V${height - padB} Z`}
                />
              )}
              {/* Hit target: the full column, larger than the mark */}
              <rect
                x={padL + step * i} y={padT} width={step} height={height - padT - padB} fill="transparent"
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                aria-label={`${d.tip}: ${d.value}`}
              />
              <text x={cx} y={height - 6} className={`colchart__axis ${d.key === highlightKey ? 'is-strong' : ''}`} textAnchor="middle">{d.short}</text>
              {d === peak && d.value > 0 && hover === null && <text x={cx} y={top - 4} className="colchart__peak" textAnchor="middle">{d.value}</text>}
            </g>
          );
        })}
        {hover !== null && (
          <line className="colchart__cross" x1={padL + step * hover + step / 2} x2={padL + step * hover + step / 2} y1={padT} y2={height - padB} />
        )}
      </svg>
      {hover !== null && (
        <div className="chart-tip chart-tip--float" role="tooltip" style={{ left: `${((padL + step * hover + step / 2) / W) * 100}%` }}>
          <strong>{data[hover].value}</strong> {data[hover].unit ?? 'bookings'} · {data[hover].tip}
        </div>
      )}
    </div>
  );
}

/** Summary view. scope: 'campus' (superadmin) or 'lab' (instructor) — decided by the server from the token. */
export function AnalyticsView() {
  const summary = useResource((signal) => api.get('/analytics/summary', { signal }).then((r) => r.data), []);

  if (summary.loading) return <LoadingState variant="kpis" count={4} label="Crunching analytics…" />;
  if (summary.error) return <ErrorState error={summary.error} onRetry={summary.reload} title="Analytics unavailable" />;
  const s = summary.data;
  const t = s.totals;
  if (!t.bookings) return <EmptyState icon={CalendarRange} title="No bookings to analyse yet">Analytics appear after the first reservation.</EmptyState>;

  const trendToday = s.dailyTrend.find((d) => d.isToday)?.date;

  return (
    <div className="analytics">
      <div className="analytics__head">
        <p className="muted small">
          {s.scope.type === 'campus' ? 'Campus-wide' : `${s.scope.lab.code} · ${s.scope.lab.name}`} · computed live from MongoDB aggregation · {formatDateTime(s.generatedAt)}
        </p>
        <Button variant="ghost" size="sm" icon={RefreshCw} onClick={() => summary.reload({ quiet: true })} loading={summary.refreshing}>Refresh</Button>
      </div>

      <section className="kpi-grid" aria-label="Headline numbers">
        <KpiCard icon={CalendarRange} label="Total bookings" value={t.bookings} sub={`${t.active} active · ${t.overdue} overdue`} />
        <KpiCard icon={Hourglass} tone="warning" label="Awaiting approval" value={t.pendingApproval} sub={t.avgDecisionHours !== null ? `Avg decision in ${t.avgDecisionHours} h` : 'No decisions yet'} />
        <KpiCard icon={ListOrdered} tone="info" label="Students waiting" value={t.waiting} sub="Auto-promoted when a slot frees" />
        <KpiCard icon={ShieldAlert} tone="danger" label="Damage rate" value={`${t.damageRate}%`} sub={`of ${t.returned} returned sessions`} />
      </section>

      <div className="chart-grid">
        <ChartCard
          title="Lab utilisation"
          caption="Most units booked at the same time today, as a share of each lab's units."
          table={<DataTable columns={['Lab', 'Peak units today', 'Total', 'Peak use', 'Bookings', 'Hours']} rows={s.labUtilization.map((l) => [`${l.code} ${l.name}`, l.peakUnits, l.totalUnits, `${l.utilization}%`, l.bookings, l.bookedHours])} />}
        >
          <BarList
            max={100}
            format={(v) => `${v}%`}
            items={s.labUtilization.map((l) => ({
              key: l.code, label: `${l.code} · ${l.name}`, value: l.utilization,
              detail: `${l.peakUnits} of ${l.totalUnits} units at the busiest time today · ${l.maintenanceUnits} in maintenance · ${l.bookings} bookings · ${l.bookedHours} h booked`,
            }))}
          />
        </ChartCard>

        <ChartCard
          title="Busiest start hours"
          caption={`When sessions begin · avg session ${t.avgSessionHours} h · ${t.bookedHours} h booked in total.`}
          table={<DataTable columns={['Hour', 'Sessions starting']} rows={s.busyHours.map((h) => [h.label, h.count])} />}
        >
          <ColumnChart
            label="Sessions by start hour"
            data={s.busyHours.map((h) => ({ key: h.hour, value: h.count, short: String(h.hour).padStart(2, '0'), tip: `${h.label}–${String(h.hour + 1).padStart(2, '0')}:00`, unit: 'sessions' }))}
          />
        </ChartCard>

        <ChartCard
          title="Bookings per day"
          caption="Last 7 days and the next 7 (by session date). Today is shown in bold."
          table={<DataTable columns={['Date', 'Bookings']} rows={s.dailyTrend.map((d) => [formatDate(d.date), d.count])} />}
        >
          <ColumnChart
            label="Bookings per day, 14-day window"
            highlightKey={trendToday}
            data={s.dailyTrend.map((d) => ({ key: d.date, value: d.count, short: d.date.slice(8), tip: formatDate(d.date) }))}
          />
        </ChartCard>

        <ChartCard
          title="Return inspections"
          caption="Condition recorded by the lab in-charge at check-in."
          table={<DataTable columns={['Condition', 'Returns']} rows={s.returnConditions.map((c) => [c.condition, c.count])} />}
        >
          <BarList
            colorFor={(i) => CONDITION_COLOR[i.key]}
            items={s.returnConditions.map((c) => ({
              key: c.condition, label: c.condition, value: c.count,
              detail: `${c.count} of ${t.returned} returns (${t.returned ? Math.round((c.count / t.returned) * 100) : 0}%)`,
            }))}
          />
        </ChartCard>

        <ChartCard
          title="Most-booked equipment"
          caption="Top five by number of sessions."
          table={<DataTable columns={['Equipment', 'Tag', 'Sessions', 'Hours']} rows={s.topEquipment.map((e) => [e.name, e.tag, e.bookings, e.hours])} />}
        >
          <BarList items={s.topEquipment.map((e) => ({ key: e.tag, label: e.name, value: e.bookings, detail: `${e.tag} · ${e.hours} h booked` }))} />
        </ChartCard>

        <ChartCard
          title="Booking lifecycle"
          caption="Every reservation by current status."
          table={<DataTable columns={['Status', 'Count']} rows={s.statusBreakdown.map((x) => [x.status, x.count])} />}
        >
          <BarList colorFor={(i) => STATUS_COLOR[i.key]} items={s.statusBreakdown.map((x) => ({ key: x.status, label: STATUS_NAME[x.status] ?? x.status.charAt(0) + x.status.slice(1).toLowerCase(), value: x.count, detail: `${x.count} of ${t.bookings} bookings` }))} />
        </ChartCard>
      </div>
      <p className="muted small analytics__foot"><Clock3 size={14} aria-hidden="true" /> All times are Pakistan Standard Time (Asia/Karachi).</p>
    </div>
  );
}
