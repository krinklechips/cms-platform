# Roomchang publishing toolbar

The user's CMS screenshot and the approved staged publishing flow are canonical: keep four main actions in one native document-control row — **Save Draft**, **Preview**, **Publish to preview**, **Publish to production**. Preserve the user's existing unsaved editor tab; verification uses isolated fixtures or a separate browser tab. No editorial/API/storage/schema changes are authorized by this UI task.

Use Payload 3.91's documented `edit.SaveDraftButton` and `edit.PublishButton` slots. The Save Draft slot renders the unchanged native draft button plus one native split Preview control using the existing live-preview iframe context. The Publish slot renders the unchanged native publish operation next to production promotion. A tiny optional native `localeLabel` prop in the existing UI patch supplies Roomchang's preview-stage label in active-locale mode; other tenants omit it and retain current behavior. The separate Roomchang `PublishingStatus` preview row is removed. Production status is a compact inline badge.

The Preview dropdown contains the draft-in-new-tab action. The production dropdown contains its published-preview link and deliberately named production unpublish action, which remains available independently of the native three-dot menu's create/delete permission requirements. Normal dropdown keyboard, focus and dismissal behavior comes from Payload components. No DOM relocation or replacement form state is used.

Alternatives considered: copying native publish submission logic would duplicate validation and locale behavior; moving toolbar DOM would risk editor state and accessibility. Native slots plus the narrowly scoped optional label retain the existing publishing boundary and permissions. Meanpack and other tenants retain their existing controls.

Already released preview revisions disable redundant production promotion. Unsaved/processing/uploading state, native publish permissions, expected-revision requests and stale/error behavior remain guarded. Production removal remains accessible in its dropdown, even when promotion is unavailable.
