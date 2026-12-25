/** The sign-in attempt limit (`src/login-throttle.ts`), through the server's login route. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, expect, it } from 'vitest';

import { openDatabase } from '../src/db/database.ts';
import { setServerTotp } from '../src/http-auth.ts';
import { createHttpServer } from '../src/http-server.ts';
import { LOGIN_MAX_FAILURES } from '../src/login-throttle.ts';
import { generateTotpSecret } from '../src/totp.ts';
import { loginCode } from './helpers/login-code.ts';

let dir: string;
let handle: any;
let server: import('node:http').Server;
let origin: string;
let secret: string;

beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-headless-login-throttle-'));
    // On the worker, as `serve` runs it: reading the stored secret then lets other requests in.
    handle = await openDatabase({
        databasePath: path.join(dir, 'VRCX.sqlite3'),
        create: true,
        connection: 'worker'
    });
    await handle.configRepository.init();
    secret = generateTotpSecret();
    await setServerTotp(handle, secret);
    ({ server } = await createHttpServer(handle, { publicOrigin: null }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    origin = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
});

afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await handle.close();
    rmSync(dir, { recursive: true, force: true });
});

const signIn = async (code: string) =>
    (
        await fetch(`${origin}/api/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        })
    ).status;

it('counts right codes for nothing, and checks no more wrong codes sent together than the limit', async () => {
    for (let i = 0; i <= LOGIN_MAX_FAILURES; i++) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- one sign-in after another
        expect(await signIn(loginCode(secret))).toBe(200);
    }
    const statuses = await Promise.all(Array.from({ length: LOGIN_MAX_FAILURES * 3 }, () => signIn('wrong')));
    expect(statuses.filter((status) => status === 401)).toHaveLength(LOGIN_MAX_FAILURES);
    expect(statuses.filter((status) => status === 429)).toHaveLength(LOGIN_MAX_FAILURES * 2);
});
