/**
 * The write lock against real processes: one holder at a time, freed when the
 * holder dies and not before, and understood by servers from before it.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { acquireLock, isLocked, RECORD_STALE_MS, releaseLock, waitForOldServer } from '../../src/db/lock.ts';
import { log } from '../../src/log.ts';

const LOCK_MODULE = pathToFileURL(path.join(import.meta.dirname, '../../src/db/lock.ts')).href;

let dir: string;
let databasePath: string;
let children: ChildProcess[];

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-lock-'));
    databasePath = path.join(dir, 'VRCX.sqlite3');
    children = [];
});

afterEach(async () => {
    vi.restoreAllMocks();
    releaseLock(databasePath);
    await Promise.all(children.map(kill));
    rmSync(dir, { recursive: true, force: true });
});

const exited = (child: ChildProcess) =>
    new Promise<number | null>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
            resolve(child.exitCode);
        } else {
            child.once('exit', resolve);
        }
    });

async function kill(child: ChildProcess) {
    child.kill('SIGKILL');
    await exited(child);
}

/** Runs `body` in a process of its own, with the lock module's exports; resolves on its first output. */
async function run(body: string, flags: string[] = []): Promise<{ child: ChildProcess; output: string }> {
    const script = `import { acquireLock, isLocked } from ${JSON.stringify(LOCK_MODULE)};
        const databasePath = ${JSON.stringify(databasePath)};
        ${body}`;
    const child = spawn(process.execPath, [...flags, '--input-type=module', '-e', script], {
        stdio: ['ignore', 'pipe', 'inherit']
    });
    children.push(child);
    const output = await new Promise<string>((resolve) => {
        child.stdout.once('data', (chunk) => resolve(String(chunk).trim()));
        child.once('exit', () => resolve(''));
    });
    return { child, output };
}

const holdInChild = () => run("acquireLock(databasePath); console.log('held'); setInterval(() => {}, 1000);");

/** What a server from before the kernel lock leaves beside the database, last touched `ageMs` ago. */
function writeOldRecord(ageMs = 0) {
    const file = `${databasePath}.lock`;
    writeFileSync(file, JSON.stringify({ pid: 1, startedAt: '', ns: 'old/pid:[1]', token: 'theirs', heartbeat: true }));
    const when = new Date(Date.now() - ageMs);
    utimesSync(file, when, when);
}

describe('the write lock', () => {
    it('is refused to a second holder in this process, and free again after a release', () => {
        acquireLock(databasePath);
        expect(isLocked(databasePath)).toEqual({ locked: true, pid: process.pid });
        expect(() => acquireLock(databasePath)).toThrow(/already has .* open \(pid \d+ on /);
        // Neither the refusal nor the look dropped it.
        expect(isLocked(databasePath).locked).toBe(true);
        releaseLock(databasePath);
        expect(isLocked(databasePath)).toEqual({ locked: false });
        acquireLock(databasePath);
    });

    it('is not locked, and creates nothing, where nobody ever locked it', () => {
        releaseLock(databasePath);
        expect(isLocked(databasePath)).toEqual({ locked: false });
        expect(existsSync(`${databasePath}-lock`)).toBe(false);
    });

    it('is refused while another process holds it, and free as soon as that one is killed', async () => {
        const { child, output } = await holdInChild();
        expect(output).toBe('held');
        expect(isLocked(databasePath)).toEqual({ locked: true, pid: child.pid });
        expect(() => acquireLock(databasePath)).toThrow(`pid ${child.pid}`);
        await kill(child);
        // The dead holder's record is still there, still fresh, and stops nobody.
        expect(existsSync(`${databasePath}.lock`)).toBe(true);
        expect(isLocked(databasePath)).toEqual({ locked: false });
        acquireLock(databasePath);
        expect(JSON.parse(readFileSync(`${databasePath}.lock`, 'utf8')).pid).toBe(process.pid);
    });

    it('stops another process', async () => {
        acquireLock(databasePath);
        const { output } = await run(
            'const { locked } = isLocked(databasePath); try { acquireLock(databasePath); console.log("got it"); } catch { console.log("refused", locked); }'
        );
        expect(output).toBe('refused true');
    });

    it.skipIf(process.platform === 'win32')('stays with a paused process, however old its record looks', async () => {
        const { child } = await holdInChild();
        child.kill('SIGSTOP');
        const old = new Date(Date.now() - 10 * RECORD_STALE_MS);
        utimesSync(`${databasePath}.lock`, old, old);
        expect(isLocked(databasePath)).toEqual({ locked: true, pid: child.pid });
        expect(() => acquireLock(databasePath)).toThrow(/already has/);
    });

    it('survives garbage collection', async () => {
        const { output } = await run(
            `acquireLock(databasePath); globalThis.gc(); setTimeout(() => { globalThis.gc(); console.log('held'); }, 50);
             setInterval(() => {}, 1000);`,
            ['--expose-gc']
        );
        expect(output).toBe('held');
        expect(isLocked(databasePath).locked).toBe(true);
    });

    it('does not keep a finished process alive', async () => {
        const { child } = await run("acquireLock(databasePath); console.log('held');");
        expect(await exited(child)).toBe(0);
    });

    it('names the file it could not lock', () => {
        writeFileSync(`${databasePath}-lock`, 'not an empty file, nor a database '.repeat(100));
        expect(() => acquireLock(databasePath)).toThrow(`Could not lock ${databasePath}-lock: file is not a database`);
        expect(existsSync(`${databasePath}.lock`)).toBe(false);
    });
});

describe('servers from before the lock', () => {
    it('are refused by the record: another namespace, a heartbeat, touched while it is held', () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        try {
            acquireLock(databasePath);
            const file = `${databasePath}.lock`;
            const record = JSON.parse(readFileSync(file, 'utf8'));
            // What their `isHeld` reads: any `ns` but their own means "judge by the age alone".
            expect(record).toMatchObject({ pid: process.pid, heartbeat: true });
            expect(record.ns).toMatch(/\/kernel-lock$/);
            expect(typeof record.token).toBe('string');
            const old = new Date(Date.now() - RECORD_STALE_MS);
            utimesSync(file, old, old);
            vi.advanceTimersByTime(10_000);
            expect(Date.now() - statSync(file).mtimeMs).toBeLessThan(RECORD_STALE_MS / 2);
            releaseLock(databasePath);
            expect(existsSync(file)).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keep this one out while their record is fresh', () => {
        writeOldRecord();
        expect(isLocked(databasePath)).toEqual({ locked: true, pid: 1 });
        expect(() => acquireLock(databasePath)).toThrow(/pid 1 on old/);
        expect(JSON.parse(readFileSync(`${databasePath}.lock`, 'utf8')).token).toBe('theirs');
        // The refusal let go of the lock itself.
        rmSync(`${databasePath}.lock`);
        acquireLock(databasePath);
    });

    it('are waited for until a killed one goes stale', async () => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
        writeOldRecord(RECORD_STALE_MS - 200);
        await waitForOldServer(databasePath, { pollMs: 20 });
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Waiting up to 1s'));
        acquireLock(databasePath);
    });

    it('are waited for no longer once one shows it is alive', async () => {
        vi.spyOn(log, 'warn').mockImplementation(() => {});
        writeOldRecord(5000);
        const waiting = waitForOldServer(databasePath, { pollMs: 5 });
        utimesSync(`${databasePath}.lock`, new Date(), new Date());
        await waiting;
        expect(() => acquireLock(databasePath)).toThrow(/already has/);
    });

    it('are not waited for when there is none, or the record is this version of the server', async () => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
        await waitForOldServer(databasePath);
        const { child } = await holdInChild();
        await kill(child);
        await waitForOldServer(databasePath);
        expect(warn).not.toHaveBeenCalled();
    });

    it('keep this one out while they are still writing their record', () => {
        writeFileSync(`${databasePath}.lock`, '');
        expect(isLocked(databasePath).locked).toBe(true);
        expect(() => acquireLock(databasePath)).toThrow(/already has/);
        const old = new Date(Date.now() - RECORD_STALE_MS);
        utimesSync(`${databasePath}.lock`, old, old);
        acquireLock(databasePath);
    });

    it('stop this one when they take the record over while it is paused', () => {
        const error = vi.spyOn(log, 'error').mockImplementation(() => {});
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        try {
            const onReplaced = vi.fn();
            acquireLock(databasePath, onReplaced);
            vi.advanceTimersByTime(10_000);
            expect(onReplaced).not.toHaveBeenCalled();
            writeOldRecord(5000);
            const before = statSync(`${databasePath}.lock`).mtimeMs;
            vi.advanceTimersByTime(30_000);
            expect(onReplaced).toHaveBeenCalledTimes(1);
            expect(error).toHaveBeenCalledWith(expect.stringMatching(/older server took over/), { pid: 1 });
            expect(statSync(`${databasePath}.lock`).mtimeMs).toBe(before);
        } finally {
            vi.useRealTimers();
        }
    });

    it("keep a record they wrote over this one's", () => {
        acquireLock(databasePath);
        writeOldRecord();
        releaseLock(databasePath);
        expect(existsSync(`${databasePath}.lock`)).toBe(true);
    });
});
