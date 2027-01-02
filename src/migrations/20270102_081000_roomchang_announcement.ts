import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TYPE "public"."enum_website_text_page" ADD VALUE IF NOT EXISTS 'announcement';
    ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE IF NOT EXISTS 'announcement';
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('Announcement copy and its history are retained. Roll back application code with the page type in place.')
}
