/**
 * Test-only preload for `serve` (`--import`): the line `advance <ms>` on stdin moves the server's clock on by that
 * much, as if the time had passed, then writes `clock-control advanced-ms=<ms>`. Each interval that would have run in
 * that time runs once, as an overdue one does. Used through `passTime` (`launcher.ts`).
 */
import { createInterface } from 'node:readline';
import { isMainThread } from 'node:worker_threads';

import { advanceClock } from './clock.ts';

// Worker threads load the process's preloads too, but have no stdin of their own to read.
if (isMainThread) {
    // Before the server loads: some modules keep a reference to `Date.now`.
    advanceClock(0);
    const intervals = new Map<unknown, { delay: number; run: () => void }>();
    const { setInterval: nativeSet, clearInterval: nativeClear } = globalThis;

    globalThis.setInterval = ((callback: (...args: unknown[]) => void, delay = 0, ...args: unknown[]) => {
        const timer = nativeSet(callback, delay, ...args);
        intervals.set(timer, { delay, run: () => callback(...args) });
        return timer;
    }) as typeof setInterval;
    globalThis.clearInterval = ((timer: any) => {
        intervals.delete(timer);
        nativeClear(timer);
    }) as typeof clearInterval;

    const lines = createInterface({ input: process.stdin });
    lines.on('line', (line) => {
        const ms = Number(/^advance (\d+)$/.exec(line.trim())?.[1]);
        if (!ms) {
            return;
        }
        advanceClock(ms);
        // Chosen before any runs: one may start another interval, which is not due.
        const due = [...intervals.values()].filter(({ delay }) => delay <= ms);
        for (const { run } of due) {
            run();
        }
        process.stderr.write(`clock-control advanced-ms=${ms}\n`);
    });
    // Stdin must not keep a stopping server alive.
    (process.stdin as any).unref?.();
}
