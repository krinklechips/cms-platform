import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

/** Additive release storage only: no editorial, version, media or tenant rows are changed. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
CREATE TABLE "production_releases" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL,
  "doc_collection" varchar NOT NULL,
  "document_i_d" varchar NOT NULL,
  "snapshots" jsonb NOT NULL,
  "locales" jsonb NOT NULL,
  "revisions" jsonb NOT NULL,
  "released_at" timestamp(3) with time zone NOT NULL
);
ALTER TABLE "production_releases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_releases" ADD CONSTRAINT "production_releases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE restrict ON UPDATE no action;
CREATE INDEX "production_releases_tenant_idx" ON "production_releases" USING btree ("tenant_id");
CREATE UNIQUE INDEX "production_releases_document_idx" ON "production_releases" USING btree ("tenant_id", "doc_collection", "document_i_d");
CREATE TABLE "production_release_events" (
  "id" serial PRIMARY KEY NOT NULL,
  "tenant_id" integer NOT NULL,
  "doc_collection" varchar NOT NULL,
  "document_i_d" varchar NOT NULL,
  "locale" varchar NOT NULL,
  "action" varchar NOT NULL,
  "preview_revision" varchar,
  "actor_i_d" varchar NOT NULL,
  "timestamp" timestamp(3) with time zone NOT NULL
);
ALTER TABLE "production_release_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "production_release_events" ADD CONSTRAINT "production_release_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants" ("id") ON DELETE restrict ON UPDATE no action;
CREATE INDEX "production_release_events_tenant_idx" ON "production_release_events" USING btree ("tenant_id");
CREATE INDEX "production_release_events_doc_collection_idx" ON "production_release_events" USING btree ("doc_collection");
CREATE INDEX "production_release_events_document_i_d_idx" ON "production_release_events" USING btree ("document_i_d");
CREATE INDEX "production_release_events_timestamp_idx" ON "production_release_events" USING btree ("timestamp");
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('Production snapshots and release history are retained. Roll back application code without dropping release data.')
}
