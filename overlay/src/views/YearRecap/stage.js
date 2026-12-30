/**
 * Plays the year recap: owns the canvas, the clock and the moves between chapters. The words are the page's own
 * (YearRecapPlayer.vue); an element marked `data-lit` is transparent there and cut out of the picture here, so layout
 * and screen readers keep the text. Without WebGL the words get their colour back and the chapters change plainly.
 */
import { LIGHTS_FRAGMENT, LIGHTS_VERTEX, SCENE_FRAGMENT, SCENE_VERTEX } from './shaders';

const DRAWS = { inside: 0, portal: 1, ring: 2 };
/** Sparks of the portal. */
const SPARKS = 1500;
/** Fewer lights than this cannot draw a number; more are not told apart, and cost. */
const MIN_LIGHTS = 1500;
const MAX_LIGHTS = 20000;
/** Rows in the small copy of the words that their light is made from. */
const GLOW_HEIGHT = 90;
const TAU = Math.PI * 2;
/** Where the closest friends start on their orbits, in turns: far enough apart that their names never meet. */
const STARTS = [0.62, 0.12, 0.87, 0.62, 0.37];

const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const easeOut = (p) => 1 - (1 - p) ** 4;
const easeIn = (p) => p ** 3.2;
const linear = (p) => p;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** How many lights stand for so many people, and whether there is one for each. */
export function lightsFor(people) {
    const count = Math.min(MAX_LIGHTS, Math.max(MIN_LIGHTS, people));
    return { count, isOneEach: count === people };
}

/** The portal's middle, from the top, and its edge. The getting-ready ring is put there too (yearRecap.css). */
export function portalIn(width, height) {
    const isNarrow = width / height < 1;
    const size = Math.min(width * (isNarrow ? 0.72 : 0.5), height * 0.5);
    return { y: height * (isNarrow ? 0.46 : 0.5), size, radius: size * 0.6 };
}

/** A small generator with a fixed seed, so the lights sit the same way in every showing. */
function makeRandom() {
    let seed = 7;
    return (from = 0, to = 1) => {
        seed = (seed * 16807) % 2147483647;
        return from + (to - from) * (seed / 2147483647);
    };
}

function makeProgram(gl, vertex, fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment]
    ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(`Year recap: ${gl.getProgramInfoLog(program)}`);
    }
    const places = new Map();
    return {
        program,
        at(name) {
            if (!places.has(name)) {
                places.set(name, gl.getUniformLocation(program, name));
            }
            return places.get(name);
        }
    };
}

/**
 * @param {{
 *     root: HTMLElement;
 *     canvas: HTMLCanvasElement;
 *     chapters: import('./yearRecap').Chapter[];
 *     days: number[];
 *     orbits: number[];
 *     lights: number;
 *     isCalm: boolean;
 *     onChapter: (index: number) => void;
 *     formatCount: (value: number) => string;
 * }} options
 *   `days` is the time in each day, `orbits` the distance of each closest friend
 */
