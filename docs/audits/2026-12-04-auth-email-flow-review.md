# Authentication email flow review — 2026-12-04

## Scope

Read-only review of the production-candidate frontend and Admin API, followed by browser tests against the isolated Supabase QA project. No production settings were changed and no real email was sent.

## Code findings and fixes

- Signup uses `supabase.auth.signUp` with an explicit redirect to the exact site root (including the trailing slash). With email confirmations enabled, the UI correctly reports that the user must confirm the email before signing in.
- Password reset uses `resetPasswordForEmail` with the exact site-root redirect. The app supports the standard JavaScript implicit recovery callback through `PASSWORD_RECOVERY` and `updateUser({ password })`; it also retains the optional `token_hash` / `verifyOtp` path.
- Fixed an initialization race in `index.html`: the `onAuthStateChange` listener is registered immediately after client creation, before the asynchronous maintenance-mode check. This prevents a recovery event from being missed while the maintenance query is pending.
- Admin API already implements `resend_confirmation` and uses the environment-specific safe site URL. The admin UI exposes resend only for unconfirmed accounts. A live QA authorization test confirms an office manager receives HTTP 403 for this action.

## QA evidence

Authenticated workflow [47297814857](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814857): **17 passed, 0 failed**.

The suite covers:
- Signup request and redirect behavior (Auth endpoint mocked).
- Password-reset request and redirect behavior (Auth endpoint mocked).
- Recovery URL fragment handling when the maintenance-mode query is delayed.
- Password update request body and the expected optional null PKCE fields.
- Office manager denial for platform resend-confirmation.
- Existing manager/employee/admin authorization, property-image lifecycle, office asset Storage lifecycle, and office branding UI/public rendering.

The test suite intercepts signup/recovery HTTP endpoints; these tests verify client behavior only and do not send email or prove delivery.

After the branding UI test, read-only QA queries confirmed the original logo and cover URLs remain and exactly two objects remain under the office's `office-assets` folder. The test cleanup now reconciles the complete Storage listing and removes unreferenced test uploads. The isolated QA office fixture retains placeholder contact values solely to satisfy the UI's required contact validation.

## Email delivery blocker

Both hosted Supabase projects were created after the default email-provider restrictions took effect:
- Production: `lslcprusixcatigmaoza`, created 2026-11-24.
- QA: `aapduimdllxsqgohmnad`, created 2026-11-30.

Supabase's current guidance states that, without custom SMTP, the built-in provider only sends to members of the project's organization and is limited to 2 emails per hour. This is not suitable for public registration or password recovery. See:
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/testing-auth-flows
- https://supabase.com/changelog/29370-supabase-auth-changes-to-default-email-provider

The available Supabase project inspection tools do not expose the current SMTP configuration, so this review cannot confirm whether a custom SMTP provider is already configured. Configure and verify custom SMTP on both projects, then perform controlled real-message tests for signup confirmation, admin resend-confirmation, and password recovery before closing this gate. No real email was sent during this review.

## Release status

**NOT APPROVED FOR PRODUCTION.**

Remaining gates:
1. Confirm/configure custom SMTP for QA and production and complete controlled delivery/return-path tests.
2. Complete production migration, Edge Function, Auth/Storage, and Cloudflare parity review and confirm the exact deployment sequence.
3. Obtain explicit owner approval before any production change or deployment.

No production database, Auth, Storage, Edge Function, Cloudflare Worker, or user data was changed.


## 2026-12-04 correction: identity-isolation limitation in authenticated run

A review of the workflow source and logs for run [47297814857](https://github.com/sniber699-create/aqarat-luqta/actions/runs/47297814857) found that the employee and admin email variables were empty in the job environment. The test source substituted hard-coded fallback email addresses for those two roles, while their password variables were populated from CI secrets. The manager email/password were supplied separately. Consequently, the **17 passed tests are valid evidence that those role and UI flows worked against the QA project**, but they do not establish that all three identities were independent disposable QA accounts. The earlier wording about distinct isolated QA identities must not be used as proof for this run.

Before rerunning the authenticated suite, remove the source-level email fallbacks and require all six distinct QA email/password secrets. Use only separately provisioned disposable identities in the QA project. This correction is documentation-only; no account, password, database, Auth, Storage, Edge Function, or production resource was changed.
