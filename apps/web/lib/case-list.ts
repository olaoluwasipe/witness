import { prisma, Prisma } from "@witnessai/db";

/**
 * Server-side explorer list: search, filters, folder facets, and keyset pages over a product's
 * cases. Filters read the Case columns the case_index_columns trigger keeps in step with the
 * prompt, so no prompt JSON is loaded or sent until a case is opened.
 */

export const CASE_PAGE_DEFAULT = 100;
export const CASE_PAGE_MAX = 200;
/** Batches run at most 100; ids beyond this are counted but not returned. */
export const CASE_IDS_MAX = 500;
const CASE_RUN_HISTORY = 8;

export type CaseListFilters = {
  /** Only these cases (at most 100), still subject to the other filters. */
  ids?: string[];
  q: string;
  persona: string;
  severity: string;
  category: string;
};

/** undefined: every folder; null: cases without a folder; string: that folder (any case). */
export type FolderScope = string | null | undefined;

const RUN_SUMMARY = { id: true, status: true, createdAt: true, attempt: true, retryOfId: true } as const;

export function readCaseListParams(params: URLSearchParams) {
  const text = (name: string) => (params.get(name) ?? "").trim().toLowerCase().slice(0, 200);
  const filters: CaseListFilters = {
    q: text("q"),
    persona: text("persona"),
    severity: text("severity"),
    category: text("category"),
    ids: (params.get("ids") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .slice(0, 100),
  };
  const folder: FolderScope = params.has("ungrouped")
    ? null
    : params.has("folder")
      ? (params.get("folder") ?? "").trim().toLowerCase().slice(0, 200) || null
      : undefined;
  const limitRaw = Number(params.get("limit") ?? CASE_PAGE_DEFAULT);
  const limit = Number.isFinite(limitRaw) ? Math.min(CASE_PAGE_MAX, Math.max(1, Math.floor(limitRaw))) : CASE_PAGE_DEFAULT;
  return {
    filters,
    folder,
    untested: params.get("untested") === "1",
    cursor: params.get("cursor"),
    limit,
  };
}

export function hasFilters(filters: CaseListFilters) {
  return Boolean(filters.q || filters.persona || filters.severity || filters.category);
}

/** The latest run (a retry counts as the latest) did not pass, or the case never ran. */
const UNTESTED = Prisma.sql`COALESCE((
  SELECT r."status"::text FROM "Run" r WHERE r."caseId" = c."id" ORDER BY r."createdAt" DESC LIMIT 1
), '') <> 'passed'`;

function whereSql(targetId: string, filters: CaseListFilters, folder: FolderScope, untested = false) {
  const parts: Prisma.Sql[] = [Prisma.sql`c."targetId" = ${targetId}`];
  // strpos, not LIKE: a search for "50%" or "a_b" means those characters.
  if (filters.ids?.length) parts.push(Prisma.sql`c."id" IN (${Prisma.join(filters.ids)})`);
  if (filters.q) parts.push(Prisma.sql`strpos(c."searchText", ${filters.q}) > 0`);
  if (filters.persona) parts.push(Prisma.sql`lower(c."persona") = ${filters.persona}`);
  if (filters.severity) parts.push(Prisma.sql`lower(c."severity") = ${filters.severity}`);
  if (filters.category) parts.push(Prisma.sql`lower(c."category") = ${filters.category}`);
  if (folder === null) parts.push(Prisma.sql`c."folder" IS NULL`);
  if (typeof folder === "string") parts.push(Prisma.sql`lower(c."folder") = ${folder}`);
  if (untested) parts.push(UNTESTED);
  return Prisma.join(parts, " AND ");
}

function encodeCursor(row: { createdAt: Date; id: string }) {
  return Buffer.from(JSON.stringify([row.createdAt.toISOString(), row.id])).toString("base64url");
}

function decodeCursor(cursor: string | null) {
  if (!cursor) return null;
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [string, string];
    const createdAt = new Date(at);
    if (Number.isNaN(createdAt.getTime()) || typeof id !== "string") return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

export class CaseListError extends Error {}

/** One page of explorer rows, oldest first (the order cases were added). */
export async function listCasePage(input: {
  targetId: string;
  filters: CaseListFilters;
  folder: FolderScope;
  untested?: boolean;
  cursor: string | null;
  limit: number;
}) {
  const after = decodeCursor(input.cursor);
  if (input.cursor && !after) {
    throw new CaseListError("Invalid cursor");
  }
  const keyset = after ? Prisma.sql`AND (c."createdAt", c."id") > (${after.createdAt}, ${after.id})` : Prisma.empty;
  const rows = await prisma.$queryRaw<Array<{ id: string; createdAt: Date }>>`
    SELECT c."id", c."createdAt" FROM "Case" c
    WHERE ${whereSql(input.targetId, input.filters, input.folder, input.untested)} ${keyset}
    ORDER BY c."createdAt" ASC, c."id" ASC
    LIMIT ${input.limit + 1}`;
  const page = rows.slice(0, input.limit);
  const found = await prisma.case.findMany({
    where: { id: { in: page.map((row) => row.id) } },
    select: {
      id: true,
      title: true,
      status: true,
      externalId: true,
      folder: true,
      persona: true,
      severity: true,
      category: true,
      createdAt: true,
      updatedAt: true,
      runs: { orderBy: { createdAt: "desc" }, take: CASE_RUN_HISTORY, select: RUN_SUMMARY },
    },
  });
  const byId = new Map(found.map((item) => [item.id, item]));
  const last = page[page.length - 1];
  return {
    cases: page.map((row) => byId.get(row.id)).filter((item) => item !== undefined),
    nextCursor: rows.length > input.limit && last ? encodeCursor(last) : null,
  };
}

/**
 * Counts for the explorer: folders (with matching-case counts, in first-added spelling), the
 * ungrouped count, filter options from every case, and the untested count for "Run untested".
 */
export async function caseFacets(targetId: string, filters: CaseListFilters) {
  const all: CaseListFilters = { q: "", persona: "", severity: "", category: "" };
  const [folderRows, allFolderRows, options, totals] = await Promise.all([
    prisma.$queryRaw<Array<{ name: string | null; count: bigint }>>`
      SELECT (array_agg(c."folder" ORDER BY c."createdAt", c."id"))[1] AS name, count(*) AS count
      FROM "Case" c WHERE ${whereSql(targetId, filters, undefined)}
      GROUP BY lower(c."folder")`,
    prisma.$queryRaw<Array<{ name: string }>>`
      SELECT (array_agg(c."folder" ORDER BY c."createdAt", c."id"))[1] AS name
      FROM "Case" c WHERE ${whereSql(targetId, all, undefined)} AND c."folder" IS NOT NULL
      GROUP BY lower(c."folder")`,
    prisma.$queryRaw<Array<{ kind: string; name: string }>>`
      SELECT 'persona' AS kind, (array_agg(c."persona" ORDER BY c."createdAt", c."id"))[1] AS name
      FROM "Case" c WHERE c."targetId" = ${targetId} GROUP BY lower(c."persona")
      UNION ALL
      SELECT 'category', (array_agg(c."category" ORDER BY c."createdAt", c."id"))[1]
      FROM "Case" c WHERE c."targetId" = ${targetId} AND c."category" IS NOT NULL GROUP BY lower(c."category")`,
    prisma.$queryRaw<Array<{ total: bigint; untested: bigint; ran: bigint }>>`
      SELECT count(*) AS total, count(*) FILTER (WHERE ${UNTESTED}) AS untested,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Run" r WHERE r."caseId" = c."id")) AS ran
      FROM "Case" c WHERE c."targetId" = ${targetId}`,
  ]);
  const byName = (a: string, b: string) => a.localeCompare(b);
  const folders = folderRows
    .filter((row): row is { name: string; count: bigint } => row.name !== null)
    .map((row) => ({ name: row.name, count: Number(row.count) }))
    .sort((a, b) => byName(a.name, b.name));
  const ungrouped = Number(folderRows.find((row) => row.name === null)?.count ?? 0);
  return {
    total: Number(totals[0]?.total ?? 0),
    untested: Number(totals[0]?.untested ?? 0),
    ran: Number(totals[0]?.ran ?? 0),
    matching: folders.reduce((sum, folder) => sum + folder.count, ungrouped),
    folders,
    ungrouped,
    allFolders: allFolderRows.map((row) => row.name).sort(byName),
    personas: options.filter((row) => row.kind === "persona").map((row) => row.name).sort(byName),
    categories: options.filter((row) => row.kind === "category").map((row) => row.name).sort(byName),
  };
}

/** Case ids for a batch: the same filters and folder scope as the explorer, oldest first. */
export async function listCaseIds(input: {
  targetId: string;
  filters: CaseListFilters;
  folder: FolderScope;
  untested: boolean;
}) {
  const rows = await prisma.$queryRaw<Array<{ id: string; total: bigint }>>`
    SELECT c."id", count(*) OVER () AS total FROM "Case" c
    WHERE ${whereSql(input.targetId, input.filters, input.folder, input.untested)}
    ORDER BY c."createdAt" ASC, c."id" ASC
    LIMIT ${CASE_IDS_MAX}`;
  return { ids: rows.map((row) => row.id), total: Number(rows[0]?.total ?? 0) };
}

/** Titles containing some text, for picking a free "(copy n)" name when duplicating. */
export async function caseTitlesLike(targetId: string, text: string) {
  const needle = text.trim().toLowerCase().slice(0, 200);
  const rows = await prisma.$queryRaw<Array<{ title: string }>>`
    SELECT c."title" FROM "Case" c
    WHERE c."targetId" = ${targetId} AND strpos(lower(c."title"), ${needle}) > 0
    LIMIT 1000`;
  return rows.map((row) => row.title);
}
