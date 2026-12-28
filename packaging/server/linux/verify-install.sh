#!/usr/bin/env bash
# CI's check of install-server.sh on a machine with systemd: installs, updates and removes the server, as root or, with
# --user, without.   verify-install.sh <server archive> [--user]
set -euo pipefail
archive="$(realpath "$1")"
installer="$(dirname "$(realpath "$0")")/install-server.sh"
if [ "${2:-}" = --user ]; then
    as_admin() { "$@"; }
    scope=(--user)
    service() { systemctl --user "$@"; }
    server="$HOME/.local/bin/vrcx-headless"
    data="$HOME/.local/share/vrcx-headless-server/data"
else
    as_admin() { sudo "$@"; }
    scope=()
    service() { systemctl "$@"; }
    server=/usr/local/bin/vrcx-headless
    data=/var/lib/vrcx-headless
fi
port=9123
fail() {
    echo "FAILED: $*" >&2
    as_admin "$server" logs --no-pager >&2 || true
    exit 1
}
answers() { curl -fsS -o /dev/null --max-time 5 "http://127.0.0.1:$port/"; }

wait_for_answer() {
    for _ in $(seq 60); do
        if answers 2>/dev/null; then return; fi
        sleep 1
    done
}

as_admin bash "$installer" "${scope[@]}" --yes --local --port=$port --archive="$archive"
answers || fail 'the server does not answer'
service is-enabled --quiet vrcx-headless || fail 'it does not start with the computer'
[ -z "$(ss -Hltn "sport = :$port" | grep -v '127\.0\.0\.1' || true)" ] || fail '--local listens on more than 127.0.0.1'
"$server" info | grep -F "$data/VRCX.sqlite3" || fail 'info names another database'

# Not `grep -q` below: it ends at the first match, and the log then fails to write the rest.
"$server" restart
wait_for_answer
answers || fail 'it does not come back after a restart'
"$server" logs --no-pager -n 1000 | grep 'Shutting down (' >/dev/null || fail 'the server was killed, not stopped'

# systemd starts it again when it ends by itself.
as_admin systemctl "${scope[@]}" kill --signal=KILL vrcx-headless
sleep 2
wait_for_answer
answers || fail 'it does not come back after it died'

# A file only its owner can read, in a folder the service can't open.
private="$(mktemp -d)"
as_admin cat "$data/VRCX.sqlite3" >"$private/mine.sqlite3"
"$server" import "$private/mine.sqlite3" || fail 'import does not work'
rm -rf "$private"
wait_for_answer
[ -n "$(as_admin find "$data/backups" -name '*before-import*')" ] || fail 'the import was not applied'
as_admin test ! -e "$data/import-copy.sqlite3" || fail 'the copy to import was left'
[ -z "$(as_admin find "$data" -user root ! -user "$(id -un)")" ] || fail 'root wrote in the data folder'

as_admin bash "$installer" "${scope[@]}" --yes --archive="$archive" | grep 'up to date' || fail 'running it again is no update'
answers || fail 'it does not answer after an update'

if [ "${#scope[@]}" = 0 ] && sudo "$server" serve; then fail 'the server ran as root'; fi

"$server" uninstall
! answers 2>/dev/null || fail 'it still runs after it was removed'
[ ! -e "$server" ] || fail 'the command is still there'
as_admin test -f "$data/VRCX.sqlite3" || fail 'removing the server deleted the data'
echo 'The Linux installer works.'
