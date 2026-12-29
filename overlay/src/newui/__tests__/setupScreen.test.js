import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const theme = read('src/newui/newui.css');

/** The variables of the first rule after `start`. */
function variables(css, start) {
    const from = css.indexOf(start);
    expect(from).toBeGreaterThan(-1);
    const block = css.slice(css.indexOf('{', from + start.length - 1) + 1);
    return Object.fromEntries(
        [...block.slice(0, block.indexOf('}')).matchAll(/(--[\w-]+): (#\w+);/g)].map((match) => match.slice(1))
    );
}

/** The New UI's colours in a theme, with the default accent, which has rules of its own. */
const newUi = (dark) => ({
    ...variables(theme, `[data-ui]${dark} {`),
    ...variables(theme, `[data-ui]${dark}[data-theme-color='default'] {`)
});

function expectColours(actual, expected) {
    const shared = Object.keys(actual).filter((name) => name in expected);
    expect(shared).toEqual(
        expect.arrayContaining([
            '--background',
            '--card',
            '--secondary',
            '--sidebar',
            '--primary',
            '--primary-foreground'
        ])
    );
    for (const name of shared) {
        expect([name, actual[name]]).toEqual([name, expected[name]]);
    }
}

const SERVERS = [
    { url: 'http://10.0.0.1:9000', label: 'Home', isDefault: true, signedIn: true },
    { url: 'http://10.0.0.2:9000', label: 'Test', isDefault: false, signedIn: false }
];

it('the progress page keeps its Cancel button between reports, and offers a way back after an error', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    let report;
    const state = { direction: 'to-local', phase: 'download', sent: 1048576, total: 4194304, error: null };
    window.vrcxDesktopAgent = {
        onTransferProgress: (listener) => (report = listener),
        getTransferState: vi.fn().mockResolvedValue(state),
        cancelReturn: vi.fn(),
        abortTransfer: vi.fn()
    };
    await import('../../../client-desktop/transfer.js');
    await vi.waitFor(() => expect(document.querySelector('progress')?.value).toBe(1048576));
    const cancel = button('Cancel');
    report({ ...state, sent: 2097152 });
    expect(button('Cancel')).toBe(cancel);
    expect(cancel.hidden).toBe(false);
    report({ ...state, phase: 'error', error: 'Disk full.' });
    expect(document.querySelector('[role=alert]').textContent).toBe('Disk full.');
    expect(cancel.hidden).toBe(true);
    button('Back to VRCX').click();
    expect(window.vrcxDesktopAgent.abortTransfer).toHaveBeenCalled();
});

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
        getFirstRun: vi.fn().mockResolvedValue({ firstRun: true, serverUrl: null }),
        getReturnInfo: vi.fn().mockResolvedValue({ exists: false, modified: null }),
        returnKeepingLocal: vi.fn().mockResolvedValue({ ok: true }),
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
    localStorage.clear();
    delete window.vrcxDesktopAgent;
    document.body.replaceChildren();
});

