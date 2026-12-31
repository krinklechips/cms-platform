import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "technology" ADD COLUMN "show_in_technology_menu" boolean DEFAULT false;
    ALTER TABLE "_technology_v" ADD COLUMN "version_show_in_technology_menu" boolean DEFAULT false;
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('Technology menu preferences and their history are retained. Roll back application code with the columns in place.')
}
