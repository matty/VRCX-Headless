/**
 * The number the desktop's random user colours come from: native
 * `GetColourFromUserID` (Dotnet/AppApi/Common/AppApiCommon.cs), bytes 3 and 4
 * of the user id's MD5. Ported exactly, so a user has one colour on every
 * device. `crypto.subtle` has no MD5, and the bundle ships no other.
 */

const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

/** MD5 (RFC 1321) of the text's UTF-8 bytes. Not for security. */
export function md5(text: string): Uint8Array {
    const bytes = new TextEncoder().encode(text);
    // The message, 0x80, zeros, and its length in bits as 64-bit little-endian, in 64-byte blocks.
    const message = new DataView(new ArrayBuffer(Math.ceil((bytes.length + 9) / 64) * 64));
    new Uint8Array(message.buffer).set(bytes);
    message.setUint8(bytes.length, 0x80);
    message.setBigUint64(message.byteLength - 8, BigInt(bytes.length) * 8n, true);

    const state = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
    for (let block = 0; block < message.byteLength; block += 64) {
        let [a, b, c, d] = state;
        for (let i = 0; i < 64; i++) {
            const round = i >> 4;
            let mixed: number;
            let word: number;
            if (round === 0) {
                mixed = (b & c) | (~b & d);
                word = i;
            } else if (round === 1) {
                mixed = (d & b) | (~d & c);
                word = (5 * i + 1) % 16;
            } else if (round === 2) {
                mixed = b ^ c ^ d;
                word = (3 * i + 5) % 16;
            } else {
                mixed = c ^ (b | ~d);
                word = (7 * i) % 16;
            }
            const sum = (a + mixed + SINES[i] + message.getInt32(block + word * 4, true)) | 0;
            const shift = SHIFTS[round * 4 + (i % 4)];
            [a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
        }
        state[0] = (state[0] + a) | 0;
        state[1] = (state[1] + b) | 0;
        state[2] = (state[2] + c) | 0;
        state[3] = (state[3] + d) | 0;
    }
    const digest = new DataView(new ArrayBuffer(16));
    state.forEach((value, i) => digest.setInt32(i * 4, value, true));
    return new Uint8Array(digest.buffer);
}

export function colourFromUserId(userId: string): number {
    const hash = md5(userId);
    return (hash[3] << 8) | hash[4];
}
