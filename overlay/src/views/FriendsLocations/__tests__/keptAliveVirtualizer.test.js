import { afterEach, expect, test, vi } from 'vitest';

const core = vi.hoisted(() => ({ emit: null, measureElement: vi.fn(() => 94) }));

vi.mock('@tanstack/vue-virtual', () => ({
    observeElementRect: (instance, cb) => {
        core.emit = cb;
    },
    measureElement: core.measureElement
}));

import { keptAliveVirtualizerOptions as options } from '../keptAliveVirtualizer';

const element = document.createElement('div');
afterEach(() => element.remove());

test('keeps the last window size while the list is off the document', () => {
    const onRect = vi.fn();
    options.observeElementRect({ scrollElement: element }, onRect);

    document.body.append(element);
    core.emit({ width: 800, height: 600 });
    element.remove();
    core.emit({ width: 0, height: 0 });

    expect(onRect.mock.calls).toEqual([[{ width: 800, height: 600 }]]);
});

test('takes the estimate for a row that is off the document, and measures one that is on it', () => {
    const instance = { indexFromElement: () => 3, options: { estimateSize: (index) => index * 10 } };
    expect(options.measureElement(element, undefined, instance)).toBe(30);
    document.body.append(element);
    expect(options.measureElement(element, undefined, instance)).toBe(94);
});
