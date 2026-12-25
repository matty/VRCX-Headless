/**
 * Lets Chromium (not just Node) trust the CA the user imported for a
 * self-signed headless server.
 *
 * `custom-ca.pem` reaches Node through `NODE_EXTRA_CA_CERTS`, which covers the
 * main process's own requests (RPC, the agent socket). It does nothing for
 * pages Chromium loads itself, such as the "Manage API keys" iframe, which then
 * fails with a certificate error and shows up as an empty frame.
 *
 * The check is narrow on purpose: only the host of the server the app is
 * connected to, only when Chromium's own verdict failed, and only if the
 * certificate names that host and leads to the imported CA: signed by it, or by
 * a CA certificate the server sent that leads to it in turn. What else the
 * server sends proves nothing, since anyone can send a copy of it.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */
const crypto = require('crypto');
const net = require('net');

const MAX_INTERMEDIATES = 8;

/** @param {crypto.X509Certificate} cert */
function isCurrent(cert) {
    const now = Date.now();
    return Date.parse(cert.validFrom) <= now && now <= Date.parse(cert.validTo);
}

/**
 * @param {crypto.X509Certificate} cert
 * @param {crypto.X509Certificate} issuer
 */
function isSignedBy(cert, issuer) {
    return isCurrent(issuer) && cert.checkIssued(issuer) && cert.verify(issuer.publicKey);
}

/**
 * Follows the signatures from the server's certificate upwards.
 *
 * @param {crypto.X509Certificate} leaf
 * @param {crypto.X509Certificate[]} intermediates The CA certificates the server sent, in any order
 * @param {crypto.X509Certificate[]} cas The imported ones
 * @returns {boolean}
 */
function leadsToCa(leaf, intermediates, cas) {
    const reached = new Set([leaf]);
    // Grows while it is walked; a set visits each certificate once.
    for (const cert of reached) {
        if (!isCurrent(cert)) {
            continue;
        }
        if (cas.some((ca) => cert.fingerprint256 === ca.fingerprint256 || isSignedBy(cert, ca))) {
            return true;
        }
        intermediates.filter((issuer) => isSignedBy(cert, issuer)).forEach((issuer) => reached.add(issuer));
    }
    return false;
}

/**
 * @param {{ data: string; issuerCert?: any }} certificate An Electron Certificate (leaf first, then `issuerCert`s)
 * @param {string} hostname
 * @param {string} caPem The imported CA bundle (one or more PEM certificates)
 * @returns {boolean}
 */
function isTrustedByCustomCa(certificate, hostname, caPem) {
    try {
        const cas = (caPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []).map(
            (pem) => new crypto.X509Certificate(pem)
        );
        if (cas.length === 0) {
            return false;
        }
        const leaf = new crypto.X509Certificate(certificate.data);
        // `checkHost` matches no IP address, whatever the certificate names.
        const address = hostname.replace(/^\[|\]$/g, '');
        if (!(net.isIP(address) ? leaf.checkIP(address) : leaf.checkHost(hostname))) {
            return false;
        }
        const intermediates = [];
        for (let c = certificate.issuerCert; c && intermediates.length < MAX_INTERMEDIATES; c = c.issuerCert) {
            const cert = new crypto.X509Certificate(c.data);
            if (cert.ca) {
                intermediates.push(cert);
            }
        }
        return leadsToCa(leaf, intermediates, cas);
    } catch {
        return false;
    }
}

/**
 * @param {{ hostname: string; verificationResult: string; certificate: any }} request
 * @param {string | null} serverUrl
 * @param {() => string | null} readCaPem
 * @returns {number} Electron verify-proc result: 0 accept, -3 use Chromium's verdict
 */
function verifyWithCustomCa(request, serverUrl, readCaPem) {
    if (request.verificationResult === 'net::OK' || !serverUrl) {
        return -3;
    }
    try {
        if (request.hostname !== new URL(serverUrl).hostname) {
            return -3;
        }
        const caPem = readCaPem();
        return caPem && isTrustedByCustomCa(request.certificate, request.hostname, caPem) ? 0 : -3;
    } catch {
        return -3;
    }
}

module.exports = { isTrustedByCustomCa, verifyWithCustomCa };
