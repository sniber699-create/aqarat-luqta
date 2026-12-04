# Release gate audit — 2026-12-04

Scope: read-only review of the consolidated development branch and the Supabase **test** project. No production resources were changed.

## Verified current state

- Supabase test Edge Function `sponsored-ads-api` is version 9.
- `public.sponsored_ads` has RLS enabled and no direct table policies; direct table privileges are restricted to `service_role`. Application access is routed through the Edge Function.
- The test database currently has 0 sponsored-ad rows and 0 objects in the `sponsored-ads` bucket.
- The existing Playwright API suite covers missing and invalid bearer sessions for all 32 protected actions. The latest recorded API-only run passed 7 tests; this audit did not start a new run.
- No positive authenticated manager/employee/admin workflow was exercised in this audit.

## Sponsored ads release gates

### 1. Block activation until final creative exists — release blocker

The migration's `sponsored_ads_creative_present` constraint permits an image/video request with `needs_design = true` and no uploaded file or creative URL. That is appropriate for a pending request, but the same condition currently remains valid when status becomes `active`.

The `update_admin_ad` handler checks payment, positive price, duration, placement, and dates before activation, but it does not require final creative material for image/video ads. Before release, enforce all of the following at activation time:

- text creative: non-empty final `content_text`;
- image/video creative: a final `creative_storage_path` or HTTPS `creative_url`;
- never treat `needs_design` by itself as publishable creative.

Enforce this in both the Edge Function and a database constraint/trigger so a direct database write cannot bypass the rule. Pending requests may continue to have `needs_design = true` without final creative.

### 2. Verify uploaded media metadata before accepting or activating

The current upload path validates client-declared MIME type and size, and the private bucket applies an overall 10 MiB limit and a general MIME allowlist. However, `submit_request` and the admin update path check that the object name exists in the expected folder; they do not compare stored object MIME/size metadata against the ad's `creative_type`.

Before release, verify server-side storage metadata:
- image creative must resolve to JPEG, PNG, or WebP;
- video creative must resolve to MP4 or WebM;
- stored object size must be positive and no more than 10 MiB.

Do not rely only on browser-supplied `file.type` or `file.size`.

### 3. Exercise the full sponsored-ad lifecycle

Still unverified because the test project has no sponsored-ad QA rows and no isolated authenticated admin session:
1. authenticated user submits text, image, and video requests;
2. upload succeeds and a failed submission cleans up its orphaned upload;
3. another user's path is rejected;
4. admin reviews, sets price/placement/duration, and confirms payment;
5. activation is rejected without final creative and succeeds with valid final creative;
6. public `active_ads` returns only active, in-window ads and usable media URLs;
7. pause/expiry stops public display.

## Authentication and office-system release gates

- Positive-session tests for office manager, employee, and platform admin are still required. Do not use existing real-user sessions or credentials. Use isolated QA identities and secrets supplied only through a secure runtime/CI secret store.
- Verify office isolation, manager-vs-employee permissions, employee delete-request workflow, reassignment before member removal, and public office branding using those isolated identities.
- Existing negative tests prove that missing and invalid sessions are rejected; they do not prove the authorization matrix for valid users.

## Safe next step

Prepare a disposable isolated QA authentication environment (preferably local Supabase + Mailpit, or a dedicated disposable test project) with independently managed QA identities. Do not disable email confirmation on the shared test project, do not reuse existing sessions, and do not place service-role keys or passwords in the repository or artifacts.

## Environment boundary

This report is documentation only. It does not apply migrations, alter RLS/grants, create users, upload files, deploy Edge Functions, or change Cloudflare production.

## New authenticated QA harness (prepared, not yet executed)

Three repository changes were added on the consolidated development branch:

- `qa/playwright/tests/auth-positive.spec.js`: opt-in, API-only tests for manager dashboard access, employee denial of the manager dashboard, manager/employee denial of platform-admin overview, and admin overview access.
- `qa/playwright/package.json`: `npm run test:auth` script.
- `.github/workflows/playwright-auth-positive.yml`: manual-only workflow. It runs only when all six isolated QA credential secrets are present; otherwise it reports a skip. It does not create users, send invitations, or modify database records.

Required GitHub Actions secrets (must belong only to isolated QA identities in the test project):
`QA_MANAGER_EMAIL`, `QA_MANAGER_PASSWORD`, `QA_EMPLOYEE_EMAIL`, `QA_EMPLOYEE_PASSWORD`, `QA_ADMIN_EMAIL`, `QA_ADMIN_PASSWORD`.

No secrets were created or read by this audit, and the new workflow has **not** been run. Do not add real-user credentials or service-role keys. The test source refuses to run unless the Supabase URL exactly matches the dedicated test project and a publishable key is present.

## Follow-up fix staged and validated in test

- Added migration `20261203233537_sponsored_ads_activation_requires_creative.sql` and applied it to the Supabase **test** project only. It adds a database constraint that blocks activating image/video ads without a stored creative path or HTTPS creative URL, and blocks text ads without final text.
- Updated `sponsored-ads-api` source on the consolidated branch and deployed it to Supabase **test** as version 10 only. Before accepting an uploaded request or activating a stored image/video creative, the function now reads actual Storage object metadata with `storage.info(path)` and validates the stored content type and size (1 byte–10 MiB), rather than trusting browser-declared metadata. Activation now also requires final creative material.
- TypeScript syntax transpilation of the changed logic passed.
- Supabase test confirms the new constraint exists and the sponsored-ad table remains empty.
- The API-only Playwright workflow was expanded to run when sponsored-ad function/migration files change. Run [47228914992](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47228914992) completed successfully: **7 passed**, including all 32 protected action checks (missing/invalid bearer sessions) and public `active_ads` access. Artifact ID: `15786032206`.
- Production was checked read-only after the test deployment: `sponsored-ads-api` remains version 2 and production sponsored-ad rows remain 0. No production migration or deployment occurred.

The authenticated positive-role workflow remains prepared but unexecuted until isolated QA manager, employee, and admin credentials are securely configured. No existing user credentials or sessions were used.

## Additional automated verification

- Added a shared pure validator at `supabase/functions/_shared/sponsored-creative.ts`, used by `sponsored-ads-api` for the Storage metadata returned by Supabase `storage.info(path)` (`contentType` and `size`).
- Added four Deno unit tests covering supported JPEG/PNG/MP4/WebM files, exact MIME/type matching, zero/negative/non-numeric sizes, and the 10 MiB upper bound.
- Deno workflow run [47229916327](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47229916327) completed successfully: **4 passed, 0 failed**.
- Ran a transaction-scoped database behavior check against the test project: a pending image request with `needs_design=true` was accepted; activating an image ad without final creative was rejected by the new CHECK constraint; the table remained at **0 rows** afterward.
- The Deno unit tests validate the pure metadata policy. A real upload through Supabase Storage and the full authenticated admin activation path remain untested until isolated QA identities and a controlled upload test are available.

## Final verification after test function v11 deployment

- Moved the pure metadata validator inside the deployable function directory at `supabase/functions/sponsored-ads-api/sponsored-creative.ts`; `index.ts` imports it locally, so the deployed bundle includes the exact code covered by unit tests.
- Deployed this source to Supabase **test** only as `sponsored-ads-api v11`. It remains version 2 in production.
- The first grouped 7-test API run had one transient 30-second timeout in the manager no-session batch. To make failures actionable, API coverage was changed to one test per action instead of hiding 12 actions in one test.
- The subsequent run against the test environment after v11 deployment, [47230423019](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47230423019), completed successfully: **65 passed** (32 protected actions × missing/invalid sessions, plus public `active_ads`).
- Artifact ID: `15786635777`, available until 2026-12-10.
- Deno metadata tests: [47230258480](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47230258480), **4 passed, 0 failed**.
- Browser smoke run [47230163707](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47230163707) also completed successfully on the consolidated branch.
- Final read-only environment separation check: test project has the new activation constraint and 0 sponsored-ad rows; production remains on function v2, has no new activation constraint, and has 0 sponsored-ad rows. No production migration or deployment was performed.


## 2026-12-04 follow-up: environment redirect isolation and expanded role probes

- A branch-to-test deployment comparison found that the checked-in manager-api and admin-api sources still selected the production confirmation URL, while the deployed test functions used the test preview URL. This was a source/deployment drift risk; no production change had occurred.
- Replaced the fixed production URL in both development-branch functions with a shared resolver at supabase/functions/shared/site-url.ts. It maps only the exact test Supabase project host to the test Pages preview and the exact production Supabase project host to the production Worker; unknown hosts, malformed URLs, non-HTTPS values, and URL-injection attempts fail closed. The request Origin is never trusted for this decision.
- Added four Deno unit tests for the resolver. Deno workflow [47231362178](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47231362178) completed successfully: **8 passed, 0 failed**, and deno check passed for both manager-api and admin-api after correcting a TypeScript relation-shape issue in the employee delete-request path.
- Re-ran the isolated API boundary suite after the manager/admin source changes. Run [47231461261](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47231461261) completed successfully: **65 passed**.
- Expanded qa/playwright/tests/auth-positive.spec.js with non-writing sponsored-ad authorization probes: manager/employee denial of admin upload, admin role acceptance up to a missing-ad lookup (404), and authenticated employee request validation (400 before insert). The suite now also refuses to treat duplicated role email addresses as three independent QA identities.
- The authenticated positive suite remains **not executed** because separate QA identity secrets are not configured. No users were created, no emails sent, no files uploaded, and no existing sessions or passwords used.
- Browser smoke run [47231461238](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47231461238) subsequently completed successfully: **74 passed**.
- All changes above are on integration/consolidated-platform only. No Supabase Edge Function was deployed in this follow-up, no SQL/RLS/grants were changed, and Cloudflare production remains untouched.


## 2026-12-04 follow-up: stronger positive-role fixture assertions

- Extended the authenticated manager dashboard test to require the isolated QA employee to appear as an active employee in the same manager office. This prevents a false-positive role test where manager and employee accounts exist but are not linked to the same office.
- Added assertions that manager dashboard listing payloads do not expose private `whatsapp` or `contact_phone` fields.
- The changed browser suite was parsed and exercised by the isolated browser workflow [47232200066](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47232200066): **74 passed**. The isolated API workflow [47232200073](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47232200073) also completed: **65 passed**.
- The authenticated role suite remains intentionally skipped until the three separate QA accounts and their credentials are configured; these passing runs do not claim that positive authenticated tests ran.
- Local Supabase + Mailpit is not currently reproducible from this repository: it has no `supabase/config.toml`, no seed file, and the checked-in migrations depend on a pre-existing base schema (the test-only base schema setup is not included). Starting a local stack from these files alone would therefore not create a faithful app database. No local or hosted database was modified to work around this.
- Current safe path: keep the isolated test project unchanged, and only enable positive authenticated tests once dedicated QA identities can be provisioned in a disposable environment without using existing accounts or sending real invitations. A new Supabase branch/project may have usage charges, so do not create one without checking and agreeing to its cost first.


