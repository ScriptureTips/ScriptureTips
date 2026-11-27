ALTER TABLE "pdf_build" ADD COLUMN "release_id" uuid;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "settings" jsonb;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD CONSTRAINT "pdf_build_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pdf_build_release_idx" ON "pdf_build" USING btree ("release_id","requested_at");