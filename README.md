<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="desktop/build/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="public/logo.svg">
    <img src="public/logo.svg" alt="Kompyle" height="56">
  </picture>

  <p><b>Edit your CV, tailor it to each job offer, and track your applications. Free, open source, and your data stays with you.</b></p>

  <p>
    <a href="https://github.com/omarouertani/Kompyle/releases/latest"><b>⬇&nbsp;Download Kompyle</b></a>
    &nbsp;for Windows, macOS and Linux
  </p>

  <p>
    <a href="docs/install.md#self-host-with-docker">Self-host with Docker</a> •
    <a href="docs/user-guide.md">User guide</a> •
    <a href="CONTRIBUTING.md">Contribute</a>
  </p>

  <p>
    <a href="https://github.com/omarouertani/Kompyle/releases/latest"><img src="https://img.shields.io/github/v/release/omarouertani/Kompyle?style=flat-square&label=release" alt="Latest release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT License"></a>
  </p>
</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/editor-overview-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/editor-overview.png">
    <img src="docs/screenshots/editor-overview.png" alt="Jane Doe’s sample CV in Kompyle with the navigation sidebar, theme inspector and Assistant bubble" width="900">
  </picture>
</p>

Start with the fictional Jane Doe CV, or import your own PDF, Word or text file directly on your device. Edit on the page, check your CV against a job posting, and export your CV and cover letter as PDF, Word or text. Keep each posting, follow-up and exact copy of the files you sent together in [Applications](docs/user-guide.md#track-your-applications).

Kompyle is available in **English and French**. Import, editing, exports, application tracking and the local ATS audit work without an AI key.

## Get started

1. Download the installer for your system from the [**latest release**](https://github.com/omarouertani/Kompyle/releases/latest):

   | System | File |
   | --- | --- |
   | Windows 10/11 | `Kompyle-Setup-<version>.exe` |
   | macOS (Apple Silicon / Intel) | `Kompyle-<version>-mac-arm64.dmg` / `Kompyle-<version>-mac-x64.dmg` |
   | Linux | `Kompyle-<version>-linux-x86_64.AppImage` |

2. Install it and open **Kompyle**. A four-step tour shows the essentials; replay it anytime with the **?** button.
3. Import your CV, or start editing the sample.

The installers are not code-signed yet: [what to do if your system warns you](docs/install.md#first-launch-warnings). From v0.7.0 the desktop app [updates itself](docs/install.md#updates).

Prefer a server? Run it with Docker in one command: see [Self-host with Docker](docs/install.md#self-host-with-docker).

## Privacy

- **No account, no analytics.** Your profiles are stored on your computer (or in your own database when self-hosted).
- **Files are read locally.** Imported PDF, Word and text files are processed on your machine, never uploaded as files.
- **AI is your choice.** CV text is sent only to the AI provider you picked, and only when you start an AI action. Your API keys stay on your device.
- **Update checks send nothing about you.** Kompyle reads the public list of releases from GitHub; you can turn this off.

Details: [Privacy in the user guide](docs/user-guide.md#privacy). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Documentation

| Guide | For |
| --- | --- |
| [User guide](docs/user-guide.md) | CVs, cover letters, ATS audits, application tracking and AI settings |
| [Installation and updates](docs/install.md) | Desktop installers, updates, Docker self-hosting, configuration, troubleshooting |
| [Developer guide](docs/development.md) | Running from source, the desktop app, project structure, scripts, architecture |
| [Contributing](CONTRIBUTING.md) | Reporting bugs, proposing changes, your first pull request |
| [Releasing](docs/releasing.md) | Maintainers: versions, `release.json`, tags and published updates |

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). AI coding agents follow [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE). Copyright (c) 2026 Omar Ouertani.
