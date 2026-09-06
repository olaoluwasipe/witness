import { z } from "zod";

export const VIEWPORT_GROUPS = ["desktop", "phone", "tablet", "fold"] as const;
export type ViewportGroup = (typeof VIEWPORT_GROUPS)[number];

export const VIEWPORT_KINDS = ["desktop", "phone", "tablet"] as const;
export type ViewportKind = (typeof VIEWPORT_KINDS)[number];

export const DEFAULT_VIEWPORT = { width: 1440, height: 900 } as const;

const ANDROID_PHONE_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-X810) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ANDROID_FOLD_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-F956B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

export const viewportItemSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  group: z.enum(VIEWPORT_GROUPS),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  isMobile: z.boolean().optional(),
  hasTouch: z.boolean().optional(),
  deviceScaleFactor: z.number().positive().optional(),
  userAgent: z.string().optional(),
  playwrightDevice: z.string().optional(),
});

export type ViewportItem = z.infer<typeof viewportItemSchema>;

export const viewportCatalogSchema = z.object({
  active: z.string().min(1),
  items: z.array(viewportItemSchema).min(1),
});

export type ViewportCatalog = z.infer<typeof viewportCatalogSchema>;

export const DEFAULT_DESKTOP_ITEM: ViewportItem = {
  slug: "desktop",
  name: "Desktop",
  group: "desktop",
  width: DEFAULT_VIEWPORT.width,
  height: DEFAULT_VIEWPORT.height,
};

export const DEFAULT_VIEWPORT_CATALOG: ViewportCatalog = {
  active: "desktop",
  items: [DEFAULT_DESKTOP_ITEM],
};

function preset(
  slug: string,
  name: string,
  group: ViewportGroup,
  width: number,
  height: number,
  extra: Partial<ViewportItem> = {},
): ViewportItem {
  return { slug, name, group, width, height, ...extra };
}

const phone = (slug: string, name: string, width: number, height: number, playwrightDevice: string): ViewportItem =>
  preset(slug, name, "phone", width, height, {
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    playwrightDevice,
  });

const tablet = (slug: string, name: string, width: number, height: number, playwrightDevice: string): ViewportItem =>
  preset(slug, name, "tablet", width, height, {
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    playwrightDevice,
  });

export const DEVICE_PRESETS: ViewportItem[] = [
  DEFAULT_DESKTOP_ITEM,
  preset("desktop-1280", "Desktop 1280×720", "desktop", 1280, 720),
  preset("desktop-1920", "Desktop 1920×1080", "desktop", 1920, 1080),
  phone("iphone-12", "iPhone 12", 390, 844, "iPhone 12"),
  phone("iphone-12-pro", "iPhone 12 Pro", 390, 844, "iPhone 12 Pro"),
  phone("iphone-13", "iPhone 13", 390, 844, "iPhone 13"),
  phone("iphone-13-pro", "iPhone 13 Pro", 390, 844, "iPhone 13 Pro"),
  phone("iphone-14", "iPhone 14", 390, 844, "iPhone 14"),
  phone("iphone-15", "iPhone 15", 393, 852, "iPhone 15"),
  phone("pixel-7", "Pixel 7", 412, 915, "Pixel 7"),
  phone("galaxy-s9-plus", "Galaxy S9+", 320, 658, "Galaxy S9+"),
  tablet("ipad", "iPad", 768, 1024, "iPad (gen 7)"),
  tablet("ipad-mini", "iPad Mini", 768, 1024, "iPad Mini"),
  tablet("ipad-pro-11", "iPad Pro 11", 834, 1194, "iPad Pro 11"),
  preset("zfold6-closed", "Z Fold 6 closed", "fold", 374, 832, {
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    userAgent: ANDROID_FOLD_UA,
  }),
  preset("zfold6-open", "Z Fold 6 open", "fold", 690, 829, {
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.4,
    userAgent: ANDROID_FOLD_UA,
  }),
];

export const DEVICE_PRESET_GROUPS: ViewportGroup[] = [...VIEWPORT_GROUPS];

export function viewportSlug(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "viewport";
}

export function customViewportItem(
  name: string,
  width: number,
  height: number,
  kind: ViewportKind,
): ViewportItem {
  const slug = viewportSlug(name);
  const label = name.trim() || `${width}×${height}`;
  if (kind === "desktop") {
    return {
      slug,
      name: label,
      group: "desktop",
      width,
      height,
      isMobile: false,
      hasTouch: false,
      deviceScaleFactor: 1,
    };
  }
  if (kind === "tablet") {
    return {
      slug,
      name: label,
      group: "tablet",
      width,
      height,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      userAgent: ANDROID_TABLET_UA,
    };
  }
  return {
    slug,
    name: label,
    group: "phone",
    width,
    height,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    userAgent: ANDROID_PHONE_UA,
  };
}

function isLegacySize(value: unknown): value is { width: unknown; height: unknown } {
  return Boolean(value && typeof value === "object" && "width" in value && "height" in value && !("items" in value));
}

export function parseViewportCatalog(value: unknown): ViewportCatalog {
  if (value == null || (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)) {
    return DEFAULT_VIEWPORT_CATALOG;
  }
  if (isLegacySize(value)) {
    const width = Number(value.width);
    const height = Number(value.height);
    if (width > 0 && height > 0) {
      const item: ViewportItem = {
        ...DEFAULT_DESKTOP_ITEM,
        width,
        height,
      };
      return { active: item.slug, items: [item] };
    }
    return DEFAULT_VIEWPORT_CATALOG;
  }
  const parsed = viewportCatalogSchema.safeParse(value);
  if (!parsed.success) {
    return DEFAULT_VIEWPORT_CATALOG;
  }
  return normalizeCatalog(parsed.data);
}

function normalizeCatalog(catalog: ViewportCatalog): ViewportCatalog {
  const seen = new Set<string>();
  const items: ViewportItem[] = [];
  for (const item of catalog.items) {
    const slug = viewportSlug(item.slug || item.name);
    if (seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    items.push({ ...item, slug });
  }
  if (items.length === 0) {
    return DEFAULT_VIEWPORT_CATALOG;
  }
  const active =
    items.find((item) => item.slug.toLowerCase() === catalog.active.trim().toLowerCase())?.slug ?? items[0].slug;
  return { active, items };
}

export function mergeViewportCatalog(existing: unknown, incoming: unknown): ViewportCatalog {
  if (incoming == null) {
    return parseViewportCatalog(existing);
  }
  return parseViewportCatalog(incoming);
}

export function findViewportItem(catalog: ViewportCatalog, slug: string): ViewportItem | undefined {
  const wanted = slug.trim().toLowerCase();
  if (!wanted) {
    return undefined;
  }
  return catalog.items.find(
    (item) => item.slug.toLowerCase() === wanted || item.name.toLowerCase() === wanted,
  );
}

export function resolveRunViewport(catalogRaw: unknown, slug?: string | null): ViewportItem {
  const catalog = parseViewportCatalog(catalogRaw);
  const wanted = slug?.trim() ?? "";
  if (!wanted) {
    return findViewportItem(catalog, catalog.active) ?? catalog.items[0] ?? DEFAULT_DESKTOP_ITEM;
  }
  const found = findViewportItem(catalog, wanted);
  if (!found) {
    throw new Error(`No viewport named "${slug?.trim()}" on this product`);
  }
  return found;
}

export function cssViewport(item: ViewportItem): { width: number; height: number } {
  return { width: item.width, height: item.height };
}

export function activeViewportItem(catalogRaw: unknown): ViewportItem {
  return resolveRunViewport(catalogRaw, null);
}
