import { configDefaults, defineConfig } from 'vitest/config';

import { baseConfig as base } from './vitest.config.ts';

/**
 * The tests that start the real `serve` (scenarios, boot tests), with the
 * ordinary suite's `define`, alias plugin and setup. Kept out of that suite,
 * whose CI job has ten minutes: each file here boots a server, which can take
 * two minutes on a runner. Files run side by side, since most of their time is
 * spent waiting, but for the large-database scenarios (`VRCX_SCENARIO_RUN`):
 * those measure the server's event loop, so nothing may compete with it.
 */
const measures = !['', 'pr'].includes(process.env.VRCX_SCENARIO_RUN?.trim() ?? '');

export default defineConfig({
    ...base,
    test: {
        ...base.test,
        include: ['server/test/**/*.integration.test.ts'],
        exclude: configDefaults.exclude,
        testTimeout: 300_000,
        hookTimeout: 300_000,
        pool: 'forks',
        fileParallelism: !measures,
        maxWorkers: measures ? 1 : 3
    }
});
