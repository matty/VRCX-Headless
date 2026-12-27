<template>
    <DropdownMenuItem v-if="canLaunch" @click="showLaunchDialog(location.tag, location.shortName)">
        <LogIn class="size-4" />
        {{ t('dialog.user.info.launch_invite_tooltip') }}
    </DropdownMenuItem>
</template>

<script setup>
    /** Upstream's launch dialog in a profile's menu: the main button goes to the instance without asking. */
    import { LogIn } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';

    import { useLaunchStore, useUserStore } from '../../stores';
    import { DropdownMenuItem } from '../../components/ui/dropdown-menu';
    import { isRealInstance } from '../../shared/utils';
    import { useInviteChecks } from '../../composables/useInviteChecks';

    const { t } = useI18n();
    const { userDialog } = storeToRefs(useUserStore());
    const { showLaunchDialog } = useLaunchStore();
    const { checkCanInviteSelf } = useInviteChecks();

    const location = computed(() => userDialog.value.$location ?? {});
    const canLaunch = computed(
        () =>
            userDialog.value.friend?.state === 'online' &&
            isRealInstance(location.value.tag) &&
            checkCanInviteSelf(location.value.tag)
    );
</script>
