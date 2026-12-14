import { type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TYPE "public"."enum_dental_page_copy_website_page" AS ENUM('/', '/products', '/products/chairs-units', '/products/imaging', '/products/sterilization', '/products/water-filtration', '/products/handpieces-small-equipment', '/products/materials-consumables', '/products/orthodontic-consumables');
  CREATE TYPE "public"."enum_dental_page_copy_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__dental_page_copy_v_version_website_page" AS ENUM('/', '/products', '/products/chairs-units', '/products/imaging', '/products/sterilization', '/products/water-filtration', '/products/handpieces-small-equipment', '/products/materials-consumables', '/products/orthodontic-consumables');
  CREATE TYPE "public"."enum__dental_page_copy_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__dental_page_copy_v_published_locale" AS ENUM('en', 'kh', 'cn');
  CREATE TYPE "public"."enum_dental_products_category" AS ENUM('chairs-units', 'imaging', 'sterilization', 'water-filtration', 'handpieces-small-equipment', 'materials-consumables', 'orthodontic-consumables');
  CREATE TYPE "public"."enum_dental_products_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__dental_products_v_version_category" AS ENUM('chairs-units', 'imaging', 'sterilization', 'water-filtration', 'handpieces-small-equipment', 'materials-consumables', 'orthodontic-consumables');
  CREATE TYPE "public"."enum__dental_products_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__dental_products_v_published_locale" AS ENUM('en', 'kh', 'cn');
  CREATE TABLE "dental_page_copy" (
    "id" serial PRIMARY KEY NOT NULL,
    "tenant_id" integer,
    "website_page" "enum_dental_page_copy_website_page",
    "heading" varchar,
    "introduction" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "_status" "enum_dental_page_copy_status" DEFAULT 'draft'
  );

  CREATE TABLE "_dental_page_copy_v" (
    "id" serial PRIMARY KEY NOT NULL,
    "parent_id" integer,
    "version_tenant_id" integer,
    "version_website_page" "enum__dental_page_copy_v_version_website_page",
    "version_heading" varchar,
    "version_introduction" varchar,
    "version_updated_at" timestamp(3) with time zone,
    "version_created_at" timestamp(3) with time zone,
    "version__status" "enum__dental_page_copy_v_version_status" DEFAULT 'draft',
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "snapshot" boolean,
    "published_locale" "enum__dental_page_copy_v_published_locale",
    "latest" boolean
  );

  CREATE TABLE "dental_products" (
    "id" serial PRIMARY KEY NOT NULL,
    "tenant_id" integer,
    "name" varchar,
    "description" varchar,
    "category" "enum_dental_products_category",
    "subcategory" varchar,
    "brand" varchar,
    "image_id" integer,
    "featured" boolean,
    "show_on_website" boolean DEFAULT true,
    "price_from" numeric,
    "product_code" varchar,
    "erp_item_code" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "_status" "enum_dental_products_status" DEFAULT 'draft'
  );

  CREATE TABLE "dental_products_texts" (
    "id" serial PRIMARY KEY NOT NULL,
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "path" varchar NOT NULL,
    "text" varchar
  );

  CREATE TABLE "_dental_products_v" (
    "id" serial PRIMARY KEY NOT NULL,
    "parent_id" integer,
    "version_tenant_id" integer,
    "version_name" varchar,
    "version_description" varchar,
    "version_category" "enum__dental_products_v_version_category",
    "version_subcategory" varchar,
    "version_brand" varchar,
    "version_image_id" integer,
    "version_featured" boolean,
    "version_show_on_website" boolean DEFAULT true,
    "version_price_from" numeric,
    "version_product_code" varchar,
    "version_erp_item_code" varchar,
    "version_updated_at" timestamp(3) with time zone,
    "version_created_at" timestamp(3) with time zone,
    "version__status" "enum__dental_products_v_version_status" DEFAULT 'draft',
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "snapshot" boolean,
    "published_locale" "enum__dental_products_v_published_locale",
    "latest" boolean
  );

  CREATE TABLE "_dental_products_v_texts" (
    "id" serial PRIMARY KEY NOT NULL,
    "order" integer NOT NULL,
    "parent_id" integer NOT NULL,
    "path" varchar NOT NULL,
    "text" varchar
  );

  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "dental_page_copy_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "dental_products_id" integer;
  ALTER TABLE "dental_page_copy" ADD CONSTRAINT "dental_page_copy_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_dental_page_copy_v" ADD CONSTRAINT "_dental_page_copy_v_parent_id_dental_page_copy_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."dental_page_copy"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_dental_page_copy_v" ADD CONSTRAINT "_dental_page_copy_v_version_tenant_id_tenants_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "dental_products" ADD CONSTRAINT "dental_products_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "dental_products" ADD CONSTRAINT "dental_products_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "dental_products_texts" ADD CONSTRAINT "dental_products_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."dental_products"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_dental_products_v" ADD CONSTRAINT "_dental_products_v_parent_id_dental_products_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."dental_products"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_dental_products_v" ADD CONSTRAINT "_dental_products_v_version_tenant_id_tenants_id_fk" FOREIGN KEY ("version_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_dental_products_v" ADD CONSTRAINT "_dental_products_v_version_image_id_media_id_fk" FOREIGN KEY ("version_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_dental_products_v_texts" ADD CONSTRAINT "_dental_products_v_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_dental_products_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "dental_page_copy" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "_dental_page_copy_v" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "dental_products" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "dental_products_texts" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "_dental_products_v" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "_dental_products_v_texts" ENABLE ROW LEVEL SECURITY;
  CREATE INDEX "dental_page_copy_tenant_idx" ON "dental_page_copy" USING btree ("tenant_id");
  CREATE INDEX "dental_page_copy_updated_at_idx" ON "dental_page_copy" USING btree ("updated_at");
  CREATE INDEX "dental_page_copy_created_at_idx" ON "dental_page_copy" USING btree ("created_at");
  CREATE INDEX "dental_page_copy__status_idx" ON "dental_page_copy" USING btree ("_status");
  CREATE UNIQUE INDEX "tenant_websitePage_idx" ON "dental_page_copy" USING btree ("tenant_id","website_page");
  CREATE INDEX "_dental_page_copy_v_parent_idx" ON "_dental_page_copy_v" USING btree ("parent_id");
  CREATE INDEX "_dental_page_copy_v_version_version_tenant_idx" ON "_dental_page_copy_v" USING btree ("version_tenant_id");
  CREATE INDEX "_dental_page_copy_v_version_version_updated_at_idx" ON "_dental_page_copy_v" USING btree ("version_updated_at");
  CREATE INDEX "_dental_page_copy_v_version_version_created_at_idx" ON "_dental_page_copy_v" USING btree ("version_created_at");
  CREATE INDEX "_dental_page_copy_v_version_version__status_idx" ON "_dental_page_copy_v" USING btree ("version__status");
  CREATE INDEX "_dental_page_copy_v_created_at_idx" ON "_dental_page_copy_v" USING btree ("created_at");
  CREATE INDEX "_dental_page_copy_v_updated_at_idx" ON "_dental_page_copy_v" USING btree ("updated_at");
  CREATE INDEX "_dental_page_copy_v_snapshot_idx" ON "_dental_page_copy_v" USING btree ("snapshot");
  CREATE INDEX "_dental_page_copy_v_published_locale_idx" ON "_dental_page_copy_v" USING btree ("published_locale");
  CREATE INDEX "_dental_page_copy_v_latest_idx" ON "_dental_page_copy_v" USING btree ("latest");
  CREATE INDEX "version_tenant_version_websitePage_idx" ON "_dental_page_copy_v" USING btree ("version_tenant_id","version_website_page");
  CREATE INDEX "dental_products_tenant_idx" ON "dental_products" USING btree ("tenant_id");
  CREATE INDEX "dental_products_image_idx" ON "dental_products" USING btree ("image_id");
  CREATE INDEX "dental_products_updated_at_idx" ON "dental_products" USING btree ("updated_at");
  CREATE INDEX "dental_products_created_at_idx" ON "dental_products" USING btree ("created_at");
  CREATE INDEX "dental_products__status_idx" ON "dental_products" USING btree ("_status");
  CREATE UNIQUE INDEX "tenant_productCode_idx" ON "dental_products" USING btree ("tenant_id","product_code");
  CREATE INDEX "dental_products_texts_order_parent" ON "dental_products_texts" USING btree ("order","parent_id");
  CREATE INDEX "_dental_products_v_parent_idx" ON "_dental_products_v" USING btree ("parent_id");
  CREATE INDEX "_dental_products_v_version_version_tenant_idx" ON "_dental_products_v" USING btree ("version_tenant_id");
  CREATE INDEX "_dental_products_v_version_version_image_idx" ON "_dental_products_v" USING btree ("version_image_id");
  CREATE INDEX "_dental_products_v_version_version_updated_at_idx" ON "_dental_products_v" USING btree ("version_updated_at");
  CREATE INDEX "_dental_products_v_version_version_created_at_idx" ON "_dental_products_v" USING btree ("version_created_at");
  CREATE INDEX "_dental_products_v_version_version__status_idx" ON "_dental_products_v" USING btree ("version__status");
  CREATE INDEX "_dental_products_v_created_at_idx" ON "_dental_products_v" USING btree ("created_at");
  CREATE INDEX "_dental_products_v_updated_at_idx" ON "_dental_products_v" USING btree ("updated_at");
  CREATE INDEX "_dental_products_v_snapshot_idx" ON "_dental_products_v" USING btree ("snapshot");
  CREATE INDEX "_dental_products_v_published_locale_idx" ON "_dental_products_v" USING btree ("published_locale");
  CREATE INDEX "_dental_products_v_latest_idx" ON "_dental_products_v" USING btree ("latest");
  CREATE INDEX "version_tenant_version_productCode_idx" ON "_dental_products_v" USING btree ("version_tenant_id","version_product_code");
  CREATE INDEX "_dental_products_v_texts_order_parent" ON "_dental_products_v_texts" USING btree ("order","parent_id");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_dental_page_copy_fk" FOREIGN KEY ("dental_page_copy_id") REFERENCES "public"."dental_page_copy"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_dental_products_fk" FOREIGN KEY ("dental_products_id") REFERENCES "public"."dental_products"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_dental_page_copy_id_idx" ON "payload_locked_documents_rels" USING btree ("dental_page_copy_id");
  CREATE INDEX "payload_locked_documents_rels_dental_products_id_idx" ON "payload_locked_documents_rels" USING btree ("dental_products_id");
  `)
}

export async function down(): Promise<void> {
  throw new Error('Roll back the application and retain tenant website content and drafts.')
}
