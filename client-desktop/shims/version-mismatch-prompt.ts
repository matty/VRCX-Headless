/**
 * What the desktop shows when it and its server are different versions:
 * a screen over the whole window that updates whichever is behind, the app
 * itself (here) or the server (`server-update-prompt.ts`).
 *
 * It comes in two forms. When the two speak different protocols nothing works
 * until one is updated, so the screen stays (`showVersionMismatchPrompt`).
 * When the server is only of a newer release, the app goes on working for the
 * most part, so the screen can be put off (`offerAppUpdate`).
 *
 * With different protocols the link refuses every RPC. At start-up that
 * comes before the app has mounted, and the app then cannot start: with
 * table layouts an older install left in `localStorage` it stops before
 * `app.mount()`, on a blank window, and without them it shows a VRChat
 * sign-in form that cannot work. So this is plain markup that needs nothing
 * of the app: no toast (no Toaster is mounted), no store (they need
 * `app.use()`), no translations.
 *
 * It needs only what works without RPC: the main process
 * (`vrcxDesktopAgent`, `electron`) and the native `AppApi`.
 */
import type { ProtocolCloseReasonType } from '../../shared/protocol/messages.ts';
import { asText } from '../../shared/protocol/text.ts';
import { compareMajorMinor, parseMajorMinor } from '../../shared/protocol/version.ts';
import { links } from '../../vrcx-patched/src/shared/constants/link.js';
import { compareForkVersions, getForkAssetOfInterest } from '../../vrcx-patched/src/shared/utils/forkUpdateAsset.js';
import { offerServerUpdate } from './server-update-prompt.ts';
import { button, createMismatchCard, MISMATCH_PROMPT_ID } from './version-mismatch-card.ts';

const RELEASES_URL = `${links.github}/releases`;
const PROGRESS_INTERVAL_MS = 500;
/** How often an update that was not to be had is looked for again. */
export const RECHECK_MS = 60_000;

type Update = { version: string; downloadUrl: string; hashString: string; size: number };

