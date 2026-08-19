export function isAuthBypass() {
  const value = process.env.DEV_AUTH_BYPASS ?? "";
  return value === "1" || value.toLowerCase() === "true";
}

export function hasClerkKeys() {
  return Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
}

export function clerkEnabled() {
  return hasClerkKeys() && !isAuthBypass();
}
