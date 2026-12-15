---
name: prepare-pr
description: Finish a change and open the pull request the way this project expects - up to date with main, only your files committed, tests and check_contribution green, screenshots and attributions in the description, then wait for every CI check. Use at the end of any change, before pushing.
---

# Prepare the pull request

## 1. Up to date, and only your change

1. `git fetch origin` and bring in the new `main` (`git merge origin/main`, or rebase if the branch is only
   yours). Resolve conflicts keeping what both sides meant; never take a whole file from one side.
2. `git status` and `git diff --stat origin/main...`: every file in the diff is one you changed on purpose.
   - Restore models that the build regenerated without you changing their source (AGENTS.md, mistake 10).
   - Nothing from `client/public/world/`, no `data/`, no `.venv/`, no logs, no screenshots in the repository
     (they go in the pull request description), no tokens.
   - Photos: no faces or number plates.
3. One topic per pull request. Unrelated fixes you noticed: a separate branch, or a note in the description.

## 2. Checks

- `make test` (pytest + vitest + tsc, the same as CI).
- Island data (overrides, hero areas, models, photos): `.venv/bin/python scripts/check_contribution.py` (or the MCP tool),
  `"ok": true`. Keep the attributions it prints.
- Server changes: the smoke test (skill `game-code`).
- Visual changes: before/after screenshots from the same viewpoint (skill `check-in-game`), looked at.

## 3. Commit and pull request

- Commit messages in English: a short title, then what changed and why.
- Push the branch (never `main`, never `--force`), open the pull request against `main` and fill in the template
  (`.github/pull_request_template.md`): what changes and what was wrong before, the screenshots, the sources and
  the attributions from `check_contribution`, the checks you ran. Say what goes online when: models and library at
  the merge; building corrections and hero areas at the next world release; server changes after a deploy by the
  maintainer.

## 4. After opening

- Wait for every check (client, e2e, pipeline) to finish green: `gh pr checks <number> --watch`, then make sure
  none is failed or cancelled. A red check is fixed on the branch, not ignored; a check that fails for a reason
  unrelated to your change is reported in the pull request.
- The maintainer reviews and squash-merges; do not merge your own pull request unless you were asked to.

- **Update notes**: for every player-visible change, update `client/whatsnew.json` (short Italian notes); they are published in `version.json` and shown in the update banner.
