import { describe, expect, it } from 'vitest';

import { shortServerVersions } from '../serverUpdate';

describe('shortServerVersions', () => {
    it('drops the VRCX date the two versions share', () => {
        expect(shortServerVersions('20261114.25.0', '20261114.26.1')).toEqual({ from: '25.0', to: '26.1' });
    });

    it('shows both in full when the date differs', () => {
        expect(shortServerVersions('20261114.25.0', '20261201.1.0')).toEqual({
            from: '20261114.25.0',
            to: '20261201.1.0'
        });
    });
});
