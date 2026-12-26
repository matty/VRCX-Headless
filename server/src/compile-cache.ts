/**
 * Keeps V8's compiled code, and the JavaScript left once Node has stripped a
 * file's types, between runs of the long-running commands. A start that finds
 * them neither compiles the ~600 modules of the store graph again nor loads
 * Node's type stripper, which holds several megabytes for the process's life.
 *
 * Kept in the data directory rather than Node's default, the system's
 * temporary directory: the cache holds code this process will run, so it
 * belongs where only the server's own user writes, and there it survives a
 * container being recreated. `NODE_COMPILE_CACHE` names another directory and
 * `NODE_DISABLE_COMPILE_CACHE=1` turns it off, as for any Node program.
 */
import { enableCompileCache, flushCompileCache } from 'node:module';
import path from 'node:path';

import { resolveAppDataDirectory } from './paths.ts';

/** The commands that load the store graph; the short ones would only add files to a data directory they merely read. */
const LONG_RUNNING = new Set(['serve', 'pipeline']);

export const COMPILE_CACHE_DIR_NAME = 'compile-cache';

/**
 * Turns the cache on for a long-running command. A directory that cannot be
 * written only means no cache: Node reports it in the result and never throws.
 *
 * @returns The directory asked for, or null when the cache is left alone
 */
export function enableServerCompileCache(
    argv: readonly string[] = process.argv,
    env: NodeJS.ProcessEnv = process.env,
    enable: (directory: string) => unknown = enableCompileCache
): string | null {
    // Coverage of functions loaded from the cache is imprecise.
    const command = argv.slice(2).find((arg) => !arg.startsWith('-'));
    if (env.NODE_COMPILE_CACHE || env.NODE_V8_COVERAGE || !LONG_RUNNING.has(command)) {
        return null;
    }
    const directory = path.join(resolveAppDataDirectory(), COMPILE_CACHE_DIR_NAME);
    enable(directory);
    return directory;
}

/** Writes the cache now. Node writes it on exit, which a server that is killed never reaches. */
export function saveCompileCache(): void {
    flushCompileCache();
}
