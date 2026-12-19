---
name: ship-feature
description: Commit a tested slice, write a Conventional Commits message, update CHANGELOG.md, and add docs/features notes. Use after implementing a feature or bugfix, when shipping a slice, or when the user mentions commit, changelog, change log, or feature documentation.
---

# Ship a slice

Activate after a **complete, tested** unit of work. Do not commit half-finished edits.

## Workflow

1. Run the narrowest check that covers the change. Typecheck the packages you touched; when you change `packages/schema` parsing, also run its tests and add a case for the behavior:

```bash
pnpm --filter @witnessai/schema typecheck
pnpm --filter @witnessai/schema test
pnpm --filter web typecheck
pnpm --filter worker typecheck
```

CI runs `pnpm typecheck` and `pnpm test` on every pull request. Run only the packages you touched. Skip only when the slice is docs/config with no typecheckable behavior, and say so in the commit body.

2. Collect git context in parallel: `git status`, `git diff`, `git log -8 --oneline`.
3. Stage only the files for this slice. Never add `.env`, `.env.local`, credentials, or secrets.
4. Commit with a HEREDOC (no `--no-verify`, no `-i`, no force push):

```bash
git commit -m "$(cat <<'EOF'
feat(web): keep pasted English on save

Form edits were overwriting sourceEnglish with a generated What/When/Where dump.

EOF
)"
```

5. If the commit succeeded, ensure `CHANGELOG.md` `[Unreleased]` has a matching bullet. Prefer putting the changelog edit **in the same commit** when you still have the chance; if you already committed code, make a follow-up `docs:` commit.
6. If the slice is user-facing, add or update `docs/features/<slug>.md` using the template in `docs/features/README.md`.

## Commit messages

- Prefix: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:` (optional scope in parentheses).
- Scopes: `web`, `worker`, `schema`, `db`, or omit for cross-cutting work.
- Subject: imperative, why-focused, no trailing period.
- Body: 1–2 sentences when the subject is not enough.
- Prefer specific subjects over `updates`.

| Kind | Prefix | Changelog | Feature doc |
|------|--------|-----------|-------------|
| New behavior | `feat` | Added | Yes |
| Bug fix | `fix` | Fixed | No |
| Docs / changelog only | `docs` | — | Only if documenting a feature |
| Internal cleanup | `refactor` / `chore` | Changed only if operators notice | No |
| Formatting | skip or squash | No | No |

## Changelog

Keep a Changelog groups under `[Unreleased]`: **Added**, **Changed**, **Fixed**, **Removed**. Newest bullets at the top of each group.

```markdown
### Added
- **Target login** — save credentials on a product; the worker reuses Playwright `storageState` on later runs.
```

## Feature docs

Path: `docs/features/<slug>.md`. Slug is lowercase hyphenated (`target-login`).

Include: what it does, who uses it, how to try it (route or UI), checks, known gaps. Do not duplicate README first-run instructions.

## Git safety

Follow the workspace git protocol: no config changes, no force push to main/master, no `--amend` unless the user asked and HEAD is yours and unpushed. If a hook rejects the commit, fix and create a **new** commit.

For **major UI or architecture** work, create a `feat/<short-kebab-name>` branch first and commit there. Do not merge to `main` until the user confirms. Small bugfixes, copy, and one-file tweaks can stay on the current branch.
