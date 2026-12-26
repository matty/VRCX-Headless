/** Which runs keep compiled code between starts (`server/src/compile-cache.ts`). */
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { COMPILE_CACHE_DIR_NAME, enableServerCompileCache } from '../src/compile-cache.ts';
import { resolveAppDataDirectory } from '../src/paths.ts';

const run = (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const enable = vi.fn();
    return { directory: enableServerCompileCache(['node', 'cli.ts', ...args], env, enable), enable };
};

describe('enableServerCompileCache', () => {
    it.each([['serve'], ['pipeline'], ['--log-level=debug', 'serve']])(
        'keeps it in the data directory for %s',
        (...args) => {
            const { directory, enable } = run(args);
            expect(directory).toBe(path.join(resolveAppDataDirectory(), COMPILE_CACHE_DIR_NAME));
            expect(enable).toHaveBeenCalledWith(directory);
        }
    );

    it('leaves the short commands alone', () => {
        expect(run(['info']).enable).not.toHaveBeenCalled();
        expect(run([]).enable).not.toHaveBeenCalled();
    });

    it("leaves the operator's own cache, and a coverage run, alone", () => {
        expect(run(['serve'], { NODE_COMPILE_CACHE: '/elsewhere' }).enable).not.toHaveBeenCalled();
        expect(run(['serve'], { NODE_V8_COVERAGE: '/coverage' }).enable).not.toHaveBeenCalled();
    });
});
