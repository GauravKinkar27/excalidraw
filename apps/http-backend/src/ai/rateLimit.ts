/**
 * Tiny in-memory limiter for the AI endpoint: each model call costs money, so
 * a user gets a few per window, and only one at a time. (In-memory means it
 * resets on restart and is per server process, which is fine for one server.)
 */
const WINDOW_MS = Number(process.env.AI_RATE_WINDOW_MS || 10 * 60_000);
const MAX_REQUESTS = Number(process.env.AI_RATE_MAX || 8);

const history = new Map<string, number[]>();
const inFlight = new Set<string>();

export type LimitResult = { ok: true; done: () => void } | { ok: false; message: string; retryAfterSec: number };

export function acquire(userId: string, now = Date.now()): LimitResult {
    if (inFlight.has(userId)) {
        return { ok: false, message: "Your previous diagram is still being generated.", retryAfterSec: 5 };
    }

    const recent = (history.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_REQUESTS) {
        const retryAfterSec = Math.max(1, Math.ceil((recent[0]! + WINDOW_MS - now) / 1000));
        const minutes = Math.ceil(retryAfterSec / 60);
        return {
            ok: false,
            message: `You've reached the limit of ${MAX_REQUESTS} AI diagrams per ${Math.round(WINDOW_MS / 60_000)} minutes. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`,
            retryAfterSec,
        };
    }

    recent.push(now);
    history.set(userId, recent);
    inFlight.add(userId);
    return { ok: true, done: () => void inFlight.delete(userId) };
}

/** For tests. */
export function resetRateLimits() {
    history.clear();
    inFlight.clear();
}
