/**
 * The server-driven half of the desktop client's own updater (as opposed to
 * `update-check.ts`, which answers a *different* question — "has upstream
 * VRCX cut a release we haven't synced to yet"). This module answers "what's
 * the newest published fork release compatible with *this server*" — the
 * desktop client compares that against its own installed version and
 * updates itself to match, so a client never drifts ahead of or behind the
 * specific server it's connected to. See CLAUDE.md's desktop-updater
 * write-up for the full design.
 *
 * "Compatible" means same MAJOR (VRCX base) and MINOR (server release) —
 * not an exact version match. CLAUDE.md's versioning scheme reserves MINOR
 * bumps for changes that need this server itself redeployed, and PATCH
 * bumps for client-only changes that don't; a running server's own PATCH
 * can therefore legitimately lag behind the newest one published under its
 * MINOR (nobody had to redeploy the server for a client-only release), and
 * clients should still be offered that newer PATCH. A MINOR mismatch is a
 * different situation entirely — it means the server itself was rebuilt —
 * and is handled the same way it always was: the client just checks again
 * against whatever MINOR the (new) server reports.
 *
 * Lists releases rather than looking up one exact tag, and picks the
 * highest PATCH whose tag starts with this server's `<major>.<minor>.`
 * prefix. A prefix with no match at all (nothing published yet under this
 * MINOR — expected right after a version bump, before the draft release,
 * CLAUDE.md §10, has been published by hand) is expected and harmless; the
 * client just reports "can't check right now" rather than erroring.
 *
 * The same listing also answers "is this server itself behind": the newest
 * release of any MAJOR or MINOR, offered as `serverUpdate` once its container
 * image can be pulled (`findServerUpdate`).
 */
import { imageOfRepo, isImagePublished, runningImage } from './container-image.ts';
import { githubGet } from './github-api.ts';
import { buildServerVersion, readForkMinorVersion, readForkVersion, readVersion } from './globals.ts';
import { log } from './log.ts';
import { canSelfUpdate, hasServerArchive, selfUpdateFailure } from './self-update.ts';
import { updateWebhook } from './update-webhook.ts';
import { asText } from '../../shared/protocol/text.ts';
import type { ServerUpdate } from '../../shared/protocol/update-info.ts';

// The server's own version only changes on a restart after a redeploy, so a
// cached answer can live a while — this just needs to avoid a fresh GitHub
// API hit on every single desktop client connect/server-switch, which per
// CLAUDE.md's trigger design happens often.
const CACHE_TTL_MS = 30 * 60 * 1000;

export const DEFAULT_FORK_REPO = 'WentTheFox/VRCX-Headless';
const MAX_CACHED_REPOS = 20;

/**
 * Accepts `owner/name`, or a GitHub URL (`https://github.com/owner/name`,
 * optionally with `.git`, a trailing slash or deeper path), and returns the
 * canonical `owner/name` — or `null` if it isn't a valid GitHub repo
 * reference. The result is interpolated into an API path, so this is also
 * the validation that keeps arbitrary client input out of it.
 */
export function parseRepoSlug(input: unknown): string | null {
    if (typeof input !== 'string') {
        return null;
    }
    const match = input
        .trim()
        .match(
            /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/
        );
    if (!match || match[1] === '.' || match[1] === '..') {
        return null;
    }
    if (match[2] === '.' || match[2] === '..') {
        return null;
    }
    return `${match[1]}/${match[2]}`;
}

/**
 * The setting Settings → Fork Update writes. The server reads it only when
 * the operator sets `VRCX_ALLOW_CLIENT_UPDATE_REPO=1`: otherwise any signed-in
 * client could point every desktop that updates from this server at another
 * repository's installers.
 */
export const REPO_CONFIG_KEY = 'VRCX_forkUpdateRepo';

/** Whether clients may choose the update repository (`VRCX_ALLOW_CLIENT_UPDATE_REPO=1`). */
export function isClientUpdateRepoAllowed(): boolean {
    return process.env.VRCX_ALLOW_CLIENT_UPDATE_REPO === '1';
}

/**
 * Throws if `VRCX_UPDATE_REPO` is set but isn't a GitHub repo — called at
 * `serve` startup so a typo fails loudly instead of surfacing later.
 */
