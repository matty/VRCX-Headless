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
};
