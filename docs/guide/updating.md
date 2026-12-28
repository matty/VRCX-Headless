# Updating

## What updates itself

| Part               | How it updates                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| **Desktop app**    | At each launch, to the newest version that fits its server, without asking                                   |
| **Browser client** | The server installs new versions by itself; they show at the next page load                                  |
| **Server**         | Only when you update it. The status bar's Headless entry says when it is needed, with a link to what changed |

A version is `<VRCX date>.<minor>.<patch>`, such as `20261114.30.0`. Only a new date or MINOR needs the server updated; a PATCH does not.

## Without Docker

A server installed [on Windows](install-windows.md), [on Linux](install-linux.md) or by the desktop app has the **Update server** button from the start. It works [as in a container](#let-the-container-update-itself).

By hand, run a newer Setup on Windows, or `vrcx-headless update` on Linux. That also updates Node, which the button does not, so do it now and then.

The rest of this page is about Docker.

## Update the server by hand

In the folder with `compose.yaml`:

```bash
docker compose pull && docker compose up -d
```

To do it every day at 05:00, add this to the crontab (`crontab -e`) of a user who may run Docker:

```
0 5 * * * cd /path/to/folder && docker compose pull -q && docker compose up -d
```

### Image tags

| Tag             | What you get                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `latest`        | The newest release                                                                               |
| `20261114`      | The newest release built on VRCX 2026.11.14                                                      |
| `20261114.30`   | The newest PATCH of that MINOR                                                                   |
| `20261114.30.0` | Exactly that release                                                                             |
| `main`          | Unreleased work. Once it has upgraded the database, `latest` refuses it until the release is out |
| `sha-<short>`   | One commit                                                                                       |

## Update the server from the app

Set up one of these and the notice gets an **Update server** button, in the status bar's Headless entry and in the desktop app under **Settings > System > Updates**. Started from Settings, the app then looks for its own update too. Keep that page open meanwhile. If both are set, the container updates itself.

### Let the container update itself

Add this and run `docker compose up -d` once:

```yaml
environment:
  VRCX_SELF_UPDATE: '1'
```

The button downloads the release to `server-versions/` on `/data`, checks its SHA-256 and restarts the server on it. Nothing is installed without a press.

- **If the new version does not start**, the old one is started again with the database as it was, and the app says so. A problem that shows only later is not undone: see [Go back](#go-back-to-an-older-version).
- **Free space:** about 100 MB, plus the size of the database while it updates.
- **Pull the image now and then anyway.** Node and the system come with it. The container runs whichever is newer, the image's version or the downloaded one.
- **To turn it off**, first pull an image at least as new as the running version. Then remove the setting and, if you like, delete `server-versions/`.
- **The trade-off:** the server's code is then on a volume it can write to, so recreating the container would not undo a break-in.

### Call a webhook

The server can call a URL that redeploys it, so it needs no access to Docker itself.

With [Portainer](https://docs.portainer.io/user/docker/stacks/webhooks) (stack webhooks need its Business Edition):

1. Use the image's `latest` tag in the stack.
2. In the stack's **Editor** tab, turn on **Create a stack webhook** and copy the link.
3. Set `VRCX_UPDATE_WEBHOOK_URL` to it and redeploy the stack once.

**Treat the URL as a password.** The app is only told that there is one, and the server never logs it. A press is refused when there is no update, and for 5 minutes after the last one. If the version has not changed after 5 minutes, the app says so: look in Portainer.

If Portainer's certificate is self-signed, set `NODE_EXTRA_CA_CERTS` to its CA certificate, or use its address on a shared Docker network, such as `http://portainer:9000/api/stacks/webhooks/<id>`. If the container uses `HTTPS_PROXY`, add Portainer's host to `NO_PROXY`.

If you can't do either, `VRCX_UPDATE_WEBHOOK_INSECURE_TLS: '1'` accepts any certificate, also an expired one or one for another name. It applies to the webhook only. Use it only on a network you trust: someone between the two could read the URL and its token.

#### Other services

Any service that redeploys on a web request works. Set the method, headers and body if it needs more than a plain `POST`. `{version}` in the URL or the body becomes the new version. Any 2xx answer counts as accepted.

```yaml
environment:
  VRCX_UPDATE_WEBHOOK_URL: https://api.github.com/repos/you/homelab/actions/workflows/deploy.yml/dispatches
  VRCX_UPDATE_WEBHOOK_HEADERS: |
    Authorization: Bearer <token>
    Accept: application/vnd.github+json
  VRCX_UPDATE_WEBHOOK_BODY: '{"ref":"main","inputs":{"version":"{version}"}}'
```

| Service                                                                                              | URL                                                 | Also needed                                             |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------- |
| [Watchtower](https://watchtower.nickfedor.com/latest/http-api/endpoints/update/) (maintained fork)   | `http://watchtower:8080/v1/update?container=<name>` | `Authorization: Bearer <WATCHTOWER_HTTP_API_TOKEN>`     |
| [GitHub Actions](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event) | as above                                            | as above; the workflow must declare the `version` input |
| [Arcane](https://getarcane.app/docs/reference/api.html), under **System → Webhooks**                 | `https://<arcane>/api/webhooks/trigger/<token>`     | Target **Project**, action **Update**, not Redeploy     |
| [Home Assistant](https://www.home-assistant.io/triggers/webhook/)                                    | `http://homeassistant:8123/api/webhook/<id>`        |                                                         |
| [webhook](https://github.com/adnanh/webhook), which runs a script of yours                           | `http://<host>:9000/hooks/<id>`                     | what your hook's rules ask for                          |
| [Coolify](https://coolify.io/docs/api-reference/api/operations/deploy-by-tag-or-uuid)                | the deploy URL from its docs, with your `uuid`      | `Authorization: Bearer <token>`                         |

- Arcane accepts the request before it runs the update; if the version doesn't change, look in its event log. Its Redeploy starts the old image again when the new one can't be pulled.
- Watchtower needs the Docker socket, which is full control of the host. Keep its port on an internal network.

Cron can call the same URL, without the button:

```
0 5 * * * curl -fsS -X POST 'https://portainer.example/api/stacks/webhooks/<id>'
```

## Go back to an older version

A new version may migrate the database, and a migration can't be undone. An older server refuses to start on a migrated database and changes nothing. So:

1. In `compose.yaml`, set the older version's tag, and remove `VRCX_SELF_UPDATE` if it is there. With it, the container goes on running a newer version it has downloaded.
2. [Restore a backup](database.md#restore-a-backup) from before the update. What was recorded since is lost. Its last command, `docker compose up -d`, replaces the container with the older version; `docker compose start` would not.

If the newer version did not migrate the database, skip step 2 and run `docker compose up -d`.
