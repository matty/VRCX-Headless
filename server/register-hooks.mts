/**
 * Entry shim: `node --import ./server/register-hooks.mts <script>`
 *
 * Registers the resolve hook (see ./hooks.mts) and installs the browser globals
 * that `src/**` is compiled against by Vite. Both must happen before any module
 * under `src/` is imported, which is why this is an `--import` preload rather
 * than a normal import inside the app.
 */
import { registerHooks } from 'node:module';

import { resolve } from './hooks.mts';
import { enableServerCompileCache } from './src/compile-cache.ts';
import { installGlobals } from './src/globals.ts';

enableServerCompileCache();
installGlobals();
registerHooks({ resolve });
