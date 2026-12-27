<template>
    <div v-if="actions.length" class="quick-invites" :data-asked="isAsked || undefined" @click.stop>
        <span v-if="sent" class="quick-invites__sent"><Check />{{ labelOf(sent) }}</span>
        <button
            v-for="action in open"
            :key="action.command"
            type="button"
            :data-main="action === actions[0] || undefined"
            :aria-label="hintOf(action, name)"
            :title="hintOf(action, name)"
            @click="run(action.command, friend.id, location)">
            <component :is="inviteIcons[action.command]" />
        </button>
    </div>
</template>

<script setup>
    /** The invite buttons of a friend's row in the friends panel, on the line of the name (`useQuickInvites.js`). */
    import { Check } from 'lucide-vue-next';
    import { computed } from 'vue';

    import { inviteIcons } from '../inviteIcons';
    import { useQuickInvites } from '../useQuickInvites';

    const props = defineProps({
        friend: { type: Object, required: true }
    });

    const { actionsFor, run, labelOf, hintOf } = useQuickInvites();

    const name = computed(() => props.friend.ref.displayName);
    const location = computed(() => props.friend.ref.location ?? '');
    const actions = computed(() =>
        props.friend.state === 'online' && !props.friend.pendingOffline
            ? actionsFor(props.friend.id, location.value)
            : []
    );
    const sent = computed(() => actions.value.find((action) => action.isSent));
    /** The likeliest stands last, at the edge of the row. */
    const open = computed(() => actions.value.filter((action) => !action.isSent && !action.isOff).reverse());
    /** They asked for an invite, so that button shows without pointing at the row. */
    const isAsked = computed(() => actions.value[0]?.command === 'Invite');
</script>
