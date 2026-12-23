/**
 * Small reusable building blocks shared by every page.
 * Styling lives in styles/components.css; these components only own structure and accessibility.
 */
import { useId, cloneElement, isValidElement } from 'react';
import { AlertTriangle, RefreshCw, SearchX, Loader2 } from 'lucide-react';

export function Button({ variant = 'primary', size, icon: Icon, loading = false, children, className = '', ...rest }) {
  return (
    <button
      type="button"
      className={`btn btn--${variant}${size ? ` btn--${size}` : ''} ${className}`.trim()}
      disabled={loading || rest.disabled}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="spin" aria-hidden="true" /> : Icon && <Icon size={16} aria-hidden="true" />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ label, icon: Icon, className = '', ...rest }) {
  return (
    <button type="button" className={`icon-btn ${className}`.trim()} aria-label={label} title={label} {...rest}>
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

const STATUS_TONE = {
  Available: 'success', Reserved: 'info', Maintenance: 'warning',
  PENDING: 'warning', CONFIRMED: 'info', 'IN-LAB': 'accent', RETURNED: 'success', CANCELLED: 'neutral', REJECTED: 'danger', NO_SHOW: 'danger',
  WAITING: 'warning', PROMOTED: 'success', LEFT: 'neutral', EXPIRED: 'neutral',
  Pristine: 'success', Minor: 'warning', Damaged: 'danger',
  Open: 'neutral', 'FYP/Research': 'violet',
};

export function Badge({ tone, children, dot = false }) {
  return <span className={`badge badge--${tone ?? 'neutral'}`}>{dot && <span className="badge__dot" aria-hidden="true" />}{children}</span>;
}

const STATUS_LABEL = {
  PENDING: 'Awaiting approval', CONFIRMED: 'Confirmed', 'IN-LAB': 'In lab', RETURNED: 'Returned', CANCELLED: 'Cancelled',
  REJECTED: 'Rejected', WAITING: 'Waiting', PROMOTED: 'Promoted', LEFT: 'Left queue', EXPIRED: 'Expired', NO_SHOW: 'Not collected',
};

export function StatusBadge({ status }) {
  return <Badge tone={STATUS_TONE[status]} dot>{STATUS_LABEL[status] ?? status ?? '—'}</Badge>;
}

export function ClearanceBadge({ clearance }) {
  return <Badge tone={STATUS_TONE[clearance]}>{clearance === 'FYP/Research' ? 'FYP / Research · approval' : 'Open access'}</Badge>;
}

/**
 * Label + control + hint + error, wired with htmlFor / aria-describedby / aria-invalid.
 * Pass the control as the only child (it receives id and aria attributes automatically), or a
 * function (a11yProps) => JSX when the input is nested inside a wrapper.
 */
export function Field({ label, hint, error, required, children, className = '' }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const a11y = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': [hintId, errId].filter(Boolean).join(' ') || undefined,
  };
  // A render function lets compound controls (icon + input, input + toggle) put the id on the real input.
  const control = typeof children === 'function'
    ? children({ ...a11y, required })
    : isValidElement(children)
      ? cloneElement(children, { ...a11y, required: required || children.props.required })
      : children;
  return (
    <div className={`field ${error ? 'field--error' : ''} ${className}`.trim()}>
      <label htmlFor={id} className="field__label">
        {label}{required && <span className="field__req" aria-hidden="true"> *</span>}
      </label>
      {control}
      {hint && !error && <p id={hintId} className="field__hint">{hint}</p>}
      {error && <p id={errId} className="field__error" role="alert">{error}</p>}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }) {
  return <span className="spinner" role="status"><Loader2 size={20} className="spin" aria-hidden="true" /><span className="sr-only">{label}</span></span>;
}

export function LoadingState({ variant = 'cards', count = 6, label = 'Loading…' }) {
  return (
    <div className={`skeleton-${variant}`} aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" aria-hidden="true" />)}
    </div>
  );
}

export function EmptyState({ icon: Icon = SearchX, title, children, action }) {
  return (
    <div className="state state--empty">
      <span className="state__icon"><Icon size={26} strokeWidth={1.75} aria-hidden="true" /></span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = 'Something went wrong' }) {
  return (
    <div className="state state--error" role="alert">
      <span className="state__icon"><AlertTriangle size={28} aria-hidden="true" /></span>
      <h3>{title}</h3>
      <p>{error?.message ?? 'The request failed.'}{error?.status ? ` (HTTP ${error.status})` : ''}</p>
      {onRetry && <Button variant="secondary" icon={RefreshCw} onClick={() => onRetry()}>Try again</Button>}
    </div>
  );
}

export function KpiCard({ icon: Icon, label, value, sub, tone = 'primary' }) {
  return (
    <article className={`kpi kpi--${tone}`}>
      <p className="kpi__label"><span className="kpi__icon"><Icon size={14} strokeWidth={2.25} aria-hidden="true" /></span>{label}</p>
      <p className="kpi__value">{value}</p>
      {sub && <p className="kpi__sub">{sub}</p>}
    </article>
  );
}

export function PageHeader({ eyebrow, title, children, actions }) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {children && <p className="page-header__lede">{children}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  );
}

export function Tabs({ tabs, active, onChange, label }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={active === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={active === t.id ? 0 : -1}
          className={`tab ${active === t.id ? 'tab--active' : ''}`}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            const i = tabs.findIndex((x) => x.id === active);
            if (e.key === 'ArrowRight') onChange(tabs[(i + 1) % tabs.length].id);
            if (e.key === 'ArrowLeft') onChange(tabs[(i - 1 + tabs.length) % tabs.length].id);
          }}
        >
          {t.icon && <t.icon size={16} aria-hidden="true" />}
          <span>{t.label}</span>
          {t.count > 0 && <span className="tab__count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Alert({ tone = 'info', title, children, icon: Icon, action }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      {Icon && <Icon size={20} aria-hidden="true" className="alert__icon" />}
      <div className="alert__body">
        {title && <strong>{title}</strong>}
        {children && <div>{children}</div>}
        {action && <div className="alert__action">{action}</div>}
      </div>
    </div>
  );
}
