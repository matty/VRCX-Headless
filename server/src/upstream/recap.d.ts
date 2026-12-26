/**
 * The Recap page's numbers. The fork's overlay module, which checks the
 * period itself; the server passes its answer on as it is.
 */

/** @upstream services/recap.js getRecap */
export type GetRecap = (range: { from: number; to: number; days?: number[] }) => Promise<object>;
