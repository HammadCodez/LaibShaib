import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogIn, GraduationCap, Wrench, ShieldCheck, Eye, EyeOff, AlertTriangle } from 'lucide-react';
import { useAuth, HOME_BY_ROLE } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Button, Field, Alert } from '../components/ui.jsx';
import { AuthShell } from './AuthShell.jsx';

// Seeded demo personas (see server/src/seed/seed.js). The password is injected at build time
// from VITE_DEMO_PASSWORD (= SEED_DEMO_PASSWORD) and is never hard-coded in source.
const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD ?? '';
const DEMOS = [
  { role: 'Student', who: 'Muhammad Hammad Butt · CMS 501399', email: 'mbutt.se15@seecs.edu.pk', icon: GraduationCap },
  { role: 'Lab In-Charge', who: 'Engr. Asif Bilal · LAB-01 Embedded', email: 'asif.bilal@seecs.edu.pk', icon: Wrench },
  { role: 'Lab In-Charge', who: 'Engr. Zeeshan Tariq · LAB-03 AI & Robotics', email: 'zeeshan.tariq@seecs.edu.pk', icon: Wrench },
  { role: 'Super Admin', who: 'Central Labs Admin · Dean’s office', email: 'labs.dean@seecs.edu.pk', icon: ShieldCheck },
];

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await login(form.email.trim(), form.password);
      toast.success(`Signed in as ${user.name}.`);
      navigate(location.state?.from ?? HOME_BY_ROLE[user.role], { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = (d) => {
    setForm({ email: d.email, password: DEMO_PASSWORD });
    setError(null);
  };

  return (
    <AuthShell title="Sign in" lede="Use your SEECS email to manage reservations.">
      {error && (
        <Alert tone="danger" icon={AlertTriangle} title={error.status === 429 ? 'Too many attempts' : 'Could not sign in'}>
          {error.message}
        </Alert>
      )}
      <form className="stack" onSubmit={submit} noValidate={false}>
        <Field label="Email address" required error={error?.fields?.email}>
          <input
            type="email" className="input" autoComplete="username" value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="you@seecs.edu.pk"
          />
        </Field>
        <Field label="Password" required error={error?.fields?.password}>
          {(a11y) => (
          <div className="input-group">
            <input
              {...a11y}
              type={showPw ? 'text' : 'password'} className="input" autoComplete="current-password" value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            />
            <button type="button" className="icon-btn input-group__btn" onClick={() => setShowPw((s) => !s)} aria-label={showPw ? 'Hide password' : 'Show password'}>
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          )}
        </Field>
        <Button type="submit" icon={LogIn} loading={busy} className="btn--block">Sign in</Button>
      </form>
      <p className="auth__switch">New student? <Link to="/register">Create an account</Link></p>

      <section className="demo-box" aria-labelledby="demo-title">
        <h2 id="demo-title">Demo accounts</h2>
        <p>{DEMO_PASSWORD ? 'Pick a persona to fill in the form.' : 'Pick a persona to fill in the email. The demo password is in the README.'}</p>
        <ul>
          {DEMOS.map((d) => (
            <li key={d.email}>
              <button type="button" className="demo-btn" onClick={() => fillDemo(d)}>
                <d.icon size={18} aria-hidden="true" />
                <span><strong>{d.role}</strong><small>{d.who}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </AuthShell>
  );
}
