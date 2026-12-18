import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads data from the API and exposes the four UI states every view handles:
 * loading (first load), error (with retry), empty (caller decides from data) and success.
 * Stale responses are ignored when inputs change quickly (e.g. typing in search).
 */
export function useResource(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true, refreshing: false });
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);

  const run = useCallback(async ({ quiet = false } = {}) => {
    const id = ++seq.current;
    const controller = new AbortController();
    setState((s) => ({ ...s, error: null, loading: !quiet && s.data === null, refreshing: quiet || s.data !== null }));
    try {
      const data = await load(controller.signal);
      if (id === seq.current) setState({ data, error: null, loading: false, refreshing: false });
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (id === seq.current) setState((s) => ({ ...s, error, loading: false, refreshing: false }));
    }
    return () => controller.abort();
  }, [load]);

  useEffect(() => { run(); }, [run]);

  return { ...state, reload: run, setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })) };
}

/** Debounces a fast-changing value (search box, time inputs). */
export function useDebounced(value, delay = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}
