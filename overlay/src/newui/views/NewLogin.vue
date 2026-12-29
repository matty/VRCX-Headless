<template>
    <!-- Upstream's page fills its nearest positioned box: this one starts below the window's own title bar. -->
    <div class="relative size-full bg-background" data-new-ui-page="login">
        <Login />
        <Button v-if="canChooseServer" variant="secondary" size="sm" class="absolute top-2 right-2" @click="choose">
            <Server />
            {{ t('new_ui.login.connect_to_server') }}
        </Button>
    </div>
</template>

<script setup>
    /**
     * Upstream's sign-in, whole, restyled by newui.css. In the desktop client's local mode it also leads back to the
     * question a new install starts with (client-desktop/setup.js), as nothing else is in reach before signing in.
     */
    import { Server } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    import { Button } from '../../components/ui/button';

    import Login from '../../views/Login/Login.vue';

    const { t } = useI18n();
    const agent = window.vrcxDesktopAgent;
    const canChooseServer = agent?.mode === 'local';

    function choose() {
        agent.chooseServer();
    }
</script>
