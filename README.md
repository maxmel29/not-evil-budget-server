# Not Evil Budget Server

A small budget app for your homelab. It shows what is left this month, and you add an expense from your phone in a few taps. No bank connection, no account with anyone, no tracking.

| Add an expense | Categories | Month | Year |
| --- | --- | --- | --- |
| ![Left this month](docs/screenshots/add.png) | ![Categories](docs/screenshots/categories.png) | ![Month view](docs/screenshots/month.png) | ![Year view](docs/screenshots/year.png) |

All numbers in the screenshots are invented.

## Features

- Monthly budgets with what is left in total, per day and per category
- Fixed costs, regular income and a savings goal
- Pots for rare costs such as car service or tyres
- Wish list that asks again after 48 hours, against impulse buys
- Budget book by week, month and year, with search and comparison
- Full backup as one JSON file, table export as CSV
- Import of CSV files from your bank, offline
- English, German, Spanish, French, Italian and Portuguese
- One user, several devices. Changes from another device show up within 30 seconds.

It needs only Python and SQLite. There are no third-party packages, and the app loads nothing from the internet.

## Install with Docker

Save this as `docker-compose.yml`, or paste it as a new stack into Dockge or Portainer:

```yaml
services:
  budget:
    image: ghcr.io/maxmel29/not-evil-budget-server:latest
    container_name: not-evil-budget
    restart: unless-stopped
    ports:
      - "8344:8344" # with HTTPS in front: "127.0.0.1:8344:8344"
    environment:
      PUID: 1000 # owner of the data folder, on TrueNAS 568
      PGID: 1000
      TZ: Etc/UTC
    volumes:
      - ./data:/data # on TrueNAS for example /mnt/tank/configs/not-evil-budget:/data
    read_only: true
    mem_limit: 256m
    pids_limit: 100
    cap_drop: [ALL]
    cap_add: [CHOWN, DAC_OVERRIDE, SETGID, SETUID] # only to prepare the data folder at start
    security_opt: ["no-new-privileges:true"]
```

Start it, then open `http://<server-ip>:8344`:

```sh
docker compose up -d
```

The image is built for 64-bit PCs and 64-bit ARM boards such as the Raspberry Pi 4 and 5. The app creates the data folder and sets its owner on its own.

- **Synology:** create a project in Container Manager and paste the file. Create the `data` folder first, and set `PUID` and `PGID` to the numbers that `id` shows for your user.
- **Proxmox:** run Docker in a virtual machine, as Proxmox recommends, and install the app there.

**Set your password right away.** Until then, anyone who can reach the app can set it. Do it in the browser, or on the server:

```sh
docker compose exec budget python server.py password
```

## Open it on your phone

Open the same address on your phone, for example `http://192.168.1.20:8344`. `hostname -I` on the server shows its address. This works for every device in your home network.

Plain HTTP is not encrypted, so others in the same network could read your password. Docker also opens the port past `ufw` rules. If you share your network, change the port line to `"127.0.0.1:8344:8344"` and put something with HTTPS in front:

**Tailscale** (only your own devices can reach it):

```sh
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8344
tailscale serve status
```

Then open `https://<your-server>.<your-tailnet>.ts.net:8443`. If you already use `tailscale serve`, check the status first and choose a free port.

**Reverse proxy** (Caddy, nginx, Traefik): forward to `127.0.0.1:8344` and send the header `X-Forwarded-Proto: https`, so the session cookie is marked as secure. Caddy and Traefik send it on their own.

To put the app on your home screen, open it in the phone's browser and choose "Add to Home Screen".

Do not expose the app to the public internet. It is made for a home network or VPN.

## Settings

Set these under `environment`. All are optional.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PUID`, `PGID` | `1000` | Owner of the data folder. The app runs as this user |
| `TZ` | `UTC` | Time zone for backup dates |
| `BUDGET_LOG_LEVEL` | `INFO` | `DEBUG` also logs every request |

For another port, change the first number in `ports`.

Budgets, categories, currency, language and the month your budgets start in are set in the app.

## Backup and restore

- The server writes a backup to `data/backups` after changes, at most once an hour. It keeps the last 30 backup days and the last backup of every month.
- Include `data/backups` in your normal server backup. Files in the same folder do not help if the disk fails.
- Back up right now: `docker compose exec budget python server.py backup`
- Restore: in the app, go to Settings, "Back up data", "Restore backup". It only adds what is missing.

## Bring in transactions from your bank

Export a CSV file from your bank, turn it into a file for "Restore backup" with `bank_csv.py`, and load it in the app. It works offline and only adds entries. [Step by step](docs/bank-import.md)

## Update

```sh
docker compose pull
docker compose up -d
```

Your data stays in `data`.

To stay on one version, replace `latest` with a version number such as `1.0.0`.

## Build it yourself

```sh
git clone https://github.com/maxmel29/not-evil-budget-server.git
cd not-evil-budget-server
docker build -t ghcr.io/maxmel29/not-evil-budget-server:latest .
docker compose up -d
```

## Run without Docker

```sh
BUDGET_HOST=127.0.0.1 python3 server.py
```

This needs Python 3.10 or newer. Data goes into `./data`. Without `BUDGET_HOST` the app listens on all network interfaces.

## Good to know

- Entries can go back to last month, or to the month your budgets start in if that is earlier.
- If two devices change the same setting at the same moment, the later change wins. Different settings do not affect each other.

## Security

- The password is stored as a salted scrypt hash. Sessions last 180 days.
- Five wrong passwords lock the sign-in for one minute, for everyone. Each one is logged with its address.
- Behind a reverse proxy, set the HSTS header there.
- The data is not encrypted on disk. Anyone with access to the server's files can read it.
- Do not store account numbers or passwords in the app.

## Development

| Path | Content |
| --- | --- |
| `server.py` | Web server, storage, sign-in, backups |
| `bank_csv.py` | Turns a bank's CSV file into a backup file |
| `app/js/budget.js` | All calculations |
| `app/js/store.js` | Loads and saves the data |
| `app/js/` | One file per page or dialog, no build step |
| `app/lang/` | Translations |
| `tests/` | Tests with invented data |

Texts in the code are English and act as keys. `app/lang/*.json` holds the translations. To add a language, copy one of these files, translate the values, then add it to the language menu in `index.html` and to `LOCALES` in `app/js/i18n.js`.

```sh
python3 -m unittest discover tests
node tests/i18n.cjs
npm install --no-save playwright && npx playwright install chromium
node tests/e2e.cjs
node tests/flows.cjs
```

## License

[AGPL-3.0](LICENSE). You may use, change and share the app for free. If you share a changed version or run one for others, its source code must be open under the same license.
