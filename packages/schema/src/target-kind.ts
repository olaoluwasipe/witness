import { z } from "zod";

export const TARGET_KIND_GROUPS = ["common", "form", "text", "structure", "relative"] as const;

export type TargetKindGroup = (typeof TARGET_KIND_GROUPS)[number];

type KindDef = {
  readonly id: string;
  readonly label: string;
  readonly group: TargetKindGroup;
  readonly aliases: readonly string[];
  readonly css?: string;
  readonly roles?: readonly string[];
  readonly headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  readonly relative?: "parent" | "child";
  readonly labeled?: boolean;
  readonly placeholder?: boolean;
  readonly alt?: boolean;
};

export const TARGET_KIND_DEFS = [
  { id: "any", label: "Any", group: "common", aliases: [] },
  { id: "text", label: "Visible text", group: "common", aliases: [] },
  {
    id: "placeholder",
    label: "Placeholder",
    group: "common",
    aliases: ["ph"],
    placeholder: true,
  },
  {
    id: "button",
    label: "Button",
    group: "common",
    aliases: [],
    css: 'button, [role="button"], input[type="submit"], input[type="button"]',
    roles: ["button", "menuitem"],
    labeled: true,
  },
  {
    id: "link",
    label: "Link",
    group: "common",
    aliases: ["a", "anchor"],
    css: 'a, [role="link"]',
    roles: ["link"],
  },
  {
    id: "input",
    label: "Input",
    group: "common",
    aliases: ["field"],
    css: 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="file"])',
    roles: ["textbox", "searchbox"],
    labeled: true,
    placeholder: true,
  },
  {
    id: "select",
    label: "Select",
    group: "common",
    aliases: ["dropdown"],
    css: 'select, [role="combobox"]',
    roles: ["combobox"],
    labeled: true,
  },
  {
    id: "textbox",
    label: "Textbox",
    group: "form",
    aliases: [],
    css: 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]',
    roles: ["textbox", "searchbox"],
    labeled: true,
    placeholder: true,
  },
  {
    id: "textarea",
    label: "Textarea",
    group: "form",
    aliases: [],
    css: "textarea",
    roles: ["textbox"],
    labeled: true,
    placeholder: true,
  },
  {
    id: "searchbox",
    label: "Search box",
    group: "form",
    aliases: ["search"],
    css: 'input[type="search"], [role="searchbox"]',
    roles: ["searchbox"],
    labeled: true,
    placeholder: true,
  },
  {
    id: "combobox",
    label: "Combobox",
    group: "form",
    aliases: [],
    css: '[role="combobox"], select',
    roles: ["combobox"],
    labeled: true,
  },
  {
    id: "checkbox",
    label: "Checkbox",
    group: "form",
    aliases: ["check"],
    css: 'input[type="checkbox"], [role="checkbox"]',
    roles: ["checkbox"],
    labeled: true,
  },
  {
    id: "radio",
    label: "Radio",
    group: "form",
    aliases: [],
    css: 'input[type="radio"], [role="radio"]',
    roles: ["radio"],
    labeled: true,
  },
  {
    id: "switch",
    label: "Switch",
    group: "form",
    aliases: ["toggle"],
    css: '[role="switch"]',
    roles: ["switch"],
    labeled: true,
  },
  {
    id: "file",
    label: "File",
    group: "form",
    aliases: ["upload"],
    css: 'input[type="file"]',
    labeled: true,
  },
  {
    id: "option",
    label: "Option",
    group: "form",
    aliases: [],
    css: 'option, [role="option"]',
    roles: ["option"],
  },
  {
    id: "listbox",
    label: "Listbox",
    group: "form",
    aliases: [],
    css: '[role="listbox"], select[multiple]',
    roles: ["listbox"],
    labeled: true,
  },
  {
    id: "label",
    label: "Label",
    group: "form",
    aliases: [],
    css: "label",
  },
  {
    id: "heading",
    label: "Heading",
    group: "text",
    aliases: [],
    css: 'h1, h2, h3, h4, h5, h6, [role="heading"]',
    roles: ["heading"],
  },
  { id: "h1", label: "Heading 1", group: "text", aliases: ["heading1"], css: "h1", roles: ["heading"], headingLevel: 1 },
  { id: "h2", label: "Heading 2", group: "text", aliases: ["heading2"], css: "h2", roles: ["heading"], headingLevel: 2 },
  { id: "h3", label: "Heading 3", group: "text", aliases: ["heading3"], css: "h3", roles: ["heading"], headingLevel: 3 },
  { id: "h4", label: "Heading 4", group: "text", aliases: ["heading4"], css: "h4", roles: ["heading"], headingLevel: 4 },
  { id: "h5", label: "Heading 5", group: "text", aliases: ["heading5"], css: "h5", roles: ["heading"], headingLevel: 5 },
  { id: "h6", label: "Heading 6", group: "text", aliases: ["heading6"], css: "h6", roles: ["heading"], headingLevel: 6 },
  {
    id: "paragraph",
    label: "Paragraph",
    group: "text",
    aliases: ["p"],
    css: "p",
    roles: ["paragraph"],
  },
  {
    id: "code",
    label: "Code",
    group: "text",
    aliases: ["pre"],
    css: "code, pre",
    roles: ["code"],
  },
  {
    id: "image",
    label: "Image",
    group: "structure",
    aliases: ["img", "picture"],
    css: 'img, [role="img"]',
    roles: ["img"],
    alt: true,
  },
  {
    id: "list",
    label: "List",
    group: "structure",
    aliases: ["ul", "ol"],
    css: 'ul, ol, [role="list"]',
    roles: ["list"],
  },
  {
    id: "item",
    label: "List item",
    group: "structure",
    aliases: ["li", "listitem"],
    css: 'li, [role="listitem"]',
    roles: ["listitem"],
  },
  {
    id: "table",
    label: "Table",
    group: "structure",
    aliases: [],
    css: 'table, [role="table"], [role="grid"]',
    roles: ["table", "grid"],
  },
  {
    id: "dialog",
    label: "Dialog",
    group: "structure",
    aliases: ["modal"],
    css: 'dialog, [role="dialog"], [role="alertdialog"]',
    roles: ["dialog", "alertdialog"],
  },
  {
    id: "form",
    label: "Form",
    group: "structure",
    aliases: [],
    css: "form",
    roles: ["form"],
  },
  {
    id: "navigation",
    label: "Navigation",
    group: "structure",
    aliases: ["nav"],
    css: 'nav, [role="navigation"]',
    roles: ["navigation"],
  },
  {
    id: "tab",
    label: "Tab",
    group: "structure",
    aliases: [],
    css: '[role="tab"]',
    roles: ["tab"],
  },
  {
    id: "parent",
    label: "Parent",
    group: "relative",
    aliases: ["ancestor"],
    relative: "parent",
  },
  {
    id: "child",
    label: "Child",
    group: "relative",
    aliases: ["children"],
    relative: "child",
  },
] as const satisfies readonly KindDef[];

