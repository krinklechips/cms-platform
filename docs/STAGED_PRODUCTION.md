# Roomchang staged publishing

Save Draft remains private. Payload's native **Publish to preview** updates the preview website. **Publish to production** promotes the saved, published preview for the active document and language. Unsaved form data is never sent to production. Shared image fields update every already-released language; translated fields and explicitly localized containers keep their prior releases in other languages.

Production reads never query editorial documents, drafts, versions or live media relationships. Frozen depth-one media and relationships are stored with each release. A later draft, preview publish, caption edit, preview unpublish or source deletion leaves production unchanged. Existing uploaded files are protected by the CMS media replacement rules. Use **Remove from production → Unpublish from production** in the source editor to deliberately remove a released language before deleting its source document.

## API

All routes require the configured Roomchang tenant host. The platform host, unknown hosts and other tenants are denied. Other tenants' existing publishing flow is unchanged.

- `GET /api/production-content/:collection?locale=en&fallback-locale=none&limit=100&page=1&sort=order&where[slug][equals]=implants` is anonymous. It returns `{ docs, totalDocs, hasNextPage, nextPage, page, totalPages, limit }`. Locales: `en`, `kh`, `cn`, `all`; fallback: `none`, `en`; limit: 1–1000. Equality filters apply only to frozen snapshots and cannot widen tenant scope. `draft=true` has no effect. A language that has not been released is omitted. The English fallback uses released English content only.
- `GET /api/production-publishing/:collection/:id?locale=en` requires a staff publisher and returns `{ locale, previewRevision, canPublish, productionPublished, productionRevision, releasedAt, previewUrl }`. Revisions are opaque fingerprints of all publicly published locale snapshots, including populated media. A draft-only record has `previewRevision: null` and `canPublish: false`.
- `POST /api/production-publishing/:collection/:id?locale=en` accepts exactly `{ "action": "publish", "expectedRevision": "<GET fingerprint>" }` or `action: "unpublish"`. A changed preview returns HTTP 409. Source collection native published-state update permission, staff role, host, tenant membership, module entitlement and browser origin checks are enforced. The source is reread under the native editorial transaction lock. No client content or tenant ID is accepted.

Publication controls preserve the native draft iframe and current-language editor. The optional published-preview link uses the same collection/page mapping as the native preview.

## Additive deployment

Migration `20261202_140000_production_releases` creates only `production_releases` and `production_release_events`, their indexes, tenant foreign keys and RLS settings. It has no editorial/version/media writes and no destructive rollback. Current snapshots and release events are inaccessible through native REST/GraphQL, including for staff; the scoped endpoints above are the supported interface.

Production remains empty until explicit publication or bootstrap. Switch the website to `/api/production-content` only after release records have been verified. Public responses require revalidation; the website owns the bounded refresh cache.

## Production cache refresh

Set the same `ROOMCHANG_PRODUCTION_REVALIDATE_SECRET` in the Render CMS and the Roomchang production Vercel environment. Deploy the website receiver before enabling the CMS sender.

After a production publish or unpublish commits, the CMS notifies `https://www.roomchang.com/api/revalidate-production` with only the collection slug. Pages that read that collection refresh on a subsequent visit, across languages. Vercel can serve its last successful response while refreshing. If notification fails, the website's existing timed refresh still applies. Editorial saves and sandbox publishes do not use the production webhook.

## Initial bootstrap

Use the real CMS server environment privately, including the existing storage configuration. Do not paste credentials into commands or logs. The script does not apply migrations.

```sh
# Read-only candidate inventory and preservation fingerprints:
npm run bootstrap:roomchang-production
# Explicitly create missing release records:
npm run bootstrap:roomchang-production -- --apply
```

The script seeds only currently anonymously readable, published Roomchang CMS documents. All three locale snapshots come from published parents with fallback disabled. It never imports or updates editorial rows, translations, drafts, versions or media. It fingerprints raw parent/version/media data before and after and fails if those fingerprints differ (concurrent editorial activity can also cause a difference). Existing release records are skipped, including intentionally unpublished records; rerunning bootstrap cannot undo a later release decision. Transactions commit per document, so a failed run can be resumed safely.

For a remote bootstrap without direct database credentials, an authorized Roomchang staff publisher can `POST /api/production-bootstrap` with exactly `{ "action": "bootstrap" }` using normal Payload authentication. This uses the same initial-release-only helper and checks native publication permission for every document; an anonymous or foreign-tenant account is rejected. API keys confer only their account's existing permissions. Cookie requests require the same CMS origin. The response reports `{ apply, tenant, candidates, created, skipped, run, tablesWritten }`; no content or actor metadata is returned. The remote route writes only `production_releases` and `production_release_events`; capture external preservation evidence separately when using it.

There is no preview/draft/legacy-data fallback on the production channel. Removing the website's production-channel configuration can restore its prior deployment behavior without deleting release storage or editorial history.
