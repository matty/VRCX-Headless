/**
 * The optional part of the server's update info (`GET /api/update-info`, the `update` RPC). The other fields are
 * read by older clients and stay as they are; this one is left out when there is nothing to say, and a server older
 * than it never sends it.
 */

/** A published release that needs this server itself updated: a newer VRCX date or MINOR. */
export type ServerUpdate = {
    /** The release's version, without the tag's `v`: `20261114.26.0`. */
    version: string;
    /** The release's page, which says what changed. */
    url: string;
    publishedAt: string;
    /** Set when the server can update itself or has a webhook that does, so the app can offer it. Nothing says which. */
    canUpdateFromApp?: true;
    /** Set when the server tried to install this very version and is back on, or still on, its old one. */
    failure?: SelfUpdateFailure;
};

/** Why a server that updates itself (`VRCX_SELF_UPDATE`) is not on the version it was asked for. */
export type SelfUpdateFailure = {
    /**
     * `rolledBack`: it was installed but did not start, so the old version and its database were put back; it is not
     * offered again. The others stopped before the running server was touched. `download`: not fetched or not what the
     * release says it is. `space`: too little room on the data volume. `node`: it needs a newer container image.
     */
    reason: 'rolledBack' | 'download' | 'space' | 'node' | 'interrupted';
    /** A status, an error code or a version; never an address or a path. */
    detail: string;
};

/** Why the operator's webhook was not used; `detail` is a status or an error code, never an address. */
export type WebhookFailure = {
    /** `status`: it answered with an error. `redirect`: with one, which is not followed. */
    reason: 'status' | 'redirect' | 'tls' | 'unreachable';
    detail: string;
};

/** What `update.requestServerUpdate` answers. */
export type ServerUpdateReply =
    /** The update was started: the server is fetching it, or the webhook took the request (or may have). */
    | { state: 'asked' }
    /** An update is under way, or another press asked the webhook less than five minutes ago. */
    | { state: 'alreadyAsked' }
    | { state: 'noUpdate' }
    | { state: 'notConfigured' }
    | ({ state: 'failed' } & WebhookFailure);
