ALTER TABLE "edition" DROP CONSTRAINT "edition_compilation_id_compilation_id_fk";
--> statement-breakpoint
ALTER TABLE "edition" ALTER COLUMN "compilation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "edition" ADD CONSTRAINT "edition_compilation_id_compilation_id_fk" FOREIGN KEY ("compilation_id") REFERENCES "public"."compilation"("id") ON DELETE set null ON UPDATE no action;