# Meanpack business CMS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tailor Meanpack's CMS to its agricultural packing business while preserving current content and Roomchang behavior.

**Architecture:** Add Meanpack-specific presentation to the existing tenant-aware admin shell. Preserve the singleton schema and native forms. Validate multilingual publishing through the existing locked Payload transaction.

**Tech Stack:** Payload 3.91, Next.js 16.4.6, React, TypeScript, native node:test and happy-dom.

**Spec:** docs/superpowers/specs/2026-12-01-meanpack-business-cms-design.md

## Global Constraints

- Existing Meanpack content, IDs, field paths, media relations and tenant remain unchanged.
- Roomchang content, environment and existing presentation/publication behavior remain unchanged.
- Use existing Payload UI, access checks, editorial locks, revision checks and transactions.
- No database migration, new dependency, content import, tenant creation or credential rotation.
- Meanpack URLs never fall back to Roomchang settings; access-filtered actions use persisted singleton identity.
- Incomplete translations can be saved as drafts. Publication must preserve valid public content in all supported languages.

## Review Focus

- Unknown/foreign tenant context or a missing permission must not expose Meanpack editing actions.
- Section deep links, language changes and preference restoration must not lose unsaved fields.
- Partial edits and reordered or new shared rows must align translated values by stable IDs.
- Failed all-language publication must leave all public locales unchanged, including other-language drafts.
- Missing or unsafe preview configuration must not point Meanpack staff at Roomchang or an arbitrary URL.

### Task 1: Meanpack workspace and dashboard

**Files:** Create src/lib/meanpack-workspace.ts, src/components/MeanpackDashboard.tsx and tests/meanpack-workspace.test.ts. Modify PlatformNav, TenantNavigation, TenantNavBanner, PlatformDashboardView and site-activity only where needed.

**Interfaces:** A pure Meanpack presentation helper supplies public/preview destinations and environment copy. A permission-filtered singleton read supplies its persisted ID. Existing dashboard components remain the fallback for other tenants.

- [ ] Write behavior tests for Meanpack destinations, permission-aware actions, incomplete state, bounded activity queries and unchanged Roomchang output. Watch the relevant new assertions fail.
- [ ] Implement the smallest tenant-scoped presentation and dashboard using existing admin styles. Render no dental quick-add or Roomchang unmodeled-page panels in Meanpack.
- [ ] Run focused tests and TypeScript. Expected: all pass and existing Roomchang assertions unchanged.
- [ ] Commit the task.

### Task 2: Business editing sections

**Files:** Create src/lib/meanpack-sections.ts, src/components/MeanpackWebsiteTabs.tsx, src/components/MeanpackRowLabel.tsx and tests/meanpack-business-editor.test.ts. Modify src/collections/MeanpackWebsites.ts and the generated import map.

**Interfaces:** Stable section keys map to native tab indices and labels. Dashboard links use these keys. Native field paths and database schema remain unchanged.

- [ ] Write editor behavior tests for section entry, native preference use, row labels, language-specific guidance and a field-path/locale/schema fingerprint equal to the baseline. Watch new behavior fail.
- [ ] Reorganize native tabs and label existing fields/arrays for crops, packing, quality, gallery and buyer contact. Keep native forms and permission/read-only state.
- [ ] Run focused tests and TypeScript. Expected: all pass; field-path and localization fingerprints unchanged.
- [ ] Commit the task.

### Task 3: Safe multilingual publishing and release

**Files:** Modify src/collections/meanpack-publication.ts, MeanpackWebsites publication hooks and the Meanpack publish control. Add tests/meanpack-multilingual-publication.test.ts and focused UI tests. Update relevant documentation.

**Interfaces:** A projection of shared fields aligns locale rows by ID. Single-language publication checks its effect on other published locales. Explicit all-language publication validates the active candidate and saved translated drafts inside the existing transaction before native publication.

- [ ] Write regressions for new/reordered rows, hidden crops, draft saving, missing translated media alt, active-only changes, all-language success, full rollback, stale revisions and a foreign tenant editor. Watch each defect fail before its fix.
- [ ] Implement Meanpack-only validation and an explicit all-language publish action using native form submission. Preserve Roomchang controls and active-locale publication semantics.
- [ ] Run the full suite, TypeScript, focused lint and a production build against an owned local fixture. Expected: green with existing baseline skips identified.
- [ ] Verify real admin desktop/mobile navigation and publishing controls on a local fixture, and unchanged Roomchang views.
- [ ] Commit, create a review package and dispatch one fresh whole-branch reviewer. Address material findings in one TDD fix pass, then rerun required checks.
- [ ] Capture current hosted content fingerprints, deploy the authorized CMS change, verify Meanpack and Roomchang runtime health and matching content fingerprints. No content writes are part of rollout.
