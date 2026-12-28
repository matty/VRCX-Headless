/** `listenForStop` (`src/startup-stop.ts`): a stop signal ends the start-up step in progress and every later one. */
import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { listenForStop, StartupStopped } from '../src/startup-stop.ts';

describe('listenForStop', () => {
    it('hands on what a step returns while nothing asks for a stop', async () => {
        const stop = listenForStop(new EventEmitter() as any);
        expect(await stop.during(() => 1)).toBe(1);
        await expect(stop.during(() => Promise.reject(new Error('step')))).rejects.toThrow('step');
    });

    it.each(['SIGTERM', 'SIGINT'])('abandons the step in progress at %s, and starts no other', async (signal) => {
        const target = new EventEmitter();
        const stop = listenForStop(target as any);
        const step = stop.during(() => new Promise(() => {}));
        target.emit(signal);
        await expect(step).rejects.toBeInstanceOf(StartupStopped);
        let ran = false;
        await expect(stop.during(() => (ran = true))).rejects.toBeInstanceOf(StartupStopped);
        expect(ran).toBe(false);
        await stop.requested;
    });

    it('stops when the bootstrap asks, as it does on Windows, and at none of its other messages', async () => {
        const target = new EventEmitter();
        const stop = listenForStop(target as any);
        target.emit('message', { type: 'updateFailed' });
        expect(await stop.during(() => 1)).toBe(1);
        target.emit('message', { type: 'stop' });
        await stop.requested;
    });
});
