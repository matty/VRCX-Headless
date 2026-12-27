import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ followGroupEvent: vi.fn(), noteFollowing: vi.fn() }));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-sonner', () => ({ toast: {} }));
vi.mock('../../../../api', () => ({ groupRequest: mocks, queryRequest: {} }));
vi.mock('../../../../shared/utils', () => ({ formatDateFilter: () => '', hasGroupPermission: () => false }));
vi.mock('../../../../stores', () => ({
    useGalleryStore: () => ({}),
    useGroupStore: () => ({ cachedGroups: new Map() })
}));
vi.mock('../../../GroupEventTimeline/groupEvents', () => ({ noteFollowing: mocks.noteFollowing }));
vi.mock('../GroupCalendarEventDetails.vue', () => ({ default: { template: '<p />' } }));

const { default: GroupCalendarEventCard } = await import('../GroupCalendarEventCard.vue');

const event = { id: 'cal_1', ownerId: 'grp_1', title: 'Harbour Night' };

/** Presses the card's star. */
async function pressFollow() {
    const wrapper = mount(GroupCalendarEventCard, {
        props: { event, mode: 'grid', isFollowing: false },
        global: { mocks: { $t: (key) => key }, stubs: { TooltipWrapper: { template: '<div><slot /></div>' } } }
    });
    await wrapper.find('.lucide-star').element.closest('button').click();
    await flushPromises();
    return wrapper;
}

describe("following an event on a group's card", () => {
    it('tells the event timeline', async () => {
        mocks.followGroupEvent.mockImplementation(async (params) => ({ json: event, params }));
        const wrapper = await pressFollow();
        expect(mocks.noteFollowing).toHaveBeenCalledWith(event, true);
        expect(wrapper.emitted('update-following-calendar-data')).toEqual([[event]]);
    });
});
