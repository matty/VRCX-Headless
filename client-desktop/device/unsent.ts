/**
 * Fork: `window.deviceOutboxService`, what the "Go back to local mode" panel
 * (`ReturnToLocalMode.vue`) asks before it leaves the server: are there game
 * log events from this desktop the server has not stored yet? They stay in
 * the outbox folder of this server, which local mode does not send.
 */
import { currentDeviceChannel, type DeviceChannel } from './reader.ts';

const POLL_MS = 250;

export type DeviceOutboxService = {
    /**
     * Gives the sender up to `timeoutMs` to deliver what waits. Ends at once
     * when it cannot: another desktop holds the game seat.
     *
     * @returns How many events the server still lacks
     */
    waitUntilSent(timeoutMs?: number): Promise<number>;
};

export function createDeviceOutboxService(
    channel: () => Promise<Pick<DeviceChannel, 'outbox' | 'sender'> | null> | null = currentDeviceChannel,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): DeviceOutboxService {
    return {
        async waitUntilSent(timeoutMs = 10_000) {
            const running = await channel();
            if (!running) {
                return 0;
            }
            const { outbox, sender } = running;
            const deadline = Date.now() + timeoutMs;
            while (outbox.size().events > 0 && !sender.state().waiting && Date.now() < deadline) {
                // oxlint-disable-next-line eslint/no-await-in-loop -- polls until the sender is done
                await sleep(POLL_MS);
            }
            return outbox.size().events;
        }
    };
}