export function assertUpdateRepoEnv() {
    const raw = process.env.VRCX_UPDATE_REPO;
    if (raw && !parseRepoSlug(raw)) {
        throw new Error(`VRCX_UPDATE_REPO is not a valid GitHub repository: ${raw}`);
    }
}

/**
 * Which repo this server checks for releases, and whether clients may change
 * it: `VRCX_UPDATE_REPO` wins and is locked; with
 * `VRCX_ALLOW_CLIENT_UPDATE_REPO=1` the shared `VRCX_forkUpdateRepo` value
 * (or this fork) is used and unlocked; otherwise this fork, locked, and the
 * stored value is not read. A set-but-invalid value throws rather than
 * silently falling back.
 */
export async function resolveRepo(): Promise<{ repo: string; locked: boolean }> {
    assertUpdateRepoEnv();
    if (process.env.VRCX_UPDATE_REPO) {
        return {
            repo: parseRepoSlug(process.env.VRCX_UPDATE_REPO),
            locked: true
        };
    }
    if (!isClientUpdateRepoAllowed()) {
        return { repo: DEFAULT_FORK_REPO, locked: true };
    }
    // Lazy: config.js needs the SQLite shim installed first (db.ts).
    const { default: configRepository } = await import('../../vrcx-patched/src/services/config.js');
    const saved = await configRepository.getString(REPO_CONFIG_KEY, '');
    if (saved && !parseRepoSlug(saved)) {
        throw new Error(`Saved update repository is not a valid GitHub repository: ${saved}`);
    }
    return {
        repo: saved ? parseRepoSlug(saved) : DEFAULT_FORK_REPO,
        locked: false
    };
}

/**
 * Tells the operator at start that a repository a client stored earlier is
 * no longer used, and how to keep using it. The stored value is left alone so
 * either choice still works.
 */
export async function warnIgnoredUpdateRepo(configRepository: {
    getString: (key: string, defaultValue?: string) => Promise<string>;
}): Promise<void> {
    const saved = await ignoredUpdateRepo(configRepository);
    if (!saved) {
        return;
    }
    log.warn('Ignoring the update repository stored in Settings; the operator now chooses it', {
        stored: saved,
        using: process.env.VRCX_UPDATE_REPO ? parseRepoSlug(process.env.VRCX_UPDATE_REPO) : DEFAULT_FORK_REPO,
        adopt: `set VRCX_UPDATE_REPO=${parseRepoSlug(saved) ?? saved}`,
        restore: 'set VRCX_ALLOW_CLIENT_UPDATE_REPO=1 to let clients choose it again'
    });
}

/** The update repository a client stored that this server does not follow, or null. */
export async function ignoredUpdateRepo(configRepository: {
    getString: (key: string, defaultValue?: string) => Promise<string>;
}): Promise<string | null> {
    if (isClientUpdateRepoAllowed()) {
        return null;
    }
    return (await configRepository.getString(REPO_CONFIG_KEY, '')) || null;
}

/** Keyed by `repo|prefix` */
const cache: Map<string, CachedLookup> = new Map();

type CachedLookup = {
    release: ReturnType<typeof normalizeRelease> | null;
    /** The newest release of any version. */
    newest: ServerUpdate | null;
    /** Whether that release has the server's own archive, which a server that updates itself installs. */
    newestHasArchive: boolean;
    at: number;
};

/**
 * @param data Raw GitHub release object
 */
function normalizeRelease(data: Record<string, any>): {
    tag: string;
    htmlUrl: string;
    publishedAt: string;
    assets: { name: string; contentType: string; size: number; digest: string | undefined; downloadUrl: string }[];
} {
    return {
        tag: data.tag_name,
        htmlUrl: data.html_url,
        publishedAt: data.published_at,
        assets: (data.assets ?? [])
            .filter((asset) => asset.state === 'uploaded')
            .map((asset) => ({
                name: asset.name,
                contentType: asset.content_type,
                size: asset.size,
                digest: asset.digest,
                downloadUrl: asset.browser_download_url
            }))
    };
}

/**
 * @param repo `owner/name`
 * @param prefix E.g. `v20260718.20.`
 * @returns `release`, the raw GitHub release object with the highest PATCH
 *   matching `prefix`, or `null` if none do; and `newest`, the raw release of
 *   the highest version among those read
 */
