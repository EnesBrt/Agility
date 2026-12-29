#!/usr/bin/env bash
# Exercise the actual release files in a clean Ubuntu userspace. The bind
# mount is read-only and the tester has a fresh home inside the container.
set -euo pipefail
if [[ ${GITHUB_ACTIONS:-} != true || ${AGILITY_RUNNER:-} != github-hosted || -z ${RUNNER_TEMP:-} ]]; then
  echo "Ubuntu checks require a disposable GitHub-hosted runner." >&2
  exit 1
fi
if [[ $# != 1 && $# != 2 ]]; then
  echo "Pass one Debian package and optionally an update." >&2
  exit 1
fi
stage="$(mktemp -d "$RUNNER_TEMP/ubuntu.XXXXXXXX")"
mkdir "$stage/scripts" "$stage/src-tauri"
cp "$RUNNER_TEMP/legacy-9.sqlite3" "$stage/"
cp scripts/check-install.mjs "$stage/scripts/"
cp src-tauri/tauri.conf.json "$stage/src-tauri/"
cp "$(command -v node)" "$stage/node"
cp "$1" "$stage/"
if [[ $# == 2 ]]; then
  mkdir "$stage/verified"
  cp "$2" "$stage/verified/"
fi
chmod -R a+rX "$stage"
docker run --rm -i --mount "type=bind,src=$stage,dst=/checks,readonly" \
  --workdir /checks -e GITHUB_ACTIONS -e AGILITY_RUNNER -e RUNNER_TEMP=/checks \
  ubuntu:26.10@sha256:29ac5e68db830ab61b7d77c1ffdb78c73f0631de88a5d77bf4399868f64f38dd bash -eu <<'CHECK'
cat /etc/os-release
test "$(dpkg --print-architecture)" = amd64
packages=(/checks/*.deb)
test "${#packages[@]}" = 1
tools=(dbus-x11 xvfb xauth fonts-dejavu-core)
if [[ -d verified ]]; then
  packages+=(/checks/verified/*.deb)
  test "${#packages[@]}" = 2
  [[ ${packages[1]} =~ ^/checks/verified/Agility_[0-9a-zA-Z.-]+_amd64\.deb$ ]]
  tools+=(sudo)
fi
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${packages[0]}" "${tools[@]}"
useradd --create-home tester
if [[ -d verified ]]; then
  # Only the pinned, read-only update can be installed by the disposable
  # account. The app itself always runs as an ordinary desktop user.
  printf 'tester ALL=(root) NOPASSWD: /usr/bin/apt-get install -y %s\n' "${packages[1]}" > /etc/sudoers.d/agility-update
  chmod 0440 /etc/sudoers.d/agility-update
fi
runuser -u tester -- dbus-run-session -- xvfb-run -a \
  /checks/node scripts/check-install.mjs /usr/bin/agility "${packages[@]}"
CHECK
