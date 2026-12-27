import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, KeepAlive, ref } from 'vue';
import { createI18n } from 'vue-i18n';

import en from '../../../localization/en.json';
import fork from '../../../localization/fork/en.json';

const mocks = vi.hoisted(() => ({
    loadGroupEvents: vi.fn(),
    setFollowing: vi.fn(),
    push: vi.fn(),
    showGroupDialog: vi.fn(),
    getBool: vi.fn(),
    setBool: vi.fn(),
    copyToClipboard: vi.fn(),
    revision: null
}));

vi.mock('../../../api', () => ({ groupRequest: {} }));
vi.mock('../../../queries', () => ({
    queryClient: { invalidateQueries: async () => {} },
    queryKeys: { groupCalendarEvent: () => [] }
}));
vi.mock('../../../services/request', () => ({ processBulk: vi.fn() }));
vi.mock('../groupEvents', async (importOriginal) => ({
    ...(await importOriginal()),
    loadGroupEvents: mocks.loadGroupEvents,
    setFollowing: mocks.setFollowing
}));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('../../../coordinators/groupCoordinator', () => ({ showGroupDialog: mocks.showGroupDialog }));
vi.mock('../../../plugins/i18n', () => ({ i18n: { global: { t: (key) => key } } }));
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('../../../services/config', () => ({ default: { getBool: mocks.getBool, setBool: mocks.setBool } }));
vi.mock('../../../shared/utils', () => ({
    convertFileUrlToImageUrl: (url) => url,
    copyToClipboard: mocks.copyToClipboard,
    formatDateFilter: (value) => new Date(value).toTimeString().slice(0, 5)
}));
vi.mock('pinia', async (importOriginal) => ({ ...(await importOriginal()), storeToRefs: (store) => store }));
vi.mock('../../../stores', async () => {
    const { ref: r } = await import('vue');
    mocks.revision = r(0);
    return {
        useGroupStore: () => ({
            groupEventRevision: mocks.revision,
            cachedGroups: new Map(),
            currentUserGroups: new Map([['grp_1', { name: 'Fixture Club' }]])
        })
    };
});
vi.mock('../../Tools/components/GroupCalendarEventDetails.vue', () => ({
    default: { props: ['event'], template: '<p>{{ event.description }}</p>' }
}));

const { monthsOf, noteFollowing } = await import('../groupEvents');
const { default: GroupEventTimeline } = await import('../GroupEventTimeline.vue');
const { default: TimelineWidgetHeader } = await import('../TimelineWidgetHeader.vue');

const NOW = new Date(2026, 11, 26, 20);
const event = (id, title, day, hour, over = {}) => ({
    id,
    title,
    ownerId: 'grp_1',
    category: 'music',
    description: `About ${title}`,
    startsAt: new Date(2026, 11, day, hour).toISOString(),
    endsAt: new Date(2026, 11, day, hour + 2).toISOString(),
    ...over
});
const EVENTS = [
    event('live', 'Harbour Night', 26, 19),
    event('next', 'Garden Quiz', 27, 18, { category: 'gaming', ownerId: 'grp_2', ownerName: 'Quiz People' }),
    event('later', 'New Year Walk', 31, 20),
    event('gone', 'Old Party', 20, 18)
];
const answer = (over = {}) => ({ events: EVENTS, followedIds: new Set(['next']), hasFailed: false, ...over });

const isShown = ref(true);
const mounted = [];
/** @param {import('vue').Component} [page] */
async function open(page) {
    isShown.value = true;
    const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, messages: { en: { ...en, ...fork } } });
    // Fork strings are laid over upstream's; `view` is in both.
    i18n.global.mergeLocaleMessage('en', en);
    i18n.global.mergeLocaleMessage('en', fork);
    const Host = defineComponent(
        () => () => h(KeepAlive, () => (isShown.value ? h(page ?? GroupEventTimeline) : null))
    );
    const wrapper = mount(Host, { attachTo: document.body, global: { plugins: [i18n] } });
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}
const titles = (wrapper) => wrapper.findAll('[data-event-block]').map((item) => item.attributes('data-event-id'));
const button = (wrapper, name) =>
    wrapper.findAll('button').find((item) => item.attributes('aria-label') === name || item.text().startsWith(name));
