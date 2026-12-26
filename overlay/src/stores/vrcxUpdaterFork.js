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
    // app:getCanSelfUpdate). Settings shows why and offers no check.
    const canSelfUpdate = ref(true);
    const forkServerVersion = ref('');
    const forkUpdateError = ref('');
    // The release a check is installing or could not install; empty when none was offered.
    const forkUpdateVersion = ref('');
    // When the last check found nothing newer.
    const forkUpdateCheckedAt = ref('');
    // The GitHub repo (as a URL) updates come from, for the Change Log's link:
    // this build's own, or the one the server's operator set (VRCX_UPDATE_REPO).
    const forkUpdateRepoUrl = ref(links.github);

    function showUpdateRepo(info) {
        if (info?.repo) {
            forkUpdateRepoUrl.value = `https://github.com/${info.repo}`;
        }
    }

    async function learnForkUpdateRepo() {
        if (!LINUX || typeof updateService === 'undefined' || window.vrcxDesktopAgent?.mode === 'local') {
            return;
        }
        try {
            showUpdateRepo(await updateService.getUpdateInfo());
        } catch {
            // Keep the default.
        }
    }
    learnForkUpdateRepo();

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
        forkUpdateStatus.value = 'checking';
        forkUpdateError.value = '';
        forkUpdateVersion.value = '';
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
        showUpdateRepo(info);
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
            forkUpdateCheckedAt.value = new Date().toJSON();
            forkUpdateStatus.value = 'in-sync';
            return;
        }
        if (compareForkVersions(targetVersion, installedForkVersion.value) < 0) {
            // A stale server-side cache offering an older release than
            // what's already installed — treat it the same as "in sync"
            // rather than downgrading, since the client is already on
            // something at least as new as what this (temporarily stale)
            // answer can offer.
            forkUpdateCheckedAt.value = new Date().toJSON();
            forkUpdateStatus.value = 'in-sync';
            return;
        }
        forkUpdateVersion.value = targetVersion;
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
        forkUpdateVersion,
        forkUpdateCheckedAt,
        forkUpdateRepoUrl,
        installedForkVersion,
        checkForForkUpdate,
        installForkUpdate
    };
}
