-- Editions made before editions came with their first release, and the choices kept for making
-- it, go (owner's decision, 2026-12-04: production had no editions). An edition that never got a
-- release is deleted; one with releases keeps them, as they hold their own copy.
DELETE FROM "edition" WHERE NOT EXISTS (
  SELECT 1 FROM "edition_release" WHERE "edition_release"."edition_id" = "edition"."id"
);--> statement-breakpoint
DROP TABLE "edition_collection" CASCADE;--> statement-breakpoint
DROP TABLE "edition_translator_notes" CASCADE;