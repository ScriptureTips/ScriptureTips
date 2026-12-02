ALTER TABLE "release_checkpoint" ADD COLUMN "arrangement" jsonb;--> statement-breakpoint
ALTER TABLE "release_checkpoint" ADD COLUMN "arrangement_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "release_checkpoint" ADD COLUMN "arranged_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "release_checkpoint" ADD COLUMN "arrange_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "release_checkpoint" ADD COLUMN "arrange_error" text;