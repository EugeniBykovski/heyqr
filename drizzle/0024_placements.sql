CREATE TYPE "public"."placement_file_status" AS ENUM('ready', 'failed');--> statement-breakpoint
CREATE TABLE "placement" (
	"qr_code_id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"source_qr_code_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "placement_file" (
	"id" text PRIMARY KEY NOT NULL,
	"qr_code_id" text NOT NULL,
	"layout_id" text NOT NULL,
	"format" text NOT NULL,
	"revision" text NOT NULL,
	"status" "placement_file_status" NOT NULL,
	"name" text NOT NULL,
	"data" "bytea",
	"error" text,
	"attempts" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "placement_group" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source_qr_code_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_group_id_placement_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."placement_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_source_qr_code_id_qr_code_id_fk" FOREIGN KEY ("source_qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement_file" ADD CONSTRAINT "placement_file_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement_file" ADD CONSTRAINT "placement_file_layout_id_qr_layout_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."qr_layout"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement_group" ADD CONSTRAINT "placement_group_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement_group" ADD CONSTRAINT "placement_group_source_qr_code_id_qr_code_id_fk" FOREIGN KEY ("source_qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "placement_source_name_uq" ON "placement" USING btree ("source_qr_code_id",lower("name"));--> statement-breakpoint
CREATE INDEX "placement_group_idx" ON "placement" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "placement_file_layout_format_uq" ON "placement_file" USING btree ("qr_code_id","layout_id","format");--> statement-breakpoint
CREATE UNIQUE INDEX "placement_group_key_uq" ON "placement_group" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "placement_group_source_idx" ON "placement_group" USING btree ("source_qr_code_id");