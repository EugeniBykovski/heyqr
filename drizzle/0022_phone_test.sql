CREATE TYPE "public"."phone_test_status" AS ENUM('waiting', 'scanned', 'passed', 'problem', 'superseded');--> statement-breakpoint
CREATE TABLE "phone_test" (
	"id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"poll_hash" text NOT NULL,
	"user_id" text,
	"qr_code_id" text,
	"layout_id" text,
	"sample" boolean DEFAULT false NOT NULL,
	"client_hash" text,
	"revision" text NOT NULL,
	"settings" jsonb NOT NULL,
	"finished_width_um" integer NOT NULL,
	"finished_height_um" integer NOT NULL,
	"qr_um" integer NOT NULL,
	"test_modules" integer NOT NULL,
	"print_modules" integer NOT NULL,
	"ecl" text NOT NULL,
	"destination" text NOT NULL,
	"destination_kind" text NOT NULL,
	"status" "phone_test_status" DEFAULT 'waiting' NOT NULL,
	"problem" text,
	"device" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"scanned_at" timestamp with time zone,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "phone_test" ADD CONSTRAINT "phone_test_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_test" ADD CONSTRAINT "phone_test_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_test" ADD CONSTRAINT "phone_test_layout_id_qr_layout_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."qr_layout"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "phone_test_token_idx" ON "phone_test" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "phone_test_layout_idx" ON "phone_test" USING btree ("layout_id","created_at");--> statement-breakpoint
CREATE INDEX "phone_test_client_idx" ON "phone_test" USING btree ("client_hash","created_at");