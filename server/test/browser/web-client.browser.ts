/**
 * The web client as a person uses it: the real `serve` (against the fake
 * VRChat) serves the built bundle (`pnpm run prod-web`) to a real browser,
 * which signs in with a TOTP code and loads the app.
 *
 * Nothing else loads the built bundle in a browser, and two bugs only showed
 * there. A server built from unreleased code (which keeps the last release's
 * version) served that release's bundle, left on its data volume, over its
 * own: that older client read every setting as the server's `{value, version}`
 * reply, so Settings showed the language as "[object Object]" and the app
 * stopped at start with "Something went wrong: JSON.parse: unexpected
 * character at line 1 column 2". It also wrote those objects back, so the
 * database kept "[object Object]" after the right bundle was served again.
 *
 * The database here is what such a server leaves: settings of every stored
 * type a real install writes (strings, booleans, numbers, JSON arrays and
 * objects, a table layout), two keys the old client wrote back as
 * "[object Object]", and the old release's bundle installed at the server's
 * own version. Passing proves the server serves the bundle it was built
 * with, the app loads with no page error, console error, failed request or
 * "Something went wrong" toast, and Settings names a real language.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
    fakeFriend,
    prepareTemplateDatabase,
    repoRoot,
    startFakeVRChat,
    startServer,
    type FakeVRChat,
    type ServerUnderTest,
    type Template
} from '../harness/index.ts';
import { answerOffLoopbackRequests, seedSettings, serverOrigin, signIn, watchForProblems } from './session.ts';

const FRIEND = fakeFriend(1);

/** What a stale client leaves in a key it read and wrote back. */
const OBJECT_STRING = '[object Object]';

/** Settings as a real install stores them, one or more of each type the getters read. */
const STORED_SETTINGS: Record<string, string> = {
    // Seen once on the first start: a real install has dismissed it.
    VRCX_onboarding_welcome_seen: 'true',
    VRCX_ThemeMode: 'dark',
    VRCX_autoAcceptInviteRequests: 'Off',
    VRCX_bioLanguage: 'en',
    VRCX_hideNicknames: 'true',
    VRCX_sidebarGroupByInstance: 'false',
    VRCX_dtHour12: 'true',
    VRCX_tablePageSize: '50',
    VRCX_navPanelWidth: '260',
    VRCX_weekStartsOn: '0',
    VRCX_profileBackgroundOpacity: '0.7',
    VRCX_notificationTTSVoice: '0',
    VRCX_sidebarSortMethods: JSON.stringify(['Sort by Status', 'Sort Private to Bottom', 'Sort by Last Active']),
    VRCX_sidebarFavoriteGroups: '[]',
    VRCX_autoStateChangeInstanceTypes: JSON.stringify(['invite', 'private']),
    VRCX_feedTableFilters: JSON.stringify(['GPS', 'Online', 'Offline']),
    VRCX_trustColor: JSON.stringify({
        untrusted: '#CCCCCC',
        basic: '#1778FF',
        known: '#2BCF5C',
        trusted: '#FF7B42',
        veteran: '#B18FFF',
        vip: '#FF2626',
        troll: '#782F2F'
    }),
    sharedFeedFilters: JSON.stringify({
        noty: { Location: 'Off', OnPlayerJoined: 'VIP', Online: 'VIP' },
        wrist: { Location: 'On', OnPlayerJoined: 'Everyone', Online: 'Friends' },
        alarm: { Location: 'Off', OnPlayerJoined: 'Off', Online: 'Off' }
    }),
    'vrcx:table:friendLog': JSON.stringify({ sorting: [{ id: 'created_at', desc: true }], updatedAt: 1733800000000 }),
    // Written back by the stale client: the language (bug 2) and a JSON setting parsed at start (bug 1).
    VRCX_appLanguage: OBJECT_STRING,
    VRCX_tablePageSizes: OBJECT_STRING
};

function serverVersion(): string {
    const vrcx = readFileSync(path.join(repoRoot, 'vrcx', 'Version'), 'utf8').trim();
    const fork = readFileSync(path.join(repoRoot, 'server', 'VERSION'), 'utf8').trim();
    return `${vrcx.replaceAll('.', '')}.${fork}`;
}

/** A web bundle installed from the release whose version the server still carries, as the updater leaves it. */
function installStaleBundle(dataDir: string) {
    const root = path.join(dataDir, 'web-client');
    mkdirSync(path.join(root, 'current'), { recursive: true });
    writeFileSync(
        path.join(root, 'current', 'index.html'),
        '<!doctype html><title>Stale web client</title><p id="stale-web-client">An older release</p>'
    );
    writeFileSync(
        path.join(root, 'current.json'),
        JSON.stringify({
            tag: `v${serverVersion()}`,
            digest: 'sha256:0',
            asset: 'VRCX-Headless-Web.tar.gz',
            installedAt: new Date(0).toISOString()
        })
    );
}

let fake: FakeVRChat;
let template: Template;
let server: ServerUnderTest;

test.beforeAll(async () => {
    test.setTimeout(240_000);
    fake = await startFakeVRChat({ friends: [FRIEND] });
    template = await prepareTemplateDatabase(fake);
    seedSettings(template.scratch.databasePath, STORED_SETTINGS);
    installStaleBundle(template.scratch.dataDir);
    server = await startServer({ template });
});

test.afterAll(async () => {
    await server?.stop();
    server?.scratch.remove();
    template?.scratch.remove();
    await fake?.close();
});

test('signs in, loads the app with no error, and shows a real language in Settings', async ({ page, browserName }) => {
    const origin = serverOrigin(server, browserName);
    const watch = watchForProblems(page, origin);
    const unexpectedHosts: string[] = [];
    await answerOffLoopbackRequests(page, unexpectedHosts);

    await page.goto(origin);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    // The sign-in form of the bundle built with this server, not the stale one installed beside it.
    await signIn(page, server, watch);

    // Loaded: signed in to VRChat through the server, with the friend list read.
    await expect(page.getByText(FRIEND.displayName).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');

    await page.goto(`${origin}/#/settings`);
    await page.getByRole('tab', { name: 'Interface' }).click();
    const language = page.getByRole('combobox').first();
    await expect.soft(language).toHaveText(/^English \(en\)$/);
    await page.waitForLoadState('networkidle');

    // The toast fades, so an unhandled rejection is also caught as a page error below.
    await expect.soft(page.getByText('Something went wrong')).toHaveCount(0);
    expect(watch.problems).toEqual([]);
    expect(unexpectedHosts).toEqual([]);
});
