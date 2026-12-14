# Release preparation — Admin suite
Date: 2026-12-14

## Safety boundary
- This branch is a release-preparation branch only: `release/admin-suite-prep-2026-12-14`.
- Production Workers, production Supabase, and the production `main` branch have not been changed by this preparation.
- Do not merge or deploy this branch until the owner gives the final production-release approval.

## Agreed operating model
- The primary platform admin remains the existing `admin` account (سناير) in the platform's own admin panel.
- The independent admin panel is a separate backup route for the same top-level administrator, not a replacement and not a second account.
- Ad moderators are separate limited accounts. They may review and publish/pause/reject listings only; they must not gain user, office, settings, admin-message, or platform-owner privileges.
- Office permissions and existing office workflows must remain unchanged.

## Verified baseline
- Production Supabase project `lslcprusixcatigmaoza`: `ACTIVE_HEALTHY`.
- Test Supabase project `aapduimdllxsqgohmnad`: `ACTIVE_HEALTHY`.
- Production repo default branch: `main`; most recent observed commit: `9f0b383512c3278cc7443740ad592fda44de0d98`.
- Test repo integration branch: `integration/modern-ui-requests-test`; latest tested preview commit: `45fdf0acba8dc3791bf7ddf4ec9e3c1d3b123590`.
- Test preview deployment: `https://b83bf893.aqarat-luqta-test-ui.pages.dev` (preview environment only).
- Production Edge Function `admin-api` is version 6; test `admin-api` is version 45.

## Critical schema gap to close before release
Production does not yet contain the test-only administrative data model:
- `listing_completions` and the sold/rented audit fields/history.
- `user_moderation`.
- `admin_conversations` and `admin_messages`.
- The production `profiles.role` constraint currently permits only `member` and `admin`; the test adds `ad_moderator`.
- Production also lacks the customer property-request tables currently present in test. These must be treated as a separate migration scope if customer requests and their chat/reporting are included in this release.

The test database contains direct/manual migration history not represented by the single SQL migration currently committed on the test integration branch. Therefore, do not copy the test migration directory blindly. Reconstruct and review the exact production migration from the live test schema, RLS policies, grants, indexes, storage policies, and function code.

## Frontend integration rule
The production `admin/index.html` is a newer/different admin interface than the test copy. Do not replace it wholesale with the test file. Port the new admin capabilities into the production UI selectively, preserving the current production layout and existing sponsored-ad, office, listing, and platform features.

## Backend integration rule
The test `admin-api` contains new actions not present in production version 6:
- owner-declared sale/rent completion and audit history.
- admin-only user suspension/restoration, role assignment, and guarded deletion.
- moderator-limited listing moderation.
- admin conversation status and completion-history endpoints.

Before deploying, reconcile the test function against the production function and preserve production-specific current behavior. Keep the primary admin protected; do not allow any endpoint to promote another user to `admin`.

## Explicit exclusions until separately approved
- Do not change production Auth confirmation/signup settings.
- Do not add or require SMS/Phone Auth.
- Do not change any existing user's role, email, password, or profile.
- Do not move or copy test users, listings, conversations, or other test data into production.
- Do not change production site UI, Workers, Supabase schema, or secrets during preparation.
- Do not add automatic word blocking or automatic moderation of customer messages.

## Release sequence
1. Reconstruct the migration set from the test schema and validate role boundaries/RLS, storage privacy, and history preservation.
2. Port admin UI changes selectively to a release branch while preserving production features.
3. Reconcile and prepare the production `admin-api` update and any additional function dependencies.
4. Prepare the independent backup admin panel to authenticate as the same top-level administrator and use the same production backend, without changing the primary panel.
5. Review the final diff, migration order, rollback strategy, and deployment targets.
6. Obtain final release approval before applying production migrations, deploying functions, merging to `main`, or publishing Workers.

