# Mean Pack website integration

Mean Pack is a separate tenant on the existing Serviette Payload service.
Its `meanpack-websites` collection is enabled by a dedicated zero-price
entitlement; Roomchang subscriptions and editorial rows are not imported or
updated. Existing platform administrators retain their normal access. No new
human accounts or shared Roomchang preview credentials are created.

The one-document-per-tenant editor holds page copy, shared website text,
identity/contact links, gallery entries, crops, process stages and supporting
lists. Uploaded files belong to the document tenant. Image surfaces require images; the hero
film and video gallery entries require MP4. Required publication fields match
the consuming website contract. Incomplete drafts may be saved; invalid public
content must not be published. Phase identifiers stay fixed, while phase copy
and ordering are editable.

The public website reads published content in English, Khmer or Chinese from
the Mean Pack tenant host, verifies `CMS_TENANT_ID`, and uses 60-second ISR.
The enquiry form composes messages in the browser. Use **Shared website text**
to edit the selected locale's navigation, footer, gallery controls, enquiry
form, privacy text and accessibility labels. English references show the
original text and the placeholders to retain. Incomplete shared text can be
saved as a draft. Publish one language at a time after completing its shared
text. Drafts in other languages stay private.

## Saved draft preview

On the CMS service, set `MEANPACK_SITE_URL` to the website's HTTPS origin and
`MEANPACK_TENANT_ID` to `3` for the existing Mean Pack tenant. Set
`MEANPACK_PREVIEW_SECRET` to the same secret as the website server's
`CMS_PREVIEW_SECRET`. Set `CMS_PREVIEW_API_KEY` on the website server using a
separate Mean Pack tenant service user. Local development accepts a loopback
HTTP origin.

Save a draft, then use **Show preview** or **Preview in new tab**. The
preview opens the selected website page and locale and reads the latest saved
content. Shared content and the full website editor use the homepage preview. Access requires a saved Mean Pack-owned document and membership
in the configured tenant or the platform administrator role.

## First import

Run `scripts/onboard-meanpack.ts --website-source <Meanpack checkout>` with an
explicit CMS database and storage configuration. The script uses the existing
Enoch platform administrator for the editorial audit trail, creates the tenant
and entitlement when missing, and imports the current source files and content.
It refuses to replace an existing website document, including saved drafts.
It creates no staff passwords or keys. Never rerun it to refresh staff content.

`--metadata-only-fixture` is restricted to loopback databases and is only for
disposable storage-independent tests. It must never be used for the public site.

## Fill existing translations

Use the published English API backup for site document 1 and the reviewed
website checkout containing the translation files. Run with the explicit CMS
database, Payload secret and storage environment. Set
`MEANPACK_LOCALIZATION_ACTOR_ID` to an existing platform administrator's
numeric user ID.

```sh
node --import tsx scripts/localize-meanpack.ts \
  --website-source /path/to/Meanpack \
  --baseline /path/to/published-en.json \
  --tenant-id 3 --document-id 1 --actor-id "$MEANPACK_LOCALIZATION_ACTOR_ID"
```

The default run reports write counts from a read-only transaction. Add
`--apply` after reviewing the counts. The script rechecks English source and
related media, refuses unpublished editor changes, and commits the missing
website and alt text in one transaction. Locale writes run in English, Khmer,
Chinese order. A repeat run should report zero writes.

## Migration and verification

`20261102_063727_meanpack_website` adds 40 website/version/locale tables and one
nullable document-lock relation. It enables RLS on the new tables. The generated
unrelated removals of legacy nested-block tables were deliberately excluded.
The predecessor's schema entries remain in the new snapshot. Existing tables,
drafts and media are retained. Roll back the application if necessary; the down
migration refuses to discard editorial data.

`20261201_120000_meanpack_interface_copy` adds nullable JSONB columns `ui` and
`version_ui` to the existing Mean Pack locale and version locale tables.
Existing published locales and drafts keep their values. Fill the published
English `ui` and the target locales through the localization onboarding before
switching the public website to the CMS-driven interface. The migration keeps
the editorial data when the application code is rolled back. A restored-database
rehearsal matched all 71,447 predecessor rows across 548 tables after migration
and verified separate English and Khmer draft and published reads.

The original website migration's rehearsal verified 58,996 predecessor rows across
500 tables unchanged, same-tenant reads, cross-tenant denial and draft/publish
separation. The historical detail-address test applies later additive
migrations only after its original predecessor/index assertions, so its runtime
uses a schema matching current collection configuration.

The portal needs its custom domain on the existing Render service and an exact
`https://meanpack.serviettelab.com` entry in `CMS_TRUSTED_ORIGINS`. Tenant host
navigation uses persisted entitlements plus the shared media library.
