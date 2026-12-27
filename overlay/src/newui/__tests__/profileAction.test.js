import { describe, expect, it } from 'vitest';

import { ASK_MS, inviteActions, openInviteRequests, profileAction } from '../profileAction';

const FRIEND = { isFriend: true, canBoop: true };

describe("a profile's main button", () => {
    it.each([
        ['yourself', { isSelf: true }, 'Edit Profile'],
        ['an online friend, who has invite buttons', { ...FRIEND, isOnline: true }, undefined],
        ['an offline friend', FRIEND, 'Send Boop'],
        ['an offline friend, with boops off', { isFriend: true }, undefined],
        ['someone who asked to be friends', { incomingRequest: true }, 'Accept Friend Request'],
        ['someone you asked', { outgoingRequest: true }, 'Cancel Friend Request'],
        ['a stranger', {}, 'Send Friend Request'],
        ['someone you blocked', { isBlock: true, incomingRequest: true }, undefined]
    ])('for %s', (_, person, command) => {
        expect(profileAction(person)?.command).toBe(command);
    });
});

describe('the invite buttons of an online friend', () => {
    const HOSTING = { isGameRunning: true, canInvite: true };
    it.each([
        ['game closed, joinable', { canJoin: true }, ['Join']],
        ['game closed, private', {}, ['Request Invite']],
        ['game closed, they asked', { askedForInvite: true }, ['Request Invite']],
        ['joinable', { ...HOSTING, canJoin: true }, ['Join', 'Invite']],
        ['private', HOSTING, ['Request Invite', 'Invite']],
        ['they asked', { ...HOSTING, askedForInvite: true }, ['Invite', 'Request Invite']],
        [
            'they asked and were invited',
            { ...HOSTING, askedForInvite: true, sent: ['Invite'] },
            ['Request Invite', 'Invite']
        ],
        ['in your instance', { ...HOSTING, canJoin: true, isHere: true }, []]
    ])('%s', (_, friend, commands) => {
        expect(inviteActions(friend).map(({ command }) => command)).toEqual(commands);
    });

    it('turns the invite off where you cannot invite, even for someone who asked', () => {
        const [main, other] = inviteActions({ isGameRunning: true, canInvite: false, askedForInvite: true });
        expect(main).toEqual({ command: 'Request Invite', isSent: false, isOff: false });
        expect(other).toEqual({ command: 'Invite', isSent: false, isOff: true });
    });

    it('says what was sent', () => {
        expect(inviteActions({ ...HOSTING, sent: ['Request Invite'] }).map(({ isSent }) => isSent)).toEqual([
            true,
            false
        ]);
    });
});

describe('open requests for an invite', () => {
    const now = Date.parse('2026-01-01T12:00:00Z');
    const at = (ms) => new Date(now - ms).toISOString();
    it("keeps each person's latest, not the answered, the old or other kinds", () => {
        const requests = openInviteRequests(
            [
                { id: 'new', type: 'requestInvite', senderUserId: 'a', created_at: at(1000) },
                { id: 'older', type: 'requestInvite', senderUserId: 'a', created_at: at(2000) },
                { id: 'answered', type: 'requestInvite', senderUserId: 'b', created_at: at(1000), $isExpired: true },
                { id: 'old', type: 'requestInvite', senderUserId: 'c', created_at: at(ASK_MS) },
                { id: 'invite', type: 'invite', senderUserId: 'd', created_at: at(1000) }
            ],
            now
        );
        expect([...requests].map(([user, { id }]) => [user, id])).toEqual([['a', 'new']]);
    });
});
