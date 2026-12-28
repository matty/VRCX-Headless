import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installSheetSwipe } from '../sheetSwipe';

let sheet;
let close;
let remove;

function touch(type, y, { x = 0, time = 0, target = sheet.querySelector('p') } = {}) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
    Object.defineProperty(event, 'timeStamp', { value: time });
    target.dispatchEvent(event);
}

/** Slow enough not to be a flick. */
function pull(from, to, options) {
    touch('touchstart', from, options);
    touch('touchmove', to, options);
    touch('touchend', to, { ...options, time: 5000 });
}

beforeEach(() => {
    document.body.innerHTML = '<div id="sheet"><p></p><input /></div>';
    sheet = document.getElementById('sheet');
    close = vi.fn();
    remove = installSheetSwipe({ sheetAt: () => ({ element: sheet, close }) });
});

afterEach(() => {
    remove();
    document.body.innerHTML = '';
});

describe('pulling a sheet down', () => {
    it('follows the finger, and closes past a third of the way', () => {
        touch('touchstart', 100);
        touch('touchmove', 150);
        expect(sheet.style.transform).toBe('translateY(50px)');
        touch('touchmove', 260);
        touch('touchend', 260, { time: 5000 });
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('goes back after a short pull, and closes on a short flick', () => {
        pull(100, 160);
        expect(close).not.toHaveBeenCalled();
        expect(sheet.style.transform).toBe('');

        touch('touchstart', 100);
        touch('touchmove', 160);
        touch('touchend', 160, { time: 50 });
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('leaves a scroll up, a sideways swipe and a text field alone', () => {
        pull(300, 100);
        touch('touchstart', 100);
        touch('touchmove', 150, { x: 200 });
        touch('touchmove', 400, { x: 200 });
        touch('touchend', 400, { time: 5000 });
        pull(100, 400, { target: sheet.querySelector('input') });
        expect(close).not.toHaveBeenCalled();
    });

    it('lets content that is scrolled down scroll up first', () => {
        sheet.scrollTop = 40;
        pull(100, 400);
        expect(close).not.toHaveBeenCalled();
    });

    it('stops with its listeners removed', () => {
        remove();
        pull(100, 400);
        expect(close).not.toHaveBeenCalled();
    });
});
