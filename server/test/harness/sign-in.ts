/**
 * Signing the harness's clients in. The server takes each TOTP code once, so
 * clients that connect within one 30 s step need a code each; the server
 * accepts those of the steps around now, which covers four at a time. A test
 * that connects more clients than that gets sessions signed with the server's
 * own secret, read from its scratch database, rather than waiting.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { generateTotpCode } from '../../src/totp.ts';

const STEP_MS = 30_000;
/** Steps from now, in the order to try them. Not -2, which may be too old by the time it arrives. */
const OFFSETS = [0, 1, 2, -1];

const usedSteps = new Map<string, Set<number>>();

/** The part of a server under test that signing in needs. A stand-in server has no scratch database. */
type SignInTarget = { totpSecret: string; scratch?: { databasePath: string } };

/**
 * A code `server` takes now and this process has not used, or null when they
 * are all used ({@link mintSession} then). A stand-in server takes any code.
 */
export function nextLoginCode({ totpSecret, scratch }: SignInTarget): string | null {
    if (!scratch) {
        return generateTotpCode(totpSecret);
    }
    const now = Date.now();
    const used = usedSteps.get(totpSecret) ?? new Set();
    usedSteps.set(totpSecret, used);
    const step = OFFSETS.map((offset) => Math.floor(now / STEP_MS) + offset).find((candidate) => !used.has(candidate));
    if (step === undefined) {
        return null;
    }
    used.add(step);
    return generateTotpCode(totpSecret, step * STEP_MS);
}

/** A session token as the server's `createSession` makes them (`server/src/http-auth.ts`). */
export function mintSession({ scratch }: SignInTarget): string {
    const db = new DatabaseSync(scratch.databasePath, { readOnly: true });
    let secret: string;
    try {
        const row = db.prepare("SELECT value FROM configs WHERE key = 'config:vrcx_serversessionsecret'").get();
        secret = row.value as string;
    } finally {
        db.close();
    }
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Date.now();
    const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ iat: now, exp: now + 86_400_000, jti: randomUUID() })}`;
    return `${content}.${createHmac('sha256', secret).update(content).digest('base64url')}`;
}
