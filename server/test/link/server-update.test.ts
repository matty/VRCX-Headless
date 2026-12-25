/** What the "Update server" button makes of a call whose reply the update itself cut off. */
import { expect, it, vi } from 'vitest';

import { LinkRpcError, LOST_REPLY } from '../../../shared/link/rpc.ts';
import { createServerUpdateService } from '../../../shared/link/server-update.ts';

const failing = (err: Error, state: string | null = 'connected') =>
    createServerUpdateService(vi.fn().mockRejectedValue(err), () => state).request();

it('passes the reply on', async () => {
    const service = createServerUpdateService(
        async () => ({ state: 'asked' }),
        () => 'connected'
    );
    expect(await service.request()).toEqual({ state: 'asked' });
});

it('says a reply was lost, as when the server stopped, or came back speaking another protocol', async () => {
    expect(await failing(new LinkRpcError('lost', LOST_REPLY))).toEqual({ state: 'lost' });
    expect(await failing(new LinkRpcError('versionMismatch: …'), 'versionMismatch')).toEqual({ state: 'lost' });
});

it('fails when the server was not asked', async () => {
    await expect(failing(new LinkRpcError('Could not reach the VRCX server'))).rejects.toThrow('Could not reach');
    await expect(failing(new LinkRpcError('Not authenticated with the VRCX server'))).rejects.toThrow(
        'Not authenticated'
    );
});
