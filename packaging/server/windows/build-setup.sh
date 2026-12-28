#!/usr/bin/env bash
# Builds the server's Windows Setup from a server archive. Runs on Linux; needs makensis (apt: nsis), unzip and curl.
#   build-setup.sh <VRCX-Headless-Server_<version>.tar.gz> <version> <x64|arm64> <output folder>
#
# The name must never end in `win-<arch>.exe`: installed desktop apps take the first asset that does for their own
# update (overlay/src/shared/utils/forkUpdateAsset.js, overlay/src-electron/forkUpdater.js).
set -euo pipefail

archive="$(realpath "$1")" version="$2" arch="$3" out="$(mkdir -p "$4" && realpath "$4")"
here="$(cd "$(dirname "$0")" && pwd)"
repo_root="$(cd "$here/../../.." && pwd)"
node_dist='https://nodejs.org/dist/latest-v24.x'
winsw='https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW.NET461.exe'
winsw_sha256=b5066b7bbdfba1293e5d15cda3caaea88fbeab35bd5b38c41c913d492aadfc4f

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

curl -fsSL --retry 3 -o SHASUMS256.txt "$node_dist/SHASUMS256.txt"
node="$(grep -oE "node-v[0-9.]+-win-$arch\.zip$" SHASUMS256.txt | head -n 1)"
curl -fsSL --retry 3 -o "$node" "$node_dist/$node"
grep " $node\$" SHASUMS256.txt | sha256sum --check
unzip -q "$node" "${node%.zip}/node.exe" "${node%.zip}/LICENSE"

# AnyCPU, so it also runs on ARM. Needs the .NET Framework that Windows 10 and 11 come with.
curl -fsSL --retry 3 -o winsw.exe "$winsw"
echo "$winsw_sha256  winsw.exe" | sha256sum --check
curl -fsSL --retry 3 -o winsw-license.txt https://raw.githubusercontent.com/winsw/winsw/v2.12.0/LICENSE.txt

mkdir app
tar -xzf "$archive" -C app

# 20261114.33.0 as 2026.1114.33.0: Windows allows no part above 65535.
file_version="${version:0:4}.$((10#${version:4:4})).${version#*.}"
# The repository comes from install-server.sh, which scripts/set-update-repo.mts changes.
update_repo="$(sed -n "s/^REPO='\(.*\)'$/\1/p" "$here/../linux/install-server.sh")"

makensis -V2 \
    "-DVERSION=$version" "-DFILE_VERSION=$file_version" "-DREPO=$update_repo" \
    "-DOUT_FILE=$out/VRCX-Headless-Server-Setup_${version}_${arch}.exe" \
    "-DNODE_DIR=$work/${node%.zip}" "-DWINSW=$work/winsw.exe" "-DWINSW_LICENSE=$work/winsw-license.txt" \
    "-DAPP_DIR=$work/app" "-DLICENSE_FILE=$repo_root/LICENSE" "-DICON=$repo_root/vrcx-patched/images/VRCX.ico" \
    "$here/server-setup.nsi"
ls -la "$out"
