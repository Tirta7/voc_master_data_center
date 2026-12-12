/**
 * Singleton Global 1-Second Clock for 200++ / 1,000++ Table Scalability.
 *
 * Instead of spawning N independent `setInterval(..., 1000)` timers (1 per active TableCard),
 * all active cards subscribe to a single shared ticker that auto-starts on first subscriber,
 * auto-pauses when `document.hidden` is true, and auto-stops when 0 subscribers remain.
 */

type ClockListener = (nowMs: number, tickCount: number) => void;

const listeners = new Set<ClockListener>();
let intervalId: ReturnType<typeof setInterval> | null = null;
let globalTickCount = 0;

function startTicker() {
    if (intervalId !== null) return;
    intervalId = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        globalTickCount++;
        const nowMs = Date.now();
        listeners.forEach((listener) => {
            try {
                listener(nowMs, globalTickCount);
            } catch {
                // Isolate individual listener errors
            }
        });
    }, 1000);
}

function stopTicker() {
    if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
    }
}

export function subscribeGlobalClock(listener: ClockListener): () => void {
    listeners.add(listener);
    if (listeners.size === 1) {
        startTicker();
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
            stopTicker();
        }
    };
}
