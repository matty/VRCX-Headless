/** `askHidden` (`src/prompt.ts`): the password typed at `login` must not show. */
import { PassThrough } from 'node:stream';

import { afterEach, expect, it, vi } from 'vitest';

import { askHidden } from '../src/prompt.ts';

const stdin = Object.getOwnPropertyDescriptor(process, 'stdin');

afterEach(() => {
    Object.defineProperty(process, 'stdin', stdin);
    vi.restoreAllMocks();
});

it('shows the prompt and not what is typed', async () => {
    const terminal = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => terminal });
    Object.defineProperty(process, 'stdin', { value: terminal, configurable: true });
    let shown = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        shown += String(chunk);
        return true;
    });
    const answer = askHidden('Password: ');
    for (const key of 'hunter2\r') {
        terminal.write(key);
    }
    expect(await answer).toBe('hunter2');
    const [, afterPrompt] = shown.split('Password: ');
    expect(afterPrompt).toBeDefined();
    expect(afterPrompt).not.toMatch(/[hunter]/);
});

it('has the process that started it ask, when that one has the terminal', async () => {
    vi.stubEnv('VRCX_REMOTE_PROMPTS', '1');
    const sent = vi.fn();
    const own = ['send', 'connected'].map((name) => [name, Object.getOwnPropertyDescriptor(process, name)] as const);
    for (const [name, value] of Object.entries({ send: sent, connected: true })) {
        Object.defineProperty(process, name, { value, configurable: true, writable: true });
    }
    try {
        const answer = askHidden('Password: ');
        expect(sent).toHaveBeenCalledWith({ type: 'prompt', question: 'Password: ', hidden: true });
        process.emit('message', { type: 'answer', answer: 'hunter2' }, undefined);
        expect(await answer).toBe('hunter2');
    } finally {
        for (const [name, was] of own) {
            Reflect.deleteProperty(process, name);
            if (was) {
                Object.defineProperty(process, name, was);
            }
        }
        vi.unstubAllEnvs();
    }
});
