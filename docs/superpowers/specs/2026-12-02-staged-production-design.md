# Roomchang staged production publishing

## Authorized outcome

Roomchang editors must be able to Save Draft, Publish to Preview, and then Publish to Production. Preview publication must not change production. The user authorized implementation and publication for afternoon functionality testing, choosing the existing per-document editor model by asking us to proceed rather than asking more scope questions.

## Design

- Reuse native Payload drafts and Publish to preview for the existing preview site.
- Store production releases separately from editorial documents and versions. Production reads only these released snapshots; no implicit fallthrough to preview data.
- A production release promotes the last published preview revision of the selected document and locale. It never promotes an unsaved form or latest draft.
- Shared fields, including hero images, card images, doctor photos and clinical galleries, are shared across en/kh/cn in the release. Localized text is preserved for other languages. Images inside an explicitly localized content container retain that container's language scope; do not silently rewrite translated sections or drafts.
- Copy only public editorial content into release snapshots. Preserve tenant ownership, authentication, module entitlements and native update permissions. Publishing actions require an authenticated staff publisher and same-origin protection for cookie-based requests.
- Reject stale review fingerprints with 409; promotion must reread the published source under a transaction/document lock. Draft/preview writes and production writes are separate operations.
- Production APIs are anonymous, tenant-host-scoped, published-release-only, and do not reveal release actors or preview/draft content.
- Initial production releases are an explicit bootstrap of the reviewed published CMS content, not an overwrite/import of editorial records. No legacy clinic database writes. Capture before/after editorial preservation evidence.
- No changes to other tenants' existing website publishing behavior.

## API contract for the Roomchang website

`GET https://roomchang.serviettelab.com/api/production-content/:collection`

- Returns Payload-compatible `{ docs, totalDocs, hasNextPage, nextPage, page, totalPages, limit }`.
- Supports `locale=en|kh|cn|all`, `fallback-locale=none|en`, `limit`, `page`, `sort`, and the equality filters used by the existing website readers (`where[field][equals]`). Query filtering cannot widen the resolved tenant scope.
- Returned document IDs/sourceIds and populated media/relationships retain the published website contract. Depth-one assets must be frozen or populated from released records; preview edits must not leak through relation resolution.
- Unsupported collections/hosts/locales fail closed. Draft queries never return drafts. Empty production collections remain empty, with no preview fallback.

`GET /api/production-publishing/:collection/:id?locale=en|kh|cn`

- Authenticated editor release state, including an opaque published preview revision, whether promotion is available, and current production status.

`POST /api/production-publishing/:collection/:id?locale=en|kh|cn`

- Body includes expected preview revision and explicit action. Server chooses the source snapshot; clients cannot submit release content or tenant IDs.
- Returns the new production release status. Provide a deliberate unpublish path as well; preview unpublish alone does not remove production.

## Website integration

- Integrate the already tested live-template CMS sandbox implementation into production main, retaining public Khmer navigation, English-only warranty indexing policy and stable clinical categories.
- Set `CONTENT_SOURCE=payload`, `PAYLOAD_API_URL=https://roomchang.serviettelab.com` and a separate production channel in deployable public configuration. Keep legacy clinic operations such as enquiry storage and booking slots on their existing database.
- Preview and authenticated draft readers keep using the existing CMS API. Production readers, discovery and health use `/api/production-content`.
- Cache public released content with a bounded refresh (60 seconds); authenticated previews bypass shared caches. Avoid nesting independent 60-second caches and do not cache the appointment validation directory.

## Acceptance

- Draft save does not change preview or production; preview publish changes only preview; production publish releases the reviewed content.
- Locale-targeted release preserves other translated text; shared image changes appear for en/kh/cn.
- Cross-tenant, anonymous write, stale revision and client-supplied snapshot attempts fail.
- All existing case cards, publications, media, enquiry and booking flows remain available; no real test enquiries are submitted.
- Both application suites/builds and meaningful browser flows pass before publishing. Independently review the release boundary before cutover.
