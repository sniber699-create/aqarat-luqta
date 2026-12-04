# Office Asset Upload Hardening — 2026-12-04

## Scope
QA/release-candidate source only. No Supabase schema, Storage objects, Edge Function deployment, or Cloudflare production Worker was changed.

## Changes
- Enforce an active office ID before upload.
- Reject empty files and files larger than 5 MiB.
- Allow only JPEG, PNG, and WebP MIME types.
- Inspect file signature bytes before upload:
  - JPEG: FF D8 FF
  - PNG: 89 50 4E 47 0D 0A 1A 0A
  - WebP: RIFF....WEBP
- Generate UUID-based object paths under the current office folder.
- Return both the object path and public URL from the upload helper.
- On successful profile update, attempt to remove replaced old assets.
- If the profile update fails, attempt to remove newly uploaded but uncommitted assets.
- Restrict cleanup paths to the current office's public office-assets URL prefix and deduplicate deletion requests.
- Existing manager API validation independently restricts logo/cover URLs to HTTPS URLs on this Supabase project and the current office folder.

## Verification performed
- Candidate packaging workflow succeeded for commit `1c8ab915b6d0b65e833553632c68142aaf8f21a3` before this report was added.
- Inner ZIP checksum matched its sidecar; ZIP integrity passed.
- All 70 internal SHA256 entries verified.
- All 8 JavaScript files passed `node --check`.
- Inline JavaScript in `cloudflare/public/office-manager.html` passed `node --check`.
- Local mocked tests passed for valid JPEG/PNG/WebP signatures, mismatched signatures, unsupported MIME, zero-byte and over-5-MiB rejection, missing office identity, foreign-office path rejection, and cleanup-path deduplication.

## Remaining limitation
These checks do not constitute a live binary Storage lifecycle test. No authenticated QA manager session was available to perform a real upload, public download, replacement, and deletion through Supabase Storage. Existing QA metadata and RLS probes are not evidence of a complete binary transfer. Keep the release gate open until that test is completed.

## Follow-up hardening — strict object-path validation
- The manager UI cleanup helper now accepts only a URL from this Supabase project with exactly two path components: the current office UUID folder and a UUID-based filename ending in .jpg, .png, or .webp.
- The manager API independently enforces the same UUID filename format, exact current-office prefix, HTTPS project origin, and absence of query/fragment components before persisting a logo or cover URL.
- This closes the earlier prefix-only validation gap for malformed or traversal-like object paths. It does not claim that an exploit occurred.
- Verification status: source reviewed after the change. A fresh scoped package was built by GitHub Actions run `47279476355` from commit `2a5a8ec1b7d9bf48a7a4db3fd1b5c70346c8be4b`. The inner ZIP integrity check passed; its SHA-256 matched the sidecar (`f23ad664a9cad296e6aa935e275d5400d48000b0caaae89affe820cdbd32eaab`); all 71 entries in `SHA256SUMS` verified; all 8 JavaScript files passed `node --check`; the inline script in the office manager page also passed. This validates package integrity and source syntax, not a live Storage transfer.
