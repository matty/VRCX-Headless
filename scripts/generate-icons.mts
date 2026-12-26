/**
 * Draws every copy of the app icon from the shapes below: `pnpm run icons`.
 *
 * - `vrcx-patched/images/VRCX.*` and `VRCX_notify.*`: upstream's files, which the fork replaces
 *   (`patches/branding-and-versioning/app-icon.patch`), so commit them there and run `vrcx:export`.
 * - `overlay/images/`: the coloured dots, and the dark icon (`VRCX_dark*`) behind the switch in Settings > Interface.
 * - `overlay/src/public/web-app/`: the browser client's home-screen icons, always the light one.
 *
 * Needs `rsvg-convert` (librsvg) and ImageMagick (`magick`, or `convert` before version 7).
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { TRAY_DOT_SWATCHES } from '../overlay/src/shared/constants/trayDot.js';

const ROOT = join(import.meta.dirname, '..');
const UPSTREAM_IMAGES = join(ROOT, 'vrcx-patched/images');
const FORK_IMAGES = join(ROOT, 'overlay/images');
const WEB_APP = join(ROOT, 'overlay/src/public/web-app');

/** Windows picks the nearest of these for its tray, taskbar and Explorer at each display scale. */
const ICO_SIZES = [256, 128, 64, 48, 32, 24, 20, 16];
/** At this size and below, the outline and the X are drawn heavier. */
const SMALL = 32;

const BUBBLE =
    'M60 20H196A40 40 0 0 1 236 60V148A40 40 0 0 1 212 184.7Q204 188 204 197V224A10 10 0 0 1 186 230L159 194Q154.5 188 147 188H60A40 40 0 0 1 20 148V60A40 40 0 0 1 60 20Z';

type Weight = { outline: number; height: number; width: number; stroke: number };

// White on black looks heavier than black on white, so the dark icon's lines are a little thinner.
const STYLES = {
    light: {
        ink: '#111',
        fill: '#fff',
        large: { outline: 12, height: 100, width: 100, stroke: 27 },
        small: { outline: 19, height: 98, width: 108, stroke: 30 }
    },
    dark: {
        ink: '#fff',
        fill: '#111',
        large: { outline: 11, height: 100, width: 99, stroke: 25.5 },
        small: { outline: 18, height: 98, width: 107, stroke: 28.5 }
    }
};
type Style = keyof typeof STYLES;

/** The X, centred in the bubble without its tail. `stroke` is an arm's width along the top edge. */
function letter({ height, width, stroke }: Weight) {
    const [cx, cy] = [128, 104];
    const [left, right, top, bottom] = [cx - width / 2, cx + width / 2, cy - height / 2, cy + height / 2];
    const notch = (stroke * height) / (2 * (width - stroke));
    return `M${left} ${top}H${left + stroke}L${cx} ${cy - notch}L${right - stroke} ${top}H${right}L${cx + stroke / 2} ${cy}L${right} ${bottom}H${right - stroke}L${cx} ${cy + notch}L${left + stroke} ${bottom}H${left}L${cx - stroke / 2} ${cy}Z`;
}

function icon(style: Style, size: number, dot?: string) {
    const { ink, fill, ...weights } = STYLES[style];
    const weight = size <= SMALL ? weights.small : weights.large;
    const shapes = `<path d="${BUBBLE}" fill="${fill}" stroke="${ink}" stroke-width="${weight.outline}" stroke-linejoin="round"/><path d="${letter(weight)}" fill="${ink}" stroke="${ink}" stroke-width="6" stroke-linejoin="round"/>`;
    if (!dot) {
        return shapes;
    }
    // The gap around the dot is cut out, so it shows whatever the icon stands on.
    return `<mask id="m"><rect width="256" height="256" fill="#fff"/><circle cx="212" cy="44" r="53" fill="#000"/></mask><g mask="url(#m)">${shapes}</g><circle cx="212" cy="44" r="43" fill="${dot}"/>`;
}

const svg = (content: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">${content}</svg>`;

const png = (content: string, size: number) =>
    execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size)], { input: svg(content) });

function magick(args: string[], input: Buffer) {
    try {
        return execFileSync('magick', args, { input });
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw err;
        }
        return execFileSync('convert', args, { input });
    }
}

/** One image of an .ico: a bitmap, bottom row first, then the 1-bit mask the format still wants. */
function bitmap(image: Buffer, size: number) {
    const pixels = magick(['png:-', '-depth', '8', 'bgra:-'], image);
    const header = Buffer.alloc(40);
    header.writeUInt32LE(40, 0);
    header.writeInt32LE(size, 4);
    header.writeInt32LE(size * 2, 8);
    header.writeUInt16LE(1, 12);
    header.writeUInt16LE(32, 14);
    const rows = Array.from({ length: size }, (_, y) =>
        pixels.subarray((size - 1 - y) * size * 4, (size - y) * size * 4)
    );
    const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
    return Buffer.concat([header, ...rows, mask]);
}

function ico(draw: (size: number) => string) {
    // 256 px is stored as a PNG, as Windows' own icons are; the installer's tools read the others only as bitmaps.
    const images = ICO_SIZES.map((size) => {
        const image = png(draw(size), size);
        return size === 256 ? image : bitmap(image, size);
    });
    const header = Buffer.alloc(6 + 16 * images.length);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(images.length, 4);
    let offset = header.length;
    images.forEach((image, i) => {
        const at = 6 + 16 * i;
        header.writeUInt8(ICO_SIZES[i] % 256, at);
        header.writeUInt8(ICO_SIZES[i] % 256, at + 1);
        header.writeUInt16LE(1, at + 4);
        header.writeUInt16LE(32, at + 6);
        header.writeUInt32LE(image.length, at + 8);
        header.writeUInt32LE(offset, at + 12);
        offset += image.length;
    });
    return Buffer.concat([header, ...images]);
}

function writeIcon(dir: string, name: string, style: Style, dot?: string) {
    writeFileSync(join(dir, `${name}.png`), png(icon(style, 512, dot), 512));
    writeFileSync(
        join(dir, `${name}.ico`),
        ico((size) => icon(style, size, dot))
    );
}

for (const style of ['light', 'dark'] as const) {
    const base = style === 'dark' ? 'VRCX_dark' : 'VRCX';
    const own = style === 'dark' ? FORK_IMAGES : UPSTREAM_IMAGES;
    writeIcon(own, base, style);
    for (const [name, colour] of Object.entries<string>(TRAY_DOT_SWATCHES)) {
        const isRed = name === 'red';
        writeIcon(isRed ? own : FORK_IMAGES, `${base}_notify${isRed ? '' : `_${name}`}`, style, colour);
    }
}

/** On white, as a phone shows no transparency, and drawn small enough for the phone to round its corners. */
const tile = (scale: number) =>
    `<rect width="256" height="256" fill="#fff"/><g transform="translate(128 128) scale(${scale}) translate(-128 -126)">${icon('light', 512)}</g>`;
for (const [name, size, scale] of [
    ['icon-192', 192, 0.9],
    ['icon-512', 512, 0.9],
    ['apple-touch-icon', 180, 0.76],
    ['icon-maskable-512', 512, 0.62]
] as const) {
    writeFileSync(join(WEB_APP, `${name}.png`), png(tile(scale), size));
}
