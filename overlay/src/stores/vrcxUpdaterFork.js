/**
 * Fork (VRCX-Headless): the server-driven desktop updater, as a composable the
 * VRCX updater store calls once from its setup. Moved out of
 * `src/stores/vrcxUpdater.js` unchanged (AGENTS.md §2, invariant 7); the store
 * passes in the state it shares with upstream's update flow.
 */
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';

import { links } from '../shared/constants';
import { compareForkVersions, getForkAssetOfInterest } from '../shared/utils/forkUpdateAsset.js';
import { isHostLinux } from '../shared/utils/hostOs.js';

import configRepository from '../services/config';

/**
 * @param {{
 *     t: (key: string, values?: object) => string;
 *     currentVersion: import('vue').ComputedRef<string>;
 *     arch: import('vue').Ref<string>;
 *     updateInProgress: import('vue').Ref<boolean>;
 *     updateProgress: import('vue').Ref<number>;
 *     downloadFileProgress: () => Promise<void>;
 *     restartVRCX: (isUpgrade: boolean) => void;
 * }} store
 */
export function useForkUpdater({
    t,
    currentVersion,
    arch,
    updateInProgress,
    updateProgress,
    downloadFileProgress,
    restartVRCX
}) {
    // Fork addition (VRCX-Headless): the server-driven desktop updater.
    // Deliberately separate state/functions from everything above —
    // `checkForVRCXUpdate`/`getAssetOfInterest`/`downloadVRCXUpdate`/etc.
    // stay exactly as upstream wrote them, pointed at upstream's own
    // `api0.vrcx.app` channel and permanently dormant behind `.no-updater`
    // (CLAUDE.md §9). This is a wholly new, additive flow: the server and
    // desktop client are released together under the same
    // `<vrcx-date>.<fork-build>.0` version, so the right update target for
    // a given install isn't "whatever's newest on GitHub" but "whatever the
    // connected server is running" — see CLAUDE.md's desktop-updater
    // write-up for the full design.
    const forkUpdateStatus = ref('idle'); // 'idle' | 'checking' | 'in-sync' | 'installing' | 'mismatch-offline' | 'unsupported'
    // False for a dev/unpacked run with no installer to update (main.js's
    // app:getCanSelfUpdate). Settings shows why and disables Check Now.
    const canSelfUpdate = ref(true);
    const forkServerVersion = ref('');
    const forkUpdateError = ref('');
    // The GitHub repo (as a URL, for the Settings input) fork updates are
    // fetched from. Stored in the shared (server-side) config so the server
    // and every device agree, and so main.js's pre-window check — which asks
    // the server, with no renderer to consult — uses it too. Locked when the
    // operator sets VRCX_UPDATE_REPO, or unless they set
    // VRCX_ALLOW_CLIENT_UPDATE_REPO=1.
    const FORK_REPO_CONFIG_KEY = 'VRCX_forkUpdateRepo';
    const defaultForkRepoUrl = links.github;
    const forkUpdateRepoUrl = ref(defaultForkRepoUrl);
    const forkUpdateRepoLocked = ref(false);

    /**
     * @param {string} input GitHub URL or `owner/name`
     * @returns {string | null} Canonical `owner/name`, or null if invalid
     */
    function parseForkRepo(input) {
        const match = String(input ?? '')
            .trim()
            .match(
                /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/
            );
        if (!match || /^\.+$/.test(match[1]) || /^\.+$/.test(match[2])) {
            return null;
        }
        return `${match[1]}/${match[2]}`;
    }

    // Whether forkUpdateRepoLocked and forkUpdateRepoUrl come from the
    // server's answer rather than a guess from the stored value.
    let forkRepoStateKnown = false;

    /**
     * A desktop client connected to a server, which alone decides the
     * repository. Local mode asks GitHub directly, uncached, for a fixed one.
     */
    function isServerRepoSource() {
        return LINUX && typeof updateService !== 'undefined' && window.vrcxDesktopAgent?.mode !== 'local';
    }

    /**
     * @param {{ repo?: string; repoLocked?: boolean } | undefined} info
     */
    function applyForkRepoInfo(info) {
        if (!info || typeof info.repoLocked !== 'boolean') {
            return;
        }
        forkUpdateRepoLocked.value = info.repoLocked;
        if (info.repo) {
            // Show the repo the server actually uses, not one it ignores.
            forkUpdateRepoUrl.value = `https://github.com/${info.repo}`;
        }
        forkRepoStateKnown = true;
    }

    async function learnForkRepoState() {
        try {
            applyForkRepoInfo(await updateService.getUpdateInfo());
        } catch {
            // Unknown for now; Check Now asks again before writing.
        }
    }

    async function loadForkUpdateRepo() {
        if (LINUX && window.vrcxDesktopAgent?.mode === 'local') {
            // Local mode installs only this build's own releases, so a
            // typed repository would be saved and then ignored.
            forkUpdateRepoUrl.value = defaultForkRepoUrl;
            forkUpdateRepoLocked.value = true;
            forkRepoStateKnown = true;
            return;
        }
        if (isServerRepoSource()) {
            // Learn whether the server lets clients choose before showing a
            // stored value: a locked server keeps it but ignores it.
            await learnForkRepoState();
            if (forkRepoStateKnown) {
                return;
            }
        }
        try {
            const saved = await configRepository.getString(FORK_REPO_CONFIG_KEY, '');
            if (saved && parseForkRepo(saved)) {
                forkUpdateRepoUrl.value = `https://github.com/${saved}`;
            }
        } catch {
            // Keep the default.
        }
    }
    loadForkUpdateRepo();

    /**
     * Validates and saves the repo typed in Settings to the shared config.
     * Saving the default clears the preference.
     *
     * @returns {Promise<boolean>} False if the input isn't a GitHub repo or the server refused it
     */
    async function setForkUpdateRepo(input) {
        const slug = parseForkRepo(input);
        if (!slug || forkUpdateRepoLocked.value) {
            if (!slug) {
                toast.error(t('message.vrcx_updater.fork_repo_invalid'));
            }
            return false;
        }
        const isDefault = slug.toLowerCase() === parseForkRepo(defaultForkRepoUrl).toLowerCase();
        const previousUrl = forkUpdateRepoUrl.value;
        forkUpdateRepoUrl.value = `https://github.com/${slug}`;
        try {
            await configRepository.setString(FORK_REPO_CONFIG_KEY, isDefault ? '' : slug);
        } catch (err) {
            // The server refuses this write unless its operator lets clients
            // choose the repository.
            forkUpdateRepoUrl.value = previousUrl;
            const message = err instanceof Error ? err.message : String(err);
            toast.error(t('message.vrcx_updater.fork_repo_refused', { message }));
            return false;
        }
        return true;
    }

    /**
     * Settings' Check Now passes its repository field. Writes it only when the
     * server lets clients choose and it differs from the repo in effect, so an
     * unchanged field never meets a server that refuses the write.
     *
     * @param {string} input
     * @returns {Promise<boolean>} False if the check should not go ahead
     */
    async function applyForkRepoInput(input) {
        if (!forkRepoStateKnown && isServerRepoSource()) {
            await learnForkRepoState();
        }
        if (forkUpdateRepoLocked.value) {
            // The check runs against the server's repository.
            return true;
        }
        const slug = parseForkRepo(input);
        const current = parseForkRepo(forkUpdateRepoUrl.value);
        if (slug && current && slug.toLowerCase() === current.toLowerCase()) {
            return true;
        }
        return setForkUpdateRepo(input);
    }

    // Bare `<vrcx-date>.<minor>.<patch>`, stripped of the `VRCX `/`VRCX
    // Nightly ` prefix `currentVersion` still carries — this is what's
    // actually compared against the target release version below.
    const installedForkVersion = computed(() => currentVersion.value.replace(/^VRCX (Nightly )?/, ''));

    /**
     * @param {{ force?: boolean }} [options]
     */
    async function checkForForkUpdate(options = {}) {
        if (!LINUX || typeof updateService === 'undefined') {
            // Web/CefSharp: no desktop install to update, or not this
            // fork's own branded distribution (§1) — nothing to do.
            return;
        }
        if (!canSelfUpdate.value) {
            forkUpdateStatus.value = 'unsupported';
            return;
        }
        if (!/^\d+\.\d+\.\d+$/.test(installedForkVersion.value)) {
            // A dev/unbuilt run ("VRCX Nightly Build") never matches the
            // fork's real version scheme — same "ignore custom builds"
            // guard upstream's own checkForVRCXUpdate applies for the same
            // reason.
            return;
        }
        if (options.repoInput !== undefined && !(await applyForkRepoInput(options.repoInput))) {
            return;
        }
        forkUpdateStatus.value = 'checking';
        let info;
        try {
            info = await updateService.getUpdateInfo({ force: options.force });
        } catch (err) {
            forkUpdateStatus.value = 'mismatch-offline';
            forkUpdateError.value = err?.message ?? String(err);
            toast.error(t('message.vrcx_updater.fork_check_failed', { message: forkUpdateError.value }));
            return;
        }
        forkServerVersion.value = info.serverVersion;
        applyForkRepoInfo(info);
        if (!info.release) {
            // Nothing published yet under the server's own MINOR — can't
            // tell whether the client is actually up to date, so report the
            // uncertainty rather than silently doing nothing.
            forkUpdateStatus.value = 'mismatch-offline';
            forkUpdateError.value = '';
            toast.error(
                t('message.vrcx_updater.fork_mismatch', {
                    client: installedForkVersion.value,
                    server: info.serverVersion
                })
            );
            return;
        }
        // Compared against the release actually offered, not
        // `info.serverVersion` directly — a client-only PATCH release never
        // needs the server redeployed (CLAUDE.md's "Server/Docker
        // versioning"), so the server can legitimately still be reporting
        // an older PATCH than the newest one published under its own MINOR.
        const targetVersion = info.release.tag.replace(/^v/, '');
        if (targetVersion === installedForkVersion.value) {
            forkUpdateStatus.value = 'in-sync';
            return;
        }
        if (compareForkVersions(targetVersion, installedForkVersion.value) < 0) {
            // A stale server-side cache offering an older release than
            // what's already installed — treat it the same as "in sync"
            // rather than downgrading, since the client is already on
            // something at least as new as what this (temporarily stale)
            // answer can offer.
            forkUpdateStatus.value = 'in-sync';
            return;
        }
        await installForkUpdate(info.release);
    }

    /**
     * @param {{ assets: { name: string; digest?: string; size: number; downloadUrl: string }[] }} release
     */
    async function installForkUpdate(release) {
        if (updateInProgress.value) {
            // Already busy with either update flow (upstream's own or this
            // one) — reusing the same flag keeps the two from racing each
            // other, even though upstream's is permanently dormant today.
            return;
        }
        try {
            updateInProgress.value = true;
            forkUpdateStatus.value = 'installing';
            // Inside the try, not before it: getForkAssetOfInterest throws
            // when a matching asset's digest can't be verified (see its own
            // doc comment) — that's a real failure, not the same "nothing
            // for my platform" case the `!asset` branch below handles, and
            // should surface through the same error path as a download or
            // install failure rather than getting its own copy of it.
            const asset = getForkAssetOfInterest(release.assets, arch.value);
            if (!asset) {
                const isRealLinux = isHostLinux();
                forkUpdateStatus.value = 'mismatch-offline';
                forkUpdateError.value = isRealLinux
                    ? `No matching installer for ${arch.value}.AppImage`
                    : `No matching installer for win-${arch.value}`;
                toast.error(
                    t('message.vrcx_updater.fork_mismatch', {
                        client: installedForkVersion.value,
                        server: forkServerVersion.value
                    })
                );
                return;
            }
            await downloadFileProgress();
            await AppApi.DownloadUpdate(asset.downloadUrl, asset.hashString, asset.size);
            // Windows: Dotnet/Update.cs's Update.Check() only installs the
            // downloaded update.exe on the *next* process start. Linux: the
            // AppImage was already swapped in place synchronously by the
            // DownloadUpdate call above. Either way, nothing is actually
            // running the new version yet — restart now so "fully automatic"
            // actually means installed, not "installed whenever the app next
            // happens to relaunch".
            restartVRCX(true);
        } catch (err) {
            forkUpdateStatus.value = 'mismatch-offline';
            forkUpdateError.value = err?.message ?? String(err);
            toast.error(t('message.vrcx_updater.fork_install_failed', { message: forkUpdateError.value }));
        } finally {
            updateInProgress.value = false;
            updateProgress.value = 0;
        }
    }

    return {
        forkUpdateStatus,
        canSelfUpdate,
        forkServerVersion,
        forkUpdateError,
        forkUpdateRepoUrl,
        forkUpdateRepoLocked,
        setForkUpdateRepo,
        installedForkVersion,
        checkForForkUpdate,
        installForkUpdate
    };
}
