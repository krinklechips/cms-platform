import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "doctors" ADD COLUMN "show_in_preferred_doctor_list" boolean DEFAULT true;
    ALTER TABLE "_doctors_v" ADD COLUMN "version_show_in_preferred_doctor_list" boolean DEFAULT true;
  `)
}

export async function down(_args: MigrateDownArgs): Promise<void> {
  throw new Error('Keep doctor visibility settings and their history. Roll back application code with the columns in place.')
}
