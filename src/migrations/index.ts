import * as migration_20260708_061931_initial from './20260708_061931_initial';
import * as migration_20260708_071008_media_r2_prefix from './20260708_071008_media_r2_prefix';
import * as migration_20260708_071914_modules_billing_branding from './20260708_071914_modules_billing_branding';
import * as migration_20260708_073232_wave1_content from './20260708_073232_wave1_content';
import * as migration_20260708_081120_wave2_content from './20260708_081120_wave2_content';
import * as migration_20260708_085547_module_gating_cockpit from './20260708_085547_module_gating_cockpit';
import * as migration_20260708_092032_wave3_inbox_publishing from './20260708_092032_wave3_inbox_publishing';
import * as migration_20260708_154601_homepage_hero_editor from './20260708_154601_homepage_hero_editor';
import * as migration_20260709_032646_homepage_not_global from './20260709_032646_homepage_not_global';
import * as migration_20260818_085206_sections_blocks from './20260818_085206_sections_blocks';
import * as migration_20260818_090817_sections_optional from './20260818_090817_sections_optional';
import * as migration_20260818_100857_pages_collection from './20260818_100857_pages_collection';
import * as migration_20260818_101628_pages_tenant_field from './20260818_101628_pages_tenant_field';
import * as migration_20260818_180149_ux_department_enum_media_picks from './20260818_180149_ux_department_enum_media_picks';
import * as migration_20260909_163449_drafts_versions_and_api_keys from './20260909_163449_drafts_versions_and_api_keys';
import * as migration_20260914_043717_doctors_name_localized from './20260914_043717_doctors_name_localized';
import * as migration_20261020_095018_stat_values_localized from './20261020_095018_stat_values_localized';
import * as migration_20261020_105541_cms_localized_field_coverage from './20261020_105541_cms_localized_field_coverage';
import * as migration_20261021_120000_payload_391_schema from './20261021_120000_payload_391_schema';
import * as migration_20261021_180000_editorial_audit from './20261021_180000_editorial_audit';
import * as migration_20261022_040000_media_directories from './20261022_040000_media_directories';
import * as migration_20261022_070000_page_addresses from './20261022_070000_page_addresses';
import * as migration_20261023_040000_homepage_captions from './20261023_040000_homepage_captions';
import * as migration_20261026_032357 from './20261026_032357';
import * as migration_20261102_063727_meanpack_website from './20261102_063727_meanpack_website';
import * as migration_20261106_030000_home_services from './20261106_030000_home_services';
import * as migration_20261108_030000_service_section_spacing from './20261108_030000_service_section_spacing';
import * as migration_20261111_030000_nested_block_copies from './20261111_030000_nested_block_copies';
import * as migration_20261120_110000_website_text from './20261120_110000_website_text';
import * as migration_20261201_120000_meanpack_interface_copy from './20261201_120000_meanpack_interface_copy';
import * as migration_20261202_140000_production_releases from './20261202_140000_production_releases';
import * as migration_20261203_032014_roomchang_editing_pages from './20261203_032014_roomchang_editing_pages';
import * as migration_20261204_074211_enoch_editorial_and_seo from './20261204_074211_enoch_editorial_and_seo';
import * as migration_20261214_045844_dental_website_content from './20261214_045844_dental_website_content';
import * as migration_20261216_023000_preferred_doctor_visibility from './20261216_023000_preferred_doctor_visibility';
import * as migration_20261230_064254_doctor_departments from './20261230_064254_doctor_departments';
import * as migration_20261231_101650_technology_menu from './20261231_101650_technology_menu';
import * as migration_20270102_081000_roomchang_announcement from './20270102_081000_roomchang_announcement';

