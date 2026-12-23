import { Check, Ticket, Hourglass, CalendarX2, BadgeCheck, MapPin } from 'lucide-react';
import logoIcon from '../assets/logo-icon.svg';
import { ThemeToggle } from '../components/ThemeControls.jsx';

const FACTS = [
  { icon: CalendarX2, text: 'Live clash checks' },
  { icon: Hourglass, text: '4-hour fair-use limit' },
  { icon: BadgeCheck, text: 'Approvals and waitlists' },
];

/** Illustration of the product itself: one equipment card mid-booking, and the pass it produces. Decorative. */
function ProductPreview() {
  const ticks = ['09', '11', '13', '15', '17'];
  return (
    <div className="preview" aria-hidden="true">
      <div className="preview__card">
        <div className="preview__row">
          <span className="preview__cat">Oscilloscopes</span>
          <span className="preview__badge"><span className="preview__dot" />Available</span>
        </div>
        <p className="preview__title">Rigol DS1054Z 4-Ch Digital Storage Oscilloscope</p>
        <p className="preview__where"><MapPin size={12} /> Circuits &amp; Telecom Lab · B-102</p>
        <div className="preview__track">
          <span className="preview__taken" style={{ left: '6%', width: '22%' }} />
          <span className="preview__sel" style={{ left: '31%', width: '25%' }} />
          <span className="preview__taken" style={{ left: '72%', width: '14%' }} />
        </div>
        <div className="preview__ticks">{ticks.map((t) => <span key={t}>{t}</span>)}</div>
        <div className="preview__foot">
          <span><strong>11:00–13:00</strong> · 2 h</span>
          <span className="preview__ok"><Check size={13} strokeWidth={3} /> Slot available</span>
        </div>
      </div>
      <div className="preview__pass">
        <span className="preview__pass-ico"><Ticket size={16} /></span>
        <span><strong>PASS-2026-501399-01</strong><small>Confirmed · show at the desk</small></span>
      </div>
    </div>
  );
}

/** Split-screen frame shared by the sign-in and registration pages. */
export function AuthShell({ title, lede, children }) {
  return (
    <div className="auth">
      <aside className="auth__brand" aria-label="About LabShaib">
        <div className="auth__brand-inner">
          <div className="auth__logo">
            <img src={logoIcon} alt="" width="40" height="40" />
            <div>
              <p className="auth__wordmark">LabShaib</p>
              <p className="auth__tagline">Campus lab reservations · NUST SEECS</p>
            </div>
          </div>
          <div className="auth__pitch">
            <h2 className="auth__headline">Lab equipment, booked in seconds.</h2>
            <p className="auth__sub">Pick a time, see clashes before you commit, and walk in with a pass.</p>
          </div>
          <ProductPreview />
          <ul className="auth__facts">
            {FACTS.map(({ icon: Icon, text }) => <li key={text}><Icon size={14} aria-hidden="true" />{text}</li>)}
          </ul>
          <p className="auth__foot">CS344 Web Engineering · Assignment 3 · Muhammad Hammad Butt (501399)</p>
        </div>
      </aside>
      <main className="auth__main" id="main">
        <ThemeToggle className="auth__theme" />
        <div className="auth__card">
          <h1>{title}</h1>
          {lede && <p className="auth__lede">{lede}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}
