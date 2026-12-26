import { describe, expect, it } from 'vitest';

import { copyText, relayedAct, toneOf, wordsOf } from '../notificationDetails';

describe('what a pop-up says', () => {
    it('takes a request error apart', () => {
        expect(wordsOf('error', '404 Not Found', 'Error: "World not found"\nEndpoint: "worlds/wrld_1"')).toEqual({
            title: '404 Not Found',
            line: 'World not found',
            facts: [{ name: 'Endpoint', value: 'worlds/wrld_1' }]
        });
    });

    it('takes its parts apart when only one is quoted', () => {
        expect(wordsOf('error', '404', 'Error Message: Not found: GET x\nEndpoint: "x"')).toMatchObject({
            line: 'Not found: GET x',
            facts: [{ name: 'Endpoint', value: 'x' }]
        });
    });

    it('leaves a sentence with a colon alone', () => {
        expect(wordsOf('info', 'Hint', 'Two ways: this or that').line).toBe('Two ways: this or that');
        expect(wordsOf('success', 'Saved to: C:\\pictures', '').title).toBe('Saved to: C:\\pictures');
    });

    it('splits what failed from why', () => {
        expect(wordsOf('error', 'Your change was not saved: the VRCX server could not be reached.', '')).toEqual({
            title: 'Your change was not saved',
            line: 'The VRCX server could not be reached.',
            facts: []
        });
        expect(wordsOf('warning', 'Your change may not be saved; checking later.', '').line).toBe('Checking later.');
        expect(wordsOf('error', 'Failed', '')).toEqual({ title: 'Failed', line: '', facts: [] });
    });

    it('knows what the server did on its own', () => {
        expect(relayedAct('Auto invite sent to Mika to')).toEqual({ kind: 'autoInvite', subject: 'Mika to' });
        expect(relayedAct('Auto declined friend request from Rin')).toEqual({ kind: 'autoDecline', subject: 'Rin' });
        expect(relayedAct('Status automatically changed to ask me')).toEqual({ kind: 'autoStatus', subject: 'ask me' });
        expect(relayedAct('Invite sent')).toBeNull();
    });

    it('gives an unknown type the plain look', () => {
        expect(toneOf('default')).toBe('info');
        expect(toneOf('error')).toBe('error');
    });

    it('copies all of it', () => {
        expect(copyText({ title: 'A', line: '', facts: [{ name: 'Time', value: '12:00' }] })).toBe('A\nTime: 12:00');
    });
});
