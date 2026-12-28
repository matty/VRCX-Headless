#!/usr/bin/env bash
# Installs the VRCX-Headless server on Linux as a systemd service, without Docker. Also on a Raspberry Pi.
# Guide: docs/guide/install-linux.md. A release asset (.github/workflows/desktop-release.yaml), run as
#   curl -fsSL https://github.com/matty/VRCX-Headless/releases/latest/download/install-server.sh | sudo bash
#
# It puts Node and the release's server archive in one folder, a `vrcx-headless` command on the PATH, and a service that
# runs server/src/bootstrap/main.ts, so the app can update the server. Running it again updates both; the data and the
# settings file are left alone.
set -euo pipefail

# The repository that published this script (scripts/set-update-repo.mts).
REPO='WentTheFox/VRCX-Headless'
NODE_DIST="${VRCX_NODE_DIST:-https://nodejs.org/dist/latest-v24.x}"

usage() {
    cat <<'EOF'
Usage: install-server.sh [options]

  --user            Install for this user only, without root
  --local           Only this computer can connect
  --network         Other devices can connect too (the default, but not with --user)
  --port=N          Port to listen on (9000)
  --version=V       Install this release instead of the newest
  --archive=FILE    Install this server archive instead of downloading one
  --yes             Ask nothing
  --help            Show this
EOF
}

say() { printf '%s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }
die() {
    printf 'Error: %s\n' "$*" >&2
    exit 1
}

# Sets `answer`, from the terminal, because with `curl | bash` the script itself is on stdin. Not for `$(ask …)`: sudo
# stops its command at the first read to hand over the terminal, and may leave a subshell stopped for good.
ask() {
    answer=''
    printf '%s ' "$1" >/dev/tty
    IFS= read -r answer </dev/tty || true
}
can_ask() { [ "$assume_yes" = no ] && (: </dev/tty) 2>/dev/null; }

# In a function, so that a download cut off half-way runs nothing.
main() {
    local scope=system access='' port='' version='' archive=''
    assume_yes=no
    while [ $# -gt 0 ]; do
        case "$1" in
            --user) scope=user ;;
            --local) access=local ;;
            --network) access=network ;;
            --port=*) port="${1#*=}" ;;
            --version=*) version="${1#*=}" ;;
            --archive=*) archive="${1#*=}" ;;
            --yes) assume_yes=yes ;;
            --help)
                usage
                return 0
                ;;
            *)
                usage >&2
                die "Unknown option: $1"
                ;;
        esac
        shift
    done
    [ -z "$port" ] || [[ "$port" =~ ^[1-9][0-9]{0,4}$ && "$port" -le 65535 ]] || die "Not a port: $port"
    version="${version#v}"
    [ -z "$version" ] || [[ "$version" =~ ^[0-9]{8}\.[0-9]+\.[0-9]+$ ]] || die "Not a version: $version"
    [ -z "$archive" ] || [ -r "$archive" ] || die "Can't read $archive"

    check_system
    choose_places

    workdir="$(mktemp -d)"
    trap 'rm -rf "$workdir"' EXIT
    local staging="$root.new"
    rm -rf "$staging"
    mkdir -p "$staging/bin" "$staging/app"

    fetch_node "$staging"
    [ -n "$archive" ] || fetch_archive "$staging" "$version"
    tar -xzf "${archive:-$workdir/server.tar.gz}" -C "$staging/app" --no-same-owner
    [ -f "$staging/app/server/src/bootstrap/main.ts" ] || die 'That is not a VRCX-Headless server archive.'
    chmod -R u=rwX,go=rX "$staging"

    if [ -f "$config" ]; then
        say "Keeping your settings in $config"
        [ -z "$access$port" ] || say 'The port and who may connect were not changed: edit that file for that.'
    else
        write_config
    fi
    write_launcher "$staging/bin/vrcx-headless"
    if [ "$scope" = system ]; then
        prepare_user
    else
        mkdir -p "$data"
        chmod 700 "$data"
    fi

    step 'Installing the service'
    write_unit
    local had_service=no
    if ctl is-active --quiet "$SERVICE"; then
        had_service=yes
        ctl stop "$SERVICE"
    fi
    rm -rf "$root.old"
    [ ! -d "$root" ] || mv "$root" "$root.old"
    mv "$staging" "$root"
    rm -rf "$root.old"
    # SELinux lets a service run only what is labelled as a program; moving a folder keeps its old labels.
    if [ "$scope" = system ] && command -v restorecon >/dev/null; then
        restorecon -R "$root" || true
    fi
    mkdir -p "$(dirname "$command_link")"
    ln -sfn "$root/bin/vrcx-headless" "$command_link"

    local first=no
    if [ ! -f "$data/VRCX.sqlite3" ]; then
        first=yes
        "$root/bin/vrcx-headless" migrate >/dev/null || die 'The database could not be created.'
    fi
    if [ "$first" = yes ] && can_ask; then
        say ''
        say 'Moving your data from the VRCX desktop app? Then answer no: it brings the sign-in with it.'
        ask 'Sign in to VRChat now? [Y/n]'
        case "$answer" in
            [nN]*) ;;
            *) "$root/bin/vrcx-headless" login </dev/tty || say 'Not signed in. Try again later with: vrcx-headless login' ;;
        esac
    fi

    ctl daemon-reload
    ctl enable --quiet "$SERVICE"
    ctl restart "$SERVICE"
    if [ "$scope" = user ]; then
        # Without it the service would run only while this user is logged in.
        loginctl enable-linger 2>/dev/null ||
            say 'The server stops when you log out. To keep it running: sudo loginctl enable-linger '"$(id -un)"
    fi
    wait_for_server
    finish "$first" "$had_service"
}

