import { type CasePrompt, type RedactedLoginCatalog, type ViewportCatalog } from "@witnessai/schema";

export type RunSummary = {
  id: string;
  status: string;
  createdAt: string;
  /** 1 for a first try; higher for a suite run's automatic retry. */
  attempt?: number;
  retryOfId?: string | null;
};

/** An explorer row from GET /api/targets/:id/cases: no prompt or English until opened. */
export type ProductCase = {
  id: string;
  title: string;
  status: string;
  externalId: string | null;
  folder: string | null;
  persona: string;
  severity: string | null;
  category: string | null;
  createdAt: string;
  runs: RunSummary[];
};

/** The open case, from GET /api/cases/:id. */
export type CaseDetail = {
  id: string;
  title: string;
  folder: string | null;
  prompt: CasePrompt;
  sourceEnglish: string;
};

/** GET /api/targets/:id/cases?view=facets */
export type CaseFacets = {
  total: number;
  /** Latest run didn't pass (or never ran): what "Run untested" runs. */
  untested: number;
  /** Cases that have run at least once. */
  ran: number;
  matching: number;
  folders: Array<{ name: string; count: number }>;
  ungrouped: number;
  allFolders: string[];
  personas: string[];
  categories: string[];
};

export type Product = {
  id: string;
  name: string;
  baseUrl: string;
  loginRecipe: RedactedLoginCatalog | null;
  viewport: ViewportCatalog;
  showCursor: boolean;
  /** Days finished runs keep their videos and screenshots; null keeps them for good. */
  keepRunFilesDays?: number | null;
  folderOrder?: string[];
  /** Admins only: whether CI suite results go to Slack (the webhook itself stays on the server). */
  slack?: { configured: boolean; notify: "failures" | "all" };
  role?: string;
  canRun?: boolean;
  canEdit?: boolean;
  canManage?: boolean;
};

export type Step = {
  id: string;
  index: number;
  intent: string | null;
  actionType: string;
  selector: string | null;
  url: string | null;
  ok: boolean;
  error: string | null;
  screenshotArtifactId: string | null;
  /** Near matches on the page when the target was not found. */
  suggestions?: Array<{ target: string; kind: string; score: number }> | null;
};

export type Artifact = {
  id: string;
  kind: string;
  url: string;
};

export type ConsoleError = {
  level?: string;
  text: string;
  timestamp?: string;
  url?: string | null;
};

export type NetworkFailure = {
  url: string;
  status: number | null;
  method: string;
  timestamp?: string;
};

export type Run = {
  id: string;
  caseId: string | null;
  status: string;
  problemNote: string | null;
  failingStepIndex: number | null;
  consoleErrors: ConsoleError[] | null;
  networkFailures: NetworkFailure[] | null;
  /** Set when the video and screenshots were deleted under the product's keep-files setting. */
  filesRemovedAt?: string | null;
  steps: Step[];
  artifacts: Artifact[];
};

export type Selection =
  | { kind: "case"; caseId: string }
  | { kind: "run"; caseId: string; runId: string }
  | { kind: "step"; caseId: string; runId: string; stepId: string }
  | { kind: "new-case" };

export type EditorTab = "case" | "browser" | "video";

export type BatchItem = { caseId: string; runId: string; status: string };

/** A queue of runs started together. suiteRunId: the server-side batch (resumable, stoppable). */
export type Batch = { items: BatchItem[]; stopped: boolean; suiteRunId?: string };
