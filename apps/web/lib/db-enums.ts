/**
 * Compile-time checks that the app's own value lists match the database enums in
 * packages/db/prisma/schema.prisma. Adding a value to one side without the other fails
 * `pnpm typecheck`; nothing here runs.
 */
import type * as Db from "@witnessai/db";
import type { ArtifactKind, RunStatus } from "@witnessai/schema";
import type { Role } from "@/lib/auth";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

export type RolesMatchDb = Assert<Same<Role, Db.Role>>;
export type RunStatusesMatchDb = Assert<Same<RunStatus, Db.RunStatus>>;
export type ArtifactKindsMatchDb = Assert<Same<ArtifactKind, Db.ArtifactKind>>;
