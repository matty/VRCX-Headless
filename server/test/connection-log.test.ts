/** What the log says as the server's VRChat connection changes (`server/src/connection-log.ts`). */
import { nextTick } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { watchState } from '../../vrcx-patched/src/services/watchState.js';
import { wsState } from '../../vrcx-patched/src/services/websocket.js';
import { logConnectionChanges } from '../src/connection-log.ts';
import { log } from '../src/log.ts';

let lines: string[];
let stop: () => void;

beforeEach(() => {
    lines = [];
    for (const level of ['info', 'warn'] as const) {
        vi.spyOn(log, level).mockImplementation((message) => void lines.push(`${level} ${message}`));
    }
    stop = logConnectionChanges({ user: { currentUser: { id: 'usr_1', displayName: 'A', friends: ['usr_2'] } } });
});

afterEach(() => {
    stop();
    watchState.isLoggedIn = false;
    watchState.isFriendsLoaded = false;
    wsState.connected = false;
    vi.restoreAllMocks();
});

it('says each change once, and calls only a stream lost while signed in a problem', async () => {
    watchState.isLoggedIn = true;
    await nextTick();
    watchState.isFriendsLoaded = true;
    wsState.connected = true;
    await nextTick();
    wsState.connected = false;
    await nextTick();
    wsState.connected = true;
    await nextTick();
    // Signing out closes the stream too.
    watchState.isLoggedIn = false;
    wsState.connected = false;
    await nextTick();
    expect(lines).toEqual([
        'info Signed in to VRChat',
        'info Friends loaded',
        "info Connected to VRChat's event stream",
        "warn Lost VRChat's event stream; connecting again",
        "info Connected to VRChat's event stream again",
        'info Signed out of VRChat'
    ]);
});

it('says nothing once stopped', async () => {
    stop();
    watchState.isLoggedIn = true;
    await nextTick();
    expect(lines).toEqual([]);
});
