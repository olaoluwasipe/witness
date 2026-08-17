export function resolveTargetUrl(baseUrl: string, route?: string) {
  const base = baseUrl.trim() || "http://localhost:3000";
  if (!route || route.trim() === "") {
    return stripTrailingSlash(base);
  }
  const path = route.trim();
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const origin = new URL(base);
  return new URL(path.startsWith("/") ? path : `/${path}`, origin.origin).href;
}

export function stripTrailingSlash(url: string) {
  return url.replace(/\/$/, "") || url;
}
