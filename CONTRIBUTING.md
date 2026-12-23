# Contributing to RSMPS

Thanks for helping improve the tool. This project is MIT-licensed and aims to be a practical, local-first suite for game artists.

## Before you open a pull request

- For anything big, **open an issue first** so we can agree on the idea before you spend time on it.
- If this is your first pull request, the maintainer has to approve the automatic checks (CI) before they run.
- The maintainer reviews every pull request. Nothing merges on its own.
- Please talk to us first before changing `.github/workflows`, the dependencies in `package.json`, `desktop/` (Electron), or adding any new network call. These pull requests get extra scrutiny.
- No binaries, minified code or model weights in pull requests.
- New dependencies must be well known and use a licence compatible with MIT (MIT, BSD or Apache).
- By contributing, you agree your work is released under the MIT licence.
- Please follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Security problems go to [SECURITY.md](SECURITY.md), not to a public issue.

## Development

```bash
npm install
npm run dev        # the app (Vite)
npm run check      # typecheck + all tests
npm run build      # production web build
npm run build:cli  # headless CLI bundle
```

- Node 20+ and a GPU that WebGPU can use (tests run on the real GPU, headlessly).
- **Read [docs/ENGINE.md](docs/ENGINE.md) first.** It is short and it is the contract.

## Adding a node

Add one file, `src/engine/nodes/<category>/<id>.node.ts`, and its test next to it. There is nothing else to register:
menus, search, inspector controls and sockets come from the definition. Follow the rules in `docs/ENGINE.md`; each one
exists because breaking it caused a real bug.

If the node has a limitation people should know about, add a line to `src/help/limits.ts`. It shows on the node's Help page and in the wiki. The wiki itself is built from `docs/` (short pages in `docs/wiki/`) and the node definitions by `npm run docs:wiki`, so edit those, never the wiki.

Audio nodes: see `src/engine/audio/README.md`. Plugins: see `docs/PLUGINS.md`.

## Ground rules

- **Nodes are pure.** No state, no knowledge of the graph, files or UI.
- **Resolution independence.** Lengths use `unit: 'px'`; never scale by resolution yourself.
- **Loops by construction.** Animate from `ctx.time.phase` with whole cycles. Nothing animates by default.
- **GPU first.** No CPU pixel loops unless there is no GPU formulation.
- **No per-node UI code.** The interface is generated from definitions; add editors by parameter type, never by node id.
- **No hidden network calls.** Everything must work offline.
- **Crediting.** Any algorithm, palette or asset added must be credited with a link and license in `CREDITS.md`.

## Reporting bugs

Please include the graph file (File → Save), source dimensions and type, browser/OS/GPU, steps to reproduce, and
expected vs actual results.

Attach project files only if you are fine with them being public, and never paste API keys or tokens.

## Versions and releases

Every change that reaches `main` is released. In the pull request:

1. Raise `version` in `package.json` (and the two root entries of `package-lock.json`): the last number for fixes, the middle one for
   new features.
2. Put the change under a section for that version in `CHANGELOG.md`: `## [0.8.1] - 2026-11-20`, with `### Added` / `### Changed` /
   `### Fixed`. Leave `## Unreleased` at the top, empty.
3. Add `src/io/whats-new/tries/<version>.ts`: the short test steps for that version (see `docs/test-checklists/README.md`). CI fails without it.

When the pull request is merged, the "Release on version change" workflow makes the GitHub Release for that version from its
CHANGELOG section, and then runs the "Release" workflow, which builds the Windows, macOS and Linux installers and attaches them to that
Release together with the update files the installed apps read (`latest*.yml`, `.blockmap`) and `SHA256SUMS.txt`. A version without a
CHANGELOG section is not released (the workflow fails and says so). The "Release" workflow can also be run by hand (Actions > Release) to
(re)build and upload the installers of the version in `package.json`. Installed Windows apps and Linux AppImages update themselves from that Release.