## Read-only authorization and lifecycle source review

- Manager API source review: office dashboard, listing update/delete, delete-request review, reassignment, member-status changes, and office profile updates are behind an authenticated active-manager membership check and an active-office check. The employee delete-request route is handled separately and verifies active employee membership, active office status, and that the listing belongs to that office and is assigned to that employee.
- Database RPC review: `manager_set_member_status_safe` blocks removal while the employee still has assigned listings; `manager_reassign_listing_safe` only accepts an active employee in the same office or returns the listing to its original owner while restoring its private contact. Both RPCs are revoked from `PUBLIC`, `anon`, and `authenticated`, with `EXECUTE` granted only to `service_role`.
- Sponsored ads source review: admin listing/update/upload actions require a valid authenticated user with `profiles.role = admin`; customer upload paths are namespaced by the authenticated user and request UUID; submitted stored media is checked against actual Storage metadata; activation checks payment, positive price, placement, dates, and final creative. The database activation constraint provides a second enforcement layer.
- These are source-level findings, not a substitute for positive authenticated integration tests. No real upload, admin activation, employee delete request, reassignment, or removal workflow was executed in this follow-up.

## 2026-12-04 follow-up: expanded free Deno type-check coverage

- Extended the existing free GitHub Actions Deno workflow to run `deno check` against `sponsored-ads-api/index.ts` in addition to manager-api and admin-api.
- Expanded its path filter to rerun when any file under `supabase/functions/sponsored-ads-api/**` changes, not only the creative validator.
- Workflow change committed on `integration/consolidated-platform`: `28813e3afb100c5419a72ada8d75e614333c096d`.
- No paid service, new project, database operation, deployment, or production change was involved. No workflow run was returned for this connector-created commit at the time of this report update, so the additional type-check is configured but **not yet verified by a new CI run**.

## 2026-12-04 follow-up: free Deno workflow verification and platform health snapshot

- The expanded Deno workflow ran successfully on commit `28813e3afb100c5419a72ada8d75e614333c096d`: [run 47232848798](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47232848798), all steps completed successfully.
- The run log confirms `deno check` covered `manager-api/index.ts`, `admin-api/index.ts`, and `sponsored-ads-api/index.ts`. The existing focused Deno tests also passed in that run.
- Read-only project status check: both existing Supabase test and production projects reported `ACTIVE_HEALTHY`. No project, branch, paid add-on, database change, deployment, or billing-related action was created.
- Supabase advisor snapshot (warning severity) returned several existing findings in both environments: three public office RPCs callable by anon as SECURITY DEFINER; eight SECURITY DEFINER functions callable by authenticated users (including role helpers and admin visitor stats); leaked-password protection disabled; and duplicate-index findings in test. Production additionally reports RLS init-plan and multiple permissive profile policy performance findings. These are advisor warnings requiring function-by-function intent review, not automatic proof of an exploitable issue; no grants, policies, indexes, Auth settings, or SQL were changed in response.
- Cost policy reaffirmed: use only currently available free tooling and existing projects; do not create Supabase branches/projects or enable paid services. Existing free-tier quotas can still impose limits, so stop before any action that could create charges.

## 2026-12-04 follow-up: advisor warning triage and test/production schema drift

Read-only investigation was performed against both existing Supabase projects. No SQL, grants, policies, Auth settings, indexes, data, functions, or deployments were changed.

### SECURITY DEFINER advisor warnings

- The three anon-callable public-office RPCs (`get_public_office_by_slug`, `get_public_offices`, `is_public_office`) are deliberately public-facing lookups. Their inspected definitions use `SET search_path TO ''`, schema-qualified objects, and explicit public fields; office lookups require active/public offices, and listing results require published listings. These warnings are not automatically a vulnerability, but their output contract should remain limited to intended public fields.
- The eight authenticated-callable SECURITY DEFINER functions use `SET search_path TO ''`. `current_active_office_id`, `is_admin`, `is_office_manager`, and `is_office_member` derive access from `auth.uid()`; `admin_visitor_stats` explicitly calls `public.is_admin()` and raises on non-admin use. The advisor detects elevated execution mode, not a demonstrated bypass. Preserve the internal role checks and keep these helpers scoped to authenticated use.
- Leaked-password protection is disabled in both advisor snapshots. This is a worthwhile Auth hardening item, but it is a dashboard/Auth setting and was not changed during this read-only review.

### Index and profile-policy warnings

- Test has duplicate equivalent indexes on `office_listing_delete_requests(requested_by)`, `office_listing_delete_requests(reviewed_by)`, and `office_listing_private_contacts(owner_id)`. Production has one index for each equivalent key. These are test-only cleanup candidates; no index was dropped.
- Production has two permissive SELECT policies on `profiles`; test has only `profile read own or admin`. The production policy expressions are not identical in scope: one permits own-profile reads, the other permits own profile or admin. They are logically redundant for the own-profile branch but admin access is additional. Do not remove a policy until the intended admin behavior is confirmed and policy interactions are fully reviewed.
- Production also reports an RLS init-plan performance warning on the own-profile policy. This is an optimization, not an immediate correctness or security failure.

### Test/production drift requiring controlled reconciliation

- Test contains `listings.sold_at` and `listings.rented_at`; production does not contain either column (read-only information_schema check).
- Test migration history includes `add_listing_sold_tracking`, `safe_delete_sold_listing_preserve_history`, and `add_rental_completion_tracking`; production migration history does not include these migrations.
- The inspected `get_public_office_by_slug` definition also differs: test filters out sold/rented listings, while production can only filter by `status='published'` because the corresponding columns are absent.
- These migration files were not found at their expected paths on `integration/consolidated-platform`, and the current application source does not reference `sold_at` or `rented_at`. Therefore this appears to be environment drift from test-only SQL/migrations rather than a feature currently represented in the consolidated source. Do not copy the test schema or apply guessed migrations to production. Reconcile only after the intended sold/rented feature and its complete source migration are recovered and reviewed.

### Cost and safety

- All checks above were read-only against existing test and production projects. No new project/branch, paid service, paid add-on, migration, or deployment was created. Continue with existing free tooling only; stop before any action that may incur charges.

### Additional scope check for the office listing RPC drift

- The schema comparison for `public.listings` found four test-only tracking columns: `sold_at`, `sold_by`, `rented_at`, and `rented_by`. Production has none of these four columns. The remaining inspected columns for the core office/sponsored tables were aligned in the sampled schema comparison.
- Production currently has 15 listings, 14 published, and **0 listings with an office_id**. Therefore the office-specific public RPC difference has no current office listing rows to expose in production, but it remains a latent behavior mismatch before office listings are introduced.
- No production records were read beyond aggregate counts, and no data was modified.

## 2026-12-04 follow-up: prevent accidental admin production deploys

- A review of deployment workflows found that `.github/workflows/deploy-admin-ui-only.yml` still contained a `push` trigger on `main` for admin asset changes. That could publish the independent admin Worker automatically after a future merge, without the explicit confirmation used by the public deployment workflow.
- On `integration/consolidated-platform` only, removed the automatic `push` trigger. The admin deployment is now `workflow_dispatch` only and always requires the exact `DEPLOY-ADMIN` confirmation before Cloudflare credentials are used.
- Change commit: `60e154514129e9a1db1c556f4cad8da16a6207d0`. The resulting workflow was fetched again and verified to contain no `push` trigger and an unconditional confirmation step.
- This change does not deploy anything. The current `main` branch remains unchanged until an explicitly approved future integration/merge; production Cloudflare Workers were not touched.
- The public Cloudflare deployment workflow was also inspected: it is manual-only and requires exact `DEPLOY` confirmation.

## 2026-12-04 follow-up: migration inventory and sponsored-ads production guard gap

A second read-only pass compared the actual test and production migration ledgers, public table columns, and named constraints.

### Migration provenance

- The consolidated branch's tracked migration directory contains the production office-system migration, sponsored-ads base migration, office security migration, maintenance migration, and `20261203233537_sponsored_ads_activation_requires_creative.sql`.
- The test project's migration ledger additionally contains `add_listing_sold_tracking`, `safe_delete_sold_listing_preserve_history`, and `add_rental_completion_tracking`, but no corresponding SQL files exist in the consolidated branch's tracked migration directory. The four test-only columns (`sold_at`, `sold_by`, `rented_at`, `rented_by`) therefore have no recoverable migration source in the current branch. Do not reconstruct them from column names alone.
- The test ledger's `test_base_schema_only` and `test_auth_profile_trigger` entries are test-environment setup, not production migrations. Test and production ledgers are not interchangeable.

### Sponsored-ad activation invariant

- Both projects have the payment/date/placement activation constraint and the original `sponsored_ads_creative_present` constraint.
- Test additionally has `sponsored_ads_active_requires_final_creative`, matching the tracked migration `20261203233537_sponsored_ads_activation_requires_creative.sql`.
- Production does **not** have that additional constraint, and production still runs `sponsored-ads-api v2` while test runs v11. The consolidated branch contains the stronger server-side metadata inspection and activation validation.
- This is a real test/production safety gap: the production database currently lacks the extra DB-level rule that blocks activation of an image/video campaign without a final creative. No active campaign data or test campaigns were created during this review. Do not activate image/video sponsored ads in production until the production DB guard and matching function implementation are reconciled through a reviewed, explicitly approved release.

### Office-system parity

- The tracked `20261203050846_office_system_production.sql` is present in the branch and is recorded in production's migration ledger (production records it under version `20261203050846` as `20261203_office_system_production`; test has a reviewed9 test variant). The core office/listing schema sampled earlier matches between projects apart from the test-only sold/rented tracking fields.
- Public production currently has zero listings with `office_id`, so the latent sold/rented RPC difference does not currently affect public office listings. It must be resolved before introducing office-linked published listings.

### Release gate decision

