# Signing in

Browsers and desktops sign in to **your server**. That is separate from the server's own [sign-in to VRChat](commands.md#vrchat-account).

A session lasts 180 days and is renewed each time the app opens. It survives a server restart.

## With a 2FA code

The default: a 6-digit code from any 2FA app.

**Set it up in the browser.** Open the server's address the first time, scan the QR code and enter the current code. This works once; afterwards the page only asks for a code.

**Or on the command line:**

```bash
docker compose run --rm vrcx setup-totp
```

Without Docker, run `vrcx-headless setup-totp`.

**Or in the configuration**, with your own base32 secret in `VRCX_SERVER_TOTP_SECRET`.

Each code signs in one device. To sign in a second one right away, wait for the next code. After 10 wrong codes in 5 minutes, sign-in is refused until the 5 minutes are over.

### Reset a lost code

There are no recovery codes, but whoever has access to the server can set a new secret. Run `setup-totp` again; it replaces the old secret. There is deliberately no way to do this from the browser.

To get the browser's QR code back instead, stop the server, delete the secret from the database and start again:

```bash
sqlite3 vrcx-data/VRCX.sqlite3 "DELETE FROM configs WHERE key = 'config:vrcx_servertotpsecret'"
```

Without Docker, [the database is elsewhere](database.md).

## With an identity provider

Single sign-on **replaces** the code: while it is on, the provider is the only way in. It is built for [Pocket ID](https://pocket-id.org), but any OpenID Connect provider with discovery, PKCE and the device authorization grant (RFC 8628) works.

1. In the provider, create a **public** client with PKCE and the device code grant allowed, and this callback URL: `https://<your server>/api/web/oidc/callback`
2. Set the variables and restart the server:

   ```yaml
   environment:
     VRCX_OIDC_ISSUER: https://id.example.com
     VRCX_OIDC_CLIENT_ID: <client id>
     VRCX_OIDC_REDIRECT_BASE: https://vrcx.example.com
     VRCX_OIDC_GROUP: vrcx # optional
   ```

The server refuses to start with only some of the first three set.

- **Browser:** the sign-in page shows a "Sign in with …" link.
- **Desktop app:** a button opens the provider in your browser and shows a code to confirm. Only the server talks to the provider, so the PC needs no access or certificate for it.
- **Provider with a private CA:** mount the CA certificate and set `NODE_EXTRA_CA_CERTS` to its path.

**Provider down?** Remove the `VRCX_OIDC_*` variables and restart. The 2FA code works again as before.
