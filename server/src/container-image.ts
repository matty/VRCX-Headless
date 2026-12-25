/**
 * The server's published container image: which one this server came from, and whether a version of it is on GHCR.
 *
 * GHCR gives anyone a token to read a public image, so no credentials are used. A private package is refused one,
 * which reads as "cannot tell".
 */
import https from 'node:https';

const REGISTRY = 'ghcr.io';
/** As `.github/workflows/server-docker.yaml` names it, under the repository's owner. */
const IMAGE_NAME = 'vrcx-headless-server';
const TIMEOUT_MS = 10_000;

/** A release's tag is a multi-arch index, which GHCR answers 404 for unless it is asked for by type. */
const MANIFEST_TYPES = [
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json'
].join(', ');

/**
 * The published image this server runs from, such as `ghcr.io/<owner>/vrcx-headless-server`, or null. The release
 * workflow writes it into the image (`server/Dockerfile`), so a checkout and an image someone built have none.
 */
export function runningImage(): string | null {
    return process.env.VRCX_SERVER_IMAGE || null;
}

/** The image the release workflow of `repo` (`owner/name`) publishes. */
export function imageOfRepo(repo: string): string {
    return `${REGISTRY}/${repo.split('/')[0].toLowerCase()}/${IMAGE_NAME}`;
}

/**
 * Whether `image` has been published at `version`.
 *
 * @throws When that cannot be told: no answer, a private package, an image on another registry
 */
export async function isImagePublished(image: string, version: string): Promise<boolean> {
    const name = new RegExp(`^${REGISTRY}/([a-z0-9._-]+/[a-z0-9._-]+)$`).exec(image)?.[1];
    if (!name) {
        throw new Error(`Not an image on ${REGISTRY}: ${image}`);
    }
    const scope = encodeURIComponent(`repository:${name}:pull`);
    const reply = await request('GET', `/token?service=${REGISTRY}&scope=${scope}`);
    const token = reply.status === 200 ? JSON.parse(reply.body)?.token : null;
    if (typeof token !== 'string') {
        throw new Error(`${REGISTRY} gave no token for ${name} (${reply.status})`);
    }
    const { status } = await request('HEAD', `/v2/${name}/manifests/${version}`, {
        Accept: MANIFEST_TYPES,
        Authorization: `Bearer ${token}`
    });
    if (status !== 200 && status !== 404) {
        throw new Error(`${REGISTRY} answered ${status} for ${name}:${version}`);
    }
    return status === 200;
}

/** `node:https` rather than `fetch`, for the reason `githubGet` gives (`github-api.ts`). */
function request(
    method: 'GET' | 'HEAD',
    path: string,
    headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const req = https.get(
            `https://${REGISTRY}${path}`,
            { method, headers: { 'User-Agent': 'vrcx-headless-update-check', ...headers }, timeout: TIMEOUT_MS },
            (res) => {
                let body = '';
                res.on('data', (chunk) => {
                    body += chunk;
                });
                res.on('error', reject);
                res.on('end', () => resolve({ status: res.statusCode, body }));
            }
        );
        req.on('timeout', () => {
            req.destroy(new Error(`${REGISTRY} did not answer within ${TIMEOUT_MS} ms`));
        });
        req.on('error', reject);
    });
}