async function findReleases(
    repo: string,
    prefix: string
): Promise<{ release: Record<string, any> | null; newest: Record<string, any> | null }> {
    let newest: Record<string, any> | null = null;
    // GitHub lists every MINOR's releases together, newest first, so a server
    // that is many releases behind finds its own MINOR on a later page.
    // An unauthenticated request can't see drafts, so an
    // in-progress-but-unpublished release for this MINOR is correctly
    // invisible here too, same as the old exact-tag lookup's 404 case.
    for (let page = 1; page <= MAX_RELEASE_PAGES; page++) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- a page is asked for only when the last had no answer
        const releases = await githubGet(`/repos/${repo}/releases?per_page=${RELEASES_PER_PAGE}&page=${page}`);
        newest = newestRelease(releases, newest);
        const best = highestPatch(releases, prefix);
        if (best || releases.length < RELEASES_PER_PAGE || isOlderMinor(releases.at(-1)?.tag_name, prefix)) {
            return { release: best, newest };
        }
    }
    return { release: null, newest };
}

/**
 * The highest version among `releases` and `best`. A server with a GitHub token is shown drafts too, so they are
 * skipped.
 */
function newestRelease(releases: Record<string, any>[], best: Record<string, any> | null): Record<string, any> | null {
    for (const release of releases) {
        const version = versionOfTag(release.tag_name);
        if (!version || release.draft || release.prerelease) {
            continue;
        }
        if (!best || compareVersions(version, versionOfTag(best.tag_name)) > 0) {
            best = release;
        }
    }
    return best;
}

/** `20260718.20.3` for the tag `v20260718.20.3`, null for any other. */
function versionOfTag(tag: unknown): string | null {
    return /^v(\d{8}\.\d+\.\d+)$/.exec(asText(tag))?.[1] ?? null;
}

/** Positive when `a` (`20260718.20.3`) is newer than `b`, comparing only the first `parts` numbers. */
function compareVersions(a: string, b: string, parts = 3): number {
    const [theirs, ours] = [a, b].map((version) => version.split('.').map(Number));
    for (let i = 0; i < parts; i++) {
        if (theirs[i] !== ours[i]) {
            return theirs[i] - ours[i];
        }
    }
    return 0;
}

/** GitHub's largest page. */
const RELEASES_PER_PAGE = 100;
/** Bounds a lookup in a repository whose tags are not this fork's. */
const MAX_RELEASE_PAGES = 10;

function highestPatch(releases: Record<string, any>[], prefix: string): Record<string, any> | null {
    let best = null;
    let bestPatch = -1;
    for (const release of releases) {
        const tag = String(release.tag_name ?? '');
        if (!tag.startsWith(prefix)) {
            continue;
        }
        const patch = Number.parseInt(tag.slice(prefix.length), 10);
        if (Number.isFinite(patch) && patch > bestPatch) {
            best = release;
            bestPatch = patch;
        }
    }
    return best;
}

/** Whether `tag` (`v20260718.19.2`) is of an earlier MINOR than `prefix` (`v20260718.20.`): every later page is too. */
function isOlderMinor(tag: unknown, prefix: string): boolean {
    const [theirs, ours] = [asText(tag), prefix].map((text) => /^v(\d+)\.(\d+)\./.exec(text)?.slice(1).map(Number));
    if (!theirs || !ours) {
        return false;
    }
    return theirs[0] < ours[0] || (theirs[0] === ours[0] && theirs[1] < ours[1]);
}

/** When each image version (`image:version`) was last looked up, and whether it was there; null when GHCR could not say. */
const imageAnswers: Map<string, { published: boolean | null; at: number }> = new Map();
const imageLookups: Map<string, Promise<boolean | null>> = new Map();

/**
 * How long an answer waits for GHCR. The desktop asks for the update info before it opens its window and gives up
 * after 5 s, so a slow registry only leaves `serverUpdate` out; the lookup goes on for the next request.
 */
export const IMAGE_WAIT_MS = 1500;

