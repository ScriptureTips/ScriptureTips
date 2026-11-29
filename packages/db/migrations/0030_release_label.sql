ALTER TABLE "edition_release" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "edition_release" ADD COLUMN "page" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "edition_release_label_uq" ON "edition_release" USING btree ("edition_id",lower("label"));