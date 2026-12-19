-- Explorer filter columns on Case, filled by a trigger from prompt/title/sourceEnglish so every
-- writer (API, worker, scripts, raw SQL) keeps them in step. Additive only.
-- AlterTable
ALTER TABLE "Case" ADD COLUMN     "category" TEXT,
ADD COLUMN     "folder" TEXT,
ADD COLUMN     "persona" TEXT NOT NULL DEFAULT 'anonymous visitor',
ADD COLUMN     "searchText" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "severity" TEXT;


-- Mirrors caseFolderName / casePersonaLabel in apps/web/components/workbench/helpers.ts.
CREATE OR REPLACE FUNCTION case_index_columns() RETURNS trigger AS $$
DECLARE
  w jsonb := COALESCE(NEW."prompt"->'when', '{}'::jsonb);
  persona text := NULLIF(btrim(w->>'persona'), '');
BEGIN
  NEW."folder" := NULLIF(btrim(w->>'folder'), '');
  NEW."persona" := CASE
    WHEN persona IS NULL OR lower(persona) IN ('anonymous', 'anonymous visitor') THEN 'anonymous visitor'
    ELSE persona
  END;
  NEW."severity" := NULLIF(btrim(w->>'severity'), '');
  NEW."category" := NULLIF(btrim(w->>'category'), '');
  NEW."searchText" := lower(concat_ws(' ', NEW."title", NEW."sourceEnglish", NEW."folder", NEW."severity", NEW."category"));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER case_index_columns
  BEFORE INSERT OR UPDATE OF "prompt", "title", "sourceEnglish" ON "Case"
  FOR EACH ROW EXECUTE FUNCTION case_index_columns();

-- Backfill existing rows through the trigger.
UPDATE "Case" SET "prompt" = "prompt";
