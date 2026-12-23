import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid, CalendarCheck2, ClipboardList, Building2, LogOut, Menu, X, GraduationCap, Wrench, ShieldCheck,
  Hourglass, CalendarX2, Timer, ClipboardCheck, MapPin, Clock3, ArrowRight, IdCard,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';
import { initials, MAX_SESSION_MINUTES } from '../utils/format.js';
import { NotificationBell } from '../features/notifications/NotificationBell.jsx';
import { ThemeToggle, ThemeSwitcher } from './ThemeControls.jsx';
import logo from '../assets/logo.svg';
import logoDark from '../assets/logo-dark.svg';
import logoIcon from '../assets/logo-icon.svg';

const NAV = {
  student: [
    { to: '/catalogue', label: 'Catalogue', icon: LayoutGrid },
    { to: '/bookings', label: 'My bookings', icon: CalendarCheck2 },
  ],
  instructor: [
    { to: '/lab', label: 'Lab desk', icon: ClipboardList },
    { to: '/catalogue', label: 'Catalogue', icon: LayoutGrid },
  ],
  superadmin: [
    { to: '/admin', label: 'Command centre', icon: Building2 },
    { to: '/catalogue', label: 'Catalogue', icon: LayoutGrid },
  ],
};

const ROLE_META = {
  student: { label: 'Student', icon: GraduationCap },
  instructor: { label: 'Lab In-Charge', icon: Wrench },
  superadmin: { label: 'Super Admin', icon: ShieldCheck },
};

