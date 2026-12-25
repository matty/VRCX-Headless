/**
 * Interactive stdin prompts for the login CLI.
 *
 * Kept dependency-free. Password input is masked by overriding readline's
 * `_writeToOutput`, which is the conventional way to do this in Node. It needs
 * a TTY, so non-interactive use (piped stdin, `docker run` without `-it`) falls
 * back to an unmasked read rather than hanging. With no input left to read
 * (stdin closed, Ctrl-D or Ctrl-C at the prompt) a prompt rejects, so the
 * command fails instead of waiting for an answer that cannot come.
 */
import readline from 'node:readline/promises';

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

export async function ask(question: string): Promise<string> {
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
    if (!process.stdin.isTTY) {
        return ask(question);
    }

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: true
    });

    // Echo the prompt itself, swallow everything typed after it.
    (rl as any)._writeToOutput = (chunk) => {
        if (chunk.includes(question)) {
            (rl as any).output.write(question);
        }
    };

    try {
        return (await answerTo(rl, question)).trim();
    } finally {
        rl.close();
        process.stdout.write('\n');
    }
}
