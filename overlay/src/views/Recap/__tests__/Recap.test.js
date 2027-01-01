import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, KeepAlive, ref } from 'vue';
import { createI18n } from 'vue-i18n';

import en from '../../../localization/en.json';
import fork from '../../../localization/fork/en.json';

const mocks = vi.hoisted(() => ({
    getRecap: vi.fn(),
    push: vi.fn(),
    showUserDialog: vi.fn(),
    showWorldDialog: vi.fn(),
    weekStartsOn: null
}));

vi.mock('../../../services/recap.js', () => ({ getRecap: mocks.getRecap }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('../../../coordinators/userCoordinator', () => ({ showUserDialog: mocks.showUserDialog }));
vi.mock('../../../coordinators/worldCoordinator', () => ({ showWorldDialog: mocks.showWorldDialog }));
vi.mock('../../../composables/useUserDisplay', () => ({
    useUserDisplay: () => ({ userImage: (user) => user?.thumbnail ?? '' })
}));
vi.mock('../../../shared/utils', () => ({ timeToText: (ms) => `${ms / 60000}m` }));
vi.mock('pinia', async (importOriginal) => ({ ...(await importOriginal()), storeToRefs: (store) => store }));
vi.mock('../../../stores', async () => {
    const { ref: r } = await import('vue');
    mocks.weekStartsOn = r(1);
    return {
        useAppearanceSettingsStore: () => ({ weekStartsOn: mocks.weekStartsOn }),
        useUserStore: () => ({ cachedUsers: new Map() })
    };
});
vi.mock('../../../newui/components/WorldCover.vue', () => ({
    default: { props: ['worldId'], template: '<i class="cover" />' }
}));

const { default: Recap } = await import('../Recap.vue');

const NOW = new Date(2026, 11, 23, 12);
const HOUR = 3600000;
const EMPTY = {
    firstRecordedAt: null,
    timeMs: 0,
    visits: 0,
    unendedVisits: 0,
    worldCount: 0,
    worlds: [],
    peopleCount: 0,
    people: [],
    newFriendCount: 0,
    newFriends: [],
    notSeenCount: 0,
    notSeen: []
};
const answer = (range, over = {}) => ({ ...EMPTY, ...range, notSeenSince: range.from, ...over });
const FULL = {
    timeMs: 5 * HOUR,
    visits: 3,
    unendedVisits: 1,
    worldCount: 1,
    worlds: [
        { worldId: 'wrld_1', worldName: 'Quiet Pier', timeMs: HOUR, visits: 2 },
        { worldId: 'wrld_2', worldName: '', timeMs: 0, visits: 1 }
    ],
    peopleCount: 1234,
    people: [
        { userId: 'usr_1', displayName: 'Ada', timeMs: HOUR, instances: 1 },
        { userId: '', displayName: 'Old Log', timeMs: 0, instances: 1 }
    ],
    newFriendCount: 52,
    newFriends: [{ userId: 'usr_2', displayName: 'Bo', since: NOW.getTime() }],
    notSeenCount: 1,
    notSeen: [{ userId: 'usr_3', displayName: 'Cy', lastSeen: new Date(2026, 9, 5).getTime(), timeMs: 0 }]
};

const isShown = ref(true);
const mounted = [];
function open() {
    isShown.value = true;
    const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, messages: { en: { ...en, ...fork } } });
    // The layout keeps its pages alive, which is what opens this one.
    const Host = defineComponent(() => () => h(KeepAlive, () => (isShown.value ? h(Recap) : null)));
    const wrapper = mount(Host, { global: { plugins: [i18n] } });
    mounted.push(wrapper);
    return wrapper;
}
const button = (wrapper, name) =>
    wrapper.findAll('button').find((item) => item.attributes('aria-label') === name || item.text().startsWith(name));
const lastRange = () => {
    const { from, to } = mocks.getRecap.mock.lastCall[0];
    return [new Date(from), new Date(to)];
};

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.clearAllMocks();
    mocks.weekStartsOn.value = 1;
    mocks.getRecap.mockImplementation(async (range) => answer(range, FULL));
});
afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    vi.useRealTimers();
});

