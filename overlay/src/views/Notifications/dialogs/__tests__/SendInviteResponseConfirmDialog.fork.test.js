import { expect, test, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { ref } from 'vue';

vi.mock('pinia', async (importOriginal) => ({ ...(await importOriginal()), storeToRefs: (store) => store }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../stores', () => ({
    useGalleryStore: () => ({ uploadImage: ref('') }),
    useNotificationStore: () => ({ handleNotificationHide: vi.fn() })
}));
vi.mock('../../../../api', () => ({ notificationRequest: {} }));
vi.mock('@/components/ui/dialog', () => {
    const shell = { template: '<div><slot /></div>' };
    return { Dialog: shell, DialogContent: shell, DialogFooter: shell, DialogHeader: shell, DialogTitle: shell };
});

import SendInviteResponseConfirmDialog from '../SendInviteResponseConfirmDialog.vue';

test('draws Cancel and Confirm as the app buttons, not bare HTML ones', async () => {
    const wrapper = mount(SendInviteResponseConfirmDialog, {
        props: { sendInviteResponseConfirmDialog: { visible: true } }
    });

    const buttons = wrapper.findAll('[data-slot="button"]');
    expect(buttons.map((button) => button.text())).toEqual([
        'dialog.invite_response_message.cancel',
        'dialog.invite_response_message.confirm'
    ]);

    await buttons[0].trigger('click');
    expect(wrapper.emitted('closeResponseConfirmDialog')).toHaveLength(1);
});