describe('the connection screens of the desktop client', () => {
    it.each([
        ['client-desktop/setup.html', ':root {'],
        ['client-desktop/transfer.html', ':root {'],
        ['../client-web/index.html', '.sign-in {']
    ])("%s has the New UI's colours, dark and light", (path, selector) => {
        const page = read(path);
        const light = page.slice(page.indexOf('(prefers-color-scheme: light) {'));
        expectColours(variables(page, selector), newUi('.dark'));
        expectColours(variables(light, selector), newUi(''));
    });

    it("the version-mismatch screen has the New UI's colours, dark and light", () => {
        const styles = read('../client-desktop/shims/version-mismatch-card.ts');
        const pairs = [...styles.matchAll(/(--[\w-]+): light-dark\((#\w+), (#\w+)\);/g)];
        expectColours(Object.fromEntries(pairs.map(([, name, , dark]) => [name, dark])), newUi('.dark'));
        expectColours(Object.fromEntries(pairs.map(([, name, light]) => [name, light])), newUi(''));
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

describe('the first question of a new install', () => {
    const noServers = { listServers: vi.fn().mockResolvedValue([]) };
    const newUiChoice = () => localStorage.getItem('VRCXHeadless_newUi');
    const found = { firstRun: true, serverUrl: 'http://127.0.0.1:9000' };

    it('starts on this computer, with the New UI', async () => {
        const agent = await openPage(noServers);
        expect(document.querySelector('h1').textContent).toBe('Welcome to VRCX');
        expect(newUiChoice()).toBe('true');
        expect(document.querySelector('.primary').textContent).toBe('Use this computer');
        button('Use this computer').click();
        expect(agent.returnKeepingLocal).toHaveBeenCalled();
    });

    it('says why it could not start, and lets the person try again', async () => {
        await openPage({
            ...noServers,
            returnKeepingLocal: vi.fn().mockResolvedValue({ ok: false, error: 'Not now.' })
        });
        button('Use this computer').click();
        await vi.waitFor(() => expect(document.querySelector('.error:not([hidden])')?.textContent).toBe('Not now.'));
        expect(button('Use this computer').disabled).toBe(false);
    });

    it('offers a server that already runs here first, without asking for its address', async () => {
        const agent = await openPage({ ...noServers, getFirstRun: vi.fn().mockResolvedValue(found) });
        expect(document.querySelector('.found').textContent).toContain('127.0.0.1:9000');
        expect(document.querySelector('.primary').textContent).toBe('Connect');
        button('Connect').click();
        await vi.waitFor(() => expect(document.querySelector('input[name=otp]')).not.toBeNull());
        expect(agent.checkTotpSetupNeeded).toHaveBeenCalledWith(found.serverUrl);
    });

    it('comes back to the question from the address, and when the server found does not answer', async () => {
        await openPage({
            ...noServers,
            getFirstRun: vi.fn().mockResolvedValue(found),
            checkTotpSetupNeeded: vi.fn().mockResolvedValue({ ok: false, error: 'No answer.' })
        });
        button('Use another address').click();
        expect(document.querySelector('h1').textContent).toBe('Connect to a server');
        button('Back').click();
        await vi.waitFor(() => expect(button('Use another address')).toBeDefined());
        button('Connect').click();
        await vi.waitFor(() => expect(document.querySelector('.error:not([hidden])')?.textContent).toBe('No answer.'));
    });

    it.each([
        ['Use another address', 'Connect', 'Connect to a server'],
        ['Back', 'Continue', 'Welcome to VRCX']
    ])('stays on the screen "%s" leads to when a server answers late', async (leave, connect, title) => {
        let answer;
        const checkTotpSetupNeeded = vi.fn(() => new Promise((resolve) => (answer = resolve)));
        await openPage({ ...noServers, getFirstRun: vi.fn().mockResolvedValue(found), checkTotpSetupNeeded });
        if (connect === 'Continue') {
            button('Use another address').click();
            document.querySelector('input').value = 'http://10.0.0.9:9000';
        }
        button(connect).click();
        expect(checkTotpSetupNeeded).toHaveBeenCalledOnce();
        button(leave).click();
        await vi.waitFor(() => expect(document.querySelector('h1').textContent).toBe(title));
        answer({ ok: true, needed: false });
        await new Promise((resolve) => setTimeout(resolve));
        expect(document.querySelector('h1').textContent).toBe(title);
    });

    it('leaves the look alone once it was chosen, and on an install that is not new', async () => {
        localStorage.setItem('VRCXHeadless_newUi', 'false');
        await openPage(noServers);
        expect(newUiChoice()).toBe('false');
        localStorage.clear();
        await openPage({
            ...noServers,
            getFirstRun: vi.fn().mockResolvedValue({ firstRun: false, serverUrl: null }),
            getReturnInfo: vi.fn().mockResolvedValue({ exists: true, modified: '2026-12-01T12:00:00Z' })
        });
        expect(newUiChoice()).toBeNull();
        expect(document.body.textContent).toContain('Opens the database already here');
    });
});
