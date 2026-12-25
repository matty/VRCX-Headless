/**
 * `src-electron/customCaTrust.js`: Chromium accepting the imported CA for the
 * connected server only. The certificates are throwaway fixtures (100-year
 * validity, no private keys kept).
 */
import { describe, expect, it } from 'vitest';

import { isTrustedByCustomCa, verifyWithCustomCa } from '../../vrcx-patched/src-electron/customCaTrust.js';

const CA =
    '-----BEGIN CERTIFICATE-----\nMIIDBzCCAe+gAwIBAgIUIOSMyYrCVVAEyBtCCCvxLg+dZrowDQYJKoZIhvcNAQEL\nBQAwEjEQMA4GA1UEAwwHVGVzdCBDQTAgFw0yNjExMDUxNjIwMTNaGA8yMTI2MTAx\nMjE2MjAxM1owEjEQMA4GA1UEAwwHVGVzdCBDQTCCASIwDQYJKoZIhvcNAQEBBQAD\nggEPADCCAQoCggEBALZwprKZZBa6FK/0QIE/tSdwKw6sWR7EFBRW75YoaNVeoR3+\nOlmZAlDckGWS+cqmJZrYjrw+SiDwCa4ErF6PMFV9tTQ87CLWN//1vqp6gozvDJ/q\n7GWYUwo92jZVlRMDQdf+i1ivU2rNK/of+34UL1A41zXtW0MVT023Y3FREqnOiKGQ\nbu3ZuUHAr3qsNHTk7wKSyYYA08Bx0nlDGjV9yPh1Gs7VhhgHggKirHA6ypjfaVU9\nqC/SoZdY2hkdrSVgbxGqJK2Eo+xSsEj3kwsQ+y7SeYRANDagf1k2zSLbB5dOvBss\nICYyExeFV0D5GwwdLha6F7SyKfgX93HSjPNWEOcCAwEAAaNTMFEwHQYDVR0OBBYE\nFI9leu7hmAJBWpvD9zbMuLeb4XOoMB8GA1UdIwQYMBaAFI9leu7hmAJBWpvD9zbM\nuLeb4XOoMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAHCRey/F\nJ/50dzV54wFqSkagT/9OgysFc+TukqAyCmawh/DO5oPr7xWX3mGogIsYjfWrDQZ1\nLh6qv6cKc4EU0I2sAkdSDcgF6ajqPQfpew/2vt74eJDf7JyOe1SiZX5xAw81feje\nk895DaIXQDO6k7GaNh53yNsRxcvtMXYRjE/BL9mxA8PADDA5dvVeV0A0tHGb7yE6\n9MKSaF4hpkQjx5BnP1Tqe+7SaLW/Cg574x2VS2ggSMI5DkO82EJpW2ZH6P7fK2N4\nw2tbUtIPUJSzLOqvlPeKiFBjPOFxrIE6QHb9iFs9ETjjxTtcaAy7w6FZhG/2kwR3\nz/euiuBCIX/8b/0=\n-----END CERTIFICATE-----\n';
