# Paste a case

## What it does

You paste English above the What / When / Where form and click **Turn into steps**. Structured English (Case / Where / When / What / Expect) parses offline. Free-form text uses `parse.v1` and the `AI_*` env vars, then must validate as `CasePrompt`. Save keeps the pasted prose in `sourceEnglish`.

## Who uses it

Anyone authoring a case without filling the structured form first.

## How to try it

1. Open a product, **Add case**.
2. Paste English (see `fixtures/cases/schedule-virtual-viewing.md`).
3. Click **Turn into steps** and review the form.
4. Save, then run.

Free-form English needs `AI_API_KEY` and `AI_MODEL`. Structured fixture English does not.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`.

## Known gaps

- Relative times such as `tomorrow 10:00` are stored as-is; they are not resolved.
- Fixtures in the When clause are metadata only (no seeding).
- `note.v1` / `tour.v1` are still unwired.
