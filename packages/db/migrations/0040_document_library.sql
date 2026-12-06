ALTER TABLE "document" ALTER COLUMN "owner_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "document_collection" ALTER COLUMN "owner_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "stored_file" ALTER COLUMN "owner_id" DROP NOT NULL;