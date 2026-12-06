CREATE TABLE "page_design" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"release_id" uuid NOT NULL,
	"spread" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_design_version" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"design_id" uuid NOT NULL,
	"content" jsonb NOT NULL,
	"width" real NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_design" ADD CONSTRAINT "page_design_release_id_edition_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."edition_release"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_design_version" ADD CONSTRAINT "page_design_version_design_id_page_design_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."page_design"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_design_release_idx" ON "page_design" USING btree ("release_id","created_at");--> statement-breakpoint
CREATE INDEX "page_design_version_design_idx" ON "page_design_version" USING btree ("design_id","updated_at");--> statement-breakpoint
-- Picture pages designed before page designs belonged to the release (1.7, designer.md §9): each
-- design an arrangement holds becomes one of its release's page designs, with one version, shared
-- by the pages that held the same design at the same page width; the arrangement then places it
-- by version (`pages`). A page with nothing on it (no document, or no layers) keeps no design.
CREATE TEMP TABLE "placed" AS
SELECT c."id" AS "checkpoint_id", c."release_id", i."ord", d."key" AS "page", d."value" AS "content",
	COALESCE((c."settings"->'format'->>'width')::real, 152) AS "width"
FROM "release_checkpoint" c
CROSS JOIN LATERAL jsonb_array_elements(
	CASE WHEN jsonb_typeof(c."arrangement"->'inserts') = 'array' THEN c."arrangement"->'inserts' ELSE '[]'::jsonb END
) WITH ORDINALITY AS i("value", "ord")
CROSS JOIN LATERAL jsonb_each(
	CASE WHEN jsonb_typeof(i."value"->'designs') = 'object' THEN i."value"->'designs' ELSE '{}'::jsonb END
) AS d("key", "value")
WHERE NOT (d."value" ? 'document' AND jsonb_typeof(d."value"->'document') = 'null')
	AND NOT (d."value" ? 'layers' AND jsonb_array_length(d."value"->'layers') = 0);--> statement-breakpoint
CREATE TEMP TABLE "grouped" AS
SELECT "release_id", "content", "width", uuidv7() AS "design_id", uuidv7() AS "version_id"
FROM (SELECT DISTINCT "release_id", "content", "width" FROM "placed") AS p;--> statement-breakpoint
INSERT INTO "page_design" ("id", "release_id") SELECT "design_id", "release_id" FROM "grouped";--> statement-breakpoint
INSERT INTO "page_design_version" ("id", "design_id", "content", "width")
SELECT "version_id", "design_id", "content", "width" FROM "grouped";--> statement-breakpoint
UPDATE "release_checkpoint" c SET "arrangement" = jsonb_set(c."arrangement", '{inserts}', (
	SELECT jsonb_agg(
		(i."value" - 'designs') || COALESCE((
			SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('pages', jsonb_object_agg(p."page", g."version_id")) END
			FROM "placed" p
			JOIN "grouped" g ON g."release_id" = p."release_id" AND g."content" = p."content" AND g."width" = p."width"
			WHERE p."checkpoint_id" = c."id" AND p."ord" = i."ord"
		), '{}'::jsonb)
		ORDER BY i."ord")
	FROM jsonb_array_elements(c."arrangement"->'inserts') WITH ORDINALITY AS i("value", "ord")
))
WHERE jsonb_typeof(c."arrangement"->'inserts') = 'array'
	AND EXISTS (SELECT 1 FROM jsonb_array_elements(c."arrangement"->'inserts') AS x("value") WHERE x."value" ? 'designs');--> statement-breakpoint
DROP TABLE "placed";--> statement-breakpoint
DROP TABLE "grouped";
