import { type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "meanpack_websites_locales" ADD COLUMN "ui" jsonb;
    ALTER TABLE "_meanpack_websites_v_locales" ADD COLUMN "version_ui" jsonb;
  `)
}

export async function down(): Promise<void> {
  throw new Error('Mean Pack shared text, drafts and history are retained. Roll back application code while keeping the data.')
}
