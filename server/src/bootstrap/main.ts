/**
 * The container's first process when `VRCX_SELF_UPDATE=1` (`server/docker-entrypoint.sh`), and what a server installed
 * without Docker always runs (`packaging/server/`): runs the server as its child and, when the app asks for an update,
 * replaces it with the new version. "The image" below is then what the installer put on disk.
 *
 * An update: download and check the release's archive while the old server runs; stop it as `docker stop` would; copy
 * the database; start the new version. Once it reports that it started, it is the current version and the copy goes. If
 * it exits before that, or takes longer than {@link START_LIMIT_MS}, the copy is put back and the old version runs
 * again. The state is on disk before each step, so a power cut in the middle is taken up where it was.
 *
 * It is the image's own file whichever version runs, and is replaced only with the image. So it does as little as it
 * can, and what it runs must keep to `messages.ts`.
 */
import { spawn, type ChildProcess, type StdioOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseArgs } from '../cli-args.ts';
import { databaseFileFor, resolveDatabasePath } from '../paths.ts';
import { COMMAND_CHANNEL_ENV, openCommandChannel } from './command-channel.ts';
import { REMOTE_PROMPTS_ENV, SELF_UPDATE_ENV, type FailedUpdate, type ToBootstrap } from './messages.ts';
import { dropSnapshot, hasRoomForSnapshot, restoreSnapshot, takeSnapshot } from './snapshot.ts';
import {
    chooseRoot,
    compareVersions,
    IMAGE_ROOT,
    isVersion,
    lockVersions,
    pruneVersions,
    readState,
    versionOf,
    versionRoot,
    writeState
} from './versions.ts';

/** Backing up and migrating a large database on a Raspberry Pi takes minutes; a server that hangs takes forever. */
const START_LIMIT_MS = Number(process.env.VRCX_SELF_UPDATE_START_LIMIT_MS) || 20 * 60_000;
/** How long a version that hangs is given to stop by itself. */
const STOP_LIMIT_MS = Number(process.env.VRCX_SELF_UPDATE_STOP_LIMIT_MS) || 30_000;
/** Starts of a trial that something outside cut off (a power cut, `docker kill`) before it is given up. */
const MAX_TRIAL_STARTS = 3;
/** `serve` stopped to be started again on an imported database (`IMPORT_EXIT_CODE`, `db/import.ts`). */
const RESTART_CODE = 75;

const args = process.argv.slice(2);
const isServe = commandOf(args) === 'serve';

function commandOf(argv: string[]): string | undefined {
    try {
        return parseArgs(argv).positional[0];
    } catch {
        // For the CLI to refuse, with its own message.
        return undefined;
    }
}

const say = (text: string) => console.log(`[update] ${text}`);

let child: ChildProcess | null = null;
let stopping = false;
/** The version that was downloaded and waits for the old server to stop. */
let next: string | null = null;
let installing = false;
/** Settles when the command that the server was stopped for has ended. */
let holding: Promise<void> | null = null;

function stop(signal: NodeJS.Signals) {
    stopping = true;
    askToStop(child, signal);
}

/** Lets `server` write what is queued. `kill` on Windows ends a process at once, whatever the signal. */
function askToStop(server: ChildProcess | null, signal: NodeJS.Signals = 'SIGTERM') {
    if (process.platform !== 'win32') {
        server?.kill(signal);
    } else if (server?.connected) {
        server.send({ type: 'stop' }, () => {});
    }
}

function forwardSignals() {
    process.on('SIGTERM', stop);
    process.on('SIGINT', (signal) => {
        // At a terminal, Ctrl-C has reached the child already.
        if (process.stdin.isTTY) {
            stopping = true;
        } else {
            stop(signal);
        }
    });
}

function startServer(root: string, failed?: FailedUpdate): ChildProcess {
    return spawnCli(
        root,
        args,
        isServe ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit',
        isServe && { [SELF_UPDATE_ENV]: failed ? JSON.stringify(failed) : '' }
    );
}

/** The version a command beside the server runs: the server's own, so it knows the same database. */
function commandRoot(): string {
    const state = readState();
    return state.trial && !state.trial.undo ? versionRoot(state.trial.version) : chooseRoot(state);
}

function spawnCli(root: string, argv: string[], stdio: StdioOptions, env: NodeJS.ProcessEnv | false): ChildProcess {
    const cache = root === IMAGE_ROOT ? {} : { NODE_COMPILE_CACHE: path.join(root, 'compile-cache') };
    return spawn(
        process.execPath,
        [
            '--max-semi-space-size=8',
            '--disable-warning=ExperimentalWarning',
            '--import',
            pathToFileURL(path.join(root, 'server', 'register-hooks.mts')).href,
            path.join(root, 'server', 'src', 'cli.ts'),
            ...argv
        ],
        {
            stdio,
            env: {
                // The version's own, so it goes with it. An operator's setting wins.
                ...cache,
                ...process.env,
                ...env
            }
        }
    );
}

