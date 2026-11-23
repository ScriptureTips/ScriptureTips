ALTER TABLE "edition" ADD COLUMN "bleed" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pdf_build" ADD COLUMN "inner_margin" real;