check_system() {
    local tool
    [ "$(uname -s)" = Linux ] || die 'This installs on Linux only.'
    for tool in curl tar sha256sum mktemp; do
        command -v "$tool" >/dev/null || die "Install $tool first."
    done
    case "$(uname -m)" in
        x86_64 | amd64) node_arch=x64 ;;
        aarch64 | arm64) node_arch=arm64 ;;
        *) die "This needs a 64-bit Intel, AMD or ARM system, and this one is $(uname -m)." ;;
    esac
    # Raspberry Pi OS (32-bit) runs a 64-bit kernel, so `uname` alone does not tell.
    if [ "$(getconf LONG_BIT 2>/dev/null || echo 64)" != 64 ]; then
        die 'This is a 32-bit system on a 64-bit processor. Install the 64-bit version of Raspberry Pi OS.'
    fi
    if ! getconf GNU_LIBC_VERSION >/dev/null 2>&1; then
        die 'This system has no glibc (Alpine, for example). Use Docker instead: docs/getting-started.md'
    fi
    [ -d /run/systemd/system ] || die 'This needs systemd. Use Docker instead: docs/getting-started.md'
}

choose_places() {
    if [ "$scope" = system ]; then
        [ "$(id -u)" = 0 ] || die 'Run this with sudo, or add --user to install without root.'
        root=/opt/vrcx-headless
        data=/var/lib/vrcx-headless
        config=/etc/vrcx-headless/server.env
        unit=/etc/systemd/system/vrcx-headless.service
        command_link=/usr/local/bin/vrcx-headless
        ctl() { systemctl "$@"; }
    else
        [ "$(id -u)" != 0 ] || die '--user is for a normal user: run it without sudo.'
        root="$HOME/.local/share/vrcx-headless-server/program"
        data="$HOME/.local/share/vrcx-headless-server/data"
        config="$HOME/.config/vrcx-headless-server/server.env"
        unit="$HOME/.config/systemd/user/vrcx-headless.service"
        command_link="$HOME/.local/bin/vrcx-headless"
        export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
        ctl() { systemctl --user "$@"; }
        ctl show-environment >/dev/null 2>&1 || die 'systemd does not run services for this user. Install with sudo instead.'
        access="${access:-local}"
    fi
    SERVICE=vrcx-headless.service
}

# Only `node` itself is kept, not npm.
fetch_node() {
    local staging="$1" sums="$workdir/SHASUMS256.txt" name current=''
    step 'Getting Node'
    curl -fsSL --retry 3 -o "$sums" "$NODE_DIST/SHASUMS256.txt"
    name="$(grep -oE "node-v[0-9.]+-linux-$node_arch\.tar\.gz$" "$sums" | head -n 1)" || die 'Node has no build for this system.'
    [ ! -x "$root/bin/node" ] || current="$("$root/bin/node" --version 2>/dev/null || true)"
    if [ -n "$current" ] && [ "$name" = "node-$current-linux-$node_arch.tar.gz" ]; then
        say "Node $current is the newest"
        cp "$root/bin/node" "$staging/bin/node"
        return
    fi
    curl -fL --retry 3 --progress-bar -o "$workdir/$name" "$NODE_DIST/$name"
    (cd "$workdir" && grep " $name\$" "$sums" | sha256sum --check --quiet) || die 'The download of Node is damaged. Try again.'
    tar -xzf "$workdir/$name" -C "$staging/bin" --no-same-owner --strip-components=2 "${name%.tar.gz}/bin/node"
    "$staging/bin/node" --version >/dev/null || die 'Node does not run on this system. Use Docker instead: docs/getting-started.md'
}

