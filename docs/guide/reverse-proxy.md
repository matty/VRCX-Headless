# HTTPS and reverse proxies

`serve` speaks plain HTTP by default. That is fine on a home network you trust. For anything else, use HTTPS: over plain HTTP, others on the network can read your session.

## Behind a proxy with HTTPS

Recommended. Point the proxy at port 9000 and let WebSockets through. With Caddy:

```
vrcx.example.org {
    reverse_proxy localhost:9000
}
```

Set this on the server, so that it marks the session cookie as HTTPS-only:

```yaml
environment:
  VRCX_SERVER_TRUST_PROXY: '1'
```

It makes the server believe `X-Forwarded-Proto` and `X-Forwarded-Host`, so set it only behind a proxy that sets them itself. Nothing else is needed.

## HTTPS without a proxy

Mount a certificate and its key as PEM files:

```yaml
environment:
  VRCX_SERVER_TLS_CERT: /certs/fullchain.pem
  VRCX_SERVER_TLS_KEY: /certs/privkey.pem
```

The server refuses to start with only one of them. The desktop app can import a self-signed certificate on its connection screen.

## Behind a proxy with plain HTTP

If the proxy keeps the `Host` header, nothing is needed. If it changes `Host`, tell the server the address browsers use:

```yaml
environment:
  VRCX_PUBLIC_ORIGIN: http://vrcx.lan
```

Browsers that open the server at another address over plain HTTP, such as its IP, are then refused.

## "Cross-origin request refused"

The server only accepts a browser's changes from its own pages:

1. Over HTTPS and on `localhost`, the browser itself says where a request comes from (`Sec-Fetch-Site`). This needs no setting, whatever the proxy does with `Host`.
2. Over plain HTTP at any other address it doesn't, so the request's `Origin` must equal the server's address: `VRCX_PUBLIC_ORIGIN` if set, else the forwarded headers if `VRCX_SERVER_TRUST_PROXY` is on, else `Host`.

So the error means case 2, with a proxy that changes `Host`: set `VRCX_PUBLIC_ORIGIN`, or switch to HTTPS. The desktop app is not affected.
