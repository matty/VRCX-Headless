/**
 * Renderer half of the update-check splash window (`src-electron/forkUpdater.js`'s
 * `showSplash()`/`updateSplashStatus()`). It shows the status and progress the main process pushes through
 * `window.vrcxSplash` (`src-electron/splash-preload.js`), over a tunnel made of the VRCX mark's own outline.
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
/** VRChat's statuses: online, join me, ask me, do not disturb. Mostly online, as a friends list is. */
const SPARK_COLOURS = ['#8fe04a', '#8fe04a', '#8fe04a', '#42caff', '#42caff', '#e88134', '#fd5b5b'];
const SPARKS = 26;

const outline = new Path2D(OUTLINE);
const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('tunnel'));
const context = canvas.getContext('2d');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

for (const path of document.querySelectorAll('[data-outline]')) {
    path.setAttribute('d', OUTLINE);
}

/** The shadow just inside the outline, drawn once: 24 strokes on every step of every frame would be slow. */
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

/** @type {number | null} Percent of the download, or null while there is none. */
let progress = null;

const sparks = Array.from({ length: SPARKS }, (_, index) => ({
    // Two unrelated steps, so neighbours in angle are not neighbours in depth and no swirl shows.
    angle: index * 2.39996,
    offset: (index * 0.7548777) % 1,
    pace: 0.75 + ((index * 0.37) % 0.5),
    colour: SPARK_COLOURS[index % SPARK_COLOURS.length]
}));

/**
 * Where the tunnel's middle is at a given size: it bends, more so the nearer it comes.
 *
 * @param {number} size
 * @param {number} seconds
 */
function bend(size, seconds) {
    const reach = Math.log(size);
    return {
        x: CENTRE_X + Math.sin(seconds * 0.5) * 7 * reach * reach,
        y: CENTRE_Y + Math.cos(seconds * 0.37) * 4 * reach * reach
    };
}

/** @param {number} size */
function lightAt(size) {
    return Math.pow(size, -1.05);
}

/**
 * @param {number} seconds Time for the slow bend.
 * @param {number} travel How far the tunnel has moved, in steps.
 */
function draw(seconds, travel) {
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

    // Nearest first: each step behind it is smaller and covers its middle.
    const phase = travel % 1;
    for (let index = STEPS; index >= 0; index--) {
        const size = Math.pow(STEP, index + phase);
        const { x, y } = bend(size, seconds);
        const light = lightAt(size);
        context.save();
        context.translate(x, y);
        context.rotate(Math.log(size) * (0.1 + Math.sin(seconds * 0.31) * 0.07));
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

    // People, on their way out of the tunnel.
    context.lineCap = 'round';
    for (const spark of sparks) {
        const life = (spark.offset + (travel * spark.pace) / STEPS) % 1;
        const size = Math.pow(STEP, life * STEPS);
        const tail = size / 1.07;
        const from = bend(tail, seconds);
        const to = bend(size, seconds);
        const alongX = Math.cos(spark.angle) * 88;
        const alongY = Math.sin(spark.angle) * 70;
        context.globalAlpha = Math.min(1, life * 6) * Math.min(1, (1 - life) * 2);
        context.strokeStyle = spark.colour;
        context.lineWidth = 1.2 + life * 2.6;
        context.beginPath();
        context.moveTo(from.x + alongX * tail, from.y + alongY * tail);
        context.lineTo(to.x + alongX * size, to.y + alongY * size);
        context.stroke();
    }
    context.globalAlpha = 1;
}

let travel = 0;
let speed = 5;
let last = performance.now();
const start = last;

/** @param {number} now */
function frame(now) {
    // A stalled frame must not make the tunnel jump.
    const elapsed = Math.min((now - last) / 1000, 0.05);
    last = now;
    // It opens fast and settles; a download speeds it up as it nears the end.
    const target = 0.7 + ((progress ?? 0) / 100) * 1.8;
    speed += (target - speed) * Math.min(1, elapsed * 3);
    travel += speed * elapsed;
    draw((now - start) / 1000, travel);
    if (!reducedMotion.matches) {
        requestAnimationFrame(frame);
    }
}

// With reduced motion the tunnel is a still picture, drawn again only when the setting or the window changes.
function run() {
    last = performance.now();
    requestAnimationFrame(frame);
}
reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) {
        run();
    }
});
window.addEventListener('resize', () => {
    if (reducedMotion.matches) {
        run();
    }
});
run();

const version = new URLSearchParams(window.location.search).get('version') ?? '';
const status = document.getElementById('status');
const detail = document.getElementById('detail');
detail.textContent = version;

window.vrcxSplash.onStatus((text, percent) => {
    status.textContent = text;
    progress = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : null;
    if (progress === null) {
        delete document.body.dataset.progress;
        detail.textContent = version;
        return;
    }
    document.body.dataset.progress = String(progress);
    document.body.style.setProperty('--progress', String(progress));
    detail.textContent = `${progress}%`;
});
