const STORAGE_KEY = "witnessai.recent-product-ids";

export function rememberProduct(id: string) {
  const existing = readRecents().filter((item) => item !== id);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([id, ...existing].slice(0, 30)));
}

export function forgetProduct(id: string) {
  const remaining = readRecents().filter((item) => item !== id);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
}

export function readRecents(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}
