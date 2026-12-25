/**
 * `window.apiKeysService` (fork addition), installed by `install-globals.ts`:
 * the server's `apikeys` RPC target for the "Manage API keys" dialog
 * (`src/components/HeadlessApiKeysDialog.vue`), which forwards the framed
 * page's calls here. A failed call rejects.
 */
import { rpcCall } from './agent-rpc.ts';

export const apiKeysService = {
    list: () => rpcCall('apikeys', 'list'),
    create: (input: { name: string; scopes: string[] }) => rpcCall('apikeys', 'create', [input]),
    revoke: (id: string) => rpcCall('apikeys', 'revoke', [id])
};
