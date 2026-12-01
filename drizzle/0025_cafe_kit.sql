CREATE TYPE "public"."cafe_kit_path" AS ENUM('link', 'menu');--> statement-breakpoint
CREATE TABLE "cafe_kit" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"path" "cafe_kit_path" NOT NULL,
	"qr_code_id" text,
	"step" text NOT NULL,
	"start_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cafe_kit" ADD CONSTRAINT "cafe_kit_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cafe_kit" ADD CONSTRAINT "cafe_kit_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cafe_kit_start_key_uq" ON "cafe_kit" USING btree ("user_id","start_key");--> statement-breakpoint
CREATE UNIQUE INDEX "cafe_kit_qr_code_uq" ON "cafe_kit" USING btree ("qr_code_id");--> statement-breakpoint
CREATE INDEX "cafe_kit_user_idx" ON "cafe_kit" USING btree ("user_id","updated_at");