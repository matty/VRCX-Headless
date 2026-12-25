/** The check that keeps an older server off a database a newer one has migrated. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, expect, it } from 'vitest';

import { assertDatabaseNotNewer } from '../../src/db/newer-schema.ts';

let dir: string;
let file: string;

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'vrcx-newer-schema-'));
    file = path.join(dir, 'VRCX.sqlite3');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function databaseAt(version: string | null) {
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE configs (`key` TEXT PRIMARY KEY, `value` TEXT)');
    if (version !== null) {
        db.prepare('INSERT INTO configs VALUES (?, ?)').run('config:vrcx_databaseversion', version);
    }
    db.close();
}

const check = () => assertDatabaseNotNewer(file, { targetVersion: 18 });

it.each([['17'], ['18'], [null], ['not a number']])('lets version %j through', (version) => {
    databaseAt(version);
    expect(check).not.toThrow();
});

it('refuses a newer one, saying both ways out', () => {
    databaseAt('19');
    expect(check).toThrow(/at schema version 19, .* up to 18\. .*Update the server, or restore a start-up backup/);
});

it('leaves a file it cannot read, or an empty one, to what opens it', () => {
    writeFileSync(file, 'not a database'.repeat(100));
    expect(check).not.toThrow();
    writeFileSync(file, '');
    expect(check).not.toThrow();
});