const sheet = () => document.querySelector('[data-slot="sheet-content"]');
const sheetButton = (name) => [...sheet().querySelectorAll('button')].find((item) => item.textContent.includes(name));
/** Scrolls by days, and waits until what is there now has been asked for. */
async function scrollDays(wrapper, count) {
    const scroller = wrapper.find('.event-timeline');
    scroller.element.scrollLeft += count * 24 * 60 * 2.4;
    await scroller.trigger('scroll');
    vi.advanceTimersByTime(300);
    await flushPromises();
}
const lastRange = () => mocks.loadGroupEvents.mock.lastCall[0];

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.clearAllMocks();
    // jsdom has no layout: a scroller of 1000 px, about seven hours at the first zoom.
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    Element.prototype.scrollTo = vi.fn(function scrollTo({ left, top }) {
        Object.assign(this, { scrollLeft: left, scrollTop: top });
    });
    Element.prototype.scrollBy = function scrollBy({ left }) {
        this.scrollLeft += left;
        this.dispatchEvent(new Event('scroll'));
    };
    mocks.revision.value = 0;
    mocks.getBool.mockResolvedValue(false);
    mocks.loadGroupEvents.mockImplementation(async () => answer());
    mocks.setFollowing.mockResolvedValue(undefined);
});
afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    delete Element.prototype.scrollTo;
    delete Element.prototype.scrollBy;
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('the event timeline page', () => {
    it('opens at now, with the events around it, their group and the followed one on top', async () => {
        const wrapper = await open();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(1);
        // Later ones are there too, but not drawn before they are near.
        expect(titles(wrapper)).toEqual(['live', 'next']);
        const text = wrapper.text();
        for (const part of ['Harbour Night', 'Fixture Club', 'Quiz People', 'Sat, Dec 26', 'Now 20:00', 'Music']) {
            expect(text).toContain(part);
        }
        expect(text).toMatch(/Dec 26\s–\s27, 2026/);
        expect(wrapper.find('[data-now-line]').exists()).toBe(true);
        expect(wrapper.find('[data-event-id="live"]').attributes('aria-label')).toContain('On now');
        expect(wrapper.find('[data-event-id="next"]').attributes('aria-label')).toContain('Following');
        expect(wrapper.html()).not.toContain('view.group_event_timeline.');
    });

    it('scrolls on through the months, asking for each when it is reached, and back to now', async () => {
        const wrapper = await open();
        await scrollDays(wrapper, 5);
        expect(titles(wrapper)).toEqual(['later']);
        expect(monthsOf(lastRange())).toEqual(['2026-12', '2027-01']);
        await scrollDays(wrapper, 60);
        expect(monthsOf(lastRange())).toEqual(['2027-02', '2027-03']);
        expect(wrapper.text()).toMatch(/Mar 1\s–\s2, 2027/);
        await button(wrapper, 'Now').trigger('click');
        vi.advanceTimersByTime(300);
        await flushPromises();
        expect(titles(wrapper)).toEqual(['live', 'next']);
        await button(wrapper, 'Earlier').trigger('click');
        await flushPromises();
        expect(wrapper.text()).not.toMatch(/Dec 26\s–\s27, 2026/);
    });

    it('does not ask for months that are only passed', async () => {
        const wrapper = await open();
        const scroller = wrapper.find('.event-timeline');
        for (let month = 0; month < 5; month++) {
            scroller.element.scrollLeft += 30 * 24 * 60 * 2.4;
            await scroller.trigger('scroll');
            await flushPromises();
        }
        vi.advanceTimersByTime(300);
        await flushPromises();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(2);
        expect(monthsOf(lastRange())).toEqual(['2027-05']);
    });

    it('opens at now, and later where it was left', async () => {
        const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(0);
        const wrapper = await open();
        const reopen = async () => {
            isShown.value = false;
            await flushPromises();
            Element.prototype.scrollTo.mockClear();
            isShown.value = true;
            await flushPromises();
            return Element.prototype.scrollTo.mock.lastCall[0];
        };
        const atNow = Element.prototype.scrollTo.mock.lastCall[0];
        expect(atNow.left).toBeGreaterThan(0);
        // Hidden before it had a size, as when signing in redirects.
        expect(await reopen()).toEqual(atNow);
        clientWidth.mockReturnValue(1000);

        const scroller = wrapper.find('.event-timeline');
        scroller.element.scrollLeft = 321;
        await scroller.trigger('scroll');
        expect(await reopen()).toEqual({ left: 321, top: 0 });

        isShown.value = false;
        await flushPromises();
        scroller.element.scrollLeft = 0;
        scroller.element.dispatchEvent(new Event('scroll'));
        expect(await reopen()).toEqual({ left: 321, top: 0 });

        // Left at now, it is at now again hours later.
        await button(wrapper, 'Now').trigger('click');
        const before = scroller.element.scrollLeft;
        vi.setSystemTime(new Date(2026, 11, 28, 9));
        expect((await reopen()).left).toBe(before + 37 * 60 * 2.4);
    });

    it('changes how much time fits, and keeps a zoom picked', async () => {
        const wrapper = await open();
        const width = () => Number.parseFloat(wrapper.find('.event-timeline > div').element.style.width);
        const atFirst = width();
        await button(wrapper, '15m').trigger('click');
        expect(width()).toBeGreaterThan(atFirst);
        const zoomed = width();
        await button(wrapper, '15m').trigger('click');
        expect(width()).toBe(zoomed);
    });

    it('filters by words, by category and by what you follow', async () => {
        const wrapper = await open();
        await wrapper.find('input').setValue('quiz people');
        expect(titles(wrapper)).toEqual(['next']);
        await wrapper.find('input').setValue('nothing like it');
        expect(wrapper.text()).toContain('No event matches');
        await button(wrapper, 'Clear filters').trigger('click');
        expect(wrapper.text()).not.toContain('No event matches');
        await button(wrapper, 'Music').trigger('click');
        expect(titles(wrapper)).toEqual(['live']);
        await button(wrapper, 'Music').trigger('click');
        await wrapper.find('#event-timeline-followed').trigger('click');
        expect(titles(wrapper)).toEqual(['next']);
    });

    it('goes to the nearest event that matches when none is in view', async () => {
        const wrapper = await open();
        await wrapper.find('input').setValue('new year');
        await flushPromises();
        expect(titles(wrapper)).toEqual(['later']);
    });

    it('shows who plays when, under the event and in its sheet', async () => {
        const at = (hour) => new Date(2026, 11, 26, hour).toISOString().slice(11, 16);
        const description = `${at(19)} UTC - First Fox - House\n${at(20)} UTC - Second Fox`;
        const endsAt = new Date(2026, 11, 27).toISOString();
        mocks.loadGroupEvents.mockResolvedValue(
            answer({ events: [event('live', 'Harbour Night', 26, 19, { description, endsAt })] })
        );
        const wrapper = await open();
        const shown = () => wrapper.findAll('[data-set]').map((set) => set.text());
        expect(shown()).toEqual(['First Fox · House', 'Second Fox']);
        expect(wrapper.find('[data-set][data-now]').text()).toBe('Second Fox');
        await wrapper.find('[data-event-id="live"]').trigger('click');
        await flushPromises();
        expect([...sheet().querySelectorAll('ol li')].map((item) => item.textContent)).toEqual([
            '19:00First FoxHouse',
            '20:00Second Fox'
        ]);
        expect(sheet().querySelector('[aria-current]').textContent).toContain('Second Fox');
        // Too narrow to read them.
        await button(wrapper, '6h').trigger('click');
        expect(shown()).toEqual([]);
    });

    it("shares the Group Calendar's setting for featured events", async () => {
        const wrapper = await open();
        expect(mocks.loadGroupEvents.mock.lastCall[1].withFeatured).toBe(false);
        await wrapper.find('#event-timeline-featured').trigger('click');
        await flushPromises();
        expect(mocks.setBool).toHaveBeenCalledWith('VRCX_groupCalendarShowFeaturedEvents', true);
        expect(mocks.loadGroupEvents.mock.lastCall[1].withFeatured).toBe(true);
    });

    it('shows the stored choice again when it could not be saved', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.setBool.mockRejectedValueOnce(new Error('offline'));
        const wrapper = await open();
        await wrapper.find('#event-timeline-featured').trigger('click');
        await flushPromises();
        expect(wrapper.find('#event-timeline-featured').attributes('aria-checked')).toBe('false');
        expect(mocks.loadGroupEvents.mock.lastCall[1].withFeatured).toBe(false);
    });

    it('opens an event, from which its group can be opened and the event followed', async () => {
        const wrapper = await open();
        await wrapper.find('[data-event-id="live"]').trigger('click');
        await flushPromises();
        expect(sheet().textContent).toContain('About Harbour Night');
        sheetButton('Copy link').click();
        expect(mocks.copyToClipboard.mock.lastCall[0]).toBe('https://vrchat.com/home/group/grp_1/calendar/live');
        mocks.loadGroupEvents.mockResolvedValue(answer({ followedIds: new Set(['live', 'next']) }));
        sheetButton('Follow').click();
        await flushPromises();
        expect(mocks.setFollowing).toHaveBeenCalledWith(EVENTS[0], true);
        expect(sheetButton('Following').getAttribute('aria-pressed')).toBe('true');
        sheetButton('Fixture Club').click();
        await flushPromises();
        expect(mocks.showGroupDialog).toHaveBeenCalledWith('grp_1');
        expect(sheet()?.dataset.state ?? 'closed').toBe('closed');
    });

    it('does not open the event a drag ends on', async () => {
        const wrapper = await open();
        const block = wrapper.find('[data-event-id="live"]');
        block.element.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0, clientX: 100 })
        );
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40 }));
        window.dispatchEvent(new PointerEvent('pointerup'));
        await block.trigger('click');
        expect(sheet()).toBeNull();
        await block.trigger('click');
        expect(sheet()).not.toBeNull();
    });

    it('opens an event with the keyboard after a drag that ended outside the timeline', async () => {
        const wrapper = await open();
        const block = wrapper.find('[data-event-id="live"]');
        block.element.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0, clientX: 100 })
        );
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40 }));
        window.dispatchEvent(new PointerEvent('pointerup'));
        vi.advanceTimersByTime(1);
        await block.trigger('click');
        expect(sheet()).not.toBeNull();
    });

    it('does not say that days are empty before it has asked for them', async () => {
        const wrapper = await open();
        const scroller = wrapper.find('.event-timeline');
        scroller.element.scrollLeft += 60 * 24 * 60 * 2.4;
        await scroller.trigger('scroll');
        await flushPromises();
        expect(wrapper.text()).not.toContain('Your groups have no events');
        expect(wrapper.find('output').exists()).toBe(true);
        vi.advanceTimersByTime(300);
        await flushPromises();
        expect(wrapper.text()).toContain('Your groups have no events');
    });

    it('tries a picture that failed again with a refresh', async () => {
        const long = event('live', 'Harbour Night', 26, 19, { imageUrl: 'https://example.com/a.png' });
        mocks.loadGroupEvents.mockResolvedValue(answer({ events: [long] }));
        const wrapper = await open();
        await wrapper.find('[data-event-block] img').trigger('error');
        expect(wrapper.find('[data-event-block] img').exists()).toBe(false);
        await button(wrapper, 'Refresh').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-event-block] img').exists()).toBe(true);
    });

    it('opens an event that has no end', async () => {
        const endless = event('live', 'Harbour Night', 26, 19, { endsAt: null });
        mocks.loadGroupEvents.mockResolvedValue(answer({ events: [endless] }));
        const wrapper = await open();
        await wrapper.find('[data-event-id="live"]').trigger('click');
        expect(sheet().textContent).toContain('19:00');
    });

    it('shows the open event as it is after an edit', async () => {
        const wrapper = await open();
        await wrapper.find('[data-event-id="live"]').trigger('click');
        mocks.loadGroupEvents.mockResolvedValue(answer({ events: [{ ...EVENTS[0], title: 'Harbour Day' }] }));
        mocks.revision.value++;
        await flushPromises();
        expect(sheet().textContent).toContain('Harbour Day');
    });

    it('says when events are missing, keeps what there is, and tries again', async () => {
        mocks.loadGroupEvents.mockResolvedValueOnce(answer({ events: [], hasFailed: true }));
        const wrapper = await open();
        expect(wrapper.find('[role="alert"]').text()).toContain('Some events could not be loaded');
        expect(wrapper.text()).not.toContain('Your groups have no events');
        await button(wrapper, 'Try again').trigger('click');
        await flushPromises();
        expect(wrapper.find('[role="alert"]').exists()).toBe(false);
        expect(titles(wrapper)).toHaveLength(2);
    });

    it('shows the newest days asked for, whichever answer comes last', async () => {
        const wrapper = await open();
        const answers = [];
        mocks.loadGroupEvents.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
        await scrollDays(wrapper, 40);
        await scrollDays(wrapper, -40);
        answers[1](answer());
        answers[0](answer({ events: [] }));
        await flushPromises();
        expect(titles(wrapper)).toHaveLength(2);
        // Asked once more, to take in what came late.
        answers[2](answer());
        await flushPromises();
        expect(wrapper.find('[aria-busy="true"]').exists()).toBe(false);
    });

    it('takes in a month that was scrolled past before it had loaded', async () => {
        const wrapper = await open();
        const answers = [];
        mocks.loadGroupEvents.mockImplementationOnce(() => new Promise((resolve) => answers.push(resolve)));
        await scrollDays(wrapper, 40);
        await scrollDays(wrapper, -40);
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(3);
        answers[0](answer({ events: [] }));
        await flushPromises();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(4);
        expect(titles(wrapper)).toHaveLength(2);
    });

    it('finds events of months further away, and says when those in view have none', async () => {
        const wrapper = await open();
        await scrollDays(wrapper, 90);
        expect(titles(wrapper)).toEqual([]);
        expect(wrapper.text()).toContain(fork.view.group_event_timeline.empty);
        await wrapper.find('input').setValue('new year');
        await flushPromises();
        expect(titles(wrapper)).toEqual(['later']);
    });

    it('loads again after an event was edited, and when it is opened again', async () => {
        await open();
        mocks.revision.value = 1;
        await flushPromises();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(2);
        isShown.value = false;
        await flushPromises();
        isShown.value = true;
        await flushPromises();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(3);
    });

    it('shows an event followed in the group dialog at once', async () => {
        const wrapper = await open();
        mocks.loadGroupEvents.mockResolvedValue(answer({ followedIds: new Set(['live', 'next']) }));
        noteFollowing(EVENTS[0], true);
        await flushPromises();
        expect(wrapper.find('[data-event-id="live"]').attributes('aria-label')).toContain('Following');
    });

    it('shows every event when the set times of one cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        // What a mistake in the reader would do.
        const broken = {
            toString: () => 'x',
            toLowerCase: () => 'x',
            split() {
                throw new RangeError('Invalid time zone specified');
            }
        };
        mocks.loadGroupEvents.mockResolvedValue(answer({ events: [{ ...EVENTS[0], description: broken }, EVENTS[1]] }));
        expect(titles(await open())).toEqual(['live', 'next']);
    });

    it('asks for the events also when the setting for featured ones cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.getBool.mockRejectedValue(new Error('offline'));
        mocks.loadGroupEvents.mockResolvedValueOnce(answer({ events: [], hasFailed: true }));
        const wrapper = await open();
        expect(wrapper.find('[role="alert"]').text()).toContain('Some events could not be loaded');
        await button(wrapper, 'Try again').trigger('click');
        await flushPromises();
        expect(titles(wrapper)).toHaveLength(2);
    });

    it('moves the now line with the clock, but not while another page is open', async () => {
        const wrapper = await open();
        vi.advanceTimersByTime(60_000);
        await flushPromises();
        expect(wrapper.text()).toContain('Now 20:01');
        isShown.value = false;
        await flushPromises();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('the event timeline as a dashboard widget', () => {
    const config = ref({});
    const isOnDashboard = ref(true);
    const configUpdater = vi.fn((value) => {
        config.value = value;
    });
    /** Like a dashboard: the page that is kept alive has the widget somewhere in it. */
    const Dashboard = defineComponent({
        setup: () => () =>
            h('main', isOnDashboard.value ? [h(GroupEventTimeline, { config: config.value, configUpdater })] : [])
    });
    const header = (wrapper) => wrapper.findComponent(TimelineWidgetHeader);
    const lastOptions = () => mocks.loadGroupEvents.mock.lastCall[1];

    beforeEach(() => {
        config.value = { zoom: '1h', onlyFollowed: false, withFeatured: false };
        isOnDashboard.value = true;
    });

    it('shows the events around now, asked for once, without the toolbars of the page', async () => {
        const wrapper = await open(Dashboard);
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(1);
        expect(titles(wrapper)).toEqual(['live', 'next']);
        expect(wrapper.find('input').exists()).toBe(false);
        expect(wrapper.text()).not.toContain('Tools');
        await wrapper.find('[data-event-id="live"]').trigger('click');
        await flushPromises();
        expect(sheet().textContent).toContain('Harbour Night');
    });

    it('loads also when it is added while the dashboard is open, and its clock runs', async () => {
        isOnDashboard.value = false;
        const wrapper = await open(Dashboard);
        isOnDashboard.value = true;
        await flushPromises();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(1);
        expect(wrapper.text()).toContain('Now 20:00');
        vi.advanceTimersByTime(60_000);
        await flushPromises();
        expect(wrapper.text()).toContain('Now 20:01');
    });

    it('loads again when the dashboard is opened again, and is quiet while it is not', async () => {
        const wrapper = await open(Dashboard);
        isShown.value = false;
        await flushPromises();
        expect(vi.getTimerCount()).toBe(0);
        isShown.value = true;
        await flushPromises();
        expect(mocks.loadGroupEvents).toHaveBeenCalledTimes(2);
        mounted.splice(0);
        wrapper.unmount();
        // The end of a drag waits for a moment.
        vi.advanceTimersByTime(0);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("starts with the panel's own choices, not with the setting of the page", async () => {
        mocks.getBool.mockResolvedValue(true);
        config.value = { zoom: '3h', onlyFollowed: true, withFeatured: false };
        const wrapper = await open(Dashboard);
        expect(header(wrapper).props('zoom')).toBe('3h');
        expect(titles(wrapper)).toEqual(['next']);
        expect(lastOptions()).toMatchObject({ withFeatured: false });
        expect(mocks.getBool).not.toHaveBeenCalled();
    });

    it('has a menu of options, each kept in its panel and gone by', async () => {
        const featured = event('featured', 'Open Showcase', 26, 21, { ownerId: 'grp_3', ownerName: 'Showcase' });
        mocks.loadGroupEvents.mockImplementation(async (_, { withFeatured }) =>
            answer({ events: withFeatured ? [...EVENTS, featured] : EVENTS })
        );
        const options = () => [...document.querySelectorAll('[role^="menuitem"]')];
        const option = (name) => options().find((item) => item.textContent.trim() === name);
        const chosen = () =>
            options()
                .filter((item) => item.getAttribute('aria-checked') === 'true')
                .map((item) => item.textContent.trim());
        const pick = async (name) => {
            option(name).click();
            await flushPromises();
        };

        const wrapper = await open(Dashboard);
        await button(wrapper, 'Widget options').trigger('keydown', { key: 'Enter' });
        await flushPromises();
        expect(chosen()).toEqual(['1h']);

        await pick('6h');
        expect(config.value).toEqual({ zoom: '6h', onlyFollowed: false, withFeatured: false });
        expect(header(wrapper).props('zoom')).toBe('6h');
        expect(lastOptions()).toMatchObject({ withFeatured: false });

        await pick('Featured Events');
        expect(config.value).toEqual({ zoom: '6h', onlyFollowed: false, withFeatured: true });
        expect(lastOptions()).toMatchObject({ withFeatured: true });
        expect(titles(wrapper)).toContain('featured');
        // The page's own setting is not touched.
        expect(mocks.setBool).not.toHaveBeenCalled();

        await pick('Only events I follow');
        expect(config.value).toEqual({ zoom: '6h', onlyFollowed: true, withFeatured: true });
        expect(titles(wrapper)).toEqual(['next']);
        // It stays open for the next choice, and says what is chosen.
        expect(chosen()).toEqual(['6h', 'Only events I follow', 'Featured Events']);

        await pick('Only events I follow');
        await pick('Featured Events');
        expect(config.value).toEqual({ zoom: '6h', onlyFollowed: false, withFeatured: false });
        expect(titles(wrapper)).not.toContain('featured');
    });

    it('can show every event again when none is followed', async () => {
        mocks.loadGroupEvents.mockImplementation(async () => answer({ followedIds: new Set() }));
        config.value = { zoom: '1h', onlyFollowed: true, withFeatured: false };
        const wrapper = await open(Dashboard);
        expect(titles(wrapper)).toEqual([]);
        await button(wrapper, 'Clear filters').trigger('click');
        await flushPromises();
        expect(config.value.onlyFollowed).toBe(false);
        expect(titles(wrapper)).toEqual(['live', 'next']);
    });

    it('goes back to now and asks again from its header, which leads to the page', async () => {
        const wrapper = await open(Dashboard);
        await scrollDays(wrapper, 5);
        expect(titles(wrapper)).toContain('later');
        await button(wrapper, 'Now').trigger('click');
        await flushPromises();
        expect(titles(wrapper)).toEqual(['live', 'next']);
        await button(wrapper, 'Refresh').trigger('click');
        expect(lastOptions()).toMatchObject({ isForced: true });
        await wrapper.find('.cursor-pointer').trigger('click');
        expect(mocks.push).toHaveBeenCalledWith({ name: 'group-event-timeline' });
    });
});
