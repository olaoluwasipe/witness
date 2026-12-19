/**
 * Rewrite the English Witness generated for existing cases in the current format (When as
 * labeled lines), so Turn into steps reads every When field back.
 *
 *   pnpm --filter worker rewrite-english            # dry run: counts and one sample
 *   pnpm --filter worker rewrite-english --apply    # back up old text to a JSON file, then write
 *
 * Only generated English is touched. A case whose specPromptVersion is `parse.v1` holds prose
 * someone pasted or typed, which the app keeps as written, so it is skipped. Safe to rerun:
 * a case already in the current format is unchanged.
 */
import "../env.js";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { prisma } from "@witnessai/db";
import { casePromptSchema, parseStructuredEnglish, promptToSourceEnglish } from "@witnessai/schema";
import { scrubSecretPlaintext } from "@witnessai/schema/at-rest";

const AUTHORED_VERSION = "parse.v1";

async function main() {
  const apply = process.argv.includes("--apply");
  const cases = await prisma.case.findMany({
    where: { OR: [{ specPromptVersion: null }, { specPromptVersion: { not: AUTHORED_VERSION } }] },
    select: { id: true, title: true, sourceEnglish: true, prompt: true },
    orderBy: { createdAt: "asc" },
  });

  const changes: Array<{ id: string; title: string; before: string; after: string }> = [];
  const skipped: Array<{ id: string; title: string; reason: string }> = [];

  for (const testCase of cases) {
    const parsed = casePromptSchema.safeParse(testCase.prompt);
    if (!parsed.success) {
      skipped.push({ id: testCase.id, title: testCase.title, reason: "stored prompt is not a valid CasePrompt" });
      continue;
    }
    const prompt = parsed.data;
    // Secret values print as •••• either way; scrub any plaintext the same way saving does.
    const after = scrubSecretPlaintext(promptToSourceEnglish(prompt), prompt);
    if (after === testCase.sourceEnglish) {
      continue;
    }
    // Only write text that reads back to the same When fields.
    try {
      const back = parseStructuredEnglish(after);
      if (JSON.stringify(back.when) !== JSON.stringify(prompt.when)) {
        skipped.push({ id: testCase.id, title: testCase.title, reason: "When does not read back the same" });
        continue;
      }
    } catch (error) {
      skipped.push({
        id: testCase.id,
        title: testCase.title,
        reason: `generated English does not parse: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }
    changes.push({ id: testCase.id, title: testCase.title, before: testCase.sourceEnglish, after });
  }

  console.log(`${cases.length} cases with generated English; ${changes.length} to rewrite; ${skipped.length} skipped.`);
  for (const item of skipped) {
    console.log(`  skip ${item.id} "${item.title}": ${item.reason}`);
  }

  const sample = changes[0];
  if (sample) {
    console.log(`\nSample: "${sample.title}"\n--- before\n${sample.before}\n--- after\n${sample.after}\n`);
  }

  if (!apply) {
    console.log("Dry run. Pass --apply to write.");
    return;
  }
  if (changes.length === 0) {
    return;
  }

  const backup = resolve(process.cwd(), `case-english-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(backup, JSON.stringify(changes.map(({ id, title, before }) => ({ id, title, sourceEnglish: before })), null, 2));
  console.log(`Backed up previous English to ${backup}`);

  // updatedAt is left as-is: the case itself did not change, only its generated description.
  await prisma.$transaction(
    changes.map((item) =>
      prisma.$executeRaw`UPDATE "Case" SET "sourceEnglish" = ${item.after} WHERE id = ${item.id} AND "sourceEnglish" = ${item.before}`,
    ),
  );
  console.log(`Rewrote ${changes.length} cases.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
