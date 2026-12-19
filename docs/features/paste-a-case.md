# Paste a case

## What it does

You paste English above the What / When / Where form and click **Turn into steps**. Structured English (Case / Where / When / What / Expect) parses offline. Free-form text uses `parse.v1` and the `AI_*` env vars, then must validate as `CasePrompt`. Save keeps the pasted prose in `sourceEnglish`.

When can be one line (`When: owner; tomorrow 10:00; contact: Jane`, read as persona; timing; fixtures) or one labeled line per field, which is what Witness writes when it generates English from the form:

```
When:
  Persona: owner
  Timing: tomorrow 10:00
  Fixture: contact: Jane
  Severity: high
  Category: scope
  Folder: RBAC
  Viewport: iphone-13
  Saved login: off
```

Labels also work without the `When:` header, and win over the same field in the one-line form. Severity must be `blocker`, `high`, or `medium`; Saved login `on` or `off`. Generated English parses back to the same case, so **Turn into steps** on it changes nothing.

Cases saved before this format still hold the old one-line When. Rewrite their generated English (pasted English is skipped) with:

```bash
pnpm --filter worker rewrite-english          # dry run
pnpm --filter worker rewrite-english --apply  # backs up the old text to case-english-backup-*.json first
```

## Who uses it

Anyone authoring a case without filling the structured form first.

## How to try it

1. Open a product, **Add case**.
2. Paste English (see `fixtures/cases/schedule-virtual-viewing.md`).
3. Click **Turn into steps** and review the form.
4. Save, then run.

Free-form English needs `AI_API_KEY` and `AI_MODEL`. Structured fixture English does not.

## Checks

`pnpm typecheck`, `pnpm test` (`packages/schema/src/case-english.test.ts`).

## Known gaps

- Relative times such as `tomorrow 10:00` are stored as-is; they are not resolved.
- Fixtures in the When clause are metadata only (no seeding).
- `note.v1` is still unwired. (Guides from runs need no model; see [case guides](case-guides.md).)
- English pasted or typed by someone (`specPromptVersion` `parse.v1`) is kept as written, so an old one-line When there can still misread severity, category, and folder.
- Secret step values are written as `••••`, so re-parsing generated English needs the secret re-entered.
