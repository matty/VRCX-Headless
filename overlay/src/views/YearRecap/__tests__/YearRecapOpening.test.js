import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import fork from '../../../localization/fork/en.json';
import { coverApp } from '../cover';

import YearRecapOpening from '../YearRecapOpening.vue';

let wrapper;
const root = () => document.querySelector('.year-recap');
const buttons = () => [...root().querySelectorAll('.pill')].map((button) => button.textContent.trim());

beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="app"><button id="before"></button></div><div class="window-buttons"></div>';
    document.querySelector('#before').focus();
    wrapper = mount(YearRecapOpening, {
        props: { year: 2026 },
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: fork } })] },
        attachTo: document.body
    });
});
afterEach(() => {
    wrapper.unmount();
    vi.useRealTimers();
});

it('says it is getting ready, and after a while that it still is', async () => {
    expect(root().textContent).toContain('Getting ready…');
    expect(root().textContent).toContain('recorded in 2026');
    expect(buttons()).toEqual([]);
    await vi.advanceTimersByTimeAsync(8000);
    expect(root().textContent).toContain('Still getting ready…');
});

it('says what went wrong, and starts over when tried again', async () => {
    await vi.advanceTimersByTimeAsync(8000);
    await wrapper.setProps({ problem: 'failed' });
    expect(root().textContent).toContain('Could not load your year');
    expect(buttons()).toEqual(['Try again', 'Close']);
    root().querySelector('.pill').click();
    expect(wrapper.emitted('retry')).toHaveLength(1);
    await wrapper.setProps({ problem: '' });
    expect(root().textContent).not.toContain('Still');
    await wrapper.setProps({ problem: 'empty' });
    expect(root().textContent).toContain('VRCX recorded nothing in 2026.');
    expect(buttons()).toEqual(['Close']);
});

it('closes with Escape or its button, and keeps the keys from the app', () => {
    const underneath = vi.fn();
    document.addEventListener('keydown', underneath);
    root().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.removeEventListener('keydown', underneath);
    root().querySelector('.corner').click();
    expect(wrapper.emitted('close')).toHaveLength(2);
    expect(underneath).not.toHaveBeenCalled();
});

it('covers the app until the player over it has gone too', () => {
    const app = document.querySelector('#app');
    expect(app.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.window-buttons').hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(root());
    const player = document.body.appendChild(document.createElement('div'));
    const uncover = coverApp(player);
    wrapper.unmount();
    expect(app.hasAttribute('inert')).toBe(true);
    uncover();
    expect(app.hasAttribute('inert')).toBe(false);
    expect(document.activeElement.id).toBe('before');
});
