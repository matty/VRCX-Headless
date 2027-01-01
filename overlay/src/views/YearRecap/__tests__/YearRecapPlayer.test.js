import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import en from '../../../localization/en.json';
import fork from '../../../localization/fork/en.json';

vi.mock('../../../stores', () => ({ useUserStore: () => ({ currentUser: { displayName: 'Hazel' } }) }));

const { default: YearRecapPlayer } = await import('../YearRecapPlayer.vue');
const { yearRange } = await import('../yearRecap');

const HOUR = 3600000;
const { from, to, days } = yearRange(2026);
const people = ['Miru', 'Tofu', 'Kestrel', 'Ondine', 'Pax', 'Sixth'].map((displayName, i) => ({
    userId: `usr_${i}`,
    displayName,
    timeMs: (60 - i * 10) * HOUR,
    instances: 1
}));
const RECAP = {
    from,
    to,
    firstRecordedAt: days[60],
    timeMs: 1284 * HOUR,
    visits: 700,
    worldCount: 612,
    worlds: [
        { worldId: 'wrld_1', worldName: 'Lantern Lake', timeMs: 186 * HOUR, visits: 71 },
        { worldId: 'wrld_2', worldName: '', timeMs: HOUR / 2, visits: 1 }
    ],
    peopleCount: 4312,
    people,
    newFriendCount: 53,
    newFriends: people.map((person) => ({ ...person, since: from })),
    days: days.map((_, i) => (i === 213 ? 16 * HOUR : HOUR))
};

/** Answers whatever is asked of a graphics card, and counts what is drawn. */
function fakeWebGl() {
    const drawArrays = vi.fn();
    const known = { drawArrays, getProgramParameter: () => true, getAttribLocation: () => 0, getExtension: () => null };
    return new Proxy(known, {
        get: (target, name) => target[name] ?? (/^[A-Z_0-9]+$/.test(String(name)) ? 1 : () => ({}))
    });
}
const page = {
    setTransform: () => {},
    fillRect: () => {},
    fillText: vi.fn(),
    drawImage: () => {},
    measureText: () => ({ fontBoundingBoxAscent: 1, fontBoundingBoxDescent: 1 }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) })
};

let gl;
let wrapper;
let frames;
let now;

/** Runs the player's clock on, a frame at a time. */
async function wait(ms) {
    for (const end = now + ms; now < end;) {
        now += 50;
        const due = frames.splice(0);
        due.forEach((frame) => frame(now));
        await flushPromises();
    }
}

function open(recap = RECAP) {
    const i18n = createI18n({
        legacy: false,
        locale: 'en',
        messages: { en: { ...en, ...fork, view: { ...en.view, ...fork.view } } }
    });
    wrapper = mount(YearRecapPlayer, {
        props: { year: 2026, days, recap },
        global: { plugins: [i18n] },
        attachTo: document.body
    });
    return flushPromises();
}
const root = () => document.querySelector('.year-recap');
const shown = () => root().querySelector('section.is-on')?.dataset.chapter;
const press = (key) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

beforeEach(() => {
    now = 1000;
    frames = [];
    gl = fakeWebGl();
    document.body.innerHTML = '<div id="root"><button id="before"></button></div><div class="window-buttons"></div>';
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal(
        'ResizeObserver',
        class {
            observe() {}
            disconnect() {}
        }
    );
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(80);
    HTMLCanvasElement.prototype.getContext = /** @type {any} */ ((kind) => (kind === 'webgl' ? gl : page));
    Element.prototype.animate = /** @type {any} */ (() => ({ finished: Promise.resolve(), cancel: () => {} }));
});

afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete Element.prototype.animate;
});

