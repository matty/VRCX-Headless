import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const stored = vi.hoisted(() => ({}));
vi.mock('../../services/config', () => ({
    default: { getString: vi.fn(async (key, fallback = null) => stored[key] ?? fallback) }
}));
vi.mock('../../api', () => ({ instanceRequest: { getInstanceShortName: async () => ({ json: {} }) } }));
vi.mock('../../shared/utils', () => ({ parseLocation: () => ({}) }));
vi.mock('../../coordinators/worldCoordinator', () => ({}));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

import { useLaunchStore } from '../launch';

describe('launchGame', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        globalThis.AppApi = { StartGame: vi.fn().mockResolvedValue(true) };
    });

    it.each([
        ['the text null, which an older version stored for none', 'null', ''],
        ['no arguments', undefined, ''],
        ['arguments', '--fps=90', ' --fps=90']
    ])('with %s stored, passes what the user set', async (_name, value, expected) => {
        stored.launchArguments = value;
        await useLaunchStore().launchGame('wrld_1:1', '', false);
        const args = AppApi.StartGame.mock.calls[0][0];
        expect(args).toMatch(/^vrchat:\/\//);
        expect(args.slice(args.indexOf(' ') === -1 ? args.length : args.indexOf(' '))).toBe(expected);
    });
});
