/**
 * What a boop looks like. VRChat sends the id of an emoji with it, of one of three kinds:
 *
 * - `file_…`, an uploaded emoji: a picture, or for an animated one a sheet of frames in a grid. The file's record says
 *   how many frames it has, how many a second and whether they run back and forth.
 * - `inv_…`, an emoji from the sender's inventory, whose metadata says the same.
 * - `default_…`, one of VRChat's own. It publishes no pictures of these, so the matching character stands in.
 *
 * A boop can also come without any, and then a hand stands in.
 */
import { photonEmojis } from '../shared/constants/photon';

/** In the order of `photonEmojis`, which upstream's boop dialog offers. */
const CHARACTERS =
    '😠 😊 😢 🙁 👋 🤙 😍 🎃 😘 😂 💀 🙂 👻 😐 😎 🤔 👎 👍 😛 😮 👇 🙈 ⏳ ⌨️ 🔇 🙊 🌀 🤫 🦇 ☁️ 🔥 ❄️ ⛄ 💦 🕸️ 🍺 🍬 🍭 🍬 🍾 🥤 🍪 🍦 🍍 🍕 🍅 🏐 🪨 🎊 🎁 🎁 🛟 🌿 💵 🕶️ 🧴 👻 💔 ❗ 🟢 ❤️ 🎵 ❓ 🛑 💤'.split(
        ' '
    );

/** Named as `SendBoopDialog.vue` names them for VRChat. */
export const DEFAULT_CHARACTERS = new Map(
    photonEmojis.map((name, index) => [`default_${name.replace(/ /g, '_').toLowerCase()}`, CHARACTERS[index]])
);

/** VRChat's sheets have at most this many frames, and upstream has an animation for each number up to it. */
const MAX_FRAMES = 64;

/**
 * @typedef {object} BoopEmoji
 * @property {'sheet' | 'picture' | 'character' | 'none'} kind
 * @property {string} [url]
 * @property {string} [character]
 * @property {number} [frames]
 * @property {number} [fps]
 * @property {string} [loopStyle]
 */

/** @type {BoopEmoji} */
export const NO_EMOJI = { kind: 'none' };

/**
 * @param {any} notification
 * @returns {string} The id of the emoji sent with a boop, or nothing
 */
export function boopEmojiId(notification) {
    const id = notification?.details?.emojiId;
    if (typeof id === 'string') {
        return id;
    }
    return notification?.imageUrl?.startsWith?.('default_') ? notification.imageUrl : '';
}

/**
 * @param {string} url
 * @param {any} record VRChat's record of the file, or an inventory item's metadata
 * @returns {BoopEmoji}
 */
export function emojiOf(url, record) {
    if (!url) {
        return NO_EMOJI;
    }
    const frames = Number(record?.frames);
    const fps = Number(record?.framesOverTime);
    if (Number.isInteger(frames) && frames > 1 && frames <= MAX_FRAMES && fps > 0) {
        return { kind: 'sheet', url, frames, fps, loopStyle: record.loopStyle ?? '' };
    }
    return { kind: 'picture', url };
}

/** @param {BoopEmoji} emoji @returns {number} Milliseconds that one run of its frames takes; 0 without frames */
export function runTimeOf(emoji) {
    if (emoji.kind !== 'sheet') {
        return 0;
    }
    const once = (1000 / emoji.fps) * emoji.frames;
    return emoji.loopStyle === 'pingpong' ? once * 2 : once;
}

/**
 * @param {any} notification
 * @param {object} from
 * @param {(fileId: string) => Promise<any>} from.getFile
 * @param {(inventoryId: string, userId: string) => Promise<any>} from.getInventoryItem
 * @returns {Promise<BoopEmoji>} Never rejects: what cannot be read is shown as a boop without an emoji
 */
export async function findBoopEmoji(notification, { getFile, getInventoryItem }) {
    const id = boopEmojiId(notification);
    if (DEFAULT_CHARACTERS.has(id)) {
        return { kind: 'character', character: DEFAULT_CHARACTERS.get(id) };
    }
    try {
        if (id.startsWith('file_')) {
            const url = notification.details?.imageUrl || notification.imageUrl;
            return emojiOf(url, await getFile(id));
        }
        if (id.startsWith('inv_')) {
            const item = await getInventoryItem(id, notification.senderUserId);
            return emojiOf(item?.metadata?.imageUrl ?? item?.imageUrl, item?.metadata);
        }
    } catch (error) {
        console.warn('Could not read the emoji of a boop', error);
    }
    return NO_EMOJI;
}