/** Whether `image` is published at `version`, as last looked up; null when unknown. A published version stays so. */
async function lookUpImage(image: string, version: string, force: boolean): Promise<boolean | null> {
    const key = `${image}:${version}`;
    const known = imageAnswers.get(key);
    if (known && (known.published || (!force && Date.now() - known.at < CACHE_TTL_MS))) {
        return known.published;
    }
    let lookup = imageLookups.get(key);
    if (lookup === undefined) {
        lookup = isImagePublished(image, version)
            .catch((err) => {
                log.debug('Could not check the container image', { image: key, message: err.message });
                return null;
            })
            .then((published) => {
                // One version is asked about at a time, so a new one replaces what was known of the last.
                imageAnswers.clear();
                imageAnswers.set(key, { published, at: Date.now() });
                imageLookups.delete(key);
                return published;
            });
        imageLookups.set(key, lookup);
    }
    const { promise: tooLate, resolve } = Promise.withResolvers<null>();
    const timer = setTimeout(() => resolve(null), IMAGE_WAIT_MS);
    return Promise.race([lookup, tooLate]).finally(() => clearTimeout(timer));
}

/**
 * The release this server should be updated to: newer by MAJOR or MINOR (a PATCH is client-only), with its container
 * image published. Undefined when there is none, or when it cannot be told.
 *
 * The image is the one this container runs, since that is what updating it pulls; without one (a checkout),
 * the one the release's repository publishes.
 *
 * A server that can update itself (`self-update.ts`) needs the release's archive instead of the image, and is not
 * offered a version it has already tried and undone.
 */
async function findServerUpdate(
    { newest, newestHasArchive }: CachedLookup,
    serverVersion: string,
    repo: string,
    force: boolean
): Promise<ServerUpdate | undefined> {
    if (!newest || compareVersions(newest.version, serverVersion, 2) <= 0) {
        return undefined;
    }
    if (canSelfUpdate() && newestHasArchive) {
        const failure = selfUpdateFailure(newest.version);
        return {
            ...newest,
            ...(failure?.reason !== 'rolledBack' && { canUpdateFromApp: true as const }),
            ...(failure && { failure })
        };
    }
    const published = await lookUpImage(runningImage() ?? imageOfRepo(repo), newest.version, force);
    if (!published) {
        return undefined;
    }
    return updateWebhook() && !canSelfUpdate() ? { ...newest, canUpdateFromApp: true } : newest;
}

/**
 * @param [options] `force` bypasses the cache — used
 *   by the Settings page's manual "Retry" action (CLAUDE.md's desktop
 *   updater write-up) so a retry after a transient failure doesn't have to
 *   wait out the full TTL.
 */
export async function getUpdateInfo({ force = false }: { force?: boolean } = {}): Promise<{
    serverVersion: string;
    release: ReturnType<typeof normalizeRelease> | null;
    repo: string;
    repoLocked: boolean;
    serverUpdate?: ServerUpdate;
}> {
    const { repo: repoSlug, locked } = await resolveRepo();
    const forkVersion = readForkVersion();
    const vrcxVersion = readVersion();
    const serverVersion = buildServerVersion(forkVersion, vrcxVersion);
    const prefix = `v${vrcxVersion.replaceAll('.', '')}.${readForkMinorVersion(forkVersion)}.`;

    const cacheKey = `${repoSlug}|${prefix}`;
    let found = cache.get(cacheKey);
    if (force || !found || Date.now() - found.at >= CACHE_TTL_MS) {
        found = { release: null, newest: null, newestHasArchive: false, at: 0 };
        try {
            const { release, newest } = await findReleases(repoSlug, prefix);
            found.release = release && normalizeRelease(release);
            found.newest = newest && {
                version: versionOfTag(newest.tag_name),
                url: newest.html_url,
                publishedAt: newest.published_at
            };
            found.newestHasArchive = newest !== null && hasServerArchive(newest);
        } catch {
            // Network hiccup — "nothing to offer" rather than an error the
            // caller has to special-case.
        }
        found.at = Date.now();
        if (cache.size >= MAX_CACHED_REPOS && !cache.has(cacheKey)) {
            cache.delete(cache.keys().next().value);
        }
        cache.set(cacheKey, found);
    }

    const serverUpdate = await findServerUpdate(found, serverVersion, repoSlug, force);
    return {
        serverVersion,
        release: found.release,
        repo: repoSlug,
        repoLocked: locked,
        ...(serverUpdate && { serverUpdate })
    };
}
