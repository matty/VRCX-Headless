/**
 * What the desktop shows when it and its server speak different versions:
 * a screen over the whole window that updates whichever is behind, the app
 * itself (here) or the server (`server-update-prompt.ts`).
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
import { offerServerUpdate } from './server-update-prompt.ts';
import { button, createMismatchCard, MISMATCH_PROMPT_ID } from './version-mismatch-card.ts';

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

const openReleases = (style: 'primary' | 'secondary') =>
    button('Open the downloads page', style, () => void AppApi.OpenLink(RELEASES_URL));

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
    const card = createMismatchCard(
        older
            ? 'Update VRCX to continue'
            : newer
              ? 'Your VRCX server is out of date'
              : 'VRCX and its server do not match'
    );
    // Shown before anything is asked of the main process, so nothing it does can leave the window blank.
    document.body.append(card.overlay);
    // The app behind it cannot do anything, and must not take the keyboard.
    document.getElementById('root')?.setAttribute('inert', '');

    const describe = (installed: string) => {
        card.setVersions(installed, reason?.serverVersion ?? '', older ? 'app' : newer ? 'server' : null);
        card.setText(
            older
                ? 'Your server runs a newer version than this app, so they cannot work together until the app is updated.'
                : newer
                  ? 'This app is newer than your server, so they cannot work together until the server is updated.'
                  : 'They run different versions. Install the same version of both.'
        );
    };
    describe('');

    const useAnotherServer = button('Sign out of this server', 'link', () => {
        leaveServer().catch((err) => {
            card.setStatus(`Could not sign out: ${messageOf(err)}`, 'bad');
        });
    });

    const installed = await installedVersion();
    describe(installed);

    if (!older) {
        await offerServerUpdate(card, { installed, fallbacks: [openReleases('secondary'), useAnotherServer] });
        return;
    }

    const offerByHand = (why: string) => {
        card.setStatus(why, 'bad');
        card.setActions(
            openReleases('primary'),
            button('Try again', 'secondary', () => void offerUpdate()),
            useAnotherServer
        );
    };

    async function offerUpdate() {
        card.setStatus('Looking for the update…', 'busy');
        card.setActions(useAnotherServer);
        let update: Update;
        try {
            update = await findUpdate(installed);
        } catch (err) {
            offerByHand(messageOf(err));
            return;
        }
        card.setStatus(`Version ${update.version} is ready to install.`, 'good');
        const install = button('Update and restart', 'primary', () => {
            card.setActions();
            card.setStatus(`Downloading version ${update.version}…`, 'busy');
            installUpdate(update, (percent) => {
                card.setStatus(`Downloading version ${update.version}… ${percent}%`, 'busy');
            }).catch((err) => offerByHand(`The update failed: ${messageOf(err)}`));
        });
        card.setActions(install, openReleases('secondary'), useAnotherServer);
    }
    await offerUpdate();
}