const LEAF =
    '-----BEGIN CERTIFICATE-----\nMIIDDjCCAfagAwIBAgIUT8k1ao22k+m5cS20+RYqEc2x7bYwDQYJKoZIhvcNAQEL\nBQAwEjEQMA4GA1UEAwwHVGVzdCBDQTAgFw0yNjExMDUxNjIwMTNaGA8yMTI2MTAx\nMjE2MjAxM1owFDESMBAGA1UEAwwJdnJjeC50ZXN0MIIBIjANBgkqhkiG9w0BAQEF\nAAOCAQ8AMIIBCgKCAQEAuArL1oIps2XTfL0cAexbdEy8DbeOYVIeo89T48BDlYVp\n76pxBI6GpwDycW3TLmn60kJYFEQo4GxJE1cft0/p4C85cqHT9TG9UjzZHJLoY8Zp\n8IU8EVvnPIL07fWuglP61t4j7buK9htiWIYInUXlZm8pZ1sZjgodzY0fJAvPcHhn\nnOOzA0U/z3uVCKklabFvjvGHD04NTAWPV/u5HT0SmBuPiR0jtuQpr+NijGdN+VtX\n90xgRMs5Yq87Q7cJ28nKdVXZ+zxYeewKOzbKF3RPb+NovlkUfQ+VVJaHtvNT62Po\nWJs1BD2StIimdcz8tZS2b+7OundO4g75+BLSBsQTMwIDAQABo1gwVjAUBgNVHREE\nDTALggl2cmN4LnRlc3QwHQYDVR0OBBYEFA9OWzIPaSk2lFzJWsyP+APlJJgtMB8G\nA1UdIwQYMBaAFI9leu7hmAJBWpvD9zbMuLeb4XOoMA0GCSqGSIb3DQEBCwUAA4IB\nAQBhPjJq+AYIGwPMC210WNXtZRve+00yx2K6clBT7JCOUuY7ppQMRt98Wb3jSu/8\nVlTjJND+lhel9IasXJ0+cODP7Ary5KspYGT4kKz/kpvBhIgM3PlY4BEUlVoTHxvD\n4JoKPQinmV9T95LeR4MtfZqkbzfPlWEvOIZEZosSVT1LFsetKxTa0CKFsg0+c7cS\nFifB3WaDxJjvIww7kIDbDVHJP4MJnEa65BYNPFgxW9X7ENBI7P6l+jXTrpHlYJf8\nkm2UybZKRP7vYloQ94zDplknlPf9s4jSg06c8Jcfc0l75ZyrJNeO2fqhpWERZVNx\nGLtkDpIfN2NU/IYFLr7Wf31l\n-----END CERTIFICATE-----\n';
const OTHER_CA =
    '-----BEGIN CERTIFICATE-----\nMIIDCTCCAfGgAwIBAgIUVbiKBC8hbsvd9EpBqwJoFQ4bqCMwDQYJKoZIhvcNAQEL\nBQAwEzERMA8GA1UEAwwIT3RoZXIgQ0EwIBcNMjYxMTA1MTYyMDE0WhgPMjEyNjEw\nMTIxNjIwMTRaMBMxETAPBgNVBAMMCE90aGVyIENBMIIBIjANBgkqhkiG9w0BAQEF\nAAOCAQ8AMIIBCgKCAQEAnfea780c0Gn5Z2x/tbhxbAX87ZwrIR6daY+0k7uvQT2C\nhPAktxfMp9qynrkjY1SjfkUv5K+yhGjD/Xhb95elVCiKSAhK54nrsZkSyg5YDM39\np3+nDMyhmQ7NnwxdvWdTBWfd5ovq713eGhADv/AWMPvz4gHle79pgB9u+T1bI/GR\naQP4Ll5CRRjdgHQNeAB6vco0j4O8uhedYIVqITEFe0YUCKwgk4whZ7ZbRvPc9MLY\nsMEIcOOHtCqYlBD33gRcTO2d4gTE9CAG4OLUE/gSoCk+ZRMPgvVVyBS7Fte4VwJJ\nHlZCf7+9ZmHFbbCkXKHH916JdH3GJObhHoioYp+HiwIDAQABo1MwUTAdBgNVHQ4E\nFgQUQBmIHciWO99y7g/Zoprb9+rhxY8wHwYDVR0jBBgwFoAUQBmIHciWO99y7g/Z\noprb9+rhxY8wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAYEXr\nvyXtTLwYNSIUY3nnrlE8bRSP8hjYT+lrUpKpYZUDdXgTsTPbdwaZzJciIyQBhz+i\nVRBQRm3ySxe6q+H2V/4JKkMhTZvCY8LPyc4F4PmykzRfXvqq+R7ejDCsNjair9l+\nay8VqD9XZLYsEZaDZrngA6LYBucGhE3nOkPp3IKOD8vRbnKVvYdgZ4SUvuE+O8Mn\nNQbsl5UJBMF9JCl4iN+tuCf4BZ4qPwtXCGttRujZXuAJvi0aMiGDbfje7w2eiYWn\nXQBCX80NDYWMWdC24c2HlLp1jrla0mIm+FI9MtahKV/Wz67dvFn+8w44oHRx1oG6\n9orCh9q+VXDzQbJkIg==\n-----END CERTIFICATE-----\n';
