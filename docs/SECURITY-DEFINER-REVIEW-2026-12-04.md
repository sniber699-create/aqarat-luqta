# Security Definer Review — 2026-12-04

## Scope and environment

- Reviewed the Supabase QA project only: `aapduimdllxsqgohmnad`.
- Read-only catalog inspection of `public` and `private` SECURITY DEFINER functions.
- No schema, function, grant, Auth, Storage, or production changes were made by this review.
- This is a static privilege/definition review, not a substitute for positive authenticated end-to-end tests.

## Findings

- 16 SECURITY DEFINER functions were present in the inspected exposed/internal schemas.
- All inspected functions are owned by `postgres` and set an empty `search_path`.
- No inspected function was executable by the `PUBLIC` pseudo-role in the effective privilege checks.
- Three functions are intentionally callable by `anon`:
  - `get_public_office_by_slug(text)`: returns only a public office profile and its published, non-sold/non-rented listings; the payload contains office contact details by design.
  - `get_public_offices()`: returns public profiles for active offices marked public.
  - `is_public_office(uuid)`: returns a boolean for whether an office is active and public.
- Five privileged office/listing mutation RPCs were not executable by `anon` or `authenticated`; their effective execute privilege was limited to `service_role` (plus owner).
- Authenticated-callable helpers reviewed include `admin_visitor_stats()`, `current_active_office_id()`, `is_admin()`, `is_office_manager(uuid)`, and `is_office_member(uuid)`. The visitor-stats function checks `public.is_admin()` before returning data; the office helpers scope lookups to `auth.uid()`.
- Supabase security advisor warnings for the three anonymous public-office RPCs and the authenticated helper functions are therefore expected exposure warnings, not by themselves proof of an authorization bypass. The function bodies and effective execute privileges were inspected to support that classification.

## Remaining caveats

- The review did not perform unauthenticated HTTP requests against every RPC endpoint.
- Positive authenticated tests for separate admin, office-manager, and employee identities remain open.
- Storage binary lifecycle and branding uploads remain open.
- Signup confirmation, resend-confirmation, and password-recovery email flows remain open.
- The default branch still contains an automatic push trigger in `.github/workflows/deploy-admin-ui-only.yml`; the release branch has the manual-only guard. Do not merge the candidate until the deployment guard is safely on the default branch.
- Leaked-password protection remains disabled in QA and requires a separate Auth settings decision before release.

## Release decision

This review closes only the static SECURITY DEFINER privilege inspection item. It does **not** approve production deployment and does not change the existing release status of `NOT APPROVED FOR PRODUCTION`.
