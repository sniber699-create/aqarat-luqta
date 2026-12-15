# Admin suite compatibility audit
Date: 2026-12-14
Branch: release/admin-suite-prep-2026-12-14

## Confirmed existing backup panel
The production repository already contains a separate installable admin PWA under `admin/`:
- `admin/index.html`
- `admin/manifest.webmanifest`
- `admin/admin-sw.js`
- `wrangler.admin.jsonc` deploys the separate `aqarat-luqta-admin` Worker from `.deploy/admin`.
The admin service worker deliberately does not cache authenticated data. Preserve this separation and behavior. The backup panel should remain a separate route/app for the same top-level admin identity, not a second user account.

## Exact production/test UI delta
Production `admin/index.html` currently has tabs:
- users
- listings
- offices
- sponsored
- maintenance

Test integration `admin/index.html` adds:
- completions tab and sales/rentals history view.
- role-aware admin/moderator display.
- user search by name/email.
- user status display and suspend/restore controls.
- role selector and guarded user deletion controls.
- links to customer request management and private admin messages.
The test UI is configured to the TEST Supabase URL/key. It must not be copied wholesale into production.

Production admin HTML is about 41.5 KB and test HTML about 43.7 KB at this audit. Preserve production-only maintenance settings, sponsored-ad UI, office management and current styles while selectively porting the new controls and their event handlers.

## Exact production/test Edge Function delta
Production `admin-api` currently exposes:
- confirm_user
- create_office
- delete_listing
- get_maintenance
- list_listings
- list_offices
- list_users
- overview
- resend_confirmation
- set_listing_status
- set_maintenance
- set_office_status
- update_office

Test `admin-api` additionally exposes:
- delete_user
- get_my_role
- list_completions
- owner_complete_listing
- restore_user
- set_admin_conversation_status
- set_user_role
- suspend_user

The test Edge Function is materially larger (about 43.4 KB vs 26.6 KB). Do not replace production function wholesale. Merge actions into the production function only after reviewing their exact dependencies and preserving the existing production actions.

## Authorization boundary required
- Existing primary admin email `sniber699@gmail.com` is confirmed to have profile role `admin` in production.
- Never demote or replace that account.
- Only primary admin can assign/revoke `ad_moderator`, suspend/restore/delete users, manage offices/settings/sponsored ads, read admin-to-user messages, and view full sales/rentals history.
- Ad moderator may only list and moderate ads. The server must enforce this independently of hidden UI controls.
- Office manager/employee permissions must remain unchanged.
- Sale/rent completion is owner-declared in the owner UI; office listing completion is restricted to the office manager. The platform admin views the audit history and does not approve each sale/rental.
- A moderator must not be able to publish/reject by calling an admin-only action directly unless the backend explicitly authorizes that limited operation.

## Required migration reconstruction
The live test database schema is ahead of the checked-in test migration file. Reconstruct from actual catalog definitions, not by copying one migration file. Include and independently review:
- role constraint change to include `ad_moderator`.
- listing sold/rented audit columns and `listing_completions`.
- `user_moderation`.
- `admin_conversations` and `admin_messages`.
- exact RLS policies, grants, indexes, foreign keys, triggers, and private storage bucket/policies for message attachments.
- required helper functions and exact Edge Function dependencies.
- customer request/chat/reporting tables are a separate feature set and must be included only if the release explicitly includes them.

## Release blockers
1. Production Edge Function and frontend are not yet integrated.
2. Production database lacks the new administrative tables and role support.
3. Test-only private message storage policies have not all been proven by a successful end-to-end admin-upload test.
4. Production signup/auth settings are intentionally out of scope.
5. The production admin UI and test UI differ; a wholesale replacement risks losing maintenance, sponsored ads, and office functions.

## Safe next steps
1. Build a reviewed migration from live test catalog definitions.
2. Port the admin UI features selectively into this release branch, keeping production Supabase constants and existing features.
3. Merge Edge Function actions and add explicit authorization tests for admin, moderator, office manager, employee, and unrelated member.
4. Prepare the separate backup PWA from the existing admin Worker assets; do not make it the primary platform panel.
5. Run syntax checks and non-destructive integration checks in a preview/test project.
6. Only after owner sign-off, apply production migrations and deploy the production functions/Workers in a controlled sequence.


## Migration draft status
A draft SQL migration has been added at:
`supabase/migrations/20261214223000_admin_suite_core_draft.sql`

