import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'VRCXHeadless_newUiPageStyle';
const marked = () => document.documentElement.getAttribute('data-new-ui-page-style');

async function load() {
    vi.resetModules();
    return import('../pageStyle');
}

beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-new-ui-page-style');
});

describe('the page style', () => {
    it('is raised until another is picked', async () => {
        const { pageStyle } = await load();
        expect(pageStyle.value).toBe('raised');
        expect(marked()).toBe('raised');
    });

    it('applies a pick at once and reads it back as the app loads', async () => {
        const { setPageStyle } = await load();
        setPageStyle('flush');
        expect(marked()).toBe('flush');
        const { pageStyle } = await load();
        expect(pageStyle.value).toBe('flush');
        expect(marked()).toBe('flush');
    });

    it('takes a value it does not know for the default', async () => {
        localStorage.setItem(KEY, 'floating');
        expect((await load()).pageStyle.value).toBe('raised');
    });
});
