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
    /** Set when the operator configured a webhook, so the app can offer the update itself. Nothing says which. */
    canUpdateFromApp?: true;
};

/** Why the operator's webhook was not used; `detail` is a status or an error code, never an address. */
export type WebhookFailure = {
    /** `status`: it answered with an error. `redirect`: with one, which is not followed. */
    reason: 'status' | 'redirect' | 'tls' | 'unreachable';
    detail: string;
};

/** What `update.requestServerUpdate` answers. */
export type ServerUpdateReply =
    /** The webhook took the request, or the connection ended after it was sent. */
    | { state: 'asked' }
    /** Another press asked it less than five minutes ago. */
    | { state: 'alreadyAsked' }
    | { state: 'noUpdate' }
    | { state: 'notConfigured' }
    | ({ state: 'failed' } & WebhookFailure);
