# Production confirmation implementation plan

**Goal:** Apply the user's sandbox terminology and require explicit confirmation before production publication.

**Architecture:** Keep native SaveDraft/Publish slots and the optional native locale-label prop. Add a document/language-scoped ConfirmationModal and capture its expected revision before any POST.

**Spec:** ../specs/2026-12-02-production-confirmation-design.md

- [x] Watch regression tests fail for direct publication, missing confirmation and the old sandbox label.
- [x] Implement Roomchang sandbox labels, native production confirmation, captured intent and context invalidation; remove the unwanted production-menu link.
- [x] Verify cancel/focus restoration, one confirmed captured POST, stale errors, context/dirty/permission guards, en/kh/cn native publication and other-tenant defaults.
- [ ] Run the full suite, targeted lint/typecheck and isolated build, then commit and prepare a reviewable PR. Do not merge, deploy or write hosted CMS data before root review.

## Verification

The old UI failed the regression by sending one POST on the initial production click. The native ConfirmationModal integration now passes with the real ModalProvider and focus trap: opening/cancel sends zero POSTs, Cancel receives focus and returns it to the trigger, confirmed publication sends one captured-revision POST, refreshed sandbox status cannot replace the captured revision, HTTP409 is visible, and dirty/processing/upload/permission/document/language changes invalidate pending confirmation. Repeated confirmation sends only one POST. Native en/kh/cn sandbox labels/submission and other-tenant defaults pass.

Full `npm test`: 850 tests, 840 passed, 10 existing skips, zero failures. Targeted ESLint, `npx tsc --noEmit`, diff checks and isolated SQLite `npm run build` pass. One earlier focus assertion was corrected to await native focus-trap returnFocus after React unmount and compare scalar values instead of formatting the DOM graph. No hosted CMS, editorial, schema or API writes were performed.

Final root review requested human document titles without technical IDs or collection slugs; the modal now uses the native human title or “this document”, with targeted and full-suite coverage. The separately owned readiness manifest commit is included, aligning `render.yaml` with `/api/users/me`; its YAML parses successfully. Merge and deployment remain root's responsibility after PR review.
