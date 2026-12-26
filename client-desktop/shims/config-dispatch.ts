/**
 * The `src/services/config.js` replacement for the Electron build: upstream's
 * `configRepository` in local mode, answering reads from memory
 * (`./local-config.ts`), the server-backed one (`./config.ts`) in headless
 * mode. See `./database-dispatch.ts`.
 */
import { ConfigRepository, transformKey } from '../../vrcx-patched/src/services/config.js';
import serverConfigRepository, { ClientConfigRepository } from './config.ts';
import { localConfigRepository } from './local-config.ts';
import { isLocalDesktopMode } from './mode.ts';

const configRepository = isLocalDesktopMode()
    ? localConfigRepository({ ConfigRepository, transformKey })
    : serverConfigRepository;
// Upstream's module, loaded either way, has put its own instance there.
window.configRepository = configRepository;

export default configRepository;
export { ClientConfigRepository, ConfigRepository, transformKey };
