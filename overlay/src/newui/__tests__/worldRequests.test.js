import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { claimWorld, releaseWorld, RETRY_DELAY_MS } from '../worldRequests';

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe('asking for a world', () => {
    it('is done once, however many pictures want it', () => {
        expect(claimWorld('wrld_once')).toBe(true);
        vi.advanceTimersByTime(RETRY_DELAY_MS * 10);
        expect(claimWorld('wrld_once')).toBe(false);
    });

    it('is tried again a while after it failed, not at once', () => {
        claimWorld('wrld_failed');
        releaseWorld('wrld_failed');
        expect(claimWorld('wrld_failed')).toBe(false);
        vi.advanceTimersByTime(RETRY_DELAY_MS);
        expect(claimWorld('wrld_failed')).toBe(true);
        expect(claimWorld('wrld_failed')).toBe(false);
    });
});
