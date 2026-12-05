# Contributing to Kompyle

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

- [Code of conduct](#code-of-conduct)
- [Report a bug](#report-a-bug)
- [Propose a change](#propose-a-change)
- [Your first pull request](#your-first-pull-request)
- [release.json in every pull request](#releasejson-in-every-pull-request)
- [What a pull request needs to be merged](#what-a-pull-request-needs-to-be-merged)
- [Security issues](#security-issues)

## Code of conduct

Be respectful and constructive. Harassment or abusive behavior is not tolerated.

## Report a bug

[Open a bug report](https://github.com/omarouertani/Kompyle/issues/new/choose) with what you did, what you expected, what happened, your Kompyle version and how you run it (desktop app, Docker, from source). Use **fictional data only**: never paste a real CV, address, phone number or API key. Logs of the desktop app are in **Settings › Data**.

## Propose a change

For a new feature or a large change, [open a feature request](https://github.com/omarouertani/Kompyle/issues/new/choose) first and describe the problem it solves. Agreeing on the approach before you write code saves everyone a rewrite. Small fixes (typos, obvious bugs) can go straight to a pull request.

## Your first pull request

1. **Fork and clone**, then follow [Run from source](docs/development.md#run-from-source). You need Node.js 22 and npm; no AI key and no database are required.
2. **Create a branch** off `main` named `<type>/<kebab-case-name>`, with type `feat`, `fix`, `refactor`, `docs` or `chore`:
   ```bash
   git checkout -b fix/pdf-clipping
   ```
3. **Make one focused change.**
   - User-visible text goes in **both** `messages/en.json` and `messages/fr.json`, with the same keys.
   - Icons come from `@/components/icons`, never from `lucide-react`.
   - Fictional data only (the built-in "Jane Doe") in code, tests and screenshots. Never commit `.env*` files, secrets or real CVs.
   - Explain any new dependency in the pull request.
   - Update the guide that owns the topic: [user guide](docs/user-guide.md), [installation](docs/install.md), [developer guide](docs/development.md) or [releasing](docs/releasing.md). New environment variables also go in `.env.example` and `docker-compose.yml`.
4. **Update `release.json`** ([below](#releasejson-in-every-pull-request)).
5. **Test it.** Run the checks, plus the `*:check` scripts of the area you touched ([list](docs/development.md#scripts)):
   ```bash
   npx tsc --noEmit
   npm run lint
   npm run release:check
   npm run onboarding:check
   npm run build
   ```
   For UI changes, try it in the running app in light and dark themes, in English and French, and with the keyboard.
6. **Commit** with [Conventional Commits](https://www.conventionalcommits.org/) (`<type>(<scope>): <description>`):
   ```
   fix(pdf): keep canvas elements inside the page on export
   feat(export): add LinkedIn export
   ```
7. **Open the pull request** against `main` and fill in the template: what changed and why, the `release.json` entry, how you tested it and what you did not test. Add screenshots for UI changes. Link the issue (`Fixes #12`).

## release.json in every pull request

[`release.json`](release.json) holds the app version, the release notes and the **What's new** summary.

1. Compare with `main` (`git show origin/main:release.json`). If the top version is already on `main`, add a **new entry at the top**. If it is not released yet, **extend that entry**.
2. `"type": "feature"` (next minor version) when users get something new they can see or do. Add one item per capability to `features`, with `id`, and `title` and `body` in French and English. `"type": "fix"` (next patch version) for everything else, without `features`.
3. Set the same version in `package.json`.
4. Run `npm run release:check`.

Features appear in the **What's new** summary that returning users see once after updating (up to three highlights). They are **never added to the guided tour**, which stays at four steps. More detail: [Releasing › release.json](docs/releasing.md#releasejson).

```json
{
  "version": "0.8.0",
  "date": "2026-12-01",
  "type": "feature",
  "summary": { "fr": "Export LinkedIn.", "en": "LinkedIn export." },
  "features": [
    {
      "id": "linkedin-export",
      "target": "export",
      "title": { "fr": "Export LinkedIn", "en": "LinkedIn export" },
      "body": { "fr": "Copiez votre CV au format <b>LinkedIn</b>.", "en": "Copy your CV in <b>LinkedIn</b> format." }
    }
  ]
}
```

## What a pull request needs to be merged

- The **CI** check (type check, lint, `release:check`, `onboarding:check`, build) and the **PR conventions** check (branch name, PR title, commit messages) pass.
- The maintainer ([@omarouertani](https://github.com/omarouertani), see [`.github/CODEOWNERS`](.github/CODEOWNERS)) approves it. A new push dismisses an earlier approval.
- All review conversations are resolved.

Pull requests are **squash-merged**: the title becomes the commit on `main`, so it must describe the change. Workflows on pull requests from forks run after the maintainer approves them. Publishing a version is the maintainer's job: see [Releasing](docs/releasing.md).

## Security issues

Do **not** open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md) to report it privately.
