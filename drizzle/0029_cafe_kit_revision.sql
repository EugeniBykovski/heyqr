CREATE TABLE "cafe_kit_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"kit_id" text NOT NULL,
	"user_id" text NOT NULL,
	"number" integer NOT NULL,
	"label" text NOT NULL,
	"pieces" jsonb NOT NULL,
	"request_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cafe_kit_revision" ADD CONSTRAINT "cafe_kit_revision_kit_id_cafe_kit_id_fk" FOREIGN KEY ("kit_id") REFERENCES "public"."cafe_kit"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cafe_kit_revision" ADD CONSTRAINT "cafe_kit_revision_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cafe_kit_revision_number_uq" ON "cafe_kit_revision" USING btree ("kit_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "cafe_kit_revision_key_uq" ON "cafe_kit_revision" USING btree ("kit_id","request_key");