# With the Node just fetched, so that the release's JSON is parsed and not guessed at.
fetch_archive() {
    step 'Getting the server'
    REPO="$REPO" VERSION="$2" TARGET="$workdir/server.tar.gz" NODE_USE_ENV_PROXY=1 \
        "$1/bin/node" --disable-warning=ExperimentalWarning --input-type=module - <<'EOF' || die 'The server could not be downloaded.'
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const { REPO, VERSION, TARGET, GITHUB_TOKEN } = process.env;
async function get(url, accept) {
    const response = await fetch(url, {
        headers: {
            Accept: accept,
            'User-Agent': 'vrcx-headless-server-installer',
            ...(GITHUB_TOKEN && url.startsWith('https://api.github.com/') && { Authorization: `Bearer ${GITHUB_TOKEN}` })
        }
    });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response;
}
try {
    const which = VERSION ? `tags/v${VERSION}` : 'latest';
    const release = await (
        await get(`https://api.github.com/repos/${REPO}/releases/${which}`, 'application/vnd.github+json')
    ).json();
    const name = `VRCX-Headless-Server_${release.tag_name.replace(/^v/, '')}.tar.gz`;
    const asset = release.assets.find((candidate) => candidate.name === name);
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest ?? '')?.[1].toLowerCase();
    if (!sha256) throw new Error(`Release ${release.tag_name} has no ${name} with a checksum`);
    console.log(`Version ${release.tag_name.replace(/^v/, '')}`);
    const bytes = Buffer.from(await (await get(asset.browser_download_url, 'application/octet-stream')).arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('The download is damaged');
    writeFileSync(TARGET, bytes);
    process.exit(0);
} catch (err) {
    console.error(err.cause?.message ?? err.message);
    process.exit(1);
}
EOF
}

write_config() {
    if [ -z "$access" ] && can_ask; then
        say ''
        say 'Who may connect to this server?'
        say '  1) This computer and other devices on your network'
        say '  2) Only this computer'
        ask 'Choose [1]:'
        [ "$answer" != 2 ] || access=local
    fi
    local host=0.0.0.0
    [ "$access" != local ] || host=127.0.0.1
    mkdir -p "$(dirname "$config")"
    # It may come to hold a password or a token.
    (
        umask 077
        cat >"$config" <<EOF
# Settings of the VRCX-Headless server, one NAME=value per line.
# All of them: https://github.com/$REPO/blob/main/docs/guide/configuration.md
# Apply a change with: vrcx-headless restart

# 127.0.0.1: only this computer can connect. 0.0.0.0: other devices too.
VRCX_SERVER_HOST=$host
VRCX_SERVER_PORT=${port:-9000}
EOF
    )
}

# A user of its own: the database holds the VRChat session, and the server can replace its own code there.
prepare_user() {
    if ! id vrcx-headless >/dev/null 2>&1; then
        useradd --system --user-group --home-dir "$data" --no-create-home --shell /usr/sbin/nologin vrcx-headless
    fi
    install -d -o vrcx-headless -g vrcx-headless -m 700 "$data"
    chown root:vrcx-headless "$config"
    chmod 640 "$config"
}

write_unit() {
    mkdir -p "$(dirname "$unit")"
    {
        cat <<EOF
# Written by install-server.sh. Changes of your own go in a drop-in: systemctl edit (with --user if it is a user's)
[Unit]
Description=VRCX-Headless server
Wants=network-online.target
After=network-online.target

[Service]
ExecStart="$root/bin/vrcx-headless" serve
# The launcher stops the server itself, which writes what is queued first.
KillMode=mixed
TimeoutStopSec=45
Restart=always
RestartSec=10
EOF
        if [ "$scope" = system ]; then
            cat <<EOF
User=vrcx-headless
Group=vrcx-headless
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ReadWritePaths=$data

[Install]
WantedBy=multi-user.target
EOF
        else
            printf '\n[Install]\nWantedBy=default.target\n'
        fi
    } >"$unit"
}

