import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid, CalendarCheck2, ClipboardList, Building2, LogOut, Menu, X, GraduationCap, Wrench, ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { initials } from '../utils/format.js';
import logo from '../assets/logo.svg';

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
        <div className="topbar__inner container">
          <NavLink to="/" className="brand" aria-label="LabShaib home">
            <img src={logo} alt="LabShaib — Campus Lab Reservation Suite" width="168" height="36" />
          </NavLink>
          <span className="brand-divider" aria-hidden="true" />
          <p className="org"><strong>NUST — SEECS</strong><span>Laboratory Equipment Office</span></p>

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
                    <Icon size={18} aria-hidden="true" /> {label}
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
              <button type="button" className="icon-btn" onClick={onLogout} aria-label="Sign out" title="Sign out">
                <LogOut size={18} />
              </button>
            </div>
          </nav>
        </div>
      </header>

      <main id="main" className="container main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <p><strong>LabShaib</strong> · CS344 Web Engineering · Assignment 3 (React · Express · MongoDB)</p>
          <p>Muhammad Hammad Butt · CMS 501399 · SE15B · NUST SEECS</p>
        </div>
      </footer>
    </div>
  );
}