/** The bare version in `AppApi.GetVersion()`'s `VRCX 20261114.10.0`, or '' for a build without one. */
async function installedVersion(): Promise<string> {
    let version = '';
    try {
        version = await AppApi.GetVersion();
    } catch {
        // Unknown.
    }
    return /\d+\.\d+\.\d+$/.exec(asText(version))?.[0] ?? '';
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

const openReleases = (style: 'primary' | 'secondary') =>
    button('Open the downloads page', style, () => void AppApi.OpenLink(RELEASES_URL));

/** The MAJOR.MINOR of the server the link is connected to, or '' before the first connection. */
let connectedServer = '';
/** The server version whose update was put off: not asked about again until the app restarts or the server moves on. */
let putOff = '';
/**
 * The screen while it can be put off. `follow` moves it to the version the server runs now, and with `leave` makes it
 * one that stays.
 */
let optional: { overlay: HTMLElement; follow: (serverVersion: string, leave: Leave | null) => void } | null = null;

type Leave = () => Promise<void>;

/** Whether the server the link is connected to is of a newer release than this app. False for a build without a version. */
export async function isServerNewer(): Promise<boolean> {
    const installed = parseMajorMinor(await installedVersion());
    return installed !== null && compareMajorMinor(connectedServer, installed) > 0;
}

/**
 * Asks for an update when the server the link has just connected to is of a newer release than this app but speaks its
 * protocol: the server was updated while the app was open, or the update at start-up did not happen.
 */
export async function offerAppUpdate(serverVersion: string) {
    connectedServer = serverVersion;
    if (!(await isServerNewer()) || connectedServer !== serverVersion || putOff === serverVersion) {
        return;
    }
    await showPrompt({ client: 'older', serverVersion }, null);
}

/**
 * Shows the screen that stays until the app restarts or leaves the server.
 *
 * @param leaveServer Signs out of the server, onto the setup page, where another can be chosen
 */
export async function showVersionMismatchPrompt(reason: ProtocolCloseReasonType | null, leaveServer: Leave) {
    await showPrompt(reason, leaveServer);
}

/** Shows the screen, once. @param leaveServer Null when the update can be put off instead */
async function showPrompt(reason: ProtocolCloseReasonType | null, leaveServer: Leave | null) {
    if (!globalThis.document?.body) {
        console.error('This app and the VRCX server run different versions', reason);
        return;
    }
    if (document.getElementById(MISMATCH_PROMPT_ID)) {
        if (!optional?.overlay.isConnected) {
            return;
        }
        if (reason?.client === 'older') {
            optional.follow(reason.serverVersion, leaveServer);
            return;
        }
        // The server went back to an older version meanwhile: another screen altogether.
        optional.overlay.remove();
    }
    optional = null;
    const older = reason?.client === 'older';
    const newer = reason?.client === 'newer';
    const card = createMismatchCard();
    let installed = '';
    let serverVersion = reason?.serverVersion ?? '';
    /** Raised by whatever takes the screen over, which ends the looking before it. */
    let turn = 0;
    let installing = false;

    function describe() {
        card.setTitle(
            older
                ? leaveServer
                    ? 'Update VRCX to continue'
                    : 'Update VRCX to match your server'
                : newer
                  ? 'Your VRCX server is out of date'
                  : 'VRCX and its server do not match'
        );
        card.setVersions(installed, serverVersion, older ? 'app' : newer ? 'server' : null);
        card.setText(
            older
                ? leaveServer
                    ? 'Your server runs a newer version than this app, so they cannot work together until the app is updated.'
                    : 'Your server runs a newer version than this app. Some things may not work until the app is updated.'
                : newer
                  ? 'This app is newer than your server, so they cannot work together until the server is updated.'
                  : 'They run different versions. Install the same version of both.'
        );
    }
    describe();
    // Shown before anything is asked of the main process, so nothing it does can leave the window blank.
    card.show();
    // The app behind it cannot do anything, and must not take the keyboard.
    document.getElementById('root')?.setAttribute('inert', '');

    const useAnotherServer = button('Sign out of this server', 'link', () => {
        leaveServer?.().catch((err) => {
            card.setStatus(`Could not sign out: ${messageOf(err)}`, 'bad');
        });
    });
    const later = button('Not now', 'link', () => {
        putOff = serverVersion;
        optional = null;
        card.overlay.remove();
        document.getElementById('root')?.removeAttribute('inert');
    });
    const wayOut = () => (leaveServer ? useAnotherServer : later);
    if (!leaveServer) {
        optional = {
            overlay: card.overlay,
            follow: (version, leave) => {
                const moved = version !== serverVersion;
                serverVersion = version;
                if (leave) {
                    optional = null;
                    leaveServer = leave;
                    later.replaceWith(useAnotherServer);
                }
                describe();
                // The release on offer was for the version before. One being installed goes on: the app updates itself
                // the rest of the way when it starts.
                if (moved && turn > 0 && !installing) {
                    void offerUpdate();
                }
            }
        };
    }

    installed = await installedVersion();
    describe();

    if (!older) {
        await offerServerUpdate(card, { installed, fallbacks: [openReleases('secondary'), useAnotherServer] });
        return;
    }

    const offerByHand = (why: string) => {
        card.setStatus(why, 'bad');
        card.setActions(
            openReleases('primary'),
            button('Try again', 'secondary', () => void offerUpdate()),
            wayOut()
        );
    };

    function offer(update: Update) {
        card.setStatus(`Version ${update.version} is ready to install.`, 'good');
        const install = button('Update and restart', 'primary', () => {
            installing = true;
            card.setActions();
            card.setStatus(`Downloading version ${update.version}…`, 'busy');
            installUpdate(update, (percent) => {
                card.setStatus(`Downloading version ${update.version}… ${percent}%`, 'busy');
            }).catch((err) => {
                installing = false;
                offerByHand(`The update failed: ${messageOf(err)}`);
            });
        });
        card.setActions(install, openReleases('secondary'), wayOut());
    }

    async function offerUpdate() {
        turn += 1;
        const mine = turn;
        card.setStatus('Looking for the update…', 'busy');
        card.setActions(wayOut());
        try {
            const update = await findUpdate(installed);
            if (mine === turn) {
                offer(update);
            }
            return;
        } catch (err) {
            if (mine !== turn) {
                return;
            }
            offerByHand(messageOf(err));
        }
        // The server can be updated before the release that has the app is out, so it is looked for until it is there.
        for (;;) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- one look at a time, spaced out
            await new Promise((resolve) => setTimeout(resolve, RECHECK_MS));
            if (mine !== turn || !card.overlay.isConnected) {
                return;
            }
            // oxlint-disable-next-line eslint/no-await-in-loop
            const update = await findUpdate(installed).catch(() => null);
            if (mine !== turn || !card.overlay.isConnected) {
                return;
            }
            if (update) {
                offer(update);
                return;
            }
        }
    }
    await offerUpdate();
}
