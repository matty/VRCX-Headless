/**
 * What the desktop shows when it and its server speak different versions:
 * a prompt to update, over the whole window.
 *
 * The link refuses every RPC from then on. At start-up that comes before the
 * app has mounted, and the app then cannot start: with table layouts an
 * older install left in `localStorage` it stops before `app.mount()`, on a
 * blank window, and without them it shows a VRChat sign-in form that cannot
 * work. So this is plain markup that needs nothing of the app: no toast (no
 * Toaster is mounted), no store (they need `app.use()`), no translations.
 *
 * It needs only what works without RPC: the main process
 * (`vrcxDesktopAgent`, `electron`) and the native `AppApi`.
 */
import type { ProtocolCloseReasonType } from '../../shared/protocol/messages.ts';
import { asText } from '../../shared/protocol/text.ts';
import { links } from '../../vrcx-patched/src/shared/constants/link.js';
import { compareForkVersions, getForkAssetOfInterest } from '../../vrcx-patched/src/shared/utils/forkUpdateAsset.js';

export const MISMATCH_PROMPT_ID = 'vrcx-version-mismatch';
const RELEASES_URL = `${links.github}/releases`;
const PROGRESS_INTERVAL_MS = 500;

type Update = { version: string; downloadUrl: string; hashString: string; size: number };

/** The bare version in `AppApi.GetVersion()`'s `VRCX 20261114.10.0`, or '' for a build without one. */
async function installedVersion(): Promise<string> {
    const version = await AppApi.GetVersion().catch(() => '');
    return /\d+\.\d+\.\d+$/.exec(String(version ?? ''))?.[0] ?? '';
}

/**
 * The release this app can install to match its server.
 *
 * @throws With the reason to show when there is none
 */
async function findUpdate(installed: string): Promise<Update> {
    if ((await window.electron.getCanSelfUpdate()) === false) {
        throw new Error('This copy of the app cannot update itself. Update it the way you installed it.');
    }
    const reply = await window.vrcxDesktopAgent.getServerUpdateInfo();
    if (!reply?.ok) {
        throw new Error(`Could not ask the server for the update: ${reply?.error ?? 'no answer'}.`);
    }
    const { release } = reply.result;
    if (!release) {
        throw new Error('The server found no published release that matches its version.');
    }
    const version = String(release.tag).replace(/^v/, '');
    if (installed && compareForkVersions(version, installed) <= 0) {
        throw new Error(`The newest release the server offers (${version}) is not newer than this app.`);
    }
    const asset = getForkAssetOfInterest(release.assets ?? [], await window.electron.getArch());
    if (!asset) {
        throw new Error(`Release ${version} has no installer for this computer.`);
    }
    return { version, ...asset };
}

async function installUpdate(update: Update, onProgress: (percent: number) => void) {
    const timer = setInterval(() => {
        AppApi.CheckUpdateProgress().then(onProgress, () => {});
    }, PROGRESS_INTERVAL_MS);
    try {
        await AppApi.DownloadUpdate(update.downloadUrl, update.hashString, update.size);
    } finally {
        clearInterval(timer);
    }
    // Upstream's type for it takes no argument; the fork's preload passes on whether to start an installed update.
    await (window.electron as { restartApp: (isUpgrade?: boolean) => Promise<void> }).restartApp(true);
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : asText(err));

function element(tag: string, style: string, text = '') {
    const node = document.createElement(tag);
    node.style.cssText = style;
    node.textContent = text;
    return node;
}

const BUTTON_STYLES = {
    /** The one thing to do: a row of its own. */
    primary:
        'flex:1 0 100%;padding:10px 16px;background:#fafafa;color:#18181b;border:1px solid #fafafa;font-weight:600',
    /** The alternative, below it. */
    secondary: 'flex:1 0 100%;padding:8px 16px;background:transparent;color:#fafafa;border:1px solid #52525b',
    /** The way out: kept quiet, below the rest. */
    link: 'flex:1 0 100%;padding:4px;background:transparent;color:#a1a1aa;border:0;text-decoration:underline'
};

