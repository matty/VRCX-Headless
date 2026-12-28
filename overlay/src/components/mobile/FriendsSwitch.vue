<template>
    <div class="phone-friends-switch" role="group" :aria-label="t('mobile.tab_bar.friends')">
        <button type="button" :aria-pressed="!isLocations" @click="emit('show-list')">
            <List class="size-4" aria-hidden="true" />
            {{ t('mobile.friends.list') }}
        </button>
        <button type="button" :aria-pressed="isLocations" @click="emit('show-locations')">
            <MapPin class="size-4" aria-hidden="true" />
            {{ t('mobile.friends.locations') }}
        </button>
    </div>
</template>

<script setup>
    /** The two ways to see friends, on the phone's Friends tab: upstream's friends panel, and Friends Locations. */
    import { List, MapPin } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';

    defineProps({
        isLocations: { type: Boolean, required: true }
    });
    const emit = defineEmits(['show-list', 'show-locations']);

    const { t } = useI18n();
</script>
