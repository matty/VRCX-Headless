/**
 * `vrcx-headless <command>` on Windows, run as an administrator: has the service run the command and shows it here
 * (`command-channel.ts`). Only the installed copy of this file runs, never a downloaded one.
 */
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { ask, askHidden } from '../prompt.ts';
import { channelFile, isProof, newNonce, proofOf, readLines, sendLine, type ToWindow } from './command-channel.ts';

/** A service that was just started opens the channel within a second or two. */
const CONNECT_LIMIT_MS = 30_000;

/** The command's exit code, or null when the service did not answer as itself. */
function runCommand(args: string[]): Promise<number | null> {
    const { port, secret } = JSON.parse(readFileSync(channelFile(), 'utf8'));
    return new Promise((resolve) => {
        const socket = connect(port, '127.0.0.1');
        const nonce = newNonce();
        let trusted = false;
        let code: number | null = null;
        socket.setTimeout(5000, () => socket.destroy());
        socket.on('error', () => {});
        socket.on('connect', () => sendLine(socket, { nonce }));
        socket.on('close', () => {
            if (trusted && code === null) {
                console.error('The server stopped before the command ended.');
                code = 1;
            }
            resolve(code);
        });
        readLines(socket, (message: ToWindow) => {
            if (!trusted) {
                if (!('proof' in message) || !isProof(message.proof, proofOf(secret, 'service', nonce))) {
                    socket.destroy();
                    return;
                }
                trusted = true;
                socket.setTimeout(0);
                sendLine(socket, { proof: proofOf(secret, 'window', message.nonce), args });
            } else if ('type' in message && message.type === 'output') {
                process[message.to].write(message.text);
            } else if ('type' in message && message.type === 'prompt') {
                (message.hidden ? askHidden : ask)(message.question).then(
                    (answer) => sendLine(socket, { answer }),
                    () => sendLine(socket, { answer: null })
                );
            } else if ('type' in message && message.type === 'exit') {
                code = message.code;
            }
        });
    });
}

async function runWhenReady(args: string[]): Promise<number> {
    const end = Date.now() + CONNECT_LIMIT_MS;
    do {
        try {
            // oxlint-disable-next-line eslint/no-await-in-loop -- one try after the other
            const code = await runCommand(args);
            if (code !== null) {
                return code;
            }
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && !(err instanceof SyntaxError)) {
                throw err;
            }
        }
        // oxlint-disable-next-line eslint/no-await-in-loop -- as above
        await delay(500);
    } while (Date.now() < end);
    throw new Error('The server does not answer. Look at its log with: vrcx-headless logs');
}

async function main(args: string[]): Promise<number> {
    if (args[0] === 'serve') {
        throw new Error('The service runs the server. Start it with: vrcx-headless start');
    }
    const folder = process.env.VRCX_IMPORT_FOLDER;
    if (args[0] !== 'import' || args.length !== 2 || !folder) {
        return runWhenReady(args);
    }
    // The service can't read the caller's folders, and the copy must not go where the service could redirect it.
    const copy = path.join(folder, `${randomUUID()}.sqlite3`);
    mkdirSync(folder, { recursive: true });
    try {
        copyFileSync(args[1], copy);
        return await runWhenReady(['import', copy]);
    } finally {
        rmSync(copy, { force: true });
    }
}

main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    }
);
