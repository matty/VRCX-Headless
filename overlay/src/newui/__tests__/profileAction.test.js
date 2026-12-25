import { describe, expect, it } from 'vitest';

import { profileAction } from '../profileAction';

const FRIEND = { isFriend: true, canBoop: true };

describe("a profile's main button", () => {
    it.each([
        ['yourself', { isSelf: true }, 'Edit Profile'],
        ['a friend you can join', { ...FRIEND, isOnline: true, canJoin: true }, 'Join'],
        ['a friend in private', { ...FRIEND, isOnline: true }, 'Request Invite'],
        // Upstream keeps the last instance's tag for a moment after someone goes offline.
        ['an offline friend', { ...FRIEND, canJoin: true }, 'Send Boop'],
        ['an offline friend, with boops off', { isFriend: true }, undefined],
        ['someone who asked to be friends', { incomingRequest: true }, 'Accept Friend Request'],
        ['someone you asked', { outgoingRequest: true }, 'Cancel Friend Request'],
        ['a stranger', {}, 'Send Friend Request'],
        ['someone you blocked', { isBlock: true, incomingRequest: true }, undefined]
    ])('for %s', (_, person, command) => {
        expect(profileAction(person)?.command).toBe(command);
    });
});