/** On a new install of a service, whose Setup must not do it: the database would not be the service's own. */
function createDatabase(): Promise<number> {
    const migrate = spawnCli(commandRoot(), ['migrate'], 'inherit', {});
    return new Promise((resolve) => {
        migrate.once('error', () => resolve(1));
        migrate.once('exit', (code) => resolve(code ?? 1));
    });
}

/** Commands that refuse to run beside a server. */
const NEEDS_NO_SERVER = new Set(['migrate', 'reset-activity-cache']);

/** Runs a command for `command-channel.ts`, with the server stopped while one that needs that runs. */
async function runForWindow(argv: string[]): Promise<ChildProcess> {
    const start = () => spawnCli(commandRoot(), argv, ['ignore', 'pipe', 'pipe', 'ipc'], { [REMOTE_PROMPTS_ENV]: '1' });
    if (!NEEDS_NO_SERVER.has(commandOf(argv))) {
        return start();
    }
    const server = child;
    if (
        holding !== null ||
        installing ||
        next !== null ||
        stopping ||
        !server ||
        server.exitCode !== null ||
        readState().trial
    ) {
        throw new Error('The server is starting, stopping or being updated. Try again in a minute.');
    }
    let release: () => void;
    holding = new Promise((resolve) => {
        release = () => {
            holding = null;
            resolve();
        };
    });
    const stopped = new Promise((resolve) => server.once('exit', resolve));
    const limit = setTimeout(() => server.kill('SIGKILL'), STOP_LIMIT_MS);
    askToStop(server);
    await stopped;
    clearTimeout(limit);
    try {
        const command = start();
        command.once('error', release);
        command.once('exit', release);
        return command;
    } catch (err) {
        release();
        throw err;
    }
}

function databasePath(): string {
    const { db } = parseArgs(args).flags;
    return typeof db === 'string' ? databaseFileFor(db) : resolveDatabasePath().databasePath;
}

/** Downloads `version` while the server goes on, then stops the server to switch to it. */
async function prepare(version: string, running: ChildProcess, runningVersion: string) {
    if (installing || stopping || next !== null) {
        return;
    }
    installing = true;
    const failure = await install(version, runningVersion);
    installing = false;
    if (running !== child || stopping) {
        return;
    }
    if (failure) {
        say(`The update to ${failure.version} was not installed (${failure.reason}: ${failure.detail}).`);
        running.send({ type: 'updateFailed', failure }, () => {});
        return;
    }
    say(`Version ${version} is ready; stopping ${runningVersion}.`);
    next = version;
    askToStop(running);
}

async function install(version: string, runningVersion: string): Promise<FailedUpdate | null> {
    if (!isVersion(version) || compareVersions(version, runningVersion) <= 0) {
        return { version, reason: 'download', detail: 'version' };
    }
    say(`Downloading version ${version}.`);
    const { code, output } = await runInstaller(version);
    if (code !== 0) {
        try {
            return { version, ...JSON.parse(output.trim().split('\n').at(-1)) };
        } catch {
            return { version, reason: 'download', detail: `exit ${code}` };
        }
    }
    try {
        return hasRoomForSnapshot(databasePath()) ? null : { version, reason: 'space', detail: 'database copy' };
    } catch (err) {
        return { version, reason: 'interrupted', detail: codeOf(err) };
    }
}

function runInstaller(version: string): Promise<{ code: number | null; output: string }> {
    return new Promise((resolve) => {
        const script = fileURLToPath(new URL('./install.ts', import.meta.url));
        const installer = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, version], {
            stdio: ['ignore', 'pipe', 'inherit']
        });
        let output = '';
        installer.stdout.on('data', (chunk) => (output += chunk));
        installer.once('error', () => resolve({ code: null, output }));
        installer.once('close', (code) => resolve({ code, output }));
    });
}

const codeOf = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code ?? 'unknown error';

/** Runs one server to its end. `started` is whether it ever reported that it works. */
function runServer(
    root: string,
    { failed, onStarted }: { failed?: FailedUpdate; onStarted?: () => void }
): Promise<{ code: number; started: boolean }> {
    return new Promise((resolve) => {
        const running = startServer(root, failed);
        child = running;
        let started = false;
        // Only a version on trial has another to go back to.
        const limit =
            onStarted &&
            setTimeout(() => {
                say('It has not started in time; stopping it.');
                askToStop(running);
                setTimeout(() => running.kill('SIGKILL'), STOP_LIMIT_MS).unref();
            }, START_LIMIT_MS);
        running.on('message', (message: ToBootstrap) => {
            if (message?.type === 'started' && !started) {
                started = true;
                clearTimeout(limit);
                onStarted?.();
            } else if (message?.type === 'update' && typeof message.version === 'string') {
                void prepare(message.version, running, versionOf(root));
            }
        });
        const end = (code: number) => {
            clearTimeout(limit);
            resolve({ code, started });
        };
        running.once('error', (err) => {
            console.error(err.message);
            end(1);
        });
        running.once('exit', (code) => end(code ?? 1));
    });
}

