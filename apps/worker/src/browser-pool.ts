import { chromium, type Browser } from "playwright";

/**
 * Chromium processes kept open across runs. Each run still gets its own BrowserContext (fresh
 * cookies, storage, and video), so runs stay isolated; only the ~1–2 s process launch is saved.
 *
 * `slowMo` is a launch option, so there is one browser per slowMo value (watch, watch with the
 * cursor, fast). A browser is replaced after RECYCLE_AFTER runs once it is idle, and relaunched
 * if it crashes or disconnects.
 */
const RECYCLE_AFTER = 100;

type Entry = {
  browser: Promise<Browser>;
  active: number;
  uses: number;
};

const pool = new Map<number, Entry>();

function launch(slowMo: number): Promise<Browser> {
  const pending = chromium.launch({
    headless: true,
    slowMo,
    ...(process.env.PLAYWRIGHT_CHROME_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHROME_CHANNEL } : {}),
  });
  void pending.then(
    (browser) => {
      browser.on("disconnected", () => {
        const entry = pool.get(slowMo);
        if (entry) {
          void entry.browser.then((current) => {
            if (current === browser && pool.get(slowMo) === entry) {
              pool.delete(slowMo);
            }
          });
        }
      });
    },
    () => {
      pool.delete(slowMo);
    },
  );
  return pending;
}

export type BrowserLease = {
  browser: Browser;
  release: () => Promise<void>;
};

export async function leaseBrowser(slowMo: number): Promise<BrowserLease> {
  let entry = pool.get(slowMo);
  if (entry && entry.uses >= RECYCLE_AFTER && entry.active === 0) {
    pool.delete(slowMo);
    void entry.browser.then((browser) => browser.close()).catch(() => undefined);
    entry = undefined;
  }
  if (entry) {
    const current = await entry.browser.catch(() => null);
    if (!current?.isConnected()) {
      if (pool.get(slowMo) === entry) {
        pool.delete(slowMo);
      }
      entry = undefined;
    }
  }
  if (!entry) {
    entry = { browser: launch(slowMo), active: 0, uses: 0 };
    pool.set(slowMo, entry);
  }

  const leased = entry;
  leased.active += 1;
  leased.uses += 1;
  let browser: Browser;
  try {
    browser = await leased.browser;
  } catch (error) {
    leased.active -= 1;
    throw error;
  }

  let released = false;
  return {
    browser,
    async release() {
      if (released) {
        return;
      }
      released = true;
      leased.active -= 1;
      // A browser that was recycled out of the pool closes once its last run is done.
      if (pool.get(slowMo) !== leased && leased.active === 0) {
        await browser.close().catch(() => undefined);
      }
    },
  };
}

export async function closeAllBrowsers() {
  const entries = [...pool.values()];
  pool.clear();
  await Promise.all(
    entries.map((entry) => entry.browser.then((browser) => browser.close()).catch(() => undefined)),
  );
}
