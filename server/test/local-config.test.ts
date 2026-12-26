/**
 * The desktop client's settings in local mode
 * (`client-desktop/shims/local-config.ts`): upstream's repository, reading
 * the table once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sqlite = vi.hoisted(() => ({ rows: new Map<string, string>(), execute: vi.fn(), executeNonQuery: vi.fn() }));
vi.mock('../../vrcx-patched/src/services/sqlite.js', () => ({ default: sqlite }));

import { localConfigRepository } from '../../client-desktop/shims/local-config.ts';
import { ConfigRepository, transformKey } from '../../vrcx-patched/src/services/config.js';

let config: InstanceType<typeof ConfigRepository>;

beforeEach(() => {
    sqlite.rows = new Map([
        ['config:vrcx_a', 'x'],
        ['config:vrcx_on', 'true']
    ]);
    sqlite.execute.mockReset().mockImplementation(async (callback) => {
        const rows = [...sqlite.rows];
        await Promise.resolve();
        rows.forEach((row) => callback(row));
    });
    sqlite.executeNonQuery.mockReset().mockImplementation(async (sql, args) => {
        await Promise.resolve();
        if (sql.startsWith('DELETE')) {
            sqlite.rows.delete(args['@key']);
        } else {
            sqlite.rows.set(args['@key'], args['@value']);
        }
    });
    config = localConfigRepository({ ConfigRepository, transformKey });
});

describe('local settings', () => {
    it('reads the table once for any number of settings', async () => {
        expect(
            await Promise.all([config.getString('VRCX_A'), config.getBool('VRCX_on'), config.getInt('VRCX_none', 7)])
        ).toEqual(['x', true, 7]);
        expect(await config.getString('VRCX_none', 'd')).toBe('d');
        expect(sqlite.execute).toHaveBeenCalledOnce();
    });

    it('reads back a write that is not stored yet, and stores it', async () => {
        const write = config.setString('VRCX_a', 'y');
        expect(await config.getString('VRCX_a')).toBe('y');
        await write;
        expect(await config.getString('VRCX_a')).toBe('y');
        expect(sqlite.rows.get('config:vrcx_a')).toBe('y');
        await config.remove('VRCX_a');
        expect(await config.getString('VRCX_a', 'gone')).toBe('gone');
        expect(sqlite.execute).toHaveBeenCalledOnce();
    });

    it('keeps the last of two writes', async () => {
        await config.getString('VRCX_a');
        await Promise.all([config.setString('VRCX_a', '1'), config.setString('VRCX_a', '2')]);
        expect(await config.getString('VRCX_a')).toBe('2');
    });

    it('goes back to what is stored when a write fails', async () => {
        await config.getString('VRCX_a');
        sqlite.executeNonQuery.mockRejectedValueOnce(new Error('disk full'));
        await expect(config.setString('VRCX_a', 'lost')).rejects.toThrow('disk full');
        expect(await config.getString('VRCX_a')).toBe('x');
    });

    it('tries again after a read that failed', async () => {
        sqlite.execute.mockRejectedValueOnce(new Error('locked'));
        await expect(config.getString('VRCX_a')).rejects.toThrow('locked');
        expect(await config.getString('VRCX_a')).toBe('x');
    });
});
