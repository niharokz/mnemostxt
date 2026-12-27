---
name: release
description: Release MnemoTXT (deb, Windows installer, apk, web) through scripts/release.sh, and handle a release that stopped.
argument-hint: X.Y.Z | continue
disable-model-invocation: true
allowed-tools: Bash(sh scripts/release.sh --dry-run *) Bash(sh scripts/check-version.sh *) Bash(sh scripts/check-public.sh) Bash(sh .claude/skills/release/ci.sh *) Bash(git status *) Bash(git log *) Bash(git fetch *)
---

# Release MnemoTXT: $ARGUMENTS

`scripts/release.sh` does the work: bump, push, tag, wait for
the build, verify the downloads, deploy. Never do those steps by hand, except
where "When it stops" says so.

## 1. Version

- `X.Y.Z`: use exactly that number.
- `continue`: skip to step 5 with `--continue` in place of the number.
- Empty or anything else: show `VERSION` and what is under `[Unreleased]`,
  ask for the number, and stop. Never choose it.

## 2. State

Run `git fetch origin` and `git status -sb`. Continue only on `main`, clean and
not behind. Otherwise show the problem and stop: do not stash, reset or commit
someone's work to get past it.

## 3. Dry run

    sh scripts/release.sh --dry-run X.Y.Z

Then test the commit: `relay-check mnemostxt` and `relay-check mnemostxt-server`
(where it is: the `CLAUDE.md` of the workspace). Both must pass, exit 0. GitLab
checks nothing.

Any ✗ stops here. Explain it and suggest the fix. For an empty `[Unreleased]`,
draft entries from `git log` since the last tag and show them first.

## 4. One question

Show in a few lines: old and new version, the changelog entries, every `!`
warning, and whether the web app will be deployed from here. Ask "Release
X.Y.Z?" and wait for a yes. This is the only question if all goes well.

## 5. Release

    nohup sh scripts/release.sh X.Y.Z --checked --yes > /tmp/mnemostxt-release.log 2>&1 &

After the tag, GitLab waits: ask the user to press ▶ on `release-files` in the
pipeline the log names. It takes 10 to 90 minutes. Read the log every few minutes until the
`── status ──` block appears. Never start a second one while it runs.

## 6. Report

- Released: version, the release link and the three download links from the log.
- Web app: deployed, or the deploy command from `CLAUDE.local.md` if the log
  says it was not deployed.
- Every `!` line. A failed mirror push needs `git push origin main` and
  `git push origin vX.Y.Z` later.
- Ask the user to install the apk and open a note: no check here does that.

# When it stops

Read the ✗ line. Find the failed job and its error:

    sh .claude/skills/release/ci.sh status vX.Y.Z
    sh .claude/skills/release/ci.sh log JOB_ID

Then find the case. **Never rerun a plain `release.sh` after the bump was
pushed**: it would refuse, or move on to another version.

| Where | What to do |
|---|---|
| Before the bump | Nothing changed. Fix it and start again at step 2. |
| It stopped after the bump, before the tag | The version is bumped, no tag exists. See A. |
| Release build failed | The tag exists and is protected. See B. |
| Network or closed session after the tag | Step 5 with `--continue`. |
| Deploy failed | The release is fine and the old web app was put back. Report it and give the deploy command. |

**A.** Fix the cause and show the fix. After a yes, commit, test the commit with
relay-check (both names, exit 0) and push `main`. Then:

    git tag -a vX.Y.Z -m "mnemostxt X.Y.Z"
    git push origin vX.Y.Z

and run step 5 with `--continue`.

**B.** Decide which it is from the job log:

- A passing problem (network, download, runner offline): ask the user to press
  Retry on the job in GitLab, then step 5 with `--continue`.
- `pull access denied for mnemostxt-builder`: the builder image is missing on
  the runner. Ask the user to run `./build.sh -image mnemostxt` in the
  gtlbrunner folder, then press Retry.
- A real bug: fix it on `main` as in A, up to the passed checks. Then ask the
  user to delete the tag `vX.Y.Z` in GitLab (Code → Tags), and the release if
  one exists. Only after they confirm:

      git tag -fa vX.Y.Z -m "mnemostxt X.Y.Z"
      git push -f origin vX.Y.Z

  then step 5 with `--continue`.

After two failed fixes, stop. Say what was tried and what you think is wrong.
