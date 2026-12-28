/**
 * Interactive stdin prompts for the login CLI.
 *
 * Kept dependency-free. Password input is hidden by giving readline an output that drops what comes after the prompt.
 * Hiding needs a TTY, so non-interactive use (piped stdin, `docker run` without `-it`) falls back to an unmasked read
 * rather than hanging. With no input left to read (stdin closed, Ctrl-D or Ctrl-C at the prompt) a prompt rejects, so
 * the command fails instead of waiting for an answer that cannot come.
 */
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';

import { REMOTE_PROMPTS_ENV, type FromBootstrap } from './bootstrap/messages.ts';

function noInput(question: string): Error {
    return new Error(
        `No input to answer "${question.trim()}". Run it in a terminal (\`docker run -it\`), ` +
            'or give the answer up front (see `--help`).'
    );
}

/** `rl.question()`, which on its own never settles once the input has ended. */
function answerTo(rl: readline.Interface, question: string): Promise<string> {
    // An interface on a stream that has already ended never reports `close`.
    if (process.stdin.readableEnded || process.stdin.destroyed) {
        return Promise.reject(noInput(question));
    }
    return new Promise((resolve, reject) => {
        rl.once('close', () => reject(noInput(question)));
        rl.question(question).then(resolve, reject);
    });
}

/** Has the process that started this one ask, when that is where the terminal is. */
function askRemotely(question: string, hidden: boolean): Promise<string> {
    return new Promise((resolve, reject) => {
        const onDisconnect = () => reject(noInput(question));
        process.once('disconnect', onDisconnect);
        process.once('message', (message: FromBootstrap) => {
            process.off('disconnect', onDisconnect);
            if (message?.type === 'answer' && message.answer !== null) {
                resolve(message.answer.trim());
            } else {
                reject(noInput(question));
            }
        });
        process.send({ type: 'prompt', question, hidden });
    });
}

const isRemote = () => process.env[REMOTE_PROMPTS_ENV] === '1' && process.connected;

export async function ask(question: string): Promise<string> {
    if (isRemote()) {
        return askRemotely(question, false);
    }
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    try {
        return (await answerTo(rl, question)).trim();
    } finally {
        rl.close();
    }
}

export async function askHidden(question: string): Promise<string> {
    if (isRemote()) {
        return askRemotely(question, true);
    }
    if (!process.stdin.isTTY) {
        return ask(question);
    }

    // readline echoes what is typed to its output. Overriding its own echo is not enough: it depends on Node's internals.
    let hidden = false;
    const output = new Writable({
        write(chunk, _encoding, done) {
            if (!hidden) {
                process.stdout.write(chunk);
            }
            done();
        }
    });
    const rl = readline.createInterface({ input: process.stdin, output, terminal: true });

    try {
        const answer = answerTo(rl, question);
        // The prompt itself has been written.
        hidden = true;
        return (await answer).trim();
    } finally {
        rl.close();
        process.stdout.write('\n');
    }
}
