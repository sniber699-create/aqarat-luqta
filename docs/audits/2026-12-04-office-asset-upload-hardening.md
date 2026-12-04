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

## Verification status at initial review
At the time of the initial source review, no live binary Storage lifecycle test had been run, so the release gate remained open. This limitation was superseded by the live QA lifecycle evidence recorded below. The office-manager UI save/replacement/public-branding flow remains open.

## Follow-up hardening — strict object-path validation
- The manager UI cleanup helper now accepts only a URL from this Supabase project with exactly two path components: the current office UUID folder and a UUID-based filename ending in .jpg, .png, or .webp.
- The manager API independently enforces the same UUID filename format, exact current-office prefix, HTTPS project origin, and absence of query/fragment components before persisting a logo or cover URL.
- This closes the earlier prefix-only validation gap for malformed or traversal-like object paths. It does not claim that an exploit occurred.
- Verification status: source reviewed after the change. A fresh scoped package was built by GitHub Actions run `47279476355` from commit `2a5a8ec1b7d9bf48a7a4db3fd1b5c70346c8be4b`. The inner ZIP integrity check passed; its SHA-256 matched the sidecar (`f23ad664a9cad296e6aa935e275d5400d48000b0caaae89affe820cdbd32eaab`); all 71 entries in `SHA256SUMS` verified; all 8 JavaScript files passed `node --check`; the inline script in the office manager page also passed. This validates package integrity and source syntax, not a live Storage transfer.


## Live QA Storage lifecycle follow-up — 2026-12-04

- The isolated authenticated QA workflow [47294205726](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294205726) ran the office-manager Storage lifecycle test successfully (**1 passed**): upload a UUID-named office asset, read it through its public URL, delete it with the authenticated manager session, then confirm the exact object is absent from the authoritative Storage listing.
- This upgrades the prior verification from local mocks/source review to a real binary Storage lifecycle in the isolated QA project.
- The test does not yet exercise the office-manager page's logo/cover form save, replacement cleanup after a successful profile update, rollback cleanup after a failed profile update, or final public office branding display. Those UI/integration checks remain open.
- No production Storage bucket, object, database, or Worker was changed.


## Office branding UI and failed-save cleanup — live QA verification

- Authenticated workflow [47295814153](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47295814153) passed **13/13** tests, including the browser-based office branding scenario.
- The test signed in through the real office-manager page, replaced both logo and cover using actual file inputs, saved via `manager-api`, and verified that the public office profile rendered and loaded both new images.
- It then exercised the failure path: a new logo upload followed by an invalid office slug. The UI received the expected validation error and removed the uncommitted uploaded object; the test confirmed absence through the authenticated Storage object-list API.
- The test restored the original logo and cover object bytes and URLs, then removed all temporary test uploads. A read-only QA query confirmed the original URLs remain and exactly two office-assets objects remain under the office folder.
- The QA office fixture was given placeholder contact values solely because the actual UI requires at least one contact method before saving. These values exist only in the isolated QA project; production was not changed.
- The live UI success path, old-asset replacement cleanup, failed-save cleanup, and public branding rendering are now verified. Production remains unchanged.


## Full-folder reconciliation after overlapping QA attempts — 2026-12-04

- The authenticated browser test cleanup now lists the entire office-assets folder through the Storage API, keeps only the exact original logo and cover paths, deletes every other object, and verifies the folder contains exactly those two paths.
- Authenticated workflow [47297814857](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814857) passed **17/17** tests with this stronger cleanup.
- A read-only QA database query after completion confirmed exactly **2** objects remain for the test office and that the office row still points to those original logo/cover URLs. No temporary JPG/PNG objects remain.
- The QA-only placeholder contact values remain to satisfy the office-manager UI's required contact validation. Production data and services remain unchanged.
