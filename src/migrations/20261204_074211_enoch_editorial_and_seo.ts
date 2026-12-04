import { type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_enoch_pages_page" AS ENUM('homepage', 'banner', 'about', 'faq');
  CREATE TYPE "public"."enum_enoch_pages_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__enoch_pages_v_version_page" AS ENUM('homepage', 'banner', 'about', 'faq');
  CREATE TYPE "public"."enum__enoch_pages_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__enoch_pages_v_published_locale" AS ENUM('en', 'kh', 'cn');
  CREATE TABLE "enoch_pages_sections" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"body" varchar
  );

  CREATE TABLE "enoch_pages" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer,
  	"page" "enum_enoch_pages_page",
  	"eyebrow" varchar,
  	"title" varchar,
  	"intro" varchar,
  	"action_label" varchar,
  	"text" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_enoch_pages_status" DEFAULT 'draft'
  );

  CREATE TABLE "_enoch_pages_v_version_sections" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"body" varchar,
  	"_uuid" varchar
  );

  CREATE TABLE "_enoch_pages_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_tenant_id" integer,
  	"version_page" "enum__enoch_pages_v_version_page",
  	"version_eyebrow" varchar,
  	"version_title" varchar,
  	"version_intro" varchar,
  	"version_action_label" varchar,
  	"version_text" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__enoch_pages_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"snapshot" boolean,
  	"published_locale" "enum__enoch_pages_v_published_locale",
  	"latest" boolean
  );

  CREATE TABLE "seo_keyword_plans_keywords" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"keyword" varchar NOT NULL
  );

  CREATE TABLE "seo_keyword_plans" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"tenant_id" integer NOT NULL,
  	"included_keywords" numeric DEFAULT 10 NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );

  ALTER TABLE "enoch_pages_sections" ADD CONSTRAINT "enoch_pages_sections_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."enoch_pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "enoch_pages" ADD CONSTRAINT "enoch_pages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_enoch_pages_v_version_sections" ADD CONSTRAINT "_enoch_pages_v_version_sections_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_enoch_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_enoch_pages_v" ADD CONSTRAINT "_enoch_pages_v_parent_id_enoch_pages_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."enoch_pages"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_enoch_pages_v" ADD CONSTRAINT "_enoch_pages_v_version_tenant_id_tenants_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "seo_keyword_plans_keywords" ADD CONSTRAINT "seo_keyword_plans_keywords_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."seo_keyword_plans"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "seo_keyword_plans" ADD CONSTRAINT "seo_keyword_plans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "enoch_pages_sections_order_idx" ON "enoch_pages_sections" USING btree ("_order");
  CREATE INDEX "enoch_pages_sections_parent_id_idx" ON "enoch_pages_sections" USING btree ("_parent_id");
  CREATE INDEX "enoch_pages_tenant_idx" ON "enoch_pages" USING btree ("tenant_id");
  CREATE UNIQUE INDEX "enoch_pages_page_idx" ON "enoch_pages" USING btree ("page");
  CREATE INDEX "enoch_pages_updated_at_idx" ON "enoch_pages" USING btree ("updated_at");
  CREATE INDEX "enoch_pages_created_at_idx" ON "enoch_pages" USING btree ("created_at");
  CREATE INDEX "enoch_pages__status_idx" ON "enoch_pages" USING btree ("_status");
  CREATE INDEX "_enoch_pages_v_version_sections_order_idx" ON "_enoch_pages_v_version_sections" USING btree ("_order");
  CREATE INDEX "_enoch_pages_v_version_sections_parent_id_idx" ON "_enoch_pages_v_version_sections" USING btree ("_parent_id");
  CREATE INDEX "_enoch_pages_v_parent_idx" ON "_enoch_pages_v" USING btree ("parent_id");
  CREATE INDEX "_enoch_pages_v_version_version_tenant_idx" ON "_enoch_pages_v" USING btree ("version_tenant_id");
  CREATE INDEX "_enoch_pages_v_version_version_page_idx" ON "_enoch_pages_v" USING btree ("version_page");
  CREATE INDEX "_enoch_pages_v_version_version_updated_at_idx" ON "_enoch_pages_v" USING btree ("version_updated_at");
  CREATE INDEX "_enoch_pages_v_version_version_created_at_idx" ON "_enoch_pages_v" USING btree ("version_created_at");
  CREATE INDEX "_enoch_pages_v_version_version__status_idx" ON "_enoch_pages_v" USING btree ("version__status");
  CREATE INDEX "_enoch_pages_v_created_at_idx" ON "_enoch_pages_v" USING btree ("created_at");
  CREATE INDEX "_enoch_pages_v_updated_at_idx" ON "_enoch_pages_v" USING btree ("updated_at");
  CREATE INDEX "_enoch_pages_v_snapshot_idx" ON "_enoch_pages_v" USING btree ("snapshot");
  CREATE INDEX "_enoch_pages_v_published_locale_idx" ON "_enoch_pages_v" USING btree ("published_locale");
  CREATE INDEX "_enoch_pages_v_latest_idx" ON "_enoch_pages_v" USING btree ("latest");
  CREATE INDEX "seo_keyword_plans_keywords_order_idx" ON "seo_keyword_plans_keywords" USING btree ("_order");
  CREATE INDEX "seo_keyword_plans_keywords_parent_id_idx" ON "seo_keyword_plans_keywords" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "seo_keyword_plans_tenant_idx" ON "seo_keyword_plans" USING btree ("tenant_id");
  CREATE INDEX "seo_keyword_plans_updated_at_idx" ON "seo_keyword_plans" USING btree ("updated_at");
  CREATE INDEX "seo_keyword_plans_created_at_idx" ON "seo_keyword_plans" USING btree ("created_at");

  DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM "public"."tenants_domains" AS d
      JOIN "public"."tenants" AS t ON t."id" = d."_parent_id"
      WHERE lower(d."domain") = 'wearenoch.serviettelab.com' AND t."slug" <> 'wearenoch'
    ) THEN
      RAISE EXCEPTION 'ENOCH CMS hostname already belongs to another workspace';
    END IF;
  END $$;

  INSERT INTO "public"."tenants" ("name", "slug", "enabled_collections")
  SELECT 'ENOCH', 'wearenoch', '[]'::jsonb
  WHERE EXISTS (SELECT 1 FROM "public"."tenants" WHERE "slug" = 'roomchang')
  ON CONFLICT ("slug") DO NOTHING;

  INSERT INTO "public"."tenants_domains" ("_order", "_parent_id", "id", "domain")
  SELECT COALESCE((
      SELECT MAX(d."_order") FROM "public"."tenants_domains" AS d WHERE d."_parent_id" = t."id"
    ), 0) + 1, t."id", 'wearenoch-cms-workspace', 'wearenoch.serviettelab.com'
  FROM "public"."tenants" AS t
  WHERE t."slug" = 'wearenoch'
    AND NOT EXISTS (SELECT 1 FROM "public"."tenants_domains" WHERE lower("domain") = 'wearenoch.serviettelab.com');

  WITH new_pages AS (
    INSERT INTO "public"."enoch_pages" ("tenant_id", "page", "eyebrow", "title", "intro", "action_label", "text")
    SELECT t."id", data."page"::"public"."enum_enoch_pages_page", data."eyebrow",
      data."title", data."intro", data."action_label", data."text"
    FROM "public"."tenants" AS t
    CROSS JOIN (VALUES
      ('homepage', 'Our first collection — Sleepwear', 'Made for staying in.',
        'Thoughtful sleepwear. A playful spirit.' || chr(10) || 'Our first collection is taking shape.',
        'Explore collection', NULL),
      ('banner', NULL, NULL, NULL, NULL, 'First collection · Coming soon'),
      ('about', NULL, 'A little more everyday.',
        'Meet ENOCH. Clothing for your everyday, with a playful spirit.', NULL, NULL),
      ('faq', NULL, 'A few good questions.',
        'Sizes, fabric, care and what to expect from ENOCH’s first Sleepwear collection.', NULL, NULL)
    ) AS data("page", "eyebrow", "title", "intro", "action_label", "text")
    WHERE t."slug" = 'wearenoch'
    ON CONFLICT ("page") DO NOTHING
    RETURNING *
  ), saved_versions AS (
    INSERT INTO "public"."_enoch_pages_v" (
      "parent_id", "version_tenant_id", "version_page", "version_eyebrow", "version_title",
      "version_intro", "version_action_label", "version_text", "version_created_at", "version_updated_at", "latest"
    )
    SELECT "id", "tenant_id", "page"::text::"public"."enum__enoch_pages_v_version_page", "eyebrow", "title",
      "intro", "action_label", "text", "created_at", "updated_at", true
    FROM new_pages
    RETURNING "id", "parent_id"
  ), default_sections AS (
    SELECT p."id" AS "page_id", a."section", a."position"::integer,
      'enoch-' || p."page"::text || '-' || a."position"::text AS "section_id"
    FROM new_pages AS p
    CROSS JOIN LATERAL jsonb_array_elements(
      ($enoch$
{
  "about": [
    {
      "heading": "First, a slower moment.",
      "body": "ENOCH begins with Sleepwear: our first collection, made for staying in. Think slow mornings, early nights and a little more time for yourself.\\nSleepwear is the first chapter of ENOCH, a clothing brand with room for the other parts of your day.\\nExplore the first collection ↗"
    },
    {
      "heading": "Three ways to stay in.",
      "body": "Our launch collection includes a men’s cream short sleeve set, a women’s cream long sleeve set and a women’s forest green short sleeve set.\\nAll three combine 95% cotton with 5% spandex and come in S, M and L. Contrast piping and a small ENOCH mark bring the collection together."
    },
    {
      "heading": "Taking shape.",
      "body": "The first collection is coming soon. The images on this site are product renders based on our designs; final garment details may vary. Prices and measurements will be shared before orders open.\\nA question or something to share? We’d love to hear from you."
    }
  ],
  "faq": [
    {
      "heading": "When can I order?",
      "body": "Our first collection is coming soon. We haven’t announced a launch date yet, and checkout is not open. Adding a set to your cart saves a selection in this browser; it does not place an order or reserve stock."
    },
    {
      "heading": "Which styles are launching?",
      "body": "There are three: a men’s cream short sleeve shirt and shorts set, a women’s cream long sleeve shirt and trousers set, and a women’s forest green short sleeve shirt and shorts set."
    },
    {
      "heading": "What are the sets made from?",
      "body": "Every launch style uses 95% cotton and 5% spandex. The cotton-rich blend has a little stretch."
    },
    {
      "heading": "What sizes will be available?",
      "body": "S, M and L will be available for all three styles. Garment measurements and size guidance will be published before launch. For now, contact us with any sizing questions."
    },
    {
      "heading": "How do I care for my set?",
      "body": "Machine wash cold with like colours, do not bleach, line dry and use a cool iron if needed. Always follow the instructions on your garment’s care label. Read the fabric and care guide."
    },
    {
      "heading": "What will the sets cost?",
      "body": "Prices will be announced at launch. You can choose MYR or USD as your saved currency preference. No payments are being taken yet."
    },
    {
      "heading": "Where will you ship, and can I make a return?",
      "body": "Delivery destinations, charges, estimates and our returns policy will be confirmed before orders open. We’ll publish them on our shipping and returns page."
    },
    {
      "heading": "Are these photographs of the finished products?",
      "body": "The current images are AI product renders based on our collection designs. Final garment details may vary, and colours can look different across screens."
    },
    {
      "heading": "How do I contact ENOCH?",
      "body": "Email shop@wearenoch.com or use our enquiry page to prepare an email."
    }
  ]
}$enoch$::jsonb) -> p."page"::text
    ) WITH ORDINALITY AS a("section", "position")
  ), saved_sections AS (
    INSERT INTO "public"."enoch_pages_sections" ("_order", "_parent_id", "id", "heading", "body")
    SELECT "position", "page_id", "section_id", "section" ->> 'heading', "section" ->> 'body'
    FROM default_sections
    RETURNING "id"
  )
  INSERT INTO "public"."_enoch_pages_v_version_sections" ("_order", "_parent_id", "_uuid", "heading", "body")
  SELECT s."position", v."id", s."section_id", s."section" ->> 'heading', s."section" ->> 'body'
  FROM default_sections AS s
  JOIN saved_versions AS v ON v."parent_id" = s."page_id";

  INSERT INTO "public"."seo_keyword_plans" ("tenant_id", "included_keywords")
  SELECT "id", 10 FROM "public"."tenants" WHERE "slug" = 'roomchang'
  ON CONFLICT ("tenant_id") DO NOTHING;
  `)
}

export async function down(): Promise<void> {
  throw new Error('ENOCH editorial content and SEO plans are retained. Roll back application code to restore the previous interface.')
}
