<template>
    <header
        class="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 max-md:px-3">
        <slot name="back" />
        <h1 class="text-xl font-bold tracking-tight">{{ title }}</h1>
        <span v-if="detail" class="text-sm text-muted-foreground">{{ detail }}</span>
        <div v-if="$slots.default" class="ml-auto flex min-w-0 flex-wrap items-center gap-2 max-md:ml-0 max-md:w-full">
            <slot />
        </div>
    </header>
</template>

<script setup>
    defineProps({
        title: { type: String, required: true },
        detail: { type: String, default: '' }
    });
</script>
