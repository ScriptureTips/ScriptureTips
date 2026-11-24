CREATE TABLE "code_request" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text,
	"email_hash" text,
	"outcome" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_block" (
	"hash" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "code_request_created_idx" ON "code_request" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "code_request_ip_idx" ON "code_request" USING btree ("ip");--> statement-breakpoint
CREATE INDEX "code_request_email_idx" ON "code_request" USING btree ("email_hash");