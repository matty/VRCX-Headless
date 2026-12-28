/**
 * The server versions on the data volume, `<VRCX_DATA_DIR>/server-versions/`: one folder per version, laid out as the
 * image's `/app`, and `state.json`, which says which one runs.
 */
import {
    closeSync,
    existsSync,
    fsyncSync,
    mkdirSync,
    openSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { acquireLock } from '../db/lock.ts';
import { resolveAppDataDirectory } from '../paths.ts';
import type { FailedUpdate } from './messages.ts';

/** The server that came with the image. */
export const IMAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export type State = {
    /** The downloaded version that runs, unless the image's is newer. */
    current?: string;
    /** A version being tried: until it reports that it started, the copy of the database can be put back. */
    trial?: { version: string; databasePath: string; starts: number; undo?: true };
    /** The last update that did not work. */
    failed?: FailedUpdate;
};

export const versionsRoot = () => path.join(resolveAppDataDirectory(), 'server-versions');
export const versionRoot = (version: string) => path.join(versionsRoot(), version);
const statePath = () => path.join(versionsRoot(), 'state.json');

const VERSION = /^\d{8}\.\d{1,6}\.\d{1,6}$/;
export const isVersion = (value: unknown): value is string => typeof value === 'string' && VERSION.test(value);

/** Positive when `a` is newer. Also orders Node versions. */
export function compareVersions(a: string, b: string): number {
    const [left, right] = [a, b].map((version) => version.split('.').map(Number));
    for (let i = 0; i < 3; i++) {
        if (left[i] !== right[i]) {
            return left[i] - right[i];
        }
    }
    return 0;
}

/** The version of the server in `root`, as `buildServerVersion()` gives it. */
export function versionOf(root: string): string {
    const read = (...file: string[]) => readFileSync(path.join(root, ...file), 'utf8').trim();
    return `${read('vrcx-patched', 'Version').replaceAll('.', '')}.${read('server', 'VERSION')}`;
}

/** The Node the server in `root` needs when it is newer than this one, else null. */
export function neededNode(root: string): string | null {
    const { engines } = JSON.parse(readFileSync(path.join(root, 'server', 'package.json'), 'utf8'));
    const needed = /^>=(\d+\.\d+\.\d+)$/.exec(engines?.node ?? '')?.[1];
    return needed && compareVersions(needed, process.versions.node) > 0 ? needed : null;
}

/** An unreadable state is an empty one: the image's server runs, as on a new volume. */
export function readState(): State {
    try {
        const { current, trial, failed } = JSON.parse(readFileSync(statePath(), 'utf8'));
        return {
            ...(isVersion(current) && { current }),
            ...(isVersion(trial?.version) && typeof trial.databasePath === 'string' && { trial }),
            ...(isVersion(failed?.version) && { failed })
        };
    } catch {
        return {};
    }
}

/** Puts renames and deletions in `directory` on disk, so that a power cut cannot undo them after a later step. */
export function flushDirectory(directory: string): void {
    if (process.platform === 'win32') {
        // Windows has no such call for a folder, and refuses it.
        return;
    }
    const fd = openSync(directory, 'r');
    try {
        fsyncSync(fd);
    } finally {
        closeSync(fd);
    }
}

/**
 * Keeps a second container, or a `serve` run beside the first, from taking this one's trial for its own and undoing it
 * under a running server. Held until the process ends, however it ends.
 *
 * @throws If another process holds it
 */
export function lockVersions(): void {
    mkdirSync(versionsRoot(), { recursive: true });
    acquireLock(path.join(versionsRoot(), 'bootstrap'));
}

export function writeState(state: State): void {
    mkdirSync(versionsRoot(), { recursive: true });
    const temporary = `${statePath()}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(state, null, 4)}\n`, { flush: true });
    renameSync(temporary, statePath());
    flushDirectory(versionsRoot());
}

/**
 * The server to run when no version is on trial: the newer of the image's and the installed one, so neither an
 * update nor a newer image is undone by a restart.
 */
export function chooseRoot(state: State, imageRoot: string = IMAGE_ROOT): string {
    if (state.current && compareVersions(state.current, versionOf(imageRoot)) > 0) {
        const root = versionRoot(state.current);
        try {
            if (versionOf(root) === state.current && neededNode(root) === null) {
                return root;
            }
        } catch {
            // Deleted or damaged.
        }
    }
    return imageRoot;
}

/** Deletes every version, and every half-finished download, but those named. */
export function pruneVersions(keep: (string | undefined)[]): void {
    if (!existsSync(versionsRoot())) {
        return;
    }
    for (const entry of readdirSync(versionsRoot(), { withFileTypes: true })) {
        if (entry.isDirectory() && !keep.includes(entry.name)) {
            rmSync(path.join(versionsRoot(), entry.name), { recursive: true, force: true });
        }
    }
}
