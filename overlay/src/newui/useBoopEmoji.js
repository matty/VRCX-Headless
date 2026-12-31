/** The look of a notification's boop, read once per emoji for the whole app. */
import { queryRequest } from '../api';
import { useGalleryStore } from '../stores';

import { boopEmojiId, findBoopEmoji } from './boopEmoji';

const MAX_KEPT = 200;
/** By emoji: a friend's favourite comes again and again. */
const found = new Map();

export function useBoopEmoji() {
    const galleryStore = useGalleryStore();

    /**
     * @param {any} notification
     * @returns {Promise<import('./boopEmoji').BoopEmoji>}
     */
    return function emojiOfBoop(notification) {
        const key = `${boopEmojiId(notification)} ${notification.details?.emojiVersion ?? ''}`;
        if (!found.has(key)) {
            if (found.size >= MAX_KEPT) {
                found.delete(found.keys().next().value);
            }
            const emoji = findBoopEmoji(notification, {
                getFile: (fileId) => galleryStore.getCachedEmoji(fileId),
                getInventoryItem: async (inventoryId, userId) =>
                    (await queryRequest.fetch('userInventoryItem', { inventoryId, userId })).json
            });
            found.set(key, emoji);
            emoji.then(({ kind }) => {
                // Perhaps only out of reach for now.
                if (kind === 'none') {
                    found.delete(key);
                }
            });
        }
        return found.get(key);
    };
}
