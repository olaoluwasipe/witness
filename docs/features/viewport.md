# Viewport

## What it does

A product stores a list of **viewports** (Desktop, iPhone 13, Z Fold 6 open, custom sizes). The **Viewport** control under **Settings** in the header picks the default for that product. A case **Viewport** field (CSV `viewport` / `device` / `screen`) can pick another saved slug. Blank uses the product default.

The worker opens Playwright Chrome at that CSS size. Phone and tablet presets also set `isMobile`, `hasTouch`, and a device user agent (Playwright `devices[]` when the name exists). Live Browser and the recorded video letterbox to that frame.

Existing products still load `{ width, height }` as a single Desktop item.

## Who uses it

Anyone checking a site at phone, tablet, or desktop, or a foldable cover vs inner screen.

## How to try it

1. Open a product. **Settings → Viewport** in the header should read **Desktop**.
2. Search **iPhone 13** and add it. It becomes active. Run a case; Browser should be a tall phone frame.
3. Add **Z Fold 6 closed** and **Z Fold 6 open**. Switch active between them and re-run.
4. Add a custom size (name, W, H, kind phone/tablet/desktop). Kind fills touch and a generic UA.
5. On a case, set Viewport to `iphone-13` (combobox). Leave another case blank so it uses the product default.
6. Set Viewport to `missing-phone` and run. The run errors with `No viewport named "missing-phone" on this product`.

CSV: `viewport` column with a saved slug (`iphone-13`). Empty = product default.

## Checks

`pnpm --filter @witnessai/schema typecheck`, `pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- Still headless Chromium, not Safari or a real phone.
- A desktop saved login may look odd on a mobile UA.
- No swipe or pinch in the step language.
- Explorer has no viewport filter.
