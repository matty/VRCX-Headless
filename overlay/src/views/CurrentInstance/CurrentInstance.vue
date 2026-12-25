<template>
    <div class="x-container flex h-full flex-col gap-3 overflow-auto p-4">
        <div class="flex items-center justify-between">
            <span class="header">{{ t('view.current_instance.header') }}</span>
        </div>

        <div v-if="!snapshot" class="rounded-xl bg-(--profile-card) p-6 text-sm text-muted-foreground">
            {{ t('view.current_instance.empty') }}
        </div>

        <!-- The same card the profile shows (InstanceCard), for the logged-in user
             and every player rather than only friends. -->
        <InstanceCard
            v-else
            :location="cardLocation"
            :instance="instance"
            :friend-count="friendCount"
            :users="users"
            :current-user-id="currentUser.id"
            :fallback-world-name="snapshot.worldName"
            :players="barPlayers"
            :on-refresh="refreshInstance"
            observe-users
            user-list-class="max-h-[60vh]"
            @user-visible="loadUser">
            <template #title-badge>
                <span
                    v-if="!snapshot.gameRunning"
                    class="rounded-full border border-muted-foreground/30 px-2 py-0.5 text-[10px] font-normal normal-case tracking-normal text-muted-foreground">
                    {{ t('view.current_instance.last_known', { time: lastSeen }) }}
                </span>
            </template>
        </InstanceCard>
    </div>
</template>

<script setup>
    import { useI18n } from 'vue-i18n';

    import { useCurrentInstanceDetails } from '../../composables/useCurrentInstanceDetails';

    import InstanceCard from '../../components/InstanceCard.vue';

    const { t } = useI18n();
    const {
        snapshot,
        currentUser,
        instance,
        refreshInstance,
        lastSeen,
        cardLocation,
        users,
        barPlayers,
        friendCount,
        loadUser
    } = useCurrentInstanceDetails();
</script>
