-- One build per release (book-designer.md §8): a release has one set of print settings, one
-- full PDF build and one arrangement of it, kept on the release; checkpoints and page design
-- versions are gone. A draft keeps the settings and print settings of its latest checkpoint, so it
-- opens as it was; its builds, previews, arrangements and page designs aren't kept, and it's built
-- again. A published release keeps its published checkpoint's settings and build (its PDFs stay
-- in the file store under that checkpoint's ID until they're moved to the release's). PDF jobs
-- are transient: the queue is emptied.
DELETE FROM "pdf_job";
--> statement-breakpoint
CREATE TABLE "release_preview" (
	"release_id" uuid NOT NULL,
	"book" text NOT NULL,
	"boost" boolean NOT NULL,
	"first" text NOT NULL,
	"status" text NOT NULL,
	"pages" integer,
	"images" integer,
	"error" text,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "release_preview_release_id_book_boost_first_pk" PRIMARY KEY("release_id","book","boost","first")
);
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "settings" jsonb;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "print" jsonb;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "built_settings" jsonb;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "build_status" text DEFAULT 'none' NOT NULL;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "pages" integer;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "spine" real;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "renderer" text;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "inner_margin" real;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "text_binding" text;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "build_error" text;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "build_requested_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "built_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "downloaded_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "arrangement" jsonb;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "arrangement_revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "arranged_revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "design_width" real;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "moved" jsonb;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "arrange_status" text DEFAULT 'none' NOT NULL;
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "arrange_error" text;
--> statement-breakpoint
ALTER TABLE "pdf_job" ADD COLUMN "release_id" uuid NOT NULL;
--> statement-breakpoint
ALTER TABLE "release_preview" ADD CONSTRAINT "release_preview_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "release_preview" ADD CONSTRAINT "release_preview_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "release_preview_user_idx" ON "release_preview" USING btree ("requested_by","status");
--> statement-breakpoint
ALTER TABLE "pdf_job" ADD CONSTRAINT "pdf_job_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
UPDATE "edition_release" r
SET "settings" = c."settings", "print" = c."print"
FROM (
  SELECT DISTINCT ON ("release_id") "release_id", "settings", "print"
  FROM "release_checkpoint"
  ORDER BY "release_id", "created_at" DESC
) c
WHERE c."release_id" = r."id" AND r."published_at" IS NULL;
--> statement-breakpoint
UPDATE "edition_release" r
SET "settings" = c."settings",
  "print" = c."print",
  "built_settings" = jsonb_set(c."settings", '{format}', (c."settings" -> 'format') || COALESCE(c."print", '{}'::jsonb)),
  "build_status" = c."status",
  "pages" = c."pages",
  "spine" = c."spine",
  "renderer" = c."renderer",
  "inner_margin" = c."inner_margin",
  "text_binding" = c."text_binding",
  "build_requested_at" = c."build_requested_at",
  "built_at" = c."built_at",
  "downloaded_at" = c."downloaded_at"
FROM "release_checkpoint" c
WHERE c."id" = r."checkpoint_id" AND r."published_at" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "edition_release" DROP CONSTRAINT "edition_release_checkpoint_id_release_checkpoint_id_fk";
--> statement-breakpoint
ALTER TABLE "pdf_job" DROP CONSTRAINT "pdf_job_checkpoint_id_release_checkpoint_id_fk";
--> statement-breakpoint
ALTER TABLE "edition_release" DROP COLUMN "checkpoint_id";
--> statement-breakpoint
ALTER TABLE "pdf_job" DROP COLUMN "checkpoint_id";
--> statement-breakpoint
ALTER TABLE "checkpoint_preview" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "page_design" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "page_design_version" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "release_checkpoint" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "checkpoint_preview" CASCADE;
--> statement-breakpoint
DROP TABLE "page_design" CASCADE;
--> statement-breakpoint
DROP TABLE "page_design_version" CASCADE;
--> statement-breakpoint
DROP TABLE "release_checkpoint" CASCADE;
