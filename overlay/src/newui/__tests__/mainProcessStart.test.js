import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

const root = path.resolve(import.meta.dirname, '../../..');
const nodeRequire = createRequire(import.meta.url);

/** Stands for anything outside main.js: every property and call gives another one, and a promise never settles. */
function stub() {
    return new Proxy(function () {}, {
        get: (_target, key) => {
            if (key === Symbol.toPrimitive) {
                return () => 'stub';
            }
            // Electron's app.getPath() and app.getAppPath(), and the .NET side's paths
            return /^get\w*Path$/.test(String(key)) ? () => '/nowhere' : stub();
        },
        apply: () => stub(),
        construct: () => stub()
    });
}

/** Runs the main process's script as Electron does at start, up to the app being ready. */
function start(source) {
    const requireStub = (name) => (['path', 'fs', 'os'].includes(name) ? nodeRequire(`node:${name}`) : stub());
    const processStub = {
        ...process,
        argv: ['vrcx'],
        env: { HOME: '/nowhere', PATH: '' },
        resourcesPath: '/nowhere',
        platform: 'linux',
        on() {},
        exit() {}
    };
    const quiet = { ...console, log() {}, error() {}, warn() {} };
    // oxlint-disable-next-line typescript/no-implied-eval -- main.js is a CommonJS script, run here with stand-ins
    new Function('require', 'process', 'console', 'module', '__dirname', source)(
        requireStub,
        processStub,
        quiet,
        { exports: {} },
        path.join(root, 'src-electron')
    );
}

// Why: a hook in main.js once used a constant declared further down, so the desktop app died at every start and
// could not update itself either, while every other test passed.
describe("the desktop app's main process", () => {
    test('starts', () => {
        start(readFileSync(path.join(root, 'src-electron/main.js'), 'utf8'));
    });

    test('is what this runs: a constant used too early fails it', () => {
        expect(() => start('use(LATER); function use() {} const LATER = 1;')).toThrow(ReferenceError);
    });
});
