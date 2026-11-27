CREATE TABLE "pdf_build_run" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pdf_build" DROP CONSTRAINT "pdf_build_release_id_edition_release_id_fk";
--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pdf_build_run" ADD CONSTRAINT "pdf_build_run_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pdf_build_run_user_idx" ON "pdf_build_run" USING btree ("user_id","requested_at");--> statement-breakpoint
ALTER TABLE "pdf_build" ADD CONSTRAINT "pdf_build_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;