CREATE TYPE "public"."batch_job_status" AS ENUM('running', 'done', 'partial');--> statement-breakpoint
CREATE TYPE "public"."batch_row_status" AS ENUM('pending', 'processing', 'verified', 'failed');--> statement-breakpoint
CREATE TABLE "batch_job" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"number" integer NOT NULL,
	"template_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"format" text NOT NULL,
	"status" "batch_job_status" DEFAULT 'running' NOT NULL,
	"idempotency_key" text NOT NULL,
	"source_name" text NOT NULL,
	"total" integer NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"verified" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"retries" integer DEFAULT 0 NOT NULL,
	"zip_key" text,
	"zip_name" text,
	"zip_files" integer,
	"zip_partial" boolean,
	"finish_token" text,
	"finish_until" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batch_row" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"position" integer NOT NULL,
	"sheet_row" integer NOT NULL,
	"item_id" text NOT NULL,
	"values" jsonb NOT NULL,
	"payload" text NOT NULL,
	"caption" text NOT NULL,
	"filename" text NOT NULL,
	"status" "batch_row_status" DEFAULT 'pending' NOT NULL,
	"error" text,
	"decoded" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"round" integer,
	"lease_token" text,
	"lease_until" timestamp with time zone,
	"file_key" text,
	"bytes" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batch_template" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batch_template_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"template_id" text NOT NULL,
	"user_id" text NOT NULL,
	"revision" integer NOT NULL,
	"design" jsonb NOT NULL,
	"patterns" jsonb NOT NULL,
	"png_dpi" integer DEFAULT 300 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "batch_job" ADD CONSTRAINT "batch_job_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_job" ADD CONSTRAINT "batch_job_template_id_batch_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."batch_template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_job" ADD CONSTRAINT "batch_job_revision_id_batch_template_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."batch_template_revision"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_row" ADD CONSTRAINT "batch_row_job_id_batch_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."batch_job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_template" ADD CONSTRAINT "batch_template_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_template_revision" ADD CONSTRAINT "batch_template_revision_template_id_batch_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."batch_template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch_template_revision" ADD CONSTRAINT "batch_template_revision_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "batch_job_idempotency_uq" ON "batch_job" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "batch_job_number_uq" ON "batch_job" USING btree ("user_id","number");--> statement-breakpoint
CREATE INDEX "batch_job_user_idx" ON "batch_job" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "batch_job_status_idx" ON "batch_job" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "batch_row_position_uq" ON "batch_row" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "batch_row_claim_idx" ON "batch_row" USING btree ("status","lease_until");--> statement-breakpoint
CREATE INDEX "batch_row_job_status_idx" ON "batch_row" USING btree ("job_id","status");--> statement-breakpoint
CREATE INDEX "batch_template_user_idx" ON "batch_template" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "batch_template_revision_uq" ON "batch_template_revision" USING btree ("template_id","revision");