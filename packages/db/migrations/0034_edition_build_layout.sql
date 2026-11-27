ALTER TABLE "edition_release" ALTER COLUMN "settings" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "edition" ADD COLUMN "release_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "number" integer;--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "published_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "built_settings" jsonb;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "number" integer;--> statement-breakpoint
-- Releases made before they were numbered: in the order they were made, within their edition.
UPDATE "edition_release" r SET "number" = n."number"
  FROM (
    SELECT "id", row_number() OVER (PARTITION BY "edition_id" ORDER BY "created_at", "id") AS "number"
    FROM "edition_release"
  ) n
  WHERE n."id" = r."id";--> statement-breakpoint
UPDATE "edition" e SET "release_count" = n."count"
  FROM (SELECT "edition_id", max("number") AS "count" FROM "edition_release" GROUP BY "edition_id") n
  WHERE n."edition_id" = e."id";--> statement-breakpoint
ALTER TABLE "edition_release" ALTER COLUMN "number" SET NOT NULL;--> statement-breakpoint
-- Builds published already: in the order they were published, within their release.
UPDATE "pdf_build" b SET "number" = n."number"
  FROM (
    SELECT "id", row_number() OVER (PARTITION BY "release_id" ORDER BY "published_at", "id") AS "number"
    FROM "pdf_build"
    WHERE "release_id" IS NOT NULL AND "published_at" IS NOT NULL
  ) n
  WHERE n."id" = b."id";--> statement-breakpoint
UPDATE "edition_release" r SET "published_count" = n."count"
  FROM (
    SELECT "release_id", max("number") AS "count" FROM "pdf_build"
    WHERE "number" IS NOT NULL GROUP BY "release_id"
  ) n
  WHERE n."release_id" = r."id";--> statement-breakpoint
-- Every release's build so far was built with the settings it holds.
UPDATE "pdf_build" SET "built_settings" = "settings" WHERE "release_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "edition_release_number_uq" ON "edition_release" USING btree ("edition_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "pdf_build_release_number_uq" ON "pdf_build" USING btree ("release_id","number");
