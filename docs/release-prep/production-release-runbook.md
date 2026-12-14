# Production release runbook — Admin suite
Date: 2026-12-14
Status: preparation only; no production action has been executed.

## Before release
1. Confirm the production project ID is `lslcprusixcatigmaoza` and the production Worker names are `aqarat-luqta` and `aqarat-luqta-admin`.
2. Confirm the primary administrator still has `profiles.role = 'admin'` and no other account has been promoted.
3. Review the complete SQL migration, especially storage object policies and the listing status trigger.
4. Confirm the final `admin-api` TypeScript check and all page JavaScript checks pass on the release branch.
5. Confirm the release PR remains draft until the owner gives final publication approval.
6. Do not change Supabase Auth email confirmation, SMS, Phone Auth, or signup settings as part of this release.

## Deployment order after final approval
1. **Database first:** apply the reviewed migration in one transaction. If it errors, stop; do not continue to functions or Workers.
2. **Edge Function second:** deploy the reviewed `admin-api` version to production only after the new schema exists. Keep the existing `manager-api` and `sponsored-ads-api` unchanged.
3. **Public site third:** run the manual `Deploy public site only` workflow with the exact `DEPLOY` confirmation. It publishes the public site, user messages route, and platform admin route.
4. **Backup admin last:** run `Deploy private admin dashboard only` with the exact `DEPLOY-ADMIN` confirmation. It publishes the same admin UI and admin inbox on the separate backup Worker.
5. Verify the primary admin can use the platform admin route and the independent backup route with the same account. Verify a moderator sees only the ads workflow.
6. Stop and roll back the relevant code deployment if the admin API or UI health checks fail. Do not modify user data to work around a deployment issue.

## Rollback approach
- If the SQL migration fails before commit, the transaction should roll back; do not deploy later stages.
- If the Edge Function deployment fails, keep the old function and do not deploy new UI routes.
- If the public site or backup Worker deployment fails, redeploy the previous Worker version for that target.
- After the new tables contain real data, do **not** drop the new tables, columns, storage bucket, or history rows as a rollback. Revert or disable the UI/function paths while preserving the data.
- Never restore an old database snapshot over new user activity without an explicit data-recovery decision.

## Explicit non-actions
This runbook does not authorize or perform any deployment, migration, merge, or production setting change. The release PR stays draft until separate final approval.
