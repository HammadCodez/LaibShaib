import { Sun, Moon, Monitor } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';

/** One-tap light/dark switch for the top bar and the sign-in page. */
export function ThemeToggle({ className = '' }) {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={`icon-btn theme-toggle ${className}`.trim()} onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      <Sun size={18} className="theme-toggle__sun" aria-hidden="true" />
      <Moon size={18} className="theme-toggle__moon" aria-hidden="true" />
    </button>
  );
}

const OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

/** Three-way appearance picker (footer). A radio group, so arrow keys work natively. */
export function ThemeSwitcher() {
  const { pref, setPref } = useTheme();
  return (
    <fieldset className="theme-switch">
      <legend className="sr-only">Appearance</legend>
      {OPTIONS.map(({ id, label, icon: Icon }) => (
        <label key={id} className={`theme-switch__opt ${pref === id ? 'is-on' : ''}`} title={`${label} theme`}>
          <input type="radio" name="theme" value={id} checked={pref === id} onChange={() => setPref(id)} />
          <Icon size={14} aria-hidden="true" />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
