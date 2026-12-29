/**
 * Desktop-client twin of `client-web/shims/away-summary.ts`. In local mode there is no server and no link to start it,
 * so it never has a summary, like the module it replaces.
 */
import { createServerAwaySummary } from '../../client-web/shims/away-summary-core.ts';
import { rpcCall } from './agent-rpc.ts';

export const serverAwaySummary = createServerAwaySummary((method, args) => rpcCall('awaySummary', method, args));

export const { awayCard, dismissAwayCard } = serverAwaySummary;
