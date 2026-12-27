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

    it('is done again a while after a failure, not at once', () => {
        claimWorld('wrld_failed');
        releaseWorld('wrld_failed', false);
        expect(claimWorld('wrld_failed')).toBe(false);
        vi.advanceTimersByTime(RETRY_DELAY_MS);
        expect(claimWorld('wrld_failed')).toBe(true);
        expect(claimWorld('wrld_failed')).toBe(false);
    });

    it('is done again at once after an answer', () => {
        claimWorld('wrld_answered');
        releaseWorld('wrld_answered', true);
        expect(claimWorld('wrld_answered')).toBe(true);
    });
});
