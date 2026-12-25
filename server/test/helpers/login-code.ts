import { forgetUsedTotpCodesForTests } from '../../src/http-auth.ts';
import { generateTotpCode } from '../../src/totp.ts';

/** A code a server in this process takes now, however many sign-ins this test has already made. */
export function loginCode(secret: string): string {
    forgetUsedTotpCodesForTests();
    return generateTotpCode(secret);
}