/** Tries `trial` until it starts, or puts back what was there. Returns the exit code if the container should end. */
async function runTrial(): Promise<number | null> {
    const state = readState();
    const { trial } = state;
    if (trial.undo || trial.starts >= MAX_TRIAL_STARTS) {
        undoTrial();
        return null;
    }
    writeState({ ...state, trial: { ...trial, starts: trial.starts + 1 } });
    say(`Starting version ${trial.version}.`);
    const { code, started } = await runServer(versionRoot(trial.version), {
        onStarted: () => {
            writeState({ current: trial.version });
            dropSnapshot(trial.databasePath);
            pruneVersions([trial.version]);
            say(`Updated to version ${trial.version}.`);
        }
    });
    if (started) {
        return afterExit(code);
    }
    if (stopping) {
        // Told to stop, not broken: this start does not count, and the next one goes on with it.
        writeState(state);
        return code;
    }
    if (code !== RESTART_CODE) {
        undoTrial();
    }
    return null;
}

function undoTrial() {
    const { trial, ...state } = readState();
    // First on disk: a restore cut off halfway must be finished, never followed by another try.
    writeState({ ...state, trial: { ...trial, undo: true } });
    restoreSnapshot(trial.databasePath);
    writeState({ ...state, failed: { version: trial.version, reason: 'rolledBack', detail: '' } });
    pruneVersions([state.current]);
    say(`Version ${trial.version} did not start. The database is as it was before it, and the old version runs again.`);
}

/** After a server that had started has ended: the exit code to end with, or null to start again. */
function afterExit(code: number): number | null {
    const version = next;
    next = null;
    if (stopping) {
        return code;
    }
    if (version !== null && code === 0) {
        const database = databasePath();
        const { current } = readState();
        try {
            takeSnapshot(database);
            writeState({ current, trial: { version, databasePath: database, starts: 0 } });
        } catch (err) {
            dropSnapshot(database);
            writeState({ current, failed: { version, reason: 'interrupted', detail: codeOf(err) } });
            say(`The database could not be copied (${codeOf(err)}), so the old version runs again.`);
        }
        return null;
    }
    // Anything else is for Docker's restart policy, as without the bootstrap.
    return code === RESTART_CODE || version !== null ? null : code;
}

/** Drops what a newer image has made pointless: an installed or tried version, or a note of a failed one, not newer. */
function settleWithImage() {
    const { current, trial, failed } = readState();
    const image = versionOf(IMAGE_ROOT);
    const isNewer = (version: string | undefined) => version !== undefined && compareVersions(version, image) > 0;
    if (trial && !isNewer(trial.version)) {
        // The trial never finished, or its undoing did not: the copy is the only database known to be whole.
        restoreSnapshot(trial.databasePath);
    }
    const kept = {
        ...(isNewer(current) && { current }),
        ...(trial && isNewer(trial.version) && { trial }),
        ...(failed && isNewer(failed.version) && { failed })
    };
    if (current || trial || failed) {
        writeState(kept);
    }
    pruneVersions([kept.current, kept.trial?.version]);
    if (!kept.trial) {
        // One left by a power cut before the trial was on record.
        dropSnapshot(databasePath());
    }
}

async function main(): Promise<number> {
    forwardSignals();
    if (!isServe) {
        const { code } = await runServer(commandRoot(), {});
        return code;
    }
    lockVersions();
    settleWithImage();
    if (process.env[COMMAND_CHANNEL_ENV] === '1') {
        const created = existsSync(databasePath()) ? 0 : await createDatabase();
        if (created !== 0) {
            return created;
        }
        openCommandChannel(runForWindow);
    }
    for (;;) {
        if (stopping) {
            return 0;
        }
        let code: number | null;
        if (readState().trial) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- one server at a time
            code = await runTrial();
        } else {
            const state = readState();
            // oxlint-disable-next-line eslint/no-await-in-loop -- one server at a time
            code = afterExit((await runServer(chooseRoot(state), { failed: state.failed })).code);
        }
        if (holding !== null) {
            // Stopped for a command, whatever its exit code; a stop of the service is seen above.
            // oxlint-disable-next-line eslint/no-await-in-loop -- the server starts again after the command
            await holding;
        } else if (code !== null) {
            return code;
        }
    }
}

main().then(
    (code) => process.exit(code),
    (err) => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    }
);
