/** The web client's `src/services/awaySummary.js`: the summary the server keeps (`./away-summary-core.ts`). */
import { createServerAwaySummary } from './away-summary-core.ts';
import { rpcCall } from './rpc-client.ts';

export const serverAwaySummary = createServerAwaySummary((method, args) => rpcCall('awaySummary', method, args));

export const { awayCard, dismissAwayCard } = serverAwaySummary;
