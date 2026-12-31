import { describe, expect, it, vi } from 'vitest';

import { boopEmojiId, DEFAULT_CHARACTERS, emojiOf, findBoopEmoji, NO_EMOJI, runTimeOf } from '../boopEmoji';
import { photonEmojis } from '../../shared/constants/photon';

const SHEET = { frames: 16, framesOverTime: 8, loopStyle: 'linear' };
const URL = 'https://api.vrchat.cloud/api/1/file/file_1/1';

function sources() {
    return { getFile: vi.fn(async () => SHEET), getInventoryItem: vi.fn(async () => ({})) };
}

describe('the emoji of a boop', () => {
    it("has a character for each of VRChat's own", () => {
        expect(DEFAULT_CHARACTERS.size).toBe(photonEmojis.length);
        expect([...DEFAULT_CHARACTERS.values()].every(Boolean)).toBe(true);
        expect(DEFAULT_CHARACTERS.get('default_heart')).toBe('❤️');
        expect(DEFAULT_CHARACTERS.get('default_spooky_ghost')).toBe('👻');
        expect(DEFAULT_CHARACTERS.get('default_zzz')).toBe('💤');
    });

    it('is found on the notification, also on one an older version stored', () => {
        expect(boopEmojiId({ details: { emojiId: 'file_1' } })).toBe('file_1');
        expect(boopEmojiId({ details: {}, imageUrl: 'default_fire' })).toBe('default_fire');
        expect(boopEmojiId({ details: {}, imageUrl: 'https://x/file/undefined/undefined' })).toBe('');
        expect(boopEmojiId({})).toBe('');
    });

    it("plays an uploaded one's sheet of frames as its file's record says", async () => {
        const from = sources();
        const emoji = await findBoopEmoji({ details: { emojiId: 'file_1' }, imageUrl: URL }, from);
        expect(from.getFile).toHaveBeenCalledWith('file_1');
        expect(emoji).toEqual({ kind: 'sheet', url: URL, frames: 16, fps: 8, loopStyle: 'linear' });
    });

    it('reads one from an inventory with its sender', async () => {
        const from = sources();
        from.getInventoryItem.mockResolvedValue({ metadata: { ...SHEET, imageUrl: URL } });
        const emoji = await findBoopEmoji({ details: { emojiId: 'inv_1' }, senderUserId: 'usr_1' }, from);
        expect(from.getInventoryItem).toHaveBeenCalledWith('inv_1', 'usr_1');
        expect(emoji.kind).toBe('sheet');
    });

    it('is a picture without frames, and nothing when it cannot be read', async () => {
        expect(emojiOf(URL, {}).kind).toBe('picture');
        expect(emojiOf(URL, { frames: 65, framesOverTime: 8 }).kind).toBe('picture');
        const from = sources();
        from.getFile.mockRejectedValue(new Error('404'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(await findBoopEmoji({ details: { emojiId: 'file_1' }, imageUrl: URL }, from)).toBe(NO_EMOJI);
        expect(await findBoopEmoji({ details: {} }, from)).toBe(NO_EMOJI);
    });

    it('knows how long one run takes', () => {
        expect(runTimeOf(emojiOf(URL, SHEET))).toBe(2000);
        expect(runTimeOf(emojiOf(URL, { ...SHEET, loopStyle: 'pingpong' }))).toBe(4000);
        expect(runTimeOf(NO_EMOJI)).toBe(0);
    });
});
