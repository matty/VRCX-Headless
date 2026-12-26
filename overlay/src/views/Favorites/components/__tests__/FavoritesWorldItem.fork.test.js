import { defineComponent, h, nextTick, onMounted, watch } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';

const dialog = vi.hoisted(() => ({ mounted: 0, tags: [] }));

vi.mock('pinia', async (importOriginal) => ({
    ...(await importOriginal()),
    storeToRefs: (store) => store
}));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

vi.mock('../../../../stores', () => ({
    useFavoriteStore: () => ({ showFavoriteDialog: vi.fn() }),
    useInviteStore: () => ({ canOpenInstanceInGame: false }),
    useLocationStore: () => ({ lastLocation: {} })
}));

vi.mock('../../../../api', () => ({ favoriteRequest: { deleteFavorite: vi.fn() } }));
vi.mock('../../../../coordinators/favoriteCoordinator', () => ({ removeLocalWorldFavorite: vi.fn() }));
vi.mock('../../../../coordinators/inviteCoordinator', () => ({ runNewInstanceSelfInviteFlow: vi.fn() }));
vi.mock('../../../../coordinators/worldCoordinator', () => ({ showWorldDialog: vi.fn() }));

vi.mock('../../../../components/WorldActionMenuItems.vue', () => ({
    default: { name: 'WorldActionMenuItems', props: ['onNewInstance'], template: '<div />' }
}));

// Like the real dialog, it opens only when its tag changes after it was created.
vi.mock('../../../../components/dialogs/NewInstanceDialog/NewInstanceDialog.vue', () => ({
    default: defineComponent({
        props: ['newInstanceDialogLocationTag', 'lastLocation'],
        setup(props) {
            onMounted(() => dialog.mounted++);
            watch(
                () => props.newInstanceDialogLocationTag,
                (tag) => dialog.tags.push(tag)
            );
            return () => h('div', { 'data-testid': 'new-instance-dialog' });
        }
    })
}));

const slotOnly = vi.hoisted(
    () => (names) => Object.fromEntries(names.map((name) => [name, { template: '<div><slot /></div>' }]))
);
vi.mock('@/components/ui/item', () =>
    slotOnly(['Item', 'ItemActions', 'ItemContent', 'ItemDescription', 'ItemMedia', 'ItemTitle'])
);
vi.mock('@/components/ui/avatar', () => slotOnly(['Avatar', 'AvatarFallback', 'AvatarImage']));
vi.mock('@/components/ui/button', () => slotOnly(['Button']));
vi.mock('@/components/ui/checkbox', () => slotOnly(['Checkbox']));
vi.mock('@/components/ui/context-menu', () =>
    slotOnly(['ContextMenu', 'ContextMenuContent', 'ContextMenuItem', 'ContextMenuSeparator', 'ContextMenuTrigger'])
);
vi.mock('@/components/ui/dropdown-menu', () =>
    slotOnly([
        'DropdownMenu',
        'DropdownMenuContent',
        'DropdownMenuItem',
        'DropdownMenuSeparator',
        'DropdownMenuTrigger'
    ])
);

import FavoritesWorldItem from '../FavoritesWorldItem.vue';

describe('FavoritesWorldItem New Instance dialog', () => {
    beforeEach(() => {
        dialog.mounted = 0;
        dialog.tags = [];
    });

    it('is created on first use, opens, and is kept for the next use', async () => {
        const wrapper = mount(FavoritesWorldItem, {
            props: { favorite: { id: 'wrld_1', ref: { name: 'World' } }, group: 'group' }
        });
        await nextTick();
        expect(dialog.mounted).toBe(0);

        const menu = wrapper.findComponent({ name: 'WorldActionMenuItems' });
        menu.props('onNewInstance')();
        await vi.waitFor(() => expect(dialog.tags).toEqual(['wrld_1']));

        menu.props('onNewInstance')();
        await vi.waitFor(() => expect(dialog.tags).toEqual(['wrld_1', '', 'wrld_1']));
        expect(dialog.mounted).toBe(1);
    });
});
