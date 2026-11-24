# Issue tracker: local markdown file

Issues and PRDs for this repo live in **`ISSUES.local.md`** at the repo root. The file is gitignored and is **never committed**. GitHub Issues is no longer used (all issues were migrated on 2026-11-24 and deleted from GitHub).

## File format

A header, then one section per issue, separated by `---`:

```
**Next issue number: 41**

---

## #41 type(scope): title

- State: OPEN            (OPEN or CLOSED)
- Labels: ready-for-agent
- Created: 2026-11-24T12:00:00Z
- Closed: ...            (only when CLOSED)

Body in markdown.

**Comment (2026-11-25T09:00:00Z):**

Comment text.
```

## Conventions

- **Numbering:** take the number in `Next issue number`, then increment it in the header. Numbers continue from the migrated GitHub numbers (the last one was #40). Never reuse a number. Gaps are expected: some old numbers were PRs.
- **Create an issue:** append a new `## #N title` section at the end of the file and bump the header.
- **Read an issue:** open the file and find `## #N`, or `grep -n '^## #' ISSUES.local.md` to list titles.
- **List open issues:** `grep -B1 -A3 'State: OPEN' ISSUES.local.md`, or read the file.
- **Comment:** append a `**Comment (<ISO timestamp>):**` block at the end of that issue's section.
- **Label:** edit the `Labels:` line. Labels are listed in `triage-labels.md`.
- **Close:** change `State: OPEN` to `State: CLOSED` and add a `Closed:` line with a timestamp. Add a closing comment if useful.
- **Referencing:** write `#N` in issue bodies, commit messages and PRs. GitHub PRs share the old number space, so `#31` or `#32` in a commit means the PR, not an issue.

The file is local to this machine. Back it up yourself; git will not.

## Pull requests as a triage surface

**PRs as a request surface: no.** PRs are still opened on GitHub (`gh pr`), but they are not a triage queue.

## When a skill says "publish to the issue tracker"

Append a new issue section to `ISSUES.local.md` using the format above.

## When a skill says "fetch the relevant ticket"

Read the matching `## #N` section of `ISSUES.local.md`.
