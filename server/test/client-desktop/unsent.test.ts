/**
 * What the "Go back to local mode" panel is told about game-log events the server lacks
 * (client-desktop/device/unsent.ts).
 */
import { describe, expect, it, vi } from 'vitest';

import { createDeviceOutboxService } from '../../../client-desktop/device/unsent.ts';

function channel(sizes: number[], waiting = false, unstored = 0): any {
    let events = sizes[0];
    return {
        next: async () => void (events = sizes.shift() ?? events),
        outbox: { size: () => ({ events, bytes: 0, skipped: 0 }) },
        reader: { unstoredEvents: () => unstored },
        sender: { state: () => ({ waiting }) }
    };
}

describe('waitUntilSent', () => {
    it('waits for the sender to finish', async () => {
        const running = channel([5, 2, 0]);
        expect(await createDeviceOutboxService(async () => running, running.next).waitUntilSent()).toBe(0);
    });

    it('answers what is left when the time is up', async () => {
        vi.useFakeTimers();
        try {
            const running = channel([4]);
            const left = createDeviceOutboxService(async () => running).waitUntilSent(1000);
            await vi.advanceTimersByTimeAsync(1500);
            expect(await left).toBe(4);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not wait while another desktop holds the game seat', async () => {
        const sleep = vi.fn(async () => {});
        const running = channel([4], true);
        expect(await createDeviceOutboxService(async () => running, sleep).waitUntilSent()).toBe(4);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('counts what the reader could not write to the outbox', async () => {
        const running = channel([0], true, 3);
        expect(await createDeviceOutboxService(async () => running).waitUntilSent()).toBe(3);
    });

    it('has nothing to report without a device channel', async () => {
        expect(await createDeviceOutboxService(() => null).waitUntilSent()).toBe(0);
        expect(await createDeviceOutboxService(async () => null).waitUntilSent()).toBe(0);
    });
});
