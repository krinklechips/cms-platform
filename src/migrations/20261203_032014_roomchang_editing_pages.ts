import { type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'home';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'faq';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'price-comparison';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'interface';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'privacy-policy';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'terms-of-service';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'cookie-policy';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'disclaimer';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'booking-policy';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'consent';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'site-settings';
  ALTER TYPE "public"."enum_website_text_page" ADD VALUE 'warranty';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'home';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'faq';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'price-comparison';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'interface';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'privacy-policy';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'terms-of-service';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'cookie-policy';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'disclaimer';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'booking-policy';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'consent';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'site-settings';
  ALTER TYPE "public"."enum__website_text_v_version_page" ADD VALUE 'warranty';
  `);
}

export async function down(): Promise<void> {
  throw new Error('Website text, drafts and history are retained. Roll back application code, not editorial data.');
}