function button(text: string, style: keyof typeof BUTTON_STYLES, onClick: () => void) {
    const node = element(
        'button',
        `border-radius:6px;font:inherit;cursor:pointer;white-space:nowrap;${BUTTON_STYLES[style]}`,
        text
    ) as HTMLButtonElement;
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

/**
 * Shows the prompt, once; it stays until the app restarts or leaves the server.
 *
 * @param leaveServer Signs out of the server, onto the setup page, where another can be chosen
 */
export async function showVersionMismatchPrompt(
    reason: ProtocolCloseReasonType | null,
    leaveServer: () => Promise<void>
) {
    if (!globalThis.document?.body) {
        console.error('This app and the VRCX server run different versions', reason);
        return;
    }
    if (document.getElementById(MISMATCH_PROMPT_ID)) {
        return;
    }
    const older = reason?.client === 'older';
    const newer = reason?.client === 'newer';

    const overlay = element(
        'div',
        'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;' +
            'padding:24px;background:#18181b;color:#fafafa;font:14px/1.5 system-ui,sans-serif'
    );
    overlay.id = MISMATCH_PROMPT_ID;
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', `${MISMATCH_PROMPT_ID}-title`);
    overlay.setAttribute('aria-describedby', `${MISMATCH_PROMPT_ID}-text`);
    const panel = element('div', 'width:100%;max-width:440px;display:flex;flex-direction:column;gap:16px');
    const title = element(
        'h1',
        'margin:0;font-size:20px;font-weight:600',
        older
            ? 'Update VRCX to continue'
            : newer
              ? 'Your VRCX server needs an update'
              : 'VRCX and its server do not match'
    );
    title.id = `${MISMATCH_PROMPT_ID}-title`;
    const text = element('p', 'margin:0');
    text.id = `${MISMATCH_PROMPT_ID}-text`;
    const status = element('p', 'margin:0;color:#a1a1aa');
    status.setAttribute('role', 'status');
    const actions = element('div', 'display:flex;flex-wrap:wrap;gap:8px');
    panel.append(title, text, status, actions);
    overlay.append(panel);
    // Shown before anything is asked of the main process, so nothing it does can leave the window blank.
    document.body.append(overlay);
    // The app behind it cannot do anything, and must not take the keyboard.
    document.getElementById('root')?.setAttribute('inert', '');

    const describe = (installed: string) => {
        const app = installed ? `This app (${installed})` : 'This app';
        const server = reason?.serverVersion ? `your VRCX server (${reason.serverVersion})` : 'your VRCX server';
        text.textContent = older
            ? `${app} is older than ${server}, so they cannot work together until the app is updated.`
            : newer
              ? `${app} is newer than ${server}, so they cannot work together. Update the server and restart this app, or install the app version that matches the server.`
              : `${app} and ${server} run different versions. Install the same version of both.`;
    };
    describe('');

    const openReleases = (style: 'primary' | 'secondary') =>
        button('Open the downloads page', style, () => void AppApi.OpenLink(RELEASES_URL));
    const useAnotherServer = button('Sign out of this server', 'link', () => {
        leaveServer().catch((err) => {
            status.textContent = `Could not sign out: ${messageOf(err)}`;
        });
    });

    const installed = await installedVersion();
    describe(installed);

    if (!older) {
        // Restarted, not reloaded: the main process remembers the server's version for a while.
        const restart = button('Restart VRCX', 'primary', () => void window.electron.restartApp());
        actions.append(restart, openReleases('secondary'), useAnotherServer);
        restart.focus();
        return;
    }

    const offerByHand = (why: string) => {
        status.textContent = why;
        const releases = openReleases('primary');
        actions.replaceChildren(
            releases,
            button('Try again', 'secondary', () => void offerUpdate()),
            useAnotherServer
        );
        releases.focus();
    };

    async function offerUpdate() {
        status.textContent = 'Looking for the update…';
        actions.replaceChildren(useAnotherServer);
        let update: Update;
        try {
            update = await findUpdate(installed);
        } catch (err) {
            offerByHand(messageOf(err));
            return;
        }
        status.textContent = `Version ${update.version} is ready to install.`;
        const install = button('Update and restart', 'primary', () => {
            actions.replaceChildren();
            status.textContent = `Downloading version ${update.version}…`;
            installUpdate(update, (percent) => {
                status.textContent = `Downloading version ${update.version}… ${percent}%`;
            }).catch((err) => offerByHand(`The update failed: ${messageOf(err)}`));
        });
        actions.replaceChildren(install, openReleases('secondary'), useAnotherServer);
        install.focus();
    }
    await offerUpdate();
}
