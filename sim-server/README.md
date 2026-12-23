# Match server

Runs live matches for the [Match simulator](../src/modules/match-sim/). Playing
alone doesn't need it.

It's one small Node.js program. It keeps nothing on disk and has no secret
keys: it checks that a player is on the team by asking the team database with
that player's own sign-in.

## Try it on your computer

```
cd sim-server
npm install
ALLOW_ANYONE=1 npm start
```

In another terminal, from the main folder:

```
VITE_MATCH_SIM_URL=ws://localhost:8787 npm run dev
```

Open the app in two windows, start an online match in one, and join it from
the other with the code.

## Put it on a Linux server

For Ubuntu or Debian, with an account that can use `sudo`. If yours can't, see
[Without sudo](#without-sudo).

**On a university or company network, ask its IT team first**: whether you may
run a public service there, whether people outside may reach it on ports 80 and
443, and for a name for it, like `sim.example.edu`. Browsers won't let a secure
page (the team app) talk to a server without HTTPS, and HTTPS needs a name.

1. Merge the match simulator into the app first, so the server can get the code.
2. Install Node.js 22, git and curl:
   ```
   sudo apt-get update && sudo apt-get install -y git curl
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   ```
3. Get the code:
   ```
   sudo git clone https://github.com/CtrlZ-FRC4096/app.git /opt/ctrlz-app
   ```
4. Run the setup, with your server's name. It asks for two public values from
   the repo (Settings > Secrets and variables > Actions > Variables), starts the
   server, starts it again after a restart, and sets up HTTPS with Caddy:
   ```
   sudo /opt/ctrlz-app/sim-server/setup.sh sim.example.edu
   ```
5. From another computer, open `https://sim.example.edu/health`. It should say
   `"ok":true`.
6. In the same Variables page, add `MATCH_SIM_URL` with `wss://sim.example.edu`
   (`wss`, not `https`), and run the Deploy workflow. The Play page then shows
   **Start an online match**.

To update it, whenever the simulator changes, so the server and the site agree:

```
cd /opt/ctrlz-app && sudo git pull && sudo sim-server/setup.sh
```

If IT already runs a web server or proxy there, leave the name out of step 4 and
have it send your name to `http://127.0.0.1:8787`, with WebSockets on.

## Without sudo

The server itself runs fine from an ordinary account. Only the public HTTPS
address needs more, because ordinary accounts can't use ports 80 and 443.

**Ask whoever runs the computer first.** Opening it to the internet through a
tunnel goes around the network's firewall, and many places don't allow that
without permission.

1. Get the code and run the setup. It downloads Node.js if it has to, and keeps
   everything in your home folder:
   ```
   git clone https://github.com/CtrlZ-FRC4096/app.git ~/ctrlz-app
   ~/ctrlz-app/sim-server/setup-no-sudo.sh
   ```
2. Give it an address, one of these ways:
   - **The admin does it.** Ask them to send a name with HTTPS to
     `http://127.0.0.1:8787`, with WebSockets on. Nothing else to install.
   - **Tailscale Funnel.** Free, keeps the same address, and runs without sudo.
     Download the static files for Linux from https://pkgs.tailscale.com/stable/
     and unpack them to `~/tailscale`, then:
     ```
     cd ~/tailscale
     nohup ./tailscaled --tun=userspace-networking --state=$PWD/state --socket=$PWD/sock >log.txt 2>&1 &
     ./tailscale --socket=$PWD/sock up --hostname=match-sim
     ./tailscale --socket=$PWD/sock funnel --bg 8787
     ```
     The last two print a link to approve in your browser, and then your
     address, like `https://match-sim.something.ts.net`.
3. From another computer, check that `/health` at that address says `"ok":true`.
   Then add `MATCH_SIM_URL` (`wss://` and the same name) and run Deploy, as in
   step 6 above.

After the computer restarts, the match server starts again by itself if your
account may use cron. The `tailscaled` line has to be run again.

To update: `cd ~/ctrlz-app && git pull && sim-server/setup-no-sudo.sh`.

## When something's wrong

| What you see | Try |
|:--|:--|
| `/health` doesn't open from outside | IT has to allow ports 80 and 443 in. On the server, `sudo ufw status` shows its own firewall |
| `/health` works on the server but not with `https://` | `journalctl -u caddy -n 30`. The name has to point at this server before Caddy can get a certificate |
| The server isn't running | `journalctl -u match-sim -n 30`, or without sudo, `tail ~/.match-sim/log.txt` |
| "Couldn't reach the match server" in the app | `MATCH_SIM_URL` starts with `wss://`, and Deploy has run since you added it |
| "couldn't check that you're on the team" | The two values in `/etc/match-sim.env`, then `sudo systemctl restart match-sim` |

## Settings

| Setting | What it does |
|:--|:--|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | The team database, for checking who's on the team |
| `PORT`, `HOST` | Where it listens. The default, `127.0.0.1:8787`, is only reachable through Caddy |
| `ALLOWED_ORIGINS` | The sites that may connect, with commas between |
| `MAX_ROOMS` | The most matches at once (8) |
| `ALLOW_ANYONE=1` | No sign-in. Only for your own computer |
