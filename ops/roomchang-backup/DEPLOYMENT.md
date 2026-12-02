# Roomchang backup deployment evidence — 2 December 2026

This standalone operational job was installed on the user-authorized Hostinger VM. It does not change the CMS runtime, editorial records, drafts, publication releases or media. No Supabase plan upgrade was made. Database access changed only through the two explicitly authorized dedicated backup logins; existing users/passwords were not replaced.

## Database schedule and recovery

- Both Supabase PostgreSQL 17.6 databases exported successfully at 17:17 Cambodia time. Each dated bundle contains two full custom-format database archives and two role/membership metadata exports, encrypted with age before reaching the VM disk.
- The dedicated system account has no interactive login. Source connections use verified TLS and dedicated database readers. Credentials and archives have private permissions; the VM has only the public encryption recipient.
- The systemd timer is enabled at 03:00 Asia/Phnom_Penh, with catch-up after downtime. Its next scheduled run is 3 December 2026 at 03:00 Cambodia time. Retention is 30 successful bundles; failures preserve previous completed backups.
- A real execution through the installed systemd service also completed successfully at 17:29:52–17:30:20 Cambodia time, with exit status 0. Its installed runner checksum matched the reviewed source. The first future calendar-triggered run has not happened yet.
- All four initial ciphertext checksums were verified on an independent encrypted Mac copy. Both archives and both role exports decrypted successfully using the Mac-held recovery identity. Role metadata omits password hashes.
- Actual isolated, socket-only PostgreSQL 18 rehearsals restored the CMS application schema (550 tables, 75,233 rows, 351 sequences) and legacy application schema (38 tables, 2,650 rows, 10 sequences). Both local servers were stopped afterward; archives remained unchanged.
- The legacy rehearsal needed the exact archived `auth` schema and `auth.role()` function plus two inert local policy-role placeholders. All 281 original selected public TOC entries, 58 selected constraints and 53 policies were preserved. Provider authentication and actual role semantics were not reproduced.

The original full archives retain managed schemas. The rehearsal covers public application recovery, not a complete Supabase platform reconstruction, ownership/grant restoration, or point-in-time equality with the live source. Platform secrets, Vault encryption keys, provider settings and runtime behavior need separate recovery planning.

## Storage and monitoring boundaries

Read-only checks found zero objects and zero buckets in Supabase Storage in both databases. R2 image/file bytes are outside these daily database backups. Database media records and URLs are included, but they are not copies of the actual media files.

The Mac pull mirror is installed as a six-hourly RunAtLoad LaunchAgent. Two real LaunchAgent executions exited 0; the second downloaded and verified the new systemd-created bundle while retaining the earlier good copy. A Mac refresh requires the Mac to be awake, logged in, online and able to use its existing SSH identity. Older verified local copies are never overwritten or pruned. The private age recovery identity must remain protected separately from the VM; losing all copies of it makes these encrypted backups unrecoverable.

The job records sanitized success/failure status and exit codes. The mirror rejects a latest backup older than 36 hours. No email/SMS or external alert delivery is configured. These checks do not constitute continuous human notification.

Focused verification passed: 17 runner tests, 11 mirror tests and 5 real local PostgreSQL recovery tests. The independent operational review found no important blockers. No CMS build or code deployment is required to install these standalone jobs.

## Separate production availability finding

The renewed website CMS-read 503s at 16:52:06–07 matched another CMS deployment, whose application became ready at 16:52:11 and live at 16:52:18. Ten read-only API checks at 17:25 returned HTTP 200, covering readiness plus services, clinical cases and technology in English, Khmer and Chinese.

The attached Render disk still prevents zero-downtime code deployments. The current application selects PostgreSQL and contains no active references to the legacy disk paths. A read-only disk inventory found old SQLite files; they were not deleted or detached. The daily database backup job does not resolve that hosting limitation. Normal CMS content publication does not require a CMS code deployment.
