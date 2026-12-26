<template>
    <section class="flex min-w-0 flex-col gap-2 rounded-xl bg-(--profile-card) p-3" :aria-label="title">
        <header class="px-1">
            <h2 class="flex items-baseline gap-2 text-sm font-semibold">
                {{ title }}
                <span v-if="count" class="font-normal tabular-nums text-muted-foreground">{{ count }}</span>
            </h2>
            <p v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
        </header>
        <p v-if="!rows.length" class="px-1 pb-1 text-sm text-muted-foreground">{{ empty }}</p>
        <ol v-else class="flex flex-col">
            <li v-for="row in rows" :key="row.key">
                <component
                    :is="row.open ? 'button' : 'div'"
                    :type="row.open ? 'button' : undefined"
                    class="flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md px-1 py-1 text-left"
                    :class="{ 'cursor-pointer hover:bg-accent': row.open }"
                    @click="row.open?.()">
                    <WorldCover v-if="row.worldId" :world-id="row.worldId" class="h-9 w-12 shrink-0 rounded-sm" />
                    <Avatar v-else class="size-9 rounded-sm">
                        <AvatarImage v-if="row.image" :src="row.image" alt="" class="object-cover" />
                        <AvatarFallback class="rounded-sm">
                            <User class="size-4 text-muted-foreground" aria-hidden="true" />
                        </AvatarFallback>
                    </Avatar>
                    <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold" :title="row.name">{{ row.name }}</span>
                        <span v-if="row.detail" class="block truncate text-xs text-muted-foreground">{{
                            row.detail
                        }}</span>
                    </span>
                    <span v-if="row.value" class="shrink-0 text-sm tabular-nums text-muted-foreground">{{
                        row.value
                    }}</span>
                </component>
            </li>
        </ol>
        <p v-if="more" class="px-1 text-xs text-muted-foreground">{{ more }}</p>
    </section>
</template>

<script setup>
    /** One list of the Recap page: worlds or people, each opening its dialog. */
    import { User } from 'lucide-vue-next';

    import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

    import WorldCover from '../../newui/components/WorldCover.vue';

    defineProps({
        title: { type: String, required: true },
        /** Beside the title: how many there are in all. */
        count: { type: String, default: '' },
        /** What the list holds, where its title does not say. */
        hint: { type: String, default: '' },
        /** What it says with nothing in it. */
        empty: { type: String, required: true },
        /** Under the list, when it does not show everything. */
        more: { type: String, default: '' },
        /**
         * @type {import('vue').PropType<
         *     {
         *         key: string;
         *         name: string;
         *         detail?: string;
         *         value?: string;
         *         image?: string;
         *         worldId?: string;
         *         open?: () => void;
         *     }[]
         * >}
         */
        rows: { type: Array, required: true }
    });
</script>
