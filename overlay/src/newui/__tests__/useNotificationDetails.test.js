import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    snapshot: null,
    onList: false,
    openDialog: vi.fn(),
    showUserDialog: vi.fn(),
    showSendBoopDialog: vi.fn(),
    setEnabled: vi.fn(),
    copy: vi.fn()
}));

vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        t: (key, values) => (values ? `${key} ${Object.values(values).join('|')}` : key).replace('new_ui.popups.', '')
    })
}));
vi.mock('../../stores', () => ({
    useUserStore: () => ({
        cachedUsers: new Map([['usr_1', { id: 'usr_1', displayName: 'Mika', thumbnailUrl: 'mika.png' }]]),
        cachedUserIdsByDisplayName: new Map(),
        currentUser: { isBoopingEnabled: true },
        showSendBoopDialog: mocks.showSendBoopDialog
    }),
    useNotificationStore: () => ({
        notificationTable: {
            // Stored rows newest first, then the live one.
            data: [
                ['2026-12-02T10:00:00.000Z', 'last week'],
                ['2026-12-01T10:00:00.000Z', 'before that'],
                ['2026-12-09T10:00:00.000Z', 'can I join?']
            ].map(([created_at, requestMessage]) => ({
                type: 'requestInvite',
                senderUsername: 'Mika',
                created_at,
                details: { requestMessage }
            }))
        }
    }),
    useToolsStore: () => ({ openDialog: mocks.openDialog })
}));
vi.mock('../../stores/currentInstance', () => ({
    useCurrentInstanceStore: () => ({
        get snapshot() {
            return mocks.snapshot;
        }
    })
}));
vi.mock('../../shared/utils/tempAutoAccept', () => ({
    isTempAutoAcceptSender: () => mocks.onList,
    setTempAutoAcceptEnabled: mocks.setEnabled
}));
vi.mock('../../shared/utils/user', async (original) => ({
    findUserByDisplayName: /** @type {any} */ (await original()).findUserByDisplayName,
    userImage: (user) => user.thumbnailUrl
}));
vi.mock('../../shared/utils', () => ({ copyToClipboard: mocks.copy, formatDateFilter: () => '12:00' }));
vi.mock('../../shared/utils/discordPresence', () => ({ getStatusInfo: () => ({ statusName: 'Ask Me' }) }));
vi.mock('../../coordinators/userCoordinator', () => ({ showUserDialog: mocks.showUserDialog }));
vi.mock('../useRooms', () => ({
    useRooms: () => ({ describeRoom: () => ({ worldName: '', accessType: 'Friends+' }) })
}));

import { useNotificationDetails } from '../useNotificationDetails';

function describeToast(toast, ids = [1]) {
    const { describe: details, remember } = useNotificationDetails();
    remember(toast);
    return details(/** @type {any} */ ({ toast, ids, firstAt: 1 }));
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.onList = false;
    mocks.snapshot = {
        location: 'wrld_1:1',
        worldName: 'The Black Cat',
        gameRunning: true,
        players: [{ leftTime: 0 }, { leftTime: 0 }, { leftTime: 5 }]
    };
});

describe('what a card adds to its toast', () => {
    it('says who was invited, where to and why', () => {
        const card = describeToast({ type: 'info', title: 'Auto invite sent to Mika' });
        expect(card).toMatchObject({
            title: 'auto_invite.title Mika',
            line: 'The Black Cat, people 2',
            picture: 'mika.png',
            icon: 'send'
        });
        expect(card.facts.map((fact) => fact.value)).toEqual(['can I join?', 'auto_invite.rule', 'Friends+', '12:00']);
        card.actions[0].run();
        expect(mocks.showUserDialog).toHaveBeenCalledWith('usr_1');
        card.actions[1].run();
        expect(mocks.openDialog).toHaveBeenCalledWith('autoChangeStatus');
    });

    it('keeps the place an invite was sent to when the user moves on', () => {
        const { describe: details, remember } = useNotificationDetails();
        const toast = { type: 'info', title: 'Auto invite sent to Mika' };
        remember(toast);
        mocks.snapshot = { ...mocks.snapshot, worldName: 'The Great Pug' };
        remember(toast);
        expect(details(/** @type {any} */ ({ toast, ids: [1], firstAt: 1 })).line).toContain('The Black Cat');
    });

    it('offers to stop the temporary list when that is what sent it', () => {
        mocks.onList = true;
        const card = describeToast({ type: 'info', title: 'Auto invite sent to Mika' });
        card.actions.at(-1).run();
        expect(mocks.setEnabled).toHaveBeenCalledWith(false);
    });

    it('does with a stranger and no game what it can', () => {
        mocks.snapshot = null;
        const card = describeToast({ type: 'info', title: 'Auto invite sent to Nobody' });
        expect(card).toMatchObject({ line: 'auto_invite.line', picture: '' });
        expect(card.actions).toHaveLength(1);
        expect(describeToast({ type: 'info', title: 'Auto declined friend request from Mika' })).toMatchObject({
            line: 'auto_decline.line Mika',
            picture: 'mika.png'
        });
    });

    it('names the new status and links its rule', () => {
        const card = describeToast({ type: 'info', title: 'Status automatically changed to ask me' });
        expect(card.title).toBe('auto_status.title Ask Me');
        expect(card.actions).toHaveLength(1);
    });

    it('lets an error be copied, with how often it came', () => {
        const card = describeToast({ type: 'error', title: 'Could not save: offline' }, [1, 2, 3]);
        card.actions[0].run();
        expect(mocks.copy).toHaveBeenCalledWith(
            'Could not save\nOffline\nfact.times: fact.times_since 3|12:00',
            'copied'
        );
    });

    it('adds nothing to a plain confirmation', () => {
        expect(describeToast({ type: 'success', title: 'Copied' })).toMatchObject({ facts: [], actions: [] });
    });

    it('shows how far a slow change has got', () => {
        const saving = { waiting: 1, attempt: 4, waitedMs: 15000, limitMs: 60000 };
        const card = describeToast({ type: 'loading', title: 'Saving your change', saving });
        expect(card).toMatchObject({ title: 'saving.title', line: 'saving.line 4', progress: 0.25 });
        expect(describeToast({ type: 'loading', title: 'x', saving: { ...saving, waiting: 2 } }).title).toBe(
            'saving.title_many 2'
        );
        // The same toast, now its outcome.
        expect(describeToast({ type: 'success', title: 'Your change was saved.', saving }).progress).toBeNull();
    });

    it("answers a boop through VRChat's own boop dialog", () => {
        const boop = { id: 'not_1', senderUserId: 'usr_1' };
        const card = describeToast({ type: 'default', title: 'Mika', description: 'booped you', boop });
        expect(card).toMatchObject({ boop, title: 'Mika', line: 'booped you', picture: 'mika.png' });
        card.reply.run();
        expect(mocks.showSendBoopDialog).toHaveBeenCalledWith('usr_1');
    });
});
