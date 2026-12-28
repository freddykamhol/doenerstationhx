const windows = new Map<string, { count: number; expires: number }>();
const MAX_KEYS = 4096;

// Reserve before doing asynchronous work so concurrent requests count too.
export function consumeLimit(key: string, max: number, duration: number): boolean {
  const now = Date.now();
  if (windows.size >= MAX_KEYS) {
    for (const [id, entry] of windows) if (entry.expires <= now) windows.delete(id);
  }
  let entry = windows.get(key);
  if (!entry || entry.expires <= now) {
    if (!entry && windows.size >= MAX_KEYS) return false;
    entry = { count: 0, expires: now + duration };
    windows.set(key, entry);
  }
  if (entry.count >= max) return false;
  entry.count++;
  return true;
}

export function resetLimit(key: string) { windows.delete(key); }
