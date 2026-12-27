# Not Evil Budget Server

A small budget app for your homelab, or just for your phone. It shows what is left this month, and you add an expense in a few taps. No bank connection, no account with anyone, no tracking.

There are two ways to use it:

- **[With a server](#install-with-docker):** runs in Docker at home, works on all your devices, backs up on its own.
- **[On your phone only](#on-your-phone-only):** no server, works offline, the data stays on the phone.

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
- With a server: one user, several devices. Changes from another device show up within 30 seconds.

The server needs only Python and SQLite. There are no third-party packages, and the app loads nothing from the internet.

## Install with Docker

Save this as `docker-compose.yml`, or paste it as a new stack into your container manager:

```yaml
services:
  budget:
    image: ghcr.io/maxmel29/not-evil-budget-server:latest
    container_name: not-evil-budget
    restart: unless-stopped
    ports:
      - "8344:8344" # with HTTPS in front: "127.0.0.1:8344:8344"
    environment:
      PUID: 1000 # owner of the data folder, shown by the command id
      PGID: 1000
      TZ: Etc/UTC
    volumes:
      - ./data:/data # or a full path such as /srv/budget:/data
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

The image is built for 64-bit PCs and 64-bit ARM boards. The app creates the data folder and sets its owner on its own.

- **NAS:** create the `data` folder first, and set `PUID` and `PGID` to the numbers that `id` shows for your user.
- **Virtualization host:** run Docker in a virtual machine and install the app there.

**Set your password right away.** Until then, anyone who can reach the app can set it. Do it in the browser, or on the server:

```sh
docker compose exec budget python server.py password
```

## Open it on your phone

Open the same address on your phone, for example `http://192.168.1.20:8344`. `hostname -I` on the server shows its address. This works for every device in your home network.

Plain HTTP is not encrypted, so others in the same network could read your password. Docker can also open the port past the firewall rules of the server. If you share your network, change the port line to `"127.0.0.1:8344:8344"` and put something with HTTPS in front:

- **VPN:** many VPN tools can put HTTPS in front of a local port. Point it to `http://127.0.0.1:8344`. Only your own devices can reach the app then.
- **Reverse proxy:** forward to `127.0.0.1:8344` and send the header `X-Forwarded-Proto: https`, so the session cookie is marked as secure. Some proxies send it on their own.

To put the app on your home screen, open it in the phone's browser and choose "Add to Home Screen".

Do not expose the app to the public internet. It is made for a home network or VPN.

## On your phone only

The app is the same, but there is no server and no password. Your data is only on the phone, so **back it up now and then**: Settings, "Back up data". The app reminds you every two weeks. If you lose the phone or delete the app, only a backup brings the data back.

### Android

1. Download `not-evil-budget.apk` from the [latest release](https://github.com/maxmel29/not-evil-budget-server/releases/latest) and open it. It needs Android 10 or newer.
2. Your phone asks whether your browser may install apps. Allow it.
3. From 2027, many phones block apps whose developer is not registered. They need a one-time approval in the developer options, with a waiting time of one day.

To update, install the newer file over the old one. Your data stays.

Without a connection to a server, the app blocks every request to the internet.

### iPhone and other devices

1. Open **https://maxmel29.github.io/not-evil-budget-server/** in the browser.
2. Tap the share button and choose "Add to Home Screen".
3. Open the app from the home screen. From then on it works offline and updates itself.

The page is only the app. It has no database, and your entries never leave the device. Do not enter anything in the browser tab: iPhones delete the data of a tab after 7 days without use, so there the app only opens from the home screen.

### Connect the Android app to your server

Settings, "Connection": enter the address of your server, for example `192.168.1.20:8344`. The server needs version 1.1.0 or newer. The app then shows the page of your server, with its password and its data. The data on the phone stays where it is. Nothing is copied or merged, and "Use only this phone" brings you back to it.

On an iPhone, open the address of your server in the browser and [add that page to the home screen](#open-it-on-your-phone) instead. Pages from the internet cannot connect to an address in your home network.

### Move to a server, or back

Back up in one version, then use "Restore backup" in the other. The format is the same.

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

See the [changelog](CHANGELOG.md) for what is new. To stay on one version, replace `latest` with a version number such as `1.0.0`.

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
- Several devices can be used at the same time. If two change the same list or value at the same moment, the later change wins.

## Security

- The password is stored as a salted scrypt hash. Sessions last 180 days.
- Five wrong passwords lock the sign-in for one minute, for everyone. Each one is logged with its address.
- Behind a reverse proxy, set the HSTS header there.
- Keep the app in your own network or behind a VPN.
- The data is not encrypted on disk. Anyone with access to the server's files can read it.
- Do not store account numbers or passwords in the app.
- On the phone, the data is protected by the screen lock. The Android app keeps it out of cloud backups.

## Development

| Path | Content |
| --- | --- |
| `server.py` | Web server, storage, sign-in, backups |
| `bank_csv.py` | Turns a bank's CSV file into a backup file |
| `app/js/budget.js` | All calculations |
| `app/js/store.js` | Keeps the data in memory and saves changes |
| `app/js/backend.js` | Connection to the server |
| `app/js/` | One file per page or dialog, no build step |
| `app/lang/` | Translations |
| `phone/` | Version without a server: storage in the browser, offline start, `build.py` |
| `android/` | Android app around the same files: storage, file dialogs, `build.sh` |
| `tests/` | Tests with invented data |

Texts in the code are English and act as keys. `app/lang/*.json` holds the translations. To add a language, copy one of these files, translate the values, then add it to the language menu in `index.html` and to `LOCALES` in `app/js/i18n.js`.

```sh
python3 -m unittest discover tests
node tests/i18n.cjs
npm install --no-save playwright && npx playwright install chromium
node tests/e2e.cjs
node tests/flows.cjs
node tests/phone.cjs
node tests/motion.cjs
PHONE=1 node tests/flows.cjs
```

`python3 phone/build.py dist` builds the web app without a server. Any web server with HTTPS can deliver it. `sh android/build.sh` builds a test version of the Android app and needs the Android SDK. CI also runs the app in an Android emulator and in the browser engine that iPhones use.

## License

[AGPL-3.0](LICENSE). You may use, change and share the app for free. If you share a changed version or run one for others, its source code must be open under the same license. The digits come from the Inter typeface, under the [SIL Open Font License](app/digits-license.txt).

Names of other products belong to their owners. This project is not connected with them.