# The command people type, and what the service starts.
write_launcher() {
    {
        printf '#!/usr/bin/env bash\n'
        printf '# The VRCX-Headless server and its commands. Written by install-server.sh.\n'
        printf 'scope=%q\nroot=%q\ndata=%q\nconfig=%q\nunit=%q\ncommand_link=%q\nrepo=%q\n' \
            "$scope" "$root" "$data" "$config" "$unit" "$command_link" "$REPO"
        cat <<'EOF'
set -euo pipefail
service=vrcx-headless.service

if [ "$scope" = system ]; then
    ctl() { systemctl "$@"; }
    journal() { journalctl -u "$service" "$@"; }
    # The database belongs to the service's user, so every command runs as it.
    if [ "$(id -u)" != 0 ] && [ "$(id -un)" != vrcx-headless ]; then
        exec sudo -- "$0" "$@"
    fi
else
    export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
    ctl() { systemctl --user "$@"; }
    journal() { journalctl --user -u "$service" "$@"; }
fi

server=(
    env VRCX_DATA_DIR="$data" NODE_ENV=production NODE_USE_ENV_PROXY=1
    "$root/bin/node" --env-file-if-exists="$config" --max-semi-space-size=1 --max-old-space-size=64
    --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=ExperimentalWarning
    "$root/app/server/src/bootstrap/main.ts"
)

# Never as root: an update from the app puts the server's code in the data folder, which the service can change.
as_service() {
    if [ "$scope" = system ] && [ "$(id -u)" = 0 ]; then
        (cd / && runuser -u vrcx-headless -- "$@")
    else
        "$@"
    fi
}
run() { as_service "${server[@]}" "$@"; }

# A running server reads the sign-in, the code's secret and an import only when it starts.
restart_if_running() {
    if ctl is-active --quiet "$service"; then
        echo 'Restarting the server.'
        ctl restart "$service"
    fi
}

case "${1:-help}" in
    serve)
        [ "$(id -u)" != 0 ] || {
            echo 'The service runs the server. Start it with: vrcx-headless start' >&2
            exit 2
        }
        exec "${server[@]}" "$@"
        ;;
    start | stop | restart) ctl "$1" "$service" ;;
    status) ctl status --no-pager "$service" ;;
    logs)
        shift
        journal -n 100 "$@"
        ;;
    login | logout | setup-totp)
        run "$@"
        restart_if_running
        ;;
    import)
        [ $# = 2 ] && [ -r "$2" ] || {
            echo 'Usage: vrcx-headless import <file>' >&2
            exit 2
        }
        # The service's user can't read a home folder, so it gets a copy. It writes the copy itself: root must not write
        # in a folder of that user, who could put a link to another file there.
        copy="$data/import-copy.sqlite3"
        trap 'as_service rm -f "$copy"' EXIT
        as_service rm -f "$copy"
        as_service sh -c 'umask 077; cat >"$1"' sh "$copy" <"$2"
        run import "$copy"
        restart_if_running
        ;;
    update)
        shift
        options=(--yes "$@")
        [ "$scope" = system ] || options+=(--user)
        script="$(mktemp)"
        trap 'rm -f "$script"' EXIT
        curl -fsSL -o "$script" "https://github.com/$repo/releases/latest/download/install-server.sh"
        bash "$script" "${options[@]}"
        exit
        ;;
    uninstall)
        ctl disable --now "$service" || true
        rm -f "$unit" "$command_link"
        ctl daemon-reload
        rm -rf "$root"
        echo "The server is uninstalled. Your data is still in $data, and the settings in $config."
        exit
        ;;
    help | --help)
        cat <<'HELP'
Service:   vrcx-headless start | stop | restart | status | logs [-f]
VRChat:    vrcx-headless login | whoami | logout
Database:  vrcx-headless info | import <file>
This app:  vrcx-headless setup-totp | update | uninstall

Every other command of the server works too:
HELP
        run --help
        ;;
    *) run "$@" ;;
esac
EOF
    } >"$1"
    chmod 755 "$1"
}

setting() { sed -n "s/^$1=//p" "$config" | tail -n 1 | tr -d "\"' "; }

wait_for_server() {
    step 'Starting the server'
    local tries
    port="$(setting VRCX_SERVER_PORT)"
    port="${port:-9000}"
    scheme=http
    [ -z "$(setting VRCX_SERVER_TLS_CERT)" ] || scheme=https
    for ((tries = 0; tries < 90; tries++)); do
        if ctl is-active --quiet "$SERVICE" && curl -ks -o /dev/null --max-time 2 --noproxy '*' "$scheme://127.0.0.1:$port/"; then
            return
        fi
        sleep 1
    done
    "$root/bin/vrcx-headless" logs --no-pager >&2 || true
    die "The server did not answer on port $port. If another program uses it, change VRCX_SERVER_PORT in $config, then run: vrcx-headless restart"
}

finish() {
    local address=localhost host
    host="$(setting VRCX_SERVER_HOST)"
    if [ "${host:-0.0.0.0}" = 0.0.0.0 ]; then
        address="$(hostname -I 2>/dev/null | awk '{ print $1 }')"
        address="${address:-localhost}"
    fi
    # Read by the desktop app after it ran this (overlay/src-electron/localServer.js).
    printf '%s\n' "$scheme://127.0.0.1:$port" >"$root/url"
    say ''
    if [ "$1" = no ] || [ "$2" = yes ]; then
        say "The server is up to date and running: $scheme://$address:$port"
        return
    fi
    say 'The server is running, and starts with this computer.'
    say ''
    say "  Now open $scheme://$address:$port and scan the QR code with a 2FA app."
    say '  Do it soon: whoever opens it first sets up the sign-in.'
    say ''
    say '  Commands:  vrcx-headless help'
    say "  Settings:  $config"
    [[ ":$PATH:" == *":$(dirname "$command_link"):"* ]] || say "  The command is $command_link, which is not on your PATH."
}

main "$@"
