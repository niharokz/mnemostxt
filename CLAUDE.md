# MnemoTXT

A notepad for Linux, Windows, Android and the web. One frontend, one version.
Shown to people as **MnemoTXT**; every technical name is lowercase `mnemostxt`.

Personal set-up (machines, paths, working style) is in `CLAUDE.local.md`, which
is not in git. This file is public: no host names, home paths or domains here.

## Where things are

| Path | What |
|---|---|
| `frontend/` | the editor UI (Vite, CodeMirror 6), shared by every build |
| `app/` | Tauri 2, Rust: Linux, Windows, Android |
| `server/` | Go web server; dependencies are vendored |
| `scripts/` | version checks, release, deploy |
| `ARCHITECTURE.md` | what each module does: read the part you are changing first |
| `docs/RELEASING.md` | the release, and what to do when one stops |

`app/gen/` is generated. Change `scripts/android-prepare.py`, never the output.

## Rules

1. Never change a version number. `scripts/release.sh` changes them all together.
2. Never release, tag or push to `main` unless the user asked for it.
3. Never print or open `.env`, `release.env`, `keystore.env` or a signing key.
4. Never make a new Android signing key: phones would refuse the update.
5. The app writes nothing at the top of the notes folder. Its files go in the
   app folder (`logs/mnemostxt` by default).
6. A feature works on every platform it fits, or `CHANGELOG.md` says which ones.
7. It is a notepad, not an IDE. Suggest extras, do not add them unasked.
8. Code comments are short, one line where possible.
9. Never weaken or skip a test to make a check pass.

## Making a change

1. Branch from an up-to-date `main`: `git switch -c fix/<short-name>`.
2. Make the change, with a test when it touches logic.
3. Describe it under `## [Unreleased]` in `CHANGELOG.md` (`### Added`,
   `### Changed`, `### Fixed`, `### Removed`), in words a user understands.
4. Run the checks for the parts you touched:

   | Part | Checks |
   |---|---|
   | `frontend/` | `cd frontend && npm ci && npm test && npm run build` |
   | `server/` | `cd server && gofmt -l cmd internal web && go vet ./... && go test ./...` |
   | `app/` | `cd app && cargo fmt --check && cargo test --locked` |
   | always | `sh scripts/check-version.sh && sh scripts/check-public.sh` |

   `gofmt -l` must print nothing. If a tool is not installed here, say so: step 5
   runs that check. Never report a check as passed if it did not run.
5. Commit, then test the commit with `relay-check mnemostxt` and, when `server/`
   changed, `relay-check mnemostxt-server` (where it is: `CLAUDE.local.md`, or the
   `CLAUDE.md` of the workspace). GitLab checks nothing: a push starts no job.
6. If it failed, read the end of the log it shows, fix the cause, commit, check
   again. After two failed attempts, stop and explain.
7. Report what changed, what was tested and what was not. Merge into `main`
   only when the user says so.

Releasing is `/release X.Y.Z`, and only the user starts it.
