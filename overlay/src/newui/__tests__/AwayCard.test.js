import { createI18n } from 'vue-i18n';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    dismiss: vi.fn(),
    push: vi.fn(),
    showUserDialog: vi.fn(),
    isServerAttached: vi.fn(() => true),
    settings: { enabled: true, hours: 1, setAwaySummaryEnabled: vi.fn(), setAwaySummaryHours: vi.fn() }
}));

vi.mock('../../services/awaySummary', async () => {
    const { shallowRef } = await import('vue');
    const awayCard = shallowRef(null);
    mocks.dismiss.mockImplementation(async () => {
        awayCard.value = null;
    });
    return { awayCard, dismissAwayCard: mocks.dismiss };
});
vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('../../coordinators/userCoordinator', () => ({ showUserDialog: mocks.showUserDialog }));
vi.mock('../../composables/useUserDisplay', () => ({ useUserDisplay: () => ({ userImage: () => '' }) }));
vi.mock('../../stores', () => ({ useUserStore: () => ({ cachedUsers: new Map() }) }));
vi.mock('../../shared/utils', () => ({ formatDateFilter: (time) => new Date(time).toISOString().slice(11, 16) }));
vi.mock('../../shared/utils/serverAttached', () => ({ isServerAttached: mocks.isServerAttached }));
vi.mock('../../stores/settings/awaySummary', async (original) => ({
    AWAY_SUMMARY_HOURS: (await original()).AWAY_SUMMARY_HOURS,
    useAwaySummarySettingsStore: () => mocks.settings
}));

import { awayCard } from '../../services/awaySummary';
import { setNewUi } from '../newUi';

import AwayCard from '../components/AwayCard.vue';
import AwaySummarySettings from '../components/AwaySummarySettings.vue';
import enFork from '../../localization/fork/en.json';
import enUpstream from '../../localization/en.json';

const START = Date.UTC(2026, 11, 27, 23, 10);
const HOUR = 60 * 60 * 1000;

const entry = (kind, name, more = {}) => ({
    kind,
    userId: `usr_${name}`,
    name,
    at: START + HOUR,
    count: 1,
    favorite: false,
    ...more
});
const card = (items, more = {}) => ({
    since: START,
    until: START + 9 * HOUR,
    asOf: START + 9 * HOUR,
    outages: [],
    counts: Object.fromEntries(items.map(({ kind }) => [kind, items.filter((item) => item.kind === kind).length])),
    items,
    ...more
});
const FEW = [entry('friend', 'Lumipaw'), entry('name', 'Mochi Wisp', { favorite: true, oldName: 'Mochiwisp' })];

let wrapper;
function open(component) {
    const messages = { en: { ...enUpstream, ...enFork } };
    wrapper = mount(component, {
        attachTo: document.body,
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages })] }
    });
    return wrapper;
}
const button = (name) =>
    wrapper.findAll('button').find((el) => (el.attributes('aria-label') ?? el.text()).includes(name));

beforeEach(() => {
    vi.clearAllMocks();
    setNewUi(true);
    awayCard.value = card(FEW);
});
afterEach(async () => {
    wrapper?.unmount();
    awayCard.value = null;
    await nextTick();
});

describe('the card', () => {
    it('is one folded line that never opens by itself, and moves no focus', async () => {
        open(AwayCard);
        expect(wrapper.get('section').attributes('aria-label')).toBe('While you were away');
        expect(button('While you were away').attributes('aria-expanded')).toBe('false');
        expect(wrapper.text()).toBe('While you were awayMochi Wisp has a new name, 1 more');
        expect(document.activeElement).toBe(document.body);
        awayCard.value = card([...FEW, entry('unfriend', 'Oskarvind')]);
        await nextTick();
        expect(button('While you were away').attributes('aria-expanded')).toBe('false');
    });

    it('opens on a click, and a person in it opens their profile without clearing it', async () => {
        open(AwayCard);
        await button('While you were away').trigger('click');
        expect(button('While you were away').attributes('aria-expanded')).toBe('true');
        expect(wrapper.text()).toContain('Since 23:10, 9 hours');
        expect(wrapper.find('[aria-label="Favorite"]').exists()).toBe(true);
        await button('Lumipaw').trigger('click');
        expect(mocks.showUserDialog).toHaveBeenCalledWith('usr_Lumipaw');
        expect(mocks.dismiss).not.toHaveBeenCalled();
    });

    it('goes with the cross, and the next one starts folded', async () => {
        open(AwayCard);
        await button('While you were away').trigger('click');
        await button('Dismiss on all your devices').trigger('click');
        expect(mocks.dismiss).toHaveBeenCalledOnce();
        expect(wrapper.find('section').exists()).toBe(false);
        awayCard.value = card(FEW);
        await nextTick();
        expect(button('While you were away').attributes('aria-expanded')).toBe('false');
    });

    it('has one group open at a time, and leads to the page with all of it', async () => {
        const items = [
            ...Array.from({ length: 6 }, (_, i) => entry('friend', `New ${i}`)),
            ...Array.from({ length: 2 }, (_, i) => entry('invite', `Inviter ${i}`))
        ];
        awayCard.value = card(items, { until: START + 6 * 24 * HOUR });
        open(AwayCard);
        await button('While you were away').trigger('click');
        expect(wrapper.text()).toContain('6 days');
        expect(wrapper.text()).not.toContain('New 0');
        await button('New friends').trigger('click');
        expect(wrapper.findAll('.new-ui-away__row')).toHaveLength(5);
        await button('See all 6 in Friend Log').trigger('click');
        expect(mocks.push).toHaveBeenCalledWith({ name: 'friend-log' });
        await button('Invites').trigger('click');
        expect(button('New friends').attributes('aria-expanded')).toBe('false');
        expect(wrapper.findAll('.new-ui-away__row')).toHaveLength(2);
        expect(button('See all')).toBeUndefined();
    });

    it('is nowhere with the New UI off, or with nothing to tell', async () => {
        open(AwayCard);
        setNewUi(false);
        await nextTick();
        expect(wrapper.find('section').exists()).toBe(false);
        setNewUi(true);
        awayCard.value = null;
        await nextTick();
        expect(wrapper.find('section').exists()).toBe(false);
    });
});

describe('its settings', () => {
    it('save the switch, and grey the time out while it is off', async () => {
        open(AwaySummarySettings);
        await wrapper.get('[role="switch"]').trigger('click');
        expect(mocks.settings.setAwaySummaryEnabled).toHaveBeenCalledWith(false);
        wrapper.unmount();
        mocks.settings.enabled = false;
        open(AwaySummarySettings);
        expect(wrapper.get('[role="combobox"]').attributes()).toHaveProperty('disabled');
        mocks.settings.enabled = true;
    });

    it('are not there without a server, or with the New UI off', () => {
        setNewUi(false);
        expect(open(AwaySummarySettings).text()).toBe('');
        wrapper.unmount();
        setNewUi(true);
        mocks.isServerAttached.mockReturnValueOnce(false);
        expect(open(AwaySummarySettings).text()).toBe('');
    });
});
