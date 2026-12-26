import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const page = readFileSync(resolve(root, 'client-desktop/setup.html'), 'utf8');
const theme = readFileSync(resolve(root, 'src/newui/newui.css'), 'utf8');

/** The variables of the first rule after `start`. */
function variables(css, start) {
    const from = css.indexOf(start);
    expect(from).toBeGreaterThan(-1);
    const block = css.slice(css.indexOf('{', from + start.length - 1) + 1);
    return Object.fromEntries(
        [...block.slice(0, block.indexOf('}')).matchAll(/(--[\w-]+): (#\w+);/g)].map((match) => match.slice(1))
    );
}

const SERVERS = [
    { url: 'http://10.0.0.1:9000', label: 'Home', isDefault: true, signedIn: true },
    { url: 'http://10.0.0.2:9000', label: 'Test', isDefault: false, signedIn: false }
];

async function openPage(agent) {
    document.body.innerHTML = '<div id="root"></div>';
    window.vrcxDesktopAgent = {
        listServers: vi.fn().mockResolvedValue(SERVERS),
        takeSignInUrl: vi.fn().mockResolvedValue(null),
        getCaCertStatus: vi.fn().mockResolvedValue({ imported: false }),
        setDefaultServer: vi.fn().mockResolvedValue(undefined),
        switchServer: vi.fn().mockResolvedValue({ ok: true }),
        checkTotpSetupNeeded: vi.fn().mockResolvedValue({ ok: true, needed: false }),
        oidcConfig: vi.fn().mockResolvedValue({ enabled: false }),
        connectToServer: vi.fn().mockResolvedValue({ ok: false, error: 'Wrong code.' }),
        ...agent
    };
    vi.resetModules();
    await import('../../../client-desktop/setup.js');
    await vi.waitFor(() => expect(document.querySelector('h1')).not.toBeNull());
    return window.vrcxDesktopAgent;
}

const button = (text) => [...document.querySelectorAll('button')].find((el) => el.textContent.includes(text));

afterEach(() => {
    delete window.vrcxDesktopAgent;
    document.body.replaceChildren();
});

describe('the connection screens of the desktop client', () => {
    it.each([
        ['dark', '[data-ui].dark {', ':root {'],
        ['light', '[data-ui] {', 'light) {\n                :root {']
    ])("has the New UI's %s colours", (_theme, inTheme, inPage) => {
        const expected = variables(theme, inTheme);
        const actual = variables(page, inPage);
        const shared = Object.keys(actual).filter((name) => name in expected);
        expect(shared).toEqual(expect.arrayContaining(['--background', '--card', '--secondary', '--sidebar']));
        for (const name of shared) {
            expect([name, actual[name]]).toEqual([name, expected[name]]);
        }
    });

    it('reuses the stored session of a picked server', async () => {
        const agent = await openPage();
        button('Home').click();
        expect(agent.switchServer).toHaveBeenCalledWith(SERVERS[0].url);
        expect(agent.checkTotpSetupNeeded).not.toHaveBeenCalled();
    });

    it('changes the default without connecting', async () => {
        const agent = await openPage();
        expect(button('Home').textContent).toContain('Default');
        button('Set default').click();
        expect(agent.setDefaultServer).toHaveBeenCalledWith(SERVERS[1].url);
        expect(agent.switchServer).not.toHaveBeenCalled();
    });

    it('asks for a code where there is no session, and says when it is wrong', async () => {
        const agent = await openPage();
        button('Test').click();
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('input[name=otp]')));
        expect(agent.switchServer).not.toHaveBeenCalled();
        document.activeElement.value = '123456';
        button('Connect').click();
        expect(agent.connectToServer).toHaveBeenCalledWith(SERVERS[1].url, '123456');
        await vi.waitFor(() => expect(document.querySelector('[role=alert]').textContent).toBe('Wrong code.'));
    });

    it('goes back to the list when a server cannot be reached', async () => {
        await openPage({ checkTotpSetupNeeded: vi.fn().mockResolvedValue({ ok: false, error: 'No answer.' }) });
        button('Test').click();
        await vi.waitFor(() => expect(document.querySelector('[role=alert]').textContent).toBe('No answer.'));
        expect(button('Home')).toBeDefined();
    });
});
