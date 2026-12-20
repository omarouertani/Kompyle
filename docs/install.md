# Installation and updates

Two ways to run Kompyle: the **desktop app** (recommended for one person) or **self-hosting with Docker** (a server, or if you prefer containers). Both run the same app.

- [Desktop app](#desktop-app)
  - [First-launch warnings](#first-launch-warnings)
  - [Updates](#updates)
  - [Where your data is](#where-your-data-is)
- [Self-host with Docker](#self-host-with-docker)
  - [Updating a self-hosted instance](#updating-a-self-hosted-instance)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)

## Desktop app

No Docker, no database, no command line.

1. Open the [latest release](https://github.com/omarouertani/Kompyle/releases/latest).
2. Download the installer for your system:

   | System | File |
   | --- | --- |
   | Windows 10/11 | `Kompyle-Setup-<version>.exe` |
   | macOS, Apple Silicon | `Kompyle-<version>-mac-arm64.dmg` |
   | macOS, Intel | `Kompyle-<version>-mac-x64.dmg` |
   | Linux | `Kompyle-<version>-linux-x86_64.AppImage` |

3. Install it and open **Kompyle**.

On Windows, the default install is one click, for your user only, without administrator rights. **Installation options** sets the folder, the desktop shortcut and the app language. The installer's last step, **Get started**, opens the app on what you want to do first: import a CV, add an AI key, or take the guided tour.

The desktop app runs the same server as the Docker image, on `127.0.0.1` only, with an embedded PostgreSQL ([PGlite](https://pglite.dev/)) instead of a database server.

### First-launch warnings

The installers are not code-signed yet.

- **Windows**: SmartScreen may show "Windows protected your PC". Click **More info › Run anyway**.
- **macOS**: if the app is reported as damaged, run this once in Terminal:
  ```bash
  xattr -cr /Applications/Kompyle.app
  ```
- **Linux**: make the AppImage executable (`chmod +x Kompyle-*.AppImage`).

### Updates

**From v0.7.0, the desktop app updates itself.** It checks at startup, every 6 hours and when the computer wakes up, and shows a notice under the title bar. In **Settings › Updates** you can read the release notes, **Check now** and **Download update**, and keep editing during the download. **Restart and update** saves your edits, installs the update and reopens Kompyle on the same profile. **Later** never installs anything when you close the app.

- **Windows**: the update installs in place, in the same folder and for the same users. Kompyle closes, a small window shows the installation progress (about a minute), then Kompyle reopens by itself. A machine-wide installation asks for administrator permission; if you cancel, the update stays ready and Kompyle says so at the next start.
- **macOS**: in-app installation needs a signed and notarized build. Until then, **Download** opens the release page: install the new DMG over the current app.
- **Linux**: the AppImage replaces itself and restarts. If its folder is read-only, Kompyle tells you before it closes; download the new AppImage manually.

Only a **published** GitHub release is offered (never a draft or pre-release), and only once its update files are online. Every download is checked against its SHA-512 before it can be installed. `KOMPYLE_UPDATE_CHECK=false` turns the checks off.

> [!IMPORTANT]
> **One manual update to v0.7.0.** Versions 0.6.x and earlier cannot install updates themselves. Download v0.7.0 from the [latest release](https://github.com/omarouertani/Kompyle/releases/latest) and install it over your current app: your CVs and settings are kept. Later versions install from the app.
>
> **Une mise à jour manuelle vers la v0.7.0.** Les versions 0.6.x et antérieures ne savent pas s'installer seules. Téléchargez la v0.7.0 depuis la [dernière version](https://github.com/omarouertani/Kompyle/releases/latest) et installez-la par-dessus l'app actuelle : vos CV et vos réglages sont conservés. Les versions suivantes s'installeront depuis l'app.

### Where your data is

Profiles are stored in the app-data folder. They are kept when you update or uninstall the app.

| System | Folder |
| --- | --- |
| Windows | `%APPDATA%\Kompyle\data` |
| macOS | `~/Library/Application Support/Kompyle/data` |
| Linux | `~/.config/Kompyle/data` |

**Settings › Backups** opens the data and logs folders and lets you [back up or restore your workspace](user-guide.md#back-up-and-restore).

## Self-host with Docker

The only requirement is [Docker](https://docs.docker.com/get-docker/) with Compose. No account, no API key and no configuration file are needed.

```bash
git clone https://github.com/omarouertani/Kompyle.git
cd Kompyle
docker compose up --build
```

Then open **http://localhost:3000**.

| Service | Image | Role |
| --- | --- | --- |
| `app` | built from the [`Dockerfile`](../Dockerfile) (Node 22, Next.js standalone output) | The web app on port `3000` |
| `db` | `postgres:16-alpine` | Stores profiles in the `pgdata` volume. The schema ([`scripts/init.sql`](../scripts/init.sql)) is created on first start |

The app waits for the database to be healthy before starting. Your data survives restarts and rebuilds.

```bash
docker compose up --build -d                  # start in the background
docker compose logs -f app                    # follow the app logs
docker compose --profile seed run --rm seed   # optional: load the fictional "Jane Doe" profile
docker compose down                           # stop (your data is kept)
docker compose down -v                        # stop and DELETE the database volume
```

If port `3000` or `5432` is taken, change it without editing any file:

```bash
APP_PORT=3100 DB_PORT=5433 docker compose up --build
```

> [!TIP]
> The database password defaults to `kompyle_dev`, and PostgreSQL is only published on `127.0.0.1`. On a server, set your own `POSTGRES_PASSWORD` (see [Configuration](#configuration)) before the first `docker compose up`.

### Updating a self-hosted instance

A self-hosted instance does not update itself. When `release.json` on GitHub `main` lists a newer version, Kompyle shows an **Update vX.Y.Z** badge in the header with the release notes and the command to run. In the project folder:

```bash
git pull && docker compose up -d --build
```

Your profiles are kept in the `pgdata` volume. After an update that adds features, a short **What's new** card lists the highlights; bug-fix updates are silent. The check reads the public [`release.json`](../release.json) at most every 6 hours and sends no data.

## Configuration

Everything has a working default: **no variable is required**. To change a value, copy the template and edit it:

```bash
cp .env.example .env
```

Docker Compose reads `.env`; for `npm run dev`, use `.env.local`. [`.env.example`](../.env.example) lists every variable.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | set by Docker Compose | PostgreSQL connection string. When not set, the embedded database (PGlite) is used |
| `KOMPYLE_DATA_DIR` | `.kompyle-data` | Folder of the embedded database, used only without `DATABASE_URL` (the desktop app sets it to its app-data folder) |
| `POSTGRES_PASSWORD` | `kompyle_dev` | Database password used by Docker Compose |
| `APP_PORT` / `DB_PORT` | `3000` / `5432` | Ports published on your machine |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Public URL, for link-preview images |
| `KOMPYLE_CF_ACCOUNT_ID` | none | Cloudflare account ID for optional shared Workers AI on a private instance. Requires the token below. |
| `KOMPYLE_CF_API_TOKEN` | none | Scoped Workers AI token. Use a dedicated Workers Free account with billing disabled. Anyone who can reach the app can consume this quota. Restrict access to trusted users. Leave both values blank to disable. |
| `OPENROUTER_API_KEY` | none | Optional server-side fallback key for OpenRouter |
| `KOMPYLE_UPDATE_CHECK` | `true` | `false` disables the update check (desktop app included: no automatic or manual check) |
| `KOMPYLE_UPDATE_URL` | `release.json` on GitHub `main` | Manifest for the self-hosted update check (fork or internal mirror). Not used by the desktop app, which only offers published GitHub releases |
| `KOMPYLE_DESKTOP_UPDATE_FEED` | none | Desktop app only: folder URL of another update source (HTTPS, or `http://127.0.0.1` for tests) with `latest*.yml`, the update files and `release.json` |

AI provider keys are entered in the app, not in variables.

## Troubleshooting

**Backup upload rejected.** Check the request body limit of any reverse proxy. The workspace must fit within 128 MiB both as JSON and as a compressed archive. Allow room for the multipart form. Larger PostgreSQL deployments should use a database backup. Restoring from the app replaces the entire instance, so stop edits in other sessions first.

- **"Save failed" when editing (Docker)**: PostgreSQL is not reachable. Check `docker compose ps` and `docker compose logs db`.
- **The desktop app does not start**: read its server log in the app-data folder, `logs/server.log` (`%APPDATA%\Kompyle\logs\server.log` on Windows).
- **Port already in use**: `APP_PORT=3100 DB_PORT=5433 docker compose up --build`.
- **Start over with an empty database (Docker)**: `docker compose down -v`, then `docker compose up --build`.
- **The schema changed after an update (existing Docker volume)**: the schema script runs only on an empty database. Re-run it (it is idempotent):
  ```bash
  docker compose exec -T db psql -U kompyle -d kompyle < scripts/init.sql
  ```
- **An update is found but not installed (desktop)**: see the platform notes in [Updates](#updates). The release page always has the full installers.

Still stuck? [Open an issue](https://github.com/omarouertani/Kompyle/issues/new/choose) with your version and system, using fictional data only.
