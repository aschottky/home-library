CREATE TABLE "content_flags" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"criteria" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "content_flags_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "content_flags" jsonb;--> statement-breakpoint
ALTER TABLE "books" ADD COLUMN "content_checked_at" timestamp with time zone;