export const migrations = [
  {
    up: migration_20260708_061931_initial.up,
    down: migration_20260708_061931_initial.down,
    name: '20260708_061931_initial',
  },
  {
    up: migration_20260708_071008_media_r2_prefix.up,
    down: migration_20260708_071008_media_r2_prefix.down,
    name: '20260708_071008_media_r2_prefix',
  },
  {
    up: migration_20260708_071914_modules_billing_branding.up,
    down: migration_20260708_071914_modules_billing_branding.down,
    name: '20260708_071914_modules_billing_branding',
  },
  {
    up: migration_20260708_073232_wave1_content.up,
    down: migration_20260708_073232_wave1_content.down,
    name: '20260708_073232_wave1_content',
  },
  {
    up: migration_20260708_081120_wave2_content.up,
    down: migration_20260708_081120_wave2_content.down,
    name: '20260708_081120_wave2_content',
  },
  {
    up: migration_20260708_085547_module_gating_cockpit.up,
    down: migration_20260708_085547_module_gating_cockpit.down,
    name: '20260708_085547_module_gating_cockpit',
  },
  {
    up: migration_20260708_092032_wave3_inbox_publishing.up,
    down: migration_20260708_092032_wave3_inbox_publishing.down,
    name: '20260708_092032_wave3_inbox_publishing',
  },
  {
    up: migration_20260708_154601_homepage_hero_editor.up,
    down: migration_20260708_154601_homepage_hero_editor.down,
    name: '20260708_154601_homepage_hero_editor',
  },
  {
    up: migration_20260709_032646_homepage_not_global.up,
    down: migration_20260709_032646_homepage_not_global.down,
    name: '20260709_032646_homepage_not_global',
  },
  {
    up: migration_20260818_085206_sections_blocks.up,
    down: migration_20260818_085206_sections_blocks.down,
    name: '20260818_085206_sections_blocks',
  },
  {
    up: migration_20260818_090817_sections_optional.up,
    down: migration_20260818_090817_sections_optional.down,
    name: '20260818_090817_sections_optional',
  },
  {
    up: migration_20260818_100857_pages_collection.up,
    down: migration_20260818_100857_pages_collection.down,
    name: '20260818_100857_pages_collection',
  },
  {
    up: migration_20260818_101628_pages_tenant_field.up,
    down: migration_20260818_101628_pages_tenant_field.down,
    name: '20260818_101628_pages_tenant_field',
  },
  {
    up: migration_20260818_180149_ux_department_enum_media_picks.up,
    down: migration_20260818_180149_ux_department_enum_media_picks.down,
    name: '20260818_180149_ux_department_enum_media_picks',
  },
  {
    up: migration_20260909_163449_drafts_versions_and_api_keys.up,
    down: migration_20260909_163449_drafts_versions_and_api_keys.down,
    name: '20260909_163449_drafts_versions_and_api_keys',
  },
  {
    up: migration_20260914_043717_doctors_name_localized.up,
    down: migration_20260914_043717_doctors_name_localized.down,
    name: '20260914_043717_doctors_name_localized',
  },
  {
    up: migration_20261020_095018_stat_values_localized.up,
    down: migration_20261020_095018_stat_values_localized.down,
    name: '20261020_095018_stat_values_localized',
  },
  {
    up: migration_20261020_105541_cms_localized_field_coverage.up,
    down: migration_20261020_105541_cms_localized_field_coverage.down,
    name: '20261020_105541_cms_localized_field_coverage',
  },
  {
    up: migration_20261021_120000_payload_391_schema.up,
    down: migration_20261021_120000_payload_391_schema.down,
    name: '20261021_120000_payload_391_schema',
  },
  {
    up: migration_20261021_180000_editorial_audit.up,
    down: migration_20261021_180000_editorial_audit.down,
    name: '20261021_180000_editorial_audit',
  },
  {
    up: migration_20261022_040000_media_directories.up,
    down: migration_20261022_040000_media_directories.down,
    name: '20261022_040000_media_directories',
  },
  {
    up: migration_20261022_070000_page_addresses.up,
    down: migration_20261022_070000_page_addresses.down,
    name: '20261022_070000_page_addresses',
  },
  {
    up: migration_20261023_040000_homepage_captions.up,
    down: migration_20261023_040000_homepage_captions.down,
    name: '20261023_040000_homepage_captions',
  },
  {
    up: migration_20261026_032357.up,
    down: migration_20261026_032357.down,
    name: '20261026_032357',
  },
  {
    up: migration_20261102_063727_meanpack_website.up,
    down: migration_20261102_063727_meanpack_website.down,
    name: '20261102_063727_meanpack_website',
  },
  {
    up: migration_20261106_030000_home_services.up,
    down: migration_20261106_030000_home_services.down,
    name: '20261106_030000_home_services',
  },
  {
    up: migration_20261108_030000_service_section_spacing.up,
    down: migration_20261108_030000_service_section_spacing.down,
    name: '20261108_030000_service_section_spacing',
  },
  {
    up: migration_20261111_030000_nested_block_copies.up,
    down: migration_20261111_030000_nested_block_copies.down,
    name: '20261111_030000_nested_block_copies',
  },
  {
    up: migration_20261120_110000_website_text.up,
    down: migration_20261120_110000_website_text.down,
    name: '20261120_110000_website_text',
  },
  {
    up: migration_20261201_120000_meanpack_interface_copy.up,
    down: migration_20261201_120000_meanpack_interface_copy.down,
    name: '20261201_120000_meanpack_interface_copy',
  },
  {
    up: migration_20261202_140000_production_releases.up,
    down: migration_20261202_140000_production_releases.down,
    name: '20261202_140000_production_releases',
  },
  {
    up: migration_20261203_032014_roomchang_editing_pages.up,
    down: migration_20261203_032014_roomchang_editing_pages.down,
    name: '20261203_032014_roomchang_editing_pages',
  },
  {
    up: migration_20261204_074211_enoch_editorial_and_seo.up,
    down: migration_20261204_074211_enoch_editorial_and_seo.down,
    name: '20261204_074211_enoch_editorial_and_seo',
  },
  {
    up: migration_20261214_045844_dental_website_content.up,
    down: migration_20261214_045844_dental_website_content.down,
    name: '20261214_045844_dental_website_content',
  },
  {
    up: migration_20261216_023000_preferred_doctor_visibility.up,
    down: migration_20261216_023000_preferred_doctor_visibility.down,
    name: '20261216_023000_preferred_doctor_visibility',
  },
  {
    up: migration_20261230_064254_doctor_departments.up,
    down: migration_20261230_064254_doctor_departments.down,
    name: '20261230_064254_doctor_departments',
  },
  {
    up: migration_20261231_101650_technology_menu.up,
    down: migration_20261231_101650_technology_menu.down,
    name: '20261231_101650_technology_menu'
  },
  {
    up: migration_20270102_081000_roomchang_announcement.up,
    down: migration_20270102_081000_roomchang_announcement.down,
    name: '20270102_081000_roomchang_announcement',
  },
];
