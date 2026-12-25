<template>
    <Button
        v-if="action"
        class="profile-main-action"
        :variant="action.quiet ? 'outline' : 'default'"
        :title="t(action.label)"
        @click="run">
        <component :is="icons[action.command]" />
        <span class="truncate">{{ t(action.label) }}</span>
    </Button>
</template>

<script setup>
    /** A profile's main button (`profileAction.js`), before the star and the menu of upstream's row. */
    import { Check, Hand, LogIn, Mail, Pencil, UserPlus, X } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { isRealInstance } from '../../shared/utils';
    import { useLaunchStore, useUserStore } from '../../stores';
    import { Button } from '../../components/ui/button';
    import { profileAction } from '../profileAction';
    import { useInviteChecks } from '../../composables/useInviteChecks';

    const emit = defineEmits(['command']);

    const icons = {
        Join: LogIn,
        'Request Invite': Mail,
        'Send Boop': Hand,
        'Edit Profile': Pencil,
        'Accept Friend Request': Check,
        'Cancel Friend Request': X,
        'Send Friend Request': UserPlus
    };

    const { t } = useI18n();
    const { userDialog, currentUser } = storeToRefs(useUserStore());
    const { showLaunchDialog } = useLaunchStore();
    const { checkCanInviteSelf } = useInviteChecks();

    const action = computed(() => {
        const D = userDialog.value;
        // Until the answer is in, the friend and request fields are the last profile's.
        if (D.loading) {
            return null;
        }
        const tag = D.$location?.tag;
        return profileAction({
            isSelf: D.id === currentUser.value.id,
            isFriend: D.isFriend,
            isBlock: D.isBlock,
            incomingRequest: D.incomingRequest,
            outgoingRequest: D.outgoingRequest,
            isOnline: D.friend?.state === 'online',
            canJoin: isRealInstance(tag) && checkCanInviteSelf(tag),
            canBoop: currentUser.value.isBoopingEnabled
        });
    });

    function run() {
        if (action.value.command === 'Join') {
            const { tag, shortName } = userDialog.value.$location;
            showLaunchDialog(tag, shortName);
            return;
        }
        emit('command', action.value.command);
    }
</script>
