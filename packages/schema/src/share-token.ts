import { createHash, randomBytes } from "crypto";

/** Run share links: the raw token is shown once; only its hash is stored (RunShare.tokenHash). */
export const SHARE_TOKEN_PREFIX = "wsh_";

export function hashShareToken(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

export function mintShareToken() {
  const token = `${SHARE_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
  return { token, tokenHash: hashShareToken(token) };
}
