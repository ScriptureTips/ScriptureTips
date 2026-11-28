CREATE TABLE "pdf_job" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"checkpoint_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"worker_id" uuid,
	"attempt" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"result" jsonb,
	"error" text,
	"files" jsonb,
	"uploaded" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pdf_worker" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"token_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"format" text,
	"version" text,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "pdf_worker_token_id_unique" UNIQUE("token_id")
);
--> statement-breakpoint
ALTER TABLE "pdf_job" ADD CONSTRAINT "pdf_job_checkpoint_id_release_checkpoint_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."release_checkpoint"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pdf_job" ADD CONSTRAINT "pdf_job_worker_id_pdf_worker_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."pdf_worker"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pdf_job_waiting_idx" ON "pdf_job" USING btree ("state","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pdf_worker_active_name_uq" ON "pdf_worker" USING btree ("name") WHERE revoked_at IS NULL;