// A root, an intermediate it signed, and the server certificate that one signed.
const ROOT =
    '-----BEGIN CERTIFICATE-----\nMIIBjzCCATWgAwIBAgIUIoYmzLORWPzqqmNdpcf8okmtyTQwCgYIKoZIzj0EAwIw\nFDESMBAGA1UEAwwJVGVzdCBSb290MCAXDTI2MTIyNTEyNDQ1MloYDzIxMjYxMjAx\nMTI0NDUyWjAUMRIwEAYDVQQDDAlUZXN0IFJvb3QwWTATBgcqhkjOPQIBBggqhkjO\nPQMBBwNCAAQ1QMhTV/KKb92SboGCawZEreNs1aUpRJV07lpIcdzpfON/SHxdP51V\nbPxRnSiAQmr6dkw/zSkiwNd8mmJ9vlLyo2MwYTAdBgNVHQ4EFgQU41hYpTn3ObQA\nOemf9di0upY7ddUwHwYDVR0jBBgwFoAU41hYpTn3ObQAOemf9di0upY7ddUwDwYD\nVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8EBAMCAgQwCgYIKoZIzj0EAwIDSAAwRQIh\nAP6TaGAya7NNqcgRFJDjL/BfAhd2ubTPIAtZ/ZTYZTZOAiATyR8wGRQFyYASY1ky\nJd+qXI33hgOfV2Eg2j0/ULgOeA==\n-----END CERTIFICATE-----\n';
const INTERMEDIATE =
    '-----BEGIN CERTIFICATE-----\nMIIBiDCCAS2gAwIBAgIUJMOTGU30vw+tbxV737T1R+Txc0IwCgYIKoZIzj0EAwIw\nFDESMBAGA1UEAwwJVGVzdCBSb290MCAXDTI2MTIyNTEyNDQ1MloYDzIxMjYxMjAx\nMTI0NDUyWjAcMRowGAYDVQQDDBFUZXN0IEludGVybWVkaWF0ZTBZMBMGByqGSM49\nAgEGCCqGSM49AwEHA0IABCBmVoIC1UBB1aUBX9CMDZNqTvBaIonYaAmPFzHQswVz\n+TPNxM6nk0KjwYHdERblRQtgQMOhjYFr0wxSQXF1GzOjUzBRMA8GA1UdEwEB/wQF\nMAMBAf8wHQYDVR0OBBYEFNB3HWur7PoQJW+BUDLiyT9DKdCFMB8GA1UdIwQYMBaA\nFONYWKU59zm0ADnpn/XYtLqWO3XVMAoGCCqGSM49BAMCA0kAMEYCIQD/KIKXRh22\nQXXXRqWzQxOzDz1OS/FDSm64rbdHX5o8iQIhAM17rIj3yOkP1+nUrJa6ckLf3wh/\nCb5HKYCnkd82KVi2\n-----END CERTIFICATE-----\n';
const CHAINED_LEAF =
    '-----BEGIN CERTIFICATE-----\nMIIBjTCCATKgAwIBAgIUVbHaMlNBLNsW7i49Xuj6FKi8DAUwCgYIKoZIzj0EAwIw\nHDEaMBgGA1UEAwwRVGVzdCBJbnRlcm1lZGlhdGUwIBcNMjYxMjI1MTI0NDUyWhgP\nMjEyNjEyMDExMjQ0NTJaMBQxEjAQBgNVBAMMCXZyY3gudGVzdDBZMBMGByqGSM49\nAgEGCCqGSM49AwEHA0IABB4NJQW0ghHRIzUXp0jv9U0W2cpuR6u419XtWMOA2EA0\nwSMrvXluGjzuL4fxqR5ApDHlz1n80JStS6CMXOTEmVujWDBWMBQGA1UdEQQNMAuC\nCXZyY3gudGVzdDAdBgNVHQ4EFgQU9/Le3ai8M965Zjx+9S33LR/H3ygwHwYDVR0j\nBBgwFoAU0Hcda6vs+hAlb4FQMuLJP0Mp0IUwCgYIKoZIzj0EAwIDSQAwRgIhAMgn\nkWyHJnkGIXB9weMf3c6yXi+FU3WeAwJkgBhBOrL8AiEA/lVrTAQn/luU14qB42NN\nTcDP8VmQG5oMQ+Kt7VWd5O8=\n-----END CERTIFICATE-----\n';
// Signed with the key of CHAINED_LEAF, which is no CA.
const LEAF_OF_LEAF =
    '-----BEGIN CERTIFICATE-----\nMIIBgzCCASqgAwIBAgIUZW+dAM3QAhNTXzASKiZc1eRrVs8wCgYIKoZIzj0EAwIw\nFDESMBAGA1UEAwwJdnJjeC50ZXN0MCAXDTI2MTIyNTEyNDQ1MloYDzIxMjYxMjAx\nMTI0NDUyWjAUMRIwEAYDVQQDDAl2cmN4LnRlc3QwWTATBgcqhkjOPQIBBggqhkjO\nPQMBBwNCAASvRvLWikja4jq+Sa+yOBcuKIKg2qOHHSvVsL8rcIrmOfFd+jS3YsiH\nI3hkwRbB02n8prlnxzyrbFItYpzUg5ewo1gwVjAUBgNVHREEDTALggl2cmN4LnRl\nc3QwHQYDVR0OBBYEFOMaVECq+sRef7+ZnyWEKy4eIZ7IMB8GA1UdIwQYMBaAFPfy\n3t2ovDPeuWY8fvUt9y0fx98oMAoGCCqGSM49BAMCA0cAMEQCIDI69gja6EOC5ZHM\nv52kHPERJW78eoJp6NKtkR2lbRBpAiBEAKS+x62MK9iWxCP4w/+roq7sZe+4SxQw\na9runT7dAQ==\n-----END CERTIFICATE-----\n';
// Self-signed for vrcx.test, imported as it is.
const SELF_SIGNED =
    '-----BEGIN CERTIFICATE-----\nMIIBkjCCATigAwIBAgIUZ5hNZ/TXdilQeJGKsqg29Wom9ZswCgYIKoZIzj0EAwIw\nFDESMBAGA1UEAwwJdnJjeC50ZXN0MCAXDTI2MTIyNTEyNDQ1MloYDzIxMjYxMjAx\nMTI0NDUyWjAUMRIwEAYDVQQDDAl2cmN4LnRlc3QwWTATBgcqhkjOPQIBBggqhkjO\nPQMBBwNCAAQoGok9EuwX6qAnkxJtBKrXJ7Rh0AIgEC+/n2Mse1HjeCRLHV0KrmfU\nHdWdsTzKvMff2haNzedE+Ck7SsRgezUZo2YwZDAdBgNVHQ4EFgQU/UMuSR3yXd1t\nz/jhmFowELkxLEkwHwYDVR0jBBgwFoAU/UMuSR3yXd1tz/jhmFowELkxLEkwFAYD\nVR0RBA0wC4IJdnJjeC50ZXN0MAwGA1UdEwEB/wQCMAAwCgYIKoZIzj0EAwIDSAAw\nRQIhAPc6YwbviXJzhrfobg2nfsrwXyDOfd20mtYev++qWnDAAiAEaWiPwrWnnnXs\n7gVF7O4kP7LQjkrBXJPHKMK06WoY9Q==\n-----END CERTIFICATE-----\n';
