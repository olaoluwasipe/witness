# Conditional steps

## What it does

A step can run only when something is on the page (`if`) or only when it is not (`unless`). A skipped step is success, not failure. “Do this instead” is two steps with opposite guards.

## Who uses it

Anyone whose app has optional UI: cookie banners, empty states, alternate CTAs.

## How to try it

In the case form, set a step to **if visible** or **unless visible** and the text to look for.

Or paste English:

```
If Accept cookies is visible
click Accept cookies
Otherwise
click Continue
```

Comma/`then` on one line still works. Spaces and line breaks in the condition are fine.

Then **Turn into steps**, save, and run. The sidebar marks unused branches as `skip`.

CSV suffix also works: `click Accept cookies if Accept cookies`.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`.

## Known gaps

- Guards use a short timeout (~800ms). Slow-appearing UI may skip when it should run.
- No nested then/else blocks; only one action per guard.
- `no_js_errors` is not a valid step guard.
