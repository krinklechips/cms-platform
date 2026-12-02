# Sandbox publication and production confirmation

The user's exact direction is: buttons must say **“Publish to sandbox”** and **“Publish to production”**; clicking production must open a confirmation window before any publication request; remove **“View published preview”** from the production menu.

Keep the approved four-action toolbar and native locale publication behavior. Only Roomchang passes `localeLabel="Publish to sandbox"` to the existing native PublishButton. Other tenants retain their labels and behavior. The production dropdown retains the less frequent production unpublish action and has no preview link.

The primary production action opens Payload's native ConfirmationModal, titled **“Publish to production?”**, identifying the current document by its human title (or “this document”) and selected language and stating that the saved sandbox is promoted and shared images affect all languages. Capture the document, language, endpoint and sandbox revision at opening. Cancel sends no request. Only confirmation sends the production POST with that captured revision. Native focus trapping and return focus remain intact.

A document/language change remounts the scoped production control, closes its old modal and clears the pending intent. Dirty, processing, uploading or permission changes invalidate pending confirmation. Existing server stale-revision protection and visible errors remain unchanged. No API, schema, storage or hosted editorial modifications are part of this task.
