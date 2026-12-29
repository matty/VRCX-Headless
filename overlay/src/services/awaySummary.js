import { shallowRef } from 'vue';

/**
 * Fork-only: what friends did while nobody used VRCX, as a VRCX server answers it.
 *
 * Only a server that keeps running can know, so this module, which the desktop's local mode uses, never has any. The
 * clients of a server replace it with one that asks the server and reports that somebody is using VRCX
 * (`client-web/shims/away-summary-core.ts`).
 *
 * @typedef {'request' | 'friend' | 'unfriend' | 'name' | 'invite' | 'join'} AwayKind
 *
 * @typedef {{
 *     kind: AwayKind;
 *     userId: string;
 *     name: string;
 *     at: number;
 *     count: number;
 *     favorite: boolean;
 *     oldName?: string;
 *     worldName?: string;
 * }} AwayItem
 *
 * @typedef {{
 *     since: number;
 *     until: number;
 *     asOf: number;
 *     outages: { from: number; to: number | null; kind: 'server' | 'vrchat' | 'both' }[];
 *     counts: Partial<Record<AwayKind, number>>;
 *     items: AwayItem[];
 * }} AwayCard
 */

/** @type {import('vue').ShallowRef<AwayCard | null>} */
export const awayCard = shallowRef(null);

/** Takes the summary away on every device. */
export async function dismissAwayCard() {
    awayCard.value = null;
}
