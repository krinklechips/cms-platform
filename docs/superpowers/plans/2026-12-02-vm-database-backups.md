# Roomchang VM Database Backups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Run verified, encrypted daily backups of both Supabase databases on the user-authorized Hostinger VM without changing editorial data.

**Architecture:** A dedicated OS user runs a systemd timer at 03:00 Asia/Phnom_Penh. Dedicated PostgreSQL backup logins read complete consistent custom-format archives over verified TLS. Age public-key encryption streams archives directly into private, atomic dated bundles; the recovery identity stays on the user's Mac. Retain 30 successful daily bundles; record failures without replacing previous good backups. A private encrypted copy on the Mac provides an independent recovery copy, with its availability limits reported explicitly.

**Tech Stack:** Python 3, PostgreSQL client matching or newer than each source, age, systemd; no CMS runtime dependencies.

**Spec:** User-approved VM backup proposal in this chat: encryption, private access, dated retention, failure checks, isolated restore test, separate recovery copy. Target verified in Hostinger: VM1650814 / srv1650814. No paid plan changes.

## Global Constraints
- Preserve all content, drafts, media, versions and publication states; no imports, production restores or destructive migrations.
- Do not place administrator database passwords, age private identities, or R2 write credentials on the VM.
- New backup logins have no write/role-creation/database-creation rights. BYPASSRLS + pg_read_all_data is required for complete exports; default read-only transactions guard accidents, not all inherited PUBLIC function access.
- Never print secrets; configuration and ciphertext directories are owner-only; no backup material in Git or public media storage.
- Validate TLS, expected project identity and role restrictions. Never use --enable-row-security to bypass incomplete-export errors.
- Preserve full database archive and security metadata. Restore rehearsals cover application schemas in isolation; distinguish Supabase-managed schemas, roles/passwords, Vault keys and platform configuration limitations.
- Media bytes need independent coverage; database metadata alone is not media backup.

## Review Focus
- Failed dump/encryption/partial writes must not publish success or prune any good backup.
- Concurrent runs must lock; timezone and retention must work across calendar boundaries.
- Secrets must not appear in process arguments, logs, manifests or committed configuration.
- Source project/role/TLS checks must prevent backing up the wrong project or using administrator credentials.
- Recovery must prove actual records/schema/history survive; a schema-only dump is insufficient.

## Task 1: Backup runner and scheduler
**Files:** ops/roomchang-backup/backup.py, config.example.json, systemd/roomchang-backup.service, systemd/roomchang-backup.timer, tests/test_backup.py.
- [x] Write and run failing tests for pipeline failure, atomic completion, concurrent lock, unsafe paths, credential redaction and retention.
- [x] Implement a small runner and private complete-bundle format with sanitized status and checksums.
- [x] Run unit/integration checks; scheduler is 03:00 Asia/Phnom_Penh with Persistent=true and bounded resource use.

## Task 2: Sources, deployment and recovery
**Responsibility:** Root owns all hosted configuration, credential handling and VM changes.
- [x] Verify both database versions and existing trusted TLS roots; obtain dedicated reader logins without changing content.
- [x] Install only required client tools; deploy runner under a dedicated OS user/private directories.
- [x] Run initial backups, decrypt using the Mac-only recovery identity, restore to private disposable databases, and record verification scope.
- [x] Configure and read back the daily timer; copy encrypted recovery bundles off VM and verify checksums.
- [x] Record media coverage, off-device recurrence and notification limits; do not claim absent protections.
- [x] Commit only source/configuration examples and sanitized operations documentation; no CMS deployment is required.