It was reconstructed from the test catalog for:
- `ad_moderator` role support and helper function.
- sold/rented listing fields, status constraint, guard trigger, and completion history table.
- user moderation state.
- private admin conversations/messages, column-scoped authenticated grants, and RLS.
- private 20 MB attachment bucket and authenticated read/upload policies.

This file is a release-branch draft only. It has NOT been applied to either database. Before any production application, review it against production object names, existing triggers/policies, migration history, and the final Edge Function implementation. In particular, keep the production role for the existing primary admin unchanged and preserve all current office/listing guards.


## Integration progress — release branch only
The following integration work is now prepared on `release/admin-suite-prep-2026-12-14`:

### Admin API draft
- Replaced the release-branch `supabase/functions/admin-api/index.ts` with the test-proven function source, retaining all production action names and adding the new actions.
- Kept the primary `admin` role as the only role allowed to use user management, offices, sponsored ads, maintenance, private admin messages, and completion history.
- `ad_moderator` is allowed only `get_my_role`, `list_listings`, and `set_listing_status`; the status allowlist is pending/published/rejected/paused only.
- Owner sale/rent completion is a separate action, authorized by personal listing ownership or active office-manager membership. Employee accounts are not authorized.
- Admin user-role assignment cannot create another `admin`; office members cannot be assigned ad-moderator.
- User deletion is guarded by linked-record checks; referenced users must be suspended rather than deleted.
- Added production-only `supabase/functions/shared/site-url.ts` so confirmation redirects resolve only to the production site URL.

### Main admin UI draft
- Selectively merged role-aware user management, search by name/email, suspension/restoration, guarded deletion, and sales/rentals history into the existing production admin UI.
- Preserved production maintenance settings, office management, sponsored-ad management, visitor statistics, and existing layout.
- Added ad moderation pause/restore controls. Completed sale/rent records are shown as completed and are not given admin-side sale/rent confirmation buttons.
- Added a link to the private admin inbox.
- JavaScript syntax parsed successfully; referenced DOM IDs were checked with no missing IDs.

### Private administration messages
- Added `messages.html` for signed-in users to start free-form private conversations with the administration, reply, and attach supported images/videos.
- Added `admin/messages.html` for the primary admin to start conversations, reply, manage open/closed state, and review attachments.
- Both pages use the production Supabase URL and the exact production publishable key; no test project URL/key remains in these pages.
- Both page scripts passed JavaScript syntax parsing.
- The admin inbox uses route-relative navigation so it works at both `/admin/messages.html` on the platform and `/messages.html` on the independent admin Worker.

### Backup admin PWA
- The independent Worker workflow already copies `admin/index.html`, `admin/messages.html`, the manifest, service worker, and icons into its own root.
- Admin inbox and service-worker links were made route-relative so the same UI works under the platform `/admin/` route and the independent Worker root.
- Updated the manual backup-worker workflow's verification check to match the relative service-worker registration.
- The backup Worker deployment workflow remains manual and still requires the explicit `DEPLOY-ADMIN` confirmation. It has not been run.

### Production schema facts checked read-only
- Current production profile roles are only `admin` and `member`; the primary admin remains `admin`.
- Current production listing statuses are `published`; existing status check constraint permits pending/published/rejected only.
- The draft migration now extends the status constraint to include `paused`, `sold`, and `rented`, adds the new audit/messaging tables and private bucket policies. Phone search is not included because the current production profile schema has no phone field; registration/profile phone changes remain separate from this admin release.
- No production SQL, Edge Function, Worker, Auth setting, or data was changed.

## Remaining release gates
1. Final SQL review against all production RLS policies, grants, triggers, and foreign keys; do not apply the draft migration as-is without this review.
2. Validate the private attachment read/upload policies in a production-like isolated environment, especially the admin upload path.
3. Re-check the admin API action authorization matrix against primary admin, moderator, office manager, employee, and ordinary member.
4. Review the final Git diff and deployment ordering across database, Edge Function, public site, and independent admin Worker.
5. The production signup/Auth confirmation behavior is not changed by this release draft.
6. No merge to `main`, production migration, Edge Function deployment, or Worker deployment is authorized until the owner gives the final go-ahead.


## Dual-panel delivery model (approved)
The same administrator application source is now prepared for two delivery paths:
- In-platform primary panel: `https://aqarat-luqta.sniber699.workers.dev/admin/`
- Independent backup panel: `https://aqarat-luqta-admin.sniber699.workers.dev/`

Both paths package the same `admin/index.html`, `admin/messages.html`, manifest, service worker, and icon assets, using relative asset links so the app works from either base path. The public home page exposes the in-platform admin link only when the signed-in profile role is `admin`. The independent Worker remains separately deployable as backup.

