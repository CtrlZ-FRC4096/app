#!/usr/bin/env bash
# Sets up the match server on Ubuntu or Debian, or updates it. Safe to run again.
#
#   sudo ./setup.sh sim.example.edu
#
# With an address, it also sets up Caddy, which gives the server HTTPS.
# Leave the address out if something else handles HTTPS, like a tunnel or the
# university's own proxy: send that to http://127.0.0.1:8787.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
address="${1:-}"
settings=/etc/match-sim.env
say() { printf '\n== %s\n' "$1"; }
stop() { printf '\n%s\n' "$1" >&2; exit 1; }

[ "$(id -u)" = 0 ] || stop "Run it with sudo."
[ -z "$address" ] || [[ "$address" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]+$ ]] || stop "Give just the name, like sim.example.edu, with no https://."
command -v systemctl >/dev/null || stop "This needs a Linux with systemd."

say "Checking Node.js"
node="$(command -v node || true)"
[ -n "$node" ] || stop "Install Node.js 22.18 or newer first: see README.md."
"$node" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' ||
  stop "Node.js here is $("$node" -v). It needs 22.18 or newer: see README.md."
case "$(readlink -f "$node")" in
  /home/* | /root/*) stop "Node.js is installed for one person only ($node). Install it for the whole computer: see README.md." ;;
esac
case "$here" in
  /home/* | /root/*) stop "Put the code in /opt/ctrlz-app instead of a home folder, which the server can't read." ;;
esac
echo "Node.js $("$node" -v)"

say "Installing the server"
id matchsim >/dev/null 2>&1 || useradd --system --shell /usr/sbin/nologin matchsim
(cd "$here" && npm ci --omit=dev --no-fund --no-audit)

if [ ! -f "$settings" ]; then
  say "Team database"
  echo "Both are in the repo: Settings > Secrets and variables > Actions > Variables."
  read -rp "SUPABASE_URL: " url
  read -rp "SUPABASE_PUBLISHABLE_KEY: " key
  [[ "$url" =~ ^https:// ]] || stop "SUPABASE_URL should start with https://."
  [ -n "$key" ] || stop "SUPABASE_PUBLISHABLE_KEY is empty."
  case "$key" in sb_secret_*) stop "That's a secret key. Use the publishable one." ;; esac
  printf 'SUPABASE_URL=%s\nSUPABASE_PUBLISHABLE_KEY=%s\nPORT=8787\n' "$url" "$key" >"$settings"
fi

say "Starting it"
sed -e "s#^WorkingDirectory=.*#WorkingDirectory=$here#" -e "s#^ExecStart=.*#ExecStart=$node server.ts#" "$here/match-sim.service" >/etc/systemd/system/match-sim.service
systemctl daemon-reload
systemctl enable match-sim
systemctl restart match-sim
for _ in 1 2 3 4 5 6 7 8 9 10; do
  sleep 1
  if health="$(curl -fsS http://127.0.0.1:8787/health 2>/dev/null)"; then break; fi
done
[ -n "${health:-}" ] || stop "It didn't start. See why with: journalctl -u match-sim -n 30"
echo "Running: $health"

if [ -n "$address" ]; then
  say "HTTPS for $address"
  command -v caddy >/dev/null || { apt-get update -q && apt-get install -y -q caddy; }
  if ! grep -qsF "$address" /etc/caddy/Caddyfile; then
    # Keep whatever Caddy already serves.
    [ ! -f /etc/caddy/Caddyfile ] || cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-match-sim"
    printf '\n%s {\n\treverse_proxy 127.0.0.1:8787\n}\n' "$address" >>/etc/caddy/Caddyfile
  fi
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || stop "Caddy doesn't like /etc/caddy/Caddyfile. The old one is saved next to it."
  systemctl reload-or-restart caddy
  cat <<DONE

Done. Check https://$address/health from another computer (the first time can
take a minute). Then, in the repo's Settings > Secrets and variables > Actions >
Variables, add:

    MATCH_SIM_URL = wss://$address

and run the Deploy workflow (Actions > Deploy > Run workflow).
DONE
else
  echo "Done. Now give http://127.0.0.1:8787 an HTTPS address: see README.md."
fi
