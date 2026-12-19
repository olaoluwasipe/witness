# Show cursor

## What it does

A product **Cursor** control (**Settings** in the header) paints a pointer in the live browser and in the recorded WebM. Off by default. When on, the worker injects an overlay and moves Playwright’s mouse to click, fill, and choose targets. When off, runs are unchanged.

## Who uses it

Anyone watching a run or sharing a video who wants to see where the test pointed.

## How to try it

1. Open a product workbench.
2. Open **Settings** in the header and click **Cursor Off** so it reads **On**.
3. Run a case. Stay on Browser: the pointer should travel to each click. After the run, the Video tab should show the same overlay.

Leave it off for faster runs without hover-along-the-path behavior.

## Checks

`pnpm --filter web exec tsc --noEmit`, `pnpm --filter worker exec tsc --noEmit`

## Known gaps

- Native `<select>` menus are OS chrome and will not include the overlay.
- Live frames are ~8fps, so motion looks stepped compared to the video.
- Sites that wipe `documentElement` or block inline SVG may hide the pointer.
- Moving the real mouse can fire hover along the path, which teleport clicks do not.
