import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { defineComponent, h, KeepAlive, nextTick, onActivated, ref, Teleport, watch } from 'vue';
import { mount } from '@vue/test-utils';

import { usePauseWhileHidden } from '../pauseWhileHidden';

const count = ref(0);
const isMenuOpen = ref(false);
const seen = { renders: 0, watched: [], activated: [] };

const Leaf = defineComponent({
    setup() {
        watch(count, (value) => seen.watched.push(value));
        onActivated(() => {
            watch(count, () => {}, { immediate: true });
            seen.activated.push(count.value);
        });
        return () => {
            seen.renders++;
            return [
                h('p', count.value),
                h(Teleport, { to: 'body' }, [isMenuOpen.value ? h('div', { class: 'menu' }, 'open') : null])
            ];
        };
    }
});
const Page = defineComponent({
    setup() {
        usePauseWhileHidden();
        return () => h('main', [h(Leaf)]);
    }
});
const Other = defineComponent({ render: () => h('aside') });
const route = ref('page');
const App = defineComponent({
    setup: () => () => h(KeepAlive, null, { default: () => h(route.value === 'page' ? Page : Other) })
});

let wrapper;
beforeEach(() => {
    vi.useFakeTimers();
    count.value = 0;
    isMenuOpen.value = false;
    route.value = 'page';
    Object.assign(seen, { renders: 0, watched: [], activated: [] });
    wrapper = mount(App);
});
afterEach(() => {
    wrapper.unmount();
    vi.useRealTimers();
});

const show = async (name) => {
    route.value = name;
    await nextTick();
};

test('a hidden page neither renders nor runs its watchers until it is shown', async () => {
    await show('other');
    vi.advanceTimersByTime(1000);
    const { renders } = seen;
    for (let i = 0; i < 5; i++) {
        count.value++;
        await nextTick();
    }
    expect(seen.renders).toBe(renders);
    expect(seen.watched).toEqual([]);

    await show('page');
    expect(wrapper.find('p').text()).toBe('5');
    expect(seen.renders).toBe(renders + 1);
    expect(seen.watched).toEqual([5]);
    expect(seen.activated.at(-1)).toBe(5);

    count.value++;
    await nextTick();
    expect(wrapper.find('p').text()).toBe('6');
});

test('works again each time the page is left', async () => {
    for (let round = 0; round < 3; round++) {
        await show('other');
        vi.advanceTimersByTime(1000);
        const { renders } = seen;
        count.value++;
        await nextTick();
        expect(seen.renders).toBe(renders);
        await show('page');
        expect(wrapper.find('p').text()).toBe(String(count.value));
    }
});

test('coming back at once never pauses it', async () => {
    await show('other');
    vi.advanceTimersByTime(500);
    await show('page');
    vi.advanceTimersByTime(5000);
    count.value = 3;
    await nextTick();
    expect(wrapper.find('p').text()).toBe('3');
});

test('waits for what the page had open to close', async () => {
    isMenuOpen.value = true;
    await nextTick();
    await show('other');
    vi.advanceTimersByTime(3000);
    expect(document.querySelector('.menu')).not.toBeNull();
    isMenuOpen.value = false;
    await nextTick();
    expect(document.querySelector('.menu')).toBeNull();
    vi.advanceTimersByTime(1000);
    const { renders } = seen;
    count.value++;
    await nextTick();
    expect(seen.renders).toBe(renders);
});

test('a page thrown away while hidden leaves nothing running', async () => {
    await show('other');
    vi.advanceTimersByTime(1000);
    count.value++;
    wrapper.unmount();
    await nextTick();
    expect(seen.watched).toEqual([]);
    wrapper = mount(App);
});
