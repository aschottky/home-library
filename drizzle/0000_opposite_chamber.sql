CREATE TABLE "books" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"authors" text DEFAULT '' NOT NULL,
	"isbn13" text,
	"isbn10" text,
	"publisher" text,
	"published_year" integer,
	"page_count" integer,
	"language" text,
	"genre" text,
	"tags" text,
	"cover_url" text,
	"description" text,
	"format" text DEFAULT 'unknown' NOT NULL,
	"spine_width_mm" real,
	"height_mm" real,
	"dimensions_source" text DEFAULT 'estimated' NOT NULL,
	"condition" text,
	"notes" text,
	"status" text DEFAULT 'owned' NOT NULL,
	"lent_to" text,
	"shelf_id" integer,
	"shelf_position" integer,
	"identified_by" text DEFAULT 'manual' NOT NULL,
	"identify_confidence" real,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shelves" (
	"id" serial PRIMARY KEY NOT NULL,
	"wall_id" integer NOT NULL,
	"label" text NOT NULL,
	"row_index" integer DEFAULT 0 NOT NULL,
	"col_index" integer DEFAULT 0 NOT NULL,
	"width_mm" integer NOT NULL,
	"clearance_mm" integer,
	"depth_mm" integer,
	"section" text,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "walls" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"width_mm" integer,
	"height_mm" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_shelf_id_shelves_id_fk" FOREIGN KEY ("shelf_id") REFERENCES "public"."shelves"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelves" ADD CONSTRAINT "shelves_wall_id_walls_id_fk" FOREIGN KEY ("wall_id") REFERENCES "public"."walls"("id") ON DELETE cascade ON UPDATE no action;