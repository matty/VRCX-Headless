<template>
    <Button v-if="isHere" class="profile-main-action" variant="outline" disabled>
        <Users />
        <span class="truncate">{{ t('new_ui.invites.here') }}</span>
    </Button>
    <template v-else-if="main">
        <Button
            class="profile-main-action"
            :variant="main.isSent ? 'outline' : 'default'"
            :disabled="main.isSent"
            :title="labelOf(main)"
            @click="invite(main)">
            <component :is="main.isSent ? Check : inviteIcons[main.command]" />
            <span class="truncate">{{ labelOf(main) }}</span>
        </Button>
        <!-- A button that is off has no tooltip of its own, and this one has to say why. -->
        <span v-if="other" class="flex-none" :title="hintOf(other, userDialog.ref.displayName)">
            <Button
                size="icon"
                variant="outline"
                class="profile-other-action"
                :disabled="other.isSent || other.isOff"
                :aria-label="hintOf(other, userDialog.ref.displayName)"
                @click="invite(other)">
                <component :is="other.isSent ? Check : inviteIcons[other.command]" />
            </Button>
        </span>
    </template>
    <Button
        v-else-if="action"
        class="profile-main-action"
        :variant="action.quiet ? 'outline' : 'default'"
        :title="t(action.label)"
        @click="emit('command', action.command)">
        <component :is="icons[action.command]" />
        <span class="truncate">{{ t(action.label) }}</span>
    </Button>
</template>

<script setup>
    /**
     * A profile's main button (`profileAction.js`), before the star and the menu of upstream's row. For an online
     * friend a second, smaller one goes the other way: to you if the first goes to them.
     */
    import { Check, Hand, LogIn, Mail, Pencil, Send, UserPlus, Users, X } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { Button } from '../../components/ui/button';
    import { useUserStore } from '../../stores';
    import { profileAction } from '../profileAction';
    import { useQuickInvites } from '../useQuickInvites';

    const emit = defineEmits(['command']);

    const inviteIcons = { Join: LogIn, 'Request Invite': Mail, Invite: Send };
    const icons = {
        'Send Boop': Hand,
        'Edit Profile': Pencil,
        'Accept Friend Request': Check,
        'Cancel Friend Request': X,
        'Send Friend Request': UserPlus
    };

    const { t } = useI18n();
    const { userDialog, currentUser } = storeToRefs(useUserStore());
    const { actionsFor, run, labelOf, hintOf } = useQuickInvites();

    /**
     * Null for anyone who is not an online friend, and until the answer is in: until then the fields are the last
     * profile's.
     */
    const invites = computed(() => {
        const D = userDialog.value;
        if (D.loading || !D.isFriend || D.id === currentUser.value.id || D.friend?.state !== 'online') {
            return null;
        }
        return actionsFor(D.id, D.$location?.tag ?? '');
    });
    const isHere = computed(() => invites.value?.length === 0);
    const main = computed(() => invites.value?.[0]);
    const other = computed(() => invites.value?.[1]);

    const action = computed(() => {
        const D = userDialog.value;
        if (D.loading) {
            return null;
        }
        return profileAction({
            isSelf: D.id === currentUser.value.id,
            isFriend: D.isFriend,
            isBlock: D.isBlock,
            incomingRequest: D.incomingRequest,
            outgoingRequest: D.outgoingRequest,
            isOnline: D.friend?.state === 'online',
            canBoop: currentUser.value.isBoopingEnabled
        });
    });

    function invite({ command }) {
        const { id, $location } = userDialog.value;
        run(command, id, $location?.tag ?? '', $location?.shortName);
    }
</script>