describe('the Recap page', () => {
    it("asks for this week by this device's midnights, and shows what it is told", async () => {
        const wrapper = open();
        expect(wrapper.find('[role="status"]').exists()).toBe(true);
        await flushPromises();
        expect(mocks.getRecap).toHaveBeenCalledTimes(1);
        expect(lastRange()).toEqual([new Date(2026, 11, 21), new Date(2026, 11, 28)]);
        const text = wrapper.text();
        for (const part of ['300m', '1,234', 'Quiet Pier', '2 visits', 'Unknown world', 'Ada', 'Old Log', 'Bo', 'Cy']) {
            expect(text).toContain(part);
        }
        expect(text).toContain('and 51 more');
        expect(text).toContain('Last seen Oct 5, 2026');
        expect(text).toContain('1 visit has no recorded end');
        expect(text).toContain('Only what VRCX recorded');
        expect(text).not.toMatch(/\D0m/);
        expect(wrapper.html()).not.toContain('view.recap.');
    });

    it('says that it is preparing when there is a lot to read, and not otherwise', async () => {
        vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        let done;
        const slow = (range) => new Promise((resolve) => (done = () => resolve(answer(range, FULL))));
        mocks.getRecap.mockImplementationOnce(slow);
        const wrapper = open();
        await vi.advanceTimersByTimeAsync(500);
        expect(wrapper.text()).not.toContain('Preparing');
        await vi.advanceTimersByTimeAsync(600);
        expect(wrapper.find('[role="status"]').text()).toContain('Preparing your recap…');
        done();
        await vi.advanceTimersByTimeAsync(0);
        expect(wrapper.text()).not.toContain('Preparing');

        // Another period: the numbers before stay under it.
        mocks.getRecap.mockImplementationOnce(slow);
        await button(wrapper, 'Previous period').trigger('click');
        await vi.advanceTimersByTimeAsync(1100);
        expect(wrapper.find('[role="status"]').text()).toContain('Preparing your recap…');
        expect(wrapper.text()).toContain('Quiet Pier');
        done();
        await vi.advanceTimersByTimeAsync(5000);
        expect(wrapper.find('[role="status"]').exists()).toBe(false);
    });

    it('opens the world and the people it lists, but nobody for a name without an id', async () => {
        const wrapper = open();
        await flushPromises();
        await button(wrapper, 'Quiet Pier').trigger('click');
        expect(mocks.showWorldDialog).toHaveBeenCalledWith('wrld_1');
        await button(wrapper, 'Ada').trigger('click');
        await button(wrapper, 'Cy').trigger('click');
        expect(mocks.showUserDialog.mock.calls).toEqual([['usr_1'], ['usr_3']]);
        expect(button(wrapper, 'Old Log')).toBeUndefined();
    });

    it('steps through the periods, no further than the running one or the first record', async () => {
        mocks.getRecap.mockImplementation(async (range) =>
            answer(range, { ...FULL, firstRecordedAt: new Date(2026, 11, 10).getTime() })
        );
        const wrapper = open();
        await flushPromises();
        expect(button(wrapper, 'Next period').attributes('disabled')).toBeDefined();
        await button(wrapper, 'Previous period').trigger('click');
        await flushPromises();
        expect(lastRange()).toEqual([new Date(2026, 11, 14), new Date(2026, 11, 21)]);
        await button(wrapper, 'Previous period').trigger('click');
        await flushPromises();
        expect(button(wrapper, 'Previous period').attributes('disabled')).toBeDefined();
        expect(wrapper.text()).toContain("VRCX's records start on Dec 10, 2026");
        await button(wrapper, 'Month').trigger('click');
        await flushPromises();
        expect(lastRange()).toEqual([new Date(2026, 11, 1), new Date(2027, 0, 1)]);
        expect(button(wrapper, 'Next period').attributes('disabled')).toBeDefined();
        await button(wrapper, 'Year').trigger('click');
        await flushPromises();
        expect(lastRange()).toEqual([new Date(2026, 0, 1), new Date(2027, 0, 1)]);
        // Clicking the picked period again would clear a toggle group.
        await button(wrapper, 'Year').trigger('click');
        await flushPromises();
        expect(mocks.getRecap).toHaveBeenCalledTimes(5);
    });

    it('starts the week on the day the setting says', async () => {
        mocks.weekStartsOn.value = 0;
        open();
        await flushPromises();
        expect(lastRange()[0]).toEqual(new Date(2026, 11, 20));
    });

    it('shows the newest period asked for, whichever answer comes last', async () => {
        const answers = [];
        mocks.getRecap.mockImplementation((range) => new Promise((resolve) => answers.push([range, resolve])));
        const wrapper = open();
        await flushPromises();
        await button(wrapper, 'Previous period').trigger('click');
        const reply = ([range, resolve], name) =>
            resolve(answer(range, { ...FULL, worlds: [{ ...FULL.worlds[0], worldName: name }] }));
        reply(answers[1], 'Last week');
        reply(answers[0], 'This week');
        await flushPromises();
        expect(wrapper.text()).toContain('Last week');
        expect(wrapper.text()).not.toContain('This week');
    });

    it('reads again when it is opened again, and moves on with the clock', async () => {
        const wrapper = open();
        await flushPromises();
        isShown.value = false;
        await flushPromises();
        vi.setSystemTime(new Date(2026, 11, 29, 9));
        isShown.value = true;
        await flushPromises();
        expect(lastRange()[0]).toEqual(new Date(2026, 11, 28));
        expect(wrapper.text()).toContain('Quiet Pier');
    });

    it('says so when there is nothing, and still lists the friends not seen', async () => {
        mocks.getRecap.mockImplementation(async (range) => answer(range));
        const wrapper = open();
        await flushPromises();
        expect(wrapper.text()).toContain('VRCX recorded nothing in this period');
        expect(wrapper.text()).not.toContain('Top worlds');
        mocks.getRecap.mockImplementation(async (range) => answer(range, { notSeenCount: 1, notSeen: FULL.notSeen }));
        await button(wrapper, 'Previous period').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('VRCX recorded nothing in this period');
        expect(wrapper.text()).toContain('Cy');
    });

    it('says when it could not load, and tries again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.getRecap.mockRejectedValueOnce(new Error('offline'));
        const wrapper = open();
        await flushPromises();
        expect(wrapper.find('[role="alert"]').text()).toContain('Could not load the recap');
        await button(wrapper, 'Try again').trigger('click');
        await flushPromises();
        expect(wrapper.find('[role="alert"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('Quiet Pier');
    });
});
