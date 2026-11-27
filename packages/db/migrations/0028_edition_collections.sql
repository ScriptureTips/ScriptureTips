CREATE TABLE "edition_collection" (
	"edition_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edition_collection_edition_id_collection_id_pk" PRIMARY KEY("edition_id","collection_id")
);
--> statement-breakpoint
ALTER TABLE "edition_collection" ADD CONSTRAINT "edition_collection_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition_collection" ADD CONSTRAINT "edition_collection_collection_id_annotation_collection_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."annotation_collection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "edition_collection_collection_idx" ON "edition_collection" USING btree ("collection_id");