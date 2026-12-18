import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, AlertTriangle, Check, Circle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Button, Field, Alert } from '../components/ui.jsx';
import { DEPARTMENTS } from '../utils/format.js';
import { AuthShell } from './AuthShell.jsx';

const RULES = [
  { test: (p) => p.length >= 8, label: '8+ characters' },
  { test: (p) => /[A-Z]/.test(p), label: 'Uppercase letter' },
  { test: (p) => /[a-z]/.test(p), label: 'Lowercase letter' },
  { test: (p) => /\d/.test(p), label: 'A digit' },
];

export default function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', cmsId: '', department: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = error?.fields ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await register(form);
      toast.success(`Welcome, ${user.name.split(' ')[0]}! Your student account is ready.`);
      navigate('/catalogue', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create a student account" lede="Lab in-charge accounts are created by the Central Labs office.">
      {error && !Object.keys(fe).length && <Alert tone="danger" icon={AlertTriangle} title="Registration failed">{error.message}</Alert>}
      <form className="stack" onSubmit={submit}>
        <Field label="Full name" required error={fe.name}>
          <input className="input" autoComplete="name" value={form.name} onChange={set('name')} minLength={3} maxLength={80} />
        </Field>
        <div className="form-row">
          <Field label="NUST CMS ID" required error={fe.cmsId} hint="Exactly 6 digits">
            <input className="input mono" inputMode="numeric" pattern="^[0-9]{6}$" maxLength={6} value={form.cmsId} onChange={set('cmsId')} placeholder="501399" />
          </Field>
          <Field label="Department" required error={fe.department}>
            <select className="input" value={form.department} onChange={set('department')}>
              <option value="">Select…</option>
              {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </Field>
        </div>
        <Field label="SEECS email" required error={fe.email}>
          <input type="email" className="input" autoComplete="email" value={form.email} onChange={set('email')} placeholder="name.dept@seecs.edu.pk" />
        </Field>
        <Field label="Password" required error={fe.password}>
          <input type="password" className="input" autoComplete="new-password" value={form.password} onChange={set('password')} minLength={8} maxLength={72} />
        </Field>
        <ul className="pw-rules" aria-label="Password requirements">
          {RULES.map((r) => {
            const ok = r.test(form.password);
            return <li key={r.label} className={ok ? 'is-ok' : ''}>{ok ? <Check size={14} aria-hidden="true" /> : <Circle size={8} aria-hidden="true" />} {r.label}<span className="sr-only">{ok ? ' (met)' : ' (not met)'}</span></li>;
          })}
        </ul>
        <Button type="submit" icon={UserPlus} loading={busy} className="btn--block">Create account</Button>
      </form>
      <p className="auth__switch">Already registered? <Link to="/login">Sign in</Link></p>
    </AuthShell>
  );
}
