/**
 * The CLI's command line. An option the CLI does not know, one that lacks its
 * value, or an argument nothing reads is an error, never ignored: a mistyped
 * `--db` must not make a command run on the live database instead of the copy
 * the operator named.
 *
 * Kept free of imports, so the rules can be tested on their own.
 */

/** A command line the CLI refuses; `main()` exits 2 for it. */
export class UsageError extends Error {
    override name = 'UsageError';
}

/** Options that take a value, as `--db=PATH` or `--db PATH`. */
const VALUE_FLAGS: ReadonlySet<string> = new Set([
    'db',
    'db-backups',
    'user',
    'username',
    'endpoint',
    'websocket',
    'tls-cert',
    'tls-key'
]);

/** Options that are on or absent. */
const SWITCHES: ReadonlySet<string> = new Set(['help', 'force', 'apply', 'create', 'json', 'trust-proxy']);

/** The commands that read arguments after their name, and how many; the others read none. */
const MAX_ARGUMENTS: ReadonlyMap<string, number> = new Map([
    // The shell may have split an unquoted statement; its words are joined again.
    ['query', Number.POSITIVE_INFINITY],
    ['import', 1],
    ...[
        'info',
        'migrate',
        'tables',
        'reset-activity-cache',
        'dedupe-group-changes',
        'check-update',
        'update-web-bundle',
        'login',
        'whoami',
        'logout',
        'pipeline',
        'setup-totp',
        'serve'
    ].map((command): [string, number] => [command, 0])
]);

export type ParsedArgs = { flags: Record<string, string | true>; positional: string[] };

/**
 * @throws {UsageError} On an unknown option, a missing, empty or unexpected value, or an option given two values
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
    const flags: Record<string, string | true> = {};
    const positional: string[] = [];
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        // `pnpm run server -- migrate` hands the separator on to the script.
        if (arg === '--') {
            continue;
        }
        if (!arg.startsWith('--')) {
            positional.push(arg);
            continue;
        }
        // At the first `=` only: a path may hold others.
        const equals = arg.indexOf('=');
        const name = arg.slice(2, equals === -1 ? undefined : equals);
        let value = equals === -1 ? undefined : arg.slice(equals + 1);
        if (SWITCHES.has(name)) {
            if (value !== undefined) {
                throw new UsageError(`--${name} takes no value.`);
            }
            flags[name] = true;
            continue;
        }
        if (!VALUE_FLAGS.has(name)) {
            throw new UsageError(`Unknown option: --${name}`);
        }
        if (value === undefined && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
            i += 1;
            value = argv[i];
        }
        if (value === undefined || value.trim() === '') {
            throw new UsageError(`--${name} needs a value, as --${name}=VALUE.`);
        }
        if (Object.hasOwn(flags, name) && flags[name] !== value) {
            throw new UsageError(`--${name} was given twice, with different values.`);
        }
        flags[name] = value;
    }
    return { flags, positional };
}

/**
 * @throws {UsageError} On an unknown command, or an argument the command would not read
 */
export function checkArguments(command: string, args: readonly string[]): void {
    const max = MAX_ARGUMENTS.get(command);
    if (max === undefined) {
        throw new UsageError(`Unknown command: ${command}`);
    }
    if (args.length > max) {
        throw new UsageError(`\`${command}\` does not take the argument ${JSON.stringify(args[max])}.`);
    }
}