describe('the year recap', () => {
    it('goes through the year, one chapter after another, and back', async () => {
        await open();
        expect(shown()).toBe('portal');
        expect(root().textContent).toContain('Hazel, 2026 is through here');
        await wait(200);
        expect(gl.drawArrays).toHaveBeenCalled();

        root().querySelector('.pill').click();
        await wait(4500);
        expect(shown()).toBe('hours');
        const hours = root().querySelector('[data-chapter=hours]').textContent;
        expect(hours).toContain('1,284');
        expect(hours).toContain('That is 53.5 days');
        expect(hours).toContain('records start on March 2, 2026');

        for (const id of ['days', 'worlds', 'people', 'closest', 'friends', 'end']) {
            press('ArrowRight');
            await wait(3000);
            expect(shown()).toBe(id);
            expect(root().querySelectorAll('section.was-on')).toHaveLength(0);
            expect(root().querySelector(`[data-chapter=${id}]`).inert).toBe(false);
        }
        press('ArrowLeft');
        await wait(3000);
        expect(shown()).toBe('friends');
        // The app's own shortcuts stay out of it.
        const underneath = vi.fn();
        document.addEventListener('keydown', underneath);
        press('ArrowLeft');
        document.removeEventListener('keydown', underneath);
        expect(underneath).not.toHaveBeenCalled();
    });

    it('keeps a chapter on screen when someone turns back while it fades', async () => {
        await open();
        root().querySelectorAll('.steps button')[4].click();
        await wait(3000);
        expect(shown()).toBe('people');
        let endFade;
        const finished = new Promise((done) => (endFade = done));
        Element.prototype.animate = /** @type {any} */ (() => ({ finished, cancel: () => {} }));
        press('ArrowRight');
        await wait(100);
        press('ArrowLeft');
        await wait(100);
        endFade();
        await wait(100);
        expect(root().querySelectorAll('section.is-on')).toHaveLength(1);
        expect(shown()).toBe('closest');
        press('ArrowLeft');
        await wait(3000);
        expect(shown()).toBe('people');
    });

    it('says what the year held', async () => {
        await open();
        const text = (id) => root().querySelector(`[data-chapter=${id}]`).textContent;
        expect(text('days')).toContain('Longest day');
        expect(text('days')).toContain('16 hours');
        expect(text('days')).toContain('August 2');
        expect(text('worlds')).toContain('Out of 612 worlds');
        expect(text('worlds')).toContain('Unknown world30 minutes');
        expect(text('people')).toContain('one light here for each');
        expect(text('closest')).toContain('Miru stayed closest');
        expect(text('closest')).not.toContain('Sixth');
        expect(text('friends')).toContain('and 47 more');
    });

    it('tells the day under the pointer', async () => {
        await open();
        root().querySelectorAll('.steps button')[2].click();
        await wait(3000);
        const ring = root().querySelector('[data-ring]');
        ring.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: 0, width: 200, height: 200 });
        // Straight up is where the year starts; a little to the right of it is 1 January.
        root().dispatchEvent(new MouseEvent('pointermove', { clientX: 100.5, clientY: 20, bubbles: true }));
        await flushPromises();
        expect(ring.textContent).toContain('Thursday');
        expect(ring.textContent).toContain('January 1');
    });

    it('covers the app but not the window buttons, and gives it back', async () => {
        document.querySelector('#before').focus();
        const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function () {
            // A browser does not focus what is hidden.
            expect(this.classList).toContain('is-open');
        });
        await open();
        expect(focus).toHaveBeenCalledTimes(1);
        expect(wrapper.emitted('shown')).toHaveLength(1);
        expect(wrapper.emitted('opened')).toHaveLength(1);
        focus.mockRestore();
        const [app, buttons] = [document.querySelector('#root'), document.querySelector('.window-buttons')];
        expect(app.hasAttribute('inert')).toBe(true);
        expect(buttons.hasAttribute('inert')).toBe(false);
        press('Escape');
        await flushPromises();
        expect(wrapper.emitted('close')).toHaveLength(1);
        wrapper.unmount();
        expect(app.hasAttribute('inert')).toBe(false);
        expect(document.activeElement.id).toBe('before');
    });

    it('is still readable without a graphics card or motion', async () => {
        gl = null;
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        await open();
        expect(root().classList).toContain('without-gl');
        for (let i = 0; i < 7; i++) {
            press(' ');
            await flushPromises();
        }
        expect(shown()).toBe('end');
        root().querySelector('[data-to="0"]').click();
        await flushPromises();
        expect(shown()).toBe('portal');
    });
});
