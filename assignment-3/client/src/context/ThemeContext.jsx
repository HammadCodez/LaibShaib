import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Light / dark / system theme. The choice is stored per browser; "system" follows the OS setting live.
 * The resolved theme is written to <html data-theme>, which switches every semantic token in tokens.css.
 */
const KEY = 'labshaib-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function readThemePref() {
  try { return ['light', 'dark', 'system'].includes(localStorage.getItem(KEY)) ? localStorage.getItem(KEY) : 'system'; } catch { return 'system'; }
}
const resolve = (pref) => (pref === 'system' ? (media().matches ? 'dark' : 'light') : pref);

/** Called before React renders so the first paint already uses the right theme (no flash). */
export function applyTheme(pref = readThemePref()) {
  const theme = resolve(pref);
  document.documentElement.dataset.theme = theme;
  return theme;
}

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [pref, setPrefState] = useState(readThemePref);
  const [theme, setTheme] = useState(() => resolve(readThemePref()));

  useEffect(() => {
    const swap = () => setTheme(applyTheme(pref));
    // Soft cross-fade between themes where the View Transitions API exists (skipped for reduced motion).
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !calm && document.documentElement.dataset.theme !== resolve(pref)) document.startViewTransition(swap);
    else swap();
    try { localStorage.setItem(KEY, pref); } catch { /* storage may be disabled */ }
    if (pref !== 'system') return undefined;
    const m = media();
    m.addEventListener('change', swap);
    return () => m.removeEventListener('change', swap);
  }, [pref]);

  const setPref = useCallback((p) => setPrefState(p), []);
  const toggle = useCallback(() => setPrefState(theme === 'dark' ? 'light' : 'dark'), [theme]);
  const value = useMemo(() => ({ pref, theme, setPref, toggle }), [pref, theme, setPref, toggle]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
