CREATE TABLE "menu_dish_availability" (
	"qr_code_id" text NOT NULL,
	"dish_id" text NOT NULL,
	"sold_out" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_dish_availability_qr_code_id_dish_id_pk" PRIMARY KEY("qr_code_id","dish_id")
);
--> statement-breakpoint
ALTER TABLE "menu_dish_availability" ADD CONSTRAINT "menu_dish_availability_qr_code_id_qr_code_id_fk" FOREIGN KEY ("qr_code_id") REFERENCES "public"."qr_code"("id") ON DELETE cascade ON UPDATE no action;