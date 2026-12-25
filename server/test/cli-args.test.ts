/** The CLI's command line (`src/cli-args.ts`): what it cannot read is an error, never a different database. */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkArguments, parseArgs, UsageError } from '../src/cli-args.ts';

describe('parseArgs', () => {
    it('reads every form the documentation and the workflows use', () => {
        expect(parseArgs(['migrate', '--create', '--user=usr_1'])).toEqual({
            flags: { create: true, user: 'usr_1' },
            positional: ['migrate']
        });
        expect(parseArgs(['check-update', '--json', '--force'])).toEqual({
            flags: { json: true, force: true },
            positional: ['check-update']
        });
        expect(parseArgs(['--help'])).toEqual({ flags: { help: true }, positional: [] });
        expect(parseArgs(['serve', '--trust-proxy', '--tls-cert=a.pem', '--tls-key=b.pem', '--db-backups=0'])).toEqual({
            flags: { 'trust-proxy': true, 'tls-cert': 'a.pem', 'tls-key': 'b.pem', 'db-backups': '0' },
            positional: ['serve']
        });
    });

    it('skips the `--` that pnpm hands on', () => {
        expect(parseArgs(['--', 'migrate', '--db=copy.sqlite3'])).toEqual({
            flags: { db: 'copy.sqlite3' },
            positional: ['migrate']
        });
    });

    it('takes a value given as its own argument', () => {
        expect(parseArgs(['migrate', '--db', '/tmp/copy.sqlite3', '--force'])).toEqual({
            flags: { db: '/tmp/copy.sqlite3', force: true },
            positional: ['migrate']
        });
    });

    it('splits at the first `=` only', () => {
        expect(parseArgs(['info', '--db=/x/copy=1/c.sqlite3']).flags.db).toBe('/x/copy=1/c.sqlite3');
    });

    it.each([
        ['an empty value', ['info', '--db=']],
        ['a missing value', ['info', '--db']],
        ['an option where the value belongs', ['migrate', '--db', '--force']],
        ['an unknown option', ['migrate', '--database=copy.sqlite3']],
        ["an object's own property name", ['migrate', '--constructor=x']],
        ['a value for a switch', ['migrate', '--force=0']],
        ['two different values', ['migrate', '--db=a', '--db=b']]
    ])('refuses %s', (_what, argv) => {
        expect(() => parseArgs(argv)).toThrow(UsageError);
    });
});

describe('checkArguments', () => {
    it('refuses an argument the command would ignore', () => {
        expect(() => checkArguments('migrate', ['/tmp/copy.sqlite3'])).toThrow('/tmp/copy.sqlite3');
        expect(() => checkArguments('import', ['a.sqlite3', 'b.sqlite3'])).toThrow(UsageError);
    });

    it('names a command it does not know', () => {
        expect(() => checkArguments('migrat', ['x'])).toThrow('Unknown command: migrat');
    });

    it('knows every command the CLI runs', () => {
        const cli = readFileSync(new URL('../src/cli.ts', import.meta.url), 'utf8');
        const commands = [...cli.matchAll(/^ {4}if \(command === '([a-z-]+)'\)/gm)].map((match) => match[1]);
        expect(commands).toContain('serve');
        for (const command of commands) {
            expect(() => checkArguments(command, [])).not.toThrow();
        }
    });

    it('lets `import` read a file and `query` any number of words', () => {
        expect(() => checkArguments('import', ['a.sqlite3'])).not.toThrow();
        expect(() => checkArguments('query', ['SELECT', '1'])).not.toThrow();
    });
});
