/**
 * The desktop client's own answers on the link (`client-desktop/shims/link-actions.ts`):
 * an ended session, and the resync's desktop form. A protocol mismatch is in
 * `desktop-update-mismatch.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    gameStore: { isGameRunning: false }
}));
vi.mock('../../../vrcx-patched/src/stores/game.js', () => ({ useGameStore: () => mocks.gameStore }));

const { buildDesktopLinkActions, onDesktopSessionEnded } =
    await import('../../../client-desktop/shims/link-actions.ts');

afterEach(() => {
    vi.clearAllMocks();
    delete (window as any).vrcxDesktopAgent;
});

describe('desktop link actions', () => {
    it("answers whether the game runs from upstream's store", async () => {
        const actions = buildDesktopLinkActions({ standIn: {} as any });
        expect(await actions.isGameRunning()).toBe(false);
        mocks.gameStore.isGameRunning = true;
        expect(await actions.isGameRunning()).toBe(true);
    });

    it('returns to the sign-in page for this server when the session ends', async () => {
        const logoutServer = vi.fn(async () => ({ ok: true }));
        (window as any).vrcxDesktopAgent = {
            getServerStatus: async () => ({ url: 'https://vrcx.example' }),
            logoutServer
        };
        await onDesktopSessionEnded();
        expect(logoutServer).toHaveBeenCalledWith('https://vrcx.example');
    });
});
