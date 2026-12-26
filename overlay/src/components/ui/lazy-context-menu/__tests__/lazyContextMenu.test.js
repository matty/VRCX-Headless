import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

const opened = vi.hoisted(() => []);

// Upstream's menu, reduced to what the lazy one relies on: its trigger answers a `contextmenu` event.
vi.mock('../../context-menu', () => ({
    ContextMenu: { template: '<div data-testid="real-menu"><slot /></div>' },
    ContextMenuTrigger: {
        template: '<div @contextmenu.capture="record"><slot /></div>',
        methods: { record: ({ clientX, clientY }) => opened.push([clientX, clientY]) }
    },
    ContextMenuContent: { template: '<div data-testid="real-content"><slot /></div>' },
    ContextMenuItem: {},
    ContextMenuSeparator: {},
    ContextMenuShortcut: {}
}));

import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '..';

const components = { ContextMenu, ContextMenuContent, ContextMenuTrigger };

const mountNested = () =>
    mount(
        {
            components,
            template: `
                <ContextMenu>
                    <ContextMenuTrigger as-child>
                        <div class="outer">
                            <ContextMenu>
                                <ContextMenuTrigger as-child><b class="inner">x</b></ContextMenuTrigger>
                                <ContextMenuContent>inner menu</ContextMenuContent>
                            </ContextMenu>
                        </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>outer menu</ContextMenuContent>
                </ContextMenu>`
        },
        { attachTo: document.body }
    );

const menus = (wrapper) => wrapper.findAll('[data-testid="real-content"]').map((menu) => menu.text());

const pointer = (type, pointerType) =>
    Object.assign(new MouseEvent(type, { bubbles: true, clientX: 7, clientY: 8 }), { pointerType });

describe('lazy context menu', () => {
    let wrapper;

    beforeEach(() => {
        vi.useFakeTimers();
        opened.length = 0;
        wrapper = mountNested();
    });

    afterEach(() => {
        wrapper.unmount();
        vi.useRealTimers();
    });

    test('builds no menu until one is asked for', () => {
        expect(wrapper.find('[data-testid="real-menu"]').exists()).toBe(false);
    });

    test('a right click opens the menu at the pointer, each time', async () => {
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 });
        wrapper.find('.outer').element.dispatchEvent(event);
        await nextTick();
        expect(event.defaultPrevented).toBe(true);
        expect(menus(wrapper)).toEqual(['outer menu']);

        await wrapper.find('.outer').trigger('contextmenu', { clientX: 50, clientY: 60 });
        expect(opened).toEqual([
            [30, 40],
            [50, 60]
        ]);
    });

    test('of nested triggers only the innermost opens', async () => {
        await wrapper.find('.inner').trigger('contextmenu');
        expect(menus(wrapper)).toEqual(['inner menu']);
    });

    test('a long touch opens the innermost menu; a short touch or a held mouse button does not', async () => {
        const inner = wrapper.find('.inner').element;
        inner.dispatchEvent(pointer('pointerdown', 'touch'));
        vi.advanceTimersByTime(300);
        inner.dispatchEvent(pointer('pointerup', 'touch'));
        inner.dispatchEvent(pointer('pointerdown', 'mouse'));
        vi.advanceTimersByTime(2000);
        await nextTick();
        expect(menus(wrapper)).toEqual([]);

        inner.dispatchEvent(pointer('pointerdown', 'touch'));
        vi.advanceTimersByTime(700);
        await nextTick();
        expect(menus(wrapper)).toEqual(['inner menu']);
        expect(opened).toEqual([[7, 8]]);
    });
});
