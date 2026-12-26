import { describe, expect, it } from 'vitest';

import { buildServerVersion } from '../../src/globals.ts';
import { CLOSE_CODES, parseMajorMinor, PROTOCOL } from '../../../shared/protocol/version.ts';

describe('parseMajorMinor', () => {
    it.each([
        ['20261114.10.0', '20261114.10'],
        ['20261114.10', '20261114.10'],
        ['20261114.3.12-rc.1', '20261114.3'],
        [buildServerVersion('18.4', '2026.11.14'), '20261114.18']
    ])('%s gives %s', (version, expected) => {
        expect(parseMajorMinor(version)).toBe(expected);
    });

    it.each(['', 'test', '20261114', 'v20261114.1.0', '20261114.x.0'])('refuses %j', (version) => {
        expect(parseMajorMinor(version)).toBeNull();
    });
});

describe('protocol constants', () => {
    it('is protocol 4, raised when the device channel was added', () => {
        expect(PROTOCOL).toBe(4);
    });

    it('keeps every close code distinct and in the application range', () => {
        const codes = Object.values(CLOSE_CODES);
        expect(new Set(codes).size).toBe(codes.length);
        for (const code of codes) {
            expect(code).toBeGreaterThanOrEqual(4000);
            expect(code).toBeLessThan(5000);
        }
        expect(CLOSE_CODES.protocol).toBe(4002);
    });
});
