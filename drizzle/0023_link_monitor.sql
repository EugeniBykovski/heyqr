CREATE TYPE "public"."link_check_outcome" AS ENUM('ok', 'fail', 'inconclusive');--> statement-breakpoint
CREATE TYPE "public"."link_monitor_status" AS ENUM('pending', 'ok', 'failing', 'down');--> statement-breakpoint
CREATE TYPE "public"."monitor_email_status" AS ENUM('pending', 'sending', 'sent', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "link_check" (
	"id" text PRIMARY KEY NOT NULL,
	"qr_code_id" text NOT NULL,
	"revision" integer NOT NULL,
	"outcome" "link_check_outcome" NOT NULL,
	"http_status" integer,
	"reason" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_incident" (
	"id" text PRIMARY KEY NOT NULL,
	"qr_code_id" text NOT NULL,
	"revision" integer NOT NULL,
	"destination" text NOT NULL,
	"reason" text NOT NULL,
	"http_status" integer,
	"failing_since" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"close_reason" text
);
--> statement-breakpoint
CREATE TABLE "link_monitor" (
	"qr_code_id" text PRIMARY KEY NOT NULL,
	"destination" text NOT NULL,
	"revision" integer NOT NULL,
	"status" "link_monitor_status" DEFAULT 'pending' NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"failing_since" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"last_outcome" "link_check_outcome",
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" text,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitor_email" (
	"id" text PRIMARY KEY NOT NULL,
	"incident_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" "monitor_email_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"idempotency_key" text NOT NULL,
	"lease_until" timestamp with time zone,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_id" text,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "link_check" ADD CONSTRAINT "link_check_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_incident" ADD CONSTRAINT "link_incident_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_monitor" ADD CONSTRAINT "link_monitor_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitor_email" ADD CONSTRAINT "monitor_email_incident_id_link_incident_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."link_incident"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_check_code_idx" ON "link_check" USING btree ("qr_code_id","checked_at");--> statement-breakpoint
CREATE INDEX "link_incident_code_idx" ON "link_incident" USING btree ("qr_code_id","opened_at");--> statement-breakpoint
CREATE UNIQUE INDEX "link_incident_open_uq" ON "link_incident" USING btree ("qr_code_id") WHERE closed_at is null;--> statement-breakpoint
CREATE INDEX "link_monitor_due_idx" ON "link_monitor" USING btree ("next_check_at");--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_email_incident_kind_uq" ON "monitor_email" USING btree ("incident_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "monitor_email_key_uq" ON "monitor_email" USING btree ("idempotency_key");