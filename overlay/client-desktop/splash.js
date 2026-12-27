/**
 * Renderer half of the update-check splash window (`src-electron/forkUpdater.js`'s
 * `showSplash()`/`updateSplashStatus()`). It shows the status and progress the main process pushes through
 * `window.vrcxSplash` (`src-electron/splash-preload.js`), over a still tunnel made of
 * the VRCX mark's own outline. Only the line round the mark moves (splash.html).
 * It never sends anything back, and start-up never waits for it.
 */

/** The outer edge of images/VRCX.png, in its own 512 px. Starts at the top so progress runs clockwise from there. */
const OUTLINE =
    'M257 7H436A58 58 0 0 1 494 65V321A58 58 0 0 1 440 379V478Q440 505 411 505Q394 505 383 490L298 379H78A58 58 0 0 1 20 321V65A58 58 0 0 1 78 7Z';
/** The middle of the mark's bubble, in the same 512 px. */
const MIDDLE_X = 257;
const MIDDLE_Y = 193;
/** Where that middle is in the window, and the mark's size there. splash.html places the mark to match. */
const MARK_SCALE = 154 / 512;
const CENTRE_X = 367 + MIDDLE_X * MARK_SCALE;
const CENTRE_Y = 101 + MIDDLE_Y * MARK_SCALE;

/** Each step of the tunnel is this much larger than the one behind it. */
const STEP = 1.3;
const STEPS = 11;

const outline = new Path2D(OUTLINE);
const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('tunnel'));
const context = canvas.getContext('2d');

for (const path of document.querySelectorAll('[data-outline]')) {
    path.setAttribute('d', OUTLINE);
}

/** The shadow just inside the outline, drawn once: 24 strokes on every step would be slow. */
const shadow = document.createElement('canvas');
shadow.width = 1024;
shadow.height = 1024;
const shadowContext = shadow.getContext('2d');
shadowContext.scale(2, 2);
shadowContext.clip(outline);
shadowContext.strokeStyle = 'rgb(0 0 0 / 0.035)';
for (let spread = 4; spread <= 96; spread += 4) {
    shadowContext.lineWidth = spread;
    shadowContext.stroke(outline);
}

/** @param {number} size */
function lightAt(size) {
    return Math.pow(size, -1.05);
}

function draw() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = '#080808';
    context.fillRect(0, 0, window.innerWidth, window.innerHeight);

    // Nearest first: each step behind it is smaller and covers its middle. The mark stands in for the last.
    for (let index = STEPS; index >= 1; index--) {
        const size = Math.pow(STEP, index + 0.17);
        const reach = Math.log(size);
        const light = lightAt(size);
        context.save();
        // The tunnel bends and turns a little more the nearer it comes.
        context.translate(CENTRE_X, CENTRE_Y + 4 * reach * reach);
        context.rotate(reach * 0.1);
        context.scale(size * MARK_SCALE, size * MARK_SCALE);
        context.translate(-MIDDLE_X, -MIDDLE_Y);

        // The wall: lit from the mark, so brightest where the next step meets it and dark at its own rim.
        const wall = context.createRadialGradient(MIDDLE_X, MIDDLE_Y, 130, MIDDLE_X, MIDDLE_Y, 330);
        const near = Math.round(8 + 205 * light);
        const far = Math.round(8 + 34 * light);
        wall.addColorStop(0, `rgb(${near} ${near} ${near})`);
        wall.addColorStop(1, `rgb(${far} ${far} ${far})`);
        context.fillStyle = wall;
        context.fill(outline);

        // The rim in front throws a soft shadow on it, which is what makes the steps read as depth.
        context.drawImage(shadow, 0, 0, 512, 512);

        // The rim catches the light.
        context.lineWidth = 1.2 / (size * MARK_SCALE);
        context.strokeStyle = `rgb(255 255 255 / ${0.08 + 0.72 * light})`;
        context.stroke(outline);
        context.restore();
    }
}

draw();
// Also when the window moves to a screen with another scale.
window.addEventListener('resize', draw);

const version = new URLSearchParams(window.location.search).get('version') ?? '';
const status = document.getElementById('status');
const detail = document.getElementById('detail');
detail.textContent = version;

window.vrcxSplash.onStatus((text, percent) => {
    status.textContent = text;
    const progress = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : null;
    if (progress === null) {
        delete document.body.dataset.progress;
        detail.textContent = version;
        return;
    }
    document.body.dataset.progress = String(progress);
    document.body.style.setProperty('--progress', String(progress));
    detail.textContent = `${progress}%`;
});