// Self-signed for vrcx.test by someone else.
const FORGED =
    '-----BEGIN CERTIFICATE-----\nMIIBlTCCATugAwIBAgIUYKYNwdfxKe9v4Xhn5ONQc6Wf2CEwCgYIKoZIzj0EAwIw\nFDESMBAGA1UEAwwJdnJjeC50ZXN0MCAXDTI2MTIyNTEyNDQ1MloYDzIxMjYxMjAx\nMTI0NDUyWjAUMRIwEAYDVQQDDAl2cmN4LnRlc3QwWTATBgcqhkjOPQIBBggqhkjO\nPQMBBwNCAARvyukmaZ0/tYujoHrHUCk/0WYdLTt2Tufl2W3lv/cWUDl+UaIe2Qk8\nR0deq/TlepmNvvTj0mbdN/87h5y6Za+5o2kwZzAdBgNVHQ4EFgQUxzhL3Az0+Epn\n/0PAlHVtI4lUvlEwHwYDVR0jBBgwFoAUxzhL3Az0+Epn/0PAlHVtI4lUvlEwDwYD\nVR0TAQH/BAUwAwEB/zAUBgNVHREEDTALggl2cmN4LnRlc3QwCgYIKoZIzj0EAwID\nSAAwRQIhANMvgNJSBzQxZFW0JdUkMdJmiBgJuhtUsSpdIzXp7yyeAiApvrqbB27Z\nblfXGazgcuxjG5rsdiyN7dURpoZG+XiS8A==\n-----END CERTIFICATE-----\n';
// Self-signed for the addresses 192.0.2.7 and 2001:db8::7.
const ADDRESS =
    '-----BEGIN CERTIFICATE-----\nMIIBpzCCAU6gAwIBAgIUEwk8Plq7oyxDGy+gIsqB7kHW8McwCgYIKoZIzj0EAwIw\nFzEVMBMGA1UEAwwMVGVzdCBhZGRyZXNzMCAXDTI2MTIyNTEzNDc1N1oYDzIxMjYx\nMjAxMTM0NzU3WjAXMRUwEwYDVQQDDAxUZXN0IGFkZHJlc3MwWTATBgcqhkjOPQIB\nBggqhkjOPQMBBwNCAAR4o2gdNUsi/TqjClG1SilCGR7PlDpUcSfZbFjDMaxsdZiC\noh0mayfxOgxgLp6sC5sOQxxzNhRtECmjegCKYb52o3YwdDAdBgNVHQ4EFgQU7BhH\n4L0TO42as7HggNDp67CbQwEwHwYDVR0jBBgwFoAU7BhH4L0TO42as7HggNDp67Cb\nQwEwDwYDVR0TAQH/BAUwAwEB/zAhBgNVHREEGjAYhwTAAAIHhxAgAQ24AAAAAAAA\nAAAAAAAHMAoGCCqGSM49BAMCA0cAMEQCIG6gbiC9B9GVIqrgouKC+ILW0NdBA8TS\n4lxbxqC3Z6bZAiAzFORgXvwWv1XCRzJOSiThbRMI5O7yWMguDrTHhKuBkg==\n-----END CERTIFICATE-----\n';

const request = (overrides = {}) => ({
    hostname: 'vrcx.test',
    verificationResult: 'net::ERR_CERT_AUTHORITY_INVALID',
    certificate: { data: LEAF },
    ...overrides
});

