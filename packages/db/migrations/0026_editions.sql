CREATE TABLE "edition" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"compilation_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"width" real NOT NULL,
	"height" real NOT NULL,
	"binding" text NOT NULL,
	"caliper" real NOT NULL,
	"color" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "edition_id" uuid;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "rerun_of" uuid;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "renderer" text;--> statement-breakpoint
ALTER TABLE "edition" ADD CONSTRAINT "edition_compilation_id_compilation_id_fk" FOREIGN KEY ("compilation_id") REFERENCES "public"."compilation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition" ADD CONSTRAINT "edition_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "edition_title_uq" ON "edition" USING btree ("compilation_id","title");--> statement-breakpoint
ALTER TABLE "pdf_build" ADD CONSTRAINT "pdf_build_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pdf_build_edition_idx" ON "pdf_build" USING btree ("edition_id","requested_at");
--> statement-breakpoint
-- Builds made before editions existed: each compilation that has any gets a "Standard" edition
-- in the format they were built in (152 x 229 mm, perfect-bound, black and white), and its
-- builds move into it.
INSERT INTO "edition" ("compilation_id", "owner_id", "title", "width", "height", "binding", "caliper", "color")
SELECT c."id", c."owner_id", 'Standard', 152, 229, 'perfect', 0.0399, false
FROM "compilation" c
WHERE EXISTS (SELECT 1 FROM "pdf_build" b WHERE b."compilation_id" = c."id");--> statement-breakpoint
UPDATE "pdf_build" b SET "edition_id" = e."id" FROM "edition" e WHERE e."compilation_id" = b."compilation_id";--> statement-breakpoint
ALTER TABLE "pdf_build" ALTER COLUMN "edition_id" SET NOT NULL;
