CREATE TABLE "edition_translator_notes" (
	"edition_id" uuid NOT NULL,
	"translation_id" uuid NOT NULL,
	"included" boolean NOT NULL,
	CONSTRAINT "edition_translator_notes_edition_id_translation_id_pk" PRIMARY KEY("edition_id","translation_id")
);
--> statement-breakpoint
ALTER TABLE "edition_translator_notes" ADD CONSTRAINT "edition_translator_notes_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_translator_notes" ADD CONSTRAINT "edition_translator_notes_translation_id_translation_id_fk" FOREIGN KEY ("translation_id") REFERENCES "public"."translation"("id") ON DELETE cascade ON UPDATE no action;