/**
 * How `vrcx-headless` on Windows runs the server's commands (`packaging/server/windows/vrcx-headless.cmd`). An update
 * from the app puts the server's code where its service can write, so an administrator must not run that code. The
 * service runs it instead, and the administrator's window (`command.ts`) only shows what it prints and answers what it
 * asks. Linux needs none of this: root can start a program as the service's user.
 *
 * Over loopback, one JSON value per line. Anyone on the computer can connect or, while the service is down, take its
 * port, so each side first proves that it can read {@link channelFile}, which only administrators and the service can.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';

import { resolveAppDataDirectory } from '../paths.ts';
import type { ToBootstrap } from './messages.ts';

/** Set by the Windows service. */
export const COMMAND_CHANNEL_ENV = 'VRCX_COMMAND_CHANNEL';

export type ToWindow =
    | { nonce: string; proof: string }
    | { type: 'output'; to: 'stdout' | 'stderr'; text: string }
    | { type: 'prompt'; question: string; hidden: boolean }
    | { type: 'exit'; code: number };
export type FromWindow = { nonce: string } | { proof: string; args: string[] } | { answer: string | null };

const AUTHENTICATE_LIMIT_MS = 5000;
const MAX_LINE = 64 * 1024;

export const channelFile = () => path.join(resolveAppDataDirectory(), 'command-channel.json');

export const newNonce = () => randomBytes(32).toString('hex');

/** `side` keeps one side's proof from being sent back as the other's. */
export const proofOf = (secret: string, side: 'service' | 'window', nonce: string) =>
    createHmac('sha256', secret).update(`${side}:${nonce}`).digest('hex');

export function isProof(given: unknown, expected: string): boolean {
    return (
        typeof given === 'string' &&
        given.length === expected.length &&
        timingSafeEqual(Buffer.from(given), Buffer.from(expected))
    );
}

/** Calls `onValue` with each line's value, and drops a connection that sends anything else. */
export function readLines(socket: Socket, onValue: (value: any) => void, maxLine = Number.POSITIVE_INFINITY): void {
    let rest = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
        const lines = (rest + String(chunk)).split('\n');
        rest = lines.pop();
        try {
            if (rest.length > maxLine) {
                throw new Error('line too long');
            }
            for (const line of lines) {
                onValue(JSON.parse(line));
            }
        } catch {
            socket.destroy();
        }
    });
}

export const sendLine = (socket: Socket, value: ToWindow | FromWindow) => socket.write(`${JSON.stringify(value)}\n`);

/** Starts a command with its output piped and an IPC channel. */
type Run = (args: string[]) => Promise<ChildProcess>;

export function openCommandChannel(run: Run): void {
    const secret = newNonce();
    const server = createServer((socket) => serveWindow(socket, secret, run));
    // Commands are not worth the server.
    server.on('error', (err) => console.error(`Commands are not available: ${err.message}`));
    server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        writeFileSync(channelFile(), JSON.stringify({ port, secret }), { mode: 0o600 });
        process.on('exit', () => rmSync(channelFile(), { force: true }));
    });
    server.unref();
}

function serveWindow(socket: Socket, secret: string, run: Run): void {
    const nonce = newNonce();
    let command: ChildProcess | null = null;
    let asked = false;
    const limit = setTimeout(() => socket.destroy(), AUTHENTICATE_LIMIT_MS);
    socket.on('error', () => {});
    socket.on('close', () => {
        clearTimeout(limit);
        command?.kill();
    });
    readLines(
        socket,
        (value) => {
            if (asked) {
                if (command?.connected) {
                    command.send({ type: 'answer', answer: typeof value.answer === 'string' ? value.answer : null });
                }
            } else if (typeof value.nonce === 'string') {
                sendLine(socket, { nonce, proof: proofOf(secret, 'service', value.nonce) });
            } else if (isProof(value.proof, proofOf(secret, 'window', nonce)) && Array.isArray(value.args)) {
                clearTimeout(limit);
                asked = true;
                run(value.args.map(String)).then(
                    (started) => {
                        command = started;
                        relay(started, socket);
                        if (socket.destroyed) {
                            started.kill();
                        }
                    },
                    (err) => fail(socket, err)
                );
            } else {
                socket.destroy();
            }
        },
        MAX_LINE
    );
}

function fail(socket: Socket, err: Error): void {
    sendLine(socket, { type: 'output', to: 'stderr', text: `${err.message}\n` });
    sendLine(socket, { type: 'exit', code: 1 });
    socket.end();
}

function relay(command: ChildProcess, socket: Socket): void {
    for (const to of ['stdout', 'stderr'] as const) {
        command[to].setEncoding('utf8').on('data', (text: string) => sendLine(socket, { type: 'output', to, text }));
    }
    command.on('message', (message: ToBootstrap) => {
        if (message?.type === 'prompt') {
            sendLine(socket, { type: 'prompt', question: message.question, hidden: message.hidden });
        }
    });
    const end = (code: number | null) => {
        if (socket.writable) {
            sendLine(socket, { type: 'exit', code: code ?? 1 });
            socket.end();
        }
    };
    command.once('error', (err) => fail(socket, err));
    command.once('close', end);
}