The user messaging page is packaged at the public root as `/messages.html`; the admin inbox is available as `/admin/messages.html` in-platform and `/messages.html` on the independent backup Worker.

## Current release-branch additions
- Public home page: owner sale/rent completion controls, ad-moderator role recognition, and admin-only entry to the in-platform full admin dashboard.
- Admin API: owner-only sale/rent completion, moderator-only listing review actions, user role/suspension controls, guarded account deletion, completion history, and admin conversation status.
- Listing moderation statuses include a distinct `paused` state; sale/rent is not a moderator action and is recorded through the owner completion endpoint.
- User-to-admin and admin-to-user messaging pages with optional subject, free-form body, emoji, private image/video attachments.
- Public and independent admin deployment workflows package the required pages but remain manual-confirmation workflows. Neither has been triggered.

## Remaining blockers before release
- Non-deploying validation workflow passed on commit `859443e9d73db8536560971160f0b2b8615dde2c`: Deno TypeScript check, PostgreSQL SQL parser for the draft migration, inline JavaScript syntax for all four pages, deployment workflow YAML/shell syntax, manifest JSON, and required asset/link checks.
- Review the full migration against production policies/grants and the deployed Edge Function one last time.
- In-platform `/admin/` and backup Worker root use relative manifest, inbox, icon, and service-worker paths; both deployment workflows package the matching files.
- Keep production migration, Edge Function deployment, and both Worker deployments separate and ordered; do not run any until the final release confirmation.


## Office-role isolation hardening
- The release migration now includes database triggers preventing an `ad_moderator` from receiving or accepting an office membership/invitation, and preventing a current office member from being promoted to `ad_moderator`.
- The production admin API also rejects assigning an ad moderator as an office manager before creating the office.
- This leaves all existing office manager/employee workflows unchanged for ordinary member accounts while enforcing the separation of platform moderation and office roles.

## Latest static validation
The latest release-branch CI run completed successfully:
- Deno TypeScript check for `admin-api`.
- PostgreSQL SQL parser check for the migration draft.
- JavaScript syntax checks for the shipped HTML pages.
- Deployment workflow YAML/shell validation.
- Admin PWA manifest and asset packaging checks.

These checks are static/structural only. They do not prove live database policy behavior or upload authorization, and they do not represent a production deployment.


## Live schema reconciliation — 2026-12-15 (read-only)

The deployed schemas were queried directly; this supersedes any assumption that the test schema can be copied verbatim:

- Production `profiles_role_check` currently permits only `member` and `admin`. The test schema already permits `ad_moderator`.
- Production `listings_status_check` currently permits only `pending`, `published`, and `rejected`; it has no `sold_at`, `sold_by`, `rented_at`, or `rented_by` columns.
- Test listings already have the four completion columns and permit `sold` and `rented`. Test also has an existing `guard_listing_completion_fields` trigger on `listings`; production does not have that trigger. The draft migration was corrected to drop both possible trigger names and create one canonical trigger, avoiding duplicate guards when tested against the existing test schema.
- Production has no `listing_completions`, `user_moderation`, `admin_conversations`, or `admin_messages` tables in its current schema. Test has these tables and their current policies.
- Test `user_moderation` is a current-state row keyed by user_id, not a full event-history table. UI/docs must not describe it as a complete suspension/restoration audit trail unless a separate append-only history table is added.
- Test message schema requires a non-empty `body`. The current user/admin UI satisfies this for attachment-only sends by inserting the visible placeholder `📎 مرفق`; therefore the migration's non-empty body check is compatible with the shipped UI. Do not silently relax the check without updating the UI and validating both clients.
- The migration draft now adds `category` and `attachments` with `ADD COLUMN IF NOT EXISTS` as an upgrade-safe fallback, and uses the existing canonical listing guard trigger name.

The live schema queries were read-only. No migration was applied to test or production. The corrected draft was committed to this release branch at `64ba382d5fc87587fe562618ff570af518d38da3`.

## Remaining backend integration review

The test Edge Function adds actions absent from production version 6. The test implementation must not be copied wholesale: production retains its existing maintenance, office, sponsored-ad, and user-confirmation behavior. The next pass must merge only the required new actions/helpers, then statically verify the resulting function and explicitly inspect each authorization branch. In particular:
- `ad_moderator` remains limited to `get_my_role`, `list_listings`, and `set_listing_status`.
- `owner_complete_listing` is an authenticated owner/office-manager action, separately authorized inside its own handler.
- all user administration, deletion, office management, sponsored ads, maintenance, and admin messaging remain super-admin only.
- no endpoint may promote a user to `admin`.

The test database and production database remain unchanged by this review.


## Admin API source reconstruction — release branch only

A reviewable source artifact has now been reconstructed from the deployed test and production Edge Function versions. The existing production and test implementations were identical for the established maintenance, overview, confirmation, office, and delete-listing actions; the test version contains the new admin-suite actions and the role gate. The release artifact preserves those established actions and adds the new handlers without deploying them.

Release-source adjustments made during reconciliation:
- The production profile schema has no `profiles.phone` column. The new `list_users` action therefore reads the optional phone value from Auth user metadata (`user_metadata.phone` / Auth phone) rather than querying a nonexistent column.
- User enumeration now pages through up to 20 batches of 1,000 users, so the admin search is not limited to the first 1,000 accounts.
- User deletion checks only tables present in the production platform schema plus the new release tables; it also protects completion-history actor/owner references. Any failed safety query blocks deletion.
- Moderator listing status changes are limited to review/publish/reject/pause. Sale/rent completion is deliberately excluded from moderation and remains the separately authorized owner/office-manager action.
- The release function import points to the sibling shared resolver included in this repository artifact.

Files prepared on this branch:
- `supabase/functions/admin-api/index.ts`
- `supabase/functions/admin-api/shared/site-url.ts`

This is source preparation only. It has not been deployed to Supabase, and it still requires static TypeScript validation and a final line-by-line authorization review before release.


## Production UI integration status — release branch

The production admin interface has been selectively updated while retaining its existing maintenance, sponsored-ad, office-management, visitor-statistics, and listing tools:
- User management includes name/email/phone search, role assignment, suspend/restore, guarded deletion, and the existing email-confirmation controls.
- The admin dashboard includes sale/rent completion history and exact sold/rented counters. Admin moderation does not offer sale/rent completion; owners and office managers use the separate completion endpoint.
- Ad moderators are routed to the listings review panel only. Sensitive admin-only tabs remain hidden, and the API remains the actual authorization boundary.
- The public home page links to the free-form user-to-admin messaging page; the admin panel links to its private inbox.
- Both messaging pages use the production Supabase project URL. The user form has no required category and an optional subject; the admin compose form no longer requires a category. Existing database category defaults remain only for backward compatibility and are not displayed as a restriction.
- Attachment-only messages are stored with the UI placeholder `📎 مرفق`, satisfying the current non-empty body constraint while preserving the uploaded image/video attachment.

The release branch contains these UI changes only; none are published. Static checks and end-to-end verification against production remain pending.


## Rollback and deployment targets — draft plan

**Production targets (not executed):**
1. Supabase project `lslcprusixcatigmaoza`: apply the reviewed admin-suite migration.
2. Supabase Edge Function `admin-api`: deploy the prepared merged function with its shared URL resolver; keep the existing `verify_jwt=false` setting because the function validates the bearer session itself.
3. Cloudflare Worker `aqarat-luqta`: publish the public home page and user messaging page.
4. Cloudflare Worker `aqarat-luqta-admin`: publish the admin dashboard and private admin inbox as the independent backup route.
5. Do not change `sponsored-ads-api`, Auth email-confirmation settings, Phone Auth, or secrets as part of this release.

**Order:** migration first, then Edge Function, then the two Workers. This prevents a new UI/API from querying tables or columns before they exist. The same super-admin identity remains unchanged; no user role is altered by the migration.

**Rollback policy:**
- If the migration fails, its transaction should leave the schema unchanged; stop before deploying code.
- If the Edge Function or either Worker fails after migration, redeploy the previous recorded function/Worker versions and restore the previous UI assets.
- Keep additive schema objects and completion/message records during a code rollback. Do not drop tables, delete message attachments, or reverse sold/rented history as an automatic rollback, because those may already contain real user data.
- If a schema rollback is ever required, prepare a separate data-preserving migration only after checking whether any real rows or newly assigned moderator roles exist.
- The release branch and previous deployed versions remain the recovery points. No merge to `main` or deployment is included in this preparation.

This rollback plan is provisional until the migration and function pass static validation and the final release diff is reviewed.


## Private attachment policy review — 2026-12-15

The production project was checked read-only and currently has no `admin-private-messages` bucket or matching storage policies. The test project has the two expected policies, and their predicates match the release migration:
- SELECT is limited to the owner of the related conversation or a platform admin.
- INSERT is limited to the authenticated conversation owner under `<user_id>/<conversation_id>/...`, or a platform admin under `admin/<conversation_id>/...`; both require the conversation to be open.
- The bucket is private, with a 20 MiB file limit and an explicit allowlist of image/video MIME types.
- No UPDATE or DELETE storage policy is created. Uploads use `upsert:false`, and the UI uses short-lived signed URLs after the storage SELECT policy check.
- The user and admin clients both write the `attachments` metadata and use the non-empty placeholder `📎 مرفق` for attachment-only messages, matching the database body constraint.

This confirms policy parity and static path compatibility, but it is not a live end-to-end proof of both admin and member uploads in production. The production bucket and policies are intentionally absent until the migration is approved and applied. Do not describe attachment upload/read as production-tested.

## Deployment workflow safety

Both production deployment workflows are `workflow_dispatch` only; neither deploys automatically on push. The admin-only workflow requires the exact input `DEPLOY-ADMIN`; the public-site workflow requires `DEPLOY`. They deploy separate Worker configs and run URL/content checks after deployment. The validation workflow runs on pushes to this release branch only. No workflow has been dispatched for production.


## Phone search limitation

The production `profiles` table has no `phone` column, and the existing production signup flow has not been changed in this release. The admin API therefore searches/displays a phone number only when it already exists in Auth user metadata or the Auth phone field. This release does not add phone verification, SMS, or a new phone collection flow. The UI label is a search capability where such data exists, not a promise that every legacy account has a phone number.


## Unread-message badges — 2026-12-15

The release branch now includes in-app unread-message indicators for both sides:
- Signed-in members see a red unread count beside “تواصل مع الإدارة” in the public navigation.
- The primary admin sees a red unread count beside “مراسلات المستخدمين” in the admin dashboard. Ad moderators do not receive this badge or access to the private inbox.
- Counts are calculated from messages with `read_at IS NULL` whose `sender_id` is not the current account, and refresh every 30 seconds while the relevant page is visible. Existing per-conversation unread counts and read receipts remain in the inboxes.
- This is an in-app badge only. It is not browser push, SMS, email, or an alert while the site/app is fully closed.
- The code uses the existing private-message RLS and does not add a new table, policy, trigger, or production setting.
- Changes are on the release branch only; no Pages preview or production Worker deployment was triggered by this commit.


## Final source compatibility pass — 2026-12-15

- Compared the release `admin-api` action switch against production `main`: all 13 existing production actions remain present (`get_maintenance`, `set_maintenance`, `overview`, `list_users`, `resend_confirmation`, `confirm_user`, `delete_listing`, `set_listing_status`, `list_listings`, `list_offices`, `create_office`, `update_office`, `set_office_status`). The release adds eight actions for role lookup, owner completion, suspension/restoration, moderator assignment, guarded user deletion, admin conversation status, and completion history. This is a source-level compatibility comparison, not a live API test.
- Confirmed the manual deployment workflows package both `messages.html` and `admin/messages.html`, along with the updated home/admin pages. The public-site workflow deploys the public Worker bundle; the admin-only workflow deploys only the separate `aqarat-luqta-admin` Worker bundle.
- Both workflows require explicit manual dispatch and an exact confirmation string (`DEPLOY` for the public site, `DEPLOY-ADMIN` for the independent admin Worker). No workflow was dispatched.
- The independent admin service worker remains network-only and intentionally does not cache authenticated admin data.
- The validation workflow's successful run #43 checked the release code commit containing the unread badges: Deno type-check, SQL parser syntax, inline JavaScript syntax, workflow YAML/shell syntax, PWA manifest JSON, and required packaging assets. Later documentation-only commits do not change the checked code.
- Remaining release blockers: the migration has not been applied to the production database; the production Edge Function and either Worker have not been deployed; storage uploads/read paths have not been end-to-end tested against production; no live end-to-end verification of the full new management bundle has been performed. Keep the PR draft and do not merge/deploy until these blockers and the exact final diff are reviewed with the owner.


## Unread-count RLS spot check — 2026-12-15

A transaction-only RLS simulation against the existing test project inserted temporary unread messages for the purpose of checking the badge predicate, impersonated the authenticated recipient, and rolled back each transaction. The conversation owner saw the temporary incoming admin message (count 1); the primary admin saw the temporary incoming member reply (count 1); an unrelated member saw zero. A follow-up query confirmed both temporary message IDs left zero rows. This validates the row-visibility logic for both directions without leaving test data, but it does not prove the badge renders in a live browser. Production still has none of the admin messaging tables, so the badge cannot become live there until the approved migration and code deployment are performed.


