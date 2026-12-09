import { useCallback, useEffect, useRef, useState } from 'react';
import { cachedFetch } from './cache';
import { friendlyError } from './errors';

export interface Query<T> { data: T | undefined; error: string | null; loading: boolean; offline: boolean; at: number | null; reload: () => void }

export function useQuery<T>(key: string | null, fetcher: () => Promise<T>): Query<T> {
  const [state, setState] = useState<{ data?: T; error: string | null; loading: boolean; offline: boolean; at: number | null }>({ error: null, loading: true, offline: false, at: null });
  const [n, setN] = useState(0);
  const f = useRef(fetcher);
  f.current = fetcher;
  useEffect(() => {
    if (!key) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    cachedFetch(key, () => f.current())
      .then((r) => alive && setState({ data: r.data, error: null, loading: false, offline: r.offline, at: r.at }))
      .catch((e) => alive && setState((s) => ({ ...s, error: friendlyError(e), loading: false })));
    return () => { alive = false; };
  }, [key, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { ...state, data: state.data, reload };
}
