// In-memory cache for computed dashboard sections (stale-while-revalidate).
// - Fresh (younger than CACHE_TTL_MS): returned as is.
// - Stale: the last good value is returned immediately and one background
//   refresh starts; its result is announced via onBackgroundRefresh so it can
//   be pushed to open dashboards.
// - Missing (just after startup) or `fresh` requested: wait for a real load.
// Concurrent loads for a key are shared, a failed load never replaces a good
// value, and a load never overwrites the result of one that started after it.
const CACHE_TTL_MS = 30000;

type Value = { data: unknown; startedAt: number; storedAt: number };
const values = new Map<string, Value>();
const inflight = new Map<string, Promise<unknown>>();
let loadCounter = 0;
let announce: (key: string, data: unknown) => void = () => {};

export function onBackgroundRefresh(fn: (key: string, data: unknown) => void) {
  announce = fn;
}

export function cached<T>(
  key: string,
  load: () => Promise<T>,
  fresh = false
): Promise<T> {
  if (fresh) return refresh(key, load);

  const hit = values.get(key);
  if (!hit) return (inflight.get(key) as Promise<T>) ?? refresh(key, load);

  if (Date.now() - hit.storedAt >= CACHE_TTL_MS && !inflight.has(key)) {
    refresh(key, load).then(
      (data) => {
        if (values.get(key)?.data === data) announce(key, data);
      },
      () => {} // keep serving the last good value; a later request retries
    );
  }
  return Promise.resolve(hit.data as T);
}

function refresh<T>(key: string, load: () => Promise<T>): Promise<T> {
  const startedAt = ++loadCounter;
  const promise = load().then((data) => {
    const current = values.get(key);
    if (!current || current.startedAt < startedAt) {
      values.set(key, { data, startedAt, storedAt: Date.now() });
    }
    return data;
  });
  inflight.set(key, promise);
  const done = () => {
    if (inflight.get(key) === promise) inflight.delete(key);
  };
  promise.then(done, done);
  return promise;
}