describe('isTrustedByCustomCa', () => {
    it('accepts a certificate signed by the imported CA for its own host', () => {
        expect(isTrustedByCustomCa({ data: LEAF }, 'vrcx.test', CA)).toBe(true);
    });
    it('accepts it when the chain includes the CA', () => {
        expect(isTrustedByCustomCa({ data: LEAF, issuerCert: { data: CA } }, 'vrcx.test', OTHER_CA + CA)).toBe(true);
    });
    it('rejects a different CA, a different host, or no CA', () => {
        expect(isTrustedByCustomCa({ data: LEAF }, 'vrcx.test', OTHER_CA)).toBe(false);
        expect(isTrustedByCustomCa({ data: LEAF }, 'evil.test', CA)).toBe(false);
        expect(isTrustedByCustomCa({ data: LEAF }, 'vrcx.test', '')).toBe(false);
        expect(isTrustedByCustomCa({ data: 'garbage' }, 'vrcx.test', CA)).toBe(false);
    });

    /** What Electron hands over: the server's certificate, then what the server sent after it. */
    const chain = (...pems: string[]) =>
        pems.reduceRight((issuerCert: any, data) => ({ data, issuerCert }), undefined as any);

    it('follows an intermediate to the imported root, in any order and without the root', () => {
        expect(isTrustedByCustomCa(chain(CHAINED_LEAF, INTERMEDIATE, ROOT), 'vrcx.test', ROOT)).toBe(true);
        expect(isTrustedByCustomCa(chain(CHAINED_LEAF, INTERMEDIATE), 'vrcx.test', ROOT)).toBe(true);
        expect(isTrustedByCustomCa(chain(CHAINED_LEAF, ROOT, INTERMEDIATE), 'vrcx.test', ROOT)).toBe(true);
        expect(isTrustedByCustomCa(chain(CHAINED_LEAF), 'vrcx.test', INTERMEDIATE)).toBe(true);
    });
    it('needs the intermediate to be there', () => {
        expect(isTrustedByCustomCa(chain(CHAINED_LEAF), 'vrcx.test', ROOT)).toBe(false);
    });
    it('accepts a self-signed certificate that was imported itself', () => {
        expect(isTrustedByCustomCa(chain(SELF_SIGNED), 'vrcx.test', SELF_SIGNED)).toBe(true);
        expect(isTrustedByCustomCa(chain(FORGED), 'vrcx.test', SELF_SIGNED)).toBe(false);
    });
    it('is not swayed by certificates that did not sign the one before', () => {
        expect(isTrustedByCustomCa(chain(FORGED, LEAF), 'vrcx.test', CA)).toBe(false);
        expect(isTrustedByCustomCa(chain(FORGED, CA), 'vrcx.test', CA)).toBe(false);
        expect(isTrustedByCustomCa(chain(FORGED, CHAINED_LEAF, INTERMEDIATE, ROOT), 'vrcx.test', ROOT)).toBe(false);
        expect(isTrustedByCustomCa(chain(FORGED, SELF_SIGNED), 'vrcx.test', SELF_SIGNED)).toBe(false);
    });
    it('accepts a server reached by its IP address', () => {
        expect(isTrustedByCustomCa(chain(ADDRESS), '192.0.2.7', ADDRESS)).toBe(true);
        expect(isTrustedByCustomCa(chain(ADDRESS), '[2001:db8::7]', ADDRESS)).toBe(true);
        expect(isTrustedByCustomCa(chain(ADDRESS), '192.0.2.8', ADDRESS)).toBe(false);
        expect(isTrustedByCustomCa(chain(LEAF), '192.0.2.7', CA)).toBe(false);
    });
    it('does not let a server certificate sign another', () => {
        expect(isTrustedByCustomCa(chain(LEAF_OF_LEAF, CHAINED_LEAF, INTERMEDIATE), 'vrcx.test', ROOT)).toBe(false);
    });
});

describe('verifyWithCustomCa', () => {
    const ca = () => CA;
    it('accepts only the connected server', () => {
        expect(verifyWithCustomCa(request(), 'https://vrcx.test', ca)).toBe(0);
        expect(verifyWithCustomCa(request(), 'https://other.test', ca)).toBe(-3);
        expect(verifyWithCustomCa(request(), null, ca)).toBe(-3);
    });
    it('defers to Chromium when it already trusts the certificate or no CA was imported', () => {
        expect(verifyWithCustomCa(request({ verificationResult: 'net::OK' }), 'https://vrcx.test', ca)).toBe(-3);
        expect(verifyWithCustomCa(request(), 'https://vrcx.test', () => null)).toBe(-3);
    });
});
