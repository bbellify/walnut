// In-memory cache for computed dashboard sections. Concurrent callers share a
// single in-flight computation, so a page load can't fan out into duplicate
// RPC work. Entries expire after CACHE_TTL_MS so drifting values (mempool,
// fees, block ages) stay fresh, and are cleared outright on every new block.
const CACHE_TTL_MS = 30000;

type Entry = { value: Promise<unknown>; expires: number };
const entries = new Map<string, Entry>();

// `fresh` skips any cached value (e.g. a manual section refresh) and replaces
// it with the new result.
export function cached<T>(
  key: string,
  load: () => Promise<T>,
  fresh = false
): Promise<T> {
  const hit = entries.get(key);
  if (!fresh && hit && hit.expires > Date.now()) return hit.value as Promise<T>;

  const entry = { value: load(), expires: Date.now() + CACHE_TTL_MS };
  entries.set(key, entry);
  // Never cache failures: drop the entry so the next request retries.
  entry.value.catch(() => {
    if (entries.get(key) === entry) entries.delete(key);
  });
  return entry.value as Promise<T>;
}

export function clearCache() {
  entries.clear();
}
