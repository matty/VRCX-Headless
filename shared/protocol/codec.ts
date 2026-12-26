/**
 * The wire encoding of `/api/rpc` arguments and results, shared by the
 * server (`server/src/http-server.ts`, `rpc.ts`, `config-sync.ts`) and both
 * client transports (`client-web/shims/rpc-client.ts`,
 * `client-desktop/shims/agent-rpc.ts`). It has no imports, so either client
 * build bundles it, and changing it changes the wire: a client and a server
 * of different MINOR releases must still read each other's tags.
 *
 * Upstream calls `database.*` and `configRepository.*` in-process, so a
 * `Map`, a `Set` or an `undefined` argument reaches the method as itself.
 * Plain JSON loses all three:
 *
 * - A `Map` or `Set` becomes `{}`. `saveMutualGraphSnapshot(map)` then saved an empty snapshot, deleting the stored
 *   graph, and `bulkUpsertMutualGraphMeta(map)` threw `entries.forEach is not a function`;
 * - An `undefined` in an argument list becomes `null`, so a defaulted parameter no longer gets its default. Upstream's
 *   `lookupFeedDatabase(filter, vipList, undefined, excludedUserIds)` then bound `null` as the row limit and SQLite
 *   answered "datatype mismatch".
 *
 * Both directions use the same tags. An `undefined` inside an object is still
 * dropped, as JSON does: a missing property and an `undefined` one read the
 * same to every caller.
 */

/**
 * `JSON.stringify` replacer. A plain `function`, because it reads `this` (the
 * holder) to tell an array slot, which JSON would turn into `null`, from an
 * object property, which JSON drops.
 */
export function rpcReplacer(this: unknown, _key: string, value: any): any {
    if (value instanceof Map) {
        return { __rpcType: 'Map', entries: Array.from(value.entries()) };
    }
    if (value instanceof Set) {
        return { __rpcType: 'Set', values: Array.from(value.values()) };
    }
    // A JSON replacer's `this` is the object or array holding the value.
    // oxlint-disable-next-line oxc/no-this-in-exported-function
    if (value === undefined && Array.isArray(this)) {
        return { __rpcType: 'undefined' };
    }
    return value;
}

/** What {@link tagValues} returns for a value only the replacer can encode. */
const NEEDS_REPLACER = Symbol('needs replacer');

/**
 * The value with the tags in place, sharing every part that needs none.
 * `NEEDS_REPLACER` for anything but plain data (a `Date`, a class instance, an
 * object with a `toJSON`), whose encoding is JSON's own business.
 */
function tagValues(value: any): any {
    if (value === null || typeof value !== 'object') {
        return value;
    }
    if (Array.isArray(value)) {
        let copy: any[] | null = null;
        for (let i = 0; i < value.length; i++) {
            const item = value[i];
            const tagged = item === undefined ? { __rpcType: 'undefined' } : tagValues(item);
            if (tagged === NEEDS_REPLACER) {
                return NEEDS_REPLACER;
            }
            if (tagged !== item) {
                copy ??= value.slice();
                copy[i] = tagged;
            }
        }
        return copy ?? value;
    }
    if (value instanceof Map) {
        const entries = tagValues(Array.from(value.entries()));
        return entries === NEEDS_REPLACER ? NEEDS_REPLACER : { __rpcType: 'Map', entries };
    }
    if (value instanceof Set) {
        const values = tagValues(Array.from(value.values()));
        return values === NEEDS_REPLACER ? NEEDS_REPLACER : { __rpcType: 'Set', values };
    }
    const prototype = Object.getPrototypeOf(value);
    if ((prototype !== Object.prototype && prototype !== null) || typeof value.toJSON === 'function') {
        return NEEDS_REPLACER;
    }
    let copy: Record<string, unknown> | null = null;
    for (const key in value) {
        const item = value[key];
        if (item === null || typeof item !== 'object') {
            continue;
        }
        const tagged = tagValues(item);
        if (tagged === NEEDS_REPLACER) {
            return NEEDS_REPLACER;
        }
        if (tagged !== item) {
            const target: Record<string, unknown> = copy ?? { ...value };
            target[key] = tagged;
            copy = target;
        }
    }
    return copy ?? value;
}

/**
 * `JSON.stringify(value, rpcReplacer)`, several times faster for a large
 * reply: with a replacer, JSON calls back for every value and gives up its own
 * fast path, although almost none of them needs a tag.
 */
export function stringifyRpc(value: any): string {
    const tagged = tagValues(value);
    return tagged === NEEDS_REPLACER ? JSON.stringify(value, rpcReplacer) : JSON.stringify(tagged);
}

/**
 * Turns a value into plain JSON data with the tags in place: what
 * `JSON.parse(JSON.stringify(value, rpcReplacer))` gives. Also strips Vue
 * reactivity, which the desktop client's IPC hop (structured clone) cannot
 * carry.
 */
export function encodeRpcValue(value: any): any {
    if (value === undefined) {
        return { __rpcType: 'undefined' };
    }
    return JSON.parse(stringifyRpc(value));
}

/**
 * Reverses the tags, recursively, on already-parsed JSON data. The input is
 * not changed, and the parts of it without a tag are returned as they are, not
 * copied.
 */
export function decodeRpcValue(value: any): any {
    if (value === null || typeof value !== 'object') {
        return value;
    }
    if (Array.isArray(value)) {
        let copy: any[] | null = null;
        for (let i = 0; i < value.length; i++) {
            const item = value[i];
            if (item === null || typeof item !== 'object') {
                continue;
            }
            const decoded = decodeRpcValue(item);
            if (decoded !== item) {
                copy ??= value.slice();
                copy[i] = decoded;
            }
        }
        return copy ?? value;
    }
    if (value.__rpcType === 'Map' && Array.isArray(value.entries)) {
        return new Map(value.entries.map(([k, v]: [unknown, unknown]) => [decodeRpcValue(k), decodeRpcValue(v)]));
    }
    if (value.__rpcType === 'Set' && Array.isArray(value.values)) {
        return new Set(value.values.map(decodeRpcValue));
    }
    if (value.__rpcType === 'undefined' && Object.keys(value).length === 1) {
        return undefined;
    }
    let copy: Record<string, unknown> | null = null;
    for (const key of Object.keys(value)) {
        const item = value[key];
        if (item === null || typeof item !== 'object') {
            continue;
        }
        const decoded = decodeRpcValue(item);
        if (decoded !== item) {
            const target: Record<string, unknown> = copy ?? { ...value };
            target[key] = decoded;
            copy = target;
        }
    }
    return copy ?? value;
}
