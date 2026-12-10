const SESSION_ID_KEY = "nexuslib_analytics_tab_session_id";

let fallbackSessionId: string | null = null;
const recentBookViewTimestamps = new Map<string, number>();

export function getTabSessionKey(): string {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      let existing = window.sessionStorage.getItem(SESSION_ID_KEY);
      if (!existing || existing.length < 8) {
        const rand =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `nx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem(SESSION_ID_KEY, rand);
        existing = rand;
      }
      return existing;
    }
  } catch {
    // Fallback below when sessionStorage is unavailable (e.g., Node tests)
  }
  if (!fallbackSessionId) {
    fallbackSessionId = `nx-mem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return fallbackSessionId;
}

export function shouldRecordBookView(bookId: string, nowMs = Date.now()): boolean {
  const cleanId = bookId.trim();
  if (!cleanId) return false;
  const last = recentBookViewTimestamps.get(cleanId);
  if (last !== undefined && nowMs - last < 5000) {
    return false;
  }
  recentBookViewTimestamps.set(cleanId, nowMs);
  return true;
}

export function clearTrackedViewsForTests(): void {
  recentBookViewTimestamps.clear();
}
