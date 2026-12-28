/**
 * Ctrl-C and SIGTERM for `serve`, heard from the moment the
 * command starts. Starting up can take minutes (an older server's lock, a
 * large backup or migration, VRChat not answering), and as a container's PID 1
 * a process with no handler ignores the signal, so `docker stop` would wait
 * out its grace period, kill the server with writes still queued.
 */
import type { FromBootstrap } from './bootstrap/messages.ts';

/** Start-up was told to stop: not a failure, the command cleans up and exits 0. */
export class StartupStopped extends Error {
    override name = 'StartupStopped';

    constructor() {
        super('Told to stop before start-up was done');
    }
}

export type StopSignal = {
    /** Resolves at the first signal. */
    requested: Promise<void>;
    /**
     * Runs one step of start-up, abandoned as soon as the process is told to
     * stop. Only for a step that is safe to leave half done: one that only
     * reads or waits, or whose writes closing the database cuts off cleanly.
     *
     * @throws {StartupStopped}
     */
    during: <T>(step: () => T | Promise<T>) => Promise<T>;
};

export function listenForStop(target: Pick<NodeJS.Process, 'on'> = process): StopSignal {
    let stopped = false;
    const requested = new Promise<void>((resolve) => {
        const stop = () => {
            stopped = true;
            resolve();
        };
        target.on('SIGINT', stop);
        target.on('SIGTERM', stop);
        // The bootstrap's way of asking on Windows (`bootstrap/main.ts`).
        target.on('message', (message: FromBootstrap) => message?.type === 'stop' && stop());
    });
    const refused = requested.then(() => {
        throw new StartupStopped();
    });
    // Rejects at every ordinary stop too, when no step is waiting on it.
    refused.catch(() => {});
    return {
        requested,
        async during(step) {
            if (stopped) {
                throw new StartupStopped();
            }
            return Promise.race([step(), refused]);
        }
    };
}
