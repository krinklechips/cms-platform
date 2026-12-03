# Roomchang editorial editing coverage repair

The user asks to fix confirmed CMS editing gaps without changing any current content. Website base is `ab0d5fa6b727fa451a0fae799d57d9da2c3ffe69`; CMS base is `5a1e85d80c1766171182df774f775047a03807d9`. Work in the existing isolated `/tmp/roomchang-staged-site-20261202` and `/tmp/serviette-locale-editor-repair-20261202` worktrees, each on a new editing-coverage branch. Pending Sonar PR9 is separate; no admin merge override has been authorized.

## Binding constraints
- Preserve all existing published wording, prices, media URLs, ordering, metadata, markup, locale behavior, drafts, versions and production release states. Never overwrite an existing CMS record to initialize these controls.
- Existing flow stays Save Draft -> Publish to sandbox -> Publish to production with confirmation. No global source switch, operational booking/enquiry changes, real submissions or new access grants.
- Legal, warranty and consent copy remain English-only across all URL locales, matching today's rendered behavior. Their CMS records are marked `shared: true`, edited/published from English, with a clear English editor link and read-only fields in other locales. Server writes from non-English must fail clearly for shared records.
- Shared site image/link settings are English-owned and consumed across all three languages. Existing localized interface text remains localized.
- Keep original message catalogues/media files unchanged. Runtime defaults and new descriptors reproduce current values exactly; no automatic translation or content edits.
- Add to existing WebsiteText JSON storage. New page choices need only additive PostgreSQL enum values in the parent/history enum types; no column drops, data rewrites or table replacement. Root owns generated/reviewed migration, restored-DB rehearsal and all hosted operations.
- Registry expansion preserves every existing field/key/reference, including legacy keys. Add missing visible fields and explicit supported new defaults. No arbitrary extra keys, unsafe URLs, prototype keys or malformed structured content.

## Architecture and exact integration interfaces
Continue the current WebsiteText registry + localized `copy` JSON. Registry fields may have optional `kind: 'text' | 'image' | 'link' | 'warranty'`, optional `schemes` and `defaults: {en,kh,cn}`; old fields default to text. Page definitions may have `shared: true`. Missing values are displayed from current defaults without writing on mount. Only explicit user changes update the JSON map, preserving unrelated saved keys.

### Registry/text owner (Task1)
Own both `src/lib/website-text-registry.json` copies, website `src/lib/website-text.ts`, `src/i18n/request.ts`, pricing page body/stat wiring, CMS `WebsiteTextFields.tsx`, `ImageUrlPreview.tsx` controlled picker exports/new wrapper, CMS `src/lib/website-text.ts`, and `src/collections/WebsiteText.ts`, plus focused tests and generator.

Generate missing string leaves for the existing reviewed page namespaces and missing public interface namespaces. Required additions: all 22 pricing text keys plus `pricing.stat.savingsValue` default `40–70%`; header/mobile/language-switcher/floating-contact labels; all five legal namespaces (`privacyPolicy`, `termsOfService`, `cookiePolicy`, `disclaimer`, `bookingPolicy`); consent (shared English); warranty labels (Task3); site settings (Task2). Include current page/detail/form interface labels that are consumed through next-intl; retain existing editor ownership for dedicated content collections. Do not expose hidden chatbot prompts or change operational flows.

Before overlaying CMS copy, request config adds current defaults: `siteSettings: SITE_SETTINGS_DEFAULTS`, `warrantyPage: WARRANTY_TEXT_DEFAULTS`, English `consent` (matching its current direct English import), and the missing savings-value key. Fetch local documents plus English shared documents, select shared pages only from English (no duplicate page rows), then apply the existing guarded overlay. Website optional text fallback remains explicit and unchanged. Structured warranty values are not inserted into next-intl messages; Task3 reads that raw field separately.

Task1 integrates the generated descriptors `src/lib/site-settings-fields.json` and `src/lib/warranty-fields.json` from the website into both registry copies. It imports CMS `validateWarrantyTerms` from `src/lib/warranty-content.ts` and `WarrantyTermsFields` from `src/components/WarrantyTermsFields.tsx` for kind warranty. Task3 provides them. Controlled warranty widget props are `{value: unknown, onChange(value: unknown): void, readOnly?: boolean, path: string}`. It must not save on mount.

