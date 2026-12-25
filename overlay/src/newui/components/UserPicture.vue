<template>
    <span class="relative inline-block shrink-0" :class="userStatusClass(user, pendingOffline)">
        <Avatar class="size-full">
            <AvatarImage :src="userImage(user, true)" class="object-cover" />
            <AvatarFallback><User class="size-1/2 text-muted-foreground" /></AvatarFallback>
        </Avatar>
    </span>
</template>

<script setup>
    import { User } from 'lucide-vue-next';

    import { Avatar, AvatarFallback, AvatarImage } from '../../components/ui/avatar';
    import { useUserDisplay } from '../../composables/useUserDisplay';

    defineProps({
        user: { type: Object, required: true },
        /** A friend who just dropped off, before they are shown as offline. */
        pendingOffline: { type: Boolean, default: false }
    });

    const { userImage, userStatusClass } = useUserDisplay();
</script>
