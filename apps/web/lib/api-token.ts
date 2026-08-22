import { createHash, randomBytes } from "crypto";

export const API_TOKEN_PREFIX = "wit_";

export function hashApiToken(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

export function mintApiToken() {
  const token = `${API_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
  return {
    token,
    prefix: token.slice(0, 12),
    tokenHash: hashApiToken(token),
  };
}