Reuse the existing tenant-safe MediaPickerControls/ImagePreview with controlled value/onChange for JSON image fields. Preserve existing native image fields and stale-drawer/tenant/permission protections. New configuration URLs permit only documented safe protocols; image use must align with website supported origins.

### Shared settings owner (Task2)
Own website `src/lib/site-settings.ts`, `site-settings.server.ts`, `site-settings-fields.json`, root locale layout metadata, director/facilities image consumers, floating-contact, footer and consent-banner components, plus focused tests.

Export `SITE_SETTINGS_DEFAULTS: Record<string,string>` and `siteSettingsFromMessages(messages: unknown)` from the client-safe module. Defaults contain current shared image URLs, social/contact destinations and global metadata strings exactly; no framework imports. The server module exports `getSiteSettings(locale?: string)` using next-intl getMessages and the same parser. The descriptor exports one registry page `site-settings`, `shared:true`, path `/pricing`; each field key is `siteSettings.<flatSettingName>` with kind/image/link/text, english default, label and optional schemes. Task1 consumes it; do not edit the registry or request.ts yourself.

Replace only fixed values with settings lookups, preserving markup/attributes and initial values. Images: default social sharing image, header/footer/contact marks where fixed, director portrait, facility building and four interior photos. Links: current floating destinations and footer contact/social destinations, preserving deliberately different WhatsApp/Telegram URL formats. Consent uses next-intl English-owned copy instead of direct JSON import but retains English language, cookie semantics and consent events. Root metadata inherits the same baseline values until a setting is explicitly published. No navigation reordering or URL-layout redesign.

### Warranty owner (Task3)
Own website `src/lib/warranty-content.ts`, `warranty-fields.json`, warranty page, warranty section of `data.ts`, a new `getPayloadWarrantyTerms` reader in `payload-source.ts`, and related tests. Own CMS `src/lib/warranty-content.ts`, `src/components/WarrantyTermsFields.tsx` and their tests; no other CMS UI/registry edits.

Export pure portable validation/types from `warranty-content.ts`: `validateWarrantyTerms(value: unknown): true | string` (null may represent intentionally unavailable terms; no coercion/trimming/reordering); `WARRANTY_TEXT_DEFAULTS: Record<string,string>` with all currently hardcoded visible warranty labels and metadata. Preserve all current fields in the website's WarrantyTerms shape. The descriptor adds page `warranty`, path `/pricing/warranty`, `shared:true`; one `warranty.terms` field kind warranty, plus `warrantyPage.<labelKey>` text fields. Do not bundle live DB content into Git.

`getPayloadWarrantyTerms()` reads the English WebsiteText warranty document through the existing correct preview/production channel and returns `{exists:boolean,terms:WarrantyTerms|null}`. Missing published CMS doc permits today's legacy Supabase fallback. A present invalid field fails explicitly; intentionally cleared/null content shows the existing unavailable notice and must not resurrect legacy terms. Transport errors never silently replace a present CMS release with older legal text. The current legacy mapper remains intact for the absent-doc transition. No live source mutations or seeding by worker.

Use a friendly structured editor for coverage rows, lists, paragraphs and contact fields, not raw JSON. Validate known keys/types/bounds/protocols and retain all existing values exactly. Tests pin baseline full/empty warranty output across en/kh/cn and prove both source selection and staging boundaries.

### Root integration (Task4)
Own page-centric nav shortcuts (Pricing copy, Price List Sections/Rows, Warranty; legal/shared editors), site-page inventory, enum-only migration/rehearsal, create-only bootstrap, all hosted reads/writes, snapshots and deployment. New editor records initialize as drafts from exact current data/defaults; existing records are always skipped. No publish of existing or new content is performed by setup. New controls remain staged until staff follow the existing publishing flow.

Acceptance: every reported field can save/preview/publish through isolated real fixtures; existing output and data hashes stay identical; shared images and English-only policies behave consistently in all languages; complete suite/build/security/tenant checks pass; operational rows exist before claiming data-backed. No destructive Git/database/disk changes or merge-policy bypass without explicit authorization.
