CREATE TABLE "ai_connections" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" varchar(32) NOT NULL,
	"user_id" integer NOT NULL,
	"name" varchar(80) NOT NULL,
	"provider" varchar(24) NOT NULL,
	"model" varchar(160) DEFAULT '' NOT NULL,
	"folder_id" varchar(160),
	"base_url" text,
	"key_cipher" text,
	"key_hint" varchar(8),
	"last_check_ok" boolean,
	"last_check_message" varchar(300),
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_connections_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
ALTER TABLE "ai_connections" ADD CONSTRAINT "ai_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_connections_user_idx" ON "ai_connections" USING btree ("user_id");