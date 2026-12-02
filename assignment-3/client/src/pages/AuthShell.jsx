import { ShieldCheck, CalendarClock, Hourglass, BadgeCheck } from 'lucide-react';
import logoIcon from '../assets/logo-icon.svg';

const POINTS = [
  { icon: CalendarClock, title: 'Conflict-free scheduling', text: 'Overlaps are blocked on the server, and you are offered the next free window.' },
  { icon: Hourglass, title: '4-hour fair-use quota', text: 'Single sessions are capped so equipment keeps moving between students.' },
  { icon: BadgeCheck, title: 'Approvals & waitlists', text: 'FYP/Research kits need the lab engineer’s approval; full slots can be waitlisted.' },
  { icon: ShieldCheck, title: 'Role-aware access', text: 'Students, lab in-charges and the dean’s office each see exactly their scope.' },
];

/** Split-screen frame shared by the sign-in and registration pages. */
export function AuthShell({ title, lede, children }) {
  return (
    <div className="auth">
      <aside className="auth__brand" aria-label="About LabShaib">
        <div className="auth__brand-inner">
          <div className="auth__logo">
            <img src={logoIcon} alt="" width="48" height="48" />
            <div>
              <p className="auth__wordmark">Lab<span>Shaib</span></p>
              <p className="auth__tagline">NUST SEECS · Campus Lab Reservation Suite</p>
            </div>
          </div>
          <h2 className="auth__headline">Reserve lab equipment without the clipboard, the queue or the double bookings.</h2>
          <ul className="auth__points">
            {POINTS.map(({ icon: Icon, title: t, text }) => (
              <li key={t}>
                <span className="auth__point-icon"><Icon size={20} aria-hidden="true" /></span>
                <span><strong>{t}</strong>{text}</span>
              </li>
            ))}
          </ul>
          <p className="auth__foot">CS344 Web Engineering · Assignment 3 · Muhammad Hammad Butt (501399)</p>
        </div>
      </aside>
      <main className="auth__main" id="main">
        <div className="auth__card">
          <h1>{title}</h1>
          {lede && <p className="auth__lede">{lede}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}
