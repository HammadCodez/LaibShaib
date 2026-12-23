import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Boxes, CircleCheck, CalendarClock, Gauge, Search, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useResource, useDebounced } from '../hooks/useResource.js';
import {
  PageHeader, KpiCard, Field, LoadingState, EmptyState, ErrorState, Button, Spinner,
} from '../components/ui.jsx';
import { EquipmentCard } from '../features/equipment/EquipmentCard.jsx';
import { BookingModal } from '../features/booking/BookingModal.jsx';
import { CATEGORIES, CLEARANCES } from '../utils/format.js';

const FILTER_KEYS = ['q', 'lab', 'category', 'status', 'clearance', 'sort'];

export default function CataloguePage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState(null);
  const [showFilters, setShowFilters] = useState(false); // progressive disclosure on phones/tablets
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? '']));
  const [q, setQ] = useState(filters.q);
  const debouncedQ = useDebounced(q, 300);

  const setFilter = useCallback((key, value) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  }, [setParams]);

  // Search text syncs to the URL after the debounce, so the back button and shared links work.
  useEffect(() => {
    if (debouncedQ !== (params.get('q') ?? '')) setFilter('q', debouncedQ);
  }, [debouncedQ]); // eslint-disable-line react-hooks/exhaustive-deps

  const query = useMemo(() => ({ ...filters, q: debouncedQ }), [params.toString(), debouncedQ]); // eslint-disable-line react-hooks/exhaustive-deps
  const catalogue = useResource((signal) => api.get('/equipment', { params: query, signal }).then((r) => r.data), [JSON.stringify(query)]);
  const labs = useResource((signal) => api.get('/labs', { signal }).then((r) => r.data), []);

  const anyFilter = FILTER_KEYS.some((k) => k !== 'sort' && filters[k]) || q;
  const activeFilters = ['lab', 'category', 'status', 'clearance'].filter((k) => filters[k]).length;
  const reset = () => { setQ(''); setParams({}, { replace: true }); };
  const kpis = catalogue.data?.kpis;
  const isStudent = user.role === 'student';

  return (
    <>
      <PageHeader
        eyebrow={isStudent ? `Good to see you, ${user.name.split(' ')[0]}` : 'Campus catalogue'}
        title="Equipment catalogue"
      >
        Find equipment across every SEECS lab and book a slot. Clashes and the 4‑hour limit are checked while you choose a time.
      </PageHeader>

      <section className="kpi-grid" aria-label="Fleet summary">
        <KpiCard icon={Boxes} label="Equipment fleet" value={kpis?.totalEquipment ?? '—'} sub={kpis ? `Across ${kpis.labs} labs` : ' '} />
        <KpiCard icon={CircleCheck} tone="success" label="Units free now" value={kpis?.availableUnits ?? '—'} sub={kpis ? `of ${kpis.totalUnits} total units` : ' '} />
        <KpiCard icon={CalendarClock} tone="info" label="Active bookings" value={kpis?.activeBookings ?? '—'} sub="Pending, confirmed or in lab" />
        <KpiCard icon={Gauge} tone="accent" label="Peak use today" value={kpis ? `${kpis.utilization}%` : '—'} sub={kpis ? `${kpis.peakUnits} of ${kpis.totalUnits} units at the busiest time` : ' '} />
      </section>

      <section className="panel filters" aria-label="Search and filters">
        <div className={`filters__grid ${showFilters ? 'is-open' : ''}`}>
          <Field label="Search equipment or specs" className="filters__search">
            {(a11y) => (
            <div className="input-icon">
              <Search size={18} aria-hidden="true" />
              <input {...a11y} type="search" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. FPGA, 50 MHz, Jetson, NUST-SEECS-EQ-006" maxLength={80} />
            </div>
            )}
          </Field>
          <button
            type="button" className="btn btn--secondary filters__toggle" aria-expanded={showFilters} aria-controls="more-filters"
            onClick={() => setShowFilters((v) => !v)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" /><span>Filters</span>
            {activeFilters > 0 && <span className="filters__badge">{activeFilters}</span>}
          </button>
          <div className="filters__more" id="more-filters">
          <Field label="Laboratory">
            <select className="input" value={filters.lab} onChange={(e) => setFilter('lab', e.target.value)}>
              <option value="">All laboratories</option>
              {labs.data?.map((l) => <option key={l._id} value={l._id}>{l.code} · {l.name}</option>)}
            </select>
          </Field>
          <Field label="Category">
            <select className="input" value={filters.category} onChange={(e) => setFilter('category', e.target.value)}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select className="input" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="">All statuses</option>
              <option>Available</option><option>Reserved</option><option>Maintenance</option>
            </select>
          </Field>
          <Field label="Clearance">
            <select className="input" value={filters.clearance} onChange={(e) => setFilter('clearance', e.target.value)}>
              <option value="">All clearance levels</option>
              {CLEARANCES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          </div>
        </div>
        <div className="filters__bar">
          <p className="filters__count" aria-live="polite">
            {catalogue.loading ? 'Loading…' : catalogue.data ? <>Showing <strong>{catalogue.data.total}</strong> of {kpis?.totalEquipment ?? '—'} items</> : ' '}
            {catalogue.refreshing && <Spinner label="Updating results" />}
          </p>
          <div className="filters__actions">
            <label className="sort">
              <span>Sort</span>
              <select className="input input--sm" value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)} aria-label="Sort equipment">
                <option value="">Asset tag</option>
                <option value="name">Name A–Z</option>
                <option value="available">Most units free</option>
                <option value="newest">Newest first</option>
              </select>
            </label>
            <Button variant="secondary" size="sm" icon={RotateCcw} onClick={reset} disabled={!anyFilter}>Reset filters</Button>
          </div>
        </div>
      </section>

      <section aria-label="Equipment results" aria-busy={catalogue.loading}>
        {catalogue.loading && <LoadingState variant="cards" count={8} label="Loading equipment…" />}
        {catalogue.error && !catalogue.loading && <ErrorState error={catalogue.error} onRetry={catalogue.reload} title="Could not load the catalogue" />}
        {catalogue.data && !catalogue.error && (
          catalogue.data.items.length === 0 ? (
            <EmptyState title="No equipment found" action={<Button icon={RotateCcw} onClick={reset}>Reset filters</Button>}>
              Nothing matches {q ? <>“<strong>{q}</strong>”</> : 'these filters'}. Try a broader keyword or clear the filters.
            </EmptyState>
          ) : (
            <div className="eq-grid">
              {catalogue.data.items.map((item) => (
                <EquipmentCard
                  key={item._id}
                  item={item}
                  onReserve={isStudent ? setSelected : undefined}
                  onSchedule={isStudent ? undefined : setSelected}
                />
              ))}
            </div>
          )
        )}
      </section>

      <BookingModal
        item={selected}
        open={Boolean(selected)}
        readOnly={!isStudent}
        onClose={() => setSelected(null)}
        onBooked={() => catalogue.reload({ quiet: true })}
      />
    </>
  );
}
