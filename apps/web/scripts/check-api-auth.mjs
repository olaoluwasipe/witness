#!/usr/bin/env node
/**
 * Deny by default for API routes. The middleware leaves /api to the handlers (so bearer tokens
 * and JSON errors work), which means a handler that forgets its access check is open to anyone.
 * This check fails when an exported handler in app/api does not call one of the require*()
 * helpers from lib/auth, unless it is listed in PUBLIC below with a reason.
 *
 *   node scripts/check-api-auth.mjs        (runs as part of `pnpm test`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../app/api", import.meta.url));

/** Handlers that are public on purpose: "route/path METHOD" → why. */
const PUBLIC = {
  "health GET": "Health check for load balancers; says only whether the database answers.",
  "invites/[token] GET": "Invite preview shows the workspace name and email before the invitee signs in.",
  "share/[token]/thumbnail GET":
    "Run share link: the unguessable token is the access check (expiring, revocable; lib/run-share.ts).",
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const ACCESS_CHECK = /\brequire(?:Access|Target|Case|Run|SuiteRun|Schedule|Recording)\s*\(/;

function routeFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return routeFiles(path);
    }
    return /^route\.[jt]sx?$/.test(name) ? [path] : [];
  });
}

/** Exported handlers with the text of their body (up to the next top-level export). */
function handlers(source) {
  const pattern = new RegExp(
    `^export\\s+(?:async\\s+function\\s+(${METHODS.join("|")})\\b|const\\s+(${METHODS.join("|")})\\s*=)`,
    "gm",
  );
  const starts = [...source.matchAll(pattern)].map((match) => ({
    method: match[1] ?? match[2],
    index: match.index,
  }));
  return starts.map((start, i) => {
    const nextExport = source.slice(start.index + 1).search(/^export\s/m);
    const end = nextExport === -1 ? source.length : start.index + 1 + nextExport;
    return { method: start.method, body: source.slice(start.index, end) };
  });
}

const failures = [];
const seenPublic = new Set();
let checked = 0;

for (const file of routeFiles(root)) {
  const route = relative(root, file).replace(/\/route\.[jt]sx?$/, "").split("\\").join("/");
  const source = readFileSync(file, "utf8");
  if (/^export\s*\{[^}]*\b(?:GET|POST|PUT|PATCH|DELETE)\b/m.test(source)) {
    failures.push(`${route}: re-exported handlers can't be checked; define them in the route file`);
  }
  for (const handler of handlers(source)) {
    checked += 1;
    const key = `${route} ${handler.method}`;
    if (PUBLIC[key]) {
      seenPublic.add(key);
      continue;
    }
    if (!ACCESS_CHECK.test(handler.body)) {
      failures.push(`${key}: no requireAccess/requireTarget/requireCase/requireRun/requireSuiteRun/requireSchedule/requireRecording call`);
    }
  }
}

for (const key of Object.keys(PUBLIC)) {
  if (!seenPublic.has(key)) {
    failures.push(`PUBLIC lists "${key}", which no longer exists; remove it`);
  }
}

if (failures.length) {
  console.error(`API access check failed:\n${failures.map((line) => `  - ${line}`).join("\n")}`);
  console.error("\nCall a require*() helper from @/lib/auth in the handler, or add it to PUBLIC with a reason.");
  process.exit(1);
}
console.log(`API access check: ${checked} handlers, ${Object.keys(PUBLIC).length} public on purpose.`);
