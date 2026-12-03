# Roomchang CMS Editing Coverage Implementation Plan

> For agentic workers: use subagent-driven development with disjoint file ownership. User requests the repair; prior preferences authorize agents. Root coordinates schema/data safety and independent review.

**Goal:** Make the confirmed missing editorial controls usable without changing current content.

**Spec:** `docs/superpowers/specs/2026-12-03-roomchang-editing-coverage.md` (same contract in both repositories).

**Architecture:** Extend the existing WebsiteText registry and JSON editor with safe typed controls; no new content collection or destructive schema change. English-owned shared records serve unchanged legal/settings content across all URL locales.

**Review focus:** Existing drafts/versions skipped, exact visible parity, shared-vs-localized copy, malicious URL/JSON rejection, tenant-isolated media drawers, absent-vs-cleared warranty source semantics, real staged publication.

- [ ] Task1: expand page/interface text coverage and safe editor/overlay behavior; preserve defaults, legacy keys and locale boundaries.
- [ ] Task2: connect shared media/contact/global metadata and consent using exact current defaults; no markup/flow changes.
- [ ] Task3: add typed warranty editor/reader with exact default copy and legacy absent-record transition.
- [ ] Task4: page-centric shortcuts, additive enum migration on isolated restored DB, create-only bootstrap rehearsal, baseline content hashes.
- [ ] Task5: integrated suites/builds, independent review, visual/editor checks, concrete PRs and required approvals, deployment and read-only preservation checks.

Root records implementation progress and rulings in this plan's ignored workspace. No worker performs hosted mutations, imports, deploys, publications or merge overrides.

## Integration evidence — 3 December 2026

- Both registries retain all 257 original field definitions and expose 897 fields across 35 pages. The pricing record retains its unused legacy key as well as all current rendered keys.
- Independent review found and closed Chinese ICU default validation, public credentials filtering, snapshot order/null identity, and shared-locale production bootstrap gaps.
- Migration `20261203_032014_roomchang_editing_pages` adds only 12 choices to each of two existing enums. The historical snapshot diff proposed unrelated table work and was stopped without executing SQL. The reviewed generator used the restored enum baseline and R2-enabled current schema; its forward output contains exactly 24 ADD VALUE statements. No existing migrations were removed or reordered.
- Restored the encrypted 3 December 03:00 backup into a socket-only, isolated local PostgreSQL instance. Compared all 550 tables and 75,434 existing rows, schema and sequence state before/after the enum migration: unchanged.
- Rehearsed initializer on that restored instance: created 12 missing English drafts, skipped all 23 existing page records, preserved all existing rows in affected tables plus unrelated tables, media and production releases, and copied the five current warranty coverage rows exactly. Rerun made zero writes. No hosted initialization or publication has been performed.
- The initializer requires an explicitly supplied stored staff actor, uniquely bound Roomchang host, a write transaction and exact warranty snapshot. It never updates or deletes an existing page record.
