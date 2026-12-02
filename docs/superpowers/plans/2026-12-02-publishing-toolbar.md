# Publishing toolbar implementation plan

**Goal:** Replace Roomchang's stacked control rows with four clear native actions while preserving the editor and the two-stage publish boundary.

**Architecture:** Native SaveDraft/Publish component slots own the visible controls. Existing iframe context and production endpoint request logic stay in client components. The optional locale-label patch changes display text only.

**Spec:** ../specs/2026-12-02-publishing-toolbar-design.md

## Constraints

- UI, native UI patch, associated tests and small CSS only; no APIs, schema or hosted content writes.
- Do not interact with the user's existing dirty browser tab.
- Meanpack and non-Roomchang behavior is unchanged.
- Retain native form submission, current-locale publishing, validation, permissions, processing and concurrency protection.

## Steps

- [x] Add failing UI/native-bundle regressions for slot order, locale label/submission, compact Preview/dropdowns and production guards.
- [x] Implement the two slot wrappers, existing-row suppression and optional native locale-label prop.
- [x] Compact production controls and move secondary actions into Payload split dropdowns; preserve errors and loading status.
- [x] Generate the native patch/import map; run targeted UI/native tests, full tests and an isolated build.
- [ ] Independent reviewer: verify fresh vendor-patch replay and review the resulting UI-only diff.
- [ ] Commit the UI-only change for root review; do not push or deploy.

## Verification evidence

Full `npm test`: 850 tests, 840 passed, 10 existing skips, zero failures. Targeted native/UI/Meanpack checks pass; both installed PublishButton leaf and shipped bundle preserve en/kh/cn publication intent and default labels. `npx tsc --noEmit`, targeted ESLint (zero warnings/errors), `git diff --check`, and an isolated SQLite `npm run build` pass. Hosted visual verification belongs to root in a separate browser tab after deployment; the existing user draft tab was never touched.
