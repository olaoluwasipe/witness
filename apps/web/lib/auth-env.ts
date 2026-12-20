/**
 * `DEV_AUTH_BYPASS=1` treats every request as the owner of the Local workspace. Under
 * `next start` (NODE_ENV=production) it's ignored unless `WITNESS_ALLOW_AUTH_BYPASS=1` is set
 * too, so a local `.env` copied to a server doesn't open the app to anyone.
 */
export function isAuthBypass() {
  const value = process.env.DEV_AUTH_BYPASS ?? "";
  const on = value === "1" || value.toLowerCase() === "true";
  if (!on) return false;
  if (process.env.NODE_ENV === "production" && process.env.WITNESS_ALLOW_AUTH_BYPASS !== "1") {
    warnOnce();
    return false;
  }
  return true;
}

let warned = false;
function warnOnce() {
  if (!warned) {
    warned = true;
    console.warn("DEV_AUTH_BYPASS is ignored in production; set WITNESS_ALLOW_AUTH_BYPASS=1 as well to allow it.");
  }
}

export function hasClerkKeys() {
  return Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
}

export function clerkEnabled() {
  return hasClerkKeys() && !isAuthBypass();
}

/**
 * Everyone is the owner of the Local workspace: the bypass, or local development without Clerk
 * keys. A production server without Clerk keys is never open; it refuses instead
 * (`signInMissing`).
 */
export function isOpenAccess() {
  return isAuthBypass() || (!hasClerkKeys() && process.env.NODE_ENV !== "production");
}

/** A production server with no way to sign in: no Clerk keys and no allowed bypass. */
export function signInMissing() {
  return !hasClerkKeys() && !isAuthBypass() && process.env.NODE_ENV === "production";
}
