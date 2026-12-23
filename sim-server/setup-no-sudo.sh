#!/usr/bin/env bash
# Sets up the match server from your own account, with no sudo, or updates it.
# Safe to run again.
#
#   ~/ctrlz-app/sim-server/setup-no-sudo.sh
#
# It listens only on this computer (http://127.0.0.1:8787). Something else has
# to give it a public HTTPS address: see "Without sudo" in README.md.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
base="$HOME/.match-sim"
settings="$base/settings.env"
port="${PORT:-8787}"
say() { printf '\n== %s\n' "$1"; }
stop() { printf '\n%s\n' "$1" >&2; exit 1; }

[ "$(id -u)" != 0 ] || stop "Run this one as yourself. With sudo, use setup.sh."
mkdir -p "$base"
chmod 700 "$base"

say "Checking Node.js"
good() { "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' 2>/dev/null; }
node="$(command -v node || true)"
if [ -z "$node" ] || ! good "$node"; then node="$base/node/bin/node"; fi
if ! good "$node"; then
  case "$(uname -m)" in
    x86_64) kind=x64 ;;
    aarch64) kind=arm64 ;;
    *) stop "There's no ready-made Node.js for this computer ($(uname -m))." ;;
  esac
  site=https://nodejs.org/dist/latest-v22.x
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  curl -fsSL "$site/SHASUMS256.txt" -o "$work/sums"
  file="$(grep -o "node-v22[0-9.]*-linux-$kind.tar.gz" "$work/sums" | head -1)"
  [ -n "$file" ] || stop "Couldn't find Node.js 22 to download."
  echo "Downloading $file"
  curl -fsSL "$site/$file" -o "$work/$file"
  (cd "$work" && grep " $file\$" sums | sha256sum -c --quiet) || stop "The Node.js download is damaged. Run this again."
  rm -rf "$base/node"
  mkdir -p "$base/node"
  tar -xzf "$work/$file" -C "$base/node" --strip-components=1
fi
export PATH="$(dirname "$node"):$PATH"
echo "Node.js $("$node" -v)"

say "Installing the server"
(cd "$here" && npm ci --omit=dev --no-fund --no-audit)

if [ ! -f "$settings" ]; then
  say "Team database"
  echo "Both are in the repo: Settings > Secrets and variables > Actions > Variables."
  read -rp "SUPABASE_URL: " url
  read -rp "SUPABASE_PUBLISHABLE_KEY: " key
  [[ "$url" =~ ^https://[A-Za-z0-9.-]+/?$ ]] || stop "SUPABASE_URL should look like https://something.supabase.co."
  [[ "$key" =~ ^[A-Za-z0-9._-]+$ ]] || stop "SUPABASE_PUBLISHABLE_KEY doesn't look right."
  case "$key" in sb_secret_*) stop "That's a secret key. Use the publishable one." ;; esac
  printf 'SUPABASE_URL=%s\nSUPABASE_PUBLISHABLE_KEY=%s\nPORT=%s\n' "$url" "$key" "$port" >"$settings"
fi
port="$(sed -n 's/^PORT=//p' "$settings")"

# Keeps the server running: starts it again if it stops.
cat >"$base/run.sh" <<RUN
#!/usr/bin/env bash
exec 9>"$base/lock"
flock -n 9 || exit 0
echo \$\$ >"$base/pid"
set -a
. "$settings"
set +a
cd "$here"
trap 'kill \$child 2>/dev/null; exit 0' TERM INT
while true; do
  "$node" server.ts 9>&- &
  child=\$!
  wait \$child
  sleep 3 9>&-
done
RUN
chmod +x "$base/run.sh"

say "Starting it"
if [ -f "$base/pid" ]; then
  old="$(cat "$base/pid")"
  # Only stop our own copy, not whatever has that number now.
  if grep -qsF "$base/run.sh" "/proc/$old/cmdline"; then kill "$old" && sleep 2; fi
fi
nohup "$base/run.sh" >"$base/log.txt" 2>&1 </dev/null &
health=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 1
  if health="$(curl -fsS "http://127.0.0.1:$port/health" 2>/dev/null)"; then break; fi
done
[ -n "$health" ] || stop "It didn't start. See why with: tail $base/log.txt"
echo "Running: $health"

# Start again after the computer restarts, if this account may use cron.
if command -v crontab >/dev/null && { crontab -l 2>/dev/null | grep -vF "$base/run.sh"; echo "@reboot $base/run.sh >$base/log.txt 2>&1"; } | crontab - 2>/dev/null; then
  echo "It will also start by itself when the computer restarts."
else
  echo "This account can't use cron, so after a restart, run this script again."
fi

cat <<DONE

Done. It's at http://127.0.0.1:$port, on this computer only. Next, give it an
HTTPS address: see "Without sudo" in $here/README.md.

  Log:   tail $base/log.txt
  Stop:  kill \$(cat $base/pid)
DONE