export function createStage({ root, canvas, chapters, days, orbits, lights, isCalm, onChapter, formatCount }) {
    const sections = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('[data-chapter]')]);
    const find = (selector) => /** @type {HTMLElement | null} */ (root.querySelector(selector));
    const tags = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('[data-friend]')]);
    const [ring, dots, heading, note] = ['[data-ring]', '[data-dots]', '[data-clear] h2', '[data-clear] p'].map(find);
    const indexOf = (id) => chapters.findIndex((chapter) => chapter.id === id);
    const [PEOPLE, CLOSEST] = [indexOf('people'), indexOf('closest')];
    const hasLights = (i) => i >= 0 && (i === PEOPLE || i === CLOSEST);

    const width = () => root.clientWidth;
    const height = () => root.clientHeight;
    const isNarrow = () => width() / height() < 1;
    /** An element's box in the player's own coordinates, which start below the desktop's title bar. */
    function boxOf(element) {
        const outer = root.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
            left: box.left - outer.left,
            top: box.top - outer.top,
            right: box.right - outer.left,
            bottom: box.bottom - outer.top,
            width: box.width,
            height: box.height
        };
    }

    const state = {
        now: 0,
        next: -1,
        tear: -1,
        centre: [0, 0],
        zoom: 1,
        lit: 1,
        grown: 0,
        hovered: -1,
        /** 0: the lights are in orbit, 1: they draw the number. */
        gathered: 0,
        dim: 1,
        pointer: [0, 0],
        pointerGoal: [0, 0]
    };

    /* ---- Graphics card ---- */
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    const random = makeRandom();
    const seeds = new Float32Array(lights * 4);
    const masks = [0, 1].map(() => ({
        canvas: document.createElement('canvas'),
        texture: gl?.createTexture(),
        glow: document.createElement('canvas'),
        glowTexture: gl?.createTexture()
    }));
    let scene, points, corners, seedBuffer, spotBuffer;
    let isDrawing = !!gl;

    function clampTexture(filter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    }

    function setUp() {
        scene = makeProgram(gl, SCENE_VERTEX, SCENE_FRAGMENT);
        points = makeProgram(gl, LIGHTS_VERTEX, LIGHTS_FRAGMENT);
        [corners, seedBuffer, spotBuffer] = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        for (let i = 0; i < lights; i++) {
            // The last number above 2 marks a closest friend.
            const seed =
                i < orbits.length ? [STARTS[i], orbits[i], 0.5, 2.9] : [random(), random(), random(), random()];
            seeds.set(seed, i * 4);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, seedBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);

        const most = Math.max(1, ...days);
        const bars = new Uint8Array(days.length ? days.map((time) => Math.round((time / most) * 255)) : [0]);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, bars.length, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bars);
        clampTexture(gl.NEAREST);
    }

    function giveUp() {
        isDrawing = false;
        root.classList.add('without-gl');
    }

    /** Draws the elements' words in white on black, where the page has them. */
    function paintWords(context, elements, scale) {
        context.setTransform(scale, 0, 0, scale, 0, 0);
        context.fillStyle = '#000';
        context.fillRect(0, 0, width(), height());
        context.fillStyle = '#fff';
        for (const element of elements) {
            const box = boxOf(element);
            const style = getComputedStyle(element);
            context.font = `${style.fontSize} ${style.fontFamily}`;
            const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText('0');
            context.fillText(element.textContent, box.left, box.top + (box.height - up - down) / 2 + up);
        }
    }

    function updateMask(slot, index) {
        if (!isDrawing) {
            return;
        }
        const mask = masks[slot];
        const scale = Math.min(2, devicePixelRatio || 1, 2560 / width());
        const size = [Math.floor(width() * scale), Math.floor(height() * scale)];
        if (mask.canvas.width !== size[0] || mask.canvas.height !== size[1]) {
            [mask.canvas.width, mask.canvas.height] = size;
        }
        paintWords(mask.canvas.getContext('2d'), sections[index].querySelectorAll('[data-lit]'), scale);
        // A tiny copy is soft already: the shader spreads it into the light the words give off.
        [mask.glow.width, mask.glow.height] = [
            Math.max(1, Math.round((GLOW_HEIGHT * width()) / height())),
            GLOW_HEIGHT
        ];
        const small = mask.glow.getContext('2d');
        small.imageSmoothingQuality = 'high';
        small.drawImage(mask.canvas, 0, 0, mask.glow.width, mask.glow.height);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        for (const [unit, texture, source] of /** @type {const} */ ([
            [slot, mask.texture, mask.canvas],
            [3 + slot, mask.glowTexture, mask.glow]
        ])) {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, source);
            clampTexture(gl.LINEAR);
        }
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }

    /** Where each light goes to draw the number of people. */
    let dotSize = 5;
    function placeLights() {
        if (!isDrawing || !dots) {
            return;
        }
        const page = document.createElement('canvas');
        [page.width, page.height] = [width(), height()];
        const context = page.getContext('2d', { willReadFrequently: true });
        paintWords(context, [dots], 1);
        const { data } = context.getImageData(0, 0, page.width, page.height);
        const inside = [];
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 128) {
                inside.push(i / 4);
            }
        }
        const spots = new Float32Array(lights * 2);
        for (let i = 0; i < lights; i++) {
            const pixel = inside[Math.floor(((i + random()) * inside.length) / lights)] ?? 0;
            spots[i * 2] = (pixel % page.width) + random(-0.5, 0.5);
            spots[i * 2 + 1] = page.height - Math.floor(pixel / page.width);
        }
        // Big enough to fill the digits, however many share them.
        dotSize = Math.min(9, Math.max(2.4, Math.sqrt(inside.length / lights) * 0.98));
        gl.bindBuffer(gl.ARRAY_BUFFER, spotBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, spots, gl.STATIC_DRAW);
    }

    /* ---- Drawing ---- */
    /** The canvas gets coarser until the card keeps up. */
    let quality = 1;
    let frameTime = 16;
    function resizeCanvas() {
        if (isDrawing) {
            const scale = Math.min(1.5, devicePixelRatio || 1) * quality;
            canvas.width = Math.max(1, Math.floor(width() * scale));
            canvas.height = Math.max(1, Math.floor(height() * scale));
        }
    }

    const orbitView = () =>
        isNarrow()
            ? { x: width() * 0.5, y: height() * 0.58, size: width() * 0.5 }
            : { x: width() * 0.665, y: height() * 0.49, size: Math.min(width() * 0.315, height() * 0.62) };

    let time = 0;
    function drawScene() {
        const [w, h] = [width(), height()];
        const scale = canvas.width / w;
        const from = chapters[state.now];
        const to = chapters[state.next < 0 ? state.now : state.next];
        const { y: portalTop, size: portalSize } = portalIn(w, h);
        const portal = [w / 2, h - portalTop];
        const ringBox = ring ? boxOf(ring) : { left: 0, top: 0, width: 1, height: 1 };

        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.disable(gl.BLEND);
        gl.useProgram(scene.program);
        const one = (name, value) => gl.uniform1f(scene.at(name), value);
        const two = (name, x, y) => gl.uniform2f(scene.at(name), x, y);
        const corner = gl.getAttribLocation(scene.program, 'a');
        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        two('R', w, h);
        two('C', state.centre[0], h - state.centre[1]);
        two('Pc', portal[0], portal[1]);
        two('Rc', ringBox.left + ringBox.width / 2, h - ringBox.top - ringBox.height / 2);
        two('Mo', state.pointer[0], -state.pointer[1]);
        one('T', time);
        one('W', state.tear);
        one('Z', state.zoom);
        one('Px', scale);
        one('Pr', portalSize);
        one('Rr', Math.max(1, ringBox.width / 2));
        one('Nd', Math.max(1, days.length));
        one('Gr', state.grown);
        one('Hv', state.hovered);
        one('La', state.lit);
        one('Lb', 1);
        one('mdA', DRAWS[from.draws]);
        one('mdB', DRAWS[to.draws]);
        one('Dim', state.dim);
        // The dark at the far end of the portal is where the first chapter's words will be.
        one('Core', state.now === 0 && state.next < 0 ? 1 : 0);
        gl.uniform3fv(scene.at('aA'), rgb(from.light));
        gl.uniform3fv(scene.at('aB'), rgb(to.light));
        gl.uniform1i(scene.at('mA'), 0);
        gl.uniform1i(scene.at('mB'), 1);
        gl.uniform1i(scene.at('Dy'), 2);
        gl.uniform1i(scene.at('gA'), 3);
        gl.uniform1i(scene.at('gB'), 4);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        drawLights(state.now, false, { w, h, scale, portal, portalSize });
        if (state.next >= 0) {
            drawLights(state.next, true, { w, h, scale, portal, portalSize });
        }
    }

    function drawLights(index, isInsideTear, { w, h, scale, portal, portalSize }) {
        const isPortal = chapters[index].draws === 'portal';
        if (!isPortal && !hasLights(index)) {
            return;
        }
        gl.useProgram(points.program);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        for (const [buffer, name, size] of /** @type {const} */ ([
            [seedBuffer, 'a', 4],
            [spotBuffer, 'b', 2]
        ])) {
            const place = gl.getAttribLocation(points.program, name);
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            if (name === 'b' && !dots) {
                gl.disableVertexAttribArray(place);
                gl.vertexAttrib2f(place, 0, 0);
            } else {
                gl.enableVertexAttribArray(place);
                gl.vertexAttribPointer(place, size, gl.FLOAT, false, 0, 0);
            }
        }
        const one = (name, value) => gl.uniform1f(points.at(name), value);
        const two = (name, x, y) => gl.uniform2f(points.at(name), x, y);
        const view = orbitView();
        // The lights keep clear of the words over them.
        if (heading && note) {
            const [title, text] = [boxOf(heading), boxOf(note)];
            const right = Math.max(title.left + title.width * 0.8, text.left + text.width * 0.9);
            gl.uniform4f(points.at('Tb'), title.left, h - text.bottom, isNarrow() ? w : right, h - title.top);
        } else {
            gl.uniform4f(points.at('Tb'), -999, -999, -999, -999);
        }
        two('R', w, h);
        two('O', view.x, h - view.y);
        two('Pc', portal[0], portal[1]);
        two('C', state.centre[0], h - state.centre[1]);
        gl.uniform3f(points.at('K'), isPortal ? 1 : 0, isPortal ? 0 : state.gathered, 0);
        one('T', time);
        one('Px', scale);
        one('Os', view.size);
        one('Pr', portalSize);
        one('Ds', dotSize);
        one('Z', state.zoom);
        one('W', state.tear);
        one('In', isInsideTear ? 1 : 0);
        one('Al', isPortal ? 0.62 * state.dim * Math.max(0, 1 - (state.zoom - 1) * 0.12) : 1);
        const skipped = isPortal ? orbits.length : 0;
        gl.drawArrays(gl.POINTS, skipped, isPortal ? Math.min(SPARKS, lights) - skipped : lights);
    }

    /** Where each name is beside its light, which it slides to when another one is in the way. */
    const offsets = tags.map(() => /** @type {[number, number] | null} */ (null));

    /** The names go round with their lights, on whichever side of them is free. */
    function moveTags() {
        const view = orbitView();
        const placed = [];
        const centres = tags.map((_, i) => {
            const angle = STARTS[i] * TAU + (time * 0.16) / 1.5;
            const [x, y] = [Math.cos(angle) * orbits[i], Math.sin(angle) * orbits[i]];
            return [view.x + (x * 0.96 + y * 0.12) * view.size, view.y - (y * 0.5 - x * 0.12) * view.size];
        });
        tags.forEach((tag, i) => {
            const [x, y] = centres[i];
            const [w, h] = [tag.offsetWidth, tag.offsetHeight];
            const [right, left, below, above] = [
                [16, -h / 2],
                [-w - 16, -h / 2],
                [-w / 2, 12],
                [-w / 2, -h - 12]
            ];
            const sides = isNarrow() ? [below, above, right, left] : [right, left, below, above];
            /** How much of a name on this side would be over another name, a light or the edge. */
            const covered = ([dx, dy]) => {
                const box = [x + dx, y + dy, x + dx + w, y + dy + h];
                const overlap = ([l, t, r, b]) =>
                    Math.max(0, Math.min(r, box[2]) - Math.max(l, box[0])) *
                    Math.max(0, Math.min(b, box[3]) - Math.max(t, box[1]));
                const edge = Math.max(0, 6 - box[0], box[2] - width() + 6) * h;
                const others = centres.filter((_, n) => n !== i).map(([cx, cy]) => [cx - 9, cy - 9, cx + 9, cy + 9]);
                return [...placed, ...others].reduce((sum, other) => sum + overlap(other), edge);
            };
            const amounts = sides.map(covered);
            const goal = sides[amounts.indexOf(Math.min(...amounts))];
            const [fromX, fromY] = offsets[i] ?? goal;
            const offset = /** @type {[number, number]} */ ([
                fromX + (goal[0] - fromX) * 0.12,
                fromY + (goal[1] - fromY) * 0.12
            ]);
            offsets[i] = offset;
            placed.push([x + goal[0] - 4, y + goal[1] - 2, x + goal[0] + w + 4, y + goal[1] + h + 2]);
            const tagLeft = Math.min(width() - w - 6, Math.max(6, x + offset[0]));
            tag.style.transform = `translate(${tagLeft.toFixed(1)}px, ${(y + offset[1]).toFixed(1)}px)`;
            tag.style.textAlign = goal === left ? 'right' : goal === right ? 'left' : 'center';
            tag.style.opacity = String(Math.max(0, 1 - state.gathered * 2));
        });
    }

    /** The words are torn along with the picture. */
    function clipWords() {
        if (state.next < 0 || state.tear <= 0) {
            return;
        }
        const [x, y] = state.centre;
        const r = state.tear;
        sections[state.next].style.clipPath = `circle(${r}px at ${x}px ${y}px)`;
        sections[state.now].style.clipPath =
            `path(evenodd,"M0 0H${width()}V${height()}H0ZM${x - r} ${y}` +
            `a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z")`;
    }

    const moves = new Set();
    let last = 0;
    let request = 0;
    function frame(at) {
        request = requestAnimationFrame(frame);
        const passed = at - last;
        // Behind another window it only has to look alive: VRChat may be the one that needs the card.
        if (passed < 100 && moves.size === 0 && !document.hasFocus()) {
            return;
        }
        last = at;
        time = isCalm ? 8 : time + Math.min(0.05, passed / 1000);
        if (passed < 100) {
            frameTime = frameTime * 0.95 + passed * 0.05;
            if (frameTime > 30 && quality > 0.5) {
                quality *= 0.8;
                frameTime = 16;
                resizeCanvas();
            }
        }
        for (const move of moves) {
            const p = Math.min(1, (at - move.start) / move.length);
            if (p >= 0) {
                state[move.key] = move.from + (move.to - move.from) * move.ease(p);
            }
            if (p >= 1) {
                moves.delete(move);
                move.done();
            }
        }
        state.pointer = state.pointer.map((value, i) => value + (state.pointerGoal[i] - value) * 0.06);
        clipWords();
        if (isDrawing) {
            drawScene();
        }
        if (CLOSEST >= 0 && (state.now === CLOSEST || state.next === CLOSEST)) {
            moveTags();
        }
    }

    /** @returns {Promise<void>} When it is there; at once for someone who wants no motion */
    function moveTo(key, to, length, ease = easeOut, delay = 0) {
        return new Promise((done) => {
            for (const move of moves) {
                if (move.key === key) {
                    moves.delete(move);
                    move.done();
                }
            }
            if (isCalm) {
                state[key] = to;
                done();
                return;
            }
            moves.add({ key, from: state[key], to, length, ease, start: performance.now() + delay, done });
        });
    }

    /* ---- Chapters ---- */
    let current = -1;
    let isBusy = false;
    let isOver = false;
    let entered = 0;

    function countUp(section, slot) {
        const numbers = /** @type {HTMLElement[]} */ ([...section.querySelectorAll('[data-count]')]);
        if (numbers.length === 0 || isCalm) {
            return;
        }
        const token = entered;
        const start = performance.now() + 150;
        const step = (at) => {
            if (isOver) {
                return;
            }
            const p = token === entered ? Math.min(1, Math.max(0, (at - start) / 1700)) : 1;
            for (const number of numbers) {
                number.textContent = formatCount(Number(number.dataset.count) * easeOut(p));
            }
            if (token === entered) {
                updateMask(state.next >= 0 ? slot : 0, current);
                if (p < 1) {
                    requestAnimationFrame(step);
                }
            }
        };
        step(start);
    }

    function enter(index, slot) {
        const section = sections[index];
        entered++;
        section.classList.add('is-on');
        section.style.clipPath = '';
        sections.forEach((other) => (other.inert = other !== section));
        onChapter(index);
        state.dim = chapters[index].id === 'end' ? 0.5 : state.dim;
        updateMask(slot, index);
        countUp(section, slot);
        if (chapters[index].draws === 'ring') {
            state.grown = 0;
            state.hovered = -1;
            void moveTo('grown', 1, 2400, easeInOut, 250);
        } else if (index === PEOPLE) {
            state.gathered = 0;
            void moveTo('gathered', 1, 2200, linear, 300);
        }
    }

    function settle(index) {
        current = state.now = index;
        state.next = -1;
        state.tear = -1;
        state.zoom = 1;
        state.lit = 1;
    }

    async function goTo(index, x = width() / 2, y = height() / 2) {
        if (isBusy || isOver || index < 0 || index >= chapters.length || index === current) {
            return;
        }
        isBusy = true;
        const was = current;
        if (was < 0 || isCalm) {
            for (const section of sections) {
                section.classList.remove('is-on', 'was-on');
                section.style.clipPath = '';
            }
            settle(index);
            state.dim = 1;
            state.gathered = index === CLOSEST ? 0 : state.gathered;
            enter(index, 0);
        } else if (was === 0 && index === 1) {
            const section = sections[0];
            const fade = section.animate(
                [
                    { opacity: 1, transform: 'none' },
                    { opacity: 0, transform: 'scale(1.5)' }
                ],
                { duration: 500, fill: 'both', easing: 'ease-in' }
            );
            await moveTo('zoom', 42, 1900, easeIn);
            section.classList.remove('is-on');
            fade.cancel();
            settle(1);
            state.lit = 0;
            enter(1, 0);
            void moveTo('lit', 1, 900);
        } else if (hasLights(was) && hasLights(index)) {
            const section = sections[was];
            const fade = section.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'both' });
            settle(index);
            enter(index, 0);
            state.gathered = index === CLOSEST ? 1 : 0;
            void moveTo('gathered', index === CLOSEST ? 0 : 1, 2400, linear);
            // Going back before it has faded would leave its chapter hidden.
            await fade.finished;
            section.classList.remove('is-on');
            fade.cancel();
        } else {
            const section = sections[was];
            section.classList.replace('is-on', 'was-on');
            Object.assign(state, { next: index, centre: [x, y], tear: 1, dim: 1 });
            if (index === CLOSEST) {
                state.gathered = 0;
            }
            current = index;
            enter(index, 1);
            clipWords();
            await moveTo(
                'tear',
                Math.hypot(Math.max(x, width() - x), Math.max(y, height() - y)) * 1.45,
                1500,
                easeInOut
            );
            section.classList.remove('was-on');
            section.style.clipPath = sections[index].style.clipPath = '';
            updateMask(0, index);
            settle(index);
        }
        isBusy = false;
    }

    function resize() {
        if (isOver) {
            return;
        }
        resizeCanvas();
        placeLights();
        if (current >= 0) {
            updateMask(state.next >= 0 ? 1 : 0, current);
        }
    }

    if (isDrawing) {
        try {
            setUp();
        } catch (err) {
            console.error(err);
            giveUp();
        }
    } else {
        giveUp();
    }
    canvas.addEventListener('webglcontextlost', giveUp);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    request = requestAnimationFrame(frame);

    return {
        goTo,
        next: (x, y) => goTo(current + 1, x, y),
        back: () => goTo(current - 1),
        /** @param {number} index The day under the pointer, or -1 */
        setHoveredDay(index) {
            state.hovered = index;
        },
        /** @param {number} x @param {number} y Both -1 to 1 */
        setPointer(x, y) {
            state.pointerGoal = [x, y];
        },
        destroy() {
            isOver = true;
            cancelAnimationFrame(request);
            observer.disconnect();
            canvas.removeEventListener('webglcontextlost', giveUp);
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
        }
    };
}
