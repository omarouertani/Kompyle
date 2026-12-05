<div align="center">
  <img src="public/logo.svg" alt="Kompyle" height="56">

  <p><b>Edit your CV on the page, tailor it to each job offer, and export it as a clean PDF. Free, open source, and your data stays with you.</b></p>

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
  <img src="docs/screenshots/editor-overview.png" alt="Kompyle with the fictional sample CV of Jane Doe open on the page, the CV, Letter and ATS views in the title bar, and the Export button above the page" width="900">
</p>

## What you can do with Kompyle

- **Start from the CV you already have.** Import a PDF, Word or text file. Kompyle lays it out on an editable page and keeps a French and an English version. A fictional sample CV (Jane Doe) is ready if you want to try first.
- **Edit directly on the page.** Click any text to change it, drag blocks, add or remove entries, and switch between three templates. What you see is what the PDF will look like.
- **Tailor it to a job offer.** Paste the posting and let the Assistant adapt your CV or draft a cover letter. You review every change before it is applied, and it never invents experience you don't have.
- **Check it against the offer.** The ATS check shows which requirements your CV covers, with the evidence for each one. It works without an AI key; adding one gives a deeper analysis.
- **Export.** Download a PDF ready to send, a Word file, or plain text for application forms.

The app speaks **English and French**. AI features are **optional**: you bring a key from the provider you choose (several have free tiers), and everything else works without one.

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
| [User guide](docs/user-guide.md) | Importing, editing, the Assistant, the ATS check, cover letters, export, AI providers |
| [Installation and updates](docs/install.md) | Desktop installers, updates, Docker self-hosting, configuration, troubleshooting |
| [Developer guide](docs/development.md) | Running from source, the desktop app, project structure, scripts, architecture |
| [Contributing](CONTRIBUTING.md) | Reporting bugs, proposing changes, your first pull request |
| [Releasing](docs/releasing.md) | Maintainers: versions, `release.json`, tags and published updates |

## Contributing

Bug reports, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). AI coding agents follow [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE). Copyright (c) 2026 Omar Ouertani.