export type TargetKind = (typeof TARGET_KIND_DEFS)[number]["id"];

export type TargetKindDef = KindDef & { readonly id: TargetKind };

export const TARGET_KINDS = TARGET_KIND_DEFS.map((def) => def.id) as [TargetKind, ...TargetKind[]];

export const targetKindSchema = z.enum(TARGET_KINDS);

const BY_ID = new Map<string, TargetKindDef>(
  TARGET_KIND_DEFS.map((def) => [def.id, def]),
);

const BY_ALIAS = new Map<string, TargetKind>();
for (const def of TARGET_KIND_DEFS) {
  BY_ALIAS.set(def.id, def.id);
  for (const alias of def.aliases) {
    BY_ALIAS.set(alias, def.id);
  }
}

/**
 * Whether a check's target is a CSS selector rather than text: `#id`, `.class`, `[attr]`, `*`, or a
 * Playwright `>>` chain. `.000000Z` is text, since a class or id can't start with a digit.
 */
export function looksLikeCssSelector(target: string): boolean {
  return /^(?:[#.]-?[A-Za-z_\\]|\[[A-Za-z_]|\*)/.test(target) || target.includes(">>");
}

export function targetKindDef(kind: TargetKind): TargetKindDef {
  const def = BY_ID.get(kind);
  if (!def) {
    throw new Error(`Unknown target kind "${kind}"`);
  }
  return def;
}

export function parseTargetKind(value: string | undefined): TargetKind | undefined {
  if (!value) {
    return undefined;
  }
  return BY_ALIAS.get(value.trim().toLowerCase());
}

export function splitTargetKind(rest: string): { rest: string; as?: TargetKind } {
  const match = rest.match(/\s+as\s+([a-z][\w-]*)\s*(?==|$)/i);
  const token = match?.[1];
  if (!match || match.index === undefined || !token) {
    return { rest };
  }
  const kind = parseTargetKind(token);
  if (!kind) {
    return { rest };
  }
  const before = rest.slice(0, match.index).trim();
  const after = rest.slice(match.index + match[0].length).trim();
  const next = [before, after].filter(Boolean).join(" ");
  return kind === "any" ? { rest: next } : { rest: next, as: kind };
}
