# Staged CMS Production Publishing Plan

**Goal:** Deploy the authorized preview-to-production CMS publishing flow for Roomchang.

**Spec:** ../specs/2026-12-02-staged-production-design.md

## Work ownership

- CMS worker owns the isolated `/tmp/serviette-staged-production-20261202` backend, CMS controls, schema migration and integration tests.
- Root owns `/tmp/roomchang-staged-site-20261202` website integration, deployment, hosted preservation evidence and end-to-end verification.
- Other active repository work must be preserved; CMS base is 700230b and includes Meanpack changes outside this task.

## Tasks

- [ ] CMS: production release storage and scoped read/publish APIs; native editor control and status; explicit bootstrap helper; additive migration; RED/GREEN integration tests; full suite and build.
- [ ] Website: merge tested sandbox content consumers into current production; resolve locale, category and SEO conflicts; production channel reader; cache and draft isolation tests; full suite and build.
- [ ] Verify local staged flow, locale preservation, shared images and cross-tenant denial; independent review.
- [ ] Capture editorial/version preservation fingerprints; deploy additive CMS release infrastructure; bootstrap only production release records; verify no editorial/draft changes.
- [ ] Deploy website preview and production via GitHub integration, preserving the existing public source until the production API is ready.
- [ ] Verify the live read channel, publish stages and representative/full public routes, then record operational instructions and rollback references.
