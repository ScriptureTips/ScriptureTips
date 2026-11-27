CREATE TABLE "edition_release_chapter" (
	"release_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"book" text NOT NULL,
	"chapter" integer NOT NULL,
	"verses" jsonb NOT NULL,
	CONSTRAINT "edition_release_chapter_release_id_position_pk" PRIMARY KEY("release_id","position")
);
--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "content" jsonb;--> statement-breakpoint
ALTER TABLE "edition_release_chapter" ADD CONSTRAINT "edition_release_chapter_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;