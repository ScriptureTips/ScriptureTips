-- pdf_build (v1.3.0) gives way to releases' checkpoints. Production had accounts from v1.3.1, but no
-- PDF worker, so a build there was never made; the owner found the table empty before v1.4.0.
-- Where a build exists, this stops the migration, changing nothing. (The inner query is only
-- planned when the table is there.)
DO $$ BEGIN
  IF to_regclass('public.pdf_build') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM "pdf_build") THEN
      RAISE EXCEPTION 'pdf_build has rows: move or remove them before this migration';
    END IF;
  END IF;
END $$;--> statement-breakpoint
CREATE TABLE "checkpoint_preview" (
	"checkpoint_id" uuid NOT NULL,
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
	CONSTRAINT "checkpoint_preview_checkpoint_id_book_boost_first_pk" PRIMARY KEY("checkpoint_id","book","boost","first")
);
--> statement-breakpoint
CREATE TABLE "edition" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"compilation_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"published_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "edition_collection" (
	"edition_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edition_collection_edition_id_collection_id_pk" PRIMARY KEY("edition_id","collection_id")
);
--> statement-breakpoint
CREATE TABLE "edition_release" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"edition_id" uuid NOT NULL,
	"content" jsonb NOT NULL,
	"version" integer,
	"name" text,
	"declaration" integer,
	"declared_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"checkpoint_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "edition_release_chapter" (
	"release_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"book" text NOT NULL,
	"chapter" integer NOT NULL,
	"verses" jsonb NOT NULL,
	CONSTRAINT "edition_release_chapter_release_id_position_pk" PRIMARY KEY("release_id","position")
);
--> statement-breakpoint
CREATE TABLE "edition_translator_notes" (
	"edition_id" uuid NOT NULL,
	"translation_id" uuid NOT NULL,
	"included" boolean NOT NULL,
	CONSTRAINT "edition_translator_notes_edition_id_translation_id_pk" PRIMARY KEY("edition_id","translation_id")
);
--> statement-breakpoint
CREATE TABLE "pdf_build_run" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "release_checkpoint" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"release_id" uuid NOT NULL,
	"settings" jsonb NOT NULL,
	"key" text NOT NULL,
	"status" text DEFAULT 'none' NOT NULL,
	"pages" integer,
	"spine" real,
	"renderer" text,
	"inner_margin" real,
	"error" text,
	"build_requested_at" timestamp with time zone,
	"built_at" timestamp with time zone,
	"downloaded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP TABLE IF EXISTS "pdf_build" CASCADE;--> statement-breakpoint
ALTER TABLE "checkpoint_preview" ADD CONSTRAINT "checkpoint_preview_checkpoint_id_release_checkpoint_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."release_checkpoint"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoint_preview" ADD CONSTRAINT "checkpoint_preview_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition" ADD CONSTRAINT "edition_compilation_id_compilation_id_fk" FOREIGN KEY ("compilation_id") REFERENCES "public"."compilation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition" ADD CONSTRAINT "edition_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_collection" ADD CONSTRAINT "edition_collection_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_collection" ADD CONSTRAINT "edition_collection_collection_id_annotation_collection_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."annotation_collection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_release" ADD CONSTRAINT "edition_release_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_release" ADD CONSTRAINT "edition_release_checkpoint_id_release_checkpoint_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."release_checkpoint"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_release_chapter" ADD CONSTRAINT "edition_release_chapter_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_translator_notes" ADD CONSTRAINT "edition_translator_notes_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_translator_notes" ADD CONSTRAINT "edition_translator_notes_translation_id_translation_id_fk" FOREIGN KEY ("translation_id") REFERENCES "public"."translation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdf_build_run" ADD CONSTRAINT "pdf_build_run_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_checkpoint" ADD CONSTRAINT "release_checkpoint_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checkpoint_preview_user_idx" ON "checkpoint_preview" USING btree ("requested_by","status");--> statement-breakpoint
CREATE INDEX "edition_owner_idx" ON "edition" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "edition_collection_collection_idx" ON "edition_collection" USING btree ("collection_id");--> statement-breakpoint
CREATE INDEX "edition_release_edition_idx" ON "edition_release" USING btree ("edition_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "edition_release_version_uq" ON "edition_release" USING btree ("edition_id","version");--> statement-breakpoint
CREATE INDEX "pdf_build_run_user_idx" ON "pdf_build_run" USING btree ("user_id","requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "release_checkpoint_key_uq" ON "release_checkpoint" USING btree ("release_id","key");--> statement-breakpoint
CREATE INDEX "release_checkpoint_release_idx" ON "release_checkpoint" USING btree ("release_id","created_at");