- Do not promote test DB schema wholesale to production.
- Before any production release, prepare a narrowly scoped, reviewed migration for the sponsored-ad final-creative constraint, and review the corresponding Edge Function v11 delta against production v2. This remains a future release action and requires explicit approval.
- Recover the sold/rented feature's original migration and source, or formally exclude that test-only feature and remove its environment-only drift only after a separately reviewed plan. No speculative migration was generated.
- This pass made no changes to either Supabase database, Auth, grants, RLS, Edge Functions, Cloudflare, or production records. No paid service or new project was created.

### Current sponsored-campaign data impact check

- Read-only aggregate counts show zero sponsored campaigns in both test and production: zero total, zero active, and zero pending review. There are currently no active image/video campaigns exposed to the missing production DB constraint.
- This reduces immediate data exposure, but does not remove the release blocker: the production schema and Edge Function must be reconciled before the first sponsored media campaign is activated.

## 2026-12-04 follow-up: deployed Edge Function parity review

A read-only source retrieval of the deployed Edge Functions found material functional drift beyond version numbers.

### Manager API

- Test deployment is `manager-api v21`; production is `v1`; branch source is the consolidated development candidate.
- Test v21 contains `mark_listing_sold` and `mark_listing_rented` actions and directly references `sold_at`, `sold_by`, `rented_at`, and `rented_by`. Production v1 and the current consolidated branch source do not contain these actions.
- This confirms the sold/rented behavior is test-only and is not represented in the current branch source. Keep it out of a production release unless the original migration and intended user experience are recovered and reviewed.
- The branch manager source includes the new project-aware `resolveSiteUrlForSupabaseProject` helper; the retrieved deployed test and production function sources do not. Function releases must therefore be reviewed against branch source, not assumed to match because the test version number is higher.

### Admin API

- Test deployment is `admin-api v29`; production is `v4`; branch source is close in size to production and substantially smaller than test.
- Test v29 exposes extra actions absent from both production v4 and the current branch source: `suspend_user`, `restore_user`, `list_sold_listings`, `delete_sold_listing`, `list_rented_listings`, `delete_rented_listing`, and `cancel_manager_invite`.
- These test-only capabilities must not be silently promoted or silently discarded. Their original UI/authorization/data semantics need to be identified before deciding whether they belong in the supported release.
- The current branch's `admin-api` and `manager-api` include the project-aware site URL helper, but the deployed production copies do not. This is a deliberate candidate improvement, not proof that production has been updated.

### Production deployment workflow gate

- Re-read of the workflow on `main` confirms it still has a `push` trigger for admin assets and a confirmation step that only runs for manual dispatch. Consequently a matching push to `main` can still publish the admin Worker without the typed confirmation.
- The consolidated branch workflow has only `workflow_dispatch` and always requires exact `DEPLOY-ADMIN` confirmation.
- No merge to `main` and no deployment occurred. This production workflow gate remains open until a separately reviewed change is approved and merged.

### Release sequencing

1. Freeze the exact candidate source and compare every deployed Edge Function action against the admin/manager UI callers.
2. Decide whether test-only sold/rented and user/member lifecycle actions are supported features or test-only experiments; recover source/migrations before retaining any.
3. Reconcile the project-aware confirmation URL helper and test it with non-production identities only when a separately isolated QA setup is available.
4. Prepare a reviewed, minimal production DB migration for the sponsored final-creative invariant and a matching Edge Function release. Keep sponsored media activation blocked until both layers are aligned.
5. Fix the main-branch admin deployment trigger under a separately approved merge; do not trigger deployment as part of that change.
6. Run the complete public, API, Deno, and authenticated positive lifecycle suites. The authenticated positive suite remains unexecuted because dedicated QA identities/secrets are not configured; do not claim full lifecycle coverage.

No database, Auth, RLS, grants, Edge Function deployment, Cloudflare Worker, or production workflow was changed in this review. No paid resources or new projects were created.

### Frontend-to-production API compatibility check

A static cross-check of the current `main` public/admin UI action callers against the deployed production Edge Function action handlers found:

- Every admin dashboard API action called by `admin/index.html` is handled by production `admin-api v4`.
- Every manager action called by the public UI is handled by production `manager-api v1`.
- Every sponsored-ad action called by the public UI is handled by production `sponsored-ads-api v2`.
- No missing action handler was found in this static action-name comparison. This is a compatibility sanity check only; it does not prove runtime correctness, authorization behavior, or complete request/response shape compatibility.
- The extra test-only admin actions identified above are not called by the current `main` admin UI. The sold/rented manager actions are also not called by the current `main` UI.

This supports keeping the current production UI/API pairing stable while the newer candidate is reviewed. Do not promote test-only actions merely because they exist in the test deployments.


## 2026-12-04 follow-up: frontend/API request-response contract review

A deeper static review traced the current development-branch UI callers to the candidate Edge Function handlers, including the request fields and response fields consumed by each page.

### Office manager and public account flows

- `office-manager.html` request shapes match the candidate `manager-api` handlers for `get_dashboard`, `update_office`, `invite_employee`, `set_member_status`, `update_listing`, `review_delete_request`, `delete_listing`, `reassign_listing`, and `accept_invite`.
- The dashboard response fields consumed by the UI (`office`, `members`, `listings`, `delete_requests`) are present in the handler response. The manager UI's office branding fields (`logo_url`, `cover_url`) are supported by the upload flow and the `update_office` handler.
- The public account UI's `request_delete_listing`, `delete_my_listing`, and `cleanup_my_images` requests have corresponding candidate handlers. The delete-request action is handled before the manager-only role gate; the manager-only dashboard and office-management actions remain behind the active-manager check.
- The public UI's admin moderation calls use `listing_id` and `status`, matching the candidate `admin-api` `set_listing_status` handler.

### Platform admin dashboard

- `admin/index.html` calls `admin-api` with the expected fields for overview, user listing, confirmation resend/confirmation, listing moderation, office creation/edit/status, and maintenance settings.
- The returned `settings`, `users`, `listings`, `offices`, `overview` counts, and status/update messages consumed by the dashboard are returned by the corresponding candidate handlers.
- Office logo and cover upload is intentionally performed by the office manager page; the platform admin office editor currently displays existing branding but does not upload replacement assets. This is a UI scope limitation, not a missing backend action.

### Sponsored ads

- The public request form sends the fields expected by `create_upload` and `submit_request`; the signed-upload response fields (`path`, `token`) match the Storage upload call. The cleanup request sends `path`, matching `cleanup_upload`.
- The admin sponsored-ad editor sends the fields expected by `admin_create_upload` and `update_admin_ad`; the signed-upload response fields (`path`, `token`) match its Storage upload call. Listing responses provide `ads`, including the preview URL consumed by the editor.
- The UI/API checks remain static. They do not execute authenticated requests, prove Storage upload behavior, prove RLS or database constraints at runtime, or replace positive-role lifecycle testing.

### Remaining release blockers and boundaries

- The production/test gap for the sponsored final-creative database constraint and deployed function source remains unchanged.
- Positive authenticated manager/employee/admin lifecycle tests remain unexecuted because isolated QA credentials are not configured.
- The `main` branch admin deployment workflow still has its automatic `push` trigger; the safer manual-only workflow exists only on the consolidated development branch.
- This review changed documentation on `integration/consolidated-platform` only. No application source, database, Auth, RLS, grants, Edge Function deployment, Cloudflare Worker, `main` branch, or production resource was changed.


## 2026-12-04 follow-up: deeper office lifecycle and sponsored creative source review

A further read-only source review traced the database locking and authorization boundaries for office membership, listing reassignment, deletion requests, and sponsored creative activation.

### Office membership / listing concurrency

- `manager_set_member_status_safe` locks the target employee membership row with `FOR UPDATE` before checking for remaining assigned listings and changing membership status.
- The `attach_office_to_new_listing` trigger reads the active membership row with `FOR SHARE`. This lock conflicts with the manager's row update lock, so a new listing insert cannot pass the active-membership check concurrently with employee removal; it waits and then observes the committed membership state.
- `manager_reassign_listing_safe` locks the target active employee membership row and the listing row. The return-to-owner path locks employee membership rows before changing the listing's office assignment. This serializes reassignment against membership removal at the relevant row level.
- The delete-request review function selects a pending request `FOR UPDATE`, scopes it by both request ID and office ID, and deletes only a listing still belonging to that office. The manager API calls this service-role-only RPC after its authenticated manager/office checks.
- These are positive static SQL findings for the previously identified remove-versus-assign race. A concurrent runtime test against an isolated database was **not** performed, so do not describe the race as load-tested or runtime-proven.

### Sponsored creative validation

- The candidate `sponsored-ads-api` calls Storage `info(path)` and validates the stored object's actual content type and size rather than relying only on browser-declared metadata. Allowed stored types are JPEG/PNG/WebP for images and MP4/WebM for video, with a non-empty maximum size of 10 MiB.
- On admin activation, the handler resolves the final creative from the proposed patch or the existing row and re-inspects a stored object before changing status to active. Text ads require at least three non-whitespace characters.
- The tracked database constraint independently requires a final text body or an image/video storage path or URL for active ads. It complements, but does not replace, the API's actual Storage metadata check.
- External creative URLs are currently checked for HTTPS syntax, but their remote response MIME type and size are not verified by this API. Such URLs therefore remain a manual administrator-review trust boundary; do not treat them as equivalent to verified Storage uploads. Decide whether this is acceptable product behavior or whether future releases should restrict external URLs to a vetted media-host workflow.
- The activation migration remains present in the consolidated branch and was previously confirmed applied to test only. Production still lacks this constraint and runs an older deployed function. No production migration or function deployment was performed.

### Confirmation URL routing

- Both candidate `manager-api` and `admin-api` import the shared project-aware URL resolver.
- The resolver allowlists the exact known test and production Supabase project hosts and returns the matching site URL; unknown or malformed project URLs fail closed. Call sites use this resolver rather than trusting a request-supplied Origin for invite/confirmation destinations.
- This remains source-level verification. The full authenticated email-confirmation and invitation lifecycle has not been exercised with isolated QA identities.

### Deployment gate status

- The `main` admin deployment workflow still contains a `push` trigger for admin assets and only checks typed confirmation for manual dispatch. A matching push to `main` can therefore deploy without the confirmation string.
- The consolidated branch workflow is manual-only and always checks the exact `DEPLOY-ADMIN` value before using the Cloudflare deployment credentials.
- No merge, workflow dispatch, deployment, Supabase change, or production mutation was performed during this review.

### Remaining release gates

1. Decide and document the external creative URL trust policy (verified Storage object versus manually approved HTTPS URL).
2. Prepare and review the narrow sponsored-creative database migration plus matching Edge Function release for production; apply neither without explicit release approval.
3. Separately approve and merge the manual-only admin deployment workflow protection into `main`; do not trigger deployment as part of that merge.
4. Run authenticated positive-role and concurrent lifecycle tests only when isolated QA identities are available; no user credentials or production sessions should be used.
5. Keep the sold/rented test-only schema drift excluded until its original migration and intended feature source are recovered.

No source application code, database, Auth settings, RLS, grants, Edge Function deployment, Cloudflare Worker, main branch, or production resource was changed in this follow-up. Only this report is being updated on `integration/consolidated-platform`.


## 2026-12-04 follow-up: confirmation workflow and admin verification boundary

- Re-read the consolidated branch's `admin-api`, `manager-api`, `sponsored-ads-api`, shared site URL resolver, sponsored-creative migration, and admin dashboard UI.
- The platform-admin `confirm_user` action is protected by authenticated user lookup and a server-side `profiles.role === "admin"` check. The dashboard button is labelled `تأكيد بعد التحقق` and its confirmation dialog explicitly asks the administrator to verify the email owner's identity and request before manually confirming. This matches the intended manual-support path, but the verification itself is an operational human step and is not technically attested by the API. Do not describe it as automated identity verification.
- Manager API contract review reconfirmed that employee deletion is a request workflow, while manager-only actions are behind an active manager membership check. Membership status changes and reassignment/deletion decisions use the reviewed RPC paths; positive runtime role testing remains outstanding.
- Sponsored creative upload paths are scoped under the authenticated user's request folder or the admin-approved ad folder. Submission checks stored Storage metadata; activation rechecks stored metadata for Storage-backed media and requires payment confirmation, positive price, duration, and placement. External HTTPS creative URLs remain a manual review boundary because remote MIME/size is not verified.
- No new application changes were made in this pass. No database, Auth, Edge Function, Cloudflare Worker, main branch, or production resource was changed. The only outstanding release blockers remain those listed above: production sponsored creative guard/function parity, main admin workflow protection, isolated authenticated lifecycle coverage, and resolution/exclusion of test-only sold/rented drift.


## 2026-12-04 follow-up: office-system migration source review

- Re-read the complete tracked `20261203050846_office_system_production.sql` migration, including the final security-hardening and concurrency sections.
- The migration creates the office/member/delete-request/private-contact structures, unique current-membership and manager constraints, listing assignment fields, office branding storage bucket, and project-scoped public office RPCs. The final hardening section re-applies restrictive RLS boundaries for listings, office records, memberships, delete requests, and office asset writes; it also narrows column grants on listings and profiles.
- Employee membership status changes and listing reassignment are service-role-only RPCs. The manager API authenticates the caller, verifies active manager membership, and then invokes those RPCs. The delete-request review RPC is also service-role-only and locks the pending request before applying the decision.
- The final reassignment function restores the saved private WhatsApp number when an office listing is returned to personal ownership, and deletes the private-contact row. The office listing trigger keeps employee-created office listings assigned to the authenticated employee and stores the private contact separately.
- This was a source-level SQL review only. It does not establish that the full migration replays cleanly against a fresh database or that all role combinations pass runtime tests. The migration is already recorded in production history, so do not rerun it or attempt to replay it as a repair. Keep production unchanged.
- No additional schema discrepancy or safe standalone code correction was established by this pass. Remaining runtime/production gates are unchanged.


## 2026-12-04 follow-up: password recovery UI retained

- Confirmed the consolidated `index.html` includes the `نسيت كلمة المرور؟` action, Supabase `resetPasswordForEmail` request, recovery-link confirmation panel, and a dedicated in-modal `تعيين كلمة مرور جديدة` form using `auth.updateUser({ password })`.
- The `PASSWORD_RECOVERY` auth event opens the recovery modal immediately before profile/public-data loading, avoiding a delayed or hidden password form. The token-hash recovery route also displays a confirmation step before allowing the new password to be saved.
- This existing flow is retained as a release requirement; no password or account data was changed. The end-to-end email delivery and password update still require an isolated QA account to validate fully, which is not currently provisioned. Do not claim that full authenticated recovery has been runtime-tested.


## 2026-12-04 follow-up: integration branch merge scope

- Compared `main` with `integration/consolidated-platform`: the integration branch is 280 commits ahead and 0 behind, sharing the current main tip as its merge base.
- The current compare includes 49 changed paths spanning application UI, Edge Functions, SQL migrations, one test snapshot, workflows, QA, and audit documentation. Therefore, merging the entire branch is a broad release operation, not a narrow deployment-workflow fix.
- Do not merge the full integration branch directly to main as a shortcut. Before any production release, prepare and review a deliberately scoped release set, validate its migration/function dependency order, and keep the deployment workflow manual-confirmation guard in the release set. No merge or deployment was performed in this review.
- Reconfirmed that the main-branch admin-only workflow still has a push trigger for admin assets and only validates `DEPLOY-ADMIN` on manual dispatch. The integration copy removes the push trigger and always validates the confirmation. The production static-assets workflow is already manual-only and validates `DEPLOY` unconditionally.


## 2026-12-04 follow-up: office and sponsored API contract review

- Reviewed the consolidated `manager-api`, `admin-api`, `sponsored-ads-api`, and their current UI callers. The office-manager UI actions `accept_invite`, `get_dashboard`, `update_office`, `invite_employee`, `set_member_status`, `update_listing`, `review_delete_request`, and `reassign_listing` have matching handlers in the branch manager API. Employee delete requests are routed to `request_delete_listing`; direct office-listing deletion is manager-only in this API.
- The independent admin UI's office actions `update_office` and `set_office_status`, and sponsored-ad actions `list_admin_ads`, `admin_create_upload`, `admin_cleanup_upload`, and `update_admin_ad`, have matching handlers in the branch admin/sponsored APIs. The current admin UI does not call `delete_admin_ad`; that action exists in the stored test snapshot but is absent from the consolidated source and should not be reintroduced merely because it appears in a snapshot.
- Office delete-request creation has a partial unique index allowing only one pending request per listing. The review RPC locks the pending request row and deletes only a listing still belonging to the same office. The manager API checks active manager membership before invoking the service-role-only RPC. These checks are consistent with the intended employee-request / manager-decision workflow at source level.
- Membership status and reassignment use row locks in the SQL RPCs; the listing-creation trigger takes a shared lock on active membership. This is a source-level concurrency review, not a live concurrent transaction test. The office lifecycle remains gated on authenticated role-based runtime testing.
- The sponsored API branch verifies actual Storage metadata (content type and size) for uploaded creative files at submission and activation. Externally hosted creative URLs are only syntax-checked as HTTPS; their remote MIME type, size, and content are not verified. Treat external URLs as a manual-review trust boundary, not as equivalent to verified Storage uploads.
- The active-creative database constraint is present in the consolidated migration and was applied to test only per the environment record. Production still lacks this guard, and production Edge Function versions remain older than the reviewed branch. Do not activate production image/video campaigns or deploy the branch API until a separately approved, ordered production migration/function release is prepared.
- Provenance caveat: `supabase/snapshots/test-2026-12-04/README.md` identifies its sponsored API snapshot as test version 8 and says exact source provenance was unresolved. This does not match the later tracked test deployment version 11. The snapshot is therefore historical comparison material, not proof of the live v11 source; do not deploy it or treat it as an exact copy of the deployed function.
- This pass was read-only apart from this report update. No database, Auth, Edge Function, Worker, production branch, or deployment was changed. No authenticated end-to-end or concurrent runtime test is claimed.


## 2026-12-04 follow-up: confirmation URL call-site and invitation rollback review

- Enumerated the shared confirmation URL helper call sites in the consolidated branch: `admin-api` uses it for admin-triggered signup confirmation resend and manager-office creation; `manager-api` uses it for employee invitations. The helper maps only the exact known test and production Supabase hosts to their matching site URLs, rejects malformed/non-HTTPS/credential/port/path/query/fragment variants, and does not trust the request `Origin` header.
- Existing-account invitations are checked for admin role and current membership before the membership write or email resend. New-account invitations create a pending Auth user, create the invited membership, then request the signup email. The employee must subsequently sign in with the invited email, confirm it, and accept the invitation; the API checks those conditions.
- Cross-system rollback after Auth/email failures is best-effort rather than transactional: the code attempts to remove newly created memberships/users or the newly created office, but several cleanup results are not checked and Auth plus Postgres cannot be committed atomically. If a provider-side cleanup fails, an orphaned invited row/account/office may require admin inspection. This is a recovery/observability gap, not evidence that an orphan currently exists. Do not add automatic destructive cleanup without a separate reviewed design.
- No URL-helper call site was found in the office acceptance action because acceptance itself does not send an email; it validates the already-confirmed account and pending membership.
- Read-only source review only; no invitation email was sent, no account was created, and no data or deployment was changed.


## 2026-12-04 follow-up: live migration ledger, schema state, and deployed function parity

- Read-only Supabase inspection confirms both projects are currently `ACTIVE_HEALTHY`. Production migration ledger has six entries: office system, sponsored ads, office security tightening, sponsored request owner, public SELECT policy correction, and maintenance mode. Test has a longer, separate ledger including test base schema, office/concurrency/security work, visitor and storage hardening, sold/rented tracking, and the creative activation guard. The two ledgers are not interchangeable.
- Reconciled the maintenance migration filename to `20261203074735_site_maintenance_mode.sql`, matching the production ledger version, and made its policy creation idempotent. Production's six recorded migration versions now all have matching files on the consolidated branch. The QA project still retains its historical maintenance version `20261203063627` plus additional test-only migrations; do not run a blanket `supabase db push` against QA from this branch.
- Current row-count/shape checks (counts only; no personal records read): production has 1 office, 3 active memberships, 15 listings (0 assigned to an office), 0 office deletion requests, 0 sponsored campaigns, and maintenance mode off. Test has 1 office, 3 active memberships, 4 listings (2 assigned to an office), 1 office deletion request, 0 sponsored campaigns, and maintenance mode off. Test is therefore not a pristine empty QA database; its sample office/listing/request state must be preserved during tests.
- The active-creative database constraint exists in test but not production. The active-payment constraint and office membership uniqueness/pending-delete indexes exist in both. The production office system is present in schema and has active memberships, but there are currently no production office-assigned listings.
- Retrieved the currently deployed Edge Function source directly from both projects and compared it with the consolidated branch. Production versions remain admin-api v4, manager-api v1, sponsored-ads-api v2; test versions remain admin-api v29, manager-api v21, sponsored-ads-api v11. The branch is not byte-identical to any of these deployed sources. In particular, production sponsored API lacks the branch's stored-object metadata inspection and final creative activation checks; test sponsored API is very close to the branch implementation but has a small source difference and is not proven identical to the tracked branch. Test admin/manager APIs contain extra test-only sold/rented and management actions; these must not be copied wholesale into production.
- Branch admin/manager confirmation URL handling is project-aware via the shared allowlist helper. Production deployed functions still contain fixed production URLs; test deployed functions contain test-only URL resolution code that is not identical to the branch helper. This is a deployment parity difference, not a reason to deploy automatically.
- No database writes, migration applications, function deployments, Worker changes, or account/data mutations were performed in this pass. Counts and schema metadata were read only. The test delete-request row and office sample data were not opened or modified.

## 2026-12-04 follow-up: limited public UI release review

- Reviewed the consolidated `index.html` against `main`. The proposed UI scope is limited to the full-screen property-detail presentation and the password-recovery UI/state handling. The full-screen detail change is CSS/layout plus existing `showDetail`/`closeDetail` behavior; it does not introduce a new database table, column, RPC, or Edge Function action.
- Password recovery uses the existing Supabase Auth client methods already used by the app: `resetPasswordForEmail`, `verifyOtp`, and `updateUser`. The immediate `PASSWORD_RECOVERY` handler change affects when the existing form is shown; it does not add a new backend endpoint. Actual email delivery and password update remain unverified without an isolated QA identity, and this UI-only test must not be represented as an end-to-end recovery test.
- Added two browser assertions to `qa/playwright/tests/public-smoke.spec.js` in commit [ff323255c8bd315d169297ab19713e32be932427](https://github.com/sniber699-create/aqarat-luqta/commit/ff323255c8bd315d169297ab19713e32be932427): (1) property details fill the viewport and close cleanly, with the visitor-analytics insert stubbed to avoid writing even test analytics; (2) the recovery UI helper displays the new-password form without sending email or changing a password. Both tests also assert that the browser makes no request to production Supabase.
- The commit is on `integration/consolidated-platform` only. No `main`, Supabase, Cloudflare Worker, Auth, database, or user data was changed. A new CI run for this commit has not yet been observed; the tests are added but **not yet reported as passed**.
- Release packaging blocker: the existing `deploy-cloudflare-static-assets.yml` workflow publishes the public asset bundle **and** the independent admin UI bundle. It copies `index.html`, `office.html`, `office-manager.html`, manifest/service-worker/icons, and `admin/index.html`. Therefore it is not an index-only release mechanism. Do not run it for this limited UI release until the bundle is deliberately scoped and reviewed; otherwise unrelated office/admin assets from the candidate ref could be published together.
- The candidate `index.html` still points to the existing production Supabase project and public publishable key. This is expected for a production site, but it means the test harness must continue to rewrite both values to the exact test project and assert that no production request escapes. No live production browser test was performed.
- Next gate: inspect the test result for commit above; then prepare a separately reviewed, manual-only deployment path that preserves the current production assets while replacing only the public home page. The current workflow in `main` is the available production dispatch entry point; a safer scoped workflow would need a separately approved, narrowly scoped change to the default branch. No such change or deployment is included here.

### Correction: the integration `index.html` is not itself a safe UI-only artifact

- A line-level comparison of `main:index.html` and `integration/consolidated-platform:index.html` found one unrelated sponsored-ad client change in the integration file: `create_upload` now sends `creative_type`, while production `sponsored-ads-api v2` is older than the reviewed branch implementation. This request-shape change must not be included in the narrow property-details/password-recovery release unless a separately approved and ordered sponsored API release is prepared.
- The safe candidate must be constructed from the current `main:index.html` baseline, then apply only the reviewed full-screen detail CSS, the `detail-open` body scroll lock/unlock, and the earlier `PASSWORD_RECOVERY` UI event handling. Do not copy the whole integration `index.html`.
- The two browser tests added in the preceding section currently exercise the integration page, not yet the separately constructed main-based candidate. Before release, run the same UI assertions against the isolated candidate and verify that the `create_upload` payload remains unchanged from main.
- This comparison strengthens the release gate: the selected UI changes are separable from the sponsored API change, but the whole integration page is not a no-backend-change release.

### 2026-12-04 follow-up: isolated release candidate built from production baseline

- Created `qa/playwright/release-candidate/index.html` from the current `main:index.html`, not from the integration page. Only the following UI changes are applied: move the existing `PASSWORD_RECOVERY` handler ahead of `loadProfile()`/`loadPublic()` in the auth-state callback; add a body scroll lock while property details are open and remove it on close; retain the full-screen detail CSS already present in the selected main baseline.
- Confirmed the candidate keeps the exact current-main `create_upload` request shape (`request_id`, `file_name`, `content_type`, `file_size`) and does not introduce the integration-only `creative_type` request-field change. The sponsored API compatibility test checks this.
- Updated `qa/playwright/prepare-test-site.js` so browser tests replace only the local isolated site's root `index.html` with the candidate before rewriting the production Supabase URL/key to the exact test project. The test preparation still fails closed unless the test project URL is exact, and it scans the generated local site to ensure production Supabase references are absent.
- Expanded browser assertions to check the recovery handler appears exactly once and before profile loading, the property detail modal fills the viewport, the body scroll lock is active and released on close, and no production Supabase requests are made. Visitor analytics POSTs are stubbed in the property-detail test so it does not write test analytics.
- The workflow file is configured for pushes affecting `qa/playwright/**`, but GitHub Actions has not reported a run for the latest candidate/test commits yet. Therefore these new assertions remain **not executed / not passed**; do not treat them as green.
- No changes to `main`, Supabase, Cloudflare production, Auth, database records, or user data. No deployment workflow was run.

### Final source-diff and prior-CI verification

- Recomputed a line-level diff between `main:index.html` and `qa/playwright/release-candidate/index.html`. The candidate has exactly five small hunks: one `body.detail-open` CSS rule; early `PASSWORD_RECOVERY` handling plus removal of its old later placement; add the body lock when opening details; remove the lock when closing details. No other source changes were detected by this comparison.
- The existing full-screen detail layout and gallery CSS are already present in the current `main` baseline; the candidate does not need to copy additional styling from the integration branch. This corrects the earlier description that the full-screen layout itself was a new candidate CSS addition.
- The sponsored upload request remains byte-for-byte in the current-main shape (`request_id`, `file_name`, `content_type`, `file_size`); the integration-only `creative_type` field is absent.
- The last recorded isolated Playwright run before this candidate was run `47232200066` on commit `9898f27eebc1ceee03b576ba8a2d49d4bdb1981a`; its single `browser-smoke` job and all setup/test/report steps completed successfully. This is a baseline result only, not a result for the new candidate-specific assertions.
- No workflow run exists yet for the candidate-specific commits. The workflow is active and configured for pushes touching `qa/playwright/**`, but until a run for the candidate commit is visible, the new candidate assertions remain unverified. Do not infer success from the earlier baseline run.

### Browser-test failure analysis and deterministic fixture

- Inspected failed Playwright run `47242722537` (commit `3168ce05c19afaa05d48e1ee2f514989f0eb1f22`): 76 passed, 1 failed, 9 skipped. The failure was confined to the property-details test: it waited for a listing card that the shared test database did not return. This is a test-fixture dependency, not evidence that the production UI is broken; the test never reached the modal assertions.
- A previous run `47242185489` also showed a transient 15-second timeout on an unauthenticated `admin-api.resend_confirmation` check, which passed on retry; that run had 74 passed, 1 failed, 1 flaky, 9 skipped. Treat API-access instability separately from the UI assertion.
- Updated `qa/playwright/tests/public-smoke.spec.js` in commit `f905ece13615892bfd6efd9e3ab5786d9bc2a1e5` to intercept only the test project's GET request for published listings and return one deterministic in-memory fixture. The test continues to stub its visitor-analytics POST. No listing row is created or modified in Supabase.
- The deterministic-fixture change has not yet been confirmed by a workflow run for commit `f905ece13615892bfd6efd9e3ab5786d9bc2a1e5`; the release gate remains open. Do not mark the candidate green until that exact commit (or a descendant containing it) passes the browser smoke workflow.
- No production Worker, production Supabase project, production Auth configuration, or production data was changed.

### Re-run after deterministic fixture change

- Push-triggered CI has now started for fixture-fix commit `f905ece13615892bfd6efd9e3ab5786d9bc2a1e5`.
- Browser smoke run: `47243112272` — currently in progress at the time of this note.
- API access run: `47243112469` — currently in progress at the time of this note.
- These runs target the exact commit containing the deterministic listing fixture. Await terminal conclusions before closing the release gate.

## 2026-12-04 follow-up: private draft bucket, current-branch browser coverage, and refreshed release gate

### Private image bucket alignment

- Standardized the draft image bucket name to `property-images-draft` in the consolidated `index.html`, `admin-api`, and `manager-api`, removing the environment-specific `-qa` suffix from active code.
- Added tracked migration `20261204032321_private_draft_image_bucket.sql`; it creates the bucket as private with a 5 MiB limit and JPEG/PNG/WebP allowlist, and owner/admin read/delete plus owner-only upload policies.
- Applied this migration to the QA project only. The previous QA-only bucket remains empty and unused; the existing public `property-images` bucket was not changed.
- Added a Deno regression test that checks the UI, both APIs, and migration all use the same bucket and that the migration remains private/owner-scoped.

### Current deployed QA parity

- QA `admin-api v36`, `manager-api v28`, and `sponsored-ads-api v11` are active.
- Retrieved deployed function sources match the current integration branch source (apart from a stripped comment in the sponsored function).
- The QA Pages preview now contains the current integration public UI, office pages, the current admin UI, and the admin PWA manifest/service worker scoped only to `/admin/`. The admin worker is network-only and does not cache authenticated data.
- The QA root UI and office pages were compared against the integration branch and match after the two expected Supabase QA configuration substitutions.

### Automated verification after these changes

- Deno suite and Edge Function type-check: run [47259964963](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47259964963), **10 tests passed, 0 failed**.
- API-only access suite: run [47262496824](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262496824), **67 tests passed**, including the anonymous draft-bucket upload denial.
- Playwright browser suite: run [47262496746](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262496746), **82 passed, 10 skipped**. It now tests the current integration branch UI rather than the stale `qa/playwright/release-candidate/index.html`; it also checks the deployed QA Pages preview, public office, manager login, admin login, admin manifest, and scoped admin service worker.
- The browser harness replaced 4 production Supabase URLs, 4 publishable keys, and 1 production public-site link in its local copy, then verified production Supabase references were absent.
- Authenticated positive-role workflow completed its guard step but skipped the actual tests because the six isolated QA identity secrets are not configured. The newly prepared image lifecycle test (employee upload → admin signed preview → publish → public image → cleanup) is therefore **not executed**.
- The API and browser suites above are negative-access and UI smoke tests; they do not prove the authenticated image lifecycle or positive manager/employee authorization matrix.

### Production boundary rechecked

- Production still has no `property-images-draft` bucket and no `sponsored_ads_active_requires_final_creative` constraint.
- Production Edge Functions remain `admin-api v4`, `manager-api v1`, and `sponsored-ads-api v2`; QA is v36/v28/v11.
- Production and QA sponsored-ad tables both currently contain zero rows.
- No production database, Auth, RLS, Storage bucket, Edge Function, Cloudflare Worker, main branch, or deployment workflow was changed by this follow-up.

### Release decision

**Release remains blocked.** Before production:
1. Enable the manual-only deployment gate on `main`; the current main admin workflow still has a push trigger.
2. Apply the private draft bucket, listing-status guard, and sponsored final-creative migrations to production.
3. Deploy matching `admin-api`, `manager-api`, and `sponsored-ads-api v11` before the integration UI that sends the new sponsored upload fields.
4. Run the authenticated positive-role and image lifecycle test with isolated QA identities; do not use real-user or production credentials.
5. Keep the QA-only sold/rented schema drift excluded. External HTTPS creative URLs remain a manual admin-review trust boundary because remote MIME/size are not verified.

No production release or migration was performed.

## 2026-12-04 follow-up: sponsored upload backward compatibility and QA v12

- A compatibility review found that the current production public UI omits `creative_type` from the `create_upload` request, while the initial candidate `sponsored-ads-api v11` required it. Deploying v11 before updating the UI would therefore have broken uploads from the currently deployed client.
- Added `inferSponsoredCreativeType` to `sponsored-creative.ts`: if the field is absent, image/video type is inferred from the declared MIME; if the field is present, it must match the MIME. Unsupported MIME and mismatched declarations are rejected.
- The current integration UI continues to send `creative_type`; the API also remains compatible with the legacy request shape from `main`.
- Expanded Deno tests for legacy inference and mismatch rejection. Run [47262851200](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262851200): **12 passed, 0 failed**, and all three Edge Function entrypoints passed `deno check`.
- Deployed the updated source to QA only as `sponsored-ads-api v12`; retrieved `index.ts` and `sponsored-creative.ts` match the integration branch exactly.
- API-only access run [47262944310](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262944310): **67 passed**. Browser run [47262943559](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262943559): **82 passed, 10 skipped**, including the static legacy/new sponsored upload contract and the deployed QA preview.
- Authenticated positive-role run [47262943679](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262943679) skipped the actual tests because isolated QA credentials remain unavailable. The full image upload/preview/publish/cleanup test is still prepared but not executed.
- Read-only final state: QA functions are `admin-api v36`, `manager-api v28`, `sponsored-ads-api v12`; QA has 4 pending listings, no published listings, no image objects, a private `property-images-draft` bucket, and the sponsored activation guard. Production remains `admin-api v4`, `manager-api v1`, `sponsored-ads-api v2`, has no draft bucket or sponsored activation guard, and has zero sponsored rows.
- No production resources were changed.

**Release remains blocked** by the missing production migrations/guard, the main-branch admin push-trigger workflow, and the unexecuted authenticated positive-role and image lifecycle tests. API v12 is now backward-compatible with the existing UI, but this does not remove those gates.


## 2026-12-04 follow-up: latest CI, deployed test-function parity, and transactional office RLS checks

- Latest code-bearing QA commit: `d3d1aa32750179a331555ad95515864d0df02025` (the current branch tip later received a documentation-only refresh at `9bed09561fb785abf7261e9d1937b81d4b757236`).
- Browser smoke run [47262496746](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262496746) completed successfully: **82 passed, 10 skipped**. The skipped cases are the opt-in positive authenticated-role/image-flow suite; the browser workflow does not count them as passing.
- API boundary run [47262496824](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262496824) completed successfully: **67 passed**, including the private draft-bucket anonymous metadata/list checks.
- Authenticated role workflow [47262496721](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47262496721) completed at the workflow/job level, but the actual Playwright authenticated checks were **skipped** because the six isolated QA identity secrets are not configured. This remains an open release gate.
- Retrieved deployed QA Edge Function source and compared the entrypoint files byte-for-byte with the consolidated branch: `admin-api v36` exact match, `manager-api v28` exact match, and `sponsored-ads-api v12` exact match, including `sponsored-creative.ts`. This supersedes the earlier recorded sponsored test version v11.
- Read-only production check remains unchanged: `admin-api v4`, `manager-api v1`, and `sponsored-ads-api v2`. No production deployment or migration was performed.

### Transactional QA role/RLS checks (all changes rolled back)

Using existing QA fixture identities only, Postgres was set to the `authenticated` role with the corresponding QA JWT subject claim. No new users were created and no credentials or sessions were used.

- Active office manager could read the office's 2 listings and all 3 active memberships.
- An employee assigned to both office listings could read 2 listings but only their own membership row (1). A second active employee with no assigned listings could read 0 office listings and only their own membership row (1).
- Platform admin could read all 2 office listings and all 3 active memberships.
- Employee DELETE against an assigned office listing affected 0 rows; manager DELETE against the same listing affected 1 row inside a transaction that was rolled back.
- The manager could read the existing office delete request; the employee could not read manager-only delete-request rows.
- Service-role-only membership/reassignment RPCs were exercised in one transaction: removal was rejected with HTTP-style status 409 while 2 listings remained assigned; reassignment to another active employee succeeded; returning the other listing to its original owner succeeded; removal then succeeded once no listings remained assigned. The transaction was rolled back.
- Post-rollback state check confirmed the office still had 2 listings, the original employee still had 2 assignments and active membership, and the existing single delete request remained. No fixture changes persisted.
- Direct INSERT into `office_listing_delete_requests` as `authenticated` was denied by table privilege. This is consistent with the application design where the employee request is routed through the authenticated `manager-api` action and the service-role client; however, that actual API action was not exercised without a valid QA session. Do not claim the full request flow has passed.

### Image-flow status

- QA `property-images-draft` is private, 5 MiB, JPEG/PNG/WebP; `property-images` is public, 5 MiB; both currently contain **zero objects**. The older `property-images-draft-qa` bucket is also private and has no objects; it is retained as historical QA residue and was not removed.
- The latest tests confirm anonymous users cannot list private draft-object metadata. Storage policies allow the draft owner or platform admin to read/delete draft objects, and only the owner to upload into their own UUID folder.
- No real property image bytes were uploaded in this follow-up. The complete upload → signed preview → admin publication → public download → draft cleanup lifecycle remains unverified until the authenticated image-flow test can run with isolated QA identities.

### Release-gate conclusion

- The latest browser and unauthenticated API suites are green, and the deployed QA Edge Function source now exactly matches the consolidated branch.
- Database role/RLS behavior for manager/employee/admin visibility, deletion boundaries, and assignment-before-removal was verified transactionally in QA.
- Positive Authenticated Edge Function tests, the actual employee delete-request API path, and a real Storage binary upload/publication cycle remain open. Production migration/function/Worker parity and the deliberately scoped production release package also remain separate gates.
- No production database, Auth configuration, Edge Function, Cloudflare Worker, or user data was changed in this follow-up.

## 2026-12-04 follow-up: safe release path without merging to main

- Confirmed the full production static-assets workflow on `main` is manual-only and requires exact `DEPLOY` confirmation.
- The separate admin-only workflow on `main` still has a `push` trigger for `admin/**`, `icons/**`, and itself. This is a **merge blocker**, not an unavoidable blocker for a controlled release from the consolidated branch.
- The consolidated branch contains manual-only public/admin deployment workflows. The safe release path, if approved, is to keep the candidate on `integration/consolidated-platform` and dispatch the full static-assets workflow from that branch with its exact confirmation. Do not merge or push these admin assets to `main` first.
- Before any future merge to `main`, change `deploy-admin-ui-only.yml` to manual-only and review the merge separately.
- Production is still not ready today because the production migrations/functions have not been applied and the authenticated positive-role/image lifecycle and sponsored-ad lifecycle tests remain unexecuted. This correction only clarifies the deployment route; it does not close those release gates.


## 2026-12-04 follow-up: office employee editing fix and latest QA verification

### Functional gap found and fixed on the consolidated branch

- The public account page showed an **Edit** action for office listings assigned to an employee, but the `manager-api.update_my_listing` handler previously accepted only personal listings where `office_id IS NULL`. As a result, an office employee could see the edit button but the save request was rejected.
- The same route was also used by the platform-admin moderation UI to edit pending listings, but it did not permit an admin to edit another user's pending listing.
- Fixed `supabase/functions/manager-api/index.ts` on `integration/consolidated-platform`:
  - an active employee may edit only a listing assigned to that employee in the same active office;
  - after reassignment, the previous assignee is denied and the new assignee is authorized, even if `owner_id` remains the original creator;
  - platform admins may edit pending listings through the moderation UI;
  - office-listing edits do not overwrite the office's private WhatsApp/contact record from the employee/admin form;
  - edits return the listing to `pending` for review and do not allow changing `office_id` or `assigned_to`.
- Added opt-in authenticated Playwright coverage for employee reassignment/edit boundaries, admin moderation edit, employee direct-delete denial, and manager edit/delete. The test is designed to create and remove its own temporary listing and does not create a persistent delete-request row.
- Added `update_my_listing` to the API unauthenticated-action matrix.

### Verification after the code change

- Deno workflow runs [47263945101](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47263945101) and [47263931076](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47263931076) completed successfully: **12 Deno unit tests passed**, and `deno check` passed for manager-api, admin-api, and sponsored-ads-api.
- Browser smoke run [47264026078](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47264026078) completed successfully: **84 passed, 11 skipped**. The 11 skips include the opt-in authenticated role/image-flow suite; they are not counted as passing.
- API boundary run [47264026038](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47264026038) completed successfully: **69 passed**, including missing/invalid-session checks for `update_my_listing`.
- The authenticated role workflow completed at the job level, but its actual test step was skipped because the six isolated QA credential secrets remain unconfigured.
- Deployed the branch manager-api to the **QA project only** as version 30 and compared its entrypoint plus shared site-URL helper byte-for-byte with the branch; both match exactly. QA function versions are now admin-api v36, manager-api v30, sponsored-ads-api v12. Production remains unchanged at v4, v1, and v2 respectively.

### Transactional database role tests retained

- The read-only/rollback RLS matrix recorded above remains valid: manager, employee, and admin listing/member visibility; employee direct-delete denial; manager delete allowed within rollback; assignment-before-removal RPC behavior.
- No database schema, grants, policies, Auth settings, or persistent sample rows were changed in this follow-up.

### One-time QA runner attempt — not counted as a product test

- A temporary, token-protected QA-only runner was deployed to provision disposable users and attempt the authenticated office/image lifecycle. Its first fixture failed a compound assertion that also expected the office WhatsApp field to be null in the INSERT response. The database uses an AFTER INSERT trigger to save that contact privately and then clear the listing column, so the INSERT RETURNING representation can be stale. A separate authenticated-role transaction subsequently confirmed the persisted listing had the correct office_id and assigned_to, whatsapp was null, and a private-contact row existed. That transaction rolled back. The runner assertion was therefore a harness mistake, not evidence of a product failure; however, the runner did not progress to API or image-flow checks.
- The runner's `finally` cleanup completed. Follow-up counts confirmed **0** temporary QA users, offices, listings, delete requests, and property-image objects remained.
- The runner was immediately replaced with a JWT-protected **410 disabled stub** (QA function version 2, `verify_jwt=true`). It is not part of the product or production deployment.
- No image bytes were uploaded in this attempt, so the full Storage binary lifecycle remains unverified.

### Current release gate

- The employee-edit/admin-moderation code gap is fixed on the consolidated branch and the updated manager-api is deployed to QA.
- Browser, API-boundary, and Deno/type-check suites are green.
- Positive authenticated manager/employee/admin API tests and the real Storage upload → signed preview → publish → public download → cleanup cycle remain open. Production migration/function parity and the narrowly scoped release package also remain open.
- No production database, Auth configuration, Edge Function, Cloudflare Worker, or user data was changed.


## 2026-12-04 follow-up: edit-scope unit tests and office-listing trigger verification

- Extracted the edit authorization decision into `supabase/functions/manager-api/listing-edit-access.ts` and added **9 focused Deno tests** for personal owner, assigned employee, reassignment, cross-office denial, inactive membership, manager-route denial, and platform-admin pending-only moderation scope.
- Deno run [47264673583](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47264673583) completed successfully: **21 passed, 0 failed**; `deno check` passed for manager-api, admin-api, and sponsored-ads-api.
- Deployed the consolidated manager-api to the QA project as **v31**, including both its local edit-scope helper and shared site-URL helper. Retrieved QA source matches all three branch files byte-for-byte.
- A separate transaction-scoped SQL test ran as an existing authenticated QA employee and inserted a temporary office listing without supplying `office_id` or `assigned_to`. The BEFORE INSERT trigger correctly assigned the active office and employee; the AFTER INSERT private-contact trigger cleared `listings.whatsapp` and created the private-contact row. The authenticated role was denied SELECT on the private-contact table, as intended. The transaction was rolled back and a follow-up count confirmed **0** probe rows remained.
- This also explains the earlier temporary-runner assertion: it checked `whatsapp IS NULL` on the INSERT RETURNING representation, before the AFTER INSERT trigger's follow-up update. The Playwright test was corrected to verify the persisted listing with a subsequent GET instead.
- Browser smoke run [47264778937](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47264778937) completed successfully: **84 passed, 11 skipped**. The skipped tests are the opt-in authenticated role/image suite and are not counted as passing.
- The API boundary workflow [47264778952](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47264778952) is being rerun after QA manager-api v31 deployment; record its final result before closing this verification pass.
- No production resource or persistent QA fixture row was changed.


## 2026-12-04 follow-up: public office RPC and final post-v31 API check

- After deploying QA `manager-api v31`, the isolated API boundary workflow was rerun: [47264778952](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47264778952) completed successfully with **69 passed, 0 failed**. This confirms missing/invalid sessions are still rejected by the deployed v31 manager API, including `update_my_listing`; it does not prove positive role access.
- A transaction-scoped public-office test inserted a temporary listing as an authenticated active office employee, switched it to published under the service role, then called `get_public_office_by_slug('office-d62e8bf4')` as `anon`. The public RPC returned the published listing, used the office's WhatsApp contact rather than the employee's private number, and did not expose `owner_id` or `assigned_to`. The transaction rolled back.
- The public office browser smoke test also passed and confirmed the public profile page resolves the known QA office without contacting production Supabase.
- The test project remains unchanged apart from the QA Edge Function deployment; all transactional probe rows were rolled back. Production remains untouched.


## 2026-12-04 follow-up: production migration ledger reconciliation

- Read-only comparison of production `supabase_migrations.schema_migrations` with the consolidated branch confirmed the six production versions now all have matching local migration files:
  `20261203050846`, `20261203053100`, `20261203053104`, `20261203053109`, `20261203053726`, and `20261203074735`.
- Renamed the branch maintenance migration from the mismatched `20261203000100` to `20261203074735_site_maintenance_mode.sql`, matching the already-recorded production version. Added `DROP POLICY IF EXISTS` and a transaction wrapper so the migration remains idempotent if replayed in the disposable QA project.
- The consolidated branch now contains 9 migration files: the 6 already recorded in production plus 3 new production candidates: sponsored creative activation guard (`20261203233537`), private draft image bucket (`20261204032321`), and listing publication lock (`20261204032654`).
- No migration was applied to production or QA in this reconciliation. Production ledger/schema remain unchanged; this was a source-file alignment only.
- The QA project's historical migration ledger still includes test-only migrations and a different maintenance version. Keep QA deployment/function tests on the existing test project, but do not use a blanket CLI `db push` against QA from this production-aligned migration directory.


## 2026-12-04 follow-up: Cloudflare full-release workflow PWA asset fix

- Reviewed the manual-only full Cloudflare production asset workflow and found it copied only `admin/index.html` into the independent admin Worker bundle. It omitted the admin PWA manifest, network-only admin service worker, and icon directory; a full deployment would therefore have left the admin page available but its PWA assets missing.
- Fixed `.github/workflows/deploy-cloudflare-static-assets.yml` on the consolidated branch to copy `admin/manifest.webmanifest`, `admin/admin-sw.js`, and the required icons into the separate admin asset bundle.
- Added pre-deploy file checks and post-deploy HTTP verification for the admin manifest, service worker, and 192px icon, matching the existing admin-only deployment workflow.
- The workflow remains `workflow_dispatch` only and requires the exact `DEPLOY` confirmation. It was **not run**; no Cloudflare Worker or production asset was changed.


## 2026-12-04 follow-up: guarded SQL Editor migration bundle

- Added `supabase/production-release-2026-12-04.sql` for a single SQL Editor operation. It verifies the six exact production migration versions and required base tables/auth helpers before applying the three new migrations; it records the three new versions in `supabase_migrations.schema_migrations` inside the same transaction.
- The script is idempotent for the three schema changes and checks the private bucket, storage policy, listing-update policy, creative constraint, and migration ledger before commit.
- Validated a QA-only copy by substituting the known QA migration versions in the initial guard and replacing the final commit with rollback. The entire script executed through its verification block and rolled back successfully; no persistent QA change resulted.
- The production script itself remains guarded for the production ledger and was not executed against production. No production database changes occurred.

- اختُبر حارس ملف SQL الإنتاجي على QA مباشرة؛ رفض التنفيذ قبل أي DDL لعدم تطابق إصدارات سجل الإنتاج الستة، كما صُمم. وجرى اختبار نسخة QA معدّلة داخل معاملة مع `ROLLBACK` لاختبار جميع أوامر الترحيل والتحقق منها دون حفظ تغييرات.

## 2026-12-04 follow-up: scoped production candidate branch and CI

- Created `release/production-candidate-2026-12-04` directly from `main`, with **67 commits ahead, 0 behind, and 48 changed paths**. It carries the product and release changes without the test-only snapshot path; the broad `integration/consolidated-platform` branch is 280 commits ahead and should not be merged wholesale.
- Compared critical release files between integration and the scoped branch. The public `index.html`, admin `index.html`, admin-api, manager-api and edit-scope helper, shared site-URL helper, sponsored-ads API and validator, three new migrations, and full Cloudflare deploy workflow are byte-for-byte identical.
- The scoped branch CI completed: Deno **21 passed**; API boundary **69 passed, no flaky retries** after increasing request/test timeouts; browser smoke **84 passed, 11 skipped**. The authenticated positive-role workflow job succeeded but its actual test step was skipped because isolated QA credentials are still not configured.
- Added a reproducible package script and artifact workflow. The package includes 70 files: separate public/admin Cloudflare assets, all 9 migration source files, the guarded single-file SQL Editor release script, Supabase function sources, QA tests, documentation, and SHA-256 checksums. It excludes test-only database snapshots.
- The package status deliberately remains **NOT APPROVED FOR PRODUCTION** until positive authenticated roles, real Storage/office-branding image lifecycle, email confirmation/recovery, and default-branch deployment guard gates are closed.


## 2026-12-04 follow-up: default-branch admin deployment guard closed

- Reviewed PR [#16](https://github.com/sniber699-create/aqarat-luqta/pull/16), whose only change removes the automatic `push` trigger from `.github/workflows/deploy-admin-ui-only.yml` while retaining the manual `workflow_dispatch` path and exact `DEPLOY-ADMIN` confirmation.
- Merged the reviewed workflow-only change to `main` as commit `c9d02f2d3810b45dc5b788654ffe7570b0e5f7ec`.
- Re-read the file from `main`: no `push` trigger, manual dispatch present, and confirmation check present. The full public/admin static-assets workflow on `main` also remains manual-only and requires exact `DEPLOY`.
- No Cloudflare deployment was triggered, and no Supabase or Cloudflare production resource was changed. This closes the default-branch admin deployment guard gate only.
- Remaining release gates: positive authenticated manager/employee/admin API checks; real property-image and office logo/cover Storage lifecycle; and end-to-end signup confirmation, admin resend-confirmation, and password-recovery email flow.


## 2026-12-04 follow-up: manager-only office asset Storage lifecycle test

- After configuring the isolated QA office-manager credentials in GitHub Actions secrets, the manager-only Storage lifecycle test ran against the dedicated QA project.
- Initial run [47286983196](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47286983196) failed because the public URL continued returning HTTP 200 after deletion. This was not treated as proof that the object remained in Storage; public delivery can involve CDN caching.
- Updated the test to verify deletion through the authenticated Storage object-list endpoint, scoped to the office folder and exact UUID filename. The test still performs upload, public read, authenticated delete, then checks the authoritative Storage listing.
- Latest run [47287303882](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47287303882) completed successfully: **1 passed** for manager-only office asset upload/read/delete and absence from the Storage object listing.
- On the same candidate commit, API boundary run [47287303874](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47287303874) completed successfully: **69 passed**. Browser smoke run [47287303889](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47287303889) completed successfully: **84 passed, 12 skipped**.
- The full authenticated positive-role test step was skipped because isolated employee and platform-admin credentials are not configured. Do not interpret the successful manager-only Storage test as proof that the entire manager/employee/admin authorization matrix passed.
- This test does not exercise the actual office-manager UI logo/cover save and public branding flow, nor the separate property-image draft/preview/publish lifecycle. Those remain open alongside signup confirmation, admin resend-confirmation, and password-recovery email verification.
- No production resources were changed.


## 2026-12-04 follow-up: authenticated roles and property-image lifecycle verified

- On scoped release commit `7dc0f4bc2e3885f9db70061f5a08430c83904e3b`, authenticated QA workflow [47294205726](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294205726) completed successfully. Its actual Playwright step ran (not skipped): **12 passed, 0 failed**.
- The 12 tests exercised distinct isolated QA identities for office manager, employee, and platform admin. They verified manager dashboard access; employee denial of manager/admin areas; manager denial of platform-admin overview; admin overview access; sponsored-ad role boundaries; employee-only assigned-listing edit scope and direct-delete denial; and the full property-image lifecycle.
- The property-image test completed a real QA Storage/API cycle: employee private draft upload → signed admin preview → admin publish → public download → cleanup. It passed.
- The manager-only office asset Storage lifecycle test also ran in this same job and passed: upload → public read → authenticated delete → authoritative Storage object-list absence check. This proves binary Storage lifecycle, but **does not** prove the office-manager UI save/replacement flow or the final public office logo/cover rendering.
- API boundary run [47294205492](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294205492) completed: **69 passed, 0 failed**.
- Browser smoke run [47294205610](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294205610) completed: **84 passed, 12 skipped**. The 12 skipped entries are the same opt-in authenticated-role tests intentionally excluded from the anonymous smoke job; they were executed separately in run [47294205726](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294205726), where all **12 passed**.
- Scoped package workflow [47294205673](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294205673) completed successfully and produced artifact **15821990678**, size 1,090,510 bytes, SHA-256 `bd3cd5b55b8e40db436354a1f5ce32101860701ee6c74ec9f7343e1294c08d3e`.
- Remaining release gates include end-to-end signup email confirmation, admin resend-confirmation, password-recovery email delivery/return flow, office-manager UI logo/cover save and public branding verification, and final production migration/function/config parity review. The 12 smoke-job skips are covered by the separate authenticated workflow and are not an outstanding test gap. The candidate remains **NOT APPROVED FOR PRODUCTION**.
- No production database, Auth configuration, Storage, Edge Function, Cloudflare Worker, or user data was changed.


## Final package refresh after QA evidence and status-script reconciliation

- Updated the candidate status generator so future packages no longer report the authenticated role and property-image tests as unexecuted. The 12 cases skipped in the anonymous browser-smoke job are the same opt-in tests that ran separately and passed 12/12 in the authenticated workflow.
- Final package build [47294875762](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47294875762) completed successfully from commit `bbec970a47bbc0667b6a6eb188149d553bd4f632`. Artifact **15821967269**, size 1,091,604 bytes; outer artifact digest `sha256:5b2ede962395bc6f70241d02b6fa52fe240d50e56ba5429c72f1ae48ec858398`.
- Downloaded and independently verified the package: outer sidecar SHA-256 matched; inner ZIP integrity passed; all **71/71** SHA256SUMS entries matched; all **8/8** JavaScript files passed `node --check`; packaged RELEASE-STATUS correctly says **NOT APPROVED FOR PRODUCTION** and reflects the 12 authenticated passes and remaining email/UI/parity gates.
- This was a package/documentation refresh only. No production service was deployed or modified.


## 2026-12-04 follow-up: office branding UI and rollback cleanup verified

- Expanded the isolated authenticated workflow to run a real browser against the locally prepared QA site, with all Supabase URLs/keys rewritten to the dedicated QA project. No production endpoint was used.
- Authenticated workflow [47295814153](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47295814153) completed successfully: **13 passed, 0 failed**. The added UI test signs in as the office manager, uploads a logo and cover through the actual `office-manager.html` form, saves the office profile, opens the public `office.html` page, and confirms both assets render and load.
- The same test also deliberately submits an invalid office slug after uploading a temporary image. The API rejects the profile update, and the UI cleanup removes the uncommitted upload; the test confirms the temporary object is absent from the authoritative Storage listing.
- Test cleanup restored the original logo/cover URLs and original image bytes. A read-only QA query afterward confirmed the office still references its two original images and exactly **2** objects remain in its office-assets folder. The QA-only office fixture has placeholder contact values `+963000000000` / `963000000000` so the UI's required contact validation can be exercised; these are not production data.
- API boundary run [47295814086](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47295814086) completed successfully. The office UI test and rollback cleanup are now closed release-gate items.
- Remaining gates are end-to-end signup confirmation, admin resend-confirmation, password-recovery email delivery/return, and final production migration/function/Auth/Storage/Cloudflare parity and release-sequencing review. Production remains unchanged and the candidate remains **NOT APPROVED FOR PRODUCTION**.


## Browser smoke follow-up after adding the branding UI case

- Browser smoke run [47295814078](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47295814078) completed successfully: **83 passed, 13 skipped**.
- The 13 skipped entries are the opt-in authenticated suite, intentionally excluded from the anonymous smoke job. The same 13 tests were executed in authenticated workflow [47295814153](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47295814153) and all **13 passed**.


## 2026-12-04 follow-up: authentication UI, recovery race, and orphan cleanup

- Authenticated workflow [47297814857](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814857) completed successfully: **17 passed, 0 failed**.
- The new browser tests exercised signup confirmation request handling, password-reset request handling, the implicit-flow `PASSWORD_RECOVERY` event arriving while the maintenance-mode request is deliberately delayed, password update submission, and denial of the platform resend-confirmation action to an office manager. Auth email endpoints were intercepted by Playwright; **no real email was sent**.
- Fixed an initialization race: the Auth state listener is now registered immediately after client creation and before the asynchronous maintenance check, so a recovery event cannot be missed while that check is pending.
- Signup and password recovery now both use the exact site-root redirect with a trailing slash. The recovery flow continues to support the standard JavaScript implicit callback and the existing `token_hash` verification path.
- Strengthened the office branding test cleanup to reconcile the entire office-assets folder against the authoritative Storage listing, not only the uploads observed during the current run. It removes orphaned QA test images and verifies that only the original logo and cover remain.
- After the run, read-only QA queries confirmed the office profile still references its original logo and cover and exactly **2** objects remain in its office-assets folder. QA-only placeholder contact values `+963000000000` / `963000000000` remain on this fixture so the real UI can satisfy its required contact validation; no production record was changed.
- API boundary run [47297815229](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297815229) completed: **69 passed, 0 failed**.
- Browser smoke run [47297814867](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814867) completed: **87 passed, 14 skipped**. The 14 credential-gated cases are exercised by the dedicated authenticated workflow, which passed all 17 tests; the skipped count is not added to the passing count.
- **Live email delivery remains open.** Both Supabase projects were created after the default SMTP restrictions took effect. Supabase documents that built-in SMTP sends only to organization team addresses and is currently limited to 2 messages/hour. A custom SMTP provider must be configured and verified for both QA and production before public signup confirmation, admin resend-confirmation, and password recovery can be considered operational. The available project inspection tools do not expose the current SMTP configuration, and no real messages were sent during QA.
- Production migration/function/Auth/Storage/Cloudflare parity remains open. Read-only inspection found production migrations ledger has six entries while QA has additional test and release migrations; the production release SQL guard is designed to add the three missing release migrations. Deployed function versions currently differ: production `admin-api v4`, `manager-api v1`, `sponsored-ads-api v2`; QA `admin-api v36`, `manager-api v33`, `sponsored-ads-api v12`, plus QA-only `qa-release-runner v2`.
- Leaked Password Protection is disabled in both Supabase projects. Test compatibility and enable it before launch; re-review the intentional SECURITY DEFINER grants after final deployment.
- The candidate remains **NOT APPROVED FOR PRODUCTION**. No production database, Auth configuration, Storage, Edge Function, or Cloudflare Worker was changed.


## 2026-12-04 correction: authenticated QA identity isolation

A post-run review of workflow [47297814857](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814857) found that the authenticated test source still contains fallback email addresses for the employee and platform-admin identities (QA_EMPLOYEE_EMAIL || fallback and QA_ADMIN_EMAIL || fallback). The workflow log for this run shows both email environment variables were empty while their password variables were populated. Therefore, although all **17 tests executed and passed** against the QA Supabase project, this run does **not** prove that all three identities were independently provisioned QA-only accounts. The manager identity was supplied through its dedicated secret; the employee/admin email identifiers came from source fallbacks.

Treat the 17/17 result as successful functional QA against the QA project, but do not claim independent identity isolation or use it as final release evidence for that control. Before another authenticated run, remove the hard-coded email fallbacks and require all six distinct QA identity secrets (manager, employee, admin email/password pairs); verify that the three email addresses are distinct and belong only to disposable QA identities. Do not reuse the existing fallback accounts or their credentials. No production endpoint was used, and this review made no database, Auth, Storage, Edge Function, or Cloudflare changes.
