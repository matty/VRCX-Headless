<template>
    <div
        :class="isFramed ? 'flex h-full min-h-0 flex-col bg-background' : 'contents'"
        :data-new-ui-page="isFramed ? name : undefined">
        <PageHeader v-if="isFramed && title" :title="t(title)">
            <template v-if="isTool" #back>
                <Button variant="ghost" size="sm" class="-ml-2" @click="router.push({ name: 'tools' })">
                    <ArrowLeft />
                    {{ t('nav_tooltip.tools') }}
                </Button>
            </template>
        </PageHeader>
        <component :is="page" v-bind="$attrs" :class="{ 'new-ui-fill': isFramed }" />
    </div>
</template>

<script setup>
    /** Upstream's page under the New UI's header. newui.css reshapes it by `data-new-ui-page`. */
    import { ArrowLeft } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';

    import { Button } from '../../components/ui/button';

    import PageHeader from '../components/PageHeader.vue';

    // What the route passes is for the page (a dashboard's id), not for the frame.
    defineOptions({ inheritAttrs: false });

    defineProps({
        /** Upstream's page component. */
        page: { type: Object, required: true },
        /** Its route name. */
        name: { type: String, required: true },
        /** String key of the title; without one there is no header. */
        title: { type: String, default: '' },
        /** False while the switch is off, for a page that stays mounted: the frame then has no box of its own. */
        isFramed: { type: Boolean, default: true },
        isTool: { type: Boolean, default: false }
    });

    const { t } = useI18n();
    const router = useRouter();
</script>