/** Logo pair: CSS shows the one that matches the active theme. */
export function BrandLogo({ width = 150 }) {
  const h = Math.round(width * (60 / 280));
  return (
    <>
      <img className="logo logo--light" src={logo} alt="LabShaib — Campus Lab Reservation Suite" width={width} height={h} />
      <img className="logo logo--dark" src={logoDark} alt="" aria-hidden="true" width={width} height={h} />
    </>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  const role = ROLE_META[user.role];
  const sub = user.role === 'student' ? `CMS ${user.cmsId}` : user.role === 'instructor' ? `${user.lab?.code ?? '—'} · ${user.lab?.name ?? 'Unassigned'}` : user.staffId ?? 'Central Labs';

  const onLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Skip to main content</a>
      <header className="topbar">
        <div className="container">
        <div className="topbar__inner">
          <NavLink to="/" className="brand" aria-label="LabShaib home"><BrandLogo width={136} /></NavLink>
          <span className="brand-divider" aria-hidden="true" />
          <p className="org"><strong>NUST SEECS</strong><span>Laboratory Equipment Office</span></p>

          <button
            type="button"
            className="icon-btn menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="primary-nav"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>

          <nav id="primary-nav" className={`primary-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Primary">
            <ul>
              {NAV[user.role].map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink to={to} className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
                    <Icon size={16} aria-hidden="true" /> {label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="user-chip">
              <span className={`avatar avatar--${user.role}`} aria-hidden="true">{initials(user.name)}</span>
              <span className="user-chip__text">
                <strong>{user.name}</strong>
                <span><role.icon size={12} aria-hidden="true" /> {role.label} · {sub}</span>
              </span>
              <ThemeToggle />
              <button type="button" className="icon-btn" onClick={onLogout} aria-label="Sign out" title="Sign out">
                <LogOut size={18} />
              </button>
            </div>
          </nav>
          <NotificationBell />
        </div>
        </div>
      </header>

      <main id="main" className="container main" tabIndex={-1}>
        {/* Keyed by route so each page eases in once when you navigate. */}
        <div className="page" key={location.pathname}><Outlet /></div>
      </main>

      <SiteFooter role={user.role} links={NAV[user.role]} />
    </div>
  );
}

const RULES = [
  { icon: Hourglass, text: `Up to ${MAX_SESSION_MINUTES / 60} hours per session` },
  { icon: Timer, text: 'Book in 15-minute steps, within lab hours' },
  { icon: CalendarX2, text: 'Overlapping requests are blocked automatically' },
  { icon: Clock3, text: 'Collect within 30 minutes of your start time' },
  { icon: ClipboardCheck, text: 'Late returns pause new bookings' },
];

const CTA = {
  student: { title: 'Need equipment for your next lab?', text: 'See live availability and get your pass in under a minute.', to: '/catalogue', action: 'Browse the catalogue' },
  instructor: { title: 'Requests waiting at your desk?', text: 'Approve, check out and inspect returns from one screen.', to: '/lab', action: 'Open the lab desk' },
  superadmin: { title: 'Every lab, at a glance.', text: 'Utilisation, staffing and the whole fleet in one place.', to: '/admin', action: 'Open the command centre' },
};

const labClock = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', weekday: 'short' }).format(new Date());

/** Live API status (GET /api/health) and the lab's local time, so users always book against PKT. */
function useFooterStatus() {
  const [health, setHealth] = useState('checking');
  const [clock, setClock] = useState(labClock);
  useEffect(() => {
    let alive = true;
    const ping = () => api.get('/health').then(() => alive && setHealth('up')).catch(() => alive && setHealth('down'));
    ping();
    const h = setInterval(ping, 60000);
    const c = setInterval(() => setClock(labClock()), 15000);
    return () => { alive = false; clearInterval(h); clearInterval(c); };
  }, []);
  return { health, clock };
}

function SiteFooter({ role, links }) {
  const { health, clock } = useFooterStatus();
  const statusText = { checking: 'Checking service…', up: 'All services running', down: 'Service unreachable' }[health];
  const cta = CTA[role];
  return (
    <footer className="site-footer">
      <div className="container">
        <section className="footer__cta" aria-labelledby="footer-cta">
          <div>
            <h2 id="footer-cta">{cta.title}</h2>
            <p>{cta.text}</p>
          </div>
          <Link to={cta.to} className="btn footer__cta-btn"><span>{cta.action}</span><ArrowRight size={16} aria-hidden="true" /></Link>
        </section>

        <div className="footer__top">
          <section className="footer__brand" aria-label="About LabShaib">
            <div className="footer__logo">
              <img src={logoIcon} alt="" width="36" height="36" />
              <span className="footer__wordmark">LabShaib</span>
            </div>
            <p>Reserve oscilloscopes, FPGA boards and AI kits across NUST SEECS laboratories, without the clipboard or the double bookings.</p>
            <p className="footer__status" role="status"><span className={`status-dot status-dot--${health}`} aria-hidden="true" />{statusText}</p>
          </section>

          <nav className="footer__col" aria-labelledby="footer-nav">
            <h2 id="footer-nav">Go to</h2>
            <ul>
              {links.map(({ to, label }) => <li key={to}><NavLink to={to}>{label}</NavLink></li>)}
            </ul>
          </nav>

          <section className="footer__col" aria-labelledby="footer-rules">
            <h2 id="footer-rules">Booking rules</h2>
            <ul>
              {RULES.map(({ icon: Icon, text }) => <li key={text}><span className="footer__ico"><Icon size={14} aria-hidden="true" /></span>{text}</li>)}
            </ul>
          </section>

          <section className="footer__col" aria-labelledby="footer-office">
            <h2 id="footer-office">Lab equipment office</h2>
            <ul>
              <li><span className="footer__ico"><MapPin size={14} aria-hidden="true" /></span>SEECS, NUST H-12, Islamabad</li>
              <li><span className="footer__ico"><Clock3 size={14} aria-hidden="true" /></span><span>Lab time <span className="footer__clock">{clock}</span> PKT</span></li>
              <li><span className="footer__ico"><IdCard size={14} aria-hidden="true" /></span>Bring your NUST ID to collect equipment</li>
            </ul>
          </section>
        </div>

        <div className="footer__bottom">
          <p>© 2026 LabShaib · CS344 Web Engineering, Group Project · Muhammad Hammad Butt, Zainab Mobin, Haroon Abid</p>
          <ThemeSwitcher />
        </div>
      </div>
      <p className="footer__giant" aria-hidden="true">LabShaib</p>
    </footer>
  );
}
