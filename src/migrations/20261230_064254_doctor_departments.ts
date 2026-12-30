import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_doctor_departments_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__doctor_departments_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__doctor_departments_v_published_locale" AS ENUM('en', 'kh', 'cn');
  CREATE TABLE "doctor_departments" (
    "id" serial PRIMARY KEY NOT NULL,
    "tenant_id" integer,
    "order" numeric DEFAULT 0,
    "legacy_code" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "_status" "enum_doctor_departments_status" DEFAULT 'draft'
  );

  CREATE TABLE "doctor_departments_locales" (
    "name" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  CREATE TABLE "_doctor_departments_v" (
    "id" serial PRIMARY KEY NOT NULL,
    "parent_id" integer,
    "version_tenant_id" integer,
    "version_order" numeric DEFAULT 0,
    "version_legacy_code" varchar,
    "version_updated_at" timestamp(3) with time zone,
    "version_created_at" timestamp(3) with time zone,
    "version__status" "enum__doctor_departments_v_version_status" DEFAULT 'draft',
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "snapshot" boolean,
    "published_locale" "enum__doctor_departments_v_published_locale",
    "latest" boolean
  );

  CREATE TABLE "_doctor_departments_v_locales" (
    "version_name" varchar,
    "id" serial PRIMARY KEY NOT NULL,
    "_locale" "_locales" NOT NULL,
    "_parent_id" integer NOT NULL
  );

  ALTER TABLE "doctor_departments" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "doctor_departments_locales" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "_doctor_departments_v" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "_doctor_departments_v_locales" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "doctors" ADD COLUMN "doctor_department_id" integer;
  ALTER TABLE "_doctors_v" ADD COLUMN "version_doctor_department_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "doctor_departments_id" integer;
  ALTER TABLE "doctor_departments" ADD CONSTRAINT "doctor_departments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "doctor_departments_locales" ADD CONSTRAINT "doctor_departments_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."doctor_departments"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_doctor_departments_v" ADD CONSTRAINT "_doctor_departments_v_parent_id_doctor_departments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."doctor_departments"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_doctor_departments_v" ADD CONSTRAINT "_doctor_departments_v_version_tenant_id_tenants_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_doctor_departments_v_locales" ADD CONSTRAINT "_doctor_departments_v_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_doctor_departments_v"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "doctor_departments_tenant_idx" ON "doctor_departments" USING btree ("tenant_id");
  CREATE INDEX "doctor_departments_updated_at_idx" ON "doctor_departments" USING btree ("updated_at");
  CREATE INDEX "doctor_departments_created_at_idx" ON "doctor_departments" USING btree ("created_at");
  CREATE INDEX "doctor_departments__status_idx" ON "doctor_departments" USING btree ("_status");
  CREATE UNIQUE INDEX "doctor_departments_locales_locale_parent_id_unique" ON "doctor_departments_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "doctor_departments_locales_parent_id_idx" ON "doctor_departments_locales" USING btree ("_parent_id");
  CREATE INDEX "_doctor_departments_v_parent_idx" ON "_doctor_departments_v" USING btree ("parent_id");
  CREATE INDEX "_doctor_departments_v_version_version_tenant_idx" ON "_doctor_departments_v" USING btree ("version_tenant_id");
  CREATE INDEX "_doctor_departments_v_version_version_updated_at_idx" ON "_doctor_departments_v" USING btree ("version_updated_at");
  CREATE INDEX "_doctor_departments_v_version_version_created_at_idx" ON "_doctor_departments_v" USING btree ("version_created_at");
  CREATE INDEX "_doctor_departments_v_version_version__status_idx" ON "_doctor_departments_v" USING btree ("version__status");
  CREATE INDEX "_doctor_departments_v_created_at_idx" ON "_doctor_departments_v" USING btree ("created_at");
  CREATE INDEX "_doctor_departments_v_updated_at_idx" ON "_doctor_departments_v" USING btree ("updated_at");
  CREATE INDEX "_doctor_departments_v_snapshot_idx" ON "_doctor_departments_v" USING btree ("snapshot");
  CREATE INDEX "_doctor_departments_v_published_locale_idx" ON "_doctor_departments_v" USING btree ("published_locale");
  CREATE INDEX "_doctor_departments_v_latest_idx" ON "_doctor_departments_v" USING btree ("latest");
  CREATE UNIQUE INDEX "_doctor_departments_v_locales_locale_parent_id_unique" ON "_doctor_departments_v_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_doctor_departments_v_locales_parent_id_idx" ON "_doctor_departments_v_locales" USING btree ("_parent_id");
  ALTER TABLE "doctors" ADD CONSTRAINT "doctors_doctor_department_id_doctor_departments_id_fk" FOREIGN KEY ("doctor_department_id") REFERENCES "public"."doctor_departments"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_doctors_v" ADD CONSTRAINT "_doctors_v_version_doctor_department_id_doctor_departments_id_fk" FOREIGN KEY ("version_doctor_department_id") REFERENCES "public"."doctor_departments"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_doctor_departments_fk" FOREIGN KEY ("doctor_departments_id") REFERENCES "public"."doctor_departments"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "doctors_doctor_department_idx" ON "doctors" USING btree ("doctor_department_id");
  CREATE INDEX "_doctors_v_version_version_doctor_department_idx" ON "_doctors_v" USING btree ("version_doctor_department_id");
  CREATE INDEX "payload_locked_documents_rels_doctor_departments_id_idx" ON "payload_locked_documents_rels" USING btree ("doctor_departments_id");
  `)

  // Seed only the site's existing team headings. Existing releases never read
  // these editorial rows. Each historical version uses its own untouched code.
  await db.execute(sql`
  WITH "baseline" ("code", "display_order", "en", "kh", "cn") AS (VALUES
    ('IMPLANTOLOGY', 10, 'Implantology and Oral Reconstruction', 'ផ្នែកដាំបង្គោលធ្មេញ និងវះកាត់ក្នុងមាត់', '种植与口腔重建科'),
    ('COSMETIC', 20, 'Cosmetic Dentistry', 'កែសម្ភស្សធ្មេញ', '美容牙科'),
    ('GENERAL', 30, 'General Dentistry', 'ទន្តសាស្ត្រទូទៅ', '全科牙科'),
    ('PERIODONTICS', 40, 'Periodontics', 'ផ្នែកអញ្ចាញធ្មេញ', '牙周科'),
    ('ORTHODONTICS', 50, 'Orthodontics', 'ផ្នែកពត់តម្រង់ធ្មេញ', '正畸科'),
    ('PEDIATRICS', 60, 'Pediatrics', 'ផ្នែកកុមារ', '儿童牙科'),
    ('SENIOR_CONSULTANT', 70, 'Senior Consultant', 'ទីប្រឹក្សាជាន់ខ្ពស់', '资深顾问医师')
  ), "seeded" AS (
    INSERT INTO "doctor_departments" ("tenant_id", "order", "legacy_code", "_status")
    SELECT "t"."id", "b"."display_order", "b"."code", 'published'
    FROM "tenants" AS "t" CROSS JOIN "baseline" AS "b"
    WHERE "t"."slug" = 'roomchang'
    ORDER BY "b"."display_order"
    RETURNING "id", "tenant_id", "order", "legacy_code", "created_at", "updated_at"
  ), "saved_versions" AS (
    INSERT INTO "_doctor_departments_v" (
      "parent_id", "version_tenant_id", "version_order", "version_legacy_code", "version_created_at",
      "version_updated_at", "version__status", "created_at", "updated_at", "latest"
    )
    SELECT "id", "tenant_id", "order", "legacy_code", "created_at", "updated_at", 'published', "created_at", "updated_at", true
    FROM "seeded"
    RETURNING "id", "parent_id"
  ), "headings" AS (
    SELECT "s"."id", "l"."locale"::"_locales" AS "locale", "l"."name"
    FROM "seeded" AS "s" JOIN "baseline" AS "b" ON "b"."code" = "s"."legacy_code"
    CROSS JOIN LATERAL (VALUES ('en', "b"."en"), ('kh', "b"."kh"), ('cn', "b"."cn")) AS "l" ("locale", "name")
  ), "saved_headings" AS (
    INSERT INTO "doctor_departments_locales" ("_parent_id", "_locale", "name")
    SELECT "id", "locale", "name" FROM "headings"
  ), "saved_version_headings" AS (
    INSERT INTO "_doctor_departments_v_locales" ("_parent_id", "_locale", "version_name")
    SELECT "v"."id", "h"."locale", "h"."name"
    FROM "headings" AS "h" JOIN "saved_versions" AS "v" ON "v"."parent_id" = "h"."id"
  ), "assigned" AS (
    UPDATE "doctors" AS "d" SET "doctor_department_id" = "s"."id"
    FROM "seeded" AS "s"
    WHERE "d"."tenant_id" = "s"."tenant_id" AND "d"."doctor_department_id" IS NULL
      AND "s"."legacy_code" = CASE WHEN "d"."department" = 'DIRECTOR' THEN 'IMPLANTOLOGY' ELSE COALESCE("d"."department"::text, 'GENERAL') END
  )
  UPDATE "_doctors_v" AS "v" SET "version_doctor_department_id" = "s"."id"
  FROM "seeded" AS "s"
  WHERE "v"."version_tenant_id" = "s"."tenant_id" AND "v"."version_doctor_department_id" IS NULL
    AND "s"."legacy_code" = CASE WHEN "v"."version_department" = 'DIRECTOR' THEN 'IMPLANTOLOGY' ELSE COALESCE("v"."version_department"::text, 'GENERAL') END;
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('Doctor departments and assignments are retained. Roll back application code with the tables and columns in place.')
}
