/**
 * Test-only preload (`--import`, before `server/register-hooks.mts`) that
 * records every module resolution as `{ specifier, parentURL, url }`, one
 * JSON object per line, in the file named by `VRCX_MODULE_RECORD`.
 *
 * The hook registered last runs first, and the alias hook, which
 * `register-hooks.mts` registers after this one, answers without calling the
 * next. So once the server's entry is resolved this one is registered again,
 * ahead of it, and `url` is the answer after aliasing.
 *
 * Each record is written as it is made rather than on exit: on Windows a
 * child is killed, not stopped, and runs no exit handler.
 *
 * Only the main thread records. A worker runs its process's preloads again,
 * and reopening the file there would empty it.
 */
import { closeSync, openSync, writeSync } from 'node:fs';
import { registerHooks, type ResolveHookSync } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isMainThread } from 'node:worker_threads';

const target = process.env.VRCX_MODULE_RECORD;
if (!target) {
    throw new Error('module-recorder: set VRCX_MODULE_RECORD to the file to write');
}
if (isMainThread) {
    record(target);
}

/** A `data:` URL carries a whole module's source; its scheme is all a check needs. */
function shorten(value: string): string {
    return value.startsWith('data:') ? 'data:' : value;
}

function record(file: string) {
    const fd = openSync(file, 'w');
    const seen = new Set<string>();
    const resolve: ResolveHookSync = (specifier, context, nextResolve) => {
        const result = nextResolve(specifier, context);
        const entry = {
            specifier: shorten(specifier),
            parentURL: context.parentURL ? shorten(context.parentURL) : null,
            url: shorten(result.url)
        };
        const line = JSON.stringify(entry);
        if (!seen.has(line)) {
            seen.add(line);
            writeSync(fd, `${line}\n`);
        }
        if (behindAliases && result.url === entryUrl) {
            behindAliases = false;
            hooks.deregister();
            hooks = registerHooks({ resolve });
        }
        return result;
    };
    const entryUrl = pathToFileURL(process.argv[1]).href;
    let behindAliases = true;
    let hooks = registerHooks({ resolve });

    process.once('exit', () => closeSync(fd));
}