## Migration execution rehearsal — test project only — 2026-12-15

The complete draft migration was executed as one transaction against the existing test project `aapduimdllxsqgohmnad`, with its final COMMIT replaced by ROLLBACK. PostgreSQL accepted the DDL, functions, triggers, policies, grants, indexes, and private-bucket upsert without an execution error. The transaction was rolled back intentionally; this was a semantic execution rehearsal on the already-migrated test schema, not a production migration. No production query with DDL or DML was run. This confirms compatibility with the current test schema, but is not a substitute for a production backup, final schema snapshot, or approved migration window.


## Production schema compatibility spot-check — read-only — 2026-12-15

Read-only introspection against production project `lslcprusixcatigmaoza` confirmed:
- `profiles_role_check` currently permits only `member` and `admin`; the migration extends it with `ad_moderator` while retaining the existing values.
- `listings_status_check` currently permits `pending`, `published`, and `rejected`; the migration extends the allowed set to include `paused`, `sold`, and `rented`.
- Production has an existing `guard_listing_status` trigger. Its function explicitly bypasses its status guard for `service_role`; the new completion guard is designed to permit trusted service-role updates where `auth.uid()` is null. The existing trigger and office privacy triggers are not dropped by the migration.
- Production office-member constraints and existing ownership/assignment policies were inspected and remain outside the migration's role expansion scope.

The production project reports `ACTIVE_HEALTHY`; its migration history was read and the release migration is not applied. The available connected Supabase tools do not expose a backup inventory or restore-point verification operation. Therefore a restorable production backup is **not yet verified**, and the release remains blocked at the backup prerequisite. No production DDL/DML, function deployment, Worker deployment, PR merge, or workflow dispatch was performed.


## Authorization review follow-up — 2026-12-15

Read-only review of the current release candidate confirmed:
- The Edge Function authenticates the bearer token with `auth.getUser()`, reads the caller role from `profiles`, and applies a server-side allowlist for ad-moderator actions. Ad moderators are limited to `get_my_role`, `list_listings`, and `set_listing_status`; all other management actions are rejected before reaching their handlers.
- The moderator listing response omits owner IDs and completion timestamps. The moderator UI hides users, offices, sponsored ads, maintenance, completion history, visitor statistics, and the admin inbox, leaving only ad review controls.
- The listing-status handler accepts only pending/published/rejected/paused; sold/rented completion is a separate owner/office-manager-validated action. Ad moderators cannot access the owner completion history or admin conversation endpoints.
- Production `profiles` policies are SELECT-only for authenticated users; there is no authenticated UPDATE policy or UPDATE grant on `profiles`. Role changes are therefore mediated by the trusted admin API, not direct client profile updates.
- Production project remains `ACTIVE_HEALTHY`; the release migration version is absent from production migration history. This was read-only inspection only.

This is a source and policy review, not a penetration test or full browser end-to-end authorization test. The backup, production migration, deployment, and live attachment-test blockers listed above remain unchanged.


## Critical privilege hardening — 2026-12-15

A read-only inspection of the already-existing test schema showed that Supabase default table grants can give `authenticated` broad table-level privileges on newly created public tables, even when RLS is enabled. In particular, table-level `TRUNCATE` is not constrained by row-level security. The initial draft's column-level grants alone were therefore not a sufficient least-privilege boundary.

The release migration has now been hardened to explicitly revoke all table privileges from `anon` and `authenticated` on the four new tables, then grant only:
- `listing_completions`: authenticated SELECT only; service_role full access.
- `user_moderation`: no authenticated/anon table access; service_role full access.
- `admin_conversations`: authenticated SELECT, INSERT, and UPDATE of `updated_at` only; service_role full access.
- `admin_messages`: authenticated SELECT, INSERT, and UPDATE of `read_at` only; service_role full access.

Validation: the updated complete migration was executed against the **test project only** inside one transaction, followed by SQL assertions checking allowed and forbidden table/column privileges, including TRUNCATE, DELETE, UPDATE, anon access, and service_role access. All assertions passed. The transaction ended with ROLLBACK; no test schema or data changes were retained. Production was not queried with writes and was not changed.

The private backup copy of the draft migration was synchronized and its SHA matches the updated release source. This resolves the discovered table-grant issue in the draft; it does not replace full browser authorization testing, attachment upload/download testing, or the outstanding full-backup